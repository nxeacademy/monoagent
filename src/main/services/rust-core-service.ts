import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';

export interface RustToolResult {
  id: string;
  ok: boolean;
  output: string;
  error?: string;
  kind?: string;
  filesChanged?: string[];
  durationMs?: number;
}

type ProgressHandler = (callId: string, kind: string, text: string) => void;

/**
 * Client for the Rust `monoagent-core` sidecar (Performance Round 2): vector
 * search, directory scanning, diff, PageRank, JSON repair, context packing and
 * the parallel tool-execution engine — over stdio JSON-RPC. EVERY method
 * returns null on any failure so callers fall back to the JS implementation;
 * the app never breaks if the binary is missing.
 */
export class RustCoreService {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private nextId = 1;
  private availableCache: boolean | null = null;
  private starting: Promise<boolean> | null = null;
  private progressHandler: ProgressHandler | null = null;

  public setProgressHandler(handler: ProgressHandler | null): void {
    this.progressHandler = handler;
  }

  public binaryPath(): string | null {
    const exe = process.platform === 'win32' ? 'monoagent-core.exe' : 'monoagent-core';
    const candidates: string[] = [];
    if (process.env.MONOAGENT_CORE_BIN) candidates.push(process.env.MONOAGENT_CORE_BIN);
    const resourcesPath = (process as any).resourcesPath as string | undefined;
    if (resourcesPath) candidates.push(path.join(resourcesPath, 'bin', exe));
    candidates.push(path.join(__dirname, '..', '..', '..', 'native', 'monoagent-core', 'target', 'release', exe));
    candidates.push(path.join(__dirname, '..', '..', '..', 'resources', 'bin', exe));
    candidates.push(path.join(process.cwd(), 'resources', 'bin', exe));
    candidates.push(path.join(process.cwd(), 'native', 'monoagent-core', 'target', 'release', exe));
    for (const c of candidates) {
      try {
        if (c && fs.existsSync(c)) return c;
      } catch {}
    }
    return null;
  }

