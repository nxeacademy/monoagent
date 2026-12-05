import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Generic MCP (Model Context Protocol) client — feature 40.
 *
 * Connects to external MCP servers over stdio using newline-delimited
 * JSON-RPC 2.0, discovers their tools and calls them. Server definitions
 * persist at `<workspace>/.monoagent/mcp-servers.json`.
 *
 * Uses only Node builtins. Never throws on a missing/corrupt config file.
 */

export interface McpServerConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  scope: 'project' | 'user';
  enabled: boolean;
}

export interface McpTool {
  serverId: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const REQUEST_TIMEOUT_MS = 15_000;
const MCP_PROTOCOL_VERSION = '2024-11-05';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface McpConnection {
  config: McpServerConfig;
  proc: ChildProcessWithoutNullStreams;
  buffer: string;
  nextId: number;
  pending: Map<number, PendingRequest>;
  tools: McpTool[];
  exited: boolean;
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

interface RawMcpTool {
  name?: unknown;
  description?: unknown;
  inputSchema?: unknown;
}

export class McpClientService {
  private workspaceRoot = '';
  private connections = new Map<string, McpConnection>();

  constructor() {}

  public setWorkspace(root: string): void {
    this.workspaceRoot = root ? path.normalize(path.resolve(root)) : '';
  }

  // ---------------------------------------------------------------------------
  // Config persistence
  // ---------------------------------------------------------------------------

  private configPath(): string | null {
    if (!this.workspaceRoot) return null;
    return path.join(this.workspaceRoot, '.monoagent', 'mcp-servers.json');
  }

  /** Read persisted server configs. Returns [] on missing/corrupt config — never throws. */
  public listServers(): McpServerConfig[] {
    const file = this.configPath();
    if (!file) return [];
    try {
      if (!fs.existsSync(file)) return [];
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'));
      if (!Array.isArray(parsed)) return [];
      const servers: McpServerConfig[] = [];
      for (const raw of parsed) {
        const s = this.normalizeConfig(raw);
        if (s) servers.push(s);
      }
      return servers;
    } catch {
      return [];
    }
  }

  /** Persist server configs and return the normalized list that was saved. */
  public saveServers(servers: McpServerConfig[]): McpServerConfig[] {
    const normalized: McpServerConfig[] = [];
    for (const raw of servers) {
      const s = this.normalizeConfig(raw);
      if (s) normalized.push(s);
    }
    const file = this.configPath();
    if (file) {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(normalized, null, 2), 'utf-8');
      } catch {
        // Persistence is best-effort; return what would have been saved.
      }
    }
    return normalized;
  }

