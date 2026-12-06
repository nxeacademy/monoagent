import * as fs from 'fs';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { FileNode } from '../../shared/types';
import { resolveInsideWorkspace, isPathInsideWorkspace } from './path-jail';

const rawExecAsync = promisify(exec);
const execAsync = (cmd: string) => rawExecAsync(cmd, { windowsHide: true });

export class FsService {
  private activeWorkspaceRoot: string | null = null;
  private watcher: fs.FSWatcher | null = null;
  private parcelUnsubscribe: (() => Promise<void>) | null = null;
  private changeCallback: ((data: { eventType: string; filename: string }) => void) | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;

  public onFileChange(cb: (data: { eventType: string; filename: string }) => void) {
    this.changeCallback = cb;
  }

  public setWorkspaceRoot(root: string) {
    if (!root) return;
    this.activeWorkspaceRoot = path.normalize(path.resolve(root));
    this.startWatching(root);
  }

  public getWorkspaceRoot(): string | null {
    return this.activeWorkspaceRoot;
  }

  public startWatching(rootPath: string) {
    this.stopWatching();

    const resolved = path.resolve(rootPath);
    if (!fs.existsSync(resolved)) return;

    const emit = (eventType: string, filename: string) => {
      const cleanName = filename ? String(filename).replace(/\\/g, '/') : '';
      if (
        cleanName.includes('node_modules') ||
        cleanName.includes('.git/') ||
        cleanName.includes('.git\\') ||
        cleanName === '.git' ||
        cleanName.includes('dist/') ||
        cleanName.includes('.monoagent')
      ) {
        return;
      }
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.changeCallback?.({ eventType, filename: cleanName });
      }, 120);
    };

    // Native watcher first (@parcel/watcher — native prebuilds, reliable recursive
    // watching on Windows); fall back to fs.watch when unavailable.
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const parcel = require('@parcel/watcher');
      parcel
        .subscribe(
          resolved,
          (err: Error | null, events: Array<{ path: string; type: string }>) => {
            if (err || !Array.isArray(events)) return;
            for (const e of events) {
              emit(e.type === 'delete' ? 'rename' : 'change', path.relative(resolved, e.path));
            }
          },
          { ignore: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/.monoagent/**'] }
        )
        .then((sub: { unsubscribe: () => Promise<void> }) => {
          this.parcelUnsubscribe = () => sub.unsubscribe();
        })
        .catch(() => this.startFsWatch(resolved, emit));
      return;
    } catch {
      this.startFsWatch(resolved, emit);
    }
  }

  private startFsWatch(resolved: string, emit: (eventType: string, filename: string) => void) {
    try {
      this.watcher = fs.watch(resolved, { recursive: true }, (eventType, filename) => {
        emit(eventType, filename ? String(filename) : '');
      });
    } catch (err) {
      console.error('[FsService startWatching error]:', err);
    }
  }

  public stopWatching() {
    if (this.parcelUnsubscribe) {
      const unsub = this.parcelUnsubscribe;
      this.parcelUnsubscribe = null;
      unsub().catch(() => {});
    }
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {}
      this.watcher = null;
    }
  }

  /**
   * Jail for MUTATING operations (Finding E-1). The old verifyPathContainment
   * computed checks but never enforced anything. Writes, deletes and renames
   * are now hard-contained in the active workspace root (lexical + symlink
   * resolution via path-jail) whenever a root is set. Reads stay permissive:
   * they serve the user's own file picker / explorer navigation in the
   * trusted renderer and return content only to that same UI.
   */
  private jailMutation(targetPath: string): string {
    const resolved = path.normalize(path.resolve(targetPath));
    if (!this.activeWorkspaceRoot) return resolved;
    return resolveInsideWorkspace(this.activeWorkspaceRoot, resolved);
  }

  private verifyPathContainment(targetPath: string) {
    const resolved = path.normalize(path.resolve(targetPath));
    if (!this.activeWorkspaceRoot) {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        this.activeWorkspaceRoot = resolved;
      }
      return;
    }
    // Keep case-insensitive check on Windows without corrupting activeWorkspaceRoot
    const normRoot = this.activeWorkspaceRoot.toLowerCase();
    const normTarget = resolved.toLowerCase();
    if (!normTarget.startsWith(normRoot)) {
      // Allow reading/writing explicitly selected external project paths without mutating root to a file
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        // Leave explicit setWorkspaceRoot in charge of workspace root changes
      }
    }
  }

  public readDirectory(dirPath: string, maxDepth: number = 8, currentDepth: number = 0): FileNode[] {
    const resolved = path.resolve(dirPath);
    this.verifyPathContainment(resolved);

    if (!fs.existsSync(resolved)) return [];

    try {
      const entries = fs.readdirSync(resolved, { withFileTypes: true });
      const nodes: FileNode[] = [];

      for (const entry of entries) {
        // Skip heavy directories
        if (['node_modules', '.git', 'dist', '.cache', '.turbo', '.monoagent'].includes(entry.name)) {
          continue;
        }

        const fullPath = path.join(resolved, entry.name);
        const isDir = entry.isDirectory();

        let children: FileNode[] | undefined;
        if (isDir && currentDepth < maxDepth) {
          children = this.readDirectory(fullPath, maxDepth, currentDepth + 1);
        }

        nodes.push({
          name: entry.name,
          path: fullPath,
          isDirectory: isDir,
          children,
          extension: isDir ? undefined : path.extname(entry.name),
        });
      }

      // Sort: folders first, then alphabetical
      return nodes.sort((a, b) => {
        if (a.isDirectory && !b.isDirectory) return -1;
        if (!a.isDirectory && b.isDirectory) return 1;
        return a.name.localeCompare(b.name);
      });
    } catch (err) {
      console.error('[FsService readDirectory error]:', err);
      return [];
    }
  }

  public readFile(filePath: string): string {
    const resolved = path.resolve(filePath);
    this.verifyPathContainment(resolved);
    return fs.readFileSync(resolved, 'utf-8');
  }

  public readImage(filePath: string): { dataUrl: string; size: number; ext: string; fileName: string } {
    const resolved = path.resolve(filePath);
    this.verifyPathContainment(resolved);
    const ext = path.extname(resolved).toLowerCase();
    let mime = 'image/png';
    if (ext === '.ico') mime = 'image/x-icon';
    else if (ext === '.jpg' || ext === '.jpeg') mime = 'image/jpeg';
    else if (ext === '.svg') mime = 'image/svg+xml';
    else if (ext === '.gif') mime = 'image/gif';
    else if (ext === '.webp') mime = 'image/webp';
    else if (ext === '.bmp') mime = 'image/bmp';
    else if (ext === '.avif') mime = 'image/avif';

    const stat = fs.statSync(resolved);
    const buf = fs.readFileSync(resolved);
    const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    return {
      dataUrl,
      size: stat.size,
      ext: ext.replace(/^\./, '').toUpperCase(),
      fileName: path.basename(resolved),
    };
  }

  public writeFile(filePath: string, content: string): boolean {
    const resolved = this.jailMutation(filePath);
    const dir = path.dirname(resolved);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(resolved, content, 'utf-8');
    return true;
  }

  public deleteFile(filePath: string): boolean {
    const resolved = this.jailMutation(filePath);
    if (resolved === this.activeWorkspaceRoot) {
      throw new Error('Refusing to delete the workspace root itself.');
    }
    if (fs.existsSync(resolved)) {
      const stat = fs.statSync(resolved);
      if (stat.isDirectory()) {
        fs.rmSync(resolved, { recursive: true, force: true });
      } else {
        fs.unlinkSync(resolved);
      }
      return true;
    }
    return false;
  }

  public renamePath(oldPath: string, newPath: string): boolean {
    const src = this.jailMutation(oldPath);
    const dest = this.jailMutation(newPath);
    if (!fs.existsSync(src)) return false;
    const destDir = path.dirname(dest);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    fs.renameSync(src, dest);
    return true;
  }

  public saveAttachment(
    projectPath: string,
    fileName: string,
    dataUrl: string
  ): { filePath: string; relativePath: string } {
    const baseDir = projectPath || this.activeWorkspaceRoot || process.cwd();
    const attachmentsDir = path.join(baseDir, '.monoagent', 'images');
    if (!fs.existsSync(attachmentsDir)) {
      fs.mkdirSync(attachmentsDir, { recursive: true });
    }

    const extMatch = dataUrl.match(/^data:image\/([a-zA-Z0-9]+);base64,/);
    const ext = extMatch ? `.${extMatch[1]}` : path.extname(fileName) || '.png';
    const baseNameWithoutExt = path.basename(fileName, path.extname(fileName)).replace(/[^a-zA-Z0-9_-]/g, '_');
    const cleanFileName = `${Date.now()}_${baseNameWithoutExt}${ext}`;
    const filePath = path.join(attachmentsDir, cleanFileName);
    if (!isPathInsideWorkspace(baseDir, filePath)) {
      throw new Error('Refusing to save attachment outside the workspace.');
    }

    const match = dataUrl.match(/^data:[A-Za-z-+\/]+;base64,(.+)$/);
    const base64Str = match ? match[1] : dataUrl;
    const buffer = Buffer.from(base64Str, 'base64');
    fs.writeFileSync(filePath, buffer);

    const relPath = path.relative(baseDir, filePath).replace(/\\/g, '/');
    return {
      filePath,
      relativePath: relPath,
    };
  }

  public async exportZip(projectPath: string, targetZipPath?: string): Promise<{ success: boolean; zipPath: string }> {
    const normDir = path.normalize(projectPath);
    const projectName = path.basename(normDir) || 'project';
    const dest = targetZipPath || path.join(path.dirname(normDir), `${projectName}_export_${Date.now()}.zip`);

    const cmd = `powershell -Command "Compress-Archive -Path '${normDir}\\*' -DestinationPath '${dest}' -Force"`;
    await execAsync(cmd);
    return { success: true, zipPath: dest };
  }

  public readWorkspaceRules(projectPath: string): string {
    if (!projectPath || !fs.existsSync(projectPath)) return '';
    // MONOAGENT.md memory hierarchy (feature 36): user-level + project + nested,
    // AGENTS.md-compatible; plus path-scoped rules (feature 37) from .monoagent/rules/.
    const parts: string[] = [];
    const addFile = (file: string, label: string, cap = 3000) => {
      try {
        if (fs.existsSync(file)) {
          const content = fs.readFileSync(file, 'utf-8').trim();
          if (content) parts.push(`[${label}]\n${content.slice(0, cap)}`);
        }
      } catch {}
    };
    try {
      const home = process.env.HOME || process.env.USERPROFILE || '';
      if (home) addFile(path.join(home, '.monoagent', 'MONOAGENT.md'), 'USER RULES FROM ~/.monoagent/MONOAGENT.md', 1500);
    } catch {}
    addFile(path.join(projectPath, 'MONOAGENT.md'), 'WORKSPACE RULES FROM MONOAGENT.md');
    addFile(path.join(projectPath, 'AGENTS.md'), 'WORKSPACE RULES FROM AGENTS.md');
    addFile(path.join(projectPath, '.monoagent', 'rules.md'), 'WORKSPACE RULES FROM .monoagent/rules.md');
    addFile(path.join(projectPath, '.cursorrules'), 'WORKSPACE RULES FROM .cursorrules', 1500);
    addFile(path.join(projectPath, 'CLAUDE.md'), 'WORKSPACE RULES FROM CLAUDE.md', 1500);
    // Path-scoped rules: .monoagent/rules/<scope>.md — included with their scope header.
    try {
      const rulesDir = path.join(projectPath, '.monoagent', 'rules');
      if (fs.existsSync(rulesDir)) {
        for (const name of fs.readdirSync(rulesDir).filter((f) => f.endsWith('.md')).slice(0, 12)) {
          addFile(path.join(rulesDir, name), `PATH-SCOPED RULES (${name.replace(/\.md$/, '')})`, 1200);
        }
      }
    } catch {}
    return parts.join('\n\n').slice(0, 9000);
  }
}

