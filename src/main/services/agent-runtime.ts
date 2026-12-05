import * as fs from 'fs';
import * as path from 'path';
import { UniversalToolEngine, ToolExecutionResult } from './universal-tools';
import { runWorkspaceAutoVerify } from './agent-brain';
import {
  RustCoreService,
  RUST_TOOL_NAMES,
  RUST_MUTATING_TOOLS,
  rustTargetPath,
} from './rust-core-service';

/** Shared Rust sidecar client (Performance Round 2). Null-safe everywhere. */
export const rustCore = new RustCoreService();

const SHELL_TOOLS = new Set(['bash', 'run_command', 'terminal']);

export interface AgentHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AgentRunOptions {
  history?: AgentHistoryTurn[];
  images?: string[];
  /** Active specialist role — the NVIDIA service resolves its model from Settings roleModels. */
  specialistRole?: string;
}

export interface AgentRunBrainState {
  latestTodos: Array<{ id: string; title: string; specialist: string; status: string }>;
  verifiedAfterLastEdit: boolean;
  lastFailedCommand: string | null;
  autoVerifyRan: boolean;
  continueNudges: number;
  autoFixNudges: number;
}

export function createBrainState(): AgentRunBrainState {
  return {
    latestTodos: [],
    verifiedAfterLastEdit: false,
    lastFailedCommand: null,
    autoVerifyRan: false,
    continueNudges: 0,
    autoFixNudges: 0,
  };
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
2. PLAN MULTI-STEP WORK: When a task takes 3+ distinct steps, call \`todowrite\` to keep a clean live checklist updated as steps move from pending -> in_progress -> completed.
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
}): Promise<BatchToolOutcome[]> {
  const { workspaceDir, calls, filesWrittenByTools, onEvent, brainState } = params;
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
      }
      if (execResult.taskSteps) {
        brainState.latestTodos = execResult.taskSteps;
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
          brainState.lastFailedCommand = null;
          if (/\b(tsc|test|vitest|jest|pytest|lint|build|php\s+-l|py_compile|check)\b/i.test(cmdStr)) {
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

  const runSingle = async (tc: ExecutableToolCall): Promise<BatchToolOutcome> => {
    const preBashSnap =
      !tc.parseError && SHELL_TOOLS.has(tc.name) ? snapshotWorkspaceFiles(workspaceDir) : null;
    const execResult: ToolExecutionResult = tc.parseError
      ? {
          toolName: tc.name,
          success: false,
          output: `Invalid JSON arguments (${tc.parseError}). Re-call ${tc.name} with valid JSON.`,
        }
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

  const isRustEligible = (tc: ExecutableToolCall): boolean =>
    !tc.parseError && RUST_TOOL_NAMES.has(tc.name);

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

  return outcomes;
}

/**
 * Brain Completion Gate: before an agent finishes a turn with zero tool calls, verifies:
 * 1. No checklist steps remain incomplete
 * 2. No failed bash/verification command was left unresolved
 * 3. Modified files pass automated syntax/type checks (triggering auto-fix loop if bugs found)
 */
export async function evaluateBrainCompletionGate(params: {
  workspaceDir: string;
  brainState: AgentRunBrainState;
  filesWrittenByTools: Set<string>;
  turn: number;
  maxTurns: number;
  onEvent?: (event: any) => void;
}): Promise<{ shouldContinue: boolean; correctionPrompt?: string }> {
  const { workspaceDir, brainState, filesWrittenByTools, turn, maxTurns, onEvent } = params;
  if (turn >= maxTurns - 2) {
    return { shouldContinue: false };
  }

  // Gate 1: Incomplete todowrite plan steps
  const remainingTodos = brainState.latestTodos.filter((t) => t.status !== 'completed');
  if (remainingTodos.length > 0 && brainState.continueNudges < 2) {
    brainState.continueNudges++;
    const preview = remainingTodos
      .slice(0, 5)
      .map((t) => `- ${t.title}`)
      .join('\n');
    onEvent?.({
      type: 'status',
      text: `Brain finishing ${remainingTodos.length} remaining task step(s)…`,
    });
    return {
      shouldContinue: true,
      correctionPrompt: `You still have ${remainingTodos.length} incomplete step(s) in your todowrite checklist:\n${preview}\n\nContinue implementing them completely right now inside "${workspaceDir}" without asking the user, and mark finished steps as completed in todowrite.`,
    };
  }

  // Gate 2: Unresolved failed command
  if (brainState.lastFailedCommand && brainState.autoFixNudges < 2) {
    brainState.autoFixNudges++;
    const snippet = brainState.lastFailedCommand.slice(0, 2200);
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

  // Gate 3: Auto-verify edited/created files before ending turn
  if (filesWrittenByTools.size > 0 && !brainState.verifiedAfterLastEdit && !brainState.autoVerifyRan) {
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

    if (report.ok) {
      brainState.verifiedAfterLastEdit = true;
      return { shouldContinue: false };
    }

    if (brainState.autoFixNudges < 2) {
      brainState.autoFixNudges++;
      onEvent?.({
        type: 'status',
        text: 'Brain found syntax/type issues — auto-patching now…',
      });
      return {
        shouldContinue: true,
        correctionPrompt: `Automated verification found issues in your generated/edited files:\n${report.summary}\n\nFix every reported error cleanly right now and call verify_workspace to confirm 0 errors.`,
      };
    }
  }

  return { shouldContinue: false };
}
