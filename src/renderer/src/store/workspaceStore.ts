import { create } from 'zustand';
import { Project, FileNode, DiffReview, MultiFileDiffReview, ArtifactItem, TestSuiteResult } from '@shared/types';

export interface OpenFile {
  path: string;
  name: string;
  content: string;
  isDirty: boolean;
  isImage?: boolean;
}

export type LayoutMode = 'autopilot' | 'code' | 'diff' | 'artifacts' | 'preview';

interface WorkspaceState {
  activeProject: Project | null;
  fileTree: FileNode[];
  openFiles: OpenFile[];
  activeFilePath: string | null;
  activeDiff: DiffReview | null;
  multiDiffReview: MultiFileDiffReview | null;
  artifacts: ArtifactItem[];
  activeArtifact: ArtifactItem | null;
  terminalErrorAlert: string | null;
  layoutMode: LayoutMode;
  chatDock: 'right' | 'bottom';
  setChatDock: (dock: 'right' | 'bottom') => void;
  activeSidebarTab: 'files' | 'search' | 'git' | 'memory' | 'specialists' | 'intel' | 'settings' | 'command';
  bottomPanelTab: 'terminal' | 'preview' | 'tests';
  isBottomOpen: boolean;
  latestTestResult: TestSuiteResult | null;
  isTestingRunning: boolean;
  testFiles: string[];

  setLayoutMode: (mode: LayoutMode) => void;
  setActiveProject: (project: Project | null) => void;
  setFileTree: (tree: FileNode[]) => void;
  setActiveSidebarTab: (tab: WorkspaceState['activeSidebarTab']) => void;
  setBottomPanelTab: (tab: WorkspaceState['bottomPanelTab']) => void;
  toggleBottomOpen: () => void;
  setActiveDiff: (diff: DiffReview | null) => void;
  setMultiDiffReview: (review: MultiFileDiffReview | null) => void;
  setActiveDiffFileIndex: (index: number) => void;
  acceptAllDiffs: () => Promise<void>;
  rejectAllDiffs: () => void;
  acceptSingleDiff: (index: number) => Promise<void>;
  rejectSingleDiff: (index: number) => void;
  setArtifacts: (artifacts: ArtifactItem[]) => void;
  setActiveArtifact: (artifact: ArtifactItem | null) => void;
  addOrUpdateArtifact: (artifact: ArtifactItem) => void;
  setTerminalErrorAlert: (err: string | null) => void;
  runWorkspaceTests: (specificFile?: string) => Promise<TestSuiteResult | null>;
  discoverTests: () => Promise<string[]>;
  isSettingsModalOpen: boolean;
  openSettingsModal: () => void;
  closeSettingsModal: () => void;

  openFile: (filePath: string, name: string) => Promise<void>;
  closeFile: (filePath: string) => void;
  updateFileContent: (filePath: string, content: string) => void;
  saveActiveFile: () => Promise<void>;
  refreshFileTree: () => Promise<void>;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  activeProject: null,
  fileTree: [],
  openFiles: [],
  activeFilePath: null,
  activeDiff: null,
  multiDiffReview: null,
  artifacts: [
    {
      id: 'art_master_plan',
      title: 'MonoAgent Studio Architecture',
      category: 'plan',
      content: `# MONOAGENT Studio Architecture

## Dual Coding Engines
- [x] NVIDIA Core: live models, multi-key vault, per-role specialist models
- [x] Engine 2: NVIDIA NIM Agent 2 Coding Mode with streaming tool calls
- [x] Workspace-strict CWD file creation & AST Context Indexing (@codebase)
- [ ] Multi-File Composer Diff Reviewer
- [ ] Automated Test Runner Verification`,
      createdAt: Date.now() - 3600000,
      updatedAt: Date.now(),
      status: 'active',
      tags: ['architecture', 'nvidia']
    }
  ],
  activeArtifact: null,
  terminalErrorAlert: null,
  layoutMode: 'code',
  chatDock:
    (typeof localStorage !== 'undefined' &&
      (localStorage.getItem('monoagent-chat-dock') as 'right' | 'bottom')) ||
    'right',
  setChatDock: (dock) => {
    try {
      localStorage.setItem('monoagent-chat-dock', dock);
    } catch {}
    set({ chatDock: dock });
  },
  activeSidebarTab: 'files',
  bottomPanelTab: 'terminal',
  isBottomOpen: true,
  latestTestResult: null,
  isTestingRunning: false,
  testFiles: [],
  isSettingsModalOpen: false,
  openSettingsModal: () => set({ isSettingsModalOpen: true }),
  closeSettingsModal: () => set({ isSettingsModalOpen: false }),

