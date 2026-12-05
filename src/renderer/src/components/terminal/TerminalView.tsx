import React, { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { useWorkspaceStore } from '../../store/workspaceStore';

interface TerminalViewProps {
  id: string;
  shell: string;
  isActive: boolean;
  fontSize: number;
}

export const TerminalView: React.FC<TerminalViewProps> = ({ id, shell, isActive, fontSize }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const initializedRef = useRef(false);
  const lastSyncedPathRef = useRef<string | null>(null);
  const { activeProject, setTerminalErrorAlert } = useWorkspaceStore();

  // Auto-sync terminal working directory whenever active project changes
  useEffect(() => {
    if (activeProject?.path && activeProject.path !== lastSyncedPathRef.current) {
      lastSyncedPathRef.current = activeProject.path;
      if (initializedRef.current) {
        const lowerShell = (shell || '').toLowerCase();
        const isCmd = lowerShell.includes('cmd');
        if (isCmd) {
          window.monoagent.pty.write(id, `cd /d "${activeProject.path}" & cls\r`);
        } else {
          window.monoagent.pty.write(id, `Set-Location -LiteralPath "${activeProject.path}"; Clear-Host\r`);
        }
      }
    }
  }, [activeProject?.path, id, shell]);

  useEffect(() => {
    if (!containerRef.current) return;

    if (!termRef.current) {
      // 1. Initialize xterm instance
      const term = new Terminal({
        theme: {
          background: '#070b14',
          foreground: '#f1f5f9',
          cursor: '#06b6d4',
          cursorAccent: '#070b14',
          selectionBackground: '#1e293b',
          selectionForeground: '#ffffff',
          black: '#0f172a',
          red: '#f87171',
          green: '#34d399',
          yellow: '#fbbf24',
          blue: '#60a5fa',
          magenta: '#c084fc',
          cyan: '#22d3ee',
          white: '#f8fafc',
          brightBlack: '#334155',
          brightRed: '#ef4444',
          brightGreen: '#10b981',
          brightYellow: '#f59e0b',
          brightBlue: '#3b82f6',
          brightMagenta: '#a855f7',
          brightCyan: '#06b6d4',
          brightWhite: '#ffffff',
        },
        fontFamily: "'Fira Code', 'Cascadia Code', Consolas, monospace",
        fontSize: fontSize,
        lineHeight: 1.3,
        cursorBlink: true,
        cursorStyle: 'block',
        allowTransparency: true,
        scrollback: 5000,
      });

      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.open(containerRef.current);

      termRef.current = term;
      fitAddonRef.current = fitAddon;

      // 2. Spawn PTY process if not spawned yet
      if (!initializedRef.current) {
        const cwd = activeProject?.path || '';
        window.monoagent.pty.create(id, cwd, shell);
        initializedRef.current = true;
      }

      // 3. User Keystroke forwarding
      term.onData((data) => {
        window.monoagent.pty.write(id, data);
      });

      // 4. Fit initially
      setTimeout(() => {
        try {
          fitAddon.fit();
          window.monoagent.pty.resize(id, term.cols, term.rows);
        } catch {}
      }, 50);
    }

    // 5. Listen to incoming PTY data & Sentinel Error Watchdog
    const unsubscribe = window.monoagent.pty.onData((payload: { id: string; data: string }) => {
      if (payload.id === id && termRef.current) {
        termRef.current.write(payload.data);

        // Sentinel Error Detector for 1-Click Auto-Fix
        const cleanText = payload.data.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, ''); // strip ANSI codes
        if (
          cleanText.length > 10 &&
          (/(?:syntaxerror|referenceerror|typeerror|failed to compile|cannot find module|npm err!|error TS\d+:)/i.test(
            cleanText
          ) ||
            cleanText.includes('UnhandledPromiseRejection') ||
            cleanText.includes('ENOENT: no such file or directory'))
        ) {
          const firstLine = cleanText.split('\n').find((l) => l.trim().length > 5) || cleanText;
          setTerminalErrorAlert(firstLine.trim().slice(0, 100));
        }
      }
    });

    // 6. Resize Observer for auto-refit on layout/panel changes
    const resizeObserver = new ResizeObserver(() => {
      if (containerRef.current && fitAddonRef.current && termRef.current) {
        try {
          fitAddonRef.current.fit();
          window.monoagent.pty.resize(id, termRef.current.cols, termRef.current.rows);
        } catch {}
      }
    });

    resizeObserver.observe(containerRef.current);

    return () => {
      unsubscribe();
      resizeObserver.disconnect();
    };
  }, [id, shell]);

  // Handle active state changes & focus
  useEffect(() => {
    if (isActive && termRef.current && fitAddonRef.current) {
      setTimeout(() => {
        try {
          fitAddonRef.current?.fit();
          if (termRef.current) {
            window.monoagent.pty.resize(id, termRef.current.cols, termRef.current.rows);
            termRef.current.focus();
          }
        } catch {}
      }, 30);
    }
  }, [isActive]);

  // Handle font size updates
  useEffect(() => {
    if (termRef.current && fitAddonRef.current) {
      termRef.current.options.fontSize = fontSize;
      try {
        fitAddonRef.current.fit();
        window.monoagent.pty.resize(id, termRef.current.cols, termRef.current.rows);
      } catch {}
    }
  }, [fontSize]);

  // Auto-sync terminal working directory when project is opened or switched
  const lastSyncedDirRef = useRef<string | null>(null);

  const syncToProject = (targetPath: string) => {
    if (!targetPath) return;
    const lowerShell = (shell || '').toLowerCase();
    const isCmd = lowerShell.includes('cmd');
    const isPowerShell = lowerShell.includes('powershell') || lowerShell.includes('pwsh') || (!lowerShell.includes('cmd') && !lowerShell.includes('bash'));

    if (isPowerShell) {
      window.monoagent.pty.write(id, `Set-Location -LiteralPath "${targetPath}"; Clear-Host\r`);
    } else if (isCmd) {
      window.monoagent.pty.write(id, `cd /d "${targetPath}" & cls\r`);
    } else {
      const unixPath = targetPath.replace(/\\/g, '/');
      window.monoagent.pty.write(id, `cd "${unixPath}" && clear\r`);
    }
  };

  useEffect(() => {
    if (activeProject?.path) {
      if (lastSyncedDirRef.current !== activeProject.path) {
        const isFirstSync = lastSyncedDirRef.current === null;
        lastSyncedDirRef.current = activeProject.path;

        if (isFirstSync) {
          // On initial mount, allow PowerShell prompt to initialize before sending navigation command
          const t1 = setTimeout(() => syncToProject(activeProject.path), 750);
          const t2 = setTimeout(() => syncToProject(activeProject.path), 1800);
          return () => {
            clearTimeout(t1);
            clearTimeout(t2);
          };
        } else {
          // Responsive instant navigation on project switch
          const timer = setTimeout(() => syncToProject(activeProject.path), 100);
          return () => clearTimeout(timer);
        }
      }
    }
  }, [activeProject?.path, id, shell]);

  // Cleanup on unmount (when tab is closed)
  useEffect(() => {
    return () => {
      if (termRef.current) {
        termRef.current.dispose();
        termRef.current = null;
      }
    };
  }, []);

  return <div ref={containerRef} className="w-full h-full overflow-hidden" />;
};

