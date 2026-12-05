import * as fs from 'fs';
import * as path from 'path';

export interface UsageEvent {
  id: string;
  ts: number;
  model: string;
  keyId?: string;
  promptTokens: number;
  completionTokens: number;
  taskLabel?: string;
}

export interface UsageSummary {
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  requests: number;
  byModel: Array<{ model: string; requests: number; tokens: number }>;
  byKey: Array<{ keyId: string; requests: number; tokens: number }>;
  sessionTokens: number;
  budgetTokens: number;
  budgetUsedPercent: number;
  budgetExceeded: boolean;
}

/**
 * Per-task / per-model / per-key usage meter (feature 47).
 * Persists to <userData>/monoagent-usage.json. Budget cap is a session token
 * budget; when exceeded, checkBudget() reports it and the agent run handler
 * stops new runs with a clear message (never a silent no-op).
 */
export class UsageService {
  private filePath: string;
  private events: UsageEvent[] = [];
  private budgetTokens = 0;
  private sessionStart = Date.now();

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, 'monoagent-usage.json');
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
        this.events = Array.isArray(raw.events) ? raw.events.slice(-2000) : [];
        this.budgetTokens = Number(raw.budgetTokens || 0);
      }
    } catch {}
  }

  private persist(): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        this.filePath,
        JSON.stringify({ events: this.events.slice(-2000), budgetTokens: this.budgetTokens }, null, 2),
        'utf-8'
      );
    } catch {}
  }

  public record(e: Omit<UsageEvent, 'id' | 'ts'>): void {
    this.events.push({
      ...e,
      id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      ts: Date.now(),
    });
    if (this.events.length > 2000) this.events = this.events.slice(-2000);
    this.persist();
  }

  public setBudget(tokens: number): UsageSummary {
    this.budgetTokens = Math.max(0, Math.floor(tokens || 0));
    this.persist();
    return this.summary();
  }

  public resetSession(): UsageSummary {
    this.sessionStart = Date.now();
    return this.summary();
  }

  public summary(): UsageSummary {
    const byModelMap = new Map<string, { requests: number; tokens: number }>();
    const byKeyMap = new Map<string, { requests: number; tokens: number }>();
    let prompt = 0;
    let completion = 0;
    let session = 0;
    for (const e of this.events) {
      const t = e.promptTokens + e.completionTokens;
      prompt += e.promptTokens;
      completion += e.completionTokens;
      if (e.ts >= this.sessionStart) session += t;
      const m = byModelMap.get(e.model) || { requests: 0, tokens: 0 };
      m.requests += 1;
      m.tokens += t;
      byModelMap.set(e.model, m);
      const kid = e.keyId || 'unknown';
      const k = byKeyMap.get(kid) || { requests: 0, tokens: 0 };
      k.requests += 1;
      k.tokens += t;
      byKeyMap.set(kid, k);
    }
    const total = prompt + completion;
    return {
      totalPromptTokens: prompt,
      totalCompletionTokens: completion,
      totalTokens: total,
      requests: this.events.length,
      byModel: Array.from(byModelMap.entries()).map(([model, v]) => ({ model, ...v })),
      byKey: Array.from(byKeyMap.entries()).map(([keyId, v]) => ({ keyId, ...v })),
      sessionTokens: session,
      budgetTokens: this.budgetTokens,
      budgetUsedPercent:
        this.budgetTokens > 0 ? Math.min(100, Math.round((session / this.budgetTokens) * 100)) : 0,
      budgetExceeded: this.budgetTokens > 0 && session >= this.budgetTokens,
    };
  }

  /** Returns a clear refusal message when the session budget is exhausted, else null. */
  public budgetBlockMessage(): string | null {
    const s = this.summary();
    if (s.budgetExceeded) {
      return `Session token budget exhausted (${s.sessionTokens.toLocaleString()} / ${s.budgetTokens.toLocaleString()} tokens). Raise or clear the budget in the Command Center → Usage tab to continue.`;
    }
    return null;
  }
}
