import { execFile } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

/**
 * Git-worktree parallel agents — feature 30, with the registry/bookkeeping
 * that parallel sub-agent runs (feature 29) build on.
 *
 * Each agent gets an isolated git worktree under
 * `<workspace>/.monoagent/worktrees/<id>` on its own branch
 * `monoagent/agent-<id>`, so several agents can work the same repo at once
 * without stepping on each other's working tree.
 *
 * The registry persists at `<workspace>/.monoagent/worktree-agents.json`;
 * `listWorktrees()` merges it with the live `git worktree list --porcelain`
 * output so entries whose worktree was removed externally drop out and
 * unregistered MonoAgent worktrees are discovered.
 *
 * Uses only Node builtins (execFile — no shell, no argument interpolation).
 */

export interface WorktreeAgent {
  id: string;
  branch: string;
  path: string;
  task: string;
  status: 'created' | 'running' | 'done' | 'failed' | 'removed';
  createdAt: number;
}

const execFileAsync = promisify(execFile);

export class ParallelAgentService {
  private workspaceRoot = '';

  constructor() {}

  public setWorkspace(root: string): void {
    this.workspaceRoot = root ? path.normalize(path.resolve(root)) : '';
  }

  // ---------------------------------------------------------------------------
  // Git helpers
  // ---------------------------------------------------------------------------

  private requireWorkspace(): string {
    if (!this.workspaceRoot) {
      throw new Error('No workspace set for ParallelAgentService');
    }
    return this.workspaceRoot;
  }

  private async git(args: string[]): Promise<string> {
    const { stdout } = await execFileAsync('git', args, {
      cwd: this.requireWorkspace(),
      windowsHide: true,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
    return String(stdout);
  }

  /** True when the workspace is inside a git working tree. Never throws. */
  public async isGitRepo(): Promise<boolean> {
    if (!this.workspaceRoot) return false;
    try {
      const out = await this.git(['rev-parse', '--is-inside-work-tree']);
      return out.trim() === 'true';
    } catch {
      return false;
    }
  }

  private async requireGitRepo(): Promise<void> {
    if (!(await this.isGitRepo())) {
      throw new Error('Workspace is not a git repository');
    }
  }

  /** Live worktree paths from `git worktree list --porcelain` (normalized). */
  private async gitWorktreePaths(): Promise<Set<string>> {
    const paths = new Set<string>();
    try {
      const out = await this.git(['worktree', 'list', '--porcelain']);
      for (const line of out.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('worktree ')) {
          paths.add(path.normalize(trimmed.slice('worktree '.length).trim()));
        }
      }
    } catch {
      // Not a repo / git missing — caller treats this as an empty live set.
    }
    return paths;
  }

  // ---------------------------------------------------------------------------
  // Registry persistence
  // ---------------------------------------------------------------------------

  private registryPath(): string {
    return path.join(this.requireWorkspace(), '.monoagent', 'worktree-agents.json');
  }

  private loadRegistry(): WorktreeAgent[] {
    try {
      const file = this.registryPath();
      if (!fs.existsSync(file)) return [];
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'));
      if (!Array.isArray(parsed)) return [];
      const agents: WorktreeAgent[] = [];
      for (const raw of parsed) {
        const a = this.normalizeAgent(raw);
        if (a) agents.push(a);
      }
      return agents;
    } catch {
      return [];
    }
  }

  private saveRegistry(agents: WorktreeAgent[]): void {
    const file = this.registryPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(agents, null, 2), 'utf-8');
  }

