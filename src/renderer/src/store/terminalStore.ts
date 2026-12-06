import { create } from 'zustand';

export interface TerminalTab {
  id: string;
  title: string;
  shell: string;
}

export interface ShellProfile {
  id: string;
  name: string;
  shell: string;
}

interface TerminalState {
  tabs: TerminalTab[];
  activeTabId: string;
  availableShells: ShellProfile[];
  fontSize: number;
  previewUrl: string;
  devServerRunning: boolean;

  setPreviewUrl: (url: string) => void;
  setDevServerRunning: (running: boolean) => void;
  setFontSize: (size: number) => void;
  loadShells: () => Promise<void>;
  createTab: (cwd: string, shell?: string, customTitle?: string) => Promise<string>;
  setActiveTabId: (id: string) => void;
  closeTab: (id: string) => void;
  sendInputToActiveTab: (input: string) => void;
  clearActiveTab: () => void;
  interruptActiveTab: () => void;
}

export const useTerminalStore = create<TerminalState>((set, get) => ({
  // The seeded tab must NOT hardcode a platform shell: on Linux a
  // 'powershell.exe' tab is wrong (title and spawn request both). Empty
  // shell = platform default; loadShells() adopts the real first shell
  // (name + path) into the untouched seed tab once main reports it.
  tabs: [
    { id: 'term_1', title: 'Terminal', shell: '' },
  ],
  activeTabId: 'term_1',
  availableShells: [],
  fontSize: 12,
  previewUrl: 'http://127.0.0.1:3000',
  devServerRunning: false,

  setPreviewUrl: (url) => set({ previewUrl: url }),
  setDevServerRunning: (running) => set({ devServerRunning: running }),

  setFontSize: (size) => {
    const clamped = Math.max(10, Math.min(20, size));
    set({ fontSize: clamped });
  },

  loadShells: async () => {
    try {
      const shells = await window.monoagent.pty.getShells();
      if (shells && shells.length > 0) {
        set((state) => ({
          availableShells: shells,
          // Adopt the real default shell into any tab still on the neutral
          // placeholder (empty shell), so the first tab is titled/spawned
          // with an actually available shell on every platform.
          tabs: state.tabs.map((t) =>
            t.shell === '' ? { ...t, shell: shells[0].shell, title: shells[0].name } : t
          ),
        }));
      }
    } catch (e) {
      // ignore
    }
  },

  createTab: async (cwd: string, shell?: string, customTitle?: string) => {
    const id = `term_${Date.now()}`;
    // Default shell comes from the platform list reported by the main
    // process (PowerShell first on Windows; bash/zsh elsewhere) instead of a
    // hardcoded powershell.exe, which does not exist off Windows.
    const shells = get().availableShells;
    const entry = shell
      ? shells.find((s) => s.shell === shell)
      : shells[0];
    const resolvedShell = shell || entry?.shell;
    let title = customTitle;
    if (!title) {
      if (entry?.name) title = entry.name;
      else if (resolvedShell?.includes('cmd')) title = 'CMD';
      else if (resolvedShell?.includes('bash')) title = 'Bash';
      else if (resolvedShell?.includes('zsh')) title = 'Zsh';
      else title = 'Terminal';
    }

    await window.monoagent.pty.create(id, cwd, resolvedShell);

    set((state) => ({
      tabs: [...state.tabs, { id, title: title!, shell: resolvedShell || '' }],
      activeTabId: id,
    }));

    return id;
  },

  setActiveTabId: (id) => set({ activeTabId: id }),

  closeTab: (id) => {
    window.monoagent.pty.kill(id);
    set((state) => {
      const remaining = state.tabs.filter((t) => t.id !== id);
      let nextActive = state.activeTabId;
      if (state.activeTabId === id && remaining.length > 0) {
        nextActive = remaining[0].id;
      }
      return { tabs: remaining, activeTabId: nextActive };
    });
  },

  sendInputToActiveTab: (input: string) => {
    const activeId = get().activeTabId;
    if (activeId) {
      window.monoagent.pty.write(activeId, input);
    }
  },

  clearActiveTab: () => {
    const activeId = get().activeTabId;
    if (activeId) {
      // Send clear sequence or cls for Windows
      window.monoagent.pty.write(activeId, '\x0c');
    }
  },

  interruptActiveTab: () => {
    const activeId = get().activeTabId;
    if (activeId) {
      // Send SIGINT Ctrl+C
      window.monoagent.pty.write(activeId, '\x03');
    }
  },
}));
