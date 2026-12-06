import * as path from 'path';
import * as fs from 'fs';
import { execFile } from 'child_process';
import { createHash } from 'crypto';
import { getAgentIgnore } from './agent-ignore';
import { TrajectoryRecorder, persistTrajectory } from './trajectory-service';
import { app } from 'electron';
import { DEFAULT_NVIDIA_MODEL, ModelConfig } from '../../shared/types';
import { UniversalToolEngine } from './universal-tools';
import { CodeArtifactWriter } from './code-artifact-writer';
import { astCodebaseIndexer } from './ast-indexer';
import { SettingsStore } from './settings-store';
import {
  AgentRunOptions,
  buildClaudeCodeSystemPrompt,
  createBrainState,
  denyToolsForMode,
  evaluateBrainCompletionGate,
  executeToolBatchParallel,
  isActionCodePrompt,
  mergePlanTodosIntoBrain,
  remainingBrainTodos,
  roleForMode,
} from './agent-runtime';

export type AgentRunStatus = 'completed' | 'incomplete' | 'failed' | 'plan_ready';

export interface AgentRunResult {
  success: boolean;
  output: string;
  status: AgentRunStatus;
  /** Titles of plan steps still unfinished when the run ended (for resume). */
  remainingTodos: string[];
}

export const NVIDIA_NIM_BASE_URL =
  process.env.NVIDIA_NIM_BASE_URL || 'https://integrate.api.nvidia.com/v1';

// Active current-generation fallback list only used if offline when fetching /v1/models
export const NVIDIA_CODING_MODELS: ModelConfig[] = [
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b',
    name: 'Nemotron 3 Ultra 550B (NVIDIA)',
    provider: 'nvidia',
    isFree: false,
    contextLimit: 131072,
    isDefault: true,
  },
  {
    id: 'moonshotai/kimi-k3.1-pro',
    name: 'Kimi K3.1 Pro 1M (Thinking + Tools)',
    provider: 'nvidia',
    isFree: false,
    contextLimit: 1048576,
  },
  {
    id: 'z-ai/glm-5.3-flash',
    name: 'GLM 5.3 Flash (Fast Coding)',
    provider: 'nvidia',
    isFree: false,
    contextLimit: 131072,
  },
  {
    id: 'mistralai/mistral-large-4-1t-a52b',
    name: 'Mistral Large 4 1T (Coding)',
    provider: 'nvidia',
    isFree: false,
    contextLimit: 131072,
  },
  {
    id: 'minimaxai/minimax-m3.1-flash',
    name: 'MiniMax M3.1 Flash (Fast Coding)',
    provider: 'nvidia',
    isFree: false,
    contextLimit: 131072,
  },
  {
    id: 'poolside/laguna-xs-2.1',
    name: 'Poolside Laguna XS 2.1 (Code Specialist)',
    provider: 'nvidia',
    isFree: false,
    contextLimit: 131072,
  },
];

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content:
    | string
    | null
    | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

const PREFERRED_CODING_IDS = [
  'nvidia/nemotron-3-ultra-550b-a55b',
  'moonshotai/kimi-k3.1-pro',
  'z-ai/glm-5.3-flash',
  'mistralai/mistral-large-4-1t-a52b',
  'poolside/laguna-xs-2.1',
  'minimaxai/minimax-m3.1-flash',
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'stepfun-ai/step-5-preview',
  'bigcode/starcoder2-15b',
];

function isUtilityOrEmbedModel(id: string): boolean {
  return /embed|rerank|nvclip|guard|safety|detector|pii|translate|topic-control/i.test(id);
}

function formatNvidiaModelDisplayName(id: string): string {
  const clean = id.includes('/') ? id.split('/').slice(1).join('/') : id;
  return clean
    .split(/[-_]/)
    .map((part) => (part.length <= 3 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)))
    .join(' ');
}

/**
 * Attempts JSON.parse first, then recovers path/content from truncated or multiline JSON arguments.
 */
function repairToolArguments(rawArgs: string): { parsed: Record<string, any>; parseError?: string } {
  const trimmed = (rawArgs || '').trim();
  if (!trimmed) return { parsed: {} };
  try {
    const obj = JSON.parse(trimmed);
    return { parsed: obj && typeof obj === 'object' ? obj : {} };
  } catch (err: any) {
    // Attempt closing an abruptly truncated JSON object (e.g. max_tokens cutoff)
    const candidates = [trimmed + '"}', trimmed + '}', trimmed + '"'];
    for (const candidate of candidates) {
      try {
        const obj = JSON.parse(candidate);
        if (obj && typeof obj === 'object') return { parsed: obj };
      } catch {}
    }

    // Fallback field extraction for truncated write_file payloads
    const pathMatch = trimmed.match(/"(?:path|filePath|file_path|filepath|filename|file)"\s*:\s*"([^"]+)"/);
    const contentKeyMatch = trimmed.match(/"(?:content|contents|text|code)"\s*:\s*"/);
    if (pathMatch && contentKeyMatch && contentKeyMatch.index !== undefined) {
      const startIdx = contentKeyMatch.index + contentKeyMatch[0].length;
      let rawBody = trimmed.slice(startIdx).replace(/"\s*}?\s*$/, '');
      rawBody = rawBody
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
      if (rawBody.trim().length > 0) {
        return { parsed: { path: pathMatch[1], content: rawBody } };
      }
    }

    return {
      parsed: {},
      parseError: err?.message || 'Malformed JSON arguments',
    };
  }
}

/**
 * Parses inline XML/markdown `<tool_call>` payloads emitted by models that fall back to text tool calls.
 */
function parseInlineTextToolCalls(
  text: string,
  turn: number
): Array<{ id: string; name: string; argumentsText: string }> {
  if (!text || (!text.includes('<tool_call') && !text.includes('<function='))) return [];
  const results: Array<{ id: string; name: string; argumentsText: string }> = [];
  const xmlRegex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = xmlRegex.exec(text)) !== null) {
    try {
      const obj = JSON.parse(m[1].trim());
      const name = obj?.name || obj?.function?.name;
      const args = obj?.arguments ?? obj?.parameters ?? obj?.input ?? {};
      if (name) {
        results.push({
          id: `inline_call_${turn}_${idx++}_${Date.now()}`,
          name: String(name),
          argumentsText: typeof args === 'string' ? args : JSON.stringify(args),
        });
      }
    } catch {}
  }
  return results;
}

/**
 * Strips inline `<think>...</think>` blocks from streamed content, routing thoughts cleanly.
 */
function processChunkWithThinkTags(
  chunk: string,
  state: { inThink: boolean }
): { textPart: string; thoughtPart: string } {
  let remaining = chunk;
  let textPart = '';
  let thoughtPart = '';

  while (remaining.length > 0) {
    if (state.inThink) {
      const closeIdx = remaining.indexOf('</think>');
      if (closeIdx === -1) {
        thoughtPart += remaining;
        remaining = '';
      } else {
        thoughtPart += remaining.slice(0, closeIdx);
        remaining = remaining.slice(closeIdx + 8);
        state.inThink = false;
      }
    } else {
      const openIdx = remaining.indexOf('<think>');
      if (openIdx === -1) {
        textPart += remaining;
        remaining = '';
      } else {
        textPart += remaining.slice(0, openIdx);
        remaining = remaining.slice(openIdx + 7);
        state.inThink = true;
      }
    }
  }

  return { textPart, thoughtPart };
}

