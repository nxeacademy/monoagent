import * as fs from 'fs';
import * as path from 'path';

export interface PluginManifest {
  name: string;
  version?: string;
  description?: string;
  hooks?: Array<{ event: string; command: string }>;
  mcpServers?: Array<{ name: string; command: string; args: string[] }>;
  commands?: string[];
}

export interface InstalledPlugin {
  id: string;
  dir: string;
  manifest: PluginManifest;
  enabled: boolean;
}

/**
 * Plugin system (feature 41): plugins live in <workspace>/.monoagent/plugins/<id>/
 * with a plugin.json manifest. Enabling a plugin merges its hooks and MCP
 * servers into the live configs (done by the coordinator in main.ts).
 */
export class PluginsService {
  private workspaceRoot = '';

  public setWorkspace(root: string): void {
    this.workspaceRoot = root;
  }

  private pluginsDir(): string {
    return path.join(this.workspaceRoot, '.monoagent', 'plugins');
  }

  private stateFile(): string {
    return path.join(this.workspaceRoot, '.monoagent', 'plugins-state.json');
  }

  private readState(): Record<string, boolean> {
    try {
      if (fs.existsSync(this.stateFile())) return JSON.parse(fs.readFileSync(this.stateFile(), 'utf-8'));
    } catch {}
    return {};
  }

  private writeState(state: Record<string, boolean>): void {
    try {
      const dir = path.dirname(this.stateFile());
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.stateFile(), JSON.stringify(state, null, 2), 'utf-8');
    } catch {}
  }

  public list(): InstalledPlugin[] {
    const out: InstalledPlugin[] = [];
    try {
      const dir = this.pluginsDir();
      if (!fs.existsSync(dir)) return out;
      const state = this.readState();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const manifestPath = path.join(dir, entry.name, 'plugin.json');
        if (!fs.existsSync(manifestPath)) continue;
        try {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as PluginManifest;
          out.push({
            id: entry.name,
            dir: path.join(dir, entry.name),
            manifest,
            enabled: state[entry.name] !== false,
          });
        } catch {}
      }
    } catch {}
    return out;
  }

  /** Install by copying a plugin folder (containing plugin.json) into .monoagent/plugins/<name>. */
  public installFromFolder(sourceDir: string): InstalledPlugin[] {
    const manifestPath = path.join(sourceDir, 'plugin.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`No plugin.json found in ${sourceDir}`);
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as PluginManifest;
    const id = (manifest.name || path.basename(sourceDir)).toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
    const dest = path.join(this.pluginsDir(), id);
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
      if (entry.isFile()) fs.copyFileSync(path.join(sourceDir, entry.name), path.join(dest, entry.name));
    }
    return this.list();
  }

  public setEnabled(id: string, enabled: boolean): InstalledPlugin[] {
    const state = this.readState();
    state[id] = enabled;
    this.writeState(state);
    return this.list();
  }

  // ------------------------------------------------------------ Hub blocks
  // Best-agent #16: a "block" is ONE portable file (.monoagent-block.json)
  // carrying a single shareable unit — a skill, a rule, or a prompt — that
  // can be imported into any workspace and exported back out.

  public buildBlock(input: {
    blockType: string;
    name: string;
    description?: string;
    content: string;
  }): { json?: string; error?: string } {
    const validated = validateBlock(input);
    if ('error' in validated) return { error: validated.error };
    return { json: JSON.stringify(validated.block, null, 2) };
  }

  public importBlock(jsonText: string): { installedAs?: string; id?: string; plugins?: InstalledPlugin[]; error?: string } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return { error: 'Block file is not valid JSON.' };
    }
    const validated = validateBlock(parsed as Record<string, unknown>);
    if ('error' in validated) return { error: validated.error };
    const block = validated.block;
    const slug = block.name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug) return { error: 'Block name does not produce a usable id.' };

    if (block.blockType === 'rule') {
      // Rules land in the project constitution file's Learnings section.
      const mdPath = path.join(this.workspaceRoot, 'MONOAGENT.md');
      let existing = '';
      try {
        existing = fs.readFileSync(mdPath, 'utf8');
      } catch {}
      const entry = `- ${block.content}`;
      const updated = /##\s*Learnings/i.test(existing)
        ? existing.replace(/(##\s*Learnings[^\n]*\n)/i, `$1${entry}\n`)
        : `${existing.trimEnd()}${existing.trim() ? '\n\n' : ''}## Learnings\n\n${entry}\n`;
      fs.writeFileSync(mdPath, updated, 'utf8');
      return { installedAs: 'rule', id: slug, plugins: this.list() };
    }

    // Skills and prompts install as plugins carrying their content.
    const dest = path.join(this.pluginsDir(), slug);
    fs.mkdirSync(dest, { recursive: true });
    const manifest: PluginManifest = {
      name: block.name,
      version: '1.0.0',
      description: `[block:${block.blockType}] ${block.description || ''}`.trim(),
      commands: [slug],
    };
    fs.writeFileSync(path.join(dest, 'plugin.json'), JSON.stringify(manifest, null, 2), 'utf8');
    fs.writeFileSync(path.join(dest, 'block-content.md'), block.content, 'utf8');
    return { installedAs: 'plugin', id: slug, plugins: this.list() };
  }
}

export interface MonoAgentBlock {
  kind: 'monoagent-block';
  version: 1;
  blockType: 'skill' | 'rule' | 'prompt';
  name: string;
  description: string;
  content: string;
}

export function validateBlock(input: Record<string, unknown>): { block: MonoAgentBlock } | { error: string } {
  if (!input || typeof input !== 'object') return { error: 'Block must be a JSON object.' };
  // Export path passes no kind/version; import requires them.
  if ('kind' in input && input.kind !== 'monoagent-block') {
    return { error: `Not a MonoAgent block (kind=${String(input.kind)}).` };
  }
  if ('version' in input && input.version !== 1) {
    return { error: `Unsupported block version ${String(input.version)}.` };
  }
  const blockType = String((input as any).blockType || '');
  if (!['skill', 'rule', 'prompt'].includes(blockType)) {
    return { error: `blockType must be skill | rule | prompt (got "${blockType}").` };
  }
  const name = String((input as any).name || '').trim();
  if (!name || name.length > 80) return { error: 'Block needs a name (1-80 chars).' };
  const content = String((input as any).content || '').trim();
  if (!content) return { error: 'Block content is empty.' };
  if (content.length > 20_000) return { error: 'Block content exceeds 20,000 chars.' };
  return {
    block: {
      kind: 'monoagent-block',
      version: 1,
      blockType: blockType as MonoAgentBlock['blockType'],
      name,
      description: String((input as any).description || '').slice(0, 300),
      content,
    },
  };
}