  private async ensureStarted(): Promise<boolean> {
    if (this.proc && !this.proc.killed) return true;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      const bin = this.binaryPath();
      if (!bin) {
        this.availableCache = false;
        return false;
      }
      try {
        this.proc = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] });
        const rl = readline.createInterface({ input: this.proc.stdout });
        rl.on('line', (line) => this.handleLine(line));
        this.proc.on('exit', () => {
          for (const [, p] of this.pending) p.reject(new Error('monoagent-core exited'));
          this.pending.clear();
          this.proc = null;
          this.availableCache = false;
        });
        this.proc.stderr.on('data', () => {});
        const pong = await this.call('ping', {}, 4000);
        this.availableCache = Boolean(pong?.pong);
        return this.availableCache;
      } catch {
        this.availableCache = false;
        this.proc = null;
        return false;
      } finally {
        this.starting = null;
      }
    })();
    return this.starting;
  }

  private handleLine(line: string): void {
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.method === 'progress' && msg.params) {
      this.progressHandler?.(String(msg.params.callId || ''), String(msg.params.kind || ''), String(msg.params.text || ''));
      return;
    }
    if (msg.id != null && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(String(msg.error.message || 'rust core error')));
      else p.resolve(msg.result);
    }
  }

  public async call(method: string, params: Record<string, any>, timeoutMs = 30000): Promise<any | null> {
    const ok = await this.ensureStarted();
    if (!ok || !this.proc) return null;
    const id = this.nextId++;
    try {
      const result = await new Promise<any>((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`rust core timeout: ${method}`));
        }, timeoutMs);
        const wrap = (fn: (v: any) => void) => (v: any) => {
          clearTimeout(timer);
          fn(v);
        };
        this.pending.set(id, { resolve: wrap(resolve), reject: wrap(reject) });
        this.proc!.stdin.write(JSON.stringify({ id, method, params }) + '\n', (err) => {
          if (err) {
            this.pending.delete(id);
            clearTimeout(timer);
            reject(err);
          }
        });
      });
      return result;
    } catch {
      return null;
    }
  }

  public async isAvailable(): Promise<boolean> {
    if (this.availableCache !== null && this.proc) return this.availableCache;
    return this.ensureStarted();
  }

  // ---- Typed wrappers (null = use JS fallback) ----

  public async vectorTopK(
    query: number[],
    vectors: Float32Array,
    dim: number,
    k: number
  ): Promise<{ indices: number[]; scores: number[] } | null> {
    const queryB64 = Buffer.from(new Float32Array(query).buffer).toString('base64');
    const vectorsB64 = Buffer.from(vectors.buffer, vectors.byteOffset, vectors.byteLength).toString('base64');
    const r = await this.call('vector_topk', { dim, k, query: queryB64, vectorsB64 }, 60000);
    if (!r || !Array.isArray(r.indices)) return null;
    return { indices: r.indices, scores: r.scores };
  }

  /** Load the embedding matrix into the Rust core once per index version. */
  public async vectorLoad(vectors: Float32Array, dim: number, version: number): Promise<boolean> {
    const vectorsB64 = Buffer.from(vectors.buffer, vectors.byteOffset, vectors.byteLength).toString('base64');
    const r = await this.call('vector_load', { dim, version, vectorsB64 }, 120000);
    return Boolean(r?.loaded);
  }

  /** Top-k against the matrix already loaded in the Rust core (tiny payload). */
  public async vectorTopKCched(
    query: number[],
    k: number,
    version: number
  ): Promise<{ indices: number[]; scores: number[] } | null> {
    const queryB64 = Buffer.from(new Float32Array(query).buffer).toString('base64');
    const r = await this.call('vector_topk_cached', { k, version, query: queryB64 }, 30000);
    if (!r || !Array.isArray(r.indices)) return null;
    return { indices: r.indices, scores: r.scores };
  }

  public async scanDir(root: string): Promise<Array<{ path: string; size: number; mtimeMs: number; hash: string }> | null> {
    const r = await this.call('scan_dir', { root }, 120000);
    if (!r || !Array.isArray(r.files)) return null;
    return r.files;
  }

  public async diffHunks(
    oldText: string,
    newText: string
  ): Promise<{ hunks: any[]; added: number; removed: number } | null> {
    const r = await this.call('diff_hunks', { oldText, newText, contextLines: 3 }, 30000);
    if (!r || !Array.isArray(r.hunks)) return null;
    return r;
  }

  public async pageRank(count: number, edges: Array<[number, number]>): Promise<number[] | null> {
    const r = await this.call('pagerank', { count, edges, damping: 0.85, iterations: 30 }, 60000);
    if (!r || !Array.isArray(r.ranks)) return null;
    return r.ranks;
  }

  public async repairJson(text: string): Promise<{ ok: boolean; value?: any; repaired?: boolean } | null> {
    const r = await this.call('repair_json', { text }, 10000);
    if (!r) return null;
    return r;
  }

  public async contextPack(
    task: string,
    sections: Array<{ title: string; content: string; priority: number }>,
    budgetChars = 24000
  ): Promise<{ pack: string; included: number; droppedChars: number } | null> {
    const r = await this.call('context_pack', { task, sections, budgetChars }, 15000);
    if (!r || typeof r.pack !== 'string') return null;
    return r;
  }

  public async toolsBatch(
    workspace: string,
    calls: Array<{ id: string; name: string; args: Record<string, any>; timeoutMs?: number }>
  ): Promise<RustToolResult[] | null> {
    const r = await this.call('tools_batch', { workspace, calls }, 180000);
    if (!r || !Array.isArray(r.results)) return null;
    return r.results as RustToolResult[];
  }

  public shutdown(): void {
    try {
      this.proc?.stdin.end();
      this.proc?.kill();
    } catch {}
    this.proc = null;
  }
}

/** Tools the Rust engine can execute (mirrors monoagent-core's supported list). */
export const RUST_TOOL_NAMES = new Set([
  'read_file', 'read', 'cat',
  'write_file', 'write_to_file', 'create_file', 'write',
  'edit_file', 'replace_file_content', 'edit',
  'delete_file', 'remove_file',
  'list_directory', 'list', 'glob', 'grep',
  'bash', 'run_command', 'terminal',
]);

/** Mutating tools — only batched in Rust when their target paths are distinct. */
export const RUST_MUTATING_TOOLS = new Set([
  'write_file', 'write_to_file', 'create_file', 'write',
  'edit_file', 'replace_file_content', 'edit',
  'delete_file', 'remove_file',
  'bash', 'run_command', 'terminal',
]);

export function rustTargetPath(args: Record<string, any>): string {
  return String(args?.path || args?.file_path || args?.filepath || args?.filename || '');
}
