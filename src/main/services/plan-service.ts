import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';

/**
 * PlanService — Plan Mode gate, persistent Todo checklist engine,
 * context-usage statistics and deterministic auto-compaction support.
 *
 * Persistence (per workspace):
 *   <workspace>/.monoagent/todos.json      — TodoItem[]
 *   <workspace>/.monoagent/plan-mode.json  — { "planMode": boolean }
 *
 * No external calls are made anywhere in this service; compaction is a
 * purely local, deterministic text summarisation.
 */

export interface TodoItem {
  id: string;
  title: string;
  specialist?: string;
  status: 'pending' | 'active' | 'completed' | 'verified' | 'failed';
  /** Short note: failure reason, verify summary, or step detail. */
  detail?: string;
  startedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface ContextStatsInput {
  systemChars: number;
  memoryChars: number;
  historyChars: number;
  toolChars: number;
  contextLimit: number;
}

export interface ContextCategoryStat {
  name: string;
  chars: number;
  tokens: number;
  percent: number;
}

export interface ContextStats {
  categories: ContextCategoryStat[];
  totalTokens: number;
  contextLimit: number;
  percentUsed: number;
  shouldCompact: boolean;
}

export interface HistoryTurn {
  role: string;
  content: string;
}

export interface CompactResult {
  summary: string;
  kept: HistoryTurn[];
  compactedCount: number;
}

/** Rough token estimate used across MonoAgent: ~4 characters per token. */
const CHARS_PER_TOKEN = 4;
/** Auto-compaction is recommended once usage reaches this percentage. */
const COMPACT_THRESHOLD_PERCENT = 80;
/** Number of most-recent history turns kept verbatim by compactHistory(). */
const KEEP_VERBATIM_TURNS = 6;
/** Per-turn excerpt length used inside a compaction summary. */
const SUMMARY_EXCERPT_CHARS = 120;

function estimateTokens(chars: number): number {
  if (!Number.isFinite(chars) || chars <= 0) return 0;
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function isTodoStatus(value: unknown): value is TodoItem['status'] {
  return (
    value === 'pending' ||
    value === 'active' ||
    value === 'completed' ||
    value === 'verified' ||
    value === 'failed'
  );
}

function parseTodoItem(value: unknown): TodoItem | null {
  if (typeof value !== 'object' || value === null) return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.id !== 'string' || rec.id.length === 0) return null;
  if (typeof rec.title !== 'string') return null;
  if (!isTodoStatus(rec.status)) return null;
  const createdAt = typeof rec.createdAt === 'number' ? rec.createdAt : Date.now();
  const updatedAt = typeof rec.updatedAt === 'number' ? rec.updatedAt : createdAt;
  const item: TodoItem = {
    id: rec.id,
    title: rec.title,
    status: rec.status,
    createdAt,
    updatedAt,
  };
  if (typeof rec.specialist === 'string' && rec.specialist.length > 0) {
    item.specialist = rec.specialist;
  }
  if (typeof rec.detail === 'string' && rec.detail.length > 0) {
    item.detail = rec.detail;
  }
  if (typeof rec.startedAt === 'number') {
    item.startedAt = rec.startedAt;
  }
  return item;
}

export class PlanService {
  private workspaceRoot: string | null = null;
  private todos: TodoItem[] = [];
  private planMode = false;

  constructor() {
    // State is loaded lazily by setWorkspace(); the service is safe to use
    // in-memory before any workspace is bound.
  }

  setWorkspace(root: string): void {
    this.workspaceRoot = root;
    this.todos = this.loadTodos();
    this.planMode = this.loadPlanMode();
  }

  // ---------------------------------------------------------------- Plan Mode

  setPlanMode(on: boolean): void {
    this.planMode = on;
    this.persistPlanMode();
  }

  isPlanMode(): boolean {
    return this.planMode;
  }

  // ------------------------------------------------------------------- Todos

  getTodos(): TodoItem[] {
    return this.todos.map((t) => ({ ...t }));
  }

