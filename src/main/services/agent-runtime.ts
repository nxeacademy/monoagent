import * as fs from 'fs';
import * as path from 'path';
import { UniversalToolEngine, ToolExecutionResult, pushStepSnapshot } from './universal-tools';
import { runWorkspaceAutoVerify } from './agent-brain';
import { lintConstitution, formatConstitutionViolations } from './constitution';
import { runProjectChecks } from './project-check';
import { tryResolveInsideWorkspace } from './path-jail';
import {
  RustCoreService,
  RUST_TOOL_NAMES,
  RUST_MUTATING_TOOLS,
  rustTargetPath,
} from './rust-core-service';

/** Shared Rust sidecar client (Performance Round 2). Null-safe everywhere. */
export const rustCore = new RustCoreService();

const SHELL_TOOLS = new Set(['bash', 'run_command', 'terminal']);

/**
 * Shell-command security gate (Finding E-1 companion fix).
 *
 * Shell access is inherently unjailed — a command can touch anything the user
 * can — so it is governed by permission modes + the approval modal instead of
 * the path jail. The gate itself is wired by the Electron main process
 * (permission-mode decide -> SecurityService.requestApproval); when no gate is
 * wired (unit/service-level contexts) commands are allowed, exactly as the
 * tool engine behaved before. Both the TS and Rust execution paths consult
 * this gate before a shell tool runs.
 */
export interface AgentCommandGateVerdict {
  allowed: boolean;
  reason?: string;
}
export type AgentCommandGate = (info: {
  command: string;
  workspaceDir: string;
  toolName: string;
}) => Promise<AgentCommandGateVerdict>;

let agentCommandGate: AgentCommandGate | null = null;

export function setAgentCommandGate(gate: AgentCommandGate | null): void {
  agentCommandGate = gate;
}

// ---------------------------------------------------------------------------
// Completion-gate hooks (best-agent pass): optional, injected by the host
// (main.ts / tests). Each returns a verdict for the CURRENT workspace state;
// the gate re-asks whenever the edit epoch has advanced past the last pass.
// ---------------------------------------------------------------------------

export interface StopGateVerdict {
  blocked: boolean;
  output: string;
}
export type StopGateHook = (workspaceDir: string) => Promise<StopGateVerdict | null>;
let stopGateHook: StopGateHook | null = null;
export function setStopGateHook(hook: StopGateHook | null): void {
  stopGateHook = hook;
}

export interface ReviewGateVerdict {
  blocking: boolean;
  findings: string;
}
export type ReviewGateHook = (info: {
  workspaceDir: string;
  filesChanged: string[];
}) => Promise<ReviewGateVerdict | null>;
let reviewGateHook: ReviewGateHook | null = null;
export function setReviewGateHook(hook: ReviewGateHook | null): void {
  reviewGateHook = hook;
}

export interface PreviewGateInfo {
  /** True when a preview provider is available in this process. */
  available: boolean;
  /** True when any run-touched file is a web file needing a console check. */
  webFilesTouched: boolean;
}
export type PreviewGateHook = (info: {
  workspaceDir: string;
  filesChanged: string[];
}) => Promise<PreviewGateInfo | null>;
let previewGateHook: PreviewGateHook | null = null;
export function setPreviewGateHook(hook: PreviewGateHook | null): void {
  previewGateHook = hook;
}

async function evaluateShellGate(
  workspaceDir: string,
  tc: ExecutableToolCall,
  cache?: Map<string, Promise<ToolExecutionResult | null>>
): Promise<ToolExecutionResult | null> {
  if (!agentCommandGate || tc.parseError || !SHELL_TOOLS.has(tc.name)) return null;
  const command = String(tc.args?.command || tc.args?.cmd || '').trim();
  if (!command) return null;
  // One tool call = one gate consultation. The Rust pre-check and the TS
  // fallback (runSingle) both evaluate the gate for the same call; without
  // this cache a DENIED command produced a SECOND approval modal for the
  // same command, and the run hung waiting for an answer nobody saw.
  if (cache && tc.id) {
    const hit = cache.get(tc.id);
    if (hit) return hit;
    const pending = evaluateShellGate(workspaceDir, tc);
    cache.set(tc.id, pending);
    return pending;
  }
  let verdict: AgentCommandGateVerdict;
  try {
    verdict = await agentCommandGate({ command, workspaceDir, toolName: tc.name });
  } catch (err: any) {
    verdict = { allowed: false, reason: `security gate error: ${err?.message || err}` };
  }
  if (verdict.allowed) return null;
  return {
    toolName: tc.name,
    success: false,
    output: `Command blocked by the security gate${verdict.reason ? `: ${verdict.reason}` : ''}. Do not retry the same command; continue with a safer approach or report the block to the user.`,
  };
}

export interface AgentHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AgentRunOptions {
  history?: AgentHistoryTurn[];
  images?: string[];
  /** Active specialist role — the NVIDIA service resolves its model from Settings roleModels. */
  specialistRole?: string;
  /**
   * Explicit plan-only run (user asked for a plan only via /plan, Plan Mode,
   * or an architect phase). Such a run ends as "plan_ready", never "completed",
   * and must not implement anything.
   */
  planOnly?: boolean;
  /** True for spawn_agent sub-runs: spawn_agent is removed from the tool
   *  catalogue so subagents cannot spawn recursively (#7 depth cap). */
  isSubagent?: boolean;
  /** Agent mode (#20): orchestrator (all tools) | architect (read-only) |
   *  debug (read + shell, no file mutation). */
  agentMode?: string;
}

