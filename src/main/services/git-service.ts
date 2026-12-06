import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { GitRepoStatus, GitFileStatus, GitCommit } from '../../shared/types';

const rawExecAsync = promisify(exec);
const execAsync = async (cmd: string, opts?: any): Promise<{ stdout: string; stderr: string }> => {
  const res = (await rawExecAsync(cmd, { windowsHide: true, encoding: 'utf8', ...opts })) as { stdout: string | Buffer; stderr: string | Buffer };
  return { stdout: String(res.stdout), stderr: String(res.stderr) };
};

export class GitService {
  // ------------------------------------------------------------ Shadow git
  // Best-agent #5 (Roo checkpoints pattern): a private shadow repository
  // per workspace, stored OUTSIDE the workspace, so checkpoints and
  // rollback work even in folders that are not git repositories.
  private shadowBaseDir: string | null = null;

  public setShadowBaseDir(dir: string): void {
    this.shadowBaseDir = dir;
  }

  public shadowDirFor(cwd: string): string | null {
    if (!this.shadowBaseDir) return null;
    const key = crypto.createHash('sha1').update(path.resolve(cwd)).digest('hex').slice(0, 16);
    return path.join(this.shadowBaseDir, key);
  }

  public async isGitRepo(cwd: string): Promise<boolean> {
    try {
      await execAsync('git rev-parse --is-inside-work-tree', { cwd });
      return true;
    } catch {
      return false;
    }
  }

  private async shadowGit(cwd: string, args: string): Promise<{ stdout: string; stderr: string }> {
    const shadow = this.shadowDirFor(cwd);
    if (!shadow) throw new Error('shadow base dir not configured');
    return execAsync(`git --git-dir="${shadow}" --work-tree="${cwd}" ${args}`, { cwd });
  }

