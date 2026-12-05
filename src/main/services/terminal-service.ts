import * as pty from 'node-pty';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';

export class TerminalService extends EventEmitter {
  private terminals: Map<string, pty.IPty> = new Map();
  private activeWorkspaceRoot: string = '';

  constructor() {
    super();
  }

  public setWorkspaceRoot(root: string) {
    if (root && fs.existsSync(root)) {
      this.activeWorkspaceRoot = root;
      // Instantly sync all open terminals to the new workspace directory
      for (const [, term] of this.terminals.entries()) {
        try {
          if (process.platform === 'win32') {
            term.write(`Set-Location -LiteralPath "${root}"; Clear-Host\r`);
          } else {
            term.write(`cd "${root}" && clear\r`);
          }
        } catch {}
      }
    }
  }

  public getAvailableShells(): { id: string; name: string; shell: string }[] {
    const list: { id: string; name: string; shell: string }[] = [];
    if (process.platform === 'win32') {
      list.push({ id: 'powershell', name: 'PowerShell', shell: 'powershell.exe' });
      list.push({ id: 'cmd', name: 'Command Prompt', shell: 'cmd.exe' });
      const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe';
      if (fs.existsSync(gitBash)) {
        list.push({ id: 'gitbash', name: 'Git Bash', shell: gitBash });
      }
    } else {
      list.push({ id: 'bash', name: 'Bash', shell: '/bin/bash' });
      list.push({ id: 'zsh', name: 'Zsh', shell: '/bin/zsh' });
    }
    return list;
  }

  public createTerminal(id: string, cwd: string, shell?: string): boolean {
    if (this.terminals.has(id)) {
      return true;
    }

    let defaultShell = shell || (process.platform === 'win32' ? 'powershell.exe' : 'bash');

    // Resolve shell aliases if needed
    if (process.platform === 'win32') {
      if (shell === 'gitbash' || shell === 'bash') {
        const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe';
        if (fs.existsSync(gitBash)) defaultShell = gitBash;
        else defaultShell = 'powershell.exe';
      }
    }

    const effectiveCwd = cwd || this.activeWorkspaceRoot || process.cwd() || process.env.USERPROFILE || 'C:\\';

    // Enrich PATH so that node, npm, npx are always found
    const extraPaths = [
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'nodejs'),
      path.join(process.env.USERPROFILE || '', '.local', 'bin'),
      path.join(process.env.APPDATA || '', 'npm'),
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps'),
      'C:\\Program Files\\nodejs',
      'C:\\Program Files (x86)\\nodejs',
    ];
    const currentPath = process.env.PATH || '';
    const mergedPath = Array.from(new Set([...extraPaths, ...currentPath.split(';')]))
      .filter((p) => p && fs.existsSync(p))
      .join(';');

    const shellArgs = (process.platform === 'win32' && defaultShell.toLowerCase().includes('powershell'))
      ? ['-NoLogo', '-ExecutionPolicy', 'Bypass']
      : [];

    try {
      const ptyProcess = pty.spawn(defaultShell, shellArgs, {
        name: 'xterm-256color',
        cols: 100,
        rows: 28,
        cwd: effectiveCwd,
        env: {
          ...process.env,
          PATH: mergedPath,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
        } as Record<string, string>,
      });

      ptyProcess.onData((data: string) => {
        this.emit('data', { id, data });
      });

      ptyProcess.onExit(() => {
        this.terminals.delete(id);
        this.emit('exit', { id });
      });

      this.terminals.set(id, ptyProcess);
      return true;
    } catch (err) {
      console.error('[TerminalService Error]:', err);
      return false;
    }
  }

  public write(id: string, data: string) {
    const term = this.terminals.get(id);
    if (term) {
      term.write(data);
    }
  }

  public resize(id: string, cols: number, rows: number) {
    const term = this.terminals.get(id);
    if (term) {
      try {
        term.resize(cols, rows);
      } catch (e) {
        // ignore resize errors on closing
      }
    }
  }

  public kill(id: string) {
    const term = this.terminals.get(id);
    if (term) {
      term.kill();
      this.terminals.delete(id);
    }
  }

  public killAll() {
    for (const [id, term] of this.terminals.entries()) {
      try {
        term.kill();
      } catch {}
    }
    this.terminals.clear();
  }
}
