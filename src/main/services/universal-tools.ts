import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import { runWorkspaceAutoVerify } from './agent-brain';
import { resolveInsideWorkspace } from './path-jail';
import { getAgentIgnore } from './agent-ignore';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.monoagent',
  '.cache',
  'coverage',
  'release',
]);

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, any>;
      required: string[];
    };
  };
}

/** Auto-format hook (#12): injected by the host; formats a just-written
 *  file and returns a note for the tool output (or null). */
export type FormatHook = (workspaceDir: string, absFile: string) => Promise<string | null>;
let formatHook: FormatHook | null = null;
export function setFormatHook(hook: FormatHook | null): void {
  formatHook = hook;
}

/** Preview tools provider (#4): injected by the host (main.ts) — the tools
 *  need the live PreviewService + an Electron window for screenshots, which
 *  the tool engine itself must not depend on. */
export interface PreviewToolsProvider {
  start: (workspaceDir: string) => Promise<{ url: string }>;
  console: (workspaceDir: string) => Promise<Array<{ level: string; message: string; time: number }>>;
  screenshot: (workspaceDir: string) => Promise<{ path: string; width: number; height: number } | null>;
}
let previewToolsProvider: PreviewToolsProvider | null = null;
export function setPreviewToolsProvider(provider: PreviewToolsProvider | null): void {
  previewToolsProvider = provider;
}
export function hasPreviewToolsProvider(): boolean {
  return previewToolsProvider !== null;
}

/** Step snapshots (#11): the host provides snapshot/revert (shadow git);
 *  the runtime pushes a snapshot before every mutating batch, and the
 *  agent's undo_last_step tool pops + reverts the most recent one. */
export interface StepSnapshotProvider {
  snapshot: (workspaceDir: string, label: string) => Promise<string | null>;
  revert: (workspaceDir: string, id: string) => Promise<boolean>;
}
let stepSnapshotProvider: StepSnapshotProvider | null = null;
export function setStepSnapshotProvider(provider: StepSnapshotProvider | null): void {
  stepSnapshotProvider = provider;
}
const stepStacks = new Map<string, Array<{ id: string; label: string; at: number }>>();
export async function pushStepSnapshot(workspaceDir: string, label: string): Promise<void> {
  if (!stepSnapshotProvider) return;
  const id = await stepSnapshotProvider.snapshot(workspaceDir, label).catch(() => null);
  if (!id) return;
  const key = path.resolve(workspaceDir);
  const stack = stepStacks.get(key) || [];
  stack.push({ id, label, at: Date.now() });
  while (stack.length > 50) stack.shift();
  stepStacks.set(key, stack);
}
export function stepSnapshotCount(workspaceDir: string): number {
  return (stepStacks.get(path.resolve(workspaceDir)) || []).length;
}

/** Subagent spawning (#7): the host (NVIDIA service) runs the subagent in
 *  an isolated worktree and merges its file changes back; only the summary
 *  returns to the lead agent's context. */
export interface SpawnAgentProvider {
  spawn: (info: {
    workspaceDir: string;
    task: string;
    role?: string;
  }) => Promise<{ success: boolean; summary: string; filesChanged: string[] }>;
}
let spawnAgentProvider: SpawnAgentProvider | null = null;
export function setSpawnAgentProvider(provider: SpawnAgentProvider | null): void {
  spawnAgentProvider = provider;
}

export interface ToolExecutionResult {
  toolName: string;
  success: boolean;
  output: string;
  filesChanged?: string[];
  taskSteps?: Array<{
    id: string;
    title: string;
    specialist: string;
    status: 'pending' | 'in_progress' | 'completed' | 'failed';
  }>;
}

function globPatternToRegex(pattern: string): RegExp {
  const norm = pattern.replace(/\\/g, '/').trim();
  const placeholder = '__DOUBLE_STAR__';
  const escaped = norm
    .replace(/\*\*/g, placeholder)
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(new RegExp(placeholder, 'g'), '.*');
  return new RegExp(`(^|/)${escaped}$`, 'i');
}

