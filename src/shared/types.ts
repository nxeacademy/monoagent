export type SpecialistRole =
  | 'orchestrator'
  | 'architect'
  | 'researcher'
  | 'frontend'
  | 'backend'
  | 'database'
  | 'coder'
  | 'debugger'
  | 'tester'
  | 'reviewer'
  | 'documentation';

export interface Project {
  id: string;
  name: string;
  path: string;
  framework?: string;
  language?: string;
  lastOpenedAt: number;
  createdAt: number;
}

export interface ProjectManifest {
  name?: string;
  version?: string;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  framework: string;
  language: string;
  packageManager: 'npm' | 'pnpm' | 'yarn' | 'pip' | 'cargo' | 'unknown';
}

export interface GitCommit {
  hash: string;
  shortHash: string;
  message: string;
  author: string;
  date: string;
}

export interface GitFileStatus {
  path: string;
  status: 'modified' | 'added' | 'deleted' | 'untracked' | 'renamed';
  staged: boolean;
  additions?: number;
  deletions?: number;
}

export interface GitRepoStatus {
  isRepo: boolean;
  branch: string;
  files: GitFileStatus[];
  commits?: GitCommit[];
  ahead: number;
  behind: number;
}

export interface DiffReview {
  filePath: string;
  originalContent: string;
  proposedContent: string;
  additions?: number;
  deletions?: number;
}

export interface MultiFileDiffReview {
  id: string;
  title: string;
  files: DiffReview[];
  activeFileIndex: number;
  createdAt: number;
}

export interface ArtifactItem {
  id: string;
  title: string;
  category: 'plan' | 'spec' | 'diagram' | 'test' | 'notes';
  content: string;
  createdAt: number;
  updatedAt: number;
  status?: 'active' | 'completed' | 'archived';
  tags?: string[];
}

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, any>;
  output?: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'rejected';
  error?: string;
}

export interface TaskStep {
  id: string;
  title: string;
  specialist: SpecialistRole;
  status: 'pending' | 'active' | 'completed' | 'failed';
  result?: string;
}

export interface TouchedFile {
  path: string;
  relativePath: string;
  action: 'created' | 'modified';
}

export interface ContextFileAttachment {
  path: string;
  name: string;
}

export interface QueuedPrompt {
  id: string;
  text: string;
  images?: string[];
  contextFiles?: ContextFileAttachment[];
  createdAt: number;
}

export interface AgentMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system' | 'specialist';
  specialistRole?: SpecialistRole;
  skillId?: string;
  provider?: AgentProvider;
  modelId?: string;
  content: string;
  thought?: string;
  thoughtDurationSec?: number;
  toolCalls?: ToolCall[];
  touchedFiles?: TouchedFile[];
  contextFiles?: ContextFileAttachment[];
  taskSteps?: TaskStep[];
  /** Real outcome of the run that produced this message — set from the main
   * process run result, never assumed. 'plan_ready' means a plan was produced
   * but NOT implemented yet. */
  runStatus?: 'completed' | 'incomplete' | 'failed' | 'plan_ready';
  diffReview?: DiffReview;
  images?: string[];
  checkpointHash?: string;
  timestamp: number;
}

export interface ChatSessionRecord {
  id: string;
  projectPath: string;
  title: string;
  provider: AgentProvider;
  modelId: string;
  messages: AgentMessage[];
  createdAt: number;
  updatedAt: number;
}

export type AgentProvider = 'nvidia';

/** Per-specialist-role NVIDIA model assignment. */
export type RoleModelMap = Record<SpecialistRole, string>;

export const DEFAULT_ROLE_MODELS: RoleModelMap = {
  orchestrator: 'nvidia/nemotron-3-ultra-550b-a55b',
  architect: 'nvidia/nemotron-3-ultra-550b-a55b',
  reviewer: 'nvidia/nemotron-3-ultra-550b-a55b',
  coder: 'moonshotai/kimi-k3.1-pro',
  frontend: 'moonshotai/kimi-k3.1-pro',
  backend: 'moonshotai/kimi-k3.1-pro',
  database: 'moonshotai/kimi-k3.1-pro',
  researcher: 'z-ai/glm-5.3-flash',
  tester: 'z-ai/glm-5.3-flash',
  debugger: 'z-ai/glm-5.3-flash',
  documentation: 'z-ai/glm-5.3-flash',
};

export const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';

