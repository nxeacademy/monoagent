import * as http from 'http';
import * as https from 'https';
import * as crypto from 'crypto';

/**
 * Next-edit prediction (feature 22) + ghost-text completion (feature 24).
 *
 * Talks to any OpenAI-compatible chat endpoint (`POST {baseUrl}/chat/completions`)
 * through an injectable config — in MonoAgent the caller supplies the NVIDIA
 * NIM base URL, the user's key and the chosen model.
 *
 * Latency hygiene (native/performance mandate, Node builtins only):
 * - a single keep-alive agent (`https.Agent({ keepAlive: true })`, plus its
 *   `http.Agent` twin for plain-http endpoints) is created once and reused
 *   for every request, so repeated predictions/completions reuse the same
 *   TLS/TCP connection instead of paying a handshake per keystroke;
 * - identical in-flight `ghostComplete` requests are coalesced: concurrent
 *   calls with the same prefix hash share ONE network call and one promise.
 *
 * Failure contract: the editor must never break — every public method
 * returns null (never throws) when unconfigured, offline, timed out, or
 * when the model answers with unparseable output.
 */

export interface NextEditConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface NextEditPrediction {
  editText: string;
  targetLine: number | null;
  reason: string;
}

const DEFAULT_MODEL = 'z-ai/glm-5.3-flash';
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_CONTENT_CHARS = 12_000;
const MAX_GHOST_CHARS = 200;

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: { content?: unknown };
    text?: unknown;
  }>;
}

export class NextEditService {
  private config: NextEditConfig | null = null;

