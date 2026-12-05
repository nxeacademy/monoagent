import { SettingsStore } from './settings-store';
import { NVIDIA_NIM_BASE_URL } from './nvidia-agent-service';

export interface ParallelSpecialistResult {
  role: string;
  model: string;
  success: boolean;
  output: string;
  durationMs: number;
}

/**
 * Parallel sub-agents (feature 29): runs several specialist roles truly in
 * parallel against the NVIDIA chat endpoint (read-only analysis/planning
 * passes with isolated contexts), then merges their summaries. File-writing
 * stays with the main agentic run so parallel agents never collide on disk;
 * pair with worktree agents (feature 30) for parallel implementation.
 */
export class ParallelRunner {
  constructor(private settings: SettingsStore) {}

  private async callModel(model: string, system: string, user: string): Promise<string> {
    const keys = this.settings.getNvidiaApiKeys();
    if (keys.length === 0) throw new Error('No NVIDIA API key configured.');
    let lastErr: Error | null = null;
    for (const entry of keys) {
      try {
        const res = await fetch(`${NVIDIA_NIM_BASE_URL}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${entry.key}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user },
            ],
            temperature: 0.3,
            max_tokens: 2048,
          }),
        });
        if (res.status === 401 || res.status === 403) {
          this.settings.markKeyInvalid(entry.id, `HTTP ${res.status}`);
          lastErr = new Error(`HTTP ${res.status}`);
          continue;
        }
        if (res.status === 429 || res.status >= 500) {
          this.settings.markKeyCooldown(entry.id, 60_000, `HTTP ${res.status}`);
          lastErr = new Error(`HTTP ${res.status}`);
          continue;
        }
        if (!res.ok) throw new Error(`NVIDIA HTTP ${res.status}`);
        this.settings.markKeySuccess(entry.id);
        const json: any = await res.json();
        return String(json?.choices?.[0]?.message?.content || '').trim();
      } catch (err: any) {
        lastErr = err instanceof Error ? err : new Error(String(err));
      }
    }
    throw lastErr || new Error('All NVIDIA keys failed.');
  }

  public async runParallel(
    roles: string[],
    task: string,
    context: string
  ): Promise<{ results: ParallelSpecialistResult[]; merged: string }> {
    const started = Date.now();
    const results = await Promise.all(
      roles.map(async (role): Promise<ParallelSpecialistResult> => {
        const t0 = Date.now();
        const model = this.settings.getModelForRole(role);
        try {
          const output = await this.callModel(
            model,
            `You are MonoAgent's ${role} specialist. Analyse the task from your specialty only. Be concrete and concise. Do not write code files; return analysis, risks and a step list for your area.`,
            `TASK:\n${task}\n\nPROJECT CONTEXT:\n${context.slice(0, 12000)}`
          );
          return { role, model, success: true, output, durationMs: Date.now() - t0 };
        } catch (err: any) {
          return {
            role,
            model,
            success: false,
            output: `Failed: ${err?.message || String(err)}`,
            durationMs: Date.now() - t0,
          };
        }
      })
    );
    const merged = results
      .map((r) => `## ${r.role} (${r.model})${r.success ? '' : ' — FAILED'}\n${r.output}`)
      .join('\n\n');
    void started;
    return { results, merged };
  }
}
