import * as fs from 'fs';
import { getAgentIgnore } from './agent-ignore';
import * as path from 'path';
import * as crypto from 'crypto';

/**
 * Semantic codebase index (feature 9) + rerank retrieval (feature 10).
 *
 * Embeddings and reranking go through an injectable fetcher so the service
 * works against the real NVIDIA endpoint at runtime
 * (https://integrate.api.nvidia.com/v1) and against a local mock in tests.
 * Pass a custom fetcher to the constructor; by default the global `fetch`
 * is used.
 *
 * Vector storage/search sits behind the small `VectorStore` interface
 * below. The default implementation is the pure-TS `InMemoryVectorStore`
 * (always works, no native dependency). A native store (e.g. sqlite-vec)
 * can be swapped in later by implementing `VectorStore` and passing it as
 * the second constructor argument — no other code changes needed.
 */

export interface EmbedConfig {
  baseUrl: string;
  apiKey: string;
  embedModel: string;
  rerankModel: string;
}

export interface IndexedChunk {
  id: string;
  filePath: string;
  startLine: number;
  text: string;
  vector: number[];
}

export interface SearchHit {
  filePath: string;
  startLine: number;
  text: string;
  score: number;
}

export const DEFAULT_EMBED_MODEL = 'nvidia/nv-embedqa-e5-v5';
export const DEFAULT_RERANK_MODEL = 'nvidia/nv-rerankqa-mistral-4b-v3';

/** Minimal structural subset of the fetch Response this service relies on. */
export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export interface FetchInitLike {
  method: string;
  headers: Record<string, string>;
  body: string;
}

/** Injectable HTTP transport: (url, init) => response. */
export type EmbedFetcher = (url: string, init: FetchInitLike) => Promise<FetchResponseLike>;

interface FileRecord {
  mtime: number;
  hash: string;
  chunkIds: string[];
}

interface PersistedIndex {
  version: 1;
  indexedAt: number;
  embedModel: string;
  files: Record<string, FileRecord>;
  chunks: IndexedChunk[];
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.monoagent', 'release']);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.svgz',
  '.pdf', '.zip', '.tar', '.gz', '.bz2', '.xz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat', '.wasm', '.class', '.o', '.a',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.mp4', '.mov', '.avi', '.mkv', '.webm', '.wav', '.flac', '.ogg',
  '.pyc', '.pyo', '.db', '.sqlite', '.sqlite3',
]);

const MAX_FILE_BYTES = 200 * 1024;
const CHUNK_LINES = 40;
const EMBED_BATCH_SIZE = 16;

const defaultFetcher: EmbedFetcher = async (url, init) => {
  const res = await fetch(url, {
    method: init.method,
    headers: init.headers,
    body: init.body,
  });
  return {
    ok: res.ok,
    status: res.status,
    json: () => res.json(),
    text: () => res.text(),
  };
};

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Storage + similarity search over indexed chunks. This is the seam where a
 * native vector store can replace the pure-TS fallback without touching the
 * indexing, persistence, or rerank logic in SemanticIndexService.
 */
export interface VectorStore {
  replaceAll(chunks: IndexedChunk[]): void;
  all(): IndexedChunk[];
  search(queryVector: number[], topK: number): SearchHit[];
  size(): number;
  clear(): void;
}

/** Pure-TS brute-force cosine store. Always available; no dependencies. */
export class InMemoryVectorStore implements VectorStore {
  private chunks: IndexedChunk[] = [];

  replaceAll(chunks: IndexedChunk[]): void {
    this.chunks = [...chunks];
  }

  all(): IndexedChunk[] {
    return this.chunks;
  }

  search(queryVector: number[], topK: number): SearchHit[] {
    const hits: SearchHit[] = this.chunks.map((chunk) => ({
      filePath: chunk.filePath,
      startLine: chunk.startLine,
      text: chunk.text,
      score: cosineSimilarity(queryVector, chunk.vector),
    }));
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, Math.max(0, topK));
  }

  size(): number {
    return this.chunks.length;
  }

  clear(): void {
    this.chunks = [];
  }
}

export class SemanticIndexService {
  private readonly fetcher: EmbedFetcher;
  private readonly vectorStore: VectorStore;
  private config: EmbedConfig | null = null;
  private workspaceRoot: string | null = null;
  private fileRecords: Map<string, FileRecord> = new Map();
  private indexedAt: number | null = null;
  private loadedFromDisk = false;
  private lastIndexMs: number | null = null;
  private lastSearchMs: number | null = null;

