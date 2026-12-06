import { spawn, ChildProcessWithoutNullStreams } from 'child_process';

/**
 * ACP client (best-agent #18): a minimal Agent Client Protocol client.
 * MonoAgent can drive an EXTERNAL ACP-compatible agent (e.g. another
 * coding agent CLI) over stdio JSON-RPC: initialize → session/new →
 * session/prompt, consuming session/update notifications until the turn
 * ends. Scope is deliberately client-only (no ACP hosting/server side).
 *
 * Wire format: newline-delimited JSON-RPC 2.0, per the ACP spec's stdio
 * transport.
 */

export interface AcpUpdate {
  sessionUpdate?: string;
  content?: unknown;
  [key: string]: unknown;
}

export interface AcpRunResult {
  sessionId: string;
  stopReason: string;
  updates: AcpUpdate[];
  agentInfo?: { name?: string; version?: string };
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
}

export class AcpClientService {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private updateListener: ((update: AcpUpdate) => void) | null = null;
  private stderrText = '';

  public async runPrompt(opts: {
    command: string;
    args?: string[];
    cwd: string;
    prompt: string;
    timeoutMs?: number;
    onUpdate?: (update: AcpUpdate) => void;
  }): Promise<AcpRunResult> {
    const timeoutMs = opts.timeoutMs ?? 120_000;
    this.updateListener = opts.onUpdate || null;
    try {
      this.start(opts.command, opts.args || [], opts.cwd);
      const init = await this.request(
        'initialize',
        { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'MonoAgent', version: '1.0.0' } },
        timeoutMs
      );
      const session = await this.request('session/new', { cwd: opts.cwd, mcpServers: [] }, timeoutMs);
      const sessionId = String(session?.sessionId || '');
      if (!sessionId) throw new Error('ACP agent did not return a sessionId from session/new.');
      const updates: AcpUpdate[] = [];
      this.updateListener = (u) => {
        updates.push(u);
        opts.onUpdate?.(u);
      };
      const promptResult = await this.request(
        'session/prompt',
        { sessionId, prompt: [{ type: 'text', text: opts.prompt }] },
        timeoutMs
      );
      return {
        sessionId,
        stopReason: String(promptResult?.stopReason || 'unknown'),
        updates,
        agentInfo: init?.agentInfo,
      };
    } finally {
      this.stop();
      this.updateListener = null;
    }
  }

  private start(command: string, args: string[], cwd: string): void {
    this.stop();
    this.stderrText = '';
    this.proc = spawn(command, args, { cwd, windowsHide: true });
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk: string) => this.onData(chunk));
    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (chunk: string) => {
      this.stderrText = (this.stderrText + chunk).slice(-4000);
    });
    this.proc.on('error', (err) => this.failAll(err));
    this.proc.on('exit', (code) => {
      if (this.pending.size > 0) {
        this.failAll(new Error(`ACP agent exited (code ${code}). stderr: ${this.stderrText.slice(-500)}`));
      }
    });
  }

  public stop(): void {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {}
      this.proc = null;
    }
    this.buffer = '';
  }

  private failAll(err: Error): void {
    for (const pending of this.pending.values()) pending.reject(err);
    this.pending.clear();
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let idx: number;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (line) this.onLine(line);
    }
  }

  private onLine(line: string): void {
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return; // Non-JSON noise on stdout is ignored, never fatal.
    }
    if (msg && typeof msg.id === 'number' && (msg.result !== undefined || msg.error !== undefined)) {
      const pending = this.pending.get(msg.id);
      if (!pending) return;
      this.pending.delete(msg.id);
      if (msg.error) pending.reject(new Error(`ACP error ${msg.error.code}: ${msg.error.message}`));
      else pending.resolve(msg.result);
      return;
    }
    if (msg && msg.method === 'session/update' && msg.params?.update) {
      this.updateListener?.(msg.params.update as AcpUpdate);
    }
  }

  private request(method: string, params: unknown, timeoutMs: number): Promise<any> {
    if (!this.proc) return Promise.reject(new Error('ACP agent process is not running.'));
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`ACP request "${method}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.proc!.stdin.write(payload);
    });
  }
}