  setTodos(items: Array<{ title: string; specialist?: string }>): TodoItem[] {
    const now = Date.now();
    this.todos = items.map((item) => {
      const todo: TodoItem = {
        id: randomUUID(),
        title: item.title,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      if (typeof item.specialist === 'string' && item.specialist.length > 0) {
        todo.specialist = item.specialist;
      }
      return todo;
    });
    this.persistTodos();
    return this.getTodos();
  }

  /** Whole-list save from the live todo panel (stable ids, verified states). */
  saveTodos(items: unknown[]): TodoItem[] {
    const parsed: TodoItem[] = [];
    for (const raw of items || []) {
      const item = parseTodoItem(raw);
      if (item) parsed.push(item);
    }
    this.todos = parsed;
    this.persistTodos();
    return this.getTodos();
  }

  updateTodo(id: string, status: TodoItem['status']): TodoItem[] {
    const todo = this.todos.find((t) => t.id === id);
    if (todo) {
      todo.status = status;
      todo.updatedAt = Date.now();
      this.persistTodos();
    }
    return this.getTodos();
  }

  clearCompleted(): TodoItem[] {
    this.todos = this.todos.filter((t) => t.status !== 'completed');
    this.persistTodos();
    return this.getTodos();
  }

  // ---------------------------------------------------------- Context stats

  getContextStats(opts: ContextStatsInput): ContextStats {
    const limit = opts.contextLimit > 0 ? opts.contextLimit : 0;
    const raw: Array<{ name: string; chars: number }> = [
      { name: 'system', chars: Math.max(0, opts.systemChars) },
      { name: 'memory', chars: Math.max(0, opts.memoryChars) },
      { name: 'history', chars: Math.max(0, opts.historyChars) },
      { name: 'tools', chars: Math.max(0, opts.toolChars) },
    ];
    const categories: ContextCategoryStat[] = raw.map((c) => {
      const tokens = estimateTokens(c.chars);
      return {
        name: c.name,
        chars: c.chars,
        tokens,
        percent: limit > 0 ? round2((tokens / limit) * 100) : 0,
      };
    });
    const totalTokens = categories.reduce((sum, c) => sum + c.tokens, 0);
    const percentUsed = limit > 0 ? round2((totalTokens / limit) * 100) : 0;
    return {
      categories,
      totalTokens,
      contextLimit: limit,
      percentUsed,
      shouldCompact: limit > 0 && percentUsed >= COMPACT_THRESHOLD_PERCENT,
    };
  }

  // -------------------------------------------------------------- Compaction

  /**
   * Deterministically compact a conversation history: the last
   * KEEP_VERBATIM_TURNS turns are kept verbatim, every older turn is folded
   * into a plain-text summary made of a short excerpt per turn.
   */
  compactHistory(
    history: HistoryTurn[],
    focus?: string,
    todos?: Array<{ title: string; status: string }>
  ): CompactResult {
    // The active task list is serialised VERBATIM into the summary (#10):
    // a summary that loses the plan loses the run's thread.
    const todoBlock =
      todos && todos.length > 0
        ? [
            '',
            '[ACTIVE TASK LIST — preserved verbatim through compaction]',
            ...todos.map((t) => `- [${t.status === 'completed' || t.status === 'done' ? 'x' : ' '}] ${t.title} (${t.status})`),
          ]
        : [];
    if (history.length <= KEEP_VERBATIM_TURNS) {
      return {
        summary: todoBlock.length > 0 ? todoBlock.join('\n').trim() : '',
        kept: history.map((t) => ({ ...t })),
        compactedCount: 0,
      };
    }
    const older = history.slice(0, history.length - KEEP_VERBATIM_TURNS);
    const kept = history.slice(history.length - KEEP_VERBATIM_TURNS);
    const lines: string[] = [
      `[Context compacted: ${older.length} earlier turn(s) summarised to save context.]`,
    ];
    if (typeof focus === 'string' && focus.trim().length > 0) {
      lines.push(`Focus: ${focus.trim()}`);
    }
    for (const turn of older) {
      const excerpt = turn.content.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_EXCERPT_CHARS);
      lines.push(`- ${turn.role}: ${excerpt}`);
    }
    lines.push(...todoBlock);
    return {
      summary: lines.join('\n'),
      kept: kept.map((t) => ({ ...t })),
      compactedCount: older.length,
    };
  }

  // ------------------------------------------------------------- Persistence

  private stateDir(): string | null {
    if (!this.workspaceRoot) return null;
    return path.join(this.workspaceRoot, '.monoagent');
  }

  private todosFile(): string | null {
    const dir = this.stateDir();
    return dir ? path.join(dir, 'todos.json') : null;
  }

  private planModeFile(): string | null {
    const dir = this.stateDir();
    return dir ? path.join(dir, 'plan-mode.json') : null;
  }

  private ensureStateDir(): string | null {
    const dir = this.stateDir();
    if (!dir) return null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    } catch {
      return null;
    }
  }

  private loadTodos(): TodoItem[] {
    const file = this.todosFile();
    if (!file) return [];
    try {
      if (!fs.existsSync(file)) return [];
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(parsed)) return [];
      const items: TodoItem[] = [];
      for (const entry of parsed) {
        const item = parseTodoItem(entry);
        if (item) items.push(item);
      }
      return items;
    } catch {
      return [];
    }
  }

  private persistTodos(): void {
    const file = this.todosFile();
    if (!file || !this.ensureStateDir()) return;
    try {
      fs.writeFileSync(file, JSON.stringify(this.todos, null, 2), 'utf8');
    } catch {
      // Persistence is best-effort; in-memory state remains authoritative.
    }
  }

  private loadPlanMode(): boolean {
    const file = this.planModeFile();
    if (!file) return false;
    try {
      if (!fs.existsSync(file)) return false;
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof parsed === 'object' && parsed !== null) {
        const rec = parsed as Record<string, unknown>;
        return rec.planMode === true;
      }
      return false;
    } catch {
      return false;
    }
  }

  private persistPlanMode(): void {
    const file = this.planModeFile();
    if (!file || !this.ensureStateDir()) return;
    try {
      fs.writeFileSync(file, JSON.stringify({ planMode: this.planMode }, null, 2), 'utf8');
    } catch {
      // Best-effort, see persistTodos().
    }
  }
}