/** Public, secret-free view of one stored NVIDIA API key. */
export interface NvidiaKeyInfo {
  id: string;
  masked: string;
  healthy: boolean;
  cooldownUntil?: number;
  lastError?: string;
  addedAt: number;
}

export interface AppSettings {
  provider: AgentProvider;
  nvidiaModel: string;
  roleModels: RoleModelMap;
  /** All configured NVIDIA keys (masked only — raw keys never leave the main process). */
  nvidiaKeys: NvidiaKeyInfo[];
  nvidiaApiKeySet: boolean;
  nvidiaApiKeyMasked?: string;
  /** False when OS-level encryption (safeStorage) is unavailable; keys are then memory-only. */
  encryptionAvailable: boolean;
  /** Auto-format files after the agent writes them (#12). */
  autoFormatOnWrite?: boolean;
  /** Custom formatter command template ({file} placeholder), #12. */
  formatterCommand?: string;
}

export interface AgentSession {
  id: string;
  projectId: string;
  title: string;
  status: 'idle' | 'running' | 'paused' | 'failed' | 'completed';
  model: string;
  createdAt: number;
  updatedAt: number;
}

export interface ModelConfig {
  id: string;
  name: string;
  provider: 'nvidia';
  isFree: boolean;
  contextLimit?: number;
  isDefault?: boolean;
  health?: 'ready' | 'cooldown';
  cooldownUntil?: number;
}

export interface ProjectMemory {
  id: string;
  projectId: string;
  category: 'architecture' | 'convention' | 'dependency' | 'bug_fix' | 'credential_rule';
  title: string;
  content: string;
  pinned: boolean;
  createdAt: number;
}

export interface ApprovalRequest {
  id: string;
  command: string;
  description: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
}

export interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
  size?: number;
  extension?: string;
}

export interface SearchMatch {
  filePath: string;
  relativePath: string;
  line: number;
  lineContent: string;
  matchStart: number;
  matchEnd: number;
}

export interface SearchOptions {
  query: string;
  isCaseSensitive?: boolean;
  isWholeWord?: boolean;
  isRegex?: boolean;
  maxResults?: number;
}

export interface SearchResult {
  matches: SearchMatch[];
  totalMatches: number;
  fileCount: number;
}

