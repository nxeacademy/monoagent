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
}
