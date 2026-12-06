import * as fs from 'fs';
import * as path from 'path';

/**
 * Workspace path jail (Finding E-1 fix).
 *
 * Single containment primitive for every agent/model-influenced file path.
 * Both the workspace root and the candidate path are canonicalised the same
 * way — the deepest existing ancestor is resolved with realpath (which
 * dereferences every symlink in it) and the not-yet-existing tail is
 * re-attached — and containment is then decided on the two canonical forms.
 * That blocks, uniformly:
 *  - `../` traversal and absolute paths outside the root,
 *  - symlink escapes (a symlinked directory inside the workspace that points
 *    outside, or a symlink file pointing outside),
 * while never false-refusing paths under a root that does not exist yet or
 * a root that is itself reached through a symlink.
 */

function canonicalise(p: string): string {
  let existing = p;
  const tail: string[] = [];
  while (!fs.existsSync(existing)) {
    tail.unshift(path.basename(existing));
    const parent = path.dirname(existing);
    if (parent === existing) break;
    existing = parent;
  }
  let real = existing;
  try {
    real = fs.realpathSync(existing);
  } catch {}
  return tail.length > 0 ? path.join(real, ...tail) : real;
}

function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  if (rel === '') return true;
  if (rel === '..' || rel.startsWith('..' + path.sep)) return false;
  if (path.isAbsolute(rel)) return false; // different drive/root (Windows)
  return true;
}

/** Non-throwing containment test for a (relative or absolute) path. */
export function isPathInsideWorkspace(workspaceDir: string, targetPath: string): boolean {
  const root = canonicalise(path.resolve(workspaceDir));
  const candidate = canonicalise(path.resolve(root, String(targetPath ?? '')));
  return isInsideRoot(root, candidate);
}

/**
 * Resolves `rawPath` (relative or absolute) against the workspace root and
 * returns the canonical absolute path, guaranteed inside the workspace.
 * Throws an Error describing the refusal when the path escapes.
 */
export function resolveInsideWorkspace(workspaceDir: string, rawPath: string): string {
  const raw = String(rawPath ?? '').trim();
  if (!raw) throw new Error('Missing path argument');
  const root = canonicalise(path.resolve(workspaceDir));
  const candidate = canonicalise(path.resolve(root, raw));
  if (!isInsideRoot(root, candidate)) {
    throw new Error(`Refusing path outside workspace: ${rawPath}`);
  }
  return candidate;
}

/** Non-throwing variant: returns the jailed path or null when refused. */
export function tryResolveInsideWorkspace(workspaceDir: string, rawPath: string): string | null {
  try {
    return resolveInsideWorkspace(workspaceDir, rawPath);
  } catch {
    return null;
  }
}