export const IPC_CHANNELS = {
  // NVIDIA Agent Engine (the only AI engine)
  AGENT_RUN_PROMPT: 'agent:run-prompt',
  AGENT_ABORT: 'agent:abort',
  AGENT_STREAM_EVENT: 'agent:stream-event',
  AGENT_RESET_SESSION: 'agent:reset-session',
  AGENT_SYNC_FILES: 'agent:sync-files',

  // Settings & NVIDIA
  SETTINGS_GET: 'settings:get',
  SETTINGS_SAVE: 'settings:save',
  SETTINGS_TEST_NVIDIA: 'settings:test-nvidia',
  NVIDIA_GET_MODELS: 'nvidia:get-models',

  // Project Intelligence & Scanner
  PROJECT_SCAN_MANIFEST: 'project:scan-manifest',

  // File System
  FS_OPEN_DIRECTORY_DIALOG: 'fs:open-directory-dialog',
  FS_SET_WORKSPACE_ROOT: 'fs:set-workspace-root',
  FS_READ_DIRECTORY: 'fs:read-directory',
  FS_READ_FILE: 'fs:read-file',
  FS_READ_IMAGE: 'fs:read-image',
  FS_WRITE_FILE: 'fs:write-file',
  FS_DELETE_FILE: 'fs:delete-file',
  FS_RENAME_PATH: 'fs:rename-path',
  FS_SAVE_ATTACHMENT: 'fs:save-attachment',
  FS_REVEAL_IN_EXPLORER: 'fs:reveal-in-explorer',
  FS_WATCH_CHANGES: 'fs:watch-changes',

  // Terminal PTY
  PTY_CREATE: 'pty:create',
  PTY_WRITE: 'pty:write',
  PTY_RESIZE: 'pty:resize',
  PTY_KILL: 'pty:kill',
  PTY_DATA: 'pty:data',
  PTY_GET_SHELLS: 'pty:get-shells',

  // Git
  GIT_STATUS: 'git:status',
  GIT_STAGE: 'git:stage',
  GIT_UNSTAGE: 'git:unstage',
  GIT_COMMIT: 'git:commit',
  GIT_DIFF: 'git:diff',
  GIT_CREATE_CHECKPOINT: 'git:create-checkpoint',
  GIT_LOG: 'git:log',
  GIT_SHOW_FILE: 'git:show-file',

  // Memory & DB / Chat Sessions
  MEMORY_GET_ALL: 'memory:get-all',
  MEMORY_SAVE: 'memory:save',
  MEMORY_DELETE: 'memory:delete',
  MEMORY_SEARCH: 'memory:search',
  SESSION_LIST: 'sessions:list',
  SESSION_SAVE: 'sessions:save',
  SESSION_DELETE: 'sessions:delete',

  // Search
  SEARCH_WORKSPACE: 'search:workspace',

  // Security
  SECURITY_REQUEST_APPROVAL: 'security:request-approval',
  SECURITY_RESPOND_APPROVAL: 'security:respond-approval',

  // Preview
  PREVIEW_GET_URL: 'preview:get-url',
  PREVIEW_SET_WORKSPACE_ROOT: 'preview:set-workspace-root',
  PREVIEW_DETECT_PORTS: 'preview:detect-ports',

  // Automated Testing & Self-Healing
  TEST_RUN: 'test:run',
  TEST_DISCOVER: 'test:discover',
  TEST_TYPECHECK: 'test:typecheck',

  // Shell & External
  SHELL_OPEN_EXTERNAL: 'shell:open-external',

  // 5TB Cloud Drive & Multi-Tenant Auth
  AUTH_LOGIN: 'auth:login',
  AUTH_LOGOUT: 'auth:logout',
  AUTH_GET_CURRENT_USER: 'auth:get-current-user',
  AUTH_CREATE_USER: 'auth:create-user',
  AUTH_LIST_USERS: 'auth:list-users',
  AUTH_SWITCH_USER: 'auth:switch-user',
  GOOGLE_AUTH_STATUS: 'auth:google-status',
  GOOGLE_AUTH_SAVE_CLIENT: 'auth:google-save-client',
  GOOGLE_AUTH_LOGIN: 'auth:google-login',
  GOOGLE_AUTH_CANCEL: 'auth:google-cancel',
  GOOGLE_AUTH_SWITCH: 'auth:google-switch',
  GOOGLE_AUTH_LOGOUT: 'auth:google-logout',
  GOOGLE_AUTH_LABEL: 'auth:google-label',

  DRIVE_GET_STATUS: 'cloud-drive:get-status',
  DRIVE_SYNC_FILE: 'cloud-drive:sync-file',
  DRIVE_SYNC_PROJECT: 'cloud-drive:sync-project',
  DRIVE_LIST_PROJECTS: 'cloud-drive:list-projects',
  DRIVE_DOWNLOAD_PROJECT: 'cloud-drive:download-project',
  DRIVE_GET_QUOTA: 'cloud-drive:get-quota',
  DRIVE_SYNC_EVENT: 'cloud-drive:sync-event',

  MCP_LIST_TOOLS: 'mcp:list-tools',
  MCP_CALL_TOOL: 'mcp:call-tool',

  // Phase A–C: Plan / Todos / Context / Hooks / Spec
  PLAN_GET_STATE: 'plan:get-state',
  PLAN_SET_MODE: 'plan:set-mode',
  PLAN_SET_TODOS: 'plan:set-todos',
  PLAN_UPDATE_TODO: 'plan:update-todo',
  PLAN_CLEAR_COMPLETED: 'plan:clear-completed',
  PLAN_CONTEXT_STATS: 'plan:context-stats',
  PLAN_COMPACT: 'plan:compact',
  PLAN_SAVE_TODOS: 'plan:save-todos',
  WEB_FETCH: 'web:fetch',
  HOOKS_LIST: 'hooks:list',
  HOOKS_SAVE: 'hooks:save',
  SPEC_GET_STATE: 'spec:get-state',
  SPEC_START: 'spec:start',
  SPEC_APPROVE: 'spec:approve',
  SPEC_READ_DOC: 'spec:read-doc',

  // Phase A–C: Semantic index / Repo map / MCP client / Worktrees / Next-edit
  SEMANTIC_INDEX: 'semantic:index',
  SEMANTIC_SEARCH: 'semantic:search',
  SEMANTIC_STATS: 'semantic:stats',
  REPOMAP_BUILD: 'repomap:build',
  REPOMAP_RENDER: 'repomap:render',
  MCP_CLIENT_LIST_SERVERS: 'mcp-client:list-servers',
  MCP_CLIENT_SAVE_SERVERS: 'mcp-client:save-servers',
  MCP_CLIENT_CONNECT: 'mcp-client:connect',
  MCP_CLIENT_DISCONNECT: 'mcp-client:disconnect',
  MCP_CLIENT_LIST_TOOLS: 'mcp-client:list-tools',
  MCP_CLIENT_CALL_TOOL: 'mcp-client:call-tool',
  MCP_CLIENT_STATUS: 'mcp-client:status',
  WORKTREE_CREATE: 'worktree:create',
  WORKTREE_LIST: 'worktree:list',
  WORKTREE_REMOVE: 'worktree:remove',
  NEXTEDIT_PREDICT: 'nextedit:predict',
  NEXTEDIT_GHOST: 'nextedit:ghost',

  // Phase A–C: Parallel agents / Architect-Editor / Usage / Permissions / Sandbox / Secrets
  PARALLEL_RUN: 'parallel:run',
  AGENT_RUN_SPLIT: 'agent:run-split',
  USAGE_SUMMARY: 'usage:summary',
  USAGE_SET_BUDGET: 'usage:set-budget',
  USAGE_RESET_SESSION: 'usage:reset-session',
  PERM_GET: 'perm:get',
  PERM_SET_MODE: 'perm:set-mode',
  PERM_SET_RULES: 'perm:set-rules',
  SANDBOX_CHECK: 'sandbox:check',
  SECRETS_SCAN: 'secrets:scan',

  // Phase B–C: schedules / plugins / bundles / web search / GitHub / CI
  SCHEDULES_LIST: 'schedules:list',
  SCHEDULES_ADD: 'schedules:add',
  SCHEDULES_REMOVE: 'schedules:remove',
  SCHEDULES_RUN_NOW: 'schedules:run-now',
  PLUGINS_LIST: 'plugins:list',
  PLUGINS_INSTALL: 'plugins:install',
  PLUGINS_TOGGLE: 'plugins:toggle',
  BUNDLE_EXPORT: 'bundle:export',
  BUNDLE_IMPORT: 'bundle:import',
  WEB_SEARCH: 'web:search',
  DIFF_HUNKS: 'diff:hunks',
  RUST_STATUS: 'rust:status',
  CONTEXT_PACK: 'context:pack',
  GITHUB_ISSUE: 'github:issue',
  GITHUB_CREATE_PR: 'github:create-pr',
  GITHUB_REVIEW_PR: 'github:review-pr',
  CI_WATCH_ONCE: 'ci:watch-once',
} as const;