  constructor(fetcher?: EmbedFetcher, vectorStore?: VectorStore) {
    this.fetcher = fetcher ?? defaultFetcher;
    this.vectorStore = vectorStore ?? new InMemoryVectorStore();
  }

  configure(cfg: EmbedConfig): void {
    this.config = {
      baseUrl: cfg.baseUrl.replace(/\/+$/, ''),
      apiKey: cfg.apiKey,
      embedModel: cfg.embedModel && cfg.embedModel.trim() !== '' ? cfg.embedModel : DEFAULT_EMBED_MODEL,
      rerankModel:
        cfg.rerankModel && cfg.rerankModel.trim() !== '' ? cfg.rerankModel : DEFAULT_RERANK_MODEL,
    };
    // Vectors are only comparable within one embedding model; if the model
    // changed, the persisted index can no longer be trusted incrementally.
    if (this.loadedFromDisk) {
      this.loadedFromDisk = false;
    }
  }

  isConfigured(): boolean {
    return (
      this.config !== null && this.config.baseUrl !== '' && this.config.apiKey.trim() !== ''
    );
  }

  setWorkspace(root: string): void {
    if (this.workspaceRoot !== root) {
      this.workspaceRoot = root;
      this.vectorStore.clear();
      this.invalidateVectorCache();
      this.fileRecords = new Map();
      this.indexedAt = null;
      this.loadedFromDisk = false;
      this.lastIndexMs = null;
      this.lastSearchMs = null;
    }
  }

  stats(): {
    files: number;
    chunks: number;
    indexedAt: number | null;
    lastIndexMs: number | null;
    lastSearchMs: number | null;
  } {
    this.ensureLoaded();
    return {
      files: this.fileRecords.size,
      chunks: this.vectorStore.size(),
      indexedAt: this.indexedAt,
      lastIndexMs: this.lastIndexMs,
      lastSearchMs: this.lastSearchMs,
    };
  }

  async indexWorkspace(
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ files: number; chunks: number }> {
    const startedAt = Date.now();
    const cfg = this.requireConfig();
    const root = this.requireWorkspace();

    this.ensureLoaded();
    // A different embedding model invalidates every stored vector.
    const previous = this.readPersistedIndex();
    const modelChanged = previous !== null && previous.embedModel !== cfg.embedModel;
    const oldRecords: Map<string, FileRecord> = modelChanged
      ? new Map()
      : new Map(this.fileRecords);
    const oldChunksById = new Map<string, IndexedChunk>();
    if (!modelChanged) {
      for (const chunk of this.vectorStore.all()) oldChunksById.set(chunk.id, chunk);
    }

    const files = this.collectFiles(root);
    const total = files.length;
    let done = 0;

    const nextRecords = new Map<string, FileRecord>();
    const nextChunks: IndexedChunk[] = [];

    for (const absPath of files) {
      const relPath = path.relative(root, absPath).split(path.sep).join('/');
      try {
        const stat = fs.statSync(absPath);
        const content = fs.readFileSync(absPath, 'utf-8');
        const hash = crypto.createHash('sha256').update(content).digest('hex');
        const old = oldRecords.get(relPath);

        // Incremental by content hash: an unchanged file is NEVER
        // re-embedded, even if its mtime moved (touch, checkout, copy).
        if (old && old.hash === hash) {
          nextRecords.set(relPath, { ...old, mtime: stat.mtimeMs });
          for (const id of old.chunkIds) {
            const chunk = oldChunksById.get(id);
            if (chunk) nextChunks.push(chunk);
          }
        } else {
          const rawChunks = this.chunkFile(relPath, content);
          const vectors = await this.embedTexts(
            rawChunks.map((c) => c.text),
            'passage',
          );
          const chunkIds: string[] = [];
          rawChunks.forEach((raw, i) => {
            const vector = vectors[i];
            if (!vector) return;
            const chunk: IndexedChunk = { ...raw, vector };
            chunkIds.push(chunk.id);
            nextChunks.push(chunk);
          });
          nextRecords.set(relPath, { mtime: stat.mtimeMs, hash, chunkIds });
        }
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('Embedding request failed')) {
          throw err;
        }
        // Unreadable file: skip it rather than aborting the whole index.
      }
      done++;
      if (onProgress) onProgress(done, total);
    }

    this.fileRecords = nextRecords;
    this.vectorStore.replaceAll(nextChunks);
    this.invalidateVectorCache();
    this.indexedAt = Date.now();
    this.loadedFromDisk = true;
    this.persist();
    this.lastIndexMs = Date.now() - startedAt;

