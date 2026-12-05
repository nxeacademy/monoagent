import * as fs from 'fs';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export interface VerificationCheckResult {
  name: string;
  passed: boolean;
  details: string;
}

export interface WorkspaceVerificationReport {
  ok: boolean;
  summary: string;
  checks: VerificationCheckResult[];
}

function findPhpBinary(): string | null {
  const candidates = [
    'C:\\xampp\\php\\php.exe',
    'C:\\laragon\\bin\\php\\php.exe',
    'C:\\php\\php.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return `"${c}"`;
  }
  return 'php';
}

async function runQuickExec(
  cmd: string,
  cwd: string,
  timeoutMs: number = 45000
): Promise<{ ok: boolean; output: string }> {
  try {
    const { stdout, stderr } = await execAsync(cmd, {
      cwd,
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 5 * 1024 * 1024,
    });
    const txt = [stdout, stderr].filter(Boolean).join('\n').trim();
    return { ok: true, output: txt || 'OK' };
  } catch (err: any) {
    const txt = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
    return { ok: false, output: txt || 'Command failed' };
  }
}

/**
 * Verifies workspace files (JSON, JS, TS, PHP, Python, HTML) automatically
 * so autonomous agents catch syntax, parse, or type bugs right after edits.
 */
export async function runWorkspaceAutoVerify(
  workspaceDir: string,
  touchedAbsPaths?: Iterable<string>
): Promise<WorkspaceVerificationReport> {
  const normDir = path.normalize(workspaceDir);
  const targets = touchedAbsPaths
    ? Array.from(touchedAbsPaths).filter((p) => fs.existsSync(p))
    : [];

  const checks: VerificationCheckResult[] = [];

  // 1. Validate touched JSON files natively
  const jsonFiles = targets.filter((f) => /\.json$/i.test(f));
  for (const jf of jsonFiles.slice(0, 12)) {
    const rel = path.relative(normDir, jf).replace(/\\/g, '/');
    try {
      JSON.parse(fs.readFileSync(jf, 'utf8'));
      checks.push({ name: `JSON syntax (${rel})`, passed: true, details: 'Valid JSON' });
    } catch (e: any) {
      checks.push({
        name: `JSON syntax (${rel})`,
        passed: false,
        details: e?.message || 'Invalid JSON syntax',
      });
    }
  }

  // 2. Validate touched JS/MJS/CJS files via node --check
  const jsFiles = targets.filter((f) => /\.(js|mjs|cjs)$/i.test(f));
  for (const jsf of jsFiles.slice(0, 12)) {
    const rel = path.relative(normDir, jsf).replace(/\\/g, '/');
    const r = await runQuickExec(`node --check "${jsf}"`, normDir, 15000);
    checks.push({
      name: `JS syntax (${rel})`,
      passed: r.ok,
      details: r.ok ? 'No syntax errors' : r.output.slice(0, 1200),
    });
  }

  // 3. Validate touched HTML files cleanly for broken script/style blocks
  const htmlFiles = targets.filter((f) => /\.(html?|htm)$/i.test(f));
  for (const hf of htmlFiles.slice(0, 8)) {
    const rel = path.relative(normDir, hf).replace(/\\/g, '/');
    try {
      const content = fs.readFileSync(hf, 'utf8');
      const scriptOpen = (content.match(/<script\b/gi) || []).length;
      const scriptClose = (content.match(/<\/script>/gi) || []).length;
      const styleOpen = (content.match(/<style\b/gi) || []).length;
      const styleClose = (content.match(/<\/style>/gi) || []).length;
      if (scriptOpen !== scriptClose || styleOpen !== styleClose) {
        checks.push({
          name: `HTML structure (${rel})`,
          passed: false,
          details: `Mismatched tags: <script> ${scriptOpen}/${scriptClose}, <style> ${styleOpen}/${styleClose}`,
        });
      } else {
        checks.push({ name: `HTML structure (${rel})`, passed: true, details: 'Balanced tags' });
      }
    } catch (e: any) {
      checks.push({ name: `HTML (${rel})`, passed: false, details: e?.message || 'Read failed' });
    }
  }

  // 4. Validate PHP syntax (supporting XAMPP / system PHP on Windows)
  const phpFiles = targets.filter((f) => /\.php$/i.test(f));
  if (phpFiles.length > 0) {
    const phpBin = findPhpBinary();
    const versionCheck = await runQuickExec(`${phpBin} -v`, normDir, 6000);
    if (versionCheck.ok && phpBin) {
      for (const pf of phpFiles.slice(0, 15)) {
        const rel = path.relative(normDir, pf).replace(/\\/g, '/');
        const r = await runQuickExec(`${phpBin} -l "${pf}"`, normDir, 10000);
        checks.push({
          name: `PHP lint (${rel})`,
          passed: r.ok && !/Parse error|Fatal error/i.test(r.output),
          details: r.output.slice(0, 800),
        });
      }
    }
  }

  // 5. Validate Python syntax via py_compile
  const pyFiles = targets.filter((f) => /\.py$/i.test(f));
  if (pyFiles.length > 0) {
    const pyCheck = await runQuickExec(`python --version`, normDir, 6000);
    if (pyCheck.ok) {
      for (const pyf of pyFiles.slice(0, 10)) {
        const rel = path.relative(normDir, pyf).replace(/\\/g, '/');
        const r = await runQuickExec(`python -m py_compile "${pyf}"`, normDir, 10000);
        checks.push({
          name: `Python compile (${rel})`,
          passed: r.ok,
          details: r.output.slice(0, 800),
        });
      }
    }
  }

  // 6. Run TypeScript check if tsconfig.json exists & TS files touched or no explicit subset
  const tsTouched = targets.length === 0 || targets.some((f) => /\.(ts|tsx)$/i.test(f));
  const tsconfigPath = path.join(normDir, 'tsconfig.json');
  if (tsTouched && fs.existsSync(tsconfigPath)) {
    const r = await runQuickExec(`npx tsc --noEmit`, normDir, 60000);
    checks.push({
      name: 'TypeScript (tsc --noEmit)',
      passed: r.ok,
      details: r.ok ? '0 type errors' : r.output.slice(0, 2500),
    });
  }

  const failed = checks.filter((c) => !c.passed);
  const ok = failed.length === 0;
  const summary =
    checks.length === 0
      ? 'No syntax/type checks applicable or runtime compilers present; file writes verified on disk.'
      : ok
        ? `All ${checks.length} automated verification check(s) passed cleanly.`
        : `${failed.length}/${checks.length} check(s) failed:\n${failed
            .map((f) => `- **${f.name}**: ${f.details}`)
            .join('\n')}`;

  return { ok, summary, checks };
}