/** Agent modes (#20, Cursor-style modes): each mode restricts the tool
 *  set and resolves its model from the matching specialist role. */
export type AgentMode = 'orchestrator' | 'architect' | 'debug';

export const FILE_MUTATION_TOOLS = new Set([
  'write_file', 'write_to_file', 'create_file', 'write',
  'edit_file', 'replace_file_content', 'edit',
  'delete_file', 'remove_file',
]);

export function denyToolsForMode(mode?: string): Set<string> {
  if (mode === 'architect') {
    return new Set([
      ...FILE_MUTATION_TOOLS,
      'bash', 'run_command', 'terminal',
      'spawn_agent', 'undo_last_step',
      'preview_start',
    ]);
  }
  if (mode === 'debug') {
    return new Set([...FILE_MUTATION_TOOLS, 'spawn_agent']);
  }
  return new Set();
}

export function roleForMode(mode?: string): string | undefined {
  if (mode === 'architect') return 'architect';
  if (mode === 'debug') return 'debugger';
  return undefined;
}

export interface AgentRunBrainState {
  latestTodos: Array<{ id: string; title: string; specialist: string; status: string }>;
  verifiedAfterLastEdit: boolean;
  lastFailedCommand: string | null;
  autoVerifyRan: boolean;
  continueNudges: number;
  autoFixNudges: number;
  /** Monotonic counter bumped on every file mutation; gates keyed to the
   *  workspace state (Stop hooks, review, preview, constitution) re-run only
   *  when this advances past the epoch they last passed at. */
  editEpoch: number;
  stopGatePassedAtEpoch: number;
  /** Edit epoch at which the project's OWN build/test commands (project-
   *  check) last passed after the most recent edit. Completion requires
   *  this to cover the final edit epoch whenever the project defines
   *  check commands — per-file syntax verify alone is not enough. */
  projectCheckPassedAtEpoch: number;
  reviewPassedAtEpoch: number;
  previewCleanAtEpoch: number;
  constitutionPassedAtEpoch: number;
  /** Optional trajectory sink (#9), set by the owning service per run. */
  trajectoryHook?: (step: TrajectoryToolStep) => void;
}

/** Trajectory hook (#9): when set on the brain state, every finalized tool
 *  outcome is reported for the run's trajectory record. */
export interface TrajectoryToolStep {
  tool: string;
  argsSummary?: string;
  success: boolean;
  output?: string;
  filesChanged?: string[];
}

export function createBrainState(): AgentRunBrainState {
  return {
    latestTodos: [],
    verifiedAfterLastEdit: false,
    lastFailedCommand: null,
    autoVerifyRan: false,
    continueNudges: 0,
    autoFixNudges: 0,
    editEpoch: 0,
    stopGatePassedAtEpoch: -1,
    projectCheckPassedAtEpoch: -1,
    reviewPassedAtEpoch: -1,
    previewCleanAtEpoch: -1,
    constitutionPassedAtEpoch: -1,
  };
}

/** A todo counts as finished only when completed or verified — never by default. */
export function isTodoDoneStatus(status: string): boolean {
  return status === 'completed' || status === 'verified';
}

export interface ParsedPlanTodo {
  title: string;
  status: 'pending' | 'in_progress' | 'completed';
}

function normalizeTodoTitle(title: string): string {
  return title
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '')
    .toLowerCase();
}

/**
 * Parse plan steps out of free-form markdown the model produced as TEXT
 * (implementation plans, Plan Mode output, /plan output). Before this existed,
 * only `todowrite` tool output fed the brain — markdown plans were invisible
 * to the completion gate, so a run could "finish" with its whole plan undone.
 * Recognised forms:
 *   - [ ] Step title        - [x] Step title (done)
 *   Step 3: Step title      3. Step title   (only under a plan/steps heading)
 */
export function parseMarkdownPlanTodos(text: string): ParsedPlanTodo[] {
  if (!text) return [];
  const out: ParsedPlanTodo[] = [];
  const seen = new Set<string>();
  const push = (title: string, status: ParsedPlanTodo['status']) => {
    const clean = title.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
    if (clean.length < 3) return;
    if (clean.includes('...') || clean.includes('…')) return; // format placeholders
    const key = normalizeTodoTitle(clean);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ title: clean, status });
  };
  let inStepsSection = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      inStepsSection = /step|task|todo|implementation|plan/i.test(heading[1]);
      continue;
    }
    const checkbox = line.match(/^[-*]\s*\[([ xX])\]\s*(.+)$/);
    if (checkbox) {
      push(checkbox[2], checkbox[1].toLowerCase() === 'x' ? 'completed' : 'pending');
      continue;
    }
    const stepLine = line.match(/^(?:step\s+\d+\s*[:\-.)]|(\d+)[.)])\s*(.+)$/i);
    if (stepLine && (inStepsSection || /^step\s/i.test(line))) {
      push(stepLine[2], 'pending');
    }
  }
  return out.slice(0, 15);
}