    return { files: nextRecords.size, chunks: nextChunks.length };
  }

  async search(query: string, topK: number = 8): Promise<SearchHit[]> {
    const startedAt = Date.now();
    this.requireConfig();
    this.requireWorkspace();
    this.ensureLoaded();
    if (this.vectorStore.size() === 0) {
      this.lastSearchMs = Date.now() - startedAt;
      return [];
    }

    const vectors = await this.embedTexts([query], 'query');
    const queryVector = vectors[0];
    if (!queryVector) {
      throw new Error('Embedding request failed: no vector returned for query');
    }

    // Rust fast path (Performance Round 2): native cosine top-k over all chunk
    // embeddings when the index is large; JS brute force otherwise / on any
    // failure. Results are identical in shape and ordering semantics.
    let hits: SearchHit[] | null = null;
    const chunks = this.vectorStore.all();
    if (chunks.length >= 200) {
      hits = await this.rustSearch(queryVector, chunks, topK);
    }
    if (!hits) hits = this.vectorStore.search(queryVector, topK);
    this.lastSearchMs = Date.now() - startedAt;
    return hits;
  }

  private matrixCache: { count: number; dim: number; matrix: Float32Array } | null = null;
  private matrixVersion = 0;
  private rustLoadedVersion = -1;

  public invalidateVectorCache(): void {
    this.matrixCache = null;
    this.matrixVersion++;
    this.rustLoadedVersion = -1;
  }

  private async rustSearch(
    queryVector: number[],
    chunks: IndexedChunk[],
    topK: number
  ): Promise<SearchHit[] | null> {
    try {
      const { rustCore } = await import('./agent-runtime.js');
      if (!(await rustCore.isAvailable())) return null;
      const dim = chunks[0]?.vector.length || 0;
      if (!dim) return null;
      if (!this.matrixCache || this.matrixCache.count !== chunks.length || this.matrixCache.dim !== dim) {
        const matrix = new Float32Array(chunks.length * dim);
        chunks.forEach((c, i) => matrix.set(c.vector.slice(0, dim), i * dim));
        this.matrixCache = { count: chunks.length, dim, matrix };
      }
      // Load the matrix into the Rust core once per index version; each query
      // then ships only the query vector (KBs, not the whole matrix).
      if (this.rustLoadedVersion !== this.matrixVersion) {
        const loaded = await rustCore.vectorLoad(this.matrixCache.matrix, dim, this.matrixVersion);
        if (!loaded) return null;
        this.rustLoadedVersion = this.matrixVersion;
      }
      const r: { indices: number[]; scores: number[] } | null = await rustCore.vectorTopKCched(
        queryVector,
        topK,
        this.matrixVersion
      );
      if (!r) return null;
      return r.indices
        .filter((i: number) => chunks[i])
        .map((i: number, j: number) => ({
          filePath: chunks[i].filePath,
          startLine: chunks[i].startLine,
          text: chunks[i].text,
          score: r.scores[j] ?? 0,
        }));
    } catch {
      return null;
    }
  }

  /**
   * Rerank hits with the NVIDIA rerank endpoint. Graceful by contract:
   * on ANY error, or when not configured, returns the hits re-sorted by
   * their existing score. Never throws.
   */
  async rerank(query: string, hits: SearchHit[]): Promise<SearchHit[]> {
    const fallback = [...hits].sort((a, b) => b.score - a.score);
    if (!this.isConfigured() || hits.length === 0) return fallback;
    const cfg = this.config as EmbedConfig;

    try {
      const res = await this.fetcher(`${cfg.baseUrl}/ranking`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.rerankModel,
          query: { text: query },
          passages: hits.map((h) => ({ text: h.text })),
        }),
      });
      if (!res.ok) return fallback;

      const data = (await res.json()) as {
        rankings?: Array<{ index?: number; logit?: number; score?: number }>;
      };
      if (!data || !Array.isArray(data.rankings) || data.rankings.length === 0) {
        return fallback;
      }

      const reranked: SearchHit[] = [];
      const seen = new Set<number>();
      for (const entry of data.rankings) {
        if (typeof entry.index !== 'number') continue;
        const hit = hits[entry.index];
        if (!hit || seen.has(entry.index)) continue;
        seen.add(entry.index);
        const score =
          typeof entry.logit === 'number'
            ? entry.logit
            : typeof entry.score === 'number'
              ? entry.score
              : hit.score;
        reranked.push({ ...hit, score });
      }
      // Keep any hits the reranker did not mention, in score order, at the end.
      hits.forEach((hit, i) => {
        if (!seen.has(i)) reranked.push(hit);
      });
      return reranked.length > 0 ? reranked : fallback;
    } catch {
      return fallback;
    }
  }

  // ------------------------------------------------------------------ private

  private requireConfig(): EmbedConfig {
    if (!this.isConfigured() || !this.config) {
      throw new Error(
        'SemanticIndexService is not configured: call configure() with a baseUrl and apiKey first',
      );
    }
    return this.config;
  }

  private requireWorkspace(): string {
    if (!this.workspaceRoot) {
      throw new Error('SemanticIndexService has no workspace: call setWorkspace() first');
    }
    return this.workspaceRoot;
  }

  private indexFilePath(): string | null {
    if (!this.workspaceRoot) return null;
    return path.join(this.workspaceRoot, '.monoagent', 'semantic-index.json');
  }

  private readPersistedIndex(): PersistedIndex | null {
    const file = this.indexFilePath();
    if (!file || !fs.existsSync(file)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as PersistedIndex;
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.chunks)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private ensureLoaded(): void {
    if (this.loadedFromDisk || !this.workspaceRoot) return;
    this.loadedFromDisk = true;
    const persisted = this.readPersistedIndex();
    if (!persisted) return;
    this.vectorStore.replaceAll(persisted.chunks);
    this.invalidateVectorCache();
    this.fileRecords = new Map(Object.entries(persisted.files ?? {}));
    this.indexedAt = typeof persisted.indexedAt === 'number' ? persisted.indexedAt : null;
  }

  private persist(): void {
    const file = this.indexFilePath();
    if (!file || !this.config) return;
    const data: PersistedIndex = {
      version: 1,
      indexedAt: this.indexedAt ?? Date.now(),
      embedModel: this.config.embedModel,
      files: Object.fromEntries(this.fileRecords),
      chunks: this.vectorStore.all(),
    };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data), 'utf-8');
  }

  private collectFiles(dir: string, list: string[] = []): string[] {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return list;
    }
    const ignore = getAgentIgnore(this.workspaceRoot || dir);
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (ignore.isIgnored(full, entry.isDirectory())) continue;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) this.collectFiles(full, list);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (BINARY_EXTENSIONS.has(ext)) continue;
        try {
          if (fs.statSync(full).size > MAX_FILE_BYTES) continue;
        } catch {
          continue;
        }
        list.push(full);
      }
    }
    return list;
  }

  private chunkFile(
    relPath: string,
    content: string,
  ): Array<{ id: string; filePath: string; startLine: number; text: string }> {
    if (content.includes('\0')) return []; // binary content despite its extension
    const lines = content.split('\n');
    const chunks: Array<{ id: string; filePath: string; startLine: number; text: string }> = [];
    for (let start = 0; start < lines.length; start += CHUNK_LINES) {
      const slice = lines.slice(start, start + CHUNK_LINES);
      const text = slice.join('\n');
      if (text.trim() === '') continue;
      const startLine = start + 1; // 1-based
      chunks.push({
        id: `${relPath}:${startLine}`,
        filePath: relPath,
        startLine,
        text,
      });
    }
    return chunks;
  }

  private async embedTexts(
    texts: string[],
    inputType: 'passage' | 'query',
  ): Promise<number[][]> {
    const cfg = this.requireConfig();
    const results: number[][] = [];
    for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
      const batch = texts.slice(start, start + EMBED_BATCH_SIZE);
      let res: FetchResponseLike;
      try {
        res = await this.fetcher(`${cfg.baseUrl}/embeddings`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          body: JSON.stringify({
            model: cfg.embedModel,
            input: batch,
            input_type: inputType,
          }),
        });
      } catch (err) {
        throw new Error(
          `Embedding request failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      if (!res.ok) {
        let detail = '';
        try {
          detail = (await res.text()).slice(0, 200);
        } catch {}
        throw new Error(
          `Embedding request failed: HTTP ${res.status}${detail ? ` - ${detail}` : ''}`,
        );
      }
      const data = (await res.json()) as {
        data?: Array<{ embedding?: number[]; index?: number }>;
      };
      if (!data || !Array.isArray(data.data)) {
        throw new Error('Embedding request failed: malformed response (missing data array)');
      }
      const ordered = [...data.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      for (const item of ordered) {
        if (!Array.isArray(item.embedding)) {
          throw new Error('Embedding request failed: malformed response (missing embedding)');
        }
        results.push(item.embedding);
      }
    }
    return results;
  }
}
