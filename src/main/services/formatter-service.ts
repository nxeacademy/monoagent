import * as fs from 'fs';
import * as path from 'path';
import { exec } from 'child_process';

/**
 * Auto-format on write (best-agent #12, OpenCode formatter.ts pattern).
 * After the agent writes/edits a file, the project's formatter runs over
 * just that file so diffs stay clean and lint round-trips shrink.
 *
 * Resolution order for a workspace:
 *   1. An explicit settings command template (`formatterCommand`, with
 *      `{file}` substituted) — always wins when set.
 *   2. A locally installed Prettier (`node_modules/.bin/prettier`), used
 *      only when the project actually depends on prettier or carries a
 *      prettier config — never imposed on projects that don't use it.
 * Formatting NEVER fails the tool call: a formatter error is reported as a
 * note in the tool output and the original content stands.
 */

export interface FormatterSettings {
  autoFormatOnWrite?: boolean;
  formatterCommand?: string;
}

const FORMATTABLE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.json', '.css', '.scss', '.html', '.md', '.vue', '.svelte',
]);

export class FormatterService {
  private settings: FormatterSettings = {};

  public setSettings(settings: FormatterSettings): void {
    this.settings = settings || {};
  }

  /** Detect the format command for a file, or null when none applies. */
  public detectCommand(workspaceDir: string, absFile: string): string | null {
    if (this.settings.autoFormatOnWrite === false) return null;
    const ext = path.extname(absFile).toLowerCase();
    if (!FORMATTABLE_EXTS.has(ext)) return null;
    const custom = (this.settings.formatterCommand || '').trim();
    if (custom) return custom.replace(/\{file\}/g, `"${absFile}"`);
    if (this.projectUsesPrettier(workspaceDir)) {
      const bin = path.join(
        workspaceDir,
        'node_modules',
        '.bin',
        process.platform === 'win32' ? 'prettier.cmd' : 'prettier'
      );
      if (fs.existsSync(bin)) return `"${bin}" --write "${absFile}"`;
    }
    return null;
  }

  private projectUsesPrettier(workspaceDir: string): boolean {
    try {
      const pkgPath = path.join(workspaceDir, 'package.json');
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
        if (deps.prettier) return true;
        if (pkg.prettier) return true;
      }
    } catch {}
    for (const cfg of ['.prettierrc', '.prettierrc.json', '.prettierrc.js', 'prettier.config.js', '.prettierrc.yml', '.prettierrc.yaml']) {
      if (fs.existsSync(path.join(workspaceDir, cfg))) return true;
    }
    return false;
  }

  /** Format one file; returns a human note for the tool output, or null. */
  public async formatFile(workspaceDir: string, absFile: string): Promise<string | null> {
    const command = this.detectCommand(workspaceDir, absFile);
    if (!command) return null;
    const before = this.readSafe(absFile);
    const ok = await new Promise<boolean>((resolve) => {
      exec(
        command,
        { cwd: workspaceDir, timeout: 20_000, windowsHide: true, maxBuffer: 1024 * 1024 },
        (err) => resolve(!err)
      );
    });
    if (!ok) return `Formatter failed (left file as written): ${command.split(' ')[0]}`;
    const after = this.readSafe(absFile);
    if (before !== null && after !== null && before !== after) {
      return 'Auto-formatted after write.';
    }
    return null; // already formatted — no noise
  }

  private readSafe(file: string): string | null {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  }
}