/**
 * NVIDIA Core — MonoAgent's only AI engine.
 * Dynamically loads every accessible model from GET /v1/models (utility /
 * embedding / guard models filtered out, result cached on disk for offline
 * use), streams SSE completions, rotates across the multi-key vault on
 * 429/5xx and fails over on 401, and executes UniversalToolEngine loops
 * directly in the workspace.
 */
export class NvidiaAgentService {
  private settingsStore: SettingsStore;
  private activeAbortController: AbortController | null = null;
  /** All in-flight run controllers (lead + subagent runs, #7). A user Stop
   *  aborts every one of them; a sub-run must never abort its lead. */
  private abortControllers = new Set<AbortController>();
  private cachedLiveModels: ModelConfig[] | null = null;

  constructor(settingsStore: SettingsStore) {
    this.settingsStore = settingsStore;
    try {
      const cachePath = this.modelCachePath();
      if (cachePath && fs.existsSync(cachePath)) {
        const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
        if (Array.isArray(parsed) && parsed.length > 0) this.cachedLiveModels = parsed;
      }
    } catch {}
  }

  private modelCachePath(): string | null {
    try {
      return path.join(app.getPath('userData'), 'nvidia-models-cache.json');
    } catch {
      return null;
    }
  }

  private persistModelCache(models: ModelConfig[]) {
    try {
      const cachePath = this.modelCachePath();
      if (cachePath) fs.writeFileSync(cachePath, JSON.stringify(models, null, 2), 'utf-8');
    } catch {}
  }

  /** Key-rotation listener (#10): set per run so the UI can show WHEN and
   *  WHY the active key changed instead of failing silently. */
  private keyRotationListener: ((info: { fromKeyId: string; toKeyId: string; reason: string }) => void) | null = null;