/**
 * Merge markdown-parsed plan steps into the brain's todo state. Existing
 * entries keep their progress (a re-stated plan never downgrades a finished
 * step); new steps are appended. Returns how many steps the brain now tracks.
 */
export function mergePlanTodosIntoBrain(brainState: AgentRunBrainState, text: string): number {
  const parsed = parseMarkdownPlanTodos(text);
  if (parsed.length === 0) return brainState.latestTodos.length;
  for (const p of parsed) {
    const key = normalizeTodoTitle(p.title);
    const existing = brainState.latestTodos.find((t) => normalizeTodoTitle(t.title) === key);
    if (existing) {
      if (p.status === 'completed' && !isTodoDoneStatus(existing.status)) {
        existing.status = 'completed';
      } else if (p.status === 'in_progress' && existing.status === 'pending') {
        existing.status = 'in_progress';
      }
      continue;
    }
    brainState.latestTodos.push({
      id: `todo_md_${brainState.latestTodos.length + 1}`,
      title: p.title,
      specialist: 'orchestrator',
      status: p.status,
    });
  }
  return brainState.latestTodos.length;
}

/** Steps that still owe the user real work. */
export function remainingBrainTodos(brainState: AgentRunBrainState) {
  return brainState.latestTodos.filter((t) => !isTodoDoneStatus(t.status));
}

export interface ExecutableToolCall {
  id: string;
  name: string;
  args: Record<string, any>;
  parseError?: string;
}

export interface BatchToolOutcome {
  id: string;
  name: string;
  result: ToolExecutionResult;
}

export function isActionCodePrompt(prompt: string): boolean {
  return /\b(create|make|build|write|edit|fix|generate|scaffold|implement|refactor|add|update|website|portfolio|protfolio|protflio|landing|page|app|script|code|file|3d)\b/i.test(
    prompt || ''
  );
}

/**
 * Takes a shallow mtime snapshot of workspace files so files created via bash are detected.
 */
export function snapshotWorkspaceFiles(rootDir: string): Map<string, number> {
  const map = new Map<string, number>();
  function walk(dir: string, depth: number) {
    if (depth > 4 || map.size >= 500) return;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const e of entries) {
        if (['node_modules', '.git', 'dist', '.monoagent', '.cache', 'release'].includes(e.name)) {
          continue;
        }
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          walk(full, depth + 1);
        } else {
          try {
            map.set(path.normalize(full), fs.statSync(full).mtimeMs);
          } catch {}
        }
      }
    } catch {}
  }
  walk(rootDir, 0);
  return map;
}

function readPackageScriptsSummary(workspaceDir: string): string {
  try {
    const pkgPath = path.join(workspaceDir, 'package.json');
    if (!fs.existsSync(pkgPath)) return '';
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const scripts = pkg?.scripts ? Object.keys(pkg.scripts) : [];
    const deps = Object.keys({ ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) }).slice(
      0,
      14
    );
    const parts: string[] = [];
    if (pkg?.name) parts.push(`Package: ${pkg.name}`);
    if (scripts.length > 0) parts.push(`Available npm scripts: ${scripts.join(', ')}`);
    if (deps.length > 0) parts.push(`Key deps: ${deps.join(', ')}`);
    return parts.join(' | ');
  } catch {
    return '';
  }
}

export function buildClaudeCodeSystemPrompt(params: {
  engineLabel: string;
  workspaceDir: string;
  astSummary?: string;
}): string {
  const pkgSummary = readPackageScriptsSummary(params.workspaceDir);
  return `You are MONOAGENT (${params.engineLabel}) — an elite autonomous software engineer operating on Windows inside workspace: "${params.workspaceDir}".

CORE WORKFLOW (CLAUDE CODE STANDARD):
1. INSPECT FIRST: Before editing existing files, locate call sites with \`grep\`/\`glob\`/\`list_directory\` and read relevant slices with \`read_file\`. Never guess symbol names or file contents.
2. PLAN MULTI-STEP WORK: When a task takes 3+ distinct steps, call \`todowrite\` to keep a clean live checklist updated as steps move from pending -> in_progress -> completed. A plan or checklist by itself is NEVER the finished task: after planning, implement every step in the same run and only conclude when all steps are completed and verified.
3. SURGICAL & CLEAN EDITS: Prefer \`edit_file\` for modifying existing files and \`write_file\` for new files. Never leave placeholders, TODO stubs, or duplicated logic; keep functions modular with early returns and preserve unrelated comments.
4. VERIFY BEFORE REPORTING: After modifying code, run relevant verification via \`bash\` (typecheck, lint, tests, or build — e.g. \`npx tsc --noEmit\` or workspace scripts) and fix all reported errors before concluding.
5. TRUTHFUL CONCISE OUTPUT: Only report file paths, symbols, implemented behavior, and command/test results you directly observed in tool outputs. Summarize exact changes concisely.
6. TOOL FALLBACK: Only if native function tools are rejected, emit complete files inside explicit fenced blocks like \`\`\`tsx src/App.tsx.
${pkgSummary ? `\n[WORKSPACE MANIFEST]\n${pkgSummary}` : ''}${
    params.astSummary ? `\n\n[WORKSPACE AST SUMMARY]\n${params.astSummary.slice(0, 3500)}` : ''
  }`;
}