  /**
   * Single keep-alive agents, created once per service and reused for all
   * endpoint calls (connection reuse across predictions/completions).
   */
  private readonly httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 4 });
  private readonly httpAgent = new http.Agent({ keepAlive: true, maxSockets: 4 });

  /** In-flight ghost completions, keyed by prefix hash — for coalescing. */
  private readonly ghostInFlight = new Map<string, Promise<string | null>>();

  constructor() {}

  public configure(cfg: NextEditConfig): void {
    this.config = {
      baseUrl: (cfg.baseUrl ?? '').replace(/\/+$/, ''),
      apiKey: cfg.apiKey ?? '',
      model: cfg.model && cfg.model.trim() ? cfg.model : DEFAULT_MODEL,
    };
  }

  public isConfigured(): boolean {
    return !!this.config && !!this.config.baseUrl && !!this.config.apiKey;
  }

  // ---------------------------------------------------------------------------
  // Feature 22 — next-edit prediction
  // ---------------------------------------------------------------------------

  /**
   * Predict the next logical edit (rename propagation, a missing import, a
   * follow-up change after the recent edits, …). Returns null on any
   * failure or when unconfigured.
   */
  public async predictNextEdit(input: {
    filePath: string;
    content: string;
    cursorLine: number;
    recentEdits: string[];
  }): Promise<NextEditPrediction | null> {
    if (!this.isConfigured()) return null;
    try {
      const content = this.truncateAroundCursor(input.content ?? '', input.cursorLine);
      const recent = (input.recentEdits ?? []).slice(-10).join('\n---\n');
      const raw = await this.chatCompletion([
        {
          role: 'system',
          content:
            'You predict the single next logical edit a developer will make in a file, ' +
            'given its current content, the cursor line and their recent edits ' +
            '(for example: propagating a rename, adding a missing import, or the ' +
            'follow-up change a recent edit implies). ' +
            'Respond with ONLY a JSON object, no code fences, no explanation, ' +
            'in exactly this shape: {"editText": string, "targetLine": number | null, "reason": string}. ' +
            'editText is the exact text of the predicted edit, targetLine is the ' +
            '1-based line it applies to (or null if unknown), reason is one short sentence. ' +
            'If no edit is predictable, respond {"editText": "", "targetLine": null, "reason": ""}.',
        },
        {
          role: 'user',
          content:
            `File: ${input.filePath}\nCursor line: ${input.cursorLine}\n\n` +
            `Recent edits:\n${recent || '(none)'}\n\nFile content:\n${content}`,
        },
      ], { maxTokens: 512, temperature: 0.2 });
      if (!raw) return null;
      return this.parsePrediction(raw);
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Feature 24 — ghost-text completion
  // ---------------------------------------------------------------------------

  /**
   * Short inline completion for the text at the cursor (prefix/suffix are
   * the file text before/after it). Identical in-flight requests — same
   * prefix hash — are coalesced into a single network call. Returns null on
   * any failure or when unconfigured.
   */
  public ghostComplete(input: {
    filePath: string;
    prefix: string;
    suffix: string;
  }): Promise<string | null> {
    const key = crypto
      .createHash('sha256')
      .update(input.filePath)
      .update('\0')
      .update(input.prefix)
      .update('\0')
      .update(input.suffix)
      .digest('hex');

    const existing = this.ghostInFlight.get(key);
    if (existing) return existing;

    const promise = this.ghostCompleteOnce(input).finally(() => {
      // Coalesce only while in flight — never serve a stale cached result.
      if (this.ghostInFlight.get(key) === promise) {
        this.ghostInFlight.delete(key);
      }
    });
    this.ghostInFlight.set(key, promise);
    return promise;
  }

  private async ghostCompleteOnce(input: {
    filePath: string;
    prefix: string;
    suffix: string;
  }): Promise<string | null> {
    if (!this.isConfigured()) return null;
    try {
      const prefixTail = (input.prefix ?? '').slice(-4000);
      const suffixHead = (input.suffix ?? '').slice(0, 1000);
      const raw = await this.chatCompletion([
        {
          role: 'system',
          content:
            'You are an inline code completion engine. Continue the code at the ' +
            'cursor marker exactly, with no explanation, no markdown, no code ' +
            'fences, and no repetition of text already present. Keep it short.',
        },
        {
          role: 'user',
          content:
            `File: ${input.filePath}\n\n${prefixTail}<CURSOR>${suffixHead}`,
        },
      ], { maxTokens: 64, temperature: 0.1 });
      if (!raw) return null;
      const cleaned = this.stripCodeFences(raw).trim().slice(0, MAX_GHOST_CHARS);
      return cleaned ? cleaned : null;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Endpoint plumbing (keep-alive, Node builtins only)
  // ---------------------------------------------------------------------------

  private async chatCompletion(
    messages: ChatMessage[],
    opts: { maxTokens: number; temperature: number },
  ): Promise<string | null> {
    if (!this.config) return null;
    const body = JSON.stringify({
      model: this.config.model || DEFAULT_MODEL,
      messages,
      max_tokens: opts.maxTokens,
      temperature: opts.temperature,
      stream: false,
    });
    const parsed = await this.postJson(`${this.config.baseUrl}/chat/completions`, body);
    if (!parsed || typeof parsed !== 'object') return null;
    const choice = (parsed as ChatCompletionResponse).choices?.[0];
    const content = choice?.message?.content ?? choice?.text;
    return typeof content === 'string' ? content : null;
  }

  /**
   * POST JSON via http/https with the shared keep-alive agent.
   * Resolves with the parsed JSON body, or null on any transport/HTTP/parse
   * failure — callers treat null as "no prediction", never as an exception.
   */
  private postJson(urlString: string, body: string): Promise<unknown> {
    const cfg = this.config;
    if (!cfg) return Promise.resolve(null);
    let url: URL;
    try {
      url = new URL(urlString);
    } catch {
      return Promise.resolve(null);
    }
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const options: https.RequestOptions = {
      method: 'POST',
      hostname: url.hostname,
      port: url.port ? Number(url.port) : isHttps ? 443 : 80,
      path: `${url.pathname}${url.search}`,
      // The single reused keep-alive agent for this protocol.
      agent: isHttps ? this.httpsAgent : this.httpAgent,
      timeout: REQUEST_TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        Authorization: `Bearer ${cfg.apiKey}`,
      },
    };

    return new Promise<unknown>((resolve) => {
      const req = transport.request(options, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            resolve(null);
            return;
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
          } catch {
            resolve(null);
          }
        });
        res.on('error', () => resolve(null));
      });
      req.on('timeout', () => {
        req.destroy();
        resolve(null);
      });
      req.on('error', () => resolve(null));
      req.write(body);
      req.end();
    });
  }

  // ---------------------------------------------------------------------------
  // Parsing helpers
  // ---------------------------------------------------------------------------

  private parsePrediction(raw: string): NextEditPrediction | null {
    try {
      const cleaned = this.stripCodeFences(raw).trim();
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start < 0 || end <= start) return null;
      const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
      if (!parsed || typeof parsed !== 'object') return null;
      const p = parsed as Record<string, unknown>;
      const editText = typeof p.editText === 'string' ? p.editText : '';
      if (!editText.trim()) return null;
      return {
        editText,
        targetLine: typeof p.targetLine === 'number' && Number.isFinite(p.targetLine)
          ? Math.trunc(p.targetLine)
          : null,
        reason: typeof p.reason === 'string' ? p.reason : '',
      };
    } catch {
      return null;
    }
  }

  private stripCodeFences(text: string): string {
    const trimmed = text.trim();
    if (!trimmed.startsWith('```')) return text;
    return trimmed
      .replace(/^```[a-zA-Z0-9_-]*\s*\n?/, '')
      .replace(/\n?```\s*$/, '');
  }

  /** Keep the content window centred near the cursor line when truncating. */
  private truncateAroundCursor(content: string, cursorLine: number): string {
    if (content.length <= MAX_CONTENT_CHARS) return content;
    const lines = content.split('\n');
    const approxCharsPerLine = Math.max(1, Math.floor(content.length / Math.max(1, lines.length)));
    const windowLines = Math.max(20, Math.floor(MAX_CONTENT_CHARS / approxCharsPerLine));
    const startLine = Math.max(0, Math.min(
      lines.length - windowLines,
      Math.max(0, cursorLine - Math.floor(windowLines / 2)),
    ));
    return lines.slice(startLine, startLine + windowLines).join('\n');
  }
}
