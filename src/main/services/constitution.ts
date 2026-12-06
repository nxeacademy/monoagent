import * as fs from 'fs';
import * as path from 'path';

/**
 * Constitution enforcement lint (best-agent pass #14).
 *
 * MONOAGENT.md / CLAUDE.md rules are injected into every prompt, but
 * injection is advisory. This module extracts the CHECKABLE subset of
 * rules — explicit "never / must not / do not" directives — and turns them
 * into banned literals that the completion gate verifies against the files
 * the run actually wrote. A directive contributes literals from:
 *   - `backticked` spans and 'quoted' / "quoted" spans on the line, and
 *   - the token following use / import / add / call / require on the line.
 * Rules that cannot be reduced to a literal are not machine-checked (they
 * remain prompt-level guidance) — the lint never invents violations.
 */

export interface ConstitutionRule {
  source: string; // file the rule came from
  line: string; // the directive line, trimmed
  literals: string[];
}

export interface ConstitutionViolation {
  file: string; // workspace-relative path
  literal: string;
  rule: string; // the directive line that bans it
  source: string;
}

const DIRECTIVE_RE = /\b(never|must not|do not|don't|avoid using|forbidden)\b/i;
const USE_TOKEN_RE = /\b(?:use|import|add|call|require|write|create)\s+([A-Za-z0-9_@][A-Za-z0-9_@.\/-]*)/i;

export function extractConstitutionRules(workspaceDir: string): ConstitutionRule[] {
  const rules: ConstitutionRule[] = [];
  for (const name of ['MONOAGENT.md', 'CLAUDE.md']) {
    const file = path.join(workspaceDir, name);
    let text = '';
    try {
      if (fs.existsSync(file)) text = fs.readFileSync(file, 'utf8');
    } catch {
      text = '';
    }
    if (!text) continue;
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim().replace(/^[-*+]\s+/, '');
      if (!DIRECTIVE_RE.test(line)) continue;
      const literals = new Set<string>();
      for (const m of line.matchAll(/`([^`]{2,60})`/g)) literals.add(m[1].trim());
      for (const m of line.matchAll(/"([^"]{2,60})"/g)) literals.add(m[1].trim());
      for (const m of line.matchAll(/'([^']{2,60})'/g)) literals.add(m[1].trim());
      const useMatch = USE_TOKEN_RE.exec(line);
      if (useMatch && useMatch[1].length >= 2) literals.add(useMatch[1]);
      const usable = [...literals].filter((l) => l.length >= 2 && !/^(the|a|an|it|this|that)$/i.test(l));
      if (usable.length > 0) rules.push({ source: name, line, literals: usable });
    }
  }
  return rules;
}

/** Check the given absolute file paths against the workspace constitution. */
export function lintConstitution(workspaceDir: string, absFiles: string[]): ConstitutionViolation[] {
  const rules = extractConstitutionRules(workspaceDir);
  if (rules.length === 0) return [];
  const violations: ConstitutionViolation[] = [];
  for (const abs of absFiles) {
    let content = '';
    try {
      content = fs.readFileSync(abs, 'utf8');
    } catch {
      continue; // deleted files cannot violate
    }
    const rel = path.relative(workspaceDir, abs).replace(/\\/g, '/');
    for (const rule of rules) {
      for (const literal of rule.literals) {
        if (content.includes(literal)) {
          violations.push({ file: rel, literal, rule: rule.line, source: rule.source });
        }
      }
    }
  }
  return violations;
}

export function formatConstitutionViolations(violations: ConstitutionViolation[]): string {
  return violations
    .slice(0, 12)
    .map((v) => `- ${v.file} contains "${v.literal}", banned by ${v.source}: "${v.rule}"`)
    .join('\n');
}
