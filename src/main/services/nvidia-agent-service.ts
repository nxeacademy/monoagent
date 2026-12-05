import * as path from 'path';
import * as fs from 'fs';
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
  evaluateBrainCompletionGate,
  executeToolBatchParallel,
  isActionCodePrompt,
} from './agent-runtime';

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
    for (const entry of entries) {
      const res = await fetch(`${NVIDIA_NIM_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entry.key}` },
        body: JSON.stringify(reqBody),
        signal,
      });
      lastRes = res;
      lastKeyId = entry.id;
      if (res.status === 401 || res.status === 403) {
        this.settingsStore.markKeyInvalid(entry.id, `HTTP ${res.status}`);
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && entries.length > 1) {
        this.settingsStore.markKeyCooldown(entry.id, 60_000, `HTTP ${res.status}`);
        continue;
      }
      if (res.ok) this.settingsStore.markKeySuccess(entry.id);
      return { res, keyId: entry.id };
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
    if (this.activeAbortController) {
      try {
        this.activeAbortController.abort();
      } catch {}
      this.activeAbortController = null;
    }
  }

  public async runPrompt(
    projectPath: string,
    prompt: string,
    model?: string,
    onEvent?: (event: any) => void,
    retryCount: number = 0,
    runOptions?: AgentRunOptions
  ): Promise<{ success: boolean; output: string }> {
    const keyEntries = this.settingsStore.getNvidiaApiKeys();
    if (keyEntries.length === 0) {
      const msg =
        'NVIDIA API key is not configured. Open **Settings (`Ctrl+,`) -> NVIDIA Model Command Center** and add at least one `nvapi-...` key.';
      onEvent?.({ type: 'text', content: msg });
      return { success: false, output: msg };
    }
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
          : this.settingsStore.getPublicSettings().nvidiaModel;

    let effectiveModel = requestedModel;
    if (!effectiveModel || (liveModels.length > 0 && !liveModels.some((m) => m.id === effectiveModel))) {
      effectiveModel =
        (liveChatModels[0] || liveModels[0] || NVIDIA_CODING_MODELS[0]).id;
      this.settingsStore.updateSettings({ nvidiaModel: effectiveModel });
    }

    this.abortCurrentRun();
    const controller = new AbortController();
    this.activeAbortController = controller;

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
    let fullAssistantOutput = '';
    let enableTools = true;
    let lengthRetries = 0;
    let emptyNudgeCount = 0;
    const maxTurns = 24;
    const thinkState = { inThink: false };

    onEvent?.({
      type: 'thought',
      thought: `NVIDIA Agent (${effectiveModel}) inspecting ${path.basename(normDir)} and preparing edits...`,
    });

    try {
      for (let turn = 0; turn < maxTurns; turn++) {
        if (controller.signal.aborted) {
          throw new Error('Generation aborted by user.');
        }

        const reqBody: Record<string, any> = {
          model: effectiveModel,
          messages,
          stream: true,
          temperature: 0.2,
          max_tokens: 16384,
        };
        if (enableTools) {
          reqBody.tools = UniversalToolEngine.getToolDefinitions();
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

          while (true) {
            const { done, value } = await reader.read();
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
          const hasExtractedCode =
            CodeArtifactWriter.extractFiles(fullAssistantOutput, normDir).length > 0;
          const missingActionOutput =
            isActionCodePrompt(prompt) && filesWrittenByTools.size === 0 && !hasExtractedCode;

          if (finishReason === 'length' && lengthRetries < 2) {
            lengthRetries++;
            messages.push({ role: 'assistant', content: turnContent || '...' });
            messages.push({
              role: 'user',
              content: `Your previous response hit the token limit. Continue right now and finish creating all remaining runnable code files inside "${normDir}".`,
            });
            continue;
          }

          if ((!turnContent.trim() || missingActionOutput) && emptyNudgeCount < 2) {
            emptyNudgeCount++;
            if (turnContent.trim()) {
              messages.push({ role: 'assistant', content: turnContent });
            }
            if (emptyNudgeCount === 2 && enableTools) {
              // Some NIM models stall or emit empty responses when tools=auto is supplied; switch to fenced code block synthesis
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

          const gate = await evaluateBrainCompletionGate({
            workspaceDir: normDir,
            brainState,
            filesWrittenByTools,
            turn,
            maxTurns,
            onEvent,
          });
          if (gate.shouldContinue && gate.correctionPrompt) {
            if (turnContent.trim()) {
              messages.push({ role: 'assistant', content: turnContent });
            }
            messages.push({ role: 'user', content: gate.correctionPrompt });
            continue;
          }

          // Final verified response without tool calls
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

      // Safety-net extraction ONLY if no files were written via native tool calls
      let fallbackWrittenCount = 0;
      if (filesWrittenByTools.size === 0 && fullAssistantOutput.trim()) {
        const extracted = CodeArtifactWriter.syncFilesToDisk(fullAssistantOutput, normDir, prompt);
        fallbackWrittenCount = extracted.length;
        for (const f of extracted) {
          const notice = `\n> ✅ *Created:* \`${f.relativePath}\` (${f.bytes} bytes)\n`;
          fullAssistantOutput += notice;
          onEvent?.({ type: 'text', content: notice });
        }
        if (extracted.length > 0) {
          onEvent?.({
            type: 'files_changed',
            directory: normDir,
            files: extracted.map((f) => ({
              path: f.absolutePath,
              relativePath: f.relativePath,
              action: 'created',
            })),
          });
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
          return this.runPrompt(projectPath, prompt, strongerFallback, onEvent, retryCount + 1);
        }
      }

      if (nothingProduced) {
        const emptyErr = `\n\n**NVIDIA Agent Error:** \`${effectiveModel}\` returned an empty response without writing any files. Try switching the role model in Settings -> NVIDIA Model Command Center.`;
        onEvent?.({ type: 'text', content: emptyErr });
        onEvent?.({ type: 'thought_ended' });
        return { success: false, output: emptyErr };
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

      onEvent?.({ type: 'thought_ended' });
      return {
        success: true,
        output: fullAssistantOutput,
      };
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        onEvent?.({ type: 'thought_ended' });
        return { success: false, output: fullAssistantOutput || 'Generation stopped by user.' };
      }
      const errMsg = `\n\n**NVIDIA Agent Error:** ${err?.message || err}`;
      onEvent?.({ type: 'text', content: errMsg });
      onEvent?.({ type: 'thought_ended' });
      return { success: false, output: err?.message || String(err) };
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }
}
