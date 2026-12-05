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
  tabs: [
    { id: 'term_1', title: 'PowerShell', shell: 'powershell.exe' },
  ],
  activeTabId: 'term_1',
  availableShells: [
    { id: 'powershell', name: 'PowerShell', shell: 'powershell.exe' },
    { id: 'cmd', name: 'Command Prompt', shell: 'cmd.exe' },
  ],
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
        set({ availableShells: shells });
      }
    } catch (e) {
      // ignore
    }
  },

  createTab: async (cwd: string, shell = 'powershell.exe', customTitle?: string) => {
    const id = `term_${Date.now()}`;
    let title = customTitle;
    if (!title) {
      if (shell.includes('cmd')) title = 'CMD';
      else if (shell.includes('bash')) title = 'Git Bash';
      else title = 'PowerShell';
    }

    await window.monoagent.pty.create(id, cwd, shell);

    set((state) => ({
      tabs: [...state.tabs, { id, title: title!, shell }],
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
