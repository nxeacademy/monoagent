import * as fs from 'fs';
import * as path from 'path';

/**
 * Repo Map (feature 11): a ranked, compact map of the workspace's files and
 * their exported symbols, in the spirit of Aider's repo map.
 *
 * Symbol extraction is regex-based, mirroring the approach already used by
 * src/main/services/ast-indexer.ts (ASTCodebaseIndexer). That indexer is
 * async and TS/JS-only, while this service's build() is synchronous and also
 * covers Python, so extraction is implemented here with the same patterns.
 *
 * Tree-sitter upgrade slot: replace `extractSymbols()` (and, for precise
 * reference edges, the identifier-token scan in build()) with Tree-sitter
 * queries per language. Everything downstream — the reference graph,
 * PageRank-lite ranking, caching, and render() — is parser-agnostic and
 * would not change.
 */

export interface RepoMapEntry {
  filePath: string;
  symbols: string[];
  rank: number;
  referencedBy: number;
}

export interface RepoMapBenchmark {
  buildMs: number;
  renderMs: number;
  entries: number;
  totalSymbols: number;
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.monoagent',
  'release',
  'build',
  'out',
  'coverage',
  '.next',
  '.turbo',
]);

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.py']);

const PAGERANK_ITERATIONS = 3;
const PAGERANK_DAMPING = 0.85;

interface PersistedRepoMap {
  version: 1;
  builtAt: number;
  entries: RepoMapEntry[];
}

const TS_JS_SYMBOL_PATTERNS: RegExp[] = [
  /^export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
  /^export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
  /^export\s+let\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
  /^export\s+var\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
  /^export\s+(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
  /^export\s+interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
  /^export\s+type\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
  /^export\s+enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
  /^export\s+default\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
  /^export\s+default\s+(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
];

function extractTsJsSymbols(content: string): string[] {
  const symbols: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('export')) continue;
    for (const pattern of TS_JS_SYMBOL_PATTERNS) {
      const match = line.match(pattern);
      if (match && match[1] && !seen.has(match[1])) {
        seen.add(match[1]);
        symbols.push(match[1]);
        break;
      }
    }
  }
  return symbols;
}