export type UserRole = 'owner' | 'user';

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  avatarUrl?: string;
  createdAt: number;
  lastLoginAt: number;
  quotaBytes: number;
  usedBytes: number;
  projectCount: number;
}

export interface GoogleAccountProfile {
  id: string;
  email: string;
  name: string;
  picture?: string;
  label?: string;
  scopes: string[];
  hasDriveScope: boolean;
  expiresAt?: number;
  connectedAt: number;
}

export interface GoogleOAuthStatus {
  clientConfigured: boolean;
  clientSecretConfigured?: boolean;
  clientIdMasked?: string;
  accounts: GoogleAccountProfile[];
  activeAccountId: string | null;
}

export interface DriveStorageQuota {
  totalBytes: number; // 5TB = 5,497,558,138,880 bytes
  usedBytes: number;
  freeBytes: number;
  tenantUsedBytes: number;
  tenantQuotaBytes: number;
}

export interface CloudFileRecord {
  path: string;
  sizeBytes: number;
  sha256: string;
  lastModified: number;
  driveFileId?: string;
}

export interface CloudProject {
  id: string;
  name: string;
  tenantId: string;
  tenantName: string;
  fileCount: number;
  totalBytes: number;
  lastSyncedAt: number;
  files?: CloudFileRecord[];
  isOwnerView?: boolean;
}

export interface CloudSyncEvent {
  type: 'start' | 'file_synced' | 'progress' | 'complete' | 'error';
  projectId: string;
  projectName?: string;
  file?: string;
  syncedFiles?: number;
  totalFiles?: number;
  percentage?: number;
  error?: string;
}

export interface MCPToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, any>;
}

export interface TestResultItem {
  id: string;
  name: string;
  file: string;
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  error?: string;
  stack?: string;
}

export interface TestSuiteResult {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  timestamp: number;
  tests: TestResultItem[];
  rawOutput: string;
}
