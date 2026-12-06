import * as fs from 'fs';
import * as path from 'path';
import { exec } from 'child_process';

/**
 * HooksService — user-defined shell hooks, Claude-Code style.
 *
 * Config: <workspace>/.monoagent/hooks.json — a JSON array of HookDef.
 * A missing or malformed config simply means "no hooks" and never throws.
 *
 * Matching hooks run via child_process.exec (shell command) with:
 *   - the payload JSON written to the process stdin,
 *   - env vars MONOAGENT_EVENT, MONOAGENT_TOOL, MONOAGENT_FILE,
 *   - a hard 10 second timeout per hook.
 *
 * For the blocking events (PreToolUse, PreEdit) a hook that exits non-zero
 * (or times out / fails to spawn) blocks the pending action.
 */

export type HookEvent =
  | 'PreToolUse'
  | 'PostToolUse'
  | 'Stop'
  | 'SessionStart'
  | 'PreEdit'
  | 'PostEdit';

export interface HookDef {
  id: string;
  event: HookEvent;
  command: string;
  enabled: boolean;
}

export interface HookRunPayload {
  toolName?: string;
  filePath?: string;
  content?: string;
}

export interface HookRunResult {
  blocked: boolean;
  outputs: string[];
}

const HOOK_TIMEOUT_MS = 10_000;
const HOOK_MAX_BUFFER = 1024 * 1024;
const BLOCKING_EVENTS: ReadonlySet<HookEvent> = new Set<HookEvent>(['PreToolUse', 'PreEdit']);

const HOOK_EVENTS: readonly HookEvent[] = [
  'PreToolUse',
  'PostToolUse',
  'Stop',
  'SessionStart',
  'PreEdit',
  'PostEdit',
];

function isHookEvent(value: unknown): value is HookEvent {
  return typeof value === 'string' && (HOOK_EVENTS as readonly string[]).includes(value);
}

function parseHookDef(value: unknown): HookDef | null {
  if (typeof value !== 'object' || value === null) return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.id !== 'string' || rec.id.length === 0) return null;
  if (!isHookEvent(rec.event)) return null;
  if (typeof rec.command !== 'string' || rec.command.length === 0) return null;
  return {
    id: rec.id,
    event: rec.event,
    command: rec.command,
    enabled: rec.enabled !== false,
  };
}

interface SingleHookOutcome {
  failed: boolean;
  output: string;
}

export class HooksService {
  private workspaceRoot: string | null = null;

  constructor() {
    // Config is read from disk on demand; nothing to initialise.
  }

  setWorkspace(root: string): void {
    this.workspaceRoot = root;
  }

  list(): HookDef[] {
    return this.loadHooks().map((h) => ({ ...h }));
  }

  save(hooks: HookDef[]): HookDef[] {
    const clean: HookDef[] = [];
    for (const hook of hooks) {
      const parsed = parseHookDef(hook);
      if (parsed) clean.push(parsed);
    }
    const file = this.configFile();
    if (file) {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(clean, null, 2), 'utf8');
      } catch {
        // Best-effort persistence; return what would have been saved.
      }
    }
    return clean.map((h) => ({ ...h }));
  }

  async run(event: HookEvent, payload: HookRunPayload): Promise<HookRunResult> {
    const matching = this.loadHooks().filter((h) => h.enabled && h.event === event);
    const outputs: string[] = [];
    let blocked = false;
    for (const hook of matching) {
      const outcome = await this.runOne(hook, event, payload);
      if (outcome.output.length > 0) outputs.push(outcome.output);
      if (outcome.failed && BLOCKING_EVENTS.has(event)) {
        blocked = true;
      }
    }
    return { blocked, outputs };
  }

  /**
   * Gate variant used by the agent completion gate for the Stop event:
   * ANY enabled Stop hook that exits non-zero BLOCKS completion (Claude
   * Code's exit-code-2 contract), and its output is returned so the caller
   * can feed it back to the model as the correction prompt. Stop hooks are
   * usually project test suites, so they get a much longer timeout than
   * the interactive hook events.
   */
  async runGate(
    event: HookEvent,
    payload: HookRunPayload,
    timeoutMs = 120_000
  ): Promise<HookRunResult> {
    const matching = this.loadHooks().filter((h) => h.enabled && h.event === event);
    const outputs: string[] = [];
    let blocked = false;
    for (const hook of matching) {
      const outcome = await this.runOne(hook, event, payload, timeoutMs);
      if (outcome.output.length > 0) outputs.push(outcome.output);
      if (outcome.failed) blocked = true;
    }
    return { blocked, outputs };
  }

  // -------------------------------------------------------------- Internals

  private configFile(): string | null {
    if (!this.workspaceRoot) return null;
    return path.join(this.workspaceRoot, '.monoagent', 'hooks.json');
  }

  private loadHooks(): HookDef[] {
    const file = this.configFile();
    if (!file) return [];
    try {
      if (!fs.existsSync(file)) return [];
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(parsed)) return [];
      const hooks: HookDef[] = [];
      for (const entry of parsed) {
        const hook = parseHookDef(entry);
        if (hook) hooks.push(hook);
      }
      return hooks;
    } catch {
      return [];
    }
  }

  private runOne(
    hook: HookDef,
    event: HookEvent,
    payload: HookRunPayload,
    timeoutMs: number = HOOK_TIMEOUT_MS
  ): Promise<SingleHookOutcome> {
    return new Promise<SingleHookOutcome>((resolve) => {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        MONOAGENT_EVENT: event,
        MONOAGENT_TOOL: payload.toolName ?? '',
        MONOAGENT_FILE: payload.filePath ?? '',
      };
      const child = exec(
        hook.command,
        {
          cwd: this.workspaceRoot ?? undefined,
          timeout: timeoutMs,
          maxBuffer: HOOK_MAX_BUFFER,
          windowsHide: true,
          env,
        },
        (error, stdout, stderr) => {
          const parts: string[] = [];
          const out = typeof stdout === 'string' ? stdout.trim() : '';
          const err = typeof stderr === 'string' ? stderr.trim() : '';
          if (out.length > 0) parts.push(out);
          if (err.length > 0) parts.push(err);
          if (error) {
            const code =
              typeof (error as { code?: unknown }).code === 'number'
                ? String((error as { code?: unknown }).code)
                : 'error';
            parts.push(`[hook ${hook.id} failed (${code}): ${error.message}]`);
            resolve({ failed: true, output: parts.join('\n') });
            return;
          }
          resolve({ failed: false, output: parts.join('\n') });
        },
      );
      child.on('error', () => {
        // Spawn-level failure; the exec callback also fires, and resolving
        // twice is a no-op, so this is only a safety net.
        resolve({ failed: true, output: `[hook ${hook.id} failed to start]` });
      });
      try {
        if (child.stdin) {
          child.stdin.on('error', () => undefined);
          child.stdin.write(JSON.stringify(payload));
          child.stdin.end();
        }
      } catch {
        // A hook that does not read stdin must not break the run.
      }
    });
  }
}
