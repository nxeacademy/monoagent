import * as fs from 'fs';
import * as path from 'path';
import { exec } from 'child_process';

/**
 * Per-edit project checks (best-agent #3, Aider lint/test pattern).
 * Discovers the project's own check commands from package.json scripts and
 * runs them after an edit batch, so failures reach the model in the SAME
 * turn's tool results — while the context is hot — instead of only at the
 * completion gate.
 *
 * Discovery (first match wins per slot): lint slot = lint | typecheck |
 * check; test slot = test. Both slots run when present. No package.json or
 * no scripts => nothing runs (the per-file auto-verify still applies).
 */

export interface ProjectCheckResult {
  ran: boolean;
  ok: boolean;
  summary: string;
  commands: string[];
}

const MAX_OUTPUT_CHARS = 2400;

export function discoverProjectCheckCommands(workspaceDir: string): string[] {
  try {
    const pkgPath = path.join(workspaceDir, 'package.json');
    if (!fs.existsSync(pkgPath)) return [];
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const scripts = pkg.scripts || {};
    const commands: string[] = [];
    const lintScript = ['lint', 'typecheck', 'check'].find((n) => typeof scripts[n] === 'string' && scripts[n].trim());
    if (lintScript) commands.push(`npm run ${lintScript} --silent`);
    if (typeof scripts.test === 'string' && scripts.test.trim() && !/no test specified/i.test(scripts.test)) {
      commands.push('npm test --silent');
    }
    return commands;
  } catch {
    return [];
  }
}

function runOne(command: string, cwd: string, timeoutMs: number): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    exec(
      command,
      { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024, shell: process.platform === 'win32' ? undefined : '/bin/bash' },
      (err, stdout, stderr) => {
        const out = `${stdout || ''}\n${stderr || ''}`.trim();
        resolve({ ok: !err, output: out });
      }
    );
  });
}

export async function runProjectChecks(
  workspaceDir: string,
  timeoutMs = 90_000
): Promise<ProjectCheckResult> {
  const commands = discoverProjectCheckCommands(workspaceDir);
  if (commands.length === 0) return { ran: false, ok: true, summary: '', commands };
  const parts: string[] = [];
  let ok = true;
  for (const command of commands) {
    const res = await runOne(command, workspaceDir, timeoutMs);
    if (!res.ok) ok = false;
    parts.push(`$ ${command}\n${res.ok ? 'OK' : 'FAILED'}\n${res.output.slice(0, MAX_OUTPUT_CHARS)}`);
    if (!res.ok) break; // first failure is the actionable one
  }
  return { ran: true, ok, summary: parts.join('\n'), commands };
}
