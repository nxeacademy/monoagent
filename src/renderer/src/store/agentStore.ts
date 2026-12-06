import { create } from 'zustand';
import {
  AgentMessage,
  AgentProvider,
  ChatSessionRecord,
  ContextFileAttachment,
  DEFAULT_NVIDIA_MODEL,
  DEFAULT_ROLE_MODELS,
  ModelConfig,
  NvidiaKeyInfo,
  ApprovalRequest,
  QueuedPrompt,
  RoleModelMap,
  SpecialistRole,
  TaskStep,
  ToolCall,
  TouchedFile,
} from '@shared/types';
import { CLAUDE_AGENT_SKILLS, SkillId, detectAutoSkill } from '@shared/skills';
import { SPECIALIST_REGISTRY } from '@shared/specialists';
import { useWorkspaceStore } from './workspaceStore';
import { sound } from '../utils/audioFeedback';

/** Crash-safe resume (#13): while a run is in flight, a record lives in
 *  localStorage. A clean finish removes/settles it; if the app dies
 *  mid-run the record still says "running" at next launch and the UI
 *  offers Resume instead of silently losing the task. */
const INFLIGHT_KEY = 'monoagent.inflight-run';
export interface InflightRunRecord {
  prompt: string;
  projectPath: string;
  sessionId: string;
  startedAt: number;
  status: 'running' | 'ended';
  remainingTodos?: string[];
}
function readInflightRecord(): InflightRunRecord | null {
  try {
    const raw = localStorage.getItem(INFLIGHT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.prompt === 'string' ? (parsed as InflightRunRecord) : null;
  } catch {
    return null;
  }
}
function writeInflightRecord(record: InflightRunRecord | null): void {
  try {
    if (record) localStorage.setItem(INFLIGHT_KEY, JSON.stringify(record));
    else localStorage.removeItem(INFLIGHT_KEY);
  } catch {}
}

function collectWorkspaceFileMap(nodes: any[], map = new Map<string, string>()): Map<string, string> {
  for (const node of nodes || []) {
    if (!node.isDirectory && node.path && node.name) {
      map.set(node.name.toLowerCase(), node.path);
    }
    if (Array.isArray(node.children)) {
      collectWorkspaceFileMap(node.children, map);
    }
  }
  return map;
}

export type LiveTodoStatus = 'pending' | 'in_progress' | 'completed' | 'verified' | 'failed';

/** Live agent-driven todo (Claude Code TodoWrite pattern) shown pinned in chat. */
export interface LiveTodo {
  id: string;
  title: string;
  specialist?: string;
  status: LiveTodoStatus;
  detail?: string;
  startedAt?: number;
  createdAt: number;
  updatedAt: number;
  verifyFailures: number;
}

interface AgentState {
  messages: AgentMessage[];
  sessions: ChatSessionRecord[];
  sessionId: string;
  activeProjectPath: string;
  provider: AgentProvider;
  activeSpecialist: SpecialistRole;
  /** Agent mode (#20): orchestrator = all tools, architect = read-only,
   *  debug = read + shell without file mutation. */
  agentMode: 'orchestrator' | 'architect' | 'debug';
  setAgentMode: (mode: 'orchestrator' | 'architect' | 'debug') => void;
  activeSkill: SkillId | null;
  nvidiaModel: string;
  roleModels: RoleModelMap;
  nvidiaModels: ModelConfig[];
  nvidiaKeys: NvidiaKeyInfo[];
  encryptionAvailable: boolean;
  nvidiaApiKeySet: boolean;
  nvidiaApiKeyMasked?: string;
  isRunning: boolean;
  isAborted: boolean;
  currentThought: string | null;
  thoughtStartedAt: number | null;
  currentToolCalls: ToolCall[];
  activeTurnTouchedFiles: TouchedFile[];
  currentTaskSteps: TaskStep[];
  liveTodos: LiveTodo[];
  liveTodosProjectPath: string;
  contextFiles: ContextFileAttachment[];
  queuedPrompts: QueuedPrompt[];
  pendingApproval: ApprovalRequest | null;
  approvalQueue: ApprovalRequest[];
  tokensUsed: number;
  promptTokens: number;
  completionTokens: number;
  /** Live run budget (#10): turn x/max, estimated context tokens, whether
   *  mid-run compaction has fired. */
  runBudget: { turn: number; maxTurns: number; estContextTokens: number; compacted: boolean } | null;
  /** Last NVIDIA key rotation (#10) — shown in the telemetry strip. */
  lastKeyRotation: { at: number; reason: string } | null;

  addTokens: (prompt: number, completion: number) => void;
  resetTokens: () => void;
  setRunBudget: (budget: { turn: number; maxTurns: number; estContextTokens: number; compacted: boolean } | null) => void;
  noteKeyRotation: (reason: string) => void;
  /** Crash-safe resume (#13): a run that was in flight when the app died. */
  interruptedRun: InflightRunRecord | null;
  checkInterruptedRun: () => void;
  dismissInterruptedRun: () => void;
  resumeInterruptedRun: () => Promise<void>;
  setActiveSpecialist: (role: SpecialistRole) => void;
  setActiveSkill: (skill: SkillId | null) => void;
  setNvidiaModel: (model: string) => void;
  setRoleModel: (role: SpecialistRole, model: string) => void;
  setNvidiaModels: (models: ModelConfig[]) => void;
  refreshNvidiaModels: (candidateKey?: string) => Promise<ModelConfig[]>;
  loadSettings: () => Promise<void>;
  saveSettings: (update: {
    nvidiaModel?: string;
    nvidiaApiKey?: string;
    removeNvidiaKeyId?: string;
    roleModels?: Partial<RoleModelMap>;
  }) => Promise<void>;
  setIsRunning: (running: boolean) => void;
  setCurrentThought: (thought: string | null) => void;
  appendThought: (chunk: string) => void;
  setCurrentToolCalls: (tools: ToolCall[]) => void;
  addToolCall: (tool: ToolCall) => void;
  updateToolCall: (id: string, update: Partial<ToolCall>) => void;
  appendToolOutput: (id: string, chunk: string) => void;
  addTouchedFiles: (files: TouchedFile[]) => void;
  setCurrentTaskSteps: (steps: TaskStep[]) => void;
  syncTaskPlan: (steps: TaskStep[]) => void;
  applyVerifyResult: (result: { success: boolean; summary?: string }) => void;
  hydrateLiveTodos: (projectPath: string, items: any[]) => void;
  clearLiveTodos: () => void;
  flushStreamBuffers: () => void;
  addContextFile: (file: ContextFileAttachment) => void;
  removeContextFile: (filePath: string) => void;
  clearContextFiles: () => void;
  enqueuePrompt: (text: string, images?: string[]) => void;
  removeQueuedPrompt: (id: string) => void;
  setPendingApproval: (req: ApprovalRequest | null) => void;
  addMessage: (msg: AgentMessage) => void;
  updateLastAssistantMessage: (chunk: string) => void;
  updateMessageById: (id: string, chunk: string) => void;
  setMessageContentById: (id: string, content: string) => void;
  setMessageToolCallsById: (id: string, toolCalls: ToolCall[]) => void;
  clearMessages: () => void;

  // Persistent multi-session lifecycle
  loadSessionsForProject: (projectPath: string) => Promise<void>;
  createNewSession: (projectPath?: string) => void;
  switchSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => Promise<void>;
  forkFromMessage: (messageId: string) => void;
  persistCurrentSession: (projectPath?: string) => Promise<void>;
  /** Combined rewind (#5): drop the turn that owns this checkpoint (and
   *  everything after it) from the conversation. Code rollback is done by
   *  the caller via git.rollbackCheckpoint. Returns true when a turn was
   *  actually rewound. */
  rewindToCheckpoint: (checkpointHash: string) => boolean;

  sendPrompt: (
    projectPath: string,
    text: string,
    images?: string[],
    overrideContextFiles?: ContextFileAttachment[]
  ) => Promise<void>;
  editAndResend: (projectPath: string, messageId: string, newText: string) => Promise<void>;
  regenerateFrom: (projectPath: string, assistantMessageId: string) => Promise<void>;
  abortPrompt: () => Promise<void>;
  respondApproval: (approved: boolean) => Promise<void>;
}

function makeSessionId(): string {
  return `ses_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// ---------------------------------------------------------------------------
// Stream coalescing (chat-panel glitch fix): token/tool-output deltas are
// buffered and flushed in batches (~50 ms) so a fast stream produces ~20
// store updates per second instead of one per token — no re-render storms,
// no scroll thrash. Buffers always flush before structural updates.
// ---------------------------------------------------------------------------
const pendingTextById = new Map<string, string>();
let textFlushTimer: ReturnType<typeof setTimeout> | null = null;
const pendingToolOutputById = new Map<string, string>();
let toolFlushTimer: ReturnType<typeof setTimeout> | null = null;

function flushTextBuffers(): void {
  if (textFlushTimer) {
    clearTimeout(textFlushTimer);
    textFlushTimer = null;
  }
  if (pendingTextById.size === 0) return;
  const entries = Array.from(pendingTextById.entries());
  pendingTextById.clear();
  useAgentStore.setState((state) => {
    let messages = state.messages;
    for (const [id, chunk] of entries) {
      if (id === '__last__') {
        const last = messages[messages.length - 1];
        if (last && last.role === 'assistant') {
          messages = [...messages];
          messages[messages.length - 1] = { ...last, content: last.content + chunk };
        }
      } else {
        messages = messages.map((m) => (m.id === id ? { ...m, content: m.content + chunk } : m));
      }
    }
    return { messages };
  });
}

function scheduleTextFlush(): void {
  if (textFlushTimer) return;
  textFlushTimer = setTimeout(flushTextBuffers, 50);
}

function flushToolOutputBuffers(onlyId?: string): void {
  if (toolFlushTimer) {
    clearTimeout(toolFlushTimer);
    toolFlushTimer = null;
  }
  if (pendingToolOutputById.size === 0) return;
  const entries = Array.from(pendingToolOutputById.entries()).filter(
    ([id]) => !onlyId || id === onlyId
  );
  for (const [id] of entries) pendingToolOutputById.delete(id);
  if (entries.length === 0) return;
  useAgentStore.setState((state) => ({
    currentToolCalls: state.currentToolCalls.map((t) => {
      const chunk = entries.find(([id]) => id === t.id)?.[1];
      if (!chunk) return t;
      const combined = (t.output || '') + chunk;
      return { ...t, output: combined.length > 24000 ? combined.slice(-24000) : combined };
    }),
  }));
}

function scheduleToolOutputFlush(): void {
  if (toolFlushTimer) return;
  toolFlushTimer = setTimeout(() => flushToolOutputBuffers(), 75);
}

// Live-todo persistence → <workspace>/.monoagent/todos.json via plan service.
let persistTodosTimer: ReturnType<typeof setTimeout> | null = null;
function persistLiveTodos(): void {
  if (persistTodosTimer) clearTimeout(persistTodosTimer);
  persistTodosTimer = setTimeout(() => {
    try {
      const s = useAgentStore.getState();
      if (!s.liveTodosProjectPath) return;
      const items = s.liveTodos.map((t) => ({
        id: t.id,
        title: t.title,
        specialist: t.specialist,
        status: t.status === 'in_progress' ? 'active' : t.status,
        detail: t.detail,
        startedAt: t.startedAt,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      }));
      (window as any).monoagent?.features?.planSaveTodos?.(items)?.catch?.(() => {});
    } catch {}
  }, 300);
}

export const useAgentStore = create<AgentState>((set, get) => ({
  messages: [],
  sessions: [],
  sessionId: makeSessionId(),
  activeProjectPath: '',
  provider: 'nvidia',
  activeSpecialist: 'orchestrator',
  agentMode: 'orchestrator' as const,
  setAgentMode: (agentMode) => set({ agentMode }),
  activeSkill: null,
  nvidiaModel: DEFAULT_NVIDIA_MODEL,
  roleModels: { ...DEFAULT_ROLE_MODELS },
  nvidiaModels: [],
  nvidiaKeys: [],
  encryptionAvailable: true,
  nvidiaApiKeySet: false,
  nvidiaApiKeyMasked: undefined,
  isRunning: false,
  isAborted: false,
  currentThought: null,
  thoughtStartedAt: null,
  currentToolCalls: [],
  activeTurnTouchedFiles: [],
  currentTaskSteps: [],
  liveTodos: [],
  liveTodosProjectPath: '',
  contextFiles: [],
  queuedPrompts: [],
  pendingApproval: null,
  approvalQueue: [],
  tokensUsed: 0,
  promptTokens: 0,
  completionTokens: 0,

  addTokens: (prompt, completion) =>
    set((state) => ({
      tokensUsed: state.tokensUsed + prompt + completion,
      promptTokens: state.promptTokens + prompt,
      completionTokens: state.completionTokens + completion,
    })),
  resetTokens: () => set({ tokensUsed: 0, promptTokens: 0, completionTokens: 0 }),
  runBudget: null,
  lastKeyRotation: null,
  setRunBudget: (runBudget) =>
    set((state) => ({
      runBudget: runBudget
        ? { ...runBudget, compacted: Boolean(state.runBudget?.compacted || runBudget.compacted) }
        : null,
    })),
  noteKeyRotation: (reason) => set({ lastKeyRotation: { at: Date.now(), reason } }),

  interruptedRun: null,
  checkInterruptedRun: () => {
    const record = readInflightRecord();
    // Only a record still marked "running" means the previous process
    // died mid-run; "ended" records were settled by the run itself.
    set({ interruptedRun: record && record.status === 'running' ? record : null });
  },
  dismissInterruptedRun: () => {
    writeInflightRecord(null);
    set({ interruptedRun: null });
  },
  resumeInterruptedRun: async () => {
    const record = get().interruptedRun;
    if (!record) return;
    writeInflightRecord(null);
    set({ interruptedRun: null });
    const remaining = get().currentTaskSteps.filter((s) => s.status === 'pending' || s.status === 'active');
    const remainingTitles = remaining.map((s) => s.title);
    await get().sendPrompt(
      record.projectPath,
      `Continue the interrupted task: "${record.prompt}". The app was closed before it finished.${
        remainingTitles.length > 0
          ? ` Remaining steps from the task list: ${remainingTitles.join('; ')}. Pick up from the first unfinished step; verify the current state of the files before editing.`
          : ' Inspect the current state of the files first, then finish whatever remains.'
      }`
    );
  },

  setActiveSpecialist: (role) => set({ activeSpecialist: role }),
  setActiveSkill: (skill) => set({ activeSkill: skill }),

  setNvidiaModel: (model) => {
    set({ nvidiaModel: model });
    window.monoagent.settings?.save?.({ nvidiaModel: model }).catch(() => {});
  },

  setRoleModel: (role, model) => {
    const next = { ...get().roleModels, [role]: model };
    set({ roleModels: next, ...(role === 'orchestrator' ? { nvidiaModel: model } : {}) });
    window.monoagent.settings?.save?.({ roleModels: { [role]: model } }).catch(() => {});
  },

  setNvidiaModels: (models) => set({ nvidiaModels: models }),

  refreshNvidiaModels: async (candidateKey?: string) => {
    try {
      const models = await window.monoagent.settings?.getNvidiaModels?.(candidateKey);
      if (Array.isArray(models) && models.length > 0) {
        set((state) => {
          const currentExists = models.some((m) => m.id === state.nvidiaModel);
          const nextModel = currentExists ? state.nvidiaModel : models[0].id;
          return { nvidiaModels: models, nvidiaModel: nextModel };
        });
        return models;
      }
    } catch {}
    return get().nvidiaModels;
  },

  loadSettings: async () => {
    try {
      const s = await window.monoagent.settings?.get?.();
      if (s) {
        set({
          provider: 'nvidia',
          nvidiaModel: s.nvidiaModel || DEFAULT_NVIDIA_MODEL,
          roleModels: s.roleModels || { ...DEFAULT_ROLE_MODELS },
          nvidiaKeys: s.nvidiaKeys || [],
          encryptionAvailable: s.encryptionAvailable !== false,
          nvidiaApiKeySet: Boolean(s.nvidiaApiKeySet),
          nvidiaApiKeyMasked: s.nvidiaApiKeyMasked,
        });
        get().refreshNvidiaModels().catch(() => {});
      }
    } catch {}
  },

  saveSettings: async (update) => {
    try {
      const s = await window.monoagent.settings?.save?.(update);
      if (s) {
        set({
          provider: 'nvidia',
          nvidiaModel: s.nvidiaModel || get().nvidiaModel,
          roleModels: s.roleModels || get().roleModels,
          nvidiaKeys: s.nvidiaKeys || [],
          encryptionAvailable: s.encryptionAvailable !== false,
          nvidiaApiKeySet: Boolean(s.nvidiaApiKeySet),
          nvidiaApiKeyMasked: s.nvidiaApiKeyMasked,
        });
        if (s.nvidiaApiKeySet) {
          await get().refreshNvidiaModels();
        }
      }
    } catch {}
  },

  setIsRunning: (running) => {
    if (!running) flushTextBuffers();
    set({ isRunning: running });
  },

  setCurrentThought: (thought) => set({ currentThought: thought }),

  appendThought: (chunk) => {
    set((state) => {
      const prev = state.currentThought;
      if (
        !prev ||
        (prev.endsWith('...') &&
          (prev.includes('initializing inside') || prev.includes('waiting for')))
      ) {
        return { currentThought: chunk };
      }
      return { currentThought: prev + chunk };
    });
  },

  setCurrentToolCalls: (tools) => set({ currentToolCalls: tools }),
  setCurrentTaskSteps: (steps) => set({ currentTaskSteps: steps }),

  syncTaskPlan: (steps) => {
    const prev = get().liveTodos;
    const usedPrev = new Set<number>();
    const now = Date.now();
    const next: LiveTodo[] = (steps || []).map((st, idx) => {
      let pi = prev.findIndex((p, i) => !usedPrev.has(i) && p.id === st.id);
      if (pi < 0) pi = prev.findIndex((p, i) => !usedPrev.has(i) && p.title === st.title);
      const p = pi >= 0 ? (usedPrev.add(pi), prev[pi]) : undefined;
      let status: LiveTodoStatus =
        st.status === 'active' ? 'in_progress' : (st.status as LiveTodoStatus);
      // Verified is sticky: an agent re-listing a verified step as completed
      // must not downgrade it. Only an explicit re-activation reopens it.
      if (p?.status === 'verified' && status === 'completed') status = 'verified';
      return {
        id: st.id || p?.id || `todo_${idx}_${now}`,
        title: st.title,
        specialist: (st as any).specialist || p?.specialist,
        status,
        detail:
          status === 'failed'
            ? st.result || p?.detail
            : status === 'verified'
              ? p?.detail
              : undefined,
        startedAt: status === 'in_progress' ? p?.startedAt || now : p?.startedAt,
        createdAt: p?.createdAt || now,
        updatedAt: now,
        verifyFailures: p?.verifyFailures || 0,
      };
    });
    // Auto-advance: if nothing is in progress but unfinished work remains
    // after a finished step, activate the next pending step — no clicks.
    if (!next.some((t) => t.status === 'in_progress')) {
      const cand = next.find((t) => t.status === 'pending');
      if (cand && next.some((t) => t.status === 'completed' || t.status === 'verified')) {
        cand.status = 'in_progress';
        cand.startedAt = cand.startedAt || now;
      }
    }
    set({ liveTodos: next, currentTaskSteps: steps });
    persistLiveTodos();
  },

  applyVerifyResult: ({ success, summary }) => {
    const todos = get().liveTodos;
    if (!todos.length) return;
    const note =
      (summary || '')
        .split('\n')
        .map((l) => l.trim())
        .find((l) => l.length > 0)
        ?.slice(0, 160) || '';
    const now = Date.now();
    if (success) {
      set({
        liveTodos: todos.map((t) =>
          t.status === 'completed'
            ? { ...t, status: 'verified' as LiveTodoStatus, detail: note || 'Verified', updatedAt: now }
            : t
        ),
      });
    } else {
      const next = [...todos];
      // The verify gate checks just-finished work: prefer the LAST completed
      // step (its code is what failed); fall back to the in-progress step
      // only when nothing has completed yet.
      let idx = -1;
      for (let i = next.length - 1; i >= 0; i--) {
        if (next[i].status === 'completed' || next[i].status === 'verified') {
          idx = i;
          break;
        }
      }
      if (idx < 0) idx = next.findIndex((t) => t.status === 'in_progress');
      if (idx >= 0) {
        const t = { ...next[idx] };
        t.verifyFailures = (t.verifyFailures || 0) + 1;
        t.detail = note || 'Verification failed';
        // Bounded: after 3 failed verifications the step is Failed (Retry in
        // the panel); before that it returns to In Progress for the fix pass.
        t.status = t.verifyFailures >= 3 ? 'failed' : 'in_progress';
        if (t.status === 'in_progress' && !t.startedAt) t.startedAt = now;
        t.updatedAt = now;
        next[idx] = t;
        set({ liveTodos: next });
      }
    }
    persistLiveTodos();
  },

  hydrateLiveTodos: (projectPath, items) => {
    if (!projectPath) return;
    const state = get();
    if (state.liveTodosProjectPath === projectPath && state.liveTodos.length > 0) return;
    const mapped: LiveTodo[] = (items || []).map((raw: any, idx: number) => ({
      id: String(raw?.id || `todo_${idx}`),
      title: String(raw?.title || 'Step'),
      specialist: raw?.specialist,
      status: (raw?.status === 'active' ? 'in_progress' : raw?.status || 'pending') as LiveTodoStatus,
      detail: raw?.detail,
      startedAt: raw?.startedAt,
      createdAt: typeof raw?.createdAt === 'number' ? raw.createdAt : Date.now(),
      updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : Date.now(),
      verifyFailures: 0,
    }));
    set({ liveTodos: mapped, liveTodosProjectPath: projectPath });
  },

  clearLiveTodos: () => {
    set({ liveTodos: [] });
    persistLiveTodos();
  },

  addContextFile: (file) =>
    set((state) => {
      if (state.contextFiles.some((f) => f.path.toLowerCase() === file.path.toLowerCase())) {
        return state;
      }
      return { contextFiles: [...state.contextFiles, file] };
    }),

  removeContextFile: (filePath) =>
    set((state) => ({
      contextFiles: state.contextFiles.filter((f) => f.path !== filePath),
    })),

  clearContextFiles: () => set({ contextFiles: [] }),

  enqueuePrompt: (text, images) => {
    const clean = text.trim();
    if (!clean && (!images || images.length === 0)) return;
    const item: QueuedPrompt = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: clean,
      images,
      contextFiles: [...get().contextFiles],
      createdAt: Date.now(),
    };
    set((state) => ({
      queuedPrompts: [...state.queuedPrompts, item],
      contextFiles: [],
    }));
    sound.playClick();
  },

  removeQueuedPrompt: (id) =>
    set((state) => ({
      queuedPrompts: state.queuedPrompts.filter((q) => q.id !== id),
    })),

  // Approvals are shown one at a time, in arrival order. A second request
  // must NEVER overwrite an unanswered one — the overwritten request would
  // hang the agent run until the main-process safety timeout.
  setPendingApproval: (req) =>
    set((state) => {
      if (!req) return { pendingApproval: null, approvalQueue: [] };
      if (!state.pendingApproval) return { pendingApproval: req };
      if (state.pendingApproval.id === req.id) return {};
      return { approvalQueue: [...state.approvalQueue, req] };
    }),

  addToolCall: (tool) => {
    flushTextBuffers();
    set((state) => {
      const existingIdx = state.currentToolCalls.findIndex((t) => t.id === tool.id);
      if (existingIdx !== -1) {
        const updated = [...state.currentToolCalls];
        const existing = updated[existingIdx];
        updated[existingIdx] = {
          ...existing,
          ...tool,
          name: tool.name && tool.name !== 'tool' ? tool.name : existing.name,
          input:
            tool.input && Object.keys(tool.input).length > 0 ? tool.input : existing.input,
          status: tool.status || existing.status,
        };
        return { currentToolCalls: updated };
      }
      return { currentToolCalls: [...state.currentToolCalls, tool] };
    });
  },

  updateToolCall: (id, update) => {
    flushTextBuffers();
    flushToolOutputBuffers(id);
    set((state) => ({
      currentToolCalls: state.currentToolCalls.map((t) =>
        t.id === id ? { ...t, ...update } : t
      ),
    }));
  },

  appendToolOutput: (id, chunk) => {
    if (!id || !chunk) return;
    // Coalesced: buffer per tool id, flush ~every 75 ms (see buffer helpers).
    pendingToolOutputById.set(id, (pendingToolOutputById.get(id) || '') + chunk);
    scheduleToolOutputFlush();
  },

  addTouchedFiles: (files) => {
    if (!Array.isArray(files) || files.length === 0) return;
    set((state) => {
      const merged = new Map<string, TouchedFile>();
      for (const existing of state.activeTurnTouchedFiles) {
        merged.set((existing.relativePath || existing.path).toLowerCase(), existing);
      }
      for (const next of files) {
        if (next && (next.path || next.relativePath)) {
          merged.set((next.relativePath || next.path).toLowerCase(), next);
        }
      }
      return { activeTurnTouchedFiles: Array.from(merged.values()) };
    });
  },

  rewindToCheckpoint: (checkpointHash) => {
    const state = get();
    const idx = state.messages.findIndex((m) => (m as any).checkpointHash === checkpointHash);
    if (idx < 0) return false;
    // The checkpoint was taken BEFORE this turn: rewind removes the turn's
    // user prompt, its assistant reply, and everything that followed.
    let cut = idx;
    for (let i = idx - 1; i >= 0; i--) {
      if (state.messages[i].role === 'user') {
        cut = i;
        break;
      }
    }
    set({
      messages: state.messages.slice(0, cut),
      currentToolCalls: [],
      currentTaskSteps: [],
      activeTurnTouchedFiles: [],
    });
    get().persistCurrentSession().catch(() => {});
    return true;
  },

  addMessage: (msg) => {
    flushTextBuffers();
    set((state) => ({ messages: [...state.messages, msg] }));
  },

  updateLastAssistantMessage: (chunk) => {
    if (!chunk) return;
    // Coalesced streaming (chat glitch fix): buffer + flush every ~50 ms.
    pendingTextById.set('__last__', (pendingTextById.get('__last__') || '') + chunk);
    scheduleTextFlush();
  },

  updateMessageById: (id, chunk) => {
    if (!id || !chunk) return;
    pendingTextById.set(id, (pendingTextById.get(id) || '') + chunk);
    scheduleTextFlush();
  },

  flushStreamBuffers: () => {
    flushTextBuffers();
    flushToolOutputBuffers();
  },

  setMessageContentById: (id, content) => {
    set((state) => ({
      messages: state.messages.map((m) => (m.id === id ? { ...m, content } : m)),
    }));
  },

  setMessageToolCallsById: (id, toolCalls) => {
    set((state) => ({
      messages: state.messages.map((m) => (m.id === id ? { ...m, toolCalls } : m)),
    }));
  },

  clearMessages: () => {
    const newId = makeSessionId();
    window.monoagent.agent?.resetSession?.().catch(() => {});
    set({
      sessionId: newId,
      messages: [],
      currentToolCalls: [],
      activeTurnTouchedFiles: [],
      currentTaskSteps: [],
      currentThought: null,
      thoughtStartedAt: null,
    });
  },

  loadSessionsForProject: async (projectPath: string) => {
    if (!projectPath) return;
    try {
      const list = (await window.monoagent.memory?.getSessions?.(projectPath)) || [];
      set({
        activeProjectPath: projectPath,
        sessions: list,
      });
    } catch {}
  },

  createNewSession: (projectPath?: string) => {
    const targetPath = projectPath || get().activeProjectPath || useWorkspaceStore.getState().activeProject?.path || '';
    const id = makeSessionId();
    window.monoagent.agent?.resetSession?.().catch(() => {});
    set({
      sessionId: id,
      activeProjectPath: targetPath,
      messages: [],
      currentToolCalls: [],
      activeTurnTouchedFiles: [],
      currentThought: null,
      thoughtStartedAt: null,
    });
  },

  switchSession: (sessionId: string) => {
    const target = get().sessions.find((s) => s.id === sessionId);
    if (!target) return;
    set({
      sessionId: target.id,
      activeProjectPath: target.projectPath,
      messages: target.messages || [],
      currentToolCalls: [],
      activeTurnTouchedFiles: [],
      currentThought: null,
      thoughtStartedAt: null,
    });
  },

  deleteSession: async (sessionId: string) => {
    try {
      await window.monoagent.memory?.deleteSession?.(sessionId);
    } catch {}
    set((state) => {
      const nextSessions = state.sessions.filter((s) => s.id !== sessionId);
      const deletingActive = state.sessionId === sessionId;
      return {
        sessions: nextSessions,
        ...(deletingActive
          ? {
              sessionId: makeSessionId(),
              messages: [],
              currentToolCalls: [],
              activeTurnTouchedFiles: [],
            }
          : {}),
      };
    });
  },

  forkFromMessage: (messageId: string) => {
    const state = get();
    const idx = state.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;
    const sliced = state.messages.slice(0, idx + 1);
    const newId = makeSessionId();
    const forked = sliced.map((m) => ({ ...m, sessionId: newId }));
    set({
      sessionId: newId,
      messages: forked,
      currentToolCalls: [],
      activeTurnTouchedFiles: [],
      currentThought: null,
    });
    get().persistCurrentSession().catch(() => {});
  },

  persistCurrentSession: async (projectPath?: string) => {
    const state = get();
    const projPath =
      projectPath ||
      state.activeProjectPath ||
      useWorkspaceStore.getState().activeProject?.path ||
      '';
    if (!projPath || state.messages.length === 0) return;

    const firstUser = state.messages.find((m) => m.role === 'user');
    const title = firstUser
      ? firstUser.content.replace(/\s+/g, ' ').trim().slice(0, 46) || 'Untitled Chat'
      : 'Chat Session';
    const activeModel = state.roleModels[state.activeSpecialist] || state.nvidiaModel;

    const record: ChatSessionRecord = {
      id: state.sessionId,
      projectPath: projPath,
      title,
      provider: state.provider,
      modelId: activeModel,
      messages: state.messages,
      createdAt: state.messages[0]?.timestamp || Date.now(),
      updatedAt: Date.now(),
    };

    try {
      await window.monoagent.memory?.saveSession?.(record);
      set((s) => {
        const idx = s.sessions.findIndex((item) => item.id === record.id);
        const updated =
          idx >= 0
            ? s.sessions.map((item) => (item.id === record.id ? record : item))
            : [record, ...s.sessions];
        return {
          activeProjectPath: projPath,
          sessions: updated.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 40),
        };
      });
    } catch {}
  },

  sendPrompt: async (
    projectPath: string,
    text: string,
    images?: string[],
    overrideContextFiles?: ContextFileAttachment[]
  ) => {
    if (!text.trim()) return;

    // Queue automatically if another run is currently active!
    if (get().isRunning) {
      get().enqueuePrompt(text, images);
      return;
    }

    const activeContextFiles = overrideContextFiles
      ? [...overrideContextFiles]
      : [...get().contextFiles];
    if (!overrideContextFiles) {
      set({ contextFiles: [] });
    }

    // Plan-only ONLY when explicitly requested via the /plan command (or the
    // Plan Mode toggle in the main process). Plain text starting with "plan "
    // (e.g. "plan and build my site") is a normal implementation request and
    // must run end-to-end — previously it silently produced only a plan and
    // then presented the run as complete.
    const isPlan = text.startsWith('/plan');
    let skillId = get().activeSkill;
    let enrichedPrompt = text;

    // /remember (#14): capture a correction/fact WITHOUT an agent run —
    // it lands in the project MONOAGENT.md (where the constitution gate
    // enforces it) and in the Memory Vault.
    if (/^\/remember\b/i.test(text)) {
      const note = text.replace(/^\/remember\s*/i, '').trim();
      const now = Date.now();
      get().addMessage({
        id: `msg_${now}`,
        sessionId: get().sessionId,
        role: 'user',
        content: text,
        timestamp: now,
      });
      const savedTo: string[] = [];
      if (note && projectPath) {
        try {
          const mdPath = `${projectPath.replace(/\\/g, '/')}/MONOAGENT.md`;
          let existing = '';
          try {
            existing = String((await window.monoagent.fs.readFile(mdPath)) || '');
          } catch {}
          const entry = `- ${note}`;
          const updated = /##\s*Learnings/i.test(existing)
            ? existing.replace(/(##\s*Learnings[^\n]*\n)/i, `$1${entry}\n`)
            : `${existing.trimEnd()}${existing.trim() ? '\n\n' : ''}## Learnings\n\n${entry}\n`;
          await window.monoagent.fs.writeFile(mdPath, updated);
          savedTo.push('MONOAGENT.md');
        } catch {}
        try {
          await window.monoagent.memory.saveMemory({
            id: `mem_${now}`,
            projectId: projectPath,
            category: 'convention',
            title: note.slice(0, 60),
            content: note,
            pinned: true,
            createdAt: now,
          });
          savedTo.push('Memory Vault');
        } catch {}
      }
      get().addMessage({
        id: `msg_${now + 1}`,
        sessionId: get().sessionId,
        role: 'system',
        content: note
          ? `🧠 **Remembered:** "${note}" — saved to ${savedTo.length > 0 ? savedTo.join(' + ') : 'nowhere (no project open or write failed)'}. Future runs in this project will follow it.`
          : 'Usage: `/remember <the rule or fact to remember>`',
        timestamp: now + 1,
      });
      return;
    }

    if (isPlan) {
      skillId = 'architect-scaffold';
      const planTopic = text.replace(/^\/plan\s*/i, '').trim();
      enrichedPrompt = `[PLAN ONLY REQUEST]
Create a structured, actionable Implementation Plan in clean Markdown for: "${planTopic}".

Format:
# Implementation Plan: ${planTopic}

## 1. Overview & Architecture
- Core design decisions and component boundaries.

## 2. Proposed Changes & File Structure
- Exact target files to create or modify.

## 3. Step-by-Step Implementation Tasks
- [ ] Step 1: ...
- [ ] Step 2: ...

## 4. Verification Plan
- Concrete commands and checks.`;
    } else if (text.startsWith('/architect')) {
      skillId = 'architect-scaffold';
      enrichedPrompt = text.replace(/^\/architect\s*/, '');
    } else if (text.startsWith('/ui')) {
      skillId = 'ui-virtuoso';
      enrichedPrompt = text.replace(/^\/ui\s*/, '');
    } else if (text.startsWith('/refactor')) {
      skillId = 'smart-refactor';
      enrichedPrompt = text.replace(/^\/refactor\s*/, '');
    } else if (text.startsWith('/test')) {
      skillId = 'test-driven-autopilot';
      enrichedPrompt = text.replace(/^\/test\s*/, '');
    } else if (text.startsWith('/audit')) {
      skillId = 'security-audit';
      enrichedPrompt = text.replace(/^\/audit\s*/, '');
    } else if (text.startsWith('/fix')) {
      skillId = 'bug-investigator';
      enrichedPrompt = text.replace(/^\/fix\s*/, '');
    } else if (text.startsWith('/review')) {
      skillId = 'security-audit';
      const target = text.replace(/^\/review\s*/, '').trim();
      enrichedPrompt = `Perform a thorough senior code review focusing on correctness, edge cases, security, and maintainability.${target ? ` Focus: ${target}` : ''}`;
    } else if (text.startsWith('/doc')) {
      skillId = 'architect-scaffold';
      const target = text.replace(/^\/doc\s*/, '').trim();
      enrichedPrompt = `Generate clear, concise technical documentation / README updates accurately matching the codebase.${target ? ` Scope: ${target}` : ''}`;
    } else if (text.startsWith('/compact')) {
      const msgs = get().messages;
      const assistantText = msgs
        .filter((m) => m.role === 'assistant')
        .map((m) => m.content.slice(0, 150))
        .join('\n');

      const compactMsg: AgentMessage = {
        id: `msg_compact_${Date.now()}`,
        sessionId: get().sessionId,
        role: 'system',
        content: `⚡ **Context Compacted:** Historical turns summarized.\n\n${assistantText ? assistantText.slice(0, 300) + '...' : 'Fresh session initialized.'}`,
        timestamp: Date.now(),
      };

      set({
        messages: [compactMsg],
        isRunning: false,
        tokensUsed: Math.max(120, Math.round(get().tokensUsed * 0.2)),
        promptTokens: Math.max(80, Math.round(get().promptTokens * 0.2)),
        completionTokens: Math.max(40, Math.round(get().completionTokens * 0.2)),
      });
      await get().persistCurrentSession(projectPath);
      sound.playSuccess();
      return;
    }

    if (!skillId) {
      skillId = detectAutoSkill(text).id;
    }

    const activeSkillDef = CLAUDE_AGENT_SKILLS[skillId];
    const provider: AgentProvider = 'nvidia';
    const activeModel = get().roleModels[get().activeSpecialist] || get().nvidiaModel;

    const userMsg: AgentMessage = {
      id: `msg_${Date.now()}`,
      sessionId: get().sessionId,
      role: 'user',
      content: text,
      contextFiles: activeContextFiles.length > 0 ? activeContextFiles : undefined,
      images: images && images.length > 0 ? images : undefined,
      timestamp: Date.now(),
    };

    // Create real pre-turn Git checkpoint (non-fatal outside git repos)
    let checkpointHash: string | undefined;
    if (projectPath && window.monoagent.git?.createCheckpoint) {
      try {
        const hash = await window.monoagent.git.createCheckpoint(
          projectPath,
          `Turn: ${text.slice(0, 48).replace(/\s+/g, ' ')}`
        );
        if (hash) checkpointHash = hash;
      } catch {}
    }

    const startedAt = Date.now();
    const assistantMsg: AgentMessage = {
      id: `msg_${startedAt + 1}`,
      sessionId: get().sessionId,
      role: 'assistant',
      specialistRole: get().activeSpecialist,
      skillId,
      provider,
      modelId: activeModel,
      content: '',
      checkpointHash,
      timestamp: startedAt,
    };

    const conversationHistory = get()
      .messages.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content?.trim())
      .slice(-10)
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content.slice(0, 6000),
      }));

    set((state) => ({
      messages: [...state.messages, userMsg, assistantMsg],
      activeProjectPath: projectPath || state.activeProjectPath,
      runBudget: null,
      isRunning: true,
      isAborted: false,
      thoughtStartedAt: startedAt,
      currentThought: `NVIDIA Agent (${activeModel}) initializing inside workspace...`,
      currentToolCalls: [],
      activeTurnTouchedFiles: [],
      currentTaskSteps: [],
    }));
    sound.playClick();

    // Real run outcome, filled from the main-process result below. The UI
    // must never present a run as complete without this — previously the
    // result was discarded and success was assumed for every run.
    let runStatus: 'completed' | 'incomplete' | 'failed' | 'plan_ready' = 'failed';
    let runRemaining: string[] = [];

    try {
      const specialistDef = SPECIALIST_REGISTRY[get().activeSpecialist];
      if (!isPlan && specialistDef && get().activeSpecialist !== 'orchestrator') {
        enrichedPrompt = `[ACTIVE SPECIALIST: ${specialistDef.name}]\n${specialistDef.systemPrompt}\n\n${enrichedPrompt}`;
      }

      if (!isPlan && (get().activeSkill || text.startsWith('/'))) {
        enrichedPrompt = `[SKILL: ${activeSkillDef.name}]
${activeSkillDef.systemPrompt}
Key Guidelines:
${activeSkillDef.verificationGuidelines.slice(0, 3).map((g) => `- ${g}`).join('\n')}

Task:
${enrichedPrompt || text}`;
      }

      if (projectPath && window.monoagent.fs?.getWorkspaceRules) {
        try {
          const rules = await window.monoagent.fs.getWorkspaceRules(projectPath);
          if (rules) {
            enrichedPrompt = `${rules}\n\n${enrichedPrompt}`;
          }
        } catch {}
      }

      if (enrichedPrompt.includes('@codebase') && projectPath) {
        try {
          const summary = await window.monoagent.codebase.getSummary(projectPath);
          enrichedPrompt = enrichedPrompt.replace(/@codebase/g, `\n\n${summary}\n`);
        } catch {}
      }

      // Resolve BOTH attached contextFiles AND inline @file:<name> references into actual workspace file content!
      const filesToInject = new Map<string, string>();
      for (const cf of activeContextFiles) {
        filesToInject.set(cf.path, cf.name);
      }
      const inlineFileMatches = [...text.matchAll(/@file:([^\s]+)/g)].map((m) => m[1]);
      if (inlineFileMatches.length > 0) {
        const wsMap = collectWorkspaceFileMap(useWorkspaceStore.getState().fileTree);
        for (const name of inlineFileMatches) {
          const resolved = wsMap.get(name.toLowerCase()) || (projectPath ? `${projectPath}/${name}` : name);
          filesToInject.set(resolved, name);
        }
      }

      if (filesToInject.size > 0 && window.monoagent.fs?.readFile) {
        const snippets: string[] = [];
        let count = 0;
        for (const [absOrRel, label] of filesToInject.entries()) {
          if (count >= 6) break;
          try {
            const raw = await window.monoagent.fs.readFile(absOrRel);
            if (typeof raw === 'string') {
              snippets.push(`### File: ${label} (${absOrRel})\n\`\`\`\n${raw.slice(0, 12000)}\n\`\`\``);
              count++;
            }
          } catch {}
        }
        if (snippets.length > 0) {
          enrichedPrompt = `[ATTACHED WORKSPACE FILE CONTEXT]\n${snippets.join('\n\n')}\n\n${enrichedPrompt}`;
        }
      }

      let promptWithImages = enrichedPrompt;
      if (images && images.length > 0) {
        const savedList: { filePath: string; relativePath: string }[] = [];
        for (let i = 0; i < images.length; i++) {
          try {
            const res = await window.monoagent.fs.saveAttachment(
              projectPath,
              `image_${i + 1}.png`,
              images[i]
            );
            savedList.push(res);
          } catch {}
        }

        if (savedList.length > 0) {
          const pathsText = savedList
            .map((s, idx) => `  Image ${idx + 1}: "${s.filePath}" (relative: "${s.relativePath}")`)
            .join('\n');
          promptWithImages = `[USER ATTACHED ${savedList.length} IMAGE FILE(S)]
${pathsText}

Inspect the attached image file(s) and address:
${enrichedPrompt}`;
        }
      }

      const estPromptTokens = Math.max(1, Math.ceil(promptWithImages.length / 3.8));
      get().addTokens(estPromptTokens, 0);

      // Crash-safe resume (#13): mark the run in flight before it starts.
      writeInflightRecord({
        prompt: text,
        projectPath,
        sessionId: get().sessionId,
        startedAt: Date.now(),
        status: 'running',
      });

      const runResult: any = await window.monoagent.agent.runPrompt(
        projectPath,
        promptWithImages,
        activeModel,
        images,
        conversationHistory,
        get().activeSpecialist,
        get().agentMode
      );
      runRemaining = Array.isArray(runResult?.remainingTodos) ? runResult.remainingTodos : [];
      if (
        runResult?.status === 'completed' ||
        runResult?.status === 'incomplete' ||
        runResult?.status === 'failed' ||
        runResult?.status === 'plan_ready'
      ) {
        runStatus = runResult.status;
      } else {
        runStatus =
          runResult?.success === false ? 'failed' : isPlan ? 'plan_ready' : 'completed';
      }
      if (runStatus === 'completed' || runStatus === 'plan_ready') {
        sound.playSuccess();
      } else {
        sound.playAlert();
      }
    } catch (err: any) {
      runStatus = 'failed';
      get().updateLastAssistantMessage(`\n\n**Error:** ${err.message || err}`);
      sound.playAlert();
    } finally {
      await new Promise((r) => setTimeout(r, 60));
      set((state) => {
        const msgs = [...state.messages];
        const last = msgs[msgs.length - 1];
        if (last && last.role === 'assistant') {
          const mergedTools = [...(last.toolCalls || []), ...state.currentToolCalls];
          const dedupedTools = Array.from(new Map(mergedTools.map((t) => [t.id, t])).values());
          const finalThought =
            state.currentThought && !state.currentThought.includes('initializing inside workspace...')
              ? state.currentThought
              : last.thought;
          const elapsedSec = state.thoughtStartedAt
            ? Math.max(1, Math.round((Date.now() - state.thoughtStartedAt) / 1000))
            : last.thoughtDurationSec;
          const touchedList =
            state.activeTurnTouchedFiles.length > 0
              ? [...state.activeTurnTouchedFiles]
              : last.touchedFiles || [];
          let finalContent = last.content;
          if (!finalContent || !finalContent.trim()) {
            if (touchedList.length > 0) {
              finalContent = `Completed ${touchedList.length} file change${
                touchedList.length === 1 ? '' : 's'
              }: ${touchedList.map((f) => `\`${f.relativePath || f.path}\``).join(', ')}`;
            } else if (dedupedTools.length > 0) {
              finalContent = `Executed ${dedupedTools.length} tool step${
                dedupedTools.length === 1 ? '' : 's'
              }. Expand Thoughts above to inspect tool outputs.`;
            } else {
              finalContent = `⚠️ **No code or response was returned** by \`${
                last.modelId || 'selected model'
              }\`. Try clicking **Regenerate** or switching models in the top-right selector.`;
            }
          }
          // Honest end-state banners: an incomplete/failed run must never
          // read as "done", and a plan must say it is not implemented yet.
          if (runStatus === 'incomplete' && !finalContent.includes('Run incomplete')) {
            finalContent +=
              `\n\n⚠️ **Run incomplete — this task is NOT finished.**` +
              (runRemaining.length > 0
                ? `\n\n**Remaining steps:**\n${runRemaining.map((t) => `- ${t}`).join('\n')}`
                : '') +
              `\n\nType **continue** to resume from the remaining steps.`;
          } else if (runStatus === 'plan_ready' && !finalContent.includes('Plan ready — not yet implemented')) {
            finalContent += `\n\n🧭 **Plan ready — not yet implemented.** Review the plan, then use **Proceed** on the checklist (or ask me to implement it) to start the actual work.`;
          } else if (
            runStatus === 'failed' &&
            !finalContent.includes('NVIDIA Agent Error') &&
            !finalContent.includes('**Error:**')
          ) {
            finalContent += `\n\n❌ **Run failed.** You can retry, or switch the model in the top-right selector.`;
          }
          msgs[msgs.length - 1] = {
            ...last,
            runStatus,
            toolCalls: dedupedTools,
            touchedFiles: touchedList,
            taskSteps:
              state.currentTaskSteps.length > 0 ? [...state.currentTaskSteps] : last.taskSteps,
            thought: finalThought,
            thoughtDurationSec: elapsedSec,
            content: finalContent,
          };
        }
        return {
          messages: msgs,
          isRunning: false,
          currentThought: null,
          thoughtStartedAt: null,
          currentToolCalls: [],
          activeTurnTouchedFiles: [],
        };
      });

      await get().persistCurrentSession(projectPath);

      // Settle the in-flight record (#13): clean finishes clear it; an
      // incomplete/failed ending marks it settled (the chat already
      // explains it) — only a record left at "running" by a dead process
      // triggers the Resume banner at next launch.
      if (runStatus === 'completed' || runStatus === 'plan_ready') {
        writeInflightRecord(null);
      } else {
        const prior = readInflightRecord();
        if (prior) {
          writeInflightRecord({ ...prior, status: 'ended', remainingTodos: runRemaining });
        }
      }

      // Auto-drain follow-up queue unless aborted by user
      if (!get().isAborted && get().queuedPrompts.length > 0) {
        const [nextItem, ...rest] = get().queuedPrompts;
        set({ queuedPrompts: rest });
        get().sendPrompt(projectPath, nextItem.text, nextItem.images, nextItem.contextFiles);
      }
    }
  },

  editAndResend: async (projectPath: string, messageId: string, newText: string) => {
    const clean = newText.trim();
    if (!clean || get().isRunning) return;
    const state = get();
    const targetIdx = state.messages.findIndex((m) => m.id === messageId);
    if (targetIdx === -1) return;
    const original = state.messages[targetIdx];
    const prior = state.messages.slice(0, targetIdx);
    set({ messages: prior });
    await get().sendPrompt(projectPath, clean, original.images, original.contextFiles);
  },

  regenerateFrom: async (projectPath: string, assistantMessageId: string) => {
    if (get().isRunning) return;
    const state = get();
    const idx = state.messages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    // Walk backwards to find the preceding user message
    let userIdx = idx - 1;
    while (userIdx >= 0 && state.messages[userIdx].role !== 'user') {
      userIdx--;
    }
    if (userIdx < 0) return;
    const userMsg = state.messages[userIdx];
    set({ messages: state.messages.slice(0, userIdx) });
    await get().sendPrompt(projectPath, userMsg.content, userMsg.images, userMsg.contextFiles);
  },

  abortPrompt: async () => {
    set({ isAborted: true });
    try {
      await window.monoagent.agent.abort();
    } catch {}
    set({ isRunning: false, currentThought: null, thoughtStartedAt: null });
  },

  respondApproval: async (approved: boolean) => {
    const req = get().pendingApproval;
    if (!req) return;
    await window.monoagent.security.respondApproval(req.id, approved);
    // Reveal the next queued approval, if any.
    set((state) => ({
      pendingApproval: state.approvalQueue[0] || null,
      approvalQueue: state.approvalQueue.slice(1),
    }));
  },
}));