/**
 * Executes a batch of tool calls: runs consecutive read-only calls concurrently via Promise.all
 * while running mutating file/shell operations sequentially to guarantee workspace consistency.
 */
export async function executeToolBatchParallel(params: {
  workspaceDir: string;
  calls: ExecutableToolCall[];
  filesWrittenByTools: Set<string>;
  onEvent?: (event: any) => void;
  brainState?: AgentRunBrainState;
  /** Agent modes (#20): tools the current mode forbids. Denied calls are
   *  refused with an explanatory result — never executed. */
  denyTools?: Set<string>;
  denyReason?: string;
}): Promise<BatchToolOutcome[]> {
  const { workspaceDir, calls, filesWrittenByTools, onEvent, brainState, denyTools, denyReason } = params;
  const outcomes: BatchToolOutcome[] = [];

  const finalize = async (
    tc: ExecutableToolCall,
    execResult: ToolExecutionResult,
    preBashSnap: Map<string, number> | null
  ): Promise<BatchToolOutcome> => {

    const touchedNow: Array<{ path: string; relativePath: string; action: 'created' | 'modified' }> =
      [];

    if (execResult.filesChanged?.length) {
      for (const f of execResult.filesChanged) {
        filesWrittenByTools.add(f);
        touchedNow.push({
          path: f,
          relativePath: path.relative(workspaceDir, f).replace(/\\/g, '/'),
          action: tc.name.includes('edit') ? 'modified' : 'created',
        });
      }
    } else if (preBashSnap) {
      const postBashSnap = snapshotWorkspaceFiles(workspaceDir);
      for (const [absFile, mtime] of postBashSnap.entries()) {
        const prevMtime = preBashSnap.get(absFile);
        if (prevMtime === undefined || mtime > prevMtime) {
          filesWrittenByTools.add(absFile);
          touchedNow.push({
            path: absFile,
            relativePath: path.relative(workspaceDir, absFile).replace(/\\/g, '/'),
            action: prevMtime === undefined ? 'created' : 'modified',
          });
        }
      }
    }

    if (brainState) {
      if (touchedNow.length > 0 || tc.name === 'delete_file') {
        brainState.verifiedAfterLastEdit = false;
        brainState.autoVerifyRan = false;
        brainState.editEpoch++;
      }
      if (execResult.taskSteps) {
        brainState.latestTodos = execResult.taskSteps;
      }
      if (tc.name === 'preview_console' && execResult.success) {
        // The preview tools mark their output with [preview-console] errors=N.
        const m = /\[preview-console\] errors=(\d+)/.exec(execResult.output || '');
        if (m && Number(m[1]) === 0) {
          brainState.previewCleanAtEpoch = brainState.editEpoch;
        }
      }
      if (tc.name === 'verify_workspace') {
        brainState.verifiedAfterLastEdit = execResult.success;
        brainState.lastFailedCommand = execResult.success ? null : execResult.output;
        onEvent?.({
          type: 'verify_result',
          success: execResult.success,
          summary: execResult.output?.slice(0, 600) || '',
          source: 'verify_workspace',
        });
      } else if (tc.name === 'bash' || tc.name === 'run_command' || tc.name === 'terminal') {
        const cmdStr = String(tc.args?.command || tc.args?.cmd || '');
        if (!execResult.success) {
          brainState.lastFailedCommand = `${cmdStr}\n${execResult.output}`;
        } else {
          const isCheckCmd = /\b(tsc|test|vitest|jest|pytest|lint|build|php\s+-l|py_compile|check)\b/i.test(cmdStr);
          // A [project checks] failure (the project's own test/build suite)
          // may ONLY be cleared by a check-like command actually passing —
          // never by an unrelated successful shell command (e.g. `echo ok`),
          // which previously let a run wave a failing test suite through.
          if (!brainState.lastFailedCommand?.startsWith('[project checks]') || isCheckCmd) {
            brainState.lastFailedCommand = null;
          }
          if (isCheckCmd) {
            brainState.verifiedAfterLastEdit = true;
            onEvent?.({
              type: 'verify_result',
              success: true,
              summary: `Check passed: ${cmdStr.slice(0, 120)}`,
              source: 'check-command',
            });
          }
        }
      }
    }

    brainState?.trajectoryHook?.({
      tool: tc.name,
      argsSummary: JSON.stringify(tc.args || {}),
      success: execResult.success,
      output: execResult.output,
      filesChanged: touchedNow.map((t) => t.path),
    });

    if (touchedNow.length > 0) {
      onEvent?.({ type: 'files_changed', directory: workspaceDir, files: touchedNow });
    }

    if (execResult.taskSteps) {
      onEvent?.({ type: 'task_plan', steps: execResult.taskSteps });
    }

    onEvent?.({
      type: 'tool_result',
      data: {
        id: tc.id,
        status: execResult.success ? 'success' : 'failed',
        output: execResult.output,
      },
    });

    return { id: tc.id, name: tc.name, result: execResult };
  };

  // Per-batch gate verdict cache: one tool call is gated exactly once, no
  // matter whether the Rust pre-check or the TS fallback reaches it first.
  const gateCache = new Map<string, Promise<ToolExecutionResult | null>>();

  const runSingle = async (tc: ExecutableToolCall): Promise<BatchToolOutcome> => {
    const preBashSnap =
      !tc.parseError && SHELL_TOOLS.has(tc.name) ? snapshotWorkspaceFiles(workspaceDir) : null;
    const gateBlock = tc.parseError ? null : await evaluateShellGate(workspaceDir, tc, gateCache);
    const modeBlock: ToolExecutionResult | null =
      !tc.parseError && denyTools?.has(tc.name)
        ? {
            toolName: tc.name,
            success: false,
            output: `Tool "${tc.name}" is disabled in the current agent mode${denyReason ? ` (${denyReason})` : ''}. Work within the mode's tool set or ask the user to switch modes.`,
          }
        : null;
    const execResult: ToolExecutionResult = tc.parseError
      ? {
          toolName: tc.name,
          success: false,
          output: `Invalid JSON arguments (${tc.parseError}). Re-call ${tc.name} with valid JSON.`,
        }
      : modeBlock
        ? modeBlock
        : gateBlock
          ? gateBlock
          : await UniversalToolEngine.executeTool(workspaceDir, tc.name, tc.args, (chunk) => {
              onEvent?.({ type: 'tool_output_delta', id: tc.id, chunk });
            });
    return finalize(tc, execResult, preBashSnap);
  };

  /**
   * Rust fast path: a maximal run of consecutive Rust-eligible calls whose
   * mutating targets are mutually distinct executes TRULY IN PARALLEL inside
   * monoagent-core (rayon), results merged in original order. Any failure or
   * a missing binary falls back to the TS path per call — never a broken run.
   */
  const runRustRun = async (run: ExecutableToolCall[]): Promise<BatchToolOutcome[] | null> => {
    if (!(await rustCore.isAvailable())) return null;
    // Shell calls inside a Rust run must pass the same security gate as the
    // TS path; a blocked call aborts the Rust run so runSingle can surface
    // the gate verdict as the tool result.
    for (const c of run) {
      if (SHELL_TOOLS.has(c.name) && (await evaluateShellGate(workspaceDir, c, gateCache))) return null;
    }
    const hasShell = run.some((c) => SHELL_TOOLS.has(c.name));
    const preSnap = hasShell ? snapshotWorkspaceFiles(workspaceDir) : null;
    rustCore.setProgressHandler((callId, _kind, text) => {
      onEvent?.({ type: 'tool_output_delta', id: callId, chunk: text + '\n' });
    });
    onEvent?.({
      type: 'status',
      text: `Rust engine: executing ${run.length} tool call${run.length === 1 ? '' : 's'} in parallel (${run.map((c) => c.name).join(', ')})…`,
    });
    try {
      const results = await rustCore.toolsBatch(
        workspaceDir,
        run.map((c) => ({ id: c.id, name: c.name, args: c.args }))
      );
      if (!results || results.length !== run.length) return null;
      const byId = new Map(results.map((r) => [r.id, r]));
      const out: BatchToolOutcome[] = [];
      for (const tc of run) {
        const r = byId.get(tc.id);
        if (!r) return null;
        out.push(
          await finalize(
            tc,
            {
              toolName: tc.name,
              success: r.ok,
              output: r.output,
              filesChanged: r.filesChanged,
            },
            SHELL_TOOLS.has(tc.name) ? preSnap : null
          )
        );
      }
      return out;
    } catch {
      return null;
    } finally {
      rustCore.setProgressHandler(null);
    }
  };

  const PATH_ARG_TOOLS = new Set([
    'read_file', 'read', 'cat',
    'write_file', 'write_to_file', 'create_file', 'write',
    'edit_file', 'replace_file_content', 'edit',
    'delete_file', 'remove_file',
    'list_directory', 'list', 'grep',
  ]);
  const isRustEligible = (tc: ExecutableToolCall): boolean => {
    if (tc.parseError || !RUST_TOOL_NAMES.has(tc.name)) return false;
    // Mode-denied tools (#20) never take the Rust path — runSingle refuses them.
    if (denyTools?.has(tc.name)) return false;
    // Path jail parity (Finding E-1): the Rust sidecar containment is lexical
    // only, so any path-bearing call must first pass the full TS jail
    // (including symlink resolution). Refused paths fall back to the TS path,
    // which returns the jail error as the tool result.
    if (PATH_ARG_TOOLS.has(tc.name)) {
      const raw = String(
        tc.args?.path || tc.args?.filePath || tc.args?.file_path || tc.args?.filepath ||
          tc.args?.filename || tc.args?.target_file || tc.args?.file || ''
      ).trim();
      if (raw && !tryResolveInsideWorkspace(workspaceDir, raw)) return false;
    }
    return true;
  };

  // Step snapshot (#11): before a batch that can mutate the workspace,
  // snapshot it so the agent can undo_last_step if the step goes wrong.
  const MUTATING_TOOLS = new Set([
    'write_file', 'write_to_file', 'create_file', 'write',
    'edit_file', 'replace_file_content', 'edit',
    'delete_file', 'remove_file',
  ]);
  if (calls.some((c) => !c.parseError && (MUTATING_TOOLS.has(c.name) || SHELL_TOOLS.has(c.name)))) {
    await pushStepSnapshot(workspaceDir, `before ${calls.map((c) => c.name).join(', ')}`).catch(() => {});
  }

  let i = 0;
  while (i < calls.length) {
    // Build a Rust-eligible run starting at i.
    if (isRustEligible(calls[i])) {
      const run: ExecutableToolCall[] = [];
      const usedTargets = new Set<string>();
      let j = i;
      while (j < calls.length && isRustEligible(calls[j])) {
        const c = calls[j];
        if (SHELL_TOOLS.has(c.name)) {
          // Shell calls run through Rust only as a single-call run (streaming
          // + snapshot-based change detection stay correct).
          if (run.length > 0) break;
          run.push(c);
          j++;
          break;
        }
        if (RUST_MUTATING_TOOLS.has(c.name)) {
          const target = rustTargetPath(c.args);
          if (target && usedTargets.has(target)) break;
          if (target) usedTargets.add(target);
        }
        run.push(c);
        j++;
      }
      const heavySingle =
        run.length === 1 && ['grep', 'glob', 'bash', 'run_command', 'terminal'].includes(run[0].name);
      if (run.length >= 2 || heavySingle) {
        const rustOutcomes = await runRustRun(run);
        if (rustOutcomes) {
          outcomes.push(...rustOutcomes);
          i = j;
          continue;
        }
      }
    }
    if (!calls[i].parseError && UniversalToolEngine.isReadOnlyTool(calls[i].name)) {
      const readBatch: ExecutableToolCall[] = [];
      while (i < calls.length && !calls[i].parseError && UniversalToolEngine.isReadOnlyTool(calls[i].name)) {
        readBatch.push(calls[i]);
        i++;
      }
      const batchResults = await Promise.all(readBatch.map(runSingle));
      outcomes.push(...batchResults);
    } else {
      outcomes.push(await runSingle(calls[i]));
      i++;
    }
  }

  // Per-edit lint/test feedback (#3, Aider pattern): if this batch mutated
  // files, run the project's own check commands ONCE and attach the result
  // to the last mutating outcome, so the model sees failures in this turn's
  // tool results — while its context is hot — instead of only at the gate.
  if (brainState) {
    const mutating = outcomes.filter((o) => (o.result.filesChanged?.length || 0) > 0);
    if (mutating.length > 0) {
      const check = await runProjectChecks(workspaceDir).catch(() => null);
      if (check && check.ran) {
        const target = mutating[mutating.length - 1];
        if (check.ok) {
          target.result.output += `\n[project checks after edit: PASS (${check.commands.join(' + ')})]`;
          brainState.projectCheckPassedAtEpoch = brainState.editEpoch;
          if (brainState.lastFailedCommand?.startsWith('[project checks]')) {
            brainState.lastFailedCommand = null;
          }
        } else {
          target.result.output += `\n[project checks after edit: FAILED — fix these before finishing]\n${check.summary}`;
          brainState.lastFailedCommand = `[project checks]\n${check.summary}`;
          onEvent?.({ type: 'status', text: 'Project checks failed after the last edit — feedback sent to the agent.' });
        }
      }
    }
  }

  return outcomes;
}

