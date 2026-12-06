import * as fs from 'fs';
import * as path from 'path';

/**
 * .monoagentignore — the agent-specific ignore file (Roo `.rooignore`
 * pattern). Patterns listed in `<workspace>/.monoagentignore` make matching
 * paths unreachable by the agent's tools by construction: the file tools
 * refuse them, and search / indexing skip them. This complements the path
 * jail (path-jail.ts): the jail keeps the agent INSIDE the workspace, the
 * ignore file keeps it OUT of the parts of the workspace it must never
 * touch (secrets, generated output, vendored trees).
 *
 * Supported pattern subset (gitignore-style):
 *   # comment            blank lines ignored
 *   secrets/             a directory (any depth) and everything under it
 *   *.pem                a glob matched against any path segment / basename
 *   docs/**              everything under a path prefix
 *   /build               anchored to the workspace root
 *   !keep.pem            negation (re-include) — last matching pattern wins
 *
 * Matching is deliberately conservative: a plain name matches any segment,
 * so `node_modules` ignores every node_modules directory at any depth.
 */

interface IgnoreRule {
  negated: boolean;
  dirOnly: boolean;
  anchored: boolean;
  segments: string[];
  raw: string;
}

function globSegmentToRegExp(segment: string): RegExp {
  const escaped = segment
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]');
  return new RegExp(`^${escaped}$`);
}

function parseRule(line: string): IgnoreRule | null {
  let text = line.trim();
  if (!text || text.startsWith('#')) return null;
  let negated = false;
  if (text.startsWith('!')) {
    negated = true;
    text = text.slice(1).trim();
    if (!text) return null;
  }
  let anchored = false;
  if (text.startsWith('/')) {
    anchored = true;
    text = text.slice(1);
  }
  let dirOnly = false;
  if (text.endsWith('/')) {
    dirOnly = true;
    text = text.slice(0, -1);
  }
  const segments = text.split('/').filter((s) => s.length > 0);
  if (segments.length === 0) return null;
  return { negated, dirOnly, anchored, segments, raw: line.trim() };
}

function segmentMatches(patternSeg: string, pathSeg: string): boolean {
  if (patternSeg === '**') return true;
  if (!patternSeg.includes('*') && !patternSeg.includes('?')) return patternSeg === pathSeg;
  return globSegmentToRegExp(patternSeg).test(pathSeg);
}

/** Does the rule's segment pattern match a prefix of the path segments? */
function ruleMatches(rule: IgnoreRule, pathSegs: string[], isDir: boolean): boolean {
  const pat = rule.segments;
  if (rule.dirOnly && pat.length === pathSegs.length && !isDir) {
    // A dir-only pattern matching the full path of a FILE does not apply.
    return false;
  }
  const starts: number[] = [];
  if (rule.anchored) {
    starts.push(0);
  } else {
    for (let i = 0; i < pathSegs.length; i++) starts.push(i);
  }
  for (const start of starts) {
    if (start + pat.length > pathSegs.length) continue;
    let ok = true;
    for (let i = 0; i < pat.length; i++) {
      if (!segmentMatches(pat[i], pathSegs[start + i])) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

export class AgentIgnore {
  private rules: IgnoreRule[] = [];

  constructor(
    private workspaceRoot: string,
    rules: IgnoreRule[]
  ) {
    this.rules = rules;
  }

  public get patternCount(): number {
    return this.rules.length;
  }

  /** True when absPath (inside the workspace) is ignored. */
  public isIgnored(absPath: string, isDir = false): boolean {
    const rel = path.relative(this.workspaceRoot, absPath);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
    const segs = rel.split(path.sep).filter(Boolean);
    let ignored = false;
    for (const rule of this.rules) {
      if (ruleMatches(rule, segs, isDir)) ignored = !rule.negated;
    }
    return ignored;
  }

  /** True when any ancestor directory of absPath is ignored (file inside an ignored dir). */
  public isIgnoredWithAncestors(absPath: string, isDir = false): boolean {
    if (this.isIgnored(absPath, isDir)) return true;
    const rel = path.relative(this.workspaceRoot, absPath);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
    const segs = rel.split(path.sep).filter(Boolean);
    for (let i = 1; i < segs.length; i++) {
      const ancestor = path.join(this.workspaceRoot, ...segs.slice(0, i));
      if (this.isIgnored(ancestor, true)) return true;
    }
    return false;
  }
}

const cache = new Map<string, { mtimeMs: number; ignore: AgentIgnore }>();

/** Load (and cache, keyed on file mtime) the workspace's .monoagentignore. */
export function getAgentIgnore(workspaceRoot: string): AgentIgnore {
  const root = path.resolve(workspaceRoot);
  const file = path.join(root, '.monoagentignore');
  let mtimeMs = -1;
  try {
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch {
    mtimeMs = -1;
  }
  const hit = cache.get(root);
  if (hit && hit.mtimeMs === mtimeMs) return hit.ignore;
  const rules: IgnoreRule[] = [];
  if (mtimeMs >= 0) {
    try {
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        const rule = parseRule(line);
        if (rule) rules.push(rule);
      }
    } catch {
      // Unreadable ignore file = no rules; never break the agent over it.
    }
  }
  const ignore = new AgentIgnore(root, rules);
  cache.set(root, { mtimeMs, ignore });
  return ignore;
}

/** Test/maintenance helper: drop the cache (e.g. after writing a new file). */
export function clearAgentIgnoreCache(): void {
  cache.clear();
}