function replaceWithLineEndingTolerance(
  existing: string,
  target: string,
  replacement: string,
  replaceAll: boolean
): { updated: string; count: number } | null {
  if (existing.includes(target)) {
    const parts = existing.split(target);
    const updated = replaceAll
      ? parts.join(replacement)
      : existing.replace(target, replacement);
    return { updated, count: replaceAll ? parts.length - 1 : 1 };
  }

  // Fallback for Windows CRLF vs LF differences
  const usesCrlf = existing.includes('\r\n');
  const normExisting = existing.replace(/\r\n/g, '\n');
  const normTarget = target.replace(/\r\n/g, '\n');
  const normReplacement = replacement.replace(/\r\n/g, '\n');

  if (normExisting.includes(normTarget)) {
    const parts = normExisting.split(normTarget);
    const merged = replaceAll
      ? parts.join(normReplacement)
      : normExisting.replace(normTarget, normReplacement);
    return {
      updated: usesCrlf ? merged.replace(/\n/g, '\r\n') : merged,
      count: replaceAll ? parts.length - 1 : 1,
    };
  }

  return null;
}

export class UniversalToolEngine {
  /**
   * Resolves file or directory path arguments across common LLM schema variations.
   */
  private static resolvePathArg(args: Record<string, any>): string {
    return String(
      args.path ||
        args.filePath ||
        args.file_path ||
        args.filepath ||
        args.filename ||
        args.target_file ||
        args.file ||
        args.Path ||
        ''
    ).trim();
  }

  /**
   * Returns true for non-mutating read/search/plan tools safe to execute concurrently.
   */
  public static isReadOnlyTool(name: string): boolean {
    return [
      'read_file',
      'read',
      'cat',
      'list_directory',
      'list',
      'glob',
      'grep',
      'todowrite',
    ].includes(name);
  }

