import * as fs from 'fs';
import * as path from 'path';

export type PermissionMode = 'ask' | 'acceptEdits' | 'plan' | 'auto';
export type ToolDecision = 'allow' | 'ask' | 'deny';

export interface PermissionRule {
  tool: string; // tool name or '*'
  decision: ToolDecision;
}

export interface PermissionState {
  mode: PermissionMode;
  rules: PermissionRule[];
}

/**
 * Permission modes (feature 45) + plan-mode gate (feature 1 support).
 * Persisted per workspace in .monoagent/permissions.json.
 * - ask: everything risky asks (default; the existing SecurityService flow)
 * - acceptEdits: file edits allowed without asking, commands still ask
 * - plan: read-only — edits and commands are denied at the gate
 * - auto: a deterministic risk classifier allows LOW, asks on MEDIUM, denies HIGH/CRITICAL
 * Per-tool rules override the mode.
 */
export class PermissionModeService {
  private workspaceRoot = '';
  private state: PermissionState = { mode: 'ask', rules: [] };

  public setWorkspace(root: string): void {
    this.workspaceRoot = root;
    this.load();
  }

  private file(): string {
    return path.join(this.workspaceRoot, '.monoagent', 'permissions.json');
  }

  private load(): void {
    try {
      const f = this.file();
      if (this.workspaceRoot && fs.existsSync(f)) {
        const raw = JSON.parse(fs.readFileSync(f, 'utf-8'));
        if (raw && typeof raw.mode === 'string') {
          this.state = { mode: raw.mode as PermissionMode, rules: Array.isArray(raw.rules) ? raw.rules : [] };
          return;
        }
      }
    } catch {}
    this.state = { mode: 'ask', rules: [] };
  }

  private persist(): void {
    try {
      if (!this.workspaceRoot) return;
      const f = this.file();
      const dir = path.dirname(f);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(f, JSON.stringify(this.state, null, 2), 'utf-8');
    } catch {}
  }

  public getState(): PermissionState {
    return { mode: this.state.mode, rules: [...this.state.rules] };
  }

  public setMode(mode: PermissionMode): PermissionState {
    this.state.mode = mode;
    this.persist();
    return this.getState();
  }

  public setRules(rules: PermissionRule[]): PermissionState {
    this.state.rules = Array.isArray(rules) ? rules : [];
    this.persist();
    return this.getState();
  }

  public isPlanMode(): boolean {
    return this.state.mode === 'plan';
  }

  /** Gate for a tool action. risk comes from SecurityService.classifyRisk for commands. */
  public decide(input: {
    tool: string;
    kind: 'edit' | 'command' | 'read';
    risk?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  }): ToolDecision {
    const rule = this.state.rules.find((r) => r.tool === input.tool || r.tool === '*');
    if (rule) return rule.decision;
    if (input.kind === 'read') return 'allow';
    switch (this.state.mode) {
      case 'plan':
        return 'deny';
      case 'acceptEdits':
        return input.kind === 'edit' ? 'allow' : 'ask';
      case 'auto':
        if (input.risk === 'HIGH' || input.risk === 'CRITICAL') return 'deny';
        if (input.risk === 'MEDIUM') return 'ask';
        return 'allow';
      case 'ask':
      default:
        return input.kind === 'edit' ? 'allow' : 'ask';
    }
  }
}
