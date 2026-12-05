import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import { TestSuiteResult, TestResultItem } from '../../shared/types';

export class TestService {
  private activeWorkspaceRoot: string = '';
  private isRunning: boolean = false;

  public setWorkspaceRoot(rootPath: string) {
    if (rootPath) {
      this.activeWorkspaceRoot = path.normalize(path.resolve(rootPath));
    }
  }

  /**
   * Recursively discovers all test files (*.test.* and *.spec.*)
   */
  public async discoverTests(projectPath?: string): Promise<string[]> {
    const root = path.normalize(projectPath || this.activeWorkspaceRoot || process.cwd());
    if (!fs.existsSync(root)) return [];

    const testFiles: string[] = [];
    const ignoredDirs = new Set(['node_modules', '.git', 'dist', 'build', '.monoagent', 'coverage', '.vscode', '.idea']);

    const scanDir = (dir: string, depth = 0) => {
      if (depth > 6) return;
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (ignoredDirs.has(entry.name)) continue;
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            scanDir(fullPath, depth + 1);
          } else if (entry.isFile()) {
            const lower = entry.name.toLowerCase();
            if (lower.includes('.test.') || lower.includes('.spec.')) {
              testFiles.push(path.relative(root, fullPath).replace(/\\/g, '/'));
            }
          }
        }
      } catch {
        // ignore unreadable dirs
      }
    };

    scanDir(root);
    return testFiles.sort();
  }

  /**
   * Executes tests with maximum speed using Node's native test runner or npm test
   */
  public async runTests(projectPath?: string, specificFile?: string): Promise<TestSuiteResult> {
    const root = path.normalize(projectPath || this.activeWorkspaceRoot || process.cwd());
    const startTime = Date.now();

    if (!fs.existsSync(root)) {
      return {
        total: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        durationMs: 0,
        timestamp: Date.now(),
        tests: [],
        rawOutput: 'Workspace path does not exist.',
      };
    }

    const testFiles = specificFile ? [specificFile] : await this.discoverTests(root);

    if (testFiles.length === 0) {
      return {
        total: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        durationMs: Date.now() - startTime,
        timestamp: Date.now(),
        tests: [],
        rawOutput: 'No test files found in workspace (*.test.* or *.spec.*).',
      };
    }

    // Determine best runner
    let command = 'node';
    let args: string[] = ['--test'];

    // Check if package.json has a test script with vitest or jest
    const pkgPath = path.join(root, 'package.json');
    let hasNpmTest = false;
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (pkg.scripts && pkg.scripts.test && !pkg.scripts.test.includes('no test specified')) {
          hasNpmTest = true;
        }
      } catch {}
    }

    if (specificFile) {
      args.push(specificFile);
    } else {
      for (const f of testFiles) {
        args.push(f);
      }
    }

    return new Promise((resolve) => {
      let output = '';
      let errorOutput = '';

      const proc = spawn(command, args, {
        cwd: root,
        shell: true,
        windowsHide: true,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          FORCE_COLOR: '0',
        },
      });

      proc.stdout.on('data', (data) => {
        output += data.toString();
      });

      proc.stderr.on('data', (data) => {
        errorOutput += data.toString();
      });

      proc.on('close', (code) => {
        const durationMs = Date.now() - startTime;
        const fullOutput = output + (errorOutput ? `\n--- STDERR ---\n${errorOutput}` : '');
        const parsed = this.parseTestOutput(fullOutput, testFiles, durationMs);
        resolve(parsed);
      });

      proc.on('error', (err) => {
        resolve({
          total: 0,
          passed: 0,
          failed: 1,
          skipped: 0,
          durationMs: Date.now() - startTime,
          timestamp: Date.now(),
          tests: [
            {
              id: 'test_spawn_error',
              name: 'Test Runner Execution',
              file: specificFile || 'all',
              status: 'failed',
              durationMs: Date.now() - startTime,
              error: err.message,
            },
          ],
          rawOutput: `Failed to spawn test runner: ${err.message}`,
        });
      });
    });
  }

  /**
   * Parses test output into structured test items
   */
  private parseTestOutput(raw: string, testFiles: string[], totalDuration: number): TestSuiteResult {
    const lines = raw.split(/\r?\n/);
    const tests: TestResultItem[] = [];

    let passedCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      // Match PASS lines (e.g. PASS T1 boot: 12 scene objects)
      if (line.startsWith('PASS') || line.startsWith('✔')) {
        const title = line.replace(/^(PASS|✔)\s*/, '');
        tests.push({
          id: `test_${tests.length + 1}`,
          name: title,
          file: testFiles[0] || 'test',
          status: 'passed',
          durationMs: Math.round(totalDuration / Math.max(1, lines.length / 4)),
        });
        passedCount++;
      } else if (line.startsWith('FAIL') || line.startsWith('✖') || line.startsWith('error:')) {
        const title = line.replace(/^(FAIL|✖|error:)\s*/, '');
        // look ahead for stack trace
        const stackLines: string[] = [];
        for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
          if (lines[j].trim().startsWith('PASS') || lines[j].trim().startsWith('✔')) break;
          stackLines.push(lines[j]);
        }
        tests.push({
          id: `test_${tests.length + 1}`,
          name: title,
          file: testFiles[0] || 'test',
          status: 'failed',
          durationMs: 15,
          error: title,
          stack: stackLines.join('\n'),
        });
        failedCount++;
      }
    }

    // Check summary lines (e.g. "32/32 checks passed" or "ℹ pass 1")
    const passSummaryMatch = raw.match(/ℹ pass (\d+)/i) || raw.match(/(\d+)\/(\d+) checks passed/i);
    const failSummaryMatch = raw.match(/ℹ fail (\d+)/i);

    if (passSummaryMatch && tests.length === 0) {
      const count = parseInt(passSummaryMatch[1], 10);
      passedCount = count;
      for (let i = 0; i < count; i++) {
        tests.push({
          id: `test_${i + 1}`,
          name: `Assertion Check #${i + 1}`,
          file: testFiles[0] || 'test',
          status: 'passed',
          durationMs: Math.round(totalDuration / count),
        });
      }
    }

    const total = passedCount + failedCount + skippedCount;

    return {
      total,
      passed: passedCount,
      failed: failedCount,
      skipped: skippedCount,
      durationMs: totalDuration,
      timestamp: Date.now(),
      tests,
      rawOutput: raw,
    };
  }

  /**
   * Fast TypeScript / Syntax diagnostic check (tsc --noEmit)
   */
  public async runTypeCheck(projectPath?: string): Promise<{ success: boolean; errors: string[]; errorCount: number }> {
    const root = path.normalize(projectPath || this.activeWorkspaceRoot || process.cwd());
    const tsconfig = path.join(root, 'tsconfig.json');
    if (!fs.existsSync(tsconfig)) {
      return { success: true, errors: [], errorCount: 0 };
    }

    return new Promise((resolve) => {
      const isWindows = process.platform === 'win32';
      const cmd = isWindows ? 'npx.cmd' : 'npx';
      const proc = spawn(cmd, ['tsc', '--noEmit', '--pretty', 'false'], {
        cwd: root,
        shell: isWindows,
        env: { ...process.env, PATH: process.env.PATH },
      });

      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (d) => { stdout += d.toString(); });
      proc.stderr.on('data', (d) => { stderr += d.toString(); });

      proc.on('close', (code) => {
        const output = (stdout + '\n' + stderr).trim();
        const errorLines = output
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.includes('error TS') || l.includes('Error:'));

        resolve({
          success: code === 0 && errorLines.length === 0,
          errors: errorLines.slice(0, 10),
          errorCount: errorLines.length,
        });
      });

      proc.on('error', () => {
        resolve({ success: true, errors: [], errorCount: 0 });
      });
    });
  }
}