  private normalizeAgent(raw: unknown): WorktreeAgent | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || !r.id) return null;
    if (typeof r.path !== 'string' || !r.path) return null;
    const statuses: WorktreeAgent['status'][] = ['created', 'running', 'done', 'failed', 'removed'];
    return {
      id: r.id,
      branch: typeof r.branch === 'string' ? r.branch : `monoagent/agent-${r.id}`,
      path: r.path,
      task: typeof r.task === 'string' ? r.task : '',
      status: statuses.includes(r.status as WorktreeAgent['status'])
        ? (r.status as WorktreeAgent['status'])
        : 'created',
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    };
  }

  private newId(): string {
    return `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Create a worktree + branch for a new parallel agent.
   * Throws Error('Workspace is not a git repository') outside a git repo.
   * The registry entry is recorded (status 'created') before the git call so
   * a failed creation is bookkept as 'failed' rather than lost.
   */
  public async createWorktree(task: string): Promise<WorktreeAgent> {
    const root = this.requireWorkspace();
    await this.requireGitRepo();

    const id = this.newId();
    const branch = `monoagent/agent-${id}`;
    const worktreePath = path.join(root, '.monoagent', 'worktrees', id);

    const agent: WorktreeAgent = {
      id,
      branch,
      path: worktreePath,
      task: task ?? '',
      status: 'created',
      createdAt: Date.now(),
    };

    const registry = this.loadRegistry();
    registry.push(agent);
    this.saveRegistry(registry);

    try {
      fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
      await this.git(['worktree', 'add', '-b', branch, worktreePath, 'HEAD']);
    } catch (err) {
      agent.status = 'failed';
      this.saveRegistry(registry);
      throw err instanceof Error
        ? err
        : new Error(`Failed to create worktree for agent ${id}`);
    }

    return { ...agent };
  }

  /**
   * Registry entries merged with live `git worktree list --porcelain`:
   * - registered agents whose worktree no longer exists in git (and are not
   *   mid-creation/failed bookkeeping) are reported as 'removed';
   * - live worktrees under `.monoagent/worktrees/` that are missing from the
   *   registry are discovered and appended.
   * Returns [] outside a git repo.
   */
  public async listWorktrees(): Promise<WorktreeAgent[]> {
    if (!this.workspaceRoot) return [];
    if (!(await this.isGitRepo())) return [];

    const registry = this.loadRegistry();
    const livePaths = await this.gitWorktreePaths();
    const worktreesRoot = path.join(this.workspaceRoot, '.monoagent', 'worktrees');

    const merged: WorktreeAgent[] = [];
    const registeredPaths = new Set<string>();

    for (const agent of registry) {
      const normalized = path.normalize(agent.path);
      registeredPaths.add(normalized);
      if (agent.status === 'removed') {
        merged.push(agent);
      } else if (livePaths.has(normalized)) {
        merged.push(agent);
      } else if (agent.status === 'created' || agent.status === 'failed') {
        // Never materialised (or creation failed) — keep the bookkeeping.
        merged.push(agent);
      } else {
        merged.push({ ...agent, status: 'removed' });
      }
    }

    for (const livePath of livePaths) {
      if (registeredPaths.has(livePath)) continue;
      if (!livePath.startsWith(worktreesRoot)) continue;
      const id = path.basename(livePath);
      merged.push({
        id,
        branch: `monoagent/agent-${id}`,
        path: livePath,
        task: '',
        status: 'created',
        createdAt: 0,
      });
    }

    return merged;
  }

  /**
   * Remove an agent's worktree (`git worktree remove`, `--force` when asked),
   * prune stale git bookkeeping and mark the registry entry 'removed'.
   * Throws Error('Workspace is not a git repository') outside a git repo and
   * a clear error for an unknown agent id.
   */
  public async removeWorktree(id: string, force = false): Promise<void> {
    this.requireWorkspace();
    await this.requireGitRepo();

    const registry = this.loadRegistry();
    const agent = registry.find((a) => a.id === id);
    if (!agent) {
      throw new Error(`Worktree agent not found: ${id}`);
    }

    const args = ['worktree', 'remove'];
    if (force) args.push('--force');
    args.push(agent.path);
    try {
      await this.git(args);
    } catch (err) {
      // If the directory is already gone, prune is enough; otherwise surface.
      if (fs.existsSync(agent.path)) throw err;
      await this.git(['worktree', 'prune']).catch(() => {});
    }

    agent.status = 'removed';
    this.saveRegistry(registry);
  }
}