  private normalizeConfig(raw: unknown): McpServerConfig | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id : '';
    const command = typeof r.command === 'string' ? r.command : '';
    if (!id || !command) return null;
    const args = Array.isArray(r.args)
      ? r.args.filter((a): a is string => typeof a === 'string')
      : [];
    let env: Record<string, string> | undefined;
    if (r.env && typeof r.env === 'object' && !Array.isArray(r.env)) {
      env = {};
      for (const [k, v] of Object.entries(r.env as Record<string, unknown>)) {
        if (typeof v === 'string') env[k] = v;
      }
    }
    return {
      id,
      name: typeof r.name === 'string' && r.name ? r.name : id,
      command,
      args,
      ...(env ? { env } : {}),
      scope: r.scope === 'user' ? 'user' : 'project',
      enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    };
  }

  private findServer(serverId: string): McpServerConfig {
    const server = this.listServers().find((s) => s.id === serverId);
    if (!server) throw new Error(`MCP server not found: ${serverId}`);
    return server;
  }

  // ---------------------------------------------------------------------------
  // Connection lifecycle
  // ---------------------------------------------------------------------------

  /**
   * Spawn the server process, run the MCP initialize handshake and discover
   * its tools. Reconnecting an already-connected server returns its cached
   * tools. Resolves with the tools the server exposes.
   */
  public async connect(serverId: string): Promise<{ tools: McpTool[] }> {
    const existing = this.connections.get(serverId);
    if (existing && !existing.exited) {
      return { tools: [...existing.tools] };
    }

    const config = this.findServer(serverId);
    if (!config.enabled) {
      throw new Error(`MCP server is disabled: ${config.name} (${serverId})`);
    }

    const proc = spawn(config.command, config.args, {
      cwd: this.workspaceRoot || undefined,
      env: { ...process.env, ...(config.env ?? {}) },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    }) as ChildProcessWithoutNullStreams;

    const conn: McpConnection = {
      config,
      proc,
      buffer: '',
      nextId: 1,
      pending: new Map<number, PendingRequest>(),
      tools: [],
      exited: false,
    };
    this.connections.set(serverId, conn);

    proc.stdout.setEncoding('utf-8');
    proc.stdout.on('data', (chunk: string) => this.onStdout(conn, chunk));
    // Drain stderr so a chatty server can never block on a full pipe.
    proc.stderr.on('data', () => {});
    proc.on('error', (err: Error) => this.onProcessGone(conn, err));
    proc.on('exit', (code: number | null) => {
      this.onProcessGone(
        conn,
        new Error(`MCP server "${config.name}" exited (code ${code ?? 'unknown'})`),
      );
    });

    try {
      await this.request(conn, 'initialize', {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'MonoAgent', version: '1.0.0' },
      });
      this.notify(conn, 'notifications/initialized', {});
      conn.tools = await this.fetchTools(conn);
      return { tools: [...conn.tools] };
    } catch (err) {
      await this.disconnect(serverId).catch(() => {});
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  /** Kill the server process (if running) and reject any in-flight requests. */
  public async disconnect(serverId: string): Promise<void> {
    const conn = this.connections.get(serverId);
    if (!conn) return;
    this.connections.delete(serverId);
    conn.exited = true;
    this.failAllPending(conn, new Error(`MCP server disconnected: ${serverId}`));
    try {
      if (!conn.proc.killed) conn.proc.kill();
    } catch {
      // Process already gone.
    }
  }

  /** Tools from every currently connected server (connecting none implicitly). */
  public async listTools(): Promise<McpTool[]> {
    const all: McpTool[] = [];
    for (const conn of this.connections.values()) {
      if (!conn.exited) all.push(...conn.tools);
    }
    return all;
  }

  /**
   * Call a tool on a server, connecting first if needed. Returns the tool
   * result flattened to text (text content parts joined; anything else is
   * JSON-stringified). Throws if the server reports an error.
   */
  public async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    let conn = this.connections.get(serverId);
    if (!conn || conn.exited) {
      await this.connect(serverId);
      conn = this.connections.get(serverId);
    }
    if (!conn || conn.exited) {
      throw new Error(`MCP server is not connected: ${serverId}`);
    }

    const result = await this.request(conn, 'tools/call', {
      name: toolName,
      arguments: args,
    });
    return this.resultToText(result);
  }

  public status(): Array<{ serverId: string; connected: boolean; toolCount: number }> {
    const out: Array<{ serverId: string; connected: boolean; toolCount: number }> = [];
    const seen = new Set<string>();

    for (const server of this.listServers()) {
      seen.add(server.id);
      const conn = this.connections.get(server.id);
      const connected = !!conn && !conn.exited;
      out.push({
        serverId: server.id,
        connected,
        toolCount: connected && conn ? conn.tools.length : 0,
      });
    }
    // Connections whose config was deleted still get a status row.
    for (const [serverId, conn] of this.connections) {
      if (seen.has(serverId)) continue;
      out.push({
        serverId,
        connected: !conn.exited,
        toolCount: conn.exited ? 0 : conn.tools.length,
      });
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // JSON-RPC over stdio (newline-delimited)
  // ---------------------------------------------------------------------------

  private async fetchTools(conn: McpConnection): Promise<McpTool[]> {
    const result = await this.request(conn, 'tools/list', {});
    const rawTools =
      result && typeof result === 'object' && Array.isArray((result as { tools?: unknown }).tools)
        ? ((result as { tools: unknown[] }).tools as RawMcpTool[])
        : [];
    const tools: McpTool[] = [];
    for (const t of rawTools) {
      if (!t || typeof t.name !== 'string' || !t.name) continue;
      tools.push({
        serverId: conn.config.id,
        name: t.name,
        description: typeof t.description === 'string' ? t.description : '',
        inputSchema:
          t.inputSchema && typeof t.inputSchema === 'object' && !Array.isArray(t.inputSchema)
            ? (t.inputSchema as Record<string, unknown>)
            : { type: 'object', properties: {} },
      });
    }
    return tools;
  }

  private request(conn: McpConnection, method: string, params: unknown): Promise<unknown> {
    if (conn.exited) {
      return Promise.reject(new Error(`MCP server is not running: ${conn.config.name}`));
    }
    const id = conn.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        conn.pending.delete(id);
        reject(new Error(`MCP request timed out after ${REQUEST_TIMEOUT_MS}ms: ${method}`));
      }, REQUEST_TIMEOUT_MS);
      conn.pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
      try {
        conn.proc.stdin.write(payload);
      } catch (err) {
        conn.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private notify(conn: McpConnection, method: string, params: unknown): void {
    try {
      conn.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    } catch {
      // Notification failures are non-fatal.
    }
  }

  private onStdout(conn: McpConnection, chunk: string): void {
    conn.buffer += chunk;
    let idx = conn.buffer.indexOf('\n');
    while (idx >= 0) {
      const line = conn.buffer.slice(0, idx).trim();
      conn.buffer = conn.buffer.slice(idx + 1);
      if (line) this.onMessage(conn, line);
      idx = conn.buffer.indexOf('\n');
    }
  }

  private onMessage(conn: McpConnection, line: string): void {
    let msg: JsonRpcResponse;
    try {
      msg = JSON.parse(line) as JsonRpcResponse;
    } catch {
      return; // Ignore non-JSON noise on stdout.
    }
    if (msg.id === undefined || msg.id === null) {
      return; // Server notification / request — nothing to correlate.
    }
    const id = typeof msg.id === 'number' ? msg.id : Number(msg.id);
    const pending = conn.pending.get(id);
    if (!pending) return;
    conn.pending.delete(id);
    clearTimeout(pending.timer);
    if (msg.error) {
      pending.reject(
        new Error(msg.error.message || `MCP error (code ${msg.error.code ?? 'unknown'})`),
      );
    } else {
      pending.resolve(msg.result);
    }
  }

  private onProcessGone(conn: McpConnection, err: Error): void {
    if (conn.exited) return;
    conn.exited = true;
    this.failAllPending(conn, err);
    if (this.connections.get(conn.config.id) === conn) {
      this.connections.delete(conn.config.id);
    }
  }

  private failAllPending(conn: McpConnection, err: Error): void {
    for (const pending of conn.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(err);
    }
    conn.pending.clear();
  }

  private resultToText(result: unknown): string {
    if (result === null || result === undefined) return '';
    if (typeof result === 'string') return result;
    if (typeof result === 'object') {
      const r = result as { content?: unknown; isError?: unknown };
      if (Array.isArray(r.content)) {
        const parts: string[] = [];
        for (const item of r.content) {
          if (item && typeof item === 'object') {
            const it = item as { type?: unknown; text?: unknown };
            if (typeof it.text === 'string') parts.push(it.text);
            else parts.push(JSON.stringify(item));
          }
        }
        const text = parts.join('\n');
        if (r.isError === true) {
          throw new Error(text || 'MCP tool reported an error');
        }
        return text;
      }
    }
    return JSON.stringify(result);
  }
}