  private async ensureShadowRepo(cwd: string): Promise<boolean> {
    const shadow = this.shadowDirFor(cwd);
    if (!shadow) return false;
    try {
      if (!fs.existsSync(path.join(shadow, 'HEAD'))) {
        fs.mkdirSync(shadow, { recursive: true });
        // Bare: the shadow dir is a pure GIT_DIR; the workspace stays the
        // work tree via --work-tree on every operation.
        await execAsync(`git init --bare "${shadow}"`, {});
        await this.shadowGit(cwd, 'config user.email "monoagent@localhost"');
        await this.shadowGit(cwd, 'config user.name "MonoAgent"');
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Checkpoint into the shadow repo; works in non-git folders. */
  public async createShadowCheckpoint(cwd: string, description: string): Promise<string | null> {
    try {
      if (!(await this.ensureShadowRepo(cwd))) return null;
      await this.shadowGit(cwd, 'add -A');
      const { stdout: statusOut } = await this.shadowGit(cwd, 'status --porcelain');
      const msg = `monoagent: checkpoint [${new Date().toISOString()}] - ${description.replace(/"/g, '\\"')}`;
      if (statusOut.trim().length > 0) {
        await this.shadowGit(cwd, `commit -m "${msg}"`).catch(() => {});
      } else {
        // Nothing to commit: if the repo has no HEAD yet (empty workspace),
        // an empty commit still gives the checkpoint a hash to revert to.
        const hasHead = await this.shadowGit(cwd, 'rev-parse HEAD').then(() => true).catch(() => false);
        if (!hasHead) await this.shadowGit(cwd, `commit --allow-empty -m "${msg}"`).catch(() => {});
      }
      const { stdout } = await this.shadowGit(cwd, 'rev-parse HEAD');
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }

  public async rollbackShadowCheckpoint(cwd: string, commitHash: string): Promise<boolean> {
    try {
      if (!this.shadowDirFor(cwd) || !fs.existsSync(path.join(this.shadowDirFor(cwd)!, 'HEAD'))) return false;
      await this.shadowGit(cwd, `reset --hard "${commitHash}"`);
      await this.shadowGit(cwd, 'clean -fd').catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  public async getShadowFileAtCommit(cwd: string, commitHash: string, filePath: string): Promise<string> {
    try {
      const rel = path.relative(path.resolve(cwd), path.resolve(cwd, filePath)).replace(/\\/g, '/');
      if (!rel || rel.startsWith('..')) return '';
      const { stdout } = await this.shadowGit(cwd, `show "${commitHash}:${rel}"`);
      return stdout;
    } catch {
      return '';
    }
  }

  public async getLog(cwd: string, limit = 10): Promise<GitCommit[]> {
    try {
      const { stdout } = await execAsync(`git log -n ${limit} --pretty=format:"%H|%h|%s|%an|%cr"`, { cwd });
      if (!stdout.trim()) return [];
      return stdout.split('\n').filter(Boolean).map((line) => {
        const [hash, shortHash, message, author, date] = line.split('|');
        return { hash, shortHash, message, author, date };
      });
    } catch {
      return [];
    }
  }

  public async getStatus(cwd: string): Promise<GitRepoStatus> {
    try {
      // Check if git repo
      await execAsync('git rev-parse --is-inside-work-tree', { cwd });
      
      const { stdout: branchOut } = await execAsync('git branch --show-current', { cwd });
      const branch = branchOut.trim() || 'HEAD';

      const { stdout: statusOut } = await execAsync('git status --porcelain', { cwd });
      const lines = statusOut.split('\n').filter((l) => l.trim().length > 0);

      // Fetch precise line additions and deletions via git numstat (Antigravity-Style Diff Stats)
      const numstatMap: Record<string, { additions: number; deletions: number }> = {};
      try {
        const { stdout: diffOut } = await execAsync('git diff --numstat', { cwd });
        diffOut.split('\n').filter(Boolean).forEach((line) => {
          const parts = line.split(/\t+/);
          if (parts.length >= 3) {
            const add = parseInt(parts[0], 10) || 0;
            const del = parseInt(parts[1], 10) || 0;
            const file = parts[2].trim();
            numstatMap[file] = { additions: add, deletions: del };
          }
        });
        const { stdout: stagedDiffOut } = await execAsync('git diff --cached --numstat', { cwd });
        stagedDiffOut.split('\n').filter(Boolean).forEach((line) => {
          const parts = line.split(/\t+/);
          if (parts.length >= 3) {
            const add = parseInt(parts[0], 10) || 0;
            const del = parseInt(parts[1], 10) || 0;
            const file = parts[2].trim();
            if (numstatMap[file]) {
              numstatMap[file].additions += add;
              numstatMap[file].deletions += del;
            } else {
              numstatMap[file] = { additions: add, deletions: del };
            }
          }
        });
      } catch {}

      const files: GitFileStatus[] = lines.map((line) => {
        const x = line[0];
        const y = line[1];
        const filePath = line.substring(3).trim();

        const staged = x !== ' ' && x !== '?';
        let status: GitFileStatus['status'] = 'modified';
        if (x === '?' || y === '?') status = 'untracked';
        else if (x === 'A' || y === 'A') status = 'added';
        else if (x === 'D' || y === 'D') status = 'deleted';
        else if (x === 'R' || y === 'R') status = 'renamed';

        const stats = numstatMap[filePath] || { additions: status === 'untracked' ? 1 : 0, deletions: 0 };

        return {
          path: filePath,
          status,
          staged,
          additions: stats.additions,
          deletions: stats.deletions,
        };
      });

      const commits = await this.getLog(cwd, 6);

      return {
        isRepo: true,
        branch,
        files,
        commits,
        ahead: 0,
        behind: 0,
      };
    } catch {
      return {
        isRepo: false,
        branch: '',
        files: [],
        commits: [],
        ahead: 0,
        behind: 0,
      };
    }
  }

  public async stage(cwd: string, filePath: string): Promise<boolean> {
    try {
      await execAsync(`git add "${filePath}"`, { cwd });
      return true;
    } catch {
      return false;
    }
  }

  public async unstage(cwd: string, filePath: string): Promise<boolean> {
    try {
      await execAsync(`git restore --staged "${filePath}"`, { cwd });
      return true;
    } catch {
      return false;
    }
  }

  public async commit(cwd: string, message: string): Promise<boolean> {
    try {
      const sanitized = message.replace(/"/g, '\\"');
      await execAsync(`git commit -m "${sanitized}"`, { cwd });
      return true;
    } catch {
      return false;
    }
  }

  public async getDiff(cwd: string, filePath?: string): Promise<string> {
    try {
      const cmd = filePath ? `git diff "${filePath}"` : 'git diff';
      const { stdout } = await execAsync(cmd, { cwd });
      return stdout;
    } catch {
      return '';
    }
  }

  public async createCheckpoint(cwd: string, description: string): Promise<string | null> {
    // Git workspaces keep the project-git behaviour; every other folder
    // gets a shadow-git checkpoint so rollback always works (#5).
    if (!(await this.isGitRepo(cwd))) {
      return this.createShadowCheckpoint(cwd, description);
    }
    try {
      const { stdout: statusOut } = await execAsync('git status --porcelain', { cwd });
      if (statusOut.trim().length > 0) {
        await execAsync('git add -A', { cwd });
        const msg = `monoagent: checkpoint [${new Date().toISOString()}] - ${description.replace(/"/g, '\\"')}`;
        await execAsync(`git commit -m "${msg}"`, { cwd }).catch(() => {});
      }
      const { stdout } = await execAsync('git rev-parse HEAD', { cwd });
      return stdout.trim() || null;
    } catch {
      return this.createShadowCheckpoint(cwd, description);
    }
  }

  public async getFileAtCommit(
    cwd: string,
    commitHash: string,
    filePath: string
  ): Promise<{ original: string; current: string }> {
    const normCwd = path.normalize(path.resolve(cwd));
    const absPath = path.isAbsolute(filePath)
      ? path.normalize(filePath)
      : path.resolve(normCwd, filePath);
    const relPosix = path.relative(normCwd, absPath).replace(/\\/g, '/');

    let current = '';
    try {
      if (fs.existsSync(absPath)) {
        current = fs.readFileSync(absPath, 'utf-8');
      }
    } catch {}

    let original = '';
    if (commitHash && relPosix && !relPosix.startsWith('..')) {
      try {
        const { stdout } = await execAsync(`git show "${commitHash}:${relPosix}"`, { cwd: normCwd });
        original = stdout;
      } catch {
        // Not in the project repo — try the shadow repo (#5), else the file
        // did not exist at checkpoint time (newly created during the turn).
        original = await this.getShadowFileAtCommit(normCwd, commitHash, relPosix).catch(() => '');
      }
    }

    return { original, current };
  }

  public async rollbackCheckpoint(cwd: string, commitHash?: string): Promise<boolean> {
    // Non-git folders roll back through the shadow repo (#5).
    if (!(await this.isGitRepo(cwd))) {
      if (!commitHash) return false;
      return this.rollbackShadowCheckpoint(cwd, commitHash);
    }
    try {
      if (commitHash) {
        await execAsync(`git reset --hard "${commitHash}"`, { cwd });
        await execAsync('git clean -fd', { cwd }).catch(() => {});
      } else {
        await execAsync('git reset --hard HEAD~1', { cwd });
      }
      return true;
    } catch {
      // The hash may belong to the shadow repo (workspace became a repo
      // after the checkpoint was taken) — try it before giving up.
      if (commitHash) return this.rollbackShadowCheckpoint(cwd, commitHash);
      return false;
    }
  }
}