export interface BrainGateResult {
  shouldContinue: boolean;
  correctionPrompt?: string;
  /** True when the run must end as INCOMPLETE (never as success). */
  incomplete?: boolean;
  /** Why the run is incomplete, when it is. */
  reason?: string;
  /** Titles of steps still owed to the user, when any. */
  remainingTodos?: string[];
}

/**
 * Brain Completion Gate — completion must be EARNED. Before an agent may
 * finish a turn with zero tool calls, this verifies:
 * 1. Modified files pass automated syntax/type checks (re-run after every
 *    fix attempt; a failed verify can never be waved through)
 * 2. No failed bash/verification command was left unresolved
 * 3. No checklist steps (todowrite OR markdown plan) remain incomplete
 *
 * There are NO silent give-up caps: while turns remain, unfinished work
 * always sends the agent back to work. When the turn budget is genuinely
 * exhausted, the gate reports `incomplete` so the caller ends the run as
 * INCOMPLETE with the remaining steps listed — never as success.
 */
export async function evaluateBrainCompletionGate(params: {
  workspaceDir: string;
  brainState: AgentRunBrainState;
  filesWrittenByTools: Set<string>;
  turn: number;
  maxTurns: number;
  onEvent?: (event: any) => void;
}): Promise<BrainGateResult> {
  const { workspaceDir, brainState, filesWrittenByTools, turn, maxTurns, onEvent } = params;
  const canContinue = turn < maxTurns - 1;
  const remainingTodos = remainingBrainTodos(brainState);
  const remainingTitles = remainingTodos.map((t) => t.title);

  // Gate 1: Auto-verify edited/created files. Runs whenever there are
  // unverified edits — not one-shot — so a failed verify followed by a fix
  // attempt is always re-checked, and a failed verify is never forgotten.
  if (filesWrittenByTools.size > 0 && !brainState.verifiedAfterLastEdit) {
    brainState.autoVerifyRan = true;
    const gateId = `brain_verify_${turn}_${Date.now()}`;
    onEvent?.({
      type: 'tool_call',
      data: {
        id: gateId,
        name: 'verify_workspace',
        input: { paths: Array.from(filesWrittenByTools).slice(0, 12) },
        status: 'running',
      },
    });
    onEvent?.({ type: 'status', text: 'Brain running automated syntax & type checks…' });

    const report = await runWorkspaceAutoVerify(workspaceDir, filesWrittenByTools);
    onEvent?.({
      type: 'tool_result',
      data: {
        id: gateId,
        status: report.ok ? 'success' : 'failed',
        output: report.summary,
      },
    });
    // Live todo panel verify gating: completed steps upgrade to Verified only
    // on a real pass; a failure sends the active step back to In Progress.
    onEvent?.({
      type: 'verify_result',
      success: report.ok,
      summary: report.summary,
      source: 'auto-verify',
    });

    if (!report.ok) {
      brainState.autoFixNudges++;
      if (canContinue) {
        onEvent?.({
          type: 'status',
          text: 'Brain found syntax/type issues — auto-patching now…',
        });
        return {
          shouldContinue: true,
          correctionPrompt: `Automated verification found issues in your generated/edited files:\n${report.summary}\n\nFix every reported error cleanly right now and call verify_workspace to confirm 0 errors. Do not claim the task is complete until verification passes.`,
        };
      }
      return {
        shouldContinue: false,
        incomplete: true,
        reason: `Verification failed and the turn budget is exhausted: ${report.summary}`,
        remainingTodos: remainingTitles,
      };
    }
    brainState.verifiedAfterLastEdit = true;
  }

  // Gate 2: Unresolved failed command
  if (brainState.lastFailedCommand) {
    brainState.autoFixNudges++;
    const snippet = brainState.lastFailedCommand.slice(0, 2200);
    if (canContinue) {
      brainState.lastFailedCommand = null;
      onEvent?.({
        type: 'status',
        text: 'Brain detected failed command — diagnosing & auto-fixing…',
      });
      return {
        shouldContinue: true,
        correctionPrompt: `The previous command/check failed with:\n${snippet}\n\nDiagnose and fix the root cause in the workspace files now, then re-run verification.`,
      };
    }
    return {
      shouldContinue: false,
      incomplete: true,
      reason: `A command/check failed and could not be resolved: ${snippet.slice(0, 400)}`,
      remainingTodos: remainingTitles,
    };
  }

  // Gate 2b: FINAL project-level verification — mandatory for code-writing
  // runs. Per-file syntax verify (Gate 1) and the per-edit feedback loop do
  // not prove the PROJECT builds/tests green: files written outside tool
  // batches (fenced-code salvage, extra fenced blocks) never passed through
  // the per-edit loop, and a per-edit pass can predate the final edit state.
  // So before completion, whenever the project defines check commands
  // (package.json lint/typecheck/check/test scripts), those commands must
  // have passed at the CURRENT edit epoch. No commands defined => nothing
  // to run (exempt, recorded at this epoch so discovery is not repeated).
  if (filesWrittenByTools.size > 0 && brainState.projectCheckPassedAtEpoch < brainState.editEpoch) {
    const finalCheck = await runProjectChecks(workspaceDir).catch(() => null);
    if (finalCheck && finalCheck.ran) {
      if (!finalCheck.ok) {
        brainState.autoFixNudges++;
        const snippet = finalCheck.summary.slice(0, 2200);
        if (canContinue) {
          onEvent?.({
            type: 'status',
            text: 'Brain: final project build/test failed — sending back to fix before completion…',
          });
          return {
            shouldContinue: true,
            correctionPrompt: `Final project-level verification FAILED. The project's own commands must pass before this run can complete:\n${snippet}\n\nFix the root cause in the workspace files now, then re-run the failing command yourself to confirm it passes. Do not claim completion while the project's build/test is red.`,
          };
        }
        return {
          shouldContinue: false,
          incomplete: true,
          reason: `Final project-level verification failed and the turn budget is exhausted: ${finalCheck.summary.slice(0, 400)}`,
          remainingTodos: remainingTitles,
        };
      }
      brainState.projectCheckPassedAtEpoch = brainState.editEpoch;
      onEvent?.({
        type: 'verify_result',
        success: true,
        summary: `Final project checks passed: ${finalCheck.commands.join(' + ')}`,
        source: 'project-checks-final',
      });
    } else {
      // No project check commands discovered (or the runner itself errored
      // before running anything): nothing mandatory to run at project level.
      brainState.projectCheckPassedAtEpoch = brainState.editEpoch;
    }
  }

  // Gate 3: Incomplete plan steps (from todowrite OR a markdown plan)
  if (remainingTodos.length > 0) {
    brainState.continueNudges++;
    if (canContinue) {
      const preview = remainingTodos
        .slice(0, 8)
        .map((t) => `- ${t.title}`)
        .join('\n');
      onEvent?.({
        type: 'status',
        text: `Brain: ${remainingTodos.length} plan step(s) still unfinished — continuing…`,
      });
      return {
        shouldContinue: true,
        correctionPrompt: `You still have ${remainingTodos.length} incomplete step(s) in your plan/checklist:\n${preview}\n\nContinue implementing them completely right now inside "${workspaceDir}" without asking the user. A plan alone is NOT a finished task. Use write_file/edit_file for the actual work, and mark each finished step as completed in todowrite.`,
      };
    }
    return {
      shouldContinue: false,
      incomplete: true,
      reason: `${remainingTodos.length} plan step(s) were never implemented before the turn budget ran out.`,
      remainingTodos: remainingTitles,
    };
  }

  // Gate 4: Constitution lint (#14) — deterministic check of the files this
  // run wrote against the workspace's explicit never/must-not rules.
  if (filesWrittenByTools.size > 0 && brainState.constitutionPassedAtEpoch < brainState.editEpoch) {
    const violations = lintConstitution(workspaceDir, Array.from(filesWrittenByTools));
    if (violations.length > 0) {
      if (canContinue) {
        onEvent?.({ type: 'status', text: 'Brain: constitution violation detected — sending back to fix…' });
        return {
          shouldContinue: true,
          correctionPrompt: `Your changes violate the project constitution (MONOAGENT.md):\n${formatConstitutionViolations(violations)}\n\nRemove every banned construct from the files you wrote and re-verify. The constitution is not advisory — the run cannot complete while a violation stands.`,
        };
      }
      return {
        shouldContinue: false,
        incomplete: true,
        reason: `Constitution violations remain: ${formatConstitutionViolations(violations)}`,
        remainingTodos: remainingTitles,
      };
    }
    brainState.constitutionPassedAtEpoch = brainState.editEpoch;
  }

  // Gate 5: Blocking Stop hooks (#1) — user/project Stop hooks (e.g. the
  // project's own test suite) run INSIDE the gate; a non-zero exit vetoes
  // completion and the hook output becomes the correction prompt.
  if (stopGateHook && brainState.editEpoch > 0 && brainState.stopGatePassedAtEpoch < brainState.editEpoch) {
    const verdict = await stopGateHook(workspaceDir).catch(() => null);
    if (verdict && verdict.blocked) {
      const snippet = verdict.output.slice(0, 2200);
      if (canContinue) {
        onEvent?.({ type: 'status', text: 'Brain: Stop hook failed — the run cannot complete yet…' });
        return {
          shouldContinue: true,
          correctionPrompt: `A project Stop hook (e.g. the project's own checks/tests) FAILED, so this run cannot be marked complete:\n${snippet}\n\nFix the underlying problem in the workspace files now, then finish again — the Stop hooks will be re-run.`,
        };
      }
      return {
        shouldContinue: false,
        incomplete: true,
        reason: `Stop hook blocked completion: ${snippet.slice(0, 400)}`,
        remainingTodos: remainingTitles,
      };
    }
    brainState.stopGatePassedAtEpoch = brainState.editEpoch;
  }

  // Gate 6: Preview console check (#4) — when the run touched web files and
  // a preview provider is available, the agent must have run preview_console
  // with a clean (error-free) result after its last edit.
  if (previewGateHook && brainState.previewCleanAtEpoch < brainState.editEpoch) {
    const info = await previewGateHook({
      workspaceDir,
      filesChanged: Array.from(filesWrittenByTools),
    }).catch(() => null);
    if (info && info.available && info.webFilesTouched) {
      if (canContinue) {
        onEvent?.({ type: 'status', text: 'Brain: web output not yet preview-verified — checking the built page…' });
        return {
          shouldContinue: true,
          correctionPrompt: `You changed web files but have not verified the result in the preview. Call preview_start, then preview_console, and fix every console error or runtime failure you find. The run can only complete after a preview_console result with 0 errors following your last edit.`,
        };
      }
      return {
        shouldContinue: false,
        incomplete: true,
        reason: 'Web files were changed but never preview-verified (no clean preview_console result).',
        remainingTodos: remainingTitles,
      };
    }
    brainState.previewCleanAtEpoch = brainState.editEpoch;
  }

  // Gate 7: Cross-model review (#8) — a different role model reviews the
  // actual diff; blocking findings reopen the run with the findings as the
  // correction prompt.
  if (reviewGateHook && filesWrittenByTools.size > 0 && brainState.reviewPassedAtEpoch < brainState.editEpoch) {
    const verdict = await reviewGateHook({
      workspaceDir,
      filesChanged: Array.from(filesWrittenByTools),
    }).catch(() => null);
    if (verdict && verdict.blocking) {
      const snippet = verdict.findings.slice(0, 2200);
      if (canContinue) {
        onEvent?.({ type: 'status', text: 'Brain: reviewer found blocking issues — sending back to fix…' });
        return {
          shouldContinue: true,
          correctionPrompt: `An independent reviewer model examined your diff and reported BLOCKING findings:\n${snippet}\n\nAddress every blocking finding in the code now, then re-verify. Do not argue with the review — fix the code or, if a finding is factually wrong, make the code clearly correct so a re-review passes.`,
        };
      }
      return {
        shouldContinue: false,
        incomplete: true,
        reason: `Reviewer blocking findings remain: ${snippet.slice(0, 400)}`,
        remainingTodos: remainingTitles,
      };
    }
    brainState.reviewPassedAtEpoch = brainState.editEpoch;
  }

  return { shouldContinue: false };
}