  setLayoutMode: (mode) => set({ layoutMode: mode }),
  setActiveProject: (project) => {
    const prevPath = get().activeProject?.path || '';
    const nextPath = project?.path || '';
    const switched = prevPath.toLowerCase() !== nextPath.toLowerCase();
    set({
      activeProject: project,
      ...(switched
        ? {
            openFiles: [],
            activeFilePath: null,
            activeDiff: null,
            multiDiffReview: null,
          }
        : {}),
    });
    if (nextPath) {
      window.monoagent.fs.setWorkspaceRoot(nextPath);
      window.monoagent.preview?.setWorkspaceRoot(nextPath);
    }
  },
  setFileTree: (tree) => set({ fileTree: tree }),
  setActiveSidebarTab: (tab) => set({ activeSidebarTab: tab }),
  setBottomPanelTab: (tab) => set({ bottomPanelTab: tab, isBottomOpen: true }),
  toggleBottomOpen: () => set((state) => ({ isBottomOpen: !state.isBottomOpen })),
  setActiveDiff: (diff) => set({ activeDiff: diff }),
  setMultiDiffReview: (review) => set({ multiDiffReview: review }),
  setActiveDiffFileIndex: (index) =>
    set((state) => (state.multiDiffReview ? { multiDiffReview: { ...state.multiDiffReview, activeFileIndex: index } } : {})),

  acceptAllDiffs: async () => {
    const review = get().multiDiffReview;
    if (!review) return;
    for (const file of review.files) {
      try {
        await window.monoagent.fs.writeFile(file.filePath, file.proposedContent);
      } catch (e) {
        console.error('Failed to accept file diff:', file.filePath, e);
      }
    }
    set({ multiDiffReview: null, layoutMode: 'code' });
    await get().refreshFileTree();
  },

  rejectAllDiffs: () => {
    set({ multiDiffReview: null, layoutMode: 'code' });
  },

  acceptSingleDiff: async (index: number) => {
    const review = get().multiDiffReview;
    if (!review || !review.files[index]) return;
    const targetFile = review.files[index];
    try {
      await window.monoagent.fs.writeFile(targetFile.filePath, targetFile.proposedContent);
    } catch (e) {
      console.error('Failed to accept file diff:', targetFile.filePath, e);
    }
    const remaining = review.files.filter((_, i) => i !== index);
    if (remaining.length === 0) {
      set({ multiDiffReview: null, layoutMode: 'code' });
    } else {
      set({
        multiDiffReview: {
          ...review,
          files: remaining,
          activeFileIndex: Math.min(review.activeFileIndex, remaining.length - 1)
        }
      });
    }
    await get().refreshFileTree();
  },

  rejectSingleDiff: (index: number) => {
    const review = get().multiDiffReview;
    if (!review) return;
    const remaining = review.files.filter((_, i) => i !== index);
    if (remaining.length === 0) {
      set({ multiDiffReview: null, layoutMode: 'code' });
    } else {
      set({
        multiDiffReview: {
          ...review,
          files: remaining,
          activeFileIndex: Math.min(review.activeFileIndex, remaining.length - 1)
        }
      });
    }
  },

  setArtifacts: (artifacts) => set({ artifacts }),
  setActiveArtifact: (artifact) => set({ activeArtifact: artifact, layoutMode: 'artifacts' }),
  addOrUpdateArtifact: (artifact) =>
    set((state) => {
      const idx = state.artifacts.findIndex((a) => a.id === artifact.id);
      if (idx >= 0) {
        const updated = [...state.artifacts];
        updated[idx] = artifact;
        return { artifacts: updated, activeArtifact: artifact };
      }
      return { artifacts: [artifact, ...state.artifacts], activeArtifact: artifact };
    }),