  /**
   * Returns OpenAI-compatible (NVIDIA) tool definitions modeled after Claude Code's core toolbelt.
   */
  public static getToolDefinitions(): ToolDefinition[] {
    return [
      {
        type: 'function',
        function: {
          name: 'read_file',
          description:
            'Read file contents before editing. Supports optional start_line and end_line for large files.',
          parameters: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: 'Relative or absolute path of the file to read.',
              },
              start_line: {
                type: 'number',
                description: 'Optional 1-based start line to read from.',
              },
              end_line: {
                type: 'number',
                description: 'Optional 1-based end line to read up to.',
              },
            },
            required: ['path'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'edit_file',
          description:
            'Perform a surgical replacement in an existing file. Read the file first so target matches existing text accurately.',
          parameters: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: 'Relative or absolute path of the file to modify.',
              },
              target: {
                type: 'string',
                description: 'The exact existing text block to replace.',
              },
              replacement: {
                type: 'string',
                description: 'The replacement text block.',
              },
              replace_all: {
                type: 'boolean',
                description: 'Set true to replace every occurrence (defaults to first/exact block).',
              },
            },
            required: ['path', 'target', 'replacement'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'write_file',
          description:
            'Create a new file or completely write an existing file with complete runnable content.',
          parameters: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: 'Relative or absolute file path to create/overwrite.',
              },
              content: {
                type: 'string',
                description: 'The complete file contents to write.',
              },
            },
            required: ['path', 'content'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'delete_file',
          description: 'Remove an obsolete file from the workspace safely.',
          parameters: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: 'Relative or workspace path of the file to delete.',
              },
            },
            required: ['path'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'list_directory',
          description: 'List files and subdirectories inside a directory.',
          parameters: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: 'Directory path to list (defaults to workspace root).',
              },
            },
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'glob',
          description: 'Find workspace files matching a glob pattern (e.g. "src/**/*.tsx", "*.json").',
          parameters: {
            type: 'object',
            properties: {
              pattern: {
                type: 'string',
                description: 'Glob pattern to match file paths against.',
              },
            },
            required: ['pattern'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'grep',
          description:
            'Search text or case-insensitive regex across workspace files, returning file:line matches.',
          parameters: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description: 'Text or regex pattern to search for.',
              },
              path: {
                type: 'string',
                description: 'Optional directory or file path to restrict search scope.',
              },
            },
            required: ['query'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'bash',
          description:
            'Execute shell commands in the workspace (e.g. npx tsc --noEmit, npm test, npm run build, git status).',
          parameters: {
            type: 'object',
            properties: {
              command: {
                type: 'string',
                description: 'Shell command string to run in workspace CWD.',
              },
            },
            required: ['command'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'todowrite',
          description:
            'Update the structured task plan checklist for multi-step engineering tasks so progress stays tracked.',
          parameters: {
            type: 'object',
            properties: {
              todos: {
                type: 'array',
                description: 'Ordered checklist items with content and status (pending, in_progress, completed).',
                items: {
                  type: 'object',
                  properties: {
                    content: { type: 'string', description: 'Short step description.' },
                    status: {
                      type: 'string',
                      description: 'One of: pending, in_progress, completed',
                    },
                  },
                },
              },
            },
            required: ['todos'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'verify_workspace',
          description:
            'Run automated syntax, JSON/JS/HTML/PHP/Python, and TypeScript verification checks across modified or workspace files.',
          parameters: {
            type: 'object',
            properties: {
              paths: {
                type: 'array',
                description: 'Optional list of relative or absolute file paths to check.',
                items: { type: 'string' },
              },
            },
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'spawn_agent',
          description:
            'Delegate a self-contained sub-task to a subagent that works in an ISOLATED worktree copy of the workspace. Its file changes are merged back when it finishes; you receive only its summary and the list of merged files (its full transcript stays out of your context). Use for independent side tasks (e.g. "write the tests for X", "draft the docs page"). Subagents cannot spawn further subagents.',
          parameters: {
            type: 'object',
            properties: {
              task: { type: 'string', description: 'Complete, self-contained task description for the subagent.' },
              role: { type: 'string', description: 'Optional specialist role for the subagent (e.g. coder, tester, documentation).' },
            },
            required: ['task'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'undo_last_step',
          description:
            'Revert the workspace to the snapshot taken immediately before the most recent mutating step (file writes/edits/deletes/shell changes). Use when the last step was a mistake. Each call undoes one step.',
          parameters: { type: 'object', properties: {}, required: [] },
        },
      },
      {
        type: 'function',
        function: {
          name: 'preview_start',
          description:
            'Start (or reuse) the local preview server for this workspace and return its URL. Use after building web files, before preview_console.',
          parameters: { type: 'object', properties: {}, required: [] },
        },
      },
      {
        type: 'function',
        function: {
          name: 'preview_console',
          description:
            'Read the browser console captured from the previewed page (log/warn/error, uncaught errors, unhandled rejections). After building web files you MUST call this and fix every error; a run with web changes cannot complete until a preview_console result reports 0 errors after the last edit.',
          parameters: { type: 'object', properties: {}, required: [] },
        },
      },
      {
        type: 'function',
        function: {
          name: 'preview_screenshot',
          description:
            'Capture a PNG screenshot of the previewed page as it renders, saved into the workspace (.monoagent/preview-screenshot.png). Use it to sanity-check layout after web builds.',
          parameters: { type: 'object', properties: {}, required: [] },
        },
      },
    ];
  }

  /**
   * Executes a tool call safely in the context of the workspace directory.
   */
  /**
   * .monoagentignore enforcement: a path the user has fenced off is refused
   * for every direct file tool, exactly like an out-of-workspace path.
   */
  private static assertNotIgnored(normWorkspace: string, absPath: string, isDir = false): void {
    const ignore = getAgentIgnore(normWorkspace);
    if (ignore.patternCount > 0 && ignore.isIgnoredWithAncestors(absPath, isDir)) {
      const rel = path.relative(normWorkspace, absPath).replace(/\\/g, '/');
      throw new Error(`Path is blocked by .monoagentignore: ${rel}`);
    }
  }

  public static async executeTool(
    workspaceDir: string,
    toolName: string,
    args: Record<string, any>,
    onOutputDelta?: (chunk: string) => void
  ): Promise<ToolExecutionResult> {
    const normWorkspace = path.normalize(workspaceDir);

    try {
      switch (toolName) {
        case 'write_file':
        case 'write_to_file':
        case 'create_file':
        case 'write': {
          const rawPath = this.resolvePathArg(args);
          if (!rawPath) throw new Error('Missing "path" argument for write_file');
          const absPath = resolveInsideWorkspace(normWorkspace, rawPath);
          this.assertNotIgnored(normWorkspace, absPath);
          const content = String(args.content ?? args.contents ?? args.text ?? args.code ?? '');

          const parentDir = path.dirname(absPath);
          if (!fs.existsSync(parentDir)) {
            fs.mkdirSync(parentDir, { recursive: true });
          }
          fs.writeFileSync(absPath, content, 'utf8');
          const bytes = Buffer.byteLength(content, 'utf8');
          const linesCount = content ? content.split(/\r?\n/).length : 0;
          const fmtNote = formatHook ? await formatHook(normWorkspace, absPath).catch(() => null) : null;
          return {
            toolName,
            success: true,
            output: `Wrote ${bytes} bytes (${linesCount} lines) to ${path.relative(normWorkspace, absPath).replace(/\\/g, '/')}${fmtNote ? `\n${fmtNote}` : ''}`,
            filesChanged: [absPath],
          };
        }

        case 'edit_file':
        case 'replace_file_content':
        case 'edit': {
          const rawPath = this.resolvePathArg(args);
          if (!rawPath) throw new Error('Missing "path" argument for edit_file');
          const absPath = resolveInsideWorkspace(normWorkspace, rawPath);
          this.assertNotIgnored(normWorkspace, absPath);
          if (!fs.existsSync(absPath)) throw new Error(`File not found: ${rawPath}`);

          const existing = fs.readFileSync(absPath, 'utf8');
          const target = args.target ?? args.old_string ?? args.oldString ?? args.oldText ?? args.search;
          const replacement =
            args.replacement ?? args.new_string ?? args.newString ?? args.newText ?? args.replace ?? '';
          const replaceAll = Boolean(args.replace_all ?? args.replaceAll ?? false);

          if (!target) throw new Error('Missing "target" argument for edit_file');

          const applied = replaceWithLineEndingTolerance(
            existing,
            String(target),
            String(replacement),
            replaceAll
          );
          if (!applied) {
            const firstLine = String(target).split(/\r?\n/)[0]?.trim() || '';
            const hintLineIdx = firstLine
              ? existing
                  .split(/\r?\n/)
                  .findIndex((l) => l.includes(firstLine.slice(0, 40)))
              : -1;
            const hintMsg =
              hintLineIdx >= 0
                ? ` Nearest line ~${hintLineIdx + 1}. Call read_file to inspect exact characters.`
                : ' Call read_file first to verify exact text.';
            throw new Error(
              `Target string not found in ${path.basename(absPath)}. Preview: "${String(target).slice(0, 70)}".${hintMsg}`
            );
          }

          fs.writeFileSync(absPath, applied.updated, 'utf8');
          const rel = path.relative(normWorkspace, absPath).replace(/\\/g, '/');
          const fmtNote = formatHook ? await formatHook(normWorkspace, absPath).catch(() => null) : null;
          return {
            toolName,
            success: true,
            output: `Edited ${rel} (${applied.count} replacement${applied.count === 1 ? '' : 's'})${fmtNote ? `\n${fmtNote}` : ''}`,
            filesChanged: [absPath],
          };
        }

        case 'delete_file':
        case 'remove_file': {
          const rawPath = this.resolvePathArg(args);
          if (!rawPath) throw new Error('Missing "path" argument for delete_file');
          const absPath = resolveInsideWorkspace(normWorkspace, rawPath);
          this.assertNotIgnored(normWorkspace, absPath);
          const rel = path.relative(normWorkspace, absPath);
          if (rel.startsWith('..') || path.isAbsolute(rel)) {
            throw new Error(`Refusing to delete outside workspace root: ${rawPath}`);
          }
          if (!fs.existsSync(absPath)) {
            return { toolName, success: true, output: `File already absent: ${rawPath}` };
          }
          fs.unlinkSync(absPath);
          return {
            toolName,
            success: true,
            output: `Deleted ${rel.replace(/\\/g, '/')}`,
          };
        }

        case 'read_file':
        case 'read':
        case 'cat': {
          const rawPath = this.resolvePathArg(args);
          if (!rawPath) throw new Error('Missing "path" argument for read_file');
          const absPath = resolveInsideWorkspace(normWorkspace, rawPath);
          this.assertNotIgnored(normWorkspace, absPath);
          if (!fs.existsSync(absPath)) throw new Error(`File not found: ${rawPath}`);
          const stat = fs.statSync(absPath);
          if (stat.isDirectory()) throw new Error(`"${rawPath}" is a directory; use list_directory instead.`);

          const rawContent = fs.readFileSync(absPath, 'utf8');
          const lines = rawContent.split(/\r?\n/);
          const startLine = Math.max(1, Number(args.start_line) || 1);
          const endLine = args.end_line ? Math.min(lines.length, Number(args.end_line)) : lines.length;
          const sliced = lines.slice(startLine - 1, endLine).join('\n').slice(0, 48000);
          const rel = path.relative(normWorkspace, absPath).replace(/\\/g, '/');

          return {
            toolName,
            success: true,
            output: `[File: ${rel} | Lines ${startLine}-${endLine} of ${lines.length}]\n${sliced}`,
          };
        }

        case 'bash':
        case 'run_command':
        case 'terminal': {
          const cmd = String(args.command || args.cmd || '').trim();
          if (!cmd) throw new Error('Missing "command" argument for bash');

          return await new Promise<ToolExecutionResult>((resolve) => {
            const child = spawn(cmd, {
              cwd: normWorkspace,
              shell: true,
              windowsHide: true,
            });

            let combined = '';
            let timedOut = false;

            const append = (buf: any) => {
              const text = buf ? buf.toString() : '';
              if (!text) return;
              if (combined.length < 24000) {
                combined += text;
              }
              onOutputDelta?.(text);
            };

            // Tool timeout: a shell command may never hang the run forever.
            // Default 90s; overridable via env (tests use a short window).
            const toolTimeoutMs = Number(process.env.MONOAGENT_TOOL_TIMEOUT_MS || 90_000);
            const timer = setTimeout(() => {
              timedOut = true;
              try {
                child.kill();
              } catch {}
            }, toolTimeoutMs);

            child.stdout?.on('data', append);
            child.stderr?.on('data', append);

            child.on('error', (err) => {
              clearTimeout(timer);
              resolve({
                toolName,
                success: false,
                output: `Command failed: ${err.message}`,
              });
            });

            child.on('close', (code) => {
              clearTimeout(timer);
              const trimmed = combined.trim().slice(0, 24000);
              if (timedOut) {
                resolve({
                  toolName,
                  success: false,
                  output: `Timed out after ${Math.round(toolTimeoutMs / 1000)}s.\n${trimmed}`,
                });
                return;
              }
              const ok = code === 0;
              resolve({
                toolName,
                success: ok,
                output: ok
                  ? trimmed || 'Command succeeded (exit 0).'
                  : `Exit code ${code ?? 1}:\n${trimmed || 'Command failed'}`,
              });
            });
          });
        }

        case 'list_directory':
        case 'list': {
          const rawPath = this.resolvePathArg(args);
          const targetDir = rawPath ? resolveInsideWorkspace(normWorkspace, rawPath) : normWorkspace;
          this.assertNotIgnored(normWorkspace, targetDir, true);
          if (!fs.existsSync(targetDir)) throw new Error(`Directory not found: ${rawPath}`);

          const agentIgnore = getAgentIgnore(normWorkspace);
          const entries = fs.readdirSync(targetDir, { withFileTypes: true });
          const sorted = entries
            .filter((e) => !IGNORED_DIRS.has(e.name))
            .filter((e) => !agentIgnore.isIgnored(path.join(targetDir, e.name), e.isDirectory()))
            .sort((a, b) => {
              if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
              return a.name.localeCompare(b.name);
            })
            .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));

          return {
            toolName,
            success: true,
            output: sorted.slice(0, 200).join('\n') || '(empty directory)',
          };
        }

        case 'glob': {
          const globIgnore = getAgentIgnore(normWorkspace);
          const pattern = String(args.pattern || '*').trim();
          const matcher =
            pattern === '*' || pattern === '**/*' ? null : globPatternToRegex(pattern);
          const matches: string[] = [];

          function walk(dir: string, depth: number) {
            if (depth > 8 || matches.length >= 160) return;
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            for (const e of entries) {
              if (IGNORED_DIRS.has(e.name)) continue;
              const full = path.join(dir, e.name);
              if (globIgnore.isIgnored(full, e.isDirectory())) continue;
              const rel = path.relative(normWorkspace, full).replace(/\\/g, '/');
              if (e.isDirectory()) {
                walk(full, depth + 1);
              } else if (!matcher || matcher.test(rel)) {
                matches.push(rel);
                if (matches.length >= 160) return;
              }
            }
          }

          try {
            walk(normWorkspace, 0);
          } catch {}
          return {
            toolName,
            success: true,
            output: matches.join('\n') || `No files matching "${pattern}".`,
          };
        }

        case 'grep': {
          const query = String(args.query || args.pattern || '').trim();
          if (!query) throw new Error('Missing "query" argument for grep');
          const scopeArg = this.resolvePathArg(args);
          const searchRoot = scopeArg ? resolveInsideWorkspace(normWorkspace, scopeArg) : normWorkspace;
          this.assertNotIgnored(normWorkspace, searchRoot, true);
          if (!fs.existsSync(searchRoot)) throw new Error(`Path not found: ${scopeArg}`);
          const grepIgnore = getAgentIgnore(normWorkspace);

          let regex: RegExp | null = null;
          try {
            regex = new RegExp(query, 'i');
          } catch {}

          const matches: string[] = [];

          const scanFile = (filePath: string) => {
            if (matches.length >= 80) return;
            try {
              const stat = fs.statSync(filePath);
              if (stat.size > 1.5 * 1024 * 1024) return;
              const content = fs.readFileSync(filePath, 'utf8');
              if (content.includes('\u0000')) return; // skip binary
              const lines = content.split(/\r?\n/);
              const rel = path.relative(normWorkspace, filePath).replace(/\\/g, '/');
              for (let i = 0; i < lines.length; i++) {
                const hit = regex
                  ? regex.test(lines[i])
                  : lines[i].toLowerCase().includes(query.toLowerCase());
                if (hit) {
                  matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 150)}`);
                  if (matches.length >= 80) return;
                }
              }
            } catch {}
          };

          function walkGrep(target: string, depth: number) {
            if (depth > 8 || matches.length >= 80) return;
            const st = fs.statSync(target);
            if (!st.isDirectory()) {
              scanFile(target);
              return;
            }
            const entries = fs.readdirSync(target, { withFileTypes: true });
            for (const e of entries) {
              if (IGNORED_DIRS.has(e.name)) continue;
              const full = path.join(target, e.name);
              if (grepIgnore.isIgnored(full, e.isDirectory())) continue;
              if (e.isDirectory()) {
                walkGrep(full, depth + 1);
              } else {
                scanFile(full);
              }
            }
          }

          try {
            walkGrep(searchRoot, 0);
          } catch {}
          return {
            toolName,
            success: true,
            output: matches.join('\n') || `No matches found for "${query}".`,
          };
        }

        case 'todowrite': {
          const rawTodos = Array.isArray(args.todos) ? args.todos : [];
          const steps = rawTodos.slice(0, 15).map((item: any, idx: number) => {
            const st = String(item?.status || 'pending');
            const normalizedStatus: 'pending' | 'in_progress' | 'completed' | 'failed' =
              st === 'in_progress' || st === 'completed' || st === 'failed' ? st : 'pending';
            return {
              id: `todo_${idx + 1}`,
              title: String(item?.content || item?.title || `Step ${idx + 1}`).slice(0, 140),
              specialist: 'orchestrator',
              status: normalizedStatus,
            };
          });
          return {
            toolName,
            success: true,
            output: `Updated checklist (${steps.length} step${steps.length === 1 ? '' : 's'}).`,
            taskSteps: steps,
          };
        }

        case 'spawn_agent': {
          if (!spawnAgentProvider) {
            return { toolName, success: false, output: 'Subagent spawning is unavailable in this context (no spawn provider registered).' };
          }
          const task = String(args.task || '').trim();
          if (!task) return { toolName, success: false, output: 'Error: spawn_agent requires a non-empty "task".' };
          const spawned = await spawnAgentProvider.spawn({
            workspaceDir: normWorkspace,
            task,
            role: args.role ? String(args.role) : undefined,
          });
          return {
            toolName,
            success: spawned.success,
            output: `[subagent ${spawned.success ? 'completed' : 'did not complete'}] ${spawned.summary}${
              spawned.filesChanged.length > 0
                ? `\nMerged into the workspace: ${spawned.filesChanged.join(', ')}`
                : '\nNo files were merged back.'
            }`,
            filesChanged: spawned.filesChanged,
          };
        }

        case 'undo_last_step': {
          if (!stepSnapshotProvider) {
            return { toolName, success: false, output: 'Step snapshots are unavailable in this context (no snapshot provider registered).' };
          }
          const key = path.resolve(normWorkspace);
          const stack = stepStacks.get(key) || [];
          const last = stack.pop();
          stepStacks.set(key, stack);
          if (!last) {
            return { toolName, success: false, output: 'No step snapshot available to undo.' };
          }
          const ok = await stepSnapshotProvider.revert(normWorkspace, last.id).catch(() => false);
          return {
            toolName,
            success: ok,
            output: ok
              ? `Reverted the workspace to the snapshot taken before: ${last.label}. Files created after that point were removed and edits rolled back.`
              : 'Snapshot revert failed — the workspace may be partially reverted; inspect the files before continuing.',
          };
        }

        case 'preview_start': {
          if (!previewToolsProvider) {
            return { toolName, success: false, output: 'Preview tools are unavailable in this context (no preview provider registered).' };
          }
          const started = await previewToolsProvider.start(normWorkspace);
          return { toolName, success: true, output: `Preview server running at ${started.url} — open it, then call preview_console to read the page console.` };
        }

        case 'preview_console': {
          if (!previewToolsProvider) {
            return { toolName, success: false, output: 'Preview tools are unavailable in this context (no preview provider registered).' };
          }
          const entries = await previewToolsProvider.console(normWorkspace);
          const errors = entries.filter((e) => e.level === 'error');
          const warnings = entries.filter((e) => e.level === 'warn');
          const lines = entries.slice(-60).map((e) => `[${e.level}] ${e.message}`);
          return {
            toolName,
            success: true,
            output: `${lines.length > 0 ? lines.join('\n') : '(no console output captured yet — the page may not have been loaded since the server started)'}\n[preview-console] errors=${errors.length} warnings=${warnings.length}`,
          };
        }

        case 'preview_screenshot': {
          if (!previewToolsProvider) {
            return { toolName, success: false, output: 'Preview tools are unavailable in this context (no preview provider registered).' };
          }
          const shot = await previewToolsProvider.screenshot(normWorkspace);
          if (!shot) {
            return { toolName, success: false, output: 'Screenshot unavailable (the app window/runtime could not capture the preview page).' };
          }
          return { toolName, success: true, output: `Screenshot captured (${shot.width}x${shot.height}) and saved to ${shot.path}.` };
        }

        case 'verify_workspace': {
          const rawPaths: string[] = Array.isArray(args.paths) ? args.paths : [];
          const absTargets = rawPaths.map((p) => resolveInsideWorkspace(normWorkspace, String(p)));
          for (const t of absTargets) this.assertNotIgnored(normWorkspace, t);
          const report = await runWorkspaceAutoVerify(
            normWorkspace,
            absTargets.length > 0 ? absTargets : undefined
          );
          return {
            toolName,
            success: report.ok,
            output: report.summary,
          };
        }

        default:
          return {
            toolName,
            success: false,
            output: `Unknown tool "${toolName}". Available: read_file, edit_file, write_file, delete_file, list_directory, glob, grep, bash, todowrite.`,
          };
      }
    } catch (err: any) {
      return {
        toolName,
        success: false,
        output: `Error executing ${toolName}: ${err.message}`,
      };
    }
  }
}