  /**
   * One chat-completion attempt sequence across the key vault:
   * 401/403 -> mark key invalid, fail over to the next key (never retry the same key);
   * 429/5xx -> cooldown the key and fail over while other keys remain.
   */
  private async fetchChatCompletion(
    reqBody: Record<string, any>,
    signal: AbortSignal
  ): Promise<{ res: Response; keyId: string }> {
    const entries = this.settingsStore.getNvidiaApiKeys();
    if (entries.length === 0) throw new Error('No NVIDIA API key configured.');
    let lastRes: Response | null = null;
    let lastKeyId = entries[0].id;
    let lastNetworkError: any = null;
    // Per-attempt timeout: previously the only abort source was the user's
    // Stop button, so a hung connection (server accepts, never replies)
    // hung the run FOREVER. Each attempt now also times out on its own;
    // a timeout/network failure cools the key down and fails over to the
    // next key, exactly like a 429/5xx.
    const attemptTimeoutMs = Number(process.env.MONOAGENT_FETCH_TIMEOUT_MS || 120_000);
    for (const entry of entries) {
      const timeoutSignal = AbortSignal.timeout(attemptTimeoutMs);
      const attemptSignal: AbortSignal =
        typeof (AbortSignal as any).any === 'function'
          ? (AbortSignal as any).any([signal, timeoutSignal])
          : timeoutSignal;
      let res: Response;
      try {
        res = await fetch(`${NVIDIA_NIM_BASE_URL}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entry.key}` },
          body: JSON.stringify(reqBody),
          signal: attemptSignal,
        });
      } catch (err: any) {
        if (signal.aborted) throw err; // user Stop — never rotate/retry
        lastNetworkError = err;
        this.settingsStore.markKeyCooldown(entry.id, 30_000, `network error: ${err?.message || err}`);
        const next = entries[entries.indexOf(entry) + 1];
        if (next) {
          this.keyRotationListener?.({
            fromKeyId: entry.id,
            toKeyId: next.id,
            reason: `network error/timeout — failing over (${String(err?.message || err).slice(0, 120)})`,
          });
        }
        continue;
      }
      lastRes = res;
      lastKeyId = entry.id;
      if (res.status === 401 || res.status === 403) {
        this.settingsStore.markKeyInvalid(entry.id, `HTTP ${res.status}`);
        const next = entries[entries.indexOf(entry) + 1];
        if (next) {
          this.keyRotationListener?.({ fromKeyId: entry.id, toKeyId: next.id, reason: `HTTP ${res.status} — key rejected` });
        }
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && entries.length > 1) {
        this.settingsStore.markKeyCooldown(entry.id, 60_000, `HTTP ${res.status}`);
        const next = entries[entries.indexOf(entry) + 1];
        if (next) {
          this.keyRotationListener?.({
            fromKeyId: entry.id,
            toKeyId: next.id,
            reason: res.status === 429 ? 'HTTP 429 — rate limited' : `HTTP ${res.status} — server error`,
          });
        }
        continue;
      }
      if (res.ok) this.settingsStore.markKeySuccess(entry.id);
      return { res, keyId: entry.id };
    }
    if (!lastRes && lastNetworkError) {
      // Every key failed at the network level (or timed out): surface the
      // real error so the run ends honestly as failed — never a hang and
      // never a false completion.
      throw new Error(
        `NVIDIA request failed on all ${entries.length} key(s): ${lastNetworkError?.message || lastNetworkError}`
      );
    }
    return { res: lastRes as Response, keyId: lastKeyId };
  }

  /** Test one stored key by id (raw key never leaves the main process). */
  public async testConnectionForKeyId(
    keyId: string
  ): Promise<{ ok: boolean; error?: string; modelCount?: number; models?: ModelConfig[] }> {
    const entry = this.settingsStore.getKeyEntryById(keyId);
    if (!entry) return { ok: false, error: 'Key not found.' };
    const result = await this.testConnection(entry.key);
    if (result.ok) this.settingsStore.markKeySuccess(keyId);
    else if (result.error?.startsWith('HTTP 401') || result.error?.startsWith('HTTP 403')) {
      this.settingsStore.markKeyInvalid(keyId, result.error);
    }
    return result;
  }

  public async getModels(candidateKey?: string): Promise<ModelConfig[]> {
    const apiKey = (candidateKey || this.settingsStore.getNvidiaApiKey()).trim();

    try {
      const headers: Record<string, string> = {};
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const res = await fetch(`${NVIDIA_NIM_BASE_URL}/models`, {
        headers,
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        return this.cachedLiveModels && this.cachedLiveModels.length > 0
          ? this.cachedLiveModels
          : NVIDIA_CODING_MODELS;
      }

      const data: any = await res.json().catch(() => null);
      const rawList: any[] = Array.isArray(data?.data) ? data.data : [];
      if (rawList.length === 0) {
        return this.cachedLiveModels && this.cachedLiveModels.length > 0
          ? this.cachedLiveModels
          : NVIDIA_CODING_MODELS;
      }

      const presetById = new Map(NVIDIA_CODING_MODELS.map((m) => [m.id, m]));
      const mapped: ModelConfig[] = [];
      const seen = new Set<string>();

      for (const item of rawList) {
        const id = typeof item?.id === 'string' ? item.id.trim() : '';
        if (!id || seen.has(id)) continue;
        if (isUtilityOrEmbedModel(id)) continue;
        seen.add(id);

        const preset = presetById.get(id);
        mapped.push({
          id,
          name: preset?.name || `${formatNvidiaModelDisplayName(id)} (${id.split('/')[0]})`,
          provider: 'nvidia',
          isFree: false,
          contextLimit: Number(item?.context_window) || preset?.contextLimit || 131072,
          isDefault: id === DEFAULT_NVIDIA_MODEL,
        });
      }

      mapped.sort((a, b) => {
        const aRank = PREFERRED_CODING_IDS.indexOf(a.id);
        const bRank = PREFERRED_CODING_IDS.indexOf(b.id);
        if (aRank !== -1 && bRank !== -1) return aRank - bRank;
        if (aRank !== -1) return -1;
        if (bRank !== -1) return 1;
        return a.id.localeCompare(b.id);
      });

      this.cachedLiveModels = mapped;
      this.persistModelCache(mapped);
      return mapped;
    } catch {
      return this.cachedLiveModels && this.cachedLiveModels.length > 0
        ? this.cachedLiveModels
        : NVIDIA_CODING_MODELS;
    }
  }

  public async testConnection(
    candidateKey?: string
  ): Promise<{ ok: boolean; error?: string; modelCount?: number; models?: ModelConfig[] }> {
    const apiKey = (candidateKey || this.settingsStore.getNvidiaApiKey()).trim();
    if (!apiKey) {
      return { ok: false, error: 'No NVIDIA API key configured.' };
    }
    try {
      const res = await fetch(`${NVIDIA_NIM_BASE_URL}/models`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        return { ok: false, error: `HTTP ${res.status}: ${body.slice(0, 180) || res.statusText}` };
      }
      const data: any = await res.json().catch(() => null);
      const count = Array.isArray(data?.data) ? data.data.length : 0;
      const models = await this.getModels(apiKey);
      return { ok: true, modelCount: count, models };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Connection failed' };
    }
  }

  public abortCurrentRun() {
    for (const controller of this.abortControllers) {
      try {
        controller.abort();
      } catch {}
    }
    this.abortControllers.clear();
    if (this.activeAbortController) {
      try {
        this.activeAbortController.abort();
      } catch {}
      this.activeAbortController = null;
    }
  }

  /**
   * Cross-model review (best-agent #8): the Reviewer role model — a
   * DIFFERENT model from the one that wrote the code — reviews the run's
   * actual diff before completion. Returns null when no verdict could be
   * obtained (no key, network error, unparseable reply): the gate treats
   * null as "no verdict", but a BLOCKING verdict binds.
   */
  public async reviewDiff(info: {
    workspaceDir: string;
    filesChanged: string[];
  }): Promise<{ blocking: boolean; findings: string } | null> {
    try {
      const diff = await this.buildReviewDiff(info.workspaceDir, info.filesChanged);
      if (!diff.trim()) return { blocking: false, findings: '' };
      const model = this.settingsStore.getModelForRole('reviewer');
      const reqBody = {
        model,
        stream: false,
        temperature: 0.1,
        max_tokens: 1200,
        messages: [
          {
            role: 'system',
            content:
              'You are a strict senior code reviewer. You review a diff produced by another AI engineer. Report ONLY defects that would break correctness, security, or the stated behaviour — not style preferences. Answer in exactly this format:\nVERDICT: APPROVE\nor\nVERDICT: BLOCKING\n- <finding 1>\n- <finding 2>',
          },
          {
            role: 'user',
            content: `Review this diff from workspace "${info.workspaceDir}". Files changed: ${info.filesChanged.map((f) => path.basename(f)).join(', ')}\n\n${diff.slice(0, 24000)}`,
          },
        ],
      };
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 60_000);
      try {
        const { res } = await this.fetchChatCompletion(reqBody, controller.signal);
        if (!res.ok) return null;
        const data: any = await res.json().catch(() => null);
        const content = String(data?.choices?.[0]?.message?.content || '');
        if (/VERDICT:\s*BLOCKING/i.test(content)) {
          return { blocking: true, findings: content.replace(/VERDICT:\s*BLOCKING/i, '').trim() || content };
        }
        if (/VERDICT:\s*APPROVE/i.test(content)) return { blocking: false, findings: '' };
        return null;
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      return null;
    }
  }

  /** git diff when the workspace is a repo; otherwise the files themselves. */
  private async buildReviewDiff(workspaceDir: string, filesChanged: string[]): Promise<string> {
    const relFiles = filesChanged
      .map((f) => path.relative(workspaceDir, f).replace(/\\/g, '/'))
      .filter((f) => f && !f.startsWith('..'));
    if (relFiles.length > 0) {
      try {
        const { stdout } = await new Promise<{ stdout: string }>((resolve, reject) => {
          execFile(
            'git',
            ['-C', workspaceDir, 'diff', '--no-color', 'HEAD', '--', ...relFiles],
            { timeout: 15_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
            (err, stdout) => (err ? reject(err) : resolve({ stdout: String(stdout) }))
          );
        });
        if (stdout.trim()) return stdout;
      } catch {}
    }
    const parts: string[] = [];
    for (const abs of filesChanged.slice(0, 8)) {
      try {
        const content = fs.readFileSync(abs, 'utf8');
        parts.push(`--- ${path.relative(workspaceDir, abs).replace(/\\/g, '/')} (new content) ---\n${content.slice(0, 6000)}`);
      } catch {}
    }
    return parts.join('\n\n');
  }

  /**
   * Fold the middle of the run's message list into a summary when the
   * estimated context crosses the trigger (default ~60k tokens ≈ 240k
   * chars; tunable via MONOAGENT_COMPACT_TRIGGER_CHARS). The cut is made
   * at the LAST user message so the in-flight turn (assistant tool calls +
   * their results) is never split. The todo list is preserved verbatim.
   * Returns true when a compaction happened.
   */
  private compactMessagesIfNeeded(messages: ChatMessage[], brainState: { latestTodos: Array<{ title: string; status: string }> }): boolean {
    const trigger = Number(process.env.MONOAGENT_COMPACT_TRIGGER_CHARS || 240_000);
    // Count tool_call arguments too: a tool-heavy run's context lives mostly
    // in assistant tool_calls payloads (e.g. large write_file contents), and
    // counting only message `content` massively under-estimated the context,
    // so compaction effectively never fired on exactly the long, tool-heavy
    // runs that need it most (proven by the 18-step long-task test).
    const totalChars = messages.reduce((sum, m) => {
      let n = String((m as any).content || '').length;
      const tcs = (m as any).tool_calls;
      if (Array.isArray(tcs)) {
        for (const tc of tcs) n += String(tc?.function?.arguments || '').length + String(tc?.function?.name || '').length;
      }
      return sum + n;
    }, 0);
    if (totalChars <= trigger || messages.length < 10) return false;
    // Keep the last few messages verbatim. The kept window must not START
    // with an orphaned tool result (its assistant tool_call would be in
    // the dropped part) — advance past any leading tool messages. Starting
    // at an assistant message is safe: its tool results follow it inside
    // the window, which always extends to the end of the list.
    let cut = messages.length - 6;
    while (cut < messages.length && messages[cut].role === 'tool') cut++;
    if (cut <= 2 || cut >= messages.length) return false;
    const dropped = messages.slice(2, cut);
    const lines = [
      `[Context compacted mid-run: ${dropped.length} earlier message(s) summarised to stay within the context budget. Continue the task from the task list and recent messages.]`,
    ];
    for (const m of dropped.slice(-24)) {
      const excerpt = String((m as any).content || '').replace(/\s+/g, ' ').trim().slice(0, 160);
      if (excerpt) lines.push(`- ${m.role}: ${excerpt}`);
    }
    if (brainState.latestTodos.length > 0) {
      lines.push('', '[ACTIVE TASK LIST — preserved verbatim through compaction]');
      for (const t of brainState.latestTodos) {
        lines.push(`- [${t.status === 'completed' || t.status === 'done' ? 'x' : ' '}] ${t.title} (${t.status})`);
      }
    }
    const summary: ChatMessage = { role: 'user', content: lines.join('\n') } as ChatMessage;
    messages.splice(2, cut - 2, summary);
    return true;
  }

  // ------------------------------------------------------------ Subagents
  // Best-agent #7 (Claude Code subagents + worktree isolation patterns):
  // a subagent runs the full agent loop in an isolated worktree (git
  // worktree for repos, a filtered copy otherwise); only its summary and
  // merged files return to the lead. Depth is capped at 1.
  private spawnDepth = 0;

  public async spawnSubagent(info: {
    workspaceDir: string;
    task: string;
    role?: string;
  }): Promise<{ success: boolean; summary: string; filesChanged: string[] }> {
    if (this.spawnDepth >= 1) {
      return { success: false, summary: 'Subagents cannot spawn further subagents (depth cap reached).', filesChanged: [] };
    }
    const ws = path.resolve(info.workspaceDir);
    const id = `sub-${Date.now().toString(36)}`;
    const subDir = path.join(ws, '.monoagent', 'worktrees', id);
    let usedGitWorktree = false;
    this.spawnDepth++;
    try {
      const before = await this.snapshotWorkspaceFiles(ws);
      // Isolate: git worktree when possible, filtered copy otherwise.
      try {
        fs.mkdirSync(path.dirname(subDir), { recursive: true });
        await this.gitExec(ws, ['worktree', 'add', '-b', `monoagent/${id}`, subDir, 'HEAD']);
        usedGitWorktree = true;
      } catch {
        await this.copyWorkspaceFiltered(ws, subDir);
      }
      const subEvents: any[] = [];
      const result = await this.runPrompt(
        subDir,
        `[SUBAGENT TASK — work ONLY inside this worktree; your changes are merged back by the lead agent]\n\n${info.task}`,
        undefined,
        (e) => subEvents.push(e),
        0,
        { isSubagent: true, specialistRole: info.role }
      );
      // Merge back: copy new/changed files into the real workspace.
      const merged: string[] = [];
      const deletedNotApplied: string[] = [];
      const after = await this.snapshotWorkspaceFiles(subDir, ws);
      for (const [rel, hash] of after) {
        if (before.get(rel) !== hash) {
          const dest = path.join(ws, rel);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(path.join(subDir, rel), dest);
          merged.push(rel);
        }
      }
      for (const rel of before.keys()) {
        if (!after.has(rel)) deletedNotApplied.push(rel);
      }
      const summaryTail = String(result.output || '').slice(-1200);
      return {
        success: result.status === 'completed',
        summary:
          summaryTail +
          (deletedNotApplied.length > 0
            ? `\n(Note: the subagent deleted ${deletedNotApplied.join(', ')} in its worktree; deletions were NOT applied automatically.)`
            : ''),
        filesChanged: merged.map((rel) => path.join(ws, rel)),
      };
    } catch (err: any) {
      return { success: false, summary: `Subagent failed: ${err?.message || String(err)}`, filesChanged: [] };
    } finally {
      this.spawnDepth--;
      try {
        if (usedGitWorktree) {
          await this.gitExec(ws, ['worktree', 'remove', '--force', subDir]).catch(() => {});
          await this.gitExec(ws, ['branch', '-D', `monoagent/${id}`]).catch(() => {});
        }
        fs.rmSync(subDir, { recursive: true, force: true });
      } catch {}
    }
  }

  private gitExec(cwd: string, args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile('git', args, { cwd, timeout: 60_000, windowsHide: true }, (err, stdout) =>
        err ? reject(err) : resolve(String(stdout))
      );
    });
  }

  /** rel-path → content hash for every mergeable file (ignore-aware). */
  private async snapshotWorkspaceFiles(
    root: string,
    ignoreRoot?: string
  ): Promise<Map<string, string>> {
    const ignore = getAgentIgnore(ignoreRoot || root);
    const out = new Map<string, string>();
    const skipDirs = new Set(['.git', '.monoagent', 'node_modules']);
    const walk = (dir: string) => {
      if (out.size > 4000) return;
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const abs = path.join(dir, entry.name);
        const rel = path.relative(root, abs).replace(/\\/g, '/');
        if (entry.isDirectory()) {
          if (!skipDirs.has(entry.name) && !ignore.isIgnored(rel, true)) walk(abs);
        } else if (entry.isFile()) {
          if (ignore.isIgnored(rel, false)) continue;
          try {
            const buf = fs.readFileSync(abs);
            if (buf.length > 8 * 1024 * 1024) continue;
            out.set(rel, createHash('sha1').update(buf).digest('hex'));
          } catch {}
        }
      }
    };
    walk(root);
    return out;
  }

  private async copyWorkspaceFiltered(from: string, to: string): Promise<void> {
    const ignore = getAgentIgnore(from);
    const skipDirs = new Set(['.git', '.monoagent', 'node_modules']);
    fs.mkdirSync(to, { recursive: true });
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name);
        const rel = path.relative(from, abs).replace(/\\/g, '/');
        const dest = path.join(to, rel);
        if (entry.isDirectory()) {
          if (!skipDirs.has(entry.name) && !ignore.isIgnored(rel, true)) {
            fs.mkdirSync(dest, { recursive: true });
            walk(abs);
          }
        } else if (entry.isFile() && !ignore.isIgnored(rel, false)) {
          fs.copyFileSync(abs, dest);
        }
      }
    };
    walk(from);
  }

  public async runPrompt(
    projectPath: string,
    prompt: string,
    model?: string,
    onEvent?: (event: any) => void,
    retryCount: number = 0,
    runOptions?: AgentRunOptions
  ): Promise<AgentRunResult> {
    const keyEntries = this.settingsStore.getNvidiaApiKeys();
    if (keyEntries.length === 0) {
      const msg =
        'NVIDIA API key is not configured. Open **Settings (`Ctrl+,`) -> NVIDIA Model Command Center** and add at least one `nvapi-...` key.';
      onEvent?.({ type: 'text', content: msg });
      onEvent?.({ type: 'run_finished', success: false, status: 'failed', reason: msg, remainingTodos: [] });
      return { success: false, output: msg, status: 'failed', remainingTodos: [] };
    }
    // Explicit plan-only runs: /plan requests, Plan Mode's read-only wrapper,
    // and architect phases. These end as "plan_ready" — never "completed" —
    // and must not implement anything.
    const planOnly =
      Boolean(runOptions?.planOnly) ||
      /\[PLAN MODE — READ-ONLY\]|\[ARCHITECT PHASE — PLAN ONLY\]|\[PLAN ONLY REQUEST\]/.test(prompt || '');
    const actionRequired = !planOnly && isActionCodePrompt(prompt);
    let apiKey = keyEntries[0].key;

    const normDir = path.normalize(projectPath || process.cwd());
    // Dynamically resolve against live accessible NIM models so deprecated/EOL models are never sent
    const liveModels = await this.getModels(apiKey);
    const liveChatModels = liveModels.filter((m) => !isUtilityOrEmbedModel(m.id));
    const requestedModel =
      model && model.trim()
        ? model
        : runOptions?.specialistRole
          ? this.settingsStore.getModelForRole(runOptions.specialistRole)
          : runOptions?.agentMode && roleForMode(runOptions.agentMode)
            ? this.settingsStore.getModelForRole(roleForMode(runOptions.agentMode))
            : this.settingsStore.getPublicSettings().nvidiaModel;

    let effectiveModel = requestedModel;
    if (!effectiveModel || (liveModels.length > 0 && !liveModels.some((m) => m.id === effectiveModel))) {
      effectiveModel =
        (liveChatModels[0] || liveModels[0] || NVIDIA_CODING_MODELS[0]).id;
      this.settingsStore.updateSettings({ nvidiaModel: effectiveModel });
    }

    // A new top-level run supersedes any previous one; a SUB-run (#7)
    // must never abort the lead run that spawned it.
    if (!runOptions?.isSubagent) this.abortCurrentRun();
    const controller = new AbortController();
    this.activeAbortController = controller;
    this.abortControllers.add(controller);

    let astSummary = '';
    try {
      astSummary = await astCodebaseIndexer.getCodebaseSummary(normDir);
    } catch {}

    const systemPrompt = buildClaudeCodeSystemPrompt({
      engineLabel: `NVIDIA · ${effectiveModel}`,
      workspaceDir: normDir,
      astSummary,
    });

    const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt }];
    const priorHistory = Array.isArray(runOptions?.history) ? runOptions.history.slice(-10) : [];
    for (const h of priorHistory) {
      const clean = (h?.content || '').trim();
      if (!clean) continue;
      messages.push({
        role: h.role === 'assistant' ? 'assistant' : 'user',
        content: clean.slice(0, 6000),
      });
    }

    const validImages = Array.isArray(runOptions?.images)
      ? runOptions.images.filter((img) => typeof img === 'string' && img.startsWith('data:image/')).slice(0, 4)
      : [];
    const activeUserContent: ChatMessage['content'] =
      validImages.length > 0
        ? [
            { type: 'text', text: prompt },
            ...validImages.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
          ]
        : prompt;

    messages.push({ role: 'user', content: activeUserContent });

    const filesWrittenByTools = new Set<string>();
    const brainState = createBrainState();
    // Surface key rotations to the UI (#10): no silent failover.
    this.keyRotationListener = (info) => {
      try {
        onEvent?.({ type: 'key_rotation', ...info });
      } catch {}
    };
    // Trajectory recording (#9): every tool step + gate intervention is
    // recorded and persisted when the run ends.
    const trajectoryRecorder = new TrajectoryRecorder({
      workspaceDir: normDir,
      prompt,
      model: effectiveModel,
    });
    let trajectoryStatus = 'failed';
    brainState.trajectoryHook = (step) => trajectoryRecorder.recordTool(step);
    let fullAssistantOutput = '';
    let enableTools = true;
    let lengthRetries = 0;
    let emptyNudgeCount = 0;
    const maxTurns = 24;
    const thinkState = { inThink: false };
    // Earned-completion tracking: the run is "completed" only if the model
    // actually reached a verified stopping point (finishedNaturally) with no
    // incomplete reason recorded. Anything else ends incomplete/failed.
    let incompleteReason: string | null = null;
    let finishedNaturally = false;

    onEvent?.({
      type: 'thought',
      thought: `NVIDIA Agent (${effectiveModel}) inspecting ${path.basename(normDir)} and preparing edits...`,
    });

    try {
      for (let turn = 0; turn < maxTurns; turn++) {
        if (controller.signal.aborted) {
          throw new Error('Generation aborted by user.');
        }

        // Proactive compaction (#10): fold older context BEFORE the model
        // overflows — at a user-message boundary so tool call/result pairs
        // stay intact — with the active todo list preserved verbatim.
        const compactedNow = this.compactMessagesIfNeeded(messages, brainState);
        onEvent?.({
          type: 'budget',
          turn: turn + 1,
          maxTurns,
          estContextTokens: Math.round(
            messages.reduce((sum, m) => sum + String((m as any).content || '').length, 0) / 4
          ),
          compacted: compactedNow,
        });

        const reqBody: Record<string, any> = {
          model: effectiveModel,
          messages,
          stream: true,
          temperature: 0.2,
          max_tokens: 16384,
        };
        if (enableTools) {
          reqBody.tools = UniversalToolEngine.getToolDefinitions();
          // Subagents cannot spawn further subagents (#7 depth cap = 1).
          if (runOptions?.isSubagent) {
            reqBody.tools = reqBody.tools.filter(
              (t: any) => t?.function?.name !== 'spawn_agent'
            );
          }
          // Agent modes (#20): the advertised catalogue matches the mode;
          // the runtime additionally refuses denied calls outright.
          const modeDeny = denyToolsForMode(runOptions?.agentMode);
          if (modeDeny.size > 0) {
            reqBody.tools = reqBody.tools.filter((t: any) => !modeDeny.has(t?.function?.name));
          }
          reqBody.tool_choice = 'auto';
        }

        const firstAttempt = await this.fetchChatCompletion(reqBody, controller.signal);
        let res = firstAttempt.res;
        apiKey =
          this.settingsStore.getKeyEntryById(firstAttempt.keyId)?.key || apiKey;

        // If selected model reached EOL (410 Gone) or is unavailable (404), auto-switch to live accessible model once
        if ((res.status === 410 || res.status === 404) && retryCount < 1 && turn === 0) {
          const fallbackModel = liveChatModels.find((m) => m.id !== effectiveModel)?.id;
          if (fallbackModel) {
            onEvent?.({
              type: 'thought',
              thought: `Model ${effectiveModel} unavailable (HTTP ${res.status}). Dynamically switching to live model ${fallbackModel}...`,
            });
            this.settingsStore.updateSettings({ nvidiaModel: fallbackModel });
            return this.runPrompt(
              projectPath,
              prompt,
              fallbackModel,
              onEvent,
              retryCount + 1,
              runOptions
            );
          }
        }

        // Auto-retry on 503 (overloaded) or 429 (rate limit) with exponential backoff
        if ((res.status === 503 || res.status === 429) && retryCount < 4) {
          const delayMs = Math.min(1000 * Math.pow(2, retryCount) + Math.random() * 500, 16000);
          onEvent?.({
            type: 'status',
            text: `NVIDIA ${res.status} — retrying in ${Math.round(delayMs / 1000)}s… (attempt ${retryCount + 2}/5)`,
          });
          await new Promise((r) => setTimeout(r, delayMs));
          return this.runPrompt(projectPath, prompt, model, onEvent, retryCount + 1, runOptions);
        }

        // Graceful fallback if the selected NVIDIA model rejects function tools or multimodal image_url
        if (!res.ok && res.status === 400) {
          const errText = await res.text().catch(() => '');
          let patched = false;
          if (enableTools && errText.toLowerCase().includes('tool')) {
            enableTools = false;
            delete reqBody.tools;
            delete reqBody.tool_choice;
            patched = true;
          }
          if (/image|vision|multimodal|content/i.test(errText)) {
            for (const m of messages) {
              if (Array.isArray(m.content)) {
                m.content = prompt;
                patched = true;
              }
            }
            reqBody.messages = messages;
          }
          if (patched) {
            res = await fetch(`${NVIDIA_NIM_BASE_URL}/chat/completions`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify(reqBody),
              signal: controller.signal,
            });
          } else {
            throw new Error(`NVIDIA NIM HTTP 400: ${errText}`);
          }
        }

        if (!res.ok) {
          const errBody = await res.text().catch(() => '');
          throw new Error(`NVIDIA NIM HTTP ${res.status}: ${errBody || res.statusText}`);
        }

        if (!res.body) {
          throw new Error('NVIDIA NIM returned an empty response body.');
        }

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        let turnContent = '';
        let finishReason: string | null = null;
        const pendingTools = new Map<
          number,
          { id: string; name: string; argumentsText: string; emittedStart: boolean; lastPreviewAt: number }
        >();

        if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
          const json: any = await res.json().catch(() => null);
          if (json?.error) {
            throw new Error(`NVIDIA NIM Error: ${json.error.message || JSON.stringify(json.error)}`);
          }
          if (json?.usage) {
            onEvent?.({
              type: 'tokens',
              prompt: Number(json.usage.prompt_tokens || 0),
              completion: Number(json.usage.completion_tokens || 0),
            });
          }
          const choice = json?.choices?.[0];
          const msg = choice?.message;
          finishReason = choice?.finish_reason || null;
          const rawReason = msg?.reasoning_content || msg?.reasoning || '';
          if (rawReason) onEvent?.({ type: 'thought_delta', delta: rawReason });
          if (typeof msg?.content === 'string' && msg.content) {
            const { textPart, thoughtPart } = processChunkWithThinkTags(msg.content, thinkState);
            if (thoughtPart) onEvent?.({ type: 'thought_delta', delta: thoughtPart });
            if (textPart) {
              turnContent += textPart;
              fullAssistantOutput += textPart;
              onEvent?.({ type: 'text', content: textPart });
            }
          }
          if (Array.isArray(msg?.tool_calls)) {
            msg.tool_calls.forEach((tc: any, idx: number) => {
              const name = tc?.function?.name || '';
              if (!name) return;
              const id = tc?.id || `nvidia_call_${turn}_${idx}_${Date.now()}`;
              const argsText =
                typeof tc?.function?.arguments === 'string'
                  ? tc.function.arguments
                  : JSON.stringify(tc?.function?.arguments || {});
              pendingTools.set(idx, {
                id,
                name,
                argumentsText: argsText,
                emittedStart: true,
                lastPreviewAt: Date.now(),
              });
              onEvent?.({
                type: 'tool_call',
                data: { id, name, input: repairToolArguments(argsText).parsed, status: 'running' },
              });
            });
          }
        } else {
          // Parse SSE stream for this turn
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          // Mid-stream stall guard: a server that sends one chunk and then
          // goes silent forever previously hung the run indefinitely on
          // reader.read(). Each read must now produce data within the idle
          // window or the turn fails honestly (status=failed, never a
          // false completion and never an endless hang).
          const streamIdleMs = Number(process.env.MONOAGENT_STREAM_IDLE_TIMEOUT_MS || 90_000);
          const readWithIdleTimeout = async () => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              return await Promise.race([
                reader.read(),
                new Promise<never>((_, reject) => {
                  timer = setTimeout(() => {
                    // Reject FIRST: cancelling the reader first can resolve
                    // the pending read as {done:true}, which would let the
                    // turn end "naturally" with partial content instead of
                    // failing honestly (observed in the stall test).
                    reject(
                      new Error(
                        `NVIDIA stream stalled — no data for ${Math.round(streamIdleMs / 1000)}s (mid-stream disconnect treated as a failed turn).`
                      )
                    );
                    try {
                      void reader.cancel();
                    } catch {}
                  }, streamIdleMs);
                }),
              ]);
            } finally {
              if (timer) clearTimeout(timer);
            }
          };

          while (true) {
            const { done, value } = await readWithIdleTimeout();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line.startsWith('data:')) continue;
              const payloadStr = line.slice(5).trim();
              if (!payloadStr || payloadStr === '[DONE]') continue;

              let parsed: any;
              try {
                parsed = JSON.parse(payloadStr);
              } catch {
                continue;
              }

              if (parsed?.error) {
                throw new Error(
                  `NVIDIA NIM Stream Error: ${parsed.error.message || JSON.stringify(parsed.error)}`
                );
              }

              if (parsed?.usage) {
                onEvent?.({
                  type: 'tokens',
                  prompt: Number(parsed.usage.prompt_tokens || 0),
                  completion: Number(parsed.usage.completion_tokens || 0),
                });
              }

              const choice = parsed.choices?.[0];
              if (!choice) continue;
              if (choice.finish_reason) finishReason = choice.finish_reason;

              const delta = choice.delta || choice.message;
              if (!delta) continue;

              const reasonChunk =
                typeof delta.reasoning_content === 'string' && delta.reasoning_content
                  ? delta.reasoning_content
                  : typeof delta.reasoning === 'string' && delta.reasoning
                    ? delta.reasoning
                    : '';
              if (reasonChunk) {
                onEvent?.({ type: 'thought_delta', delta: reasonChunk });
              }

              if (typeof delta.content === 'string' && delta.content) {
                const { textPart, thoughtPart } = processChunkWithThinkTags(delta.content, thinkState);
                if (thoughtPart) {
                  onEvent?.({ type: 'thought_delta', delta: thoughtPart });
                }
                if (textPart) {
                  turnContent += textPart;
                  fullAssistantOutput += textPart;
                  onEvent?.({ type: 'text', content: textPart });
                }
              }

              if (Array.isArray(delta.tool_calls)) {
                for (const tc of delta.tool_calls) {
                  let idx = typeof tc.index === 'number' ? tc.index : 0;
                  let entry = pendingTools.get(idx);
                  // Guard against backends emitting sequential tool calls without incrementing tc.index
                  if (
                    entry &&
                    tc.id &&
                    entry.id !== tc.id &&
                    entry.name &&
                    entry.argumentsText.trim().endsWith('}')
                  ) {
                    idx = pendingTools.size;
                    entry = pendingTools.get(idx);
                  }
                  if (!entry) {
                    entry = {
                      id: tc.id || `nvidia_call_${turn}_${idx}_${Date.now()}`,
                      name: '',
                      argumentsText: '',
                      emittedStart: false,
                      lastPreviewAt: 0,
                    };
                    pendingTools.set(idx, entry);
                  }
                  if (tc.id) entry.id = tc.id;
                  if (tc.function?.name) entry.name += tc.function.name;
                  if (tc.function?.arguments) entry.argumentsText += tc.function.arguments;

                  const nowMs = Date.now();
                  if (entry.name && (!entry.emittedStart || nowMs - entry.lastPreviewAt > 160)) {
                    entry.emittedStart = true;
                    entry.lastPreviewAt = nowMs;
                    const pathHint = entry.argumentsText.match(/"(?:path|filePath|file_path|file)"\s*:\s*"([^"]+)"/)?.[1];
                    const cmdHint = entry.argumentsText.match(/"(?:command|cmd)"\s*:\s*"([^"]+)"/)?.[1];
                    const queryHint = entry.argumentsText.match(/"(?:query|pattern)"\s*:\s*"([^"]+)"/)?.[1];
                    const previewInput: Record<string, any> = {
                      ...(pathHint ? { path: pathHint } : {}),
                      ...(cmdHint ? { command: cmdHint } : {}),
                      ...(queryHint ? { query: queryHint } : {}),
                      _streamingBytes: entry.argumentsText.length,
                    };
                    onEvent?.({
                      type: 'tool_call',
                      data: {
                        id: entry.id,
                        name: entry.name,
                        input: previewInput,
                        status: 'running',
                      },
                    });
                  }
                }
              }
            }
          }
        }

        let toolCalls = Array.from(pendingTools.values()).filter((t) => t.name);

        // Recover inline XML <tool_call> payloads if structured tool_calls weren't emitted
        if (toolCalls.length === 0) {
          const inlineCalls = parseInlineTextToolCalls(turnContent, turn);
          if (inlineCalls.length > 0) {
            toolCalls = inlineCalls.map((ic) => ({ ...ic, emittedStart: true, lastPreviewAt: Date.now() }));
            for (const ic of inlineCalls) {
              onEvent?.({
                type: 'tool_call',
                data: { id: ic.id, name: ic.name, input: {}, status: 'running' },
              });
            }
          }
        }

        if (toolCalls.length === 0) {
          // A plan stated as markdown TEXT is real plan state too: parse its
          // checklist into the brain (previously only todowrite tool output
          // counted, so markdown plans were invisible to the gate and a run
          // could "finish" with its whole plan undone).
          const todosBefore = brainState.latestTodos.length;
          mergePlanTodosIntoBrain(brainState, turnContent);
          if (brainState.latestTodos.length > todosBefore) {
            onEvent?.({
              type: 'task_plan',
              steps: brainState.latestTodos.map((t) => ({
                id: t.id,
                title: t.title,
                specialist: t.specialist,
                status: t.status,
              })),
            });
          }

          // Explicit plan-only run: the plan IS the deliverable. End honestly
          // as plan_ready (not completed, nothing implemented).
          if (planOnly) {
            finishedNaturally = true;
            break;
          }

          if (finishReason === 'length' && lengthRetries < 2) {
            lengthRetries++;
            messages.push({ role: 'assistant', content: turnContent || '...' });
            messages.push({
              role: 'user',
              content: `Your previous response hit the token limit. Continue right now and finish creating all remaining runnable code files inside "${normDir}".`,
            });
            continue;
          }

          // Completion gate FIRST: unfinished todos, unresolved failures and
          // unverified edits always send the agent back to work while turns
          // remain — there is no nudge cap that waves incomplete work through.
          const gate = await evaluateBrainCompletionGate({
            workspaceDir: normDir,
            brainState,
            filesWrittenByTools,
            turn,
            maxTurns,
            onEvent,
          });
          if (gate.shouldContinue && gate.correctionPrompt) {
            trajectoryRecorder.recordGate(gate.correctionPrompt);
            if (turnContent.trim()) {
              messages.push({ role: 'assistant', content: turnContent });
            }
            messages.push({ role: 'user', content: gate.correctionPrompt });
            continue;
          }
          if (gate.incomplete) {
            trajectoryRecorder.recordGate(`Run ended incomplete: ${gate.reason || ''}`);
            incompleteReason = gate.reason || 'The task was not completed.';
            break;
          }

          // Gate passed (nothing pending, verification OK). The only remaining
          // false-done trap: an implementation request answered with prose
          // only — no files, no extractable code. Nudge a bounded number of
          // times, then end INCOMPLETE instead of pretending success.
          const hasExtractedCode =
            CodeArtifactWriter.extractFiles(fullAssistantOutput, normDir).length > 0;
          const missingActionOutput =
            actionRequired && filesWrittenByTools.size === 0 && !hasExtractedCode;
          if (!turnContent.trim() || missingActionOutput) {
            if (emptyNudgeCount < 2) {
              emptyNudgeCount++;
              if (turnContent.trim()) {
                messages.push({ role: 'assistant', content: turnContent });
              }
              if (emptyNudgeCount === 2 && enableTools) {
                // Some NIM models stall or emit empty responses when tools=auto is supplied; switch to fenced code block mode
                enableTools = false;
                onEvent?.({
                  type: 'thought_delta',
                  delta: `\nRetrying ${effectiveModel} in direct fenced code-block mode...\n`,
                });
                messages.push({
                  role: 'user',
                  content: `Write the complete, runnable code files now using explicit fenced markdown blocks with file paths (for example:\n\`\`\`html index.html\n...\n\`\`\`\n\`\`\`css css/styles.css\n...\n\`\`\`\n). Do NOT emit empty output or placeholders. Request: ${prompt}`,
                });
              } else {
                messages.push({
                  role: 'user',
                  content: `You have not written any files in "${normDir}" yet. Immediately call write_file to create the complete working files for: ${prompt}`,
                });
              }
              continue;
            }
            incompleteReason = actionRequired
              ? 'The model stopped without creating any files for this implementation request.'
              : 'The model stopped responding before the task was completed.';
            break;
          }

          // Earned finish: gate passed, output present, nothing outstanding.
          finishedNaturally = true;
          break;
        }

        // Record assistant message with tool calls
        messages.push({
          role: 'assistant',
          content: turnContent || null,
          tool_calls: toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: {
              name: tc.name,
              arguments: tc.argumentsText || '{}',
            },
          })),
        });

        // Compact bulky stale tool outputs on deeper turns so context stays crisp
        if (turn >= 6) {
          for (let mi = 1; mi < messages.length - 4; mi++) {
            const m = messages[mi];
            if (m.role === 'tool' && typeof m.content === 'string' && m.content.length > 3500) {
              m.content = `${m.content.slice(0, 1400)}\n...[pruned earlier output (${m.content.length} chars)]`;
            }
          }
        }

        // Execute batch: Rust engine runs eligible calls truly in parallel;
        // TS path handles the rest (read-only parallel, mutations sequential).
        const parsedCalls = await Promise.all(
          toolCalls.map(async (tc) => {
            let { parsed: parsedArgs, parseError } = repairToolArguments(tc.argumentsText);
            if (parseError) {
              // Rust repair pass (Round 2): balanced-span extraction + comma /
              // quote / bare-value repair in monoagent-core. Null = keep TS result.
              try {
                const { rustCore } = await import('./agent-runtime.js');
                const repaired = await rustCore.repairJson(tc.argumentsText);
                if (repaired?.ok && repaired.value && typeof repaired.value === 'object') {
                  parsedArgs = repaired.value;
                  parseError = undefined;
                }
              } catch {}
            }
            onEvent?.({
              type: 'tool_call',
              data: { id: tc.id, name: tc.name, input: parsedArgs, status: 'running' },
            });
            return { id: tc.id, name: tc.name, args: parsedArgs, parseError };
          })
        );

        const outcomes = await executeToolBatchParallel({
          workspaceDir: normDir,
          calls: parsedCalls,
          filesWrittenByTools,
          onEvent,
          brainState,
          denyTools: denyToolsForMode(runOptions?.agentMode),
          denyReason: runOptions?.agentMode ? `${runOptions.agentMode} mode` : undefined,
        });

        for (const outcome of outcomes) {
          messages.push({
            role: 'tool',
            tool_call_id: outcome.id,
            content: outcome.result.output,
          });
        }

        if (turn === maxTurns - 3) {
          messages.push({
            role: 'user',
            content:
              '[Turn budget notice: finish your remaining verification commands and present a concise summary of observed results next.]',
          });
        }
      }

      // Fenced-code extraction ONLY: files the model actually emitted as
      // fenced blocks may be salvaged to disk. The old safety net also called
      // syncFilesToDisk(), which FABRICATED a generic template project when
      // the model had done nothing — the direct mechanism of the "false done"
      // bug (plan shown, template files appeared, task reported complete).
      // Template synthesis never counts as implementation and never runs in
      // an agent run. Plan-only runs extract nothing at all.
      let fallbackWrittenCount = 0;
      if (!planOnly && filesWrittenByTools.size === 0 && fullAssistantOutput.trim()) {
        const extracted = CodeArtifactWriter.extractFiles(fullAssistantOutput, normDir);
        for (const f of extracted) {
          try {
            const dir = path.dirname(f.absolutePath);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(f.absolutePath, f.content, 'utf-8');
          } catch {
            continue;
          }
          filesWrittenByTools.add(f.absolutePath);
          fallbackWrittenCount++;
          const notice = `\n> ✅ *Created:* \`${f.relativePath}\` (${f.bytes} bytes)\n`;
          fullAssistantOutput += notice;
          onEvent?.({ type: 'text', content: notice });
        }
        if (fallbackWrittenCount > 0) {
          brainState.verifiedAfterLastEdit = false;
          onEvent?.({
            type: 'files_changed',
            directory: normDir,
            files: extracted.map((f) => ({
              path: f.absolutePath,
              relativePath: f.relativePath,
              action: 'created',
            })),
          });
          // Salvaged files must still pass verification before they can
          // support a "completed" verdict.
          const salvageGate = await evaluateBrainCompletionGate({
            workspaceDir: normDir,
            brainState,
            filesWrittenByTools,
            turn: maxTurns - 1,
            maxTurns,
            onEvent,
          });
          if (salvageGate.incomplete && !incompleteReason) {
            incompleteReason = salvageGate.reason || 'Verification failed on the produced files.';
          }
        }
      } else if (filesWrittenByTools.size > 0 && fullAssistantOutput.trim()) {
        // Write any extra fenced blocks NOT already written by tool calls without synthesizing fallback templates
        const extraFiles = CodeArtifactWriter.extractFiles(fullAssistantOutput, normDir);
        const extraTouched: Array<{ path: string; relativePath: string; action: 'created' }> = [];
        for (const file of extraFiles) {
          if (!filesWrittenByTools.has(file.absolutePath)) {
            const dir = path.dirname(file.absolutePath);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(file.absolutePath, file.content, 'utf-8');
            filesWrittenByTools.add(file.absolutePath);
            extraTouched.push({
              path: file.absolutePath,
              relativePath: file.relativePath,
              action: 'created',
            });
          }
        }
        if (extraTouched.length > 0) {
          onEvent?.({ type: 'files_changed', directory: normDir, files: extraTouched });
          // Extra fenced files bypassed every tool batch, so nothing has
          // verified them yet. They must pass the SAME completion gate
          // (per-file verify + final project checks) before they can
          // support a "completed" verdict — previously this path wrote
          // files after the loop and completed with no verification at all.
          brainState.verifiedAfterLastEdit = false;
          brainState.editEpoch++;
          const extraGate = await evaluateBrainCompletionGate({
            workspaceDir: normDir,
            brainState,
            filesWrittenByTools,
            turn: maxTurns - 1,
            maxTurns,
            onEvent,
          });
          if (extraGate.incomplete && !incompleteReason) {
            incompleteReason = extraGate.reason || 'Verification failed on the produced files.';
          }
        }
      }

      // Auto-recover if the model produced zero text and zero file creations
      const nothingProduced =
        filesWrittenByTools.size === 0 &&
        fallbackWrittenCount === 0 &&
        !fullAssistantOutput.trim();

      if (nothingProduced && retryCount < 1) {
        const strongerFallback = liveChatModels.find((m) => m.id !== effectiveModel)?.id;
        if (strongerFallback) {
          onEvent?.({
            type: 'thought_delta',
            delta: `\n${effectiveModel} returned empty output with zero files created. Retrying automatically with ${strongerFallback}...\n`,
          });
          return this.runPrompt(projectPath, prompt, strongerFallback, onEvent, retryCount + 1, runOptions);
        }
      }

      if (nothingProduced) {
        const emptyErr = `\n\n**NVIDIA Agent Error:** \`${effectiveModel}\` returned an empty response without writing any files. Try switching the role model in Settings -> NVIDIA Model Command Center.`;
        onEvent?.({ type: 'text', content: emptyErr });
        onEvent?.({
          type: 'run_finished',
          success: false,
          status: 'failed',
          reason: emptyErr.trim(),
          remainingTodos: remainingBrainTodos(brainState).map((t) => t.title),
        });
        onEvent?.({ type: 'thought_ended' });
        return {
          success: false,
          output: emptyErr,
          status: 'failed',
          remainingTodos: remainingBrainTodos(brainState).map((t) => t.title),
        };
      }

      if (filesWrittenByTools.size > 0 && !fullAssistantOutput.trim()) {
        const createdSummary = `Updated ${filesWrittenByTools.size} file(s) in \`${normDir}\`: ${Array.from(
          filesWrittenByTools
        )
          .map((f) => `\`${path.relative(normDir, f).replace(/\\/g, '/')}\``)
          .join(', ')}.`;
        fullAssistantOutput = createdSummary;
        onEvent?.({ type: 'text', content: createdSummary });
      }

      // ---- Earned-completion verdict -------------------------------------
      // The loop may only report "completed" when it reached a verified
      // stopping point with nothing outstanding. Loop exhaustion, pending
      // plan steps, missing implementation, or unverified edits all end as
      // INCOMPLETE with the remaining steps attached for resume.
      const remainingTodos = remainingBrainTodos(brainState);
      const remainingTitles = remainingTodos.map((t) => t.title);
      if (!planOnly) {
        if (!finishedNaturally && !incompleteReason) {
          incompleteReason = `The turn budget (${maxTurns} turns) ran out before the task was completed.`;
        }
        if (remainingTodos.length > 0 && !incompleteReason) {
          incompleteReason = `${remainingTodos.length} plan step(s) were never completed.`;
        }
        if (actionRequired && filesWrittenByTools.size === 0 && !incompleteReason) {
          incompleteReason =
            'No files were created or modified for this implementation request.';
        }
        if (
          filesWrittenByTools.size > 0 &&
          !brainState.verifiedAfterLastEdit &&
          !incompleteReason
        ) {
          incompleteReason = 'Files were changed but final verification did not pass.';
        }
        if (
          filesWrittenByTools.size > 0 &&
          brainState.projectCheckPassedAtEpoch < brainState.editEpoch &&
          !incompleteReason
        ) {
          incompleteReason =
            'Files were changed but the final project-level build/test verification did not pass.';
        }
      }

      const status: AgentRunStatus = planOnly
        ? 'plan_ready'
        : incompleteReason
          ? 'incomplete'
          : 'completed';
      const success = status === 'completed' || status === 'plan_ready';

      if (status === 'incomplete') {
        const banner =
          `\n\n⚠️ **Run incomplete — this task is NOT finished.** ${incompleteReason}` +
          (remainingTitles.length > 0
            ? `\n\n**Remaining steps:**\n${remainingTitles.map((t) => `- ${t}`).join('\n')}`
            : '') +
          `\n\nAsk me to **continue** and I will resume from the remaining steps.`;
        fullAssistantOutput += banner;
        onEvent?.({ type: 'text', content: banner });
      }

      onEvent?.({
        type: 'run_finished',
        success,
        status,
        reason: incompleteReason || undefined,
        remainingTodos: remainingTitles,
      });
      onEvent?.({ type: 'thought_ended' });
      trajectoryStatus = status;
      return {
        success,
        output: fullAssistantOutput,
        status,
        remainingTodos: remainingTitles,
      };
    } catch (err: any) {
      const remainingTitles = (() => {
        try {
          return remainingBrainTodos(brainState).map((t) => t.title);
        } catch {
          return [] as string[];
        }
      })();
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        onEvent?.({
          type: 'run_finished',
          success: false,
          status: 'failed',
          reason: 'Generation stopped by user.',
          remainingTodos: remainingTitles,
        });
        onEvent?.({ type: 'thought_ended' });
        return {
          success: false,
          output: fullAssistantOutput || 'Generation stopped by user.',
          status: 'failed',
          remainingTodos: remainingTitles,
        };
      }
      const errMsg = `\n\n**NVIDIA Agent Error:** ${err?.message || err}`;
      onEvent?.({ type: 'text', content: errMsg });
      onEvent?.({
        type: 'run_finished',
        success: false,
        status: 'failed',
        reason: err?.message || String(err),
        remainingTodos: remainingTitles,
      });
      onEvent?.({ type: 'thought_ended' });
      return {
        success: false,
        output: err?.message || String(err),
        status: 'failed',
        remainingTodos: remainingTitles,
      };
    } finally {
      this.abortControllers.delete(controller);
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
      // Persist the run's trajectory (#9) — best-effort, never fatal.
      try {
        persistTrajectory(trajectoryRecorder, trajectoryStatus);
      } catch {}
    }
  }
}