function extractPythonSymbols(content: string): string[] {
  const symbols: string[] = [];
  const seen = new Set<string>();
  const push = (name: string | undefined): void => {
    if (name && !seen.has(name)) {
      seen.add(name);
      symbols.push(name);
    }
  };
  for (const rawLine of content.split('\n')) {
    // Only top-level (unindented) definitions count as module exports.
    if (rawLine === '' || /^\s/.test(rawLine)) continue;
    const defMatch = rawLine.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (defMatch) {
      push(defMatch[1]);
      continue;
    }
    const classMatch = rawLine.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (classMatch) {
      push(classMatch[1]);
      continue;
    }
    const allMatch = rawLine.match(/^__all__\s*=\s*\[([^\]]*)\]/);
    if (allMatch && allMatch[1] !== undefined) {
      for (const nameMatch of allMatch[1].matchAll(/['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g)) {
        push(nameMatch[1]);
      }
    }
  }
  return symbols;
}

/**
 * Extract the exported symbols of one source file.
 * This is the single function a Tree-sitter implementation would replace.
 */
function extractSymbols(filePath: string, content: string): string[] {
  if (path.extname(filePath).toLowerCase() === '.py') {
    return extractPythonSymbols(content);
  }
  return extractTsJsSymbols(content);
}

function identifierTokens(content: string): Set<string> {
  const tokens = new Set<string>();
  for (const match of content.matchAll(/[A-Za-z_$][A-Za-z0-9_$]*/g)) {
    tokens.add(match[0]);
  }
  return tokens;
}

export class RepoMapService {
  private workspaceRoot: string | null = null;
  private entries: RepoMapEntry[] = [];
  private lastBuildMs: number | null = null;
  private lastGraph: { fileList: string[]; edges: Array<[number, number]> } | null = null;

  /**
   * Rust PageRank refresh (Performance Round 2): recomputes ranks for large
   * graphs in monoagent-core and swaps them in. Returns false (JS ranks kept)
   * when the core is unavailable or the graph is small. Never throws.
   */
  public async refreshRanksRust(): Promise<boolean> {
    try {
      if (!this.lastGraph || this.lastGraph.fileList.length <= 300) return false;
      const { rustCore } = await import('./agent-runtime.js');
      if (!(await rustCore.isAvailable())) return false;
      const ranks = await rustCore.pageRank(this.lastGraph.fileList.length, this.lastGraph.edges);
      if (!ranks) return false;
      const byFile = new Map(this.lastGraph.fileList.map((f, i) => [f, ranks[i] ?? 0] as const));
      this.entries = this.entries
        .map((e) => ({ ...e, rank: byFile.get(e.filePath) ?? e.rank }))
        .sort((a, b) => b.rank - a.rank || b.referencedBy - a.referencedBy);
      this.persist(this.entries);
      return true;
    } catch {
      return false;
    }
  }

  setWorkspace(root: string): void {
    if (this.workspaceRoot !== root) {
      this.workspaceRoot = root;
      this.entries = [];
      this.lastBuildMs = null;
    }
  }

  /** Milliseconds taken by the most recent build(), or null if never built. */
  getLastBuildMs(): number | null {
    return this.lastBuildMs;
  }

  build(): RepoMapEntry[] {
    const root = this.requireWorkspace();
    const startedAt = Date.now();

    const files = this.collectFiles(root);
    const symbolsByFile = new Map<string, string[]>();
    const tokensByFile = new Map<string, Set<string>>();
    // symbol name -> files that define it
    const definers = new Map<string, string[]>();

    for (const absPath of files) {
      const relPath = path.relative(root, absPath).split(path.sep).join('/');
      let content: string;
      try {
        content = fs.readFileSync(absPath, 'utf-8');
      } catch {
        continue;
      }
      if (content.includes('\0')) continue;
      const symbols = extractSymbols(relPath, content);
      symbolsByFile.set(relPath, symbols);
      tokensByFile.set(relPath, identifierTokens(content));
      for (const symbol of symbols) {
        const list = definers.get(symbol) ?? [];
        list.push(relPath);
        definers.set(symbol, list);
      }
    }

    const fileList = [...symbolsByFile.keys()];

    // Reference graph: edge A -> B when file A mentions a symbol defined in B.
    const outEdges = new Map<string, Set<string>>();
    const referencedByCount = new Map<string, number>();
    for (const file of fileList) {
      outEdges.set(file, new Set());
      referencedByCount.set(file, 0);
    }
    for (const file of fileList) {
      const tokens = tokensByFile.get(file);
      if (!tokens) continue;
      const edges = outEdges.get(file) as Set<string>;
      for (const token of tokens) {
        const targets = definers.get(token);
        if (!targets) continue;
        for (const target of targets) {
          if (target !== file) edges.add(target);
        }
      }
    }
    for (const edges of outEdges.values()) {
      for (const target of edges) {
        referencedByCount.set(target, (referencedByCount.get(target) ?? 0) + 1);
      }
    }

    // PageRank-lite: fixed iterations, uniform teleport, dangling nodes
    // distribute their rank uniformly.
    const n = fileList.length;
    let ranks = new Map<string, number>();
    if (n > 0) {
      for (const file of fileList) ranks.set(file, 1 / n);
      for (let iter = 0; iter < PAGERANK_ITERATIONS; iter++) {
        const next = new Map<string, number>();
        for (const file of fileList) next.set(file, (1 - PAGERANK_DAMPING) / n);
        for (const file of fileList) {
          const edges = outEdges.get(file) as Set<string>;
          const rank = ranks.get(file) ?? 0;
          if (edges.size === 0) {
            const share = (PAGERANK_DAMPING * rank) / n;
            for (const target of fileList) {
              next.set(target, (next.get(target) ?? 0) + share);
            }
          } else {
            const share = (PAGERANK_DAMPING * rank) / edges.size;
            for (const target of edges) {
              next.set(target, (next.get(target) ?? 0) + share);
            }
          }
        }
        ranks = next;
      }
    }

    // Keep the graph for the optional Rust PageRank refresh (Round 2).
    const indexOf = new Map(fileList.map((f, i) => [f, i] as const));
    const edgePairs: Array<[number, number]> = [];
    for (const file of fileList) {
      for (const target of outEdges.get(file) ?? []) {
        edgePairs.push([indexOf.get(file)!, indexOf.get(target)!]);
      }
    }
    this.lastGraph = { fileList, edges: edgePairs };

    const entries: RepoMapEntry[] = fileList.map((file) => ({
      filePath: file,
      symbols: symbolsByFile.get(file) ?? [],
      rank: ranks.get(file) ?? 0,
      referencedBy: referencedByCount.get(file) ?? 0,
    }));
    entries.sort((a, b) => b.rank - a.rank || b.referencedBy - a.referencedBy);

    this.entries = entries;
    this.persist(entries);
    this.lastBuildMs = Date.now() - startedAt;
    return entries;
  }

  render(maxEntries: number = 60): string {
    if (!this.workspaceRoot) {
      return '# Repo Map\n\n_No workspace set._';
    }
    if (this.entries.length === 0) this.build();

    const totalSymbols = this.entries.reduce((sum, e) => sum + e.symbols.length, 0);
    const lines: string[] = [
      '# Repo Map',
      '',
      `_${this.entries.length} files · ${totalSymbols} exported symbols · ranked by reference importance_`,
      '',
    ];
    for (const entry of this.entries.slice(0, Math.max(0, maxEntries))) {
      const symbols =
        entry.symbols.length > 0 ? entry.symbols.slice(0, 8).join(', ') : '(no exports)';
      const more = entry.symbols.length > 8 ? `, +${entry.symbols.length - 8} more` : '';
      lines.push(
        `- \`${entry.filePath}\` — ${symbols}${more} (referenced by ${entry.referencedBy})`,
      );
    }
    return lines.join('\n');
  }

  // ------------------------------------------------------------------ private

  private requireWorkspace(): string {
    if (!this.workspaceRoot) {
      throw new Error('RepoMapService has no workspace: call setWorkspace() first');
    }
    return this.workspaceRoot;
  }

  private collectFiles(dir: string, list: string[] = []): string[] {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return list;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) this.collectFiles(full, list);
      } else if (entry.isFile()) {
        if (SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
          list.push(full);
        }
      }
    }
    return list;
  }

  private persist(entries: RepoMapEntry[]): void {
    if (!this.workspaceRoot) return;
    const dir = path.join(this.workspaceRoot, '.monoagent');
    const data: PersistedRepoMap = { version: 1, builtAt: Date.now(), entries };
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'repo-map.json'), JSON.stringify(data), 'utf-8');
    } catch {
      // Caching is best-effort; a read-only workspace must not fail build().
    }
  }
}

/**
 * Lightweight benchmark helper: builds the repo map for `root` on a fresh
 * RepoMapService and reports build/render timings and map size. Useful for
 * comparing the regex extractor against a future Tree-sitter extractor, or
 * for regression-checking build cost as a workspace grows.
 */
export function benchmarkRepoMap(root: string): RepoMapBenchmark {
  const service = new RepoMapService();
  service.setWorkspace(root);
  const entries = service.build();
  const buildMs = service.getLastBuildMs() ?? 0;
  const renderStart = Date.now();
  service.render();
  const renderMs = Date.now() - renderStart;
  return {
    buildMs,
    renderMs,
    entries: entries.length,
    totalSymbols: entries.reduce((sum, e) => sum + e.symbols.length, 0),
  };
}
