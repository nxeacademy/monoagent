import * as fs from 'fs';
import * as path from 'path';

/**
 * Trajectory recording & replay (best-agent #9, SWE-agent/Cline eval
 * pattern): every agent run leaves a structured, tool-level trajectory —
 * prompt, model, each tool call with its arguments and result excerpt,
 * completion-gate interventions, and the final earned status. Trajectories
 * are the raw material for evaluation: a failed run can be exported as an
 * eval case in one click, and any run can be replayed step by step in the
 * Command Center.
 *
 * Storage: one JSONL file per run under the base dir (userData/trajectories
 * in the app; a temp dir in tests). Line 1 is the run header; the last line
 * is the run footer with the final status.
 */

export interface TrajectoryStep {
  at: number;
  kind: 'tool' | 'gate' | 'note';
  tool?: string;
  argsSummary?: string;
  success?: boolean;
  outputExcerpt?: string;
  filesChanged?: string[];
  note?: string;
}

export interface TrajectoryHeader {
  kind: 'header';
  runId: string;
  startedAt: number;
  workspaceDir: string;
  prompt: string;
  model: string;
}

export interface TrajectoryFooter {
  kind: 'footer';
  status: string;
  finishedAt: number;
  steps: number;
}

export class TrajectoryRecorder {
  public readonly runId: string;
  private steps: TrajectoryStep[] = [];
  private header: TrajectoryHeader;

  constructor(info: { workspaceDir: string; prompt: string; model: string }) {
    this.runId = `run-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    this.header = {
      kind: 'header',
      runId: this.runId,
      startedAt: Date.now(),
      workspaceDir: info.workspaceDir,
      prompt: info.prompt.slice(0, 2000),
      model: info.model,
    };
  }

  recordTool(step: { tool: string; argsSummary?: string; success: boolean; output?: string; filesChanged?: string[] }): void {
    this.steps.push({
      at: Date.now(),
      kind: 'tool',
      tool: step.tool,
      argsSummary: (step.argsSummary || '').slice(0, 400),
      success: step.success,
      outputExcerpt: (step.output || '').slice(0, 600),
      filesChanged: step.filesChanged || [],
    });
  }

  recordGate(note: string): void {
    this.steps.push({ at: Date.now(), kind: 'gate', note: note.slice(0, 800) });
  }

  recordNote(note: string): void {
    this.steps.push({ at: Date.now(), kind: 'note', note: note.slice(0, 800) });
  }

  /** Serialise header + steps + footer as JSONL. */
  finish(status: string): string {
    const footer: TrajectoryFooter = {
      kind: 'footer',
      status,
      finishedAt: Date.now(),
      steps: this.steps.length,
    };
    return [this.header, ...this.steps, footer].map((l) => JSON.stringify(l)).join('\n') + '\n';
  }

  get stepCount(): number {
    return this.steps.length;
  }
}

let baseDir: string | null = null;

export function setTrajectoryBaseDir(dir: string | null): void {
  baseDir = dir;
}

export function getTrajectoryBaseDir(): string | null {
  return baseDir;
}

export function persistTrajectory(recorder: TrajectoryRecorder, status: string): string | null {
  if (!baseDir) return null;
  try {
    fs.mkdirSync(baseDir, { recursive: true });
    const file = path.join(baseDir, `${recorder.runId}.jsonl`);
    fs.writeFileSync(file, recorder.finish(status), 'utf8');
    return file;
  } catch {
    return null;
  }
}

export interface TrajectorySummary {
  runId: string;
  startedAt: number;
  prompt: string;
  model: string;
  status: string;
  steps: number;
}

export function listTrajectories(dir?: string): TrajectorySummary[] {
  const root = dir || baseDir;
  if (!root) return [];
  let files: string[] = [];
  try {
    files = fs.readdirSync(root).filter((f) => f.endsWith('.jsonl'));
  } catch {
    return [];
  }
  const out: TrajectorySummary[] = [];
  for (const file of files.sort().reverse()) {
    try {
      const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n').filter(Boolean);
      const header = JSON.parse(lines[0]) as TrajectoryHeader;
      const footer = JSON.parse(lines[lines.length - 1]) as TrajectoryFooter;
      out.push({
        runId: header.runId,
        startedAt: header.startedAt,
        prompt: header.prompt,
        model: header.model,
        status: footer.kind === 'footer' ? footer.status : 'unknown',
        steps: footer.kind === 'footer' ? footer.steps : lines.length - 1,
      });
    } catch {}
  }
  return out.slice(0, 100);
}

export function readTrajectory(
  runId: string,
  dir?: string
): { header: TrajectoryHeader; steps: TrajectoryStep[]; footer: TrajectoryFooter | null } | null {
  const root = dir || baseDir;
  if (!root || !/^run-[a-z0-9-]+$/i.test(runId)) return null;
  try {
    const lines = fs.readFileSync(path.join(root, `${runId}.jsonl`), 'utf8').split('\n').filter(Boolean);
    const parsed = lines.map((l) => JSON.parse(l));
    const header = parsed[0] as TrajectoryHeader;
    const footer = parsed[parsed.length - 1]?.kind === 'footer' ? (parsed[parsed.length - 1] as TrajectoryFooter) : null;
    const steps = parsed.slice(1, footer ? -1 : undefined) as TrajectoryStep[];
    return { header, steps, footer };
  } catch {
    return null;
  }
}

/** One-click export of a run as an eval case (#9 → feeds the #2 harness). */
export function trajectoryToEvalCase(
  runId: string,
  dir?: string
): { name: string; prompt: string; expectedStatus: string; toolSequence: string[]; sourceRun: string } | null {
  const traj = readTrajectory(runId, dir);
  if (!traj) return null;
  return {
    name: `trajectory-${runId}`,
    prompt: traj.header.prompt,
    expectedStatus: traj.footer?.status || 'unknown',
    toolSequence: traj.steps.filter((s) => s.kind === 'tool').map((s) => s.tool || ''),
    sourceRun: runId,
  };
}
