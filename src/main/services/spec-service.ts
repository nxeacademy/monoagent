import * as fs from 'fs';
import * as path from 'path';

/**
 * SpecService — Spec Mode (feature 35): a gated, document-driven workflow
 * for larger features.
 *
 * Layout per feature:
 *   <workspace>/.monoagent/specs/<slug>/
 *     requirements.md
 *     design.md
 *     tasks.md
 *     state.json        — { stage, feature }
 *
 * Stage flow (strictly in order):
 *   none → requirements → design → tasks → approved → (implementing)
 *
 * start() creates the spec and lands on 'requirements'. Each approveStage()
 * call advances exactly one stage, optionally writing that stage's document.
 * Advancing from a stage that has no next stage throws a clear Error.
 */

export interface SpecState {
  stage: 'none' | 'requirements' | 'design' | 'tasks' | 'approved' | 'implementing';
  feature: string;
}

export type SpecDocName = 'requirements.md' | 'design.md' | 'tasks.md';

const SPEC_STAGES: readonly SpecState['stage'][] = [
  'none',
  'requirements',
  'design',
  'tasks',
  'approved',
  'implementing',
];

function isSpecStage(value: unknown): value is SpecState['stage'] {
  return typeof value === 'string' && (SPEC_STAGES as readonly string[]).includes(value);
}

function slugify(feature: string): string {
  const slug = feature
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : 'feature';
}

function noneState(): SpecState {
  return { stage: 'none', feature: '' };
}

export class SpecService {
  private workspaceRoot: string | null = null;
  private state: SpecState = noneState();
  private slug: string | null = null;

  constructor() {
    // The active spec is restored by setWorkspace() when one exists on disk.
  }

  setWorkspace(root: string): void {
    this.workspaceRoot = root;
    this.state = noneState();
    this.slug = null;
    this.restoreLatestSpec();
  }

  getState(): SpecState {
    return { ...this.state };
  }

  async start(feature: string, requirementsMd: string): Promise<SpecState> {
    const dir = this.specDirFor(feature, true);
    if (!dir) {
      throw new Error('SpecService: no workspace set — call setWorkspace() before start().');
    }
    this.slug = slugify(feature);
    fs.writeFileSync(path.join(dir, 'requirements.md'), requirementsMd, 'utf8');
    this.state = { stage: 'requirements', feature };
    this.persistState(dir);
    return this.getState();
  }

  async approveStage(designMd?: string, tasksMd?: string): Promise<SpecState> {
    const dir = this.currentSpecDir();
    if (!dir || this.state.stage === 'none') {
      throw new Error('SpecService: no active spec — call start() before approveStage().');
    }
    switch (this.state.stage) {
      case 'requirements': {
        if (typeof designMd === 'string') {
          fs.writeFileSync(path.join(dir, 'design.md'), designMd, 'utf8');
        }
        this.state = { ...this.state, stage: 'design' };
        break;
      }
      case 'design': {
        if (typeof tasksMd === 'string') {
          fs.writeFileSync(path.join(dir, 'tasks.md'), tasksMd, 'utf8');
        }
        this.state = { ...this.state, stage: 'tasks' };
        break;
      }
      case 'tasks': {
        this.state = { ...this.state, stage: 'approved' };
        break;
      }
      default: {
        throw new Error(
          `SpecService: cannot advance spec "${this.state.feature}" — stage "${this.state.stage}" ` +
            'has no next stage (expected order: requirements → design → tasks → approved).',
        );
      }
    }
    this.persistState(dir);
    return this.getState();
  }

  readDoc(name: SpecDocName): string {
    const dir = this.currentSpecDir();
    if (!dir) return '';
    try {
      const file = path.join(dir, name);
      if (!fs.existsSync(file)) return '';
      return fs.readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  }

  // -------------------------------------------------------------- Internals

  private specsRoot(): string | null {
    if (!this.workspaceRoot) return null;
    return path.join(this.workspaceRoot, '.monoagent', 'specs');
  }

  private specDirFor(feature: string, create: boolean): string | null {
    const root = this.specsRoot();
    if (!root) return null;
    const dir = path.join(root, slugify(feature));
    if (create) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  private currentSpecDir(): string | null {
    const root = this.specsRoot();
    if (!root || !this.slug) return null;
    return path.join(root, this.slug);
  }

  private persistState(dir: string): void {
    try {
      fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(this.state, null, 2), 'utf8');
    } catch {
      // Best-effort; in-memory state remains authoritative for this session.
    }
  }

  private readStateFile(dir: string): SpecState | null {
    try {
      const file = path.join(dir, 'state.json');
      if (!fs.existsSync(file)) return null;
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof parsed !== 'object' || parsed === null) return null;
      const rec = parsed as Record<string, unknown>;
      if (!isSpecStage(rec.stage) || typeof rec.feature !== 'string') return null;
      return { stage: rec.stage, feature: rec.feature };
    } catch {
      return null;
    }
  }

  /** Restore the most recently modified spec in the workspace, if any. */
  private restoreLatestSpec(): void {
    const root = this.specsRoot();
    if (!root) return;
    try {
      if (!fs.existsSync(root)) return;
      const entries = fs.readdirSync(root, { withFileTypes: true });
      let best: { slug: string; state: SpecState; mtimeMs: number } | null = null;
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const dir = path.join(root, entry.name);
        const restored = this.readStateFile(dir);
        if (!restored || restored.stage === 'none') continue;
        let mtimeMs = 0;
        try {
          mtimeMs = fs.statSync(path.join(dir, 'state.json')).mtimeMs;
        } catch {
          mtimeMs = 0;
        }
        if (!best || mtimeMs > best.mtimeMs) {
          best = { slug: entry.name, state: restored, mtimeMs };
        }
      }
      if (best) {
        this.slug = best.slug;
        this.state = best.state;
      }
    } catch {
      // No readable specs — stay in the 'none' state.
    }
  }
}
