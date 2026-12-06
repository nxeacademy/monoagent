import * as path from 'path';
import { inspectShellCommand, inspectFilePath } from './tool-inspector';

export interface SandboxVerdict {
  allowed: boolean;
  reason?: string;
}

/**
 * Sandboxed shell (feature 46): deterministic command gate for agent-run and
 * terminal commands. Blocks destructive system-wide operations, writes to
 * absolute paths outside the workspace, and network exfiltration tools.
 * This is a policy gate layered over the OS process (not a kernel sandbox);
 * the report states that limitation honestly.
 */
export class SandboxService {
  private workspaceRoot = '';

  public setWorkspace(root: string): void {
    this.workspaceRoot = root ? path.normalize(root) : '';
  }

  /** Path-level inspection (#19): credential/system paths are not allowed
   *  through the sandbox without human approval (this boolean API maps
   *  "ask" to blocked-with-reason; the approval flow lives in the gate). */
  public checkPath(filePath: string): SandboxVerdict {
    const finding = inspectFilePath(filePath);
    if (finding.verdict === 'allow') return { allowed: true };
    return { allowed: false, reason: `Inspector [${finding.rule}]: ${finding.reason}` };
  }

  public checkCommand(command: string): SandboxVerdict {
    const cmd = (command || '').trim();
    if (!cmd) return { allowed: false, reason: 'Empty command.' };
    // Independent inspector layer (#19): hard-deny patterns block here too.
    const finding = inspectShellCommand(cmd);
    if (finding.verdict === 'deny') {
      return { allowed: false, reason: `Inspector [${finding.rule}]: ${finding.reason}` };
    }
    const lower = cmd.toLowerCase();

    const hardBlocks: Array<[RegExp, string]> = [
      [/\brm\s+(-[a-z]*\s+)*\/\s*($|[|;&])/, 'Refusing to delete the filesystem root.'],
      [/\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(\/|~|\$home)(\s|$)/i, 'Refusing recursive force-delete of a home/root path.'],
      [/\bmkfs\b|\bformat\s+[a-z]:/i, 'Disk formatting is blocked by the sandbox.'],
      [/\bdd\s+.*of=\/dev\//i, 'Raw disk writes are blocked by the sandbox.'],
      [/\bshutdown\b|\breboot\b|\bhalt\b/i, 'Power commands are blocked by the sandbox.'],
      [/\breg\s+(add|delete)\b.*\\(run|runonce)/i, 'Registry autostart changes are blocked by the sandbox.'],
      [/>\s*\/etc\//, 'Writing to /etc is blocked by the sandbox.'],
      [/\bchmod\s+777\s+\//, 'chmod 777 on system paths is blocked by the sandbox.'],
    ];
    for (const [re, reason] of hardBlocks) {
      if (re.test(cmd)) return { allowed: false, reason };
    }

    // Absolute-path writes outside the workspace (redirects and common write flags).
    if (this.workspaceRoot) {
      const absPaths = cmd.match(/(?:^|\s)([a-zA-Z]:\\[^\s"']+|\/[^\s"']+)/g) || [];
      for (const raw of absPaths) {
        const p = path.normalize(raw.trim().replace(/["']$/, ''));
        const systemOk = /^\/(usr|bin|sbin|lib|etc|dev|proc|sys|tmp)(\/|$)/.test(p.replace(/\\/g, '/'));
        if (systemOk) continue;
        const rel = path.relative(this.workspaceRoot, p);
        const outside = rel.startsWith('..') || path.isAbsolute(rel);
        const looksLikeWrite = />|tee\s|cp\s.*\s|mv\s.*\s|out-file/i.test(cmd);
        if (outside && looksLikeWrite && !p.startsWith('/dev')) {
          return {
            allowed: false,
            reason: `Sandbox: write target "${p}" is outside the workspace "${this.workspaceRoot}".`,
          };
        }
      }
    }

    if (/\b(curl|wget)\b[^|]*\|\s*(sh|bash|powershell)/i.test(lower)) {
      return { allowed: false, reason: 'Piping a downloaded script straight into a shell is blocked by the sandbox.' };
    }
    return { allowed: true };
  }
}