  setTerminalErrorAlert: (err) => set({ terminalErrorAlert: err }),

  openFile: async (filePath: string, name: string) => {
    const existing = get().openFiles.find((f) => f.path === filePath);
    if (existing) {
      set({ activeFilePath: filePath });
      return;
    }

    const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.ico', '.svg', '.gif', '.webp', '.bmp', '.avif'];
    const isImage = IMAGE_EXTENSIONS.some((ext) => filePath.toLowerCase().endsWith(ext));

    try {
      if (isImage) {
        const imgData = await window.monoagent.fs.readImage(filePath);
        set((state) => ({
          openFiles: [...state.openFiles, { path: filePath, name, content: imgData.dataUrl, isDirty: false, isImage: true }],
          activeFilePath: filePath,
        }));
        return;
      }

      const content = await window.monoagent.fs.readFile(filePath);
      set((state) => ({
        openFiles: [...state.openFiles, { path: filePath, name, content, isDirty: false, isImage: false }],
        activeFilePath: filePath,
      }));
    } catch (err) {
      console.error('Failed to read file:', err);
    }
  },

  closeFile: (filePath: string) => {
    set((state) => {
      const remaining = state.openFiles.filter((f) => f.path !== filePath);
      let nextActive = state.activeFilePath;
      if (state.activeFilePath === filePath) {
        nextActive = remaining.length > 0 ? remaining[remaining.length - 1].path : null;
      }
      return { openFiles: remaining, activeFilePath: nextActive };
    });
  },

  updateFileContent: (filePath: string, content: string) => {
    set((state) => ({
      openFiles: state.openFiles.map((f) => (f.path === filePath ? { ...f, content, isDirty: true } : f)),
    }));
  },

  saveActiveFile: async () => {
    const activePath = get().activeFilePath;
    if (!activePath) return;
    const file = get().openFiles.find((f) => f.path === activePath);
    if (!file) return;

    try {
      await window.monoagent.fs.writeFile(file.path, file.content);
      set((state) => ({
        openFiles: state.openFiles.map((f) => (f.path === activePath ? { ...f, isDirty: false } : f)),
      }));
    } catch (err) {
      console.error('Failed to save file:', err);
    }
  },

  refreshFileTree: async () => {
    const proj = get().activeProject;
    if (!proj) return;
    try {
      const tree = await window.monoagent.fs.readDirectory(proj.path);
      const validPaths = new Set<string>();
      const walkTree = (nodes: FileNode[]) => {
        for (const n of nodes) {
          if (n.isDirectory && n.children) walkTree(n.children);
          else if (!n.isDirectory && n.path) validPaths.add(n.path.replace(/\\/g, '/').toLowerCase());
        }
      };
      walkTree(tree);

      set((state) => {
        const remainingOpen = state.openFiles.filter(
          (f) => f.isDirty || validPaths.has(f.path.replace(/\\/g, '/').toLowerCase())
        );
        const nextActive =
          state.activeFilePath &&
          remainingOpen.some((f) => f.path === state.activeFilePath)
            ? state.activeFilePath
            : remainingOpen[remainingOpen.length - 1]?.path || null;
        return {
          fileTree: tree,
          openFiles: remainingOpen,
          activeFilePath: nextActive,
        };
      });
      get().discoverTests();
    } catch (err) {
      console.error('Failed to refresh tree:', err);
    }
  },

  discoverTests: async () => {
    const proj = get().activeProject;
    if (!proj) return [];
    try {
      const files = await window.monoagent.test?.discover(proj.path);
      set({ testFiles: files || [] });
      return files || [];
    } catch {
      return [];
    }
  },

  runWorkspaceTests: async (specificFile?: string) => {
    const proj = get().activeProject;
    if (!proj) return null;
    set({ isTestingRunning: true });
    try {
      const result = await window.monoagent.test?.run(proj.path, specificFile);
      set({ latestTestResult: result, isTestingRunning: false });
      return result;
    } catch (err) {
      set({ isTestingRunning: false });
      console.error('Test run failed:', err);
      return null;
    }
  },
}));
