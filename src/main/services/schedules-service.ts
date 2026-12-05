import * as fs from 'fs';
import * as path from 'path';

export interface ScheduledJob {
  id: string;
  name: string;
  task: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: number | null;
  lastResult?: string;
  createdAt: number;
}

/**
 * Scheduled / loop agents (feature 33): recurring agent jobs persisted in
 * .monoagent/schedules.json. The main process ticks every 30s; due jobs run
 * through an injected runner (parallel specialist pass) and record results.
 */
export class SchedulesService {
  private workspaceRoot = '';
  private jobs: ScheduledJob[] = [];

  public setWorkspace(root: string): void {
    this.workspaceRoot = root;
    this.load();
  }

  private file(): string {
    return path.join(this.workspaceRoot, '.monoagent', 'schedules.json');
  }

  private load(): void {
    try {
      if (this.workspaceRoot && fs.existsSync(this.file())) {
        const raw = JSON.parse(fs.readFileSync(this.file(), 'utf-8'));
        this.jobs = Array.isArray(raw) ? raw : [];
        return;
      }
    } catch {}
    this.jobs = [];
  }

  private persist(): void {
    try {
      if (!this.workspaceRoot) return;
      const f = this.file();
      const dir = path.dirname(f);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(f, JSON.stringify(this.jobs, null, 2), 'utf-8');
    } catch {}
  }

  public list(): ScheduledJob[] {
    return [...this.jobs];
  }

  public add(job: Omit<ScheduledJob, 'id' | 'lastRunAt' | 'createdAt'>): ScheduledJob[] {
    this.jobs.push({
      ...job,
      id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      lastRunAt: null,
      createdAt: Date.now(),
    });
    this.persist();
    return this.list();
  }

  public remove(id: string): ScheduledJob[] {
    this.jobs = this.jobs.filter((j) => j.id !== id);
    this.persist();
    return this.list();
  }

  public dueJobs(now = Date.now()): ScheduledJob[] {
    return this.jobs.filter(
      (j) => j.enabled && (j.lastRunAt === null || now - j.lastRunAt >= j.intervalMinutes * 60_000)
    );
  }

  public async tick(runner: (job: ScheduledJob) => Promise<string>): Promise<ScheduledJob[]> {
    const due = this.dueJobs();
    for (const job of due) {
      try {
        job.lastResult = (await runner(job)).slice(0, 2000);
      } catch (err: any) {
        job.lastResult = `Failed: ${err?.message || String(err)}`;
      }
      job.lastRunAt = Date.now();
    }
    if (due.length) this.persist();
    return this.list();
  }
}
