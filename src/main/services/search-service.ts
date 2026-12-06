import * as fs from 'fs';
import { getAgentIgnore } from './agent-ignore';
import * as path from 'path';
import { execFile } from 'child_process';

/** Resolve a ripgrep binary: bundled @vscode/ripgrep (native prebuilds) first, then PATH. */
function resolveRipgrep(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@vscode/ripgrep');
    if (mod?.rgPath && fs.existsSync(mod.rgPath)) return mod.rgPath;
  } catch {}
  return 'rg';
}

export interface SearchMatch {
  filePath: string;
  relativePath: string;
  line: number;
  lineContent: string;
  matchStart: number;
  matchEnd: number;
}

export interface SearchOptions {
  query: string;
  isCaseSensitive?: boolean;
  isWholeWord?: boolean;
  isRegex?: boolean;
  maxResults?: number;
}

export interface SearchResult {
  matches: SearchMatch[];
  totalMatches: number;
  fileCount: number;
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'release',
  '.vscode',
  '.idea',
  'build',
  'coverage',
  '.next',
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg', '.woff', '.woff2',
  '.ttf', '.eot', '.pdf', '.zip', '.tar', '.gz', '.mp4', '.mp3', '.wasm',
  '.exe', '.dll', '.bin', '.db', '.sqlite',
]);

export class SearchService {
  /** Native ripgrep fast path (Boss native mandate); returns null to fall back to the JS scanner. */
  private async searchWithRipgrep(
    workspaceRoot: string,
    options: SearchOptions
  ): Promise<SearchResult | null> {
    const rg = resolveRipgrep();
    if (!rg) return null;
    const rgIgnore = getAgentIgnore(workspaceRoot);
    const { query, isCaseSensitive = false, isWholeWord = false, isRegex = false, maxResults = 200 } = options;
    let pattern = query;
    if (!isRegex) pattern = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (isWholeWord) pattern = `\\b${pattern}\\b`;
    const args = [
      '--json',
      '--no-messages',
      '--max-count',
      '20',
      '-e',
      pattern,
      '--',
      '.',
    ];
    if (!isCaseSensitive) args.splice(2, 0, '-i');
    for (const dir of IGNORED_DIRS) {
      args.splice(2, 0, '-g', `!${dir}`);
    }
    return new Promise((resolve) => {
      execFile(
        rg,
        args,
        { cwd: workspaceRoot, timeout: 15000, maxBuffer: 16 * 1024 * 1024 },
        (err, stdout) => {
          if (err && !stdout) return resolve(null);
          try {
            const matches: SearchMatch[] = [];
            const files = new Set<string>();
            for (const line of String(stdout).split('\n')) {
              if (!line.trim() || matches.length >= maxResults) continue;
              let evt: any;
              try {
                evt = JSON.parse(line);
              } catch {
                continue;
              }
              if (evt.type !== 'match') continue;
              const filePath = path.resolve(workspaceRoot, evt.data.path.text);
              if (rgIgnore.isIgnoredWithAncestors(filePath)) continue; // .monoagentignore
              const relPath = path.relative(workspaceRoot, filePath).replace(/\\/g, '/');
              const lineText = String(evt.data.lines?.text || '').replace(/\n$/, '');
              for (const sub of evt.data.submatches || []) {
                if (matches.length >= maxResults) break;
                matches.push({
                  filePath,
                  relativePath: relPath,
                  line: Number(evt.data.line_number || 1),
                  lineContent: lineText.trim(),
                  matchStart: Number(sub.start || 0),
                  matchEnd: Number(sub.end || 0),
                });
                files.add(filePath);
              }
            }
            resolve({ matches, totalMatches: matches.length, fileCount: files.size });
          } catch {
            resolve(null);
          }
        }
      );
    });
  }

  public async searchWorkspace(workspaceRoot: string, options: SearchOptions): Promise<SearchResult> {
    if (workspaceRoot && options.query?.trim()) {
      const fast = await this.searchWithRipgrep(workspaceRoot, options).catch(() => null);
      if (fast) return fast;
    }
    const {
      query,
      isCaseSensitive = false,
      isWholeWord = false,
      isRegex = false,
      maxResults = 200,
    } = options;

    if (!workspaceRoot || !fs.existsSync(workspaceRoot) || !query.trim()) {
      return { matches: [], totalMatches: 0, fileCount: 0 };
    }

    let regex: RegExp;
    try {
      let pattern = query;
      if (!isRegex) {
        pattern = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }
      if (isWholeWord) {
        pattern = `\\b${pattern}\\b`;
      }
      regex = new RegExp(pattern, isCaseSensitive ? 'g' : 'gi');
    } catch {
      return { matches: [], totalMatches: 0, fileCount: 0 };
    }

    const matches: SearchMatch[] = [];
    const matchedFiles = new Set<string>();
    const searchIgnore = getAgentIgnore(workspaceRoot);

    const traverse = (dir: string) => {
      if (matches.length >= maxResults) return;

      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (matches.length >= maxResults) break;

        const fullPath = path.join(dir, entry.name);
        if (searchIgnore.isIgnored(fullPath, entry.isDirectory())) continue;

        if (entry.isDirectory()) {
          if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith('.')) {
            traverse(fullPath);
          }
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (BINARY_EXTENSIONS.has(ext)) continue;

          try {
            // Check file size limit (skip files > 2MB)
            const stat = fs.statSync(fullPath);
            if (stat.size > 2 * 1024 * 1024) continue;

            const content = fs.readFileSync(fullPath, 'utf8');
            const lines = content.split('\n');

            for (let i = 0; i < lines.length; i++) {
              if (matches.length >= maxResults) break;
              const lineContent = lines[i];
              regex.lastIndex = 0;

              let match: RegExpExecArray | null;
              while ((match = regex.exec(lineContent)) !== null) {
                const relPath = path.relative(workspaceRoot, fullPath).replace(/\\/g, '/');
                matches.push({
                  filePath: fullPath,
                  relativePath: relPath,
                  line: i + 1,
                  lineContent: lineContent.trim(),
                  matchStart: match.index,
                  matchEnd: match.index + match[0].length,
                });
                matchedFiles.add(fullPath);

                if (matches.length >= maxResults) break;
                if (regex.lastIndex === match.index) {
                  regex.lastIndex++; // Prevent infinite loop on 0-width regex
                }
              }
            }
          } catch {
            // ignore unreadable files
          }
        }
      }
    };

    traverse(workspaceRoot);

    return {
      matches,
      totalMatches: matches.length,
      fileCount: matchedFiles.size,
    };
  }
}

