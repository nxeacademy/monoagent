import { contextBridge, ipcRenderer } from 'electron';
import {
  ChatSessionRecord,
  IPC_CHANNELS,
  Project,
  ProjectMemory,
  GitRepoStatus,
  ModelConfig,
  ApprovalRequest,
  RoleModelMap,
  SearchOptions,
  SearchResult,
  TestSuiteResult,
  AppSettings,
  GoogleOAuthStatus,
  GoogleAccountProfile,
} from '../shared/types';

export const monoagentAPI = {
  // Project Intelligence
  project: {
    scanManifest: (projectPath: string) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_SCAN_MANIFEST, projectPath),
  },

  // NVIDIA Agent Engine (the only AI engine)
  agent: {
    getNvidiaModels: (candidateKey?: string) => ipcRenderer.invoke(IPC_CHANNELS.NVIDIA_GET_MODELS, candidateKey),
    runPrompt: (
      projectPath: string,
      prompt: string,
      model?: string,
      images?: string[],
      history?: Array<{ role: 'user' | 'assistant'; content: string }>,
      specialistRole?: string,
      agentMode?: string
    ) =>
      ipcRenderer.invoke(IPC_CHANNELS.AGENT_RUN_PROMPT, {
        projectPath,
        prompt,
        model,
        images,
        history,
        specialistRole,
        agentMode,
      }),
    syncWorkspaceFiles: (projectPath: string, text: string, prompt?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AGENT_SYNC_FILES, { projectPath, text, prompt }),
    resetSession: () => ipcRenderer.invoke(IPC_CHANNELS.AGENT_RESET_SESSION),
    abort: () => ipcRenderer.invoke(IPC_CHANNELS.AGENT_ABORT),
    onStreamEvent: (callback: (event: any) => void) => {
      const handler = (_: any, event: any) => callback(event);
      ipcRenderer.on(IPC_CHANNELS.AGENT_STREAM_EVENT, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.AGENT_STREAM_EVENT, handler);
    },
  },

  // Settings & NVIDIA Model Command Center
  settings: {
    get: (): Promise<AppSettings> => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    save: (update: {
      nvidiaModel?: string;
      /** Adds a key to the multi-key vault. */
      nvidiaApiKey?: string;
      removeNvidiaKeyId?: string;
      roleModels?: Partial<RoleModelMap>;
    }): Promise<AppSettings> => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SAVE, update),
    testNvidiaKey: (payload?: string | { candidateKey?: string; keyId?: string }): Promise<{ ok: boolean; error?: string; modelCount?: number; models?: ModelConfig[] }> =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_TEST_NVIDIA, payload),
    getNvidiaModels: (candidateKey?: string): Promise<ModelConfig[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.NVIDIA_GET_MODELS, candidateKey),
  },

  // File System
  fs: {
    openDirectoryDialog: () => ipcRenderer.invoke(IPC_CHANNELS.FS_OPEN_DIRECTORY_DIALOG),
    getWorkspaceRoot: (): Promise<string | null> => ipcRenderer.invoke('fs:get-workspace-root'),
    setWorkspaceRoot: (root: string) => ipcRenderer.invoke(IPC_CHANNELS.FS_SET_WORKSPACE_ROOT, root),
    readDirectory: (dirPath: string) => ipcRenderer.invoke(IPC_CHANNELS.FS_READ_DIRECTORY, dirPath),
    readFile: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.FS_READ_FILE, filePath),
    readImage: (filePath: string): Promise<{ dataUrl: string; size: number; ext: string; fileName: string }> =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_READ_IMAGE, filePath),
    writeFile: (filePath: string, content: string) => ipcRenderer.invoke(IPC_CHANNELS.FS_WRITE_FILE, { filePath, content }),
    deleteFile: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.FS_DELETE_FILE, filePath),
    renamePath: (oldPath: string, newPath: string): Promise<boolean> =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_RENAME_PATH, { oldPath, newPath }),
    saveAttachment: (projectPath: string, fileName: string, dataUrl: string): Promise<{ filePath: string; relativePath: string }> =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_SAVE_ATTACHMENT, { projectPath, fileName, dataUrl }),
    revealInExplorer: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.FS_REVEAL_IN_EXPLORER, filePath),
    exportZip: (projectPath: string, targetZipPath?: string): Promise<{ success: boolean; zipPath: string }> =>
      ipcRenderer.invoke('fs:export-zip', projectPath),
    getWorkspaceRules: (projectPath: string): Promise<string> =>
      ipcRenderer.invoke('fs:get-workspace-rules', projectPath),
    searchWorkspace: (workspaceRoot: string, options: SearchOptions): Promise<SearchResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.SEARCH_WORKSPACE, { workspaceRoot, options }),
    onFileChanges: (callback: (data: { eventType: string; filename: string }) => void) => {
      const handler = (_: any, data: any) => callback(data);
      ipcRenderer.on(IPC_CHANNELS.FS_WATCH_CHANGES, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.FS_WATCH_CHANGES, handler);
      };
    },
  },

  // Terminal PTY
  pty: {
    create: (id: string, cwd: string, shell?: string) => ipcRenderer.invoke(IPC_CHANNELS.PTY_CREATE, { id, cwd, shell }),
    write: (id: string, data: string) => ipcRenderer.invoke(IPC_CHANNELS.PTY_WRITE, { id, data }),
    resize: (id: string, cols: number, rows: number) => ipcRenderer.invoke(IPC_CHANNELS.PTY_RESIZE, { id, cols, rows }),
    kill: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.PTY_KILL, id),
    getShells: (): Promise<{ id: string; name: string; shell: string }[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.PTY_GET_SHELLS),
    onData: (callback: (payload: { id: string; data: string }) => void) => {
      const handler = (_: any, payload: any) => callback(payload);
      ipcRenderer.on(IPC_CHANNELS.PTY_DATA, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.PTY_DATA, handler);
    },
  },

  // Git
  git: {
    getStatus: (cwd: string): Promise<GitRepoStatus> => ipcRenderer.invoke(IPC_CHANNELS.GIT_STATUS, cwd),
    getLog: (cwd: string, limit?: number) => ipcRenderer.invoke(IPC_CHANNELS.GIT_LOG, { cwd, limit }),
    stage: (cwd: string, filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_STAGE, { cwd, filePath }),
    unstage: (cwd: string, filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_UNSTAGE, { cwd, filePath }),
    commit: (cwd: string, message: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_COMMIT, { cwd, message }),
    getDiff: (cwd: string, filePath?: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_DIFF, { cwd, filePath }),
    createCheckpoint: (cwd: string, desc: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_CREATE_CHECKPOINT, { cwd, desc }),
    rollbackCheckpoint: (cwd: string, commitHash?: string): Promise<boolean> =>
      ipcRenderer.invoke('git:rollback-checkpoint', { cwd, commitHash }),
    getFileAtCommit: (
      cwd: string,
      commitHash: string,
      filePath: string
    ): Promise<{ original: string; current: string }> =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_SHOW_FILE, { cwd, commitHash, filePath }),
  },

  // ACP client (#18): run a prompt on an external ACP agent
  acp: {
    run: (opts: { command: string; args?: string[]; cwd: string; prompt: string }) =>
      ipcRenderer.invoke('acp:run', opts),
  },

  // Agent config transfer (#17): export/import one JSON (no API keys)
  config: {
    export: () => ipcRenderer.invoke('config:export'),
    import: (jsonText: string) => ipcRenderer.invoke('config:import', jsonText),
  },

  // Recipes (#15): list + render parameterised workflows
  recipes: {
    list: () => ipcRenderer.invoke('recipes:list'),
    render: (id: string, overrides?: Record<string, string>) => ipcRenderer.invoke('recipes:render', { id, overrides }),
  },

  // Run trajectories (#9): list, replay, export-as-eval-case
  trajectories: {
    list: () => ipcRenderer.invoke('trajectory:list'),
    get: (runId: string) => ipcRenderer.invoke('trajectory:get', runId),
    exportEval: (runId: string) => ipcRenderer.invoke('trajectory:export-eval', runId),
  },

  // Memory & Projects & Persistent Chat Sessions
  memory: {
    getProjects: (): Promise<Project[]> => ipcRenderer.invoke('memory:get-projects'),
    saveProject: (project: Project) => ipcRenderer.invoke('memory:save-project', project),
    getMemories: (projectId: string): Promise<ProjectMemory[]> => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_GET_ALL, projectId),
    saveMemory: (memory: ProjectMemory) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_SAVE, memory),
    deleteMemory: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_DELETE, id),
    searchMemories: (projectId: string, query: string): Promise<ProjectMemory[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.MEMORY_SEARCH, { projectId, query }),
    getSessions: (projectPath: string): Promise<ChatSessionRecord[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.SESSION_LIST, projectPath),
    saveSession: (session: ChatSessionRecord): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.SESSION_SAVE, session),
    deleteSession: (sessionId: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.SESSION_DELETE, sessionId),
  },

  // Security
  security: {
    onApprovalRequest: (callback: (req: ApprovalRequest) => void) => {
      const handler = (_: any, req: ApprovalRequest) => callback(req);
      ipcRenderer.on(IPC_CHANNELS.SECURITY_REQUEST_APPROVAL, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.SECURITY_REQUEST_APPROVAL, handler);
    },
    respondApproval: (id: string, approved: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.SECURITY_RESPOND_APPROVAL, { id, approved }),
  },

  // Preview / Browser Service
  preview: {
    getUrl: (): Promise<string> => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_GET_URL),
    setWorkspaceRoot: (root: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_SET_WORKSPACE_ROOT, root),
    detectPorts: (): Promise<{ port: number; label: string; open: boolean }[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_DETECT_PORTS),
    capturePage: (rect?: { x: number; y: number; width: number; height: number }): Promise<string> =>
      ipcRenderer.invoke('preview:capture-page', rect),
  },

  // Automated Testing & Self-Healing Engine
  test: {
    discover: (projectPath?: string): Promise<string[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.TEST_DISCOVER, projectPath),
    run: (projectPath?: string, specificFile?: string): Promise<TestSuiteResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.TEST_RUN, { projectPath, specificFile }),
    typecheck: (projectPath?: string): Promise<{ success: boolean; errors: string[]; errorCount: number }> =>
      ipcRenderer.invoke(IPC_CHANNELS.TEST_TYPECHECK, projectPath),
  },

  // Shell
  shell: {
    openExternal: (url: string): Promise<boolean> =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, url),
  },

  // AST Codebase Indexer (@codebase)
  codebase: {
    index: (projectPath: string) => ipcRenderer.invoke('codebase:index', projectPath),
    getSummary: (projectPath: string) => ipcRenderer.invoke('codebase:summary', projectPath),
    searchSymbols: (projectPath: string, query: string) =>
      ipcRenderer.invoke('codebase:search-symbols', { projectPath, query }),
  },

  // 5TB Cloud Drive & Multi-Tenant Auth + Google Account (Drive sync only)
  auth: {
    getCurrentUser: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_GET_CURRENT_USER),
    listUsers: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_LIST_USERS),
    switchUser: (userId: string) => ipcRenderer.invoke(IPC_CHANNELS.AUTH_SWITCH_USER, userId),
    createUser: (data: { username: string; displayName: string; email: string; role?: 'owner' | 'user' }) =>
      ipcRenderer.invoke(IPC_CHANNELS.AUTH_CREATE_USER, data),
    googleStatus: (): Promise<GoogleOAuthStatus> => ipcRenderer.invoke(IPC_CHANNELS.GOOGLE_AUTH_STATUS),
    googleSaveClient: (clientId: string, clientSecret?: string): Promise<GoogleOAuthStatus> =>
      ipcRenderer.invoke(IPC_CHANNELS.GOOGLE_AUTH_SAVE_CLIENT, { clientId, clientSecret }),
    googleLogin: (options?: {
      label?: string;
      includeDriveScope?: boolean;
    }): Promise<{ success: boolean; status: GoogleOAuthStatus; account?: GoogleAccountProfile; error?: string }> =>
      ipcRenderer.invoke(IPC_CHANNELS.GOOGLE_AUTH_LOGIN, options),
    googleCancelLogin: (): Promise<GoogleOAuthStatus> => ipcRenderer.invoke(IPC_CHANNELS.GOOGLE_AUTH_CANCEL),
    googleSwitchAccount: (accountId: string): Promise<GoogleOAuthStatus> =>
      ipcRenderer.invoke(IPC_CHANNELS.GOOGLE_AUTH_SWITCH, accountId),
    googleLogoutAccount: (accountId: string): Promise<GoogleOAuthStatus> =>
      ipcRenderer.invoke(IPC_CHANNELS.GOOGLE_AUTH_LOGOUT, accountId),
    googleSetLabel: (accountId: string, label: string): Promise<GoogleOAuthStatus> =>
      ipcRenderer.invoke(IPC_CHANNELS.GOOGLE_AUTH_LABEL, { accountId, label }),
  },

  cloudDrive: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.DRIVE_GET_STATUS),
    getQuota: () => ipcRenderer.invoke(IPC_CHANNELS.DRIVE_GET_QUOTA),
    listProjects: () => ipcRenderer.invoke(IPC_CHANNELS.DRIVE_LIST_PROJECTS),
    syncFile: (projectName: string, relativePath: string, content?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DRIVE_SYNC_FILE, { projectName, relativePath, content }),
    syncProject: (projectPath: string, projectName?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DRIVE_SYNC_PROJECT, { projectPath, projectName }),
    downloadProject: (targetTenantId: string, projectName: string, targetLocalDir: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DRIVE_DOWNLOAD_PROJECT, { targetTenantId, projectName, targetLocalDir }),
    onSyncEvent: (callback: (event: any) => void) => {
      const handler = (_: any, event: any) => callback(event);
      ipcRenderer.on(IPC_CHANNELS.DRIVE_SYNC_EVENT, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.DRIVE_SYNC_EVENT, handler);
    },
  },

  // Model Context Protocol (MCP) Tools
  mcp: {
    listTools: () => ipcRenderer.invoke(IPC_CHANNELS.MCP_LIST_TOOLS),
    callTool: (name: string, args: Record<string, any>) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_CALL_TOOL, { name, args }),
  },

  // Phase A–C features (Plan/Hooks/Spec, Semantic, MCP client, Worktrees, Next-edit, Parallel, Usage, Permissions)
  features: {
    planGetState: () => ipcRenderer.invoke(IPC_CHANNELS.PLAN_GET_STATE),
    planSetMode: (on: boolean) => ipcRenderer.invoke(IPC_CHANNELS.PLAN_SET_MODE, on),
    planSaveTodos: (items: any[]) => ipcRenderer.invoke(IPC_CHANNELS.PLAN_SAVE_TODOS, items),
    planSetTodos: (items: Array<{ title: string; specialist?: string }>) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAN_SET_TODOS, items),
    planUpdateTodo: (id: string, status: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAN_UPDATE_TODO, { id, status }),
    planClearCompleted: () => ipcRenderer.invoke(IPC_CHANNELS.PLAN_CLEAR_COMPLETED),
    planContextStats: (historyChars: number, contextLimit: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAN_CONTEXT_STATS, { historyChars, contextLimit }),
    planCompact: (history: Array<{ role: string; content: string }>, focus?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAN_COMPACT, { history, focus }),
    webFetch: (url: string) => ipcRenderer.invoke(IPC_CHANNELS.WEB_FETCH, url),
    hooksList: () => ipcRenderer.invoke(IPC_CHANNELS.HOOKS_LIST),
    hooksSave: (hooks: any[]) => ipcRenderer.invoke(IPC_CHANNELS.HOOKS_SAVE, hooks),
    specGetState: () => ipcRenderer.invoke(IPC_CHANNELS.SPEC_GET_STATE),
    specStart: (feature: string, requirementsMd: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SPEC_START, { feature, requirementsMd }),
    specApprove: (designMd?: string, tasksMd?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SPEC_APPROVE, { designMd, tasksMd }),
    specReadDoc: (name: string) => ipcRenderer.invoke(IPC_CHANNELS.SPEC_READ_DOC, name),
    semanticIndex: () => ipcRenderer.invoke(IPC_CHANNELS.SEMANTIC_INDEX),
    semanticSearch: (query: string) => ipcRenderer.invoke(IPC_CHANNELS.SEMANTIC_SEARCH, query),
    semanticStats: () => ipcRenderer.invoke(IPC_CHANNELS.SEMANTIC_STATS),
    repoMapBuild: () => ipcRenderer.invoke(IPC_CHANNELS.REPOMAP_BUILD),
    repoMapRender: () => ipcRenderer.invoke(IPC_CHANNELS.REPOMAP_RENDER),
    mcpListServers: () => ipcRenderer.invoke(IPC_CHANNELS.MCP_CLIENT_LIST_SERVERS),
    mcpSaveServers: (servers: any[]) => ipcRenderer.invoke(IPC_CHANNELS.MCP_CLIENT_SAVE_SERVERS, servers),
    mcpConnect: (serverId: string) => ipcRenderer.invoke(IPC_CHANNELS.MCP_CLIENT_CONNECT, serverId),
    mcpDisconnect: (serverId: string) => ipcRenderer.invoke(IPC_CHANNELS.MCP_CLIENT_DISCONNECT, serverId),
    mcpListTools: () => ipcRenderer.invoke(IPC_CHANNELS.MCP_CLIENT_LIST_TOOLS),
    mcpCallTool: (serverId: string, toolName: string, args: Record<string, unknown>) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_CLIENT_CALL_TOOL, { serverId, toolName, args }),
    mcpStatus: () => ipcRenderer.invoke(IPC_CHANNELS.MCP_CLIENT_STATUS),
    worktreeCreate: (task: string) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_CREATE, task),
    worktreeList: () => ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_LIST),
    worktreeRemove: (id: string, force?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_REMOVE, { id, force }),
    nextEditPredict: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.NEXTEDIT_PREDICT, input),
    nextEditGhost: (input: any) => ipcRenderer.invoke(IPC_CHANNELS.NEXTEDIT_GHOST, input),
    parallelRun: (roles: string[], task: string, context?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PARALLEL_RUN, { roles, task, context }),
    runSplit: (projectPath: string, prompt: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AGENT_RUN_SPLIT, { projectPath, prompt }),
    usageSummary: () => ipcRenderer.invoke(IPC_CHANNELS.USAGE_SUMMARY),
    usageSetBudget: (tokens: number) => ipcRenderer.invoke(IPC_CHANNELS.USAGE_SET_BUDGET, tokens),
    usageResetSession: () => ipcRenderer.invoke(IPC_CHANNELS.USAGE_RESET_SESSION),
    permGet: () => ipcRenderer.invoke(IPC_CHANNELS.PERM_GET),
    permSetMode: (mode: string) => ipcRenderer.invoke(IPC_CHANNELS.PERM_SET_MODE, mode),
    permSetRules: (rules: any[]) => ipcRenderer.invoke(IPC_CHANNELS.PERM_SET_RULES, rules),
    sandboxCheck: (command: string) => ipcRenderer.invoke(IPC_CHANNELS.SANDBOX_CHECK, command),
    secretsScan: (content: string) => ipcRenderer.invoke(IPC_CHANNELS.SECRETS_SCAN, content),
    schedulesList: () => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULES_LIST),
    schedulesAdd: (job: any) => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULES_ADD, job),
    schedulesRemove: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULES_REMOVE, id),
    schedulesRunNow: () => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULES_RUN_NOW),
    pluginsList: () => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_LIST),
    pluginsExportBlock: (input: { blockType: string; name: string; description?: string; content: string }) =>
      ipcRenderer.invoke('plugins:export-block', input),
    pluginsImportBlock: (jsonText: string) => ipcRenderer.invoke('plugins:import-block', jsonText),
    pluginsInstall: (sourceDir: string) => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_INSTALL, sourceDir),
    pluginsToggle: (id: string, enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_TOGGLE, { id, enabled }),
    bundleExport: () => ipcRenderer.invoke(IPC_CHANNELS.BUNDLE_EXPORT),
    bundleImport: () => ipcRenderer.invoke(IPC_CHANNELS.BUNDLE_IMPORT),
    webSearch: (query: string) => ipcRenderer.invoke(IPC_CHANNELS.WEB_SEARCH, query),
    githubIssue: (cwd: string, issue: string) => ipcRenderer.invoke(IPC_CHANNELS.GITHUB_ISSUE, { cwd, issue }),
    githubCreatePr: (cwd: string, title: string, body?: string, draft?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_CREATE_PR, { cwd, title, body, draft }),
    githubReviewPr: (cwd: string, pr: string, post?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_REVIEW_PR, { cwd, pr, post }),
    ciWatchOnce: (cwd: string) => ipcRenderer.invoke(IPC_CHANNELS.CI_WATCH_ONCE, { cwd }),
    diffHunks: (oldText: string, newText: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DIFF_HUNKS, { oldText, newText }),
    rustStatus: () => ipcRenderer.invoke(IPC_CHANNELS.RUST_STATUS),
  },
};

contextBridge.exposeInMainWorld('monoagent', monoagentAPI);

