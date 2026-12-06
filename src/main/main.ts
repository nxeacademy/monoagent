import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { IPC_CHANNELS, Project } from '../shared/types';
import { NvidiaAgentService } from './services/nvidia-agent-service';
import { SettingsStore } from './services/settings-store';
import { TerminalService } from './services/terminal-service';
import { GitService } from './services/git-service';
import {
  setTrajectoryBaseDir,
  listTrajectories,
  readTrajectory,
  trajectoryToEvalCase,
} from './services/trajectory-service';
import { inspectShellCommand } from './services/tool-inspector';
import { MemoryService } from './services/memory-service';
import { FsService } from './services/fs-service';
import { SecurityService } from './services/security-service';
import { ProjectScannerService } from './services/project-scanner';
import { PreviewService } from './services/preview-service';
import { SearchService } from './services/search-service';
import { TestService } from './services/test-service';
import { CodeArtifactWriter } from './services/code-artifact-writer';
import { astCodebaseIndexer } from './services/ast-indexer';
import { AuthService } from './services/auth-service';
import { GoogleAuthService } from './services/google-auth-service';
import { DriveCloudService } from './services/drive-service';
import { DriveMCPServer } from './services/mcp-server';
import { PlanService } from './services/plan-service';
import { HooksService } from './services/hooks-service';
import { FormatterService } from './services/formatter-service';
import { setFormatHook, setPreviewToolsProvider, setStepSnapshotProvider, setSpawnAgentProvider } from './services/universal-tools';
import { SpecService } from './services/spec-service';
import { SemanticIndexService } from './services/semantic-index-service';
import { RepoMapService } from './services/repo-map-service';
import { McpClientService } from './services/mcp-client-service';
import { ParallelAgentService } from './services/parallel-agent-service';
import { NextEditService } from './services/next-edit-service';
import { ParallelRunner } from './services/parallel-runner';
import { UsageService } from './services/usage-service';
import { PermissionModeService } from './services/permission-mode-service';
import { SandboxService } from './services/sandbox-service';
import { scanForSecrets } from './services/secret-scanner';
import { SchedulesService } from './services/schedules-service';
import { PluginsService } from './services/plugins-service';
import { RecipesService } from './services/recipes-service';
import { AcpClientService } from './services/acp-client-service';
import { execFile } from 'child_process';
import { NVIDIA_NIM_BASE_URL } from './services/nvidia-agent-service';
import { setAgentCommandGate, setStopGateHook, setPreviewGateHook, setReviewGateHook } from './services/agent-runtime';

function log(msg: string) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync('main_runtime.log', line);
  console.log(msg);
}

process.on('uncaughtException', (err: any) => {
  const errMsg = err?.message || String(err);
  if (
    errMsg.includes('ECONNRESET') ||
    errMsg.includes('EPIPE') ||
    errMsg.includes('socket hang up') ||
    errMsg.includes('ERR_STREAM_PREMATURE_CLOSE')
  ) {
    log(`[TRANSIENT STREAM CLOSE ABSORBED]: ${errMsg}`);
    return;
  }
  log(`UNCAUGHT EXCEPTION: ${err.stack || err}`);
});

process.on('unhandledRejection', (reason) => {
  log(`UNHANDLED REJECTION: ${reason}`);
});

let mainWindow: BrowserWindow | null = null;

const settingsStore = new SettingsStore();
const googleAuthService = new GoogleAuthService();
const nvidiaAgentService = new NvidiaAgentService(settingsStore);
const terminalService = new TerminalService();
const gitService = new GitService();
// Shadow-git checkpoints (#5): private per-workspace repos under userData
// so checkpoints/rollback work in folders that are not git repositories.
try {
  gitService.setShadowBaseDir(path.join(app.getPath('userData'), 'shadow-repos'));
} catch {}

// Run trajectories (#9): one JSONL per agent run under userData.
try {
  setTrajectoryBaseDir(path.join(app.getPath('userData'), 'trajectories'));
} catch {}
const memoryService = new MemoryService();
const fsService = new FsService();
const securityService = new SecurityService();
const projectScannerService = new ProjectScannerService();
const previewService = new PreviewService();
const searchService = new SearchService();
const testService = new TestService();

const authService = new AuthService();
const driveService = new DriveCloudService(authService);
const driveMCPServer = new DriveMCPServer(driveService, authService);

// Phase A–C feature services
const planService = new PlanService();
const hooksService = new HooksService();
const specService = new SpecService();
const semanticIndexService = new SemanticIndexService();
const repoMapService = new RepoMapService();
const mcpClientService = new McpClientService();
const parallelAgentService = new ParallelAgentService();
const nextEditService = new NextEditService();
const parallelRunner = new ParallelRunner(settingsStore);
const permissionModeService = new PermissionModeService();
const sandboxService = new SandboxService();
const schedulesService = new SchedulesService();
const pluginsService = new PluginsService();
const recipesService = new RecipesService();
const acpClientService = new AcpClientService();
let schedulerTimer: NodeJS.Timeout | null = null;
function startScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    schedulesService
      .tick(async (job) => {
        const r = await parallelRunner.runParallel(['researcher'], job.task, repoMapService.render(20));
        return r.merged;
      })
      .catch(() => {});
  }, 30_000);
}
let usageService: UsageService | null = null;
function getUsageService(): UsageService {
  if (!usageService) {
    let base = process.cwd();
    try {
      base = app.getPath('userData');
    } catch {}
    usageService = new UsageService(base);
  }
  return usageService;
}

function configureAiFeatureServices(): void {
  const key = settingsStore.getNvidiaApiKey();
  semanticIndexService.configure({
    baseUrl: NVIDIA_NIM_BASE_URL,
    apiKey: key,
    embedModel: 'nvidia/nv-embedqa-e5-v5',
    rerankModel: 'nvidia/nv-rerankqa-mistral-4b-v3',
  });
  nextEditService.configure({
    baseUrl: NVIDIA_NIM_BASE_URL,
    apiKey: key,
    model: settingsStore.getModelForRole('coder'),
  });
}

securityService.setSandboxChecker((cmd: string) => sandboxService.checkCommand(cmd));

// Shell-command gate for the agent (Finding E-1 companion): shell access is
// inherently unjailed, so agent bash/run_command calls are governed here —
// permission-mode decision first (plan mode denies, per-tool rules apply),
// then SecurityService.requestApproval for anything that must ask (sandbox
// blocklist -> CRITICAL auto-block -> LOW auto-allow -> approval modal).
setAgentCommandGate(async ({ command }) => {
  // Tool-call inspector (#19): an independent deterministic rule layer
  // runs FIRST — deny blocks outright, ask forces the approval modal even
  // when the permission mode would allow the command.
  const finding = inspectShellCommand(command);
  if (finding.verdict === 'deny') {
    return { allowed: false, reason: `blocked by tool-call inspector [${finding.rule}]: ${finding.reason}` };
  }
  const risk = securityService.classifyRisk(command);
  const decision = permissionModeService.decide({ tool: 'bash', kind: 'command', risk });
  if (decision === 'deny' && finding.verdict !== 'ask') {
    return { allowed: false, reason: `permission mode "${permissionModeService.getState().mode}" denies ${risk}-risk commands` };
  }
  if (decision === 'ask' || finding.verdict === 'ask') {
    const ok = await securityService.requestApproval(
      command,
      finding.verdict === 'ask'
        ? `Inspector [${finding.rule}]: ${finding.reason}`
        : 'The agent wants to run a shell command in your workspace.'
    );
    return { allowed: ok, reason: ok ? undefined : 'not approved (denied, sandbox-blocked, or critical risk)' };
  }
  return { allowed: true };
});

// Blocking Stop hooks (best-agent #1): the completion gate runs the
// workspace's Stop hooks as a veto — a failing project test suite makes
// "completed" impossible and feeds the hook output back as the correction.
setStopGateHook(async (workspaceDir) => {
  hooksService.setWorkspace(workspaceDir);
  const result = await hooksService.runGate('Stop', { toolName: 'agent-run' });
  return { blocked: result.blocked, output: result.outputs.join('\n') };
});

// Auto-format on write (best-agent #12): after the agent writes/edits a
// file, the project formatter (settings command template, else a locally
// installed Prettier the project actually uses) runs over that file.
const formatterService = new FormatterService();
setFormatHook(async (workspaceDir, absFile) => {
  formatterService.setSettings(settingsStore.getFormatterSettings());
  return formatterService.formatFile(workspaceDir, absFile);
});

// Preview tools (best-agent #4): the agent gets preview_start /
// preview_console / preview_screenshot backed by the real PreviewService;
// screenshots are captured with an offscreen window rendering the page.
setPreviewToolsProvider({
  start: async (workspaceDir) => {
    previewService.setWorkspaceRoot(workspaceDir);
    previewService.startServer();
    return { url: previewService.getPreviewUrl() };
  },
  console: async () => previewService.getConsoleEntries(),
  screenshot: async (workspaceDir) => {
    previewService.setWorkspaceRoot(workspaceDir);
    previewService.startServer();
    const url = previewService.getPreviewUrl();
    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 800,
      webPreferences: { offscreen: true, contextIsolation: true, nodeIntegration: false },
    });
    try {
      await win.loadURL(url);
      await new Promise((r) => setTimeout(r, 600));
      const image = await win.webContents.capturePage();
      const size = image.getSize();
      const outDir = path.join(workspaceDir, '.monoagent');
      fs.mkdirSync(outDir, { recursive: true });
      const outPath = path.join(outDir, 'preview-screenshot.png');
      fs.writeFileSync(outPath, image.toPNG());
      return { path: outPath, width: size.width, height: size.height };
    } finally {
      try { win.destroy(); } catch {}
    }
  },
});
setPreviewGateHook(async ({ filesChanged }) => ({
  available: true,
  webFilesTouched: filesChanged.some((f) => /\.(html?|css|jsx?|tsx?|vue|svelte)$/i.test(f)),
}));

// Cross-model review gate (best-agent #8): before a run with file changes
// may complete, the Reviewer role model reviews the actual diff; blocking
// findings reopen the run with the findings as the correction prompt.
setReviewGateHook(async (info) => nvidiaAgentService.reviewDiff(info));

// Step-level snapshots (best-agent #11): before every mutating tool batch
// the runtime snapshots the workspace (shadow git — works in any folder);
// the agent's undo_last_step tool reverts to the most recent snapshot.
setStepSnapshotProvider({
  snapshot: (workspaceDir, label) => gitService.createShadowCheckpoint(workspaceDir, label),
  revert: (workspaceDir, id) => gitService.rollbackShadowCheckpoint(workspaceDir, id),
});

// Subagent spawning (best-agent #7): the lead delegates self-contained
// tasks; the NVIDIA service runs them in isolated worktrees and merges
// the file changes back, returning only a summary.
setSpawnAgentProvider({
  spawn: (info) => nvidiaAgentService.spawnSubagent(info),
});

function setFeatureWorkspace(root: string): void {
  if (!root) return;
  planService.setWorkspace(root);
  hooksService.setWorkspace(root);
  specService.setWorkspace(root);
  semanticIndexService.setWorkspace(root);
  repoMapService.setWorkspace(root);
  mcpClientService.setWorkspace(root);
  parallelAgentService.setWorkspace(root);
  permissionModeService.setWorkspace(root);
  sandboxService.setWorkspace(root);
  schedulesService.setWorkspace(root);
  pluginsService.setWorkspace(root);
  recipesService.setWorkspace(root);
  configureAiFeatureServices();
  startScheduler();
}

// Pre-initialize active workspace root from persistent memory for instant terminal & daemon alignment
try {
  const savedProjects = memoryService.getProjects();
  if (savedProjects.length > 0 && savedProjects[0]?.path && fs.existsSync(savedProjects[0].path)) {
    const defaultRoot = savedProjects[0].path;
    log(`Pre-initializing workspace root on startup: ${defaultRoot}`);
    fsService.setWorkspaceRoot(defaultRoot);
    terminalService.setWorkspaceRoot(defaultRoot);
    previewService.setWorkspaceRoot(defaultRoot);
    testService.setWorkspaceRoot(defaultRoot);
  }
} catch (e: any) {
  log(`Pre-init workspace root skipped: ${e.message}`);
}

function createWindow() {
  log('Creating main BrowserWindow...');
  try {
    const iconPath = process.platform === 'win32'
      ? path.join(__dirname, '../../resources/icon.ico')
      : path.join(__dirname, '../../resources/icon.png');

    mainWindow = new BrowserWindow({
      width: 1400,
      height: 900,
      minWidth: 1024,
      minHeight: 700,
      backgroundColor: '#070b15',
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: '#070b15',
        symbolColor: '#94a3b8',
        height: 38,
      },
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        // sandbox stays false: the tsc-built preload does require("../shared/types"),
        // which Electron's sandboxed preload loader forbids — with sandbox:true the
        // bridge (window.monoagent) never registers (verified live, Section F).
        // Flip only after the preload is bundled to a single file.
        sandbox: false,
        webviewTag: true,
      },
    });

    const devServerUrl = process.env.VITE_DEV_SERVER_URL;
    const prodHtml = path.join(__dirname, '../renderer/index.html');

    log(`Checking entry: dev=${devServerUrl}, prodHtml=${prodHtml} (exists=${fs.existsSync(prodHtml)})`);

    if (devServerUrl && devServerUrl.startsWith('http')) {
      mainWindow.loadURL(devServerUrl).catch(() => {
        log('Dev server unreachable, loading production HTML bundle.');
        mainWindow?.loadFile(prodHtml);
      });
    } else {
      mainWindow.loadFile(prodHtml);
    }

    mainWindow.webContents.on('console-message', (e, level, message, line, sourceId) => {
      log(`[RENDERER CONSOLE] [${level}] ${message} (${sourceId}:${line})`);
    });

    mainWindow.webContents.on('render-process-gone', (e, details) => {
      log(`[RENDER PROCESS GONE]: ${JSON.stringify(details)}`);
    });

    mainWindow.webContents.on('did-finish-load', () => {
      log('Window content finished loading.');
    });

    mainWindow.webContents.on('did-fail-load', (e, code, desc) => {
      log(`Window load failed: ${code} ${desc}`);
    });

    mainWindow.on('closed', () => {
      log('Window closed.');
      mainWindow = null;
      terminalService.killAll();
      nvidiaAgentService.abortCurrentRun();
      googleAuthService.cancelLogin();
      previewService.stopServer();
    });
  } catch (err: any) {
    log(`createWindow error: ${err.stack || err}`);
  }
}

function registerIpcHandlers() {
  log('Registering IPC handlers...');

  // Live File System change broadcast
  fsService.onFileChange((data) => {
    mainWindow?.webContents.send(IPC_CHANNELS.FS_WATCH_CHANGES, data);
  });

  ipcMain.handle(IPC_CHANNELS.PROJECT_SCAN_MANIFEST, (_, projectPath: string) =>
    projectScannerService.scanProject(projectPath)
  );
  ipcMain.handle(IPC_CHANNELS.GIT_LOG, (_, { cwd, limit }: { cwd: string; limit?: number }) =>
    gitService.getLog(cwd, limit)
  );
  ipcMain.handle(IPC_CHANNELS.NVIDIA_GET_MODELS, (_, candidateKey?: string) =>
    nvidiaAgentService.getModels(candidateKey)
  );

  // Settings & NVIDIA Model Command Center
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => settingsStore.getPublicSettings());
  ipcMain.handle(IPC_CHANNELS.SETTINGS_SAVE, (_, update) => settingsStore.updateSettings(update));
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_TEST_NVIDIA,
    (_, payload?: string | { candidateKey?: string; keyId?: string }) => {
      if (payload && typeof payload === 'object') {
        if (payload.keyId) return nvidiaAgentService.testConnectionForKeyId(payload.keyId);
        return nvidiaAgentService.testConnection(payload.candidateKey);
      }
      return nvidiaAgentService.testConnection(payload);
    }
  );

  // Prompt Dispatch: NVIDIA is the only AI engine.
  ipcMain.handle(
    IPC_CHANNELS.AGENT_RUN_PROMPT,
    async (
      _,
      {
        projectPath,
        prompt,
        model,
        images,
        history,
        specialistRole,
        agentMode,
      }: {
        projectPath: string;
        prompt: string;
        model?: string;
        images?: string[];
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
        specialistRole?: string;
        agentMode?: string;
      }
    ) => {
      const effectiveDir = projectPath || fsService.getWorkspaceRoot() || process.cwd();
      setFeatureWorkspace(effectiveDir);
      const emitEvent = (event: any) => {
        if (event?.type === 'tokens') {
          try {
            getUsageService().record({
              model: model || settingsStore.getModelForRole(specialistRole) || 'unknown',
              promptTokens: Number(event.prompt || 0),
              completionTokens: Number(event.completion || 0),
              taskLabel: (prompt || '').slice(0, 80),
            });
          } catch {}
        }
        mainWindow?.webContents.send(IPC_CHANNELS.AGENT_STREAM_EVENT, event);
      };
      // Budget cap (feature 47): refuse clearly when the session budget is exhausted.
      const budgetBlock = getUsageService().budgetBlockMessage();
      if (budgetBlock) {
        emitEvent({ type: 'text', content: budgetBlock });
        return { success: false, output: budgetBlock };
      }
      // PreToolUse hooks (feature 5) can block a run.
      try {
        const hookResult = await hooksService.run('PreToolUse', { toolName: 'agent-run', content: prompt });
        if (hookResult.blocked) {
          const msg = `Run blocked by a PreToolUse hook.\n${hookResult.outputs.join('\n')}`;
          emitEvent({ type: 'text', content: msg });
          return { success: false, output: msg };
        }
      } catch {}
      // Plan Mode (feature 1) + Plan permission mode (feature 45): read-only gate.
      const planGate = planService.isPlanMode() || permissionModeService.isPlanMode();
      const effectivePrompt = planGate
        ? `[PLAN MODE — READ-ONLY]\nDo NOT create, edit or delete any files, and do NOT run mutating commands. Explore the workspace read-only and produce: (1) a detailed step-by-step plan, (2) a todo checklist where each line starts with "- [ ]", (3) risks and open questions.\n\nUSER TASK:\n${prompt}`
        : prompt;
      const result = await nvidiaAgentService.runPrompt(effectiveDir, effectivePrompt, model, emitEvent, 0, {
        history,
        images,
        specialistRole,
        agentMode,
      });
      // Stop hooks: for a COMPLETED run they already executed inside the
      // completion gate as a blocking check (best-agent #1) — running them
      // again here would double-execute the user's test suites. For every
      // other ending they still fire once, as a notification.
      try {
        if ((result as any)?.status !== 'completed') {
          await hooksService.run('Stop', { toolName: 'agent-run', content: (prompt || '').slice(0, 200) });
        }
      } catch {}
      return result;
    }
  );

  ipcMain.handle(IPC_CHANNELS.AGENT_ABORT, () => {
    nvidiaAgentService.abortCurrentRun();
  });

  ipcMain.handle(IPC_CHANNELS.AGENT_RESET_SESSION, () => {
    nvidiaAgentService.abortCurrentRun();
  });

  ipcMain.handle(IPC_CHANNELS.FS_OPEN_DIRECTORY_DIALOG, async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;

    const dirPath = result.filePaths[0];
    fsService.setWorkspaceRoot(dirPath);
    previewService.setWorkspaceRoot(dirPath);
    terminalService.setWorkspaceRoot(dirPath);
    setFeatureWorkspace(dirPath);

    const project: Project = {
      id: Buffer.from(dirPath).toString('base64').substring(0, 16),
      name: path.basename(dirPath),
      path: dirPath,
      lastOpenedAt: Date.now(),
      createdAt: Date.now(),
    };
    memoryService.saveProject(project);

    return project;
  });

  ipcMain.handle(IPC_CHANNELS.FS_SET_WORKSPACE_ROOT, (_, root: string) => {
    fsService.setWorkspaceRoot(root);
    previewService.setWorkspaceRoot(root);
    terminalService.setWorkspaceRoot(root);
    testService.setWorkspaceRoot(root);
    setFeatureWorkspace(root);
  });

  ipcMain.handle('fs:get-workspace-root', () => {
    return fsService.getWorkspaceRoot();
  });

  ipcMain.handle(IPC_CHANNELS.AGENT_SYNC_FILES, (_, { projectPath, text, prompt }: { projectPath: string; text: string; prompt?: string }) => {
    const effectiveDir = projectPath || fsService.getWorkspaceRoot() || process.cwd();
    return CodeArtifactWriter.syncFilesToDisk(text, effectiveDir, prompt);
  });

  ipcMain.handle(IPC_CHANNELS.FS_READ_DIRECTORY, (_, dirPath: string) => {
    return fsService.readDirectory(dirPath);
  });

  ipcMain.handle(IPC_CHANNELS.FS_READ_FILE, (_, filePath: string) => {
    return fsService.readFile(filePath);
  });

  ipcMain.handle(IPC_CHANNELS.FS_READ_IMAGE, (_, filePath: string) => {
    return fsService.readImage(filePath);
  });

  ipcMain.handle(IPC_CHANNELS.FS_WRITE_FILE, (_, { filePath, content }: { filePath: string; content: string }) => {
    // Secret scanner (feature 48): block writes that would leak credential-shaped strings.
    const findings = scanForSecrets(content || '');
    if (findings.length > 0) {
      const first = findings[0];
      throw new Error(
        `Secret scanner blocked this write: ${first.kind} detected at line ${first.line} (${first.redacted}). Remove the credential and use the NVIDIA Command Center key vault instead.`
      );
    }
    return fsService.writeFile(filePath, content);
  });

  ipcMain.handle(IPC_CHANNELS.FS_DELETE_FILE, (_, filePath: string) => {
    return fsService.deleteFile(filePath);
  });

  ipcMain.handle(
    IPC_CHANNELS.FS_RENAME_PATH,
    (_, { oldPath, newPath }: { oldPath: string; newPath: string }) => {
      return fsService.renamePath(oldPath, newPath);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.FS_SAVE_ATTACHMENT,
    (_, { projectPath, fileName, dataUrl }: { projectPath: string; fileName: string; dataUrl: string }) => {
      return fsService.saveAttachment(projectPath, fileName, dataUrl);
    }
  );

  ipcMain.handle(IPC_CHANNELS.FS_REVEAL_IN_EXPLORER, (_, filePath: string) => {
    shell.showItemInFolder(filePath);
    return true;
  });

  ipcMain.handle('fs:export-zip', (_, projectPath: string) => {
    return fsService.exportZip(projectPath);
  });

  // AST Codebase Indexer (@codebase context)
  ipcMain.handle('codebase:index', (_, projectPath: string) => {
    return astCodebaseIndexer.indexWorkspace(projectPath);
  });

  ipcMain.handle('codebase:summary', (_, projectPath: string) => {
    return astCodebaseIndexer.getCodebaseSummary(projectPath);
  });

  // ===== Phase A–C feature handlers =====
  ipcMain.handle(IPC_CHANNELS.PLAN_GET_STATE, () => ({
    planMode: planService.isPlanMode(),
    todos: planService.getTodos(),
  }));
  ipcMain.handle(IPC_CHANNELS.PLAN_SET_MODE, (_, on: boolean) => {
    planService.setPlanMode(Boolean(on));
    return planService.isPlanMode();
  });
  ipcMain.handle(IPC_CHANNELS.PLAN_SAVE_TODOS, (_, items: unknown[]) => planService.saveTodos(items));
  ipcMain.handle(IPC_CHANNELS.PLAN_SET_TODOS, (_, items: Array<{ title: string; specialist?: string }>) =>
    planService.setTodos(Array.isArray(items) ? items : [])
  );
  ipcMain.handle(IPC_CHANNELS.PLAN_UPDATE_TODO, (_, { id, status }: { id: string; status: any }) =>
    planService.updateTodo(id, status)
  );
  ipcMain.handle(IPC_CHANNELS.PLAN_CLEAR_COMPLETED, () => planService.clearCompleted());
  ipcMain.handle(
    IPC_CHANNELS.PLAN_CONTEXT_STATS,
    (
      _,
      payload: { historyChars: number; contextLimit: number }
    ) =>
      planService.getContextStats({
        systemChars: 6000,
        memoryChars: 2000,
        historyChars: Number(payload?.historyChars || 0),
        toolChars: 1500,
        contextLimit: Number(payload?.contextLimit || 131072),
      })
  );
  ipcMain.handle(
    IPC_CHANNELS.PLAN_COMPACT,
    (_, payload: { history: Array<{ role: string; content: string }>; focus?: string }) =>
      planService.compactHistory(Array.isArray(payload?.history) ? payload.history : [], payload?.focus)
  );
  ipcMain.handle(IPC_CHANNELS.WEB_FETCH, async (_, url: string) => {
    const target = String(url || '');
    if (!/^https?:\/\//i.test(target)) throw new Error('web:fetch requires an http(s) URL.');
    const res = await fetch(target, { headers: { 'User-Agent': 'MonoAgent/1.1' } });
    if (!res.ok) throw new Error(`web:fetch HTTP ${res.status}`);
    const html = await res.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return text.slice(0, 6000);
  });
  ipcMain.handle(IPC_CHANNELS.HOOKS_LIST, () => hooksService.list());
  ipcMain.handle(IPC_CHANNELS.HOOKS_SAVE, (_, hooks: any[]) => hooksService.save(Array.isArray(hooks) ? hooks : []));
  ipcMain.handle(IPC_CHANNELS.SPEC_GET_STATE, () => specService.getState());
  ipcMain.handle(IPC_CHANNELS.SPEC_START, (_, { feature, requirementsMd }: { feature: string; requirementsMd: string }) =>
    specService.start(feature, requirementsMd)
  );
  ipcMain.handle(
    IPC_CHANNELS.SPEC_APPROVE,
    (_, payload: { designMd?: string; tasksMd?: string }) => specService.approveStage(payload?.designMd, payload?.tasksMd)
  );
  ipcMain.handle(IPC_CHANNELS.SPEC_READ_DOC, (_, name: any) => specService.readDoc(name));

  ipcMain.handle(IPC_CHANNELS.SEMANTIC_INDEX, async () => {
    configureAiFeatureServices();
    return semanticIndexService.indexWorkspace();
  });
  ipcMain.handle(IPC_CHANNELS.SEMANTIC_SEARCH, async (_, query: string) => {
    configureAiFeatureServices();
    const hits = await semanticIndexService.search(query, 8);
    return semanticIndexService.rerank(query, hits);
  });
  ipcMain.handle(IPC_CHANNELS.SEMANTIC_STATS, () => semanticIndexService.stats());
  ipcMain.handle(IPC_CHANNELS.REPOMAP_BUILD, async () => {
    const entries = repoMapService.build();
    // Rust PageRank refresh for large graphs (no-op when core unavailable).
    await repoMapService.refreshRanksRust();
    return entries;
  });
  ipcMain.handle(IPC_CHANNELS.DIFF_HUNKS, async (_, { oldText, newText }: { oldText: string; newText: string }) => {
    const { rustCore } = await import('./services/agent-runtime.js');
    return rustCore.diffHunks(oldText || '', newText || '');
  });
  ipcMain.handle(IPC_CHANNELS.RUST_STATUS, async () => {
    const { rustCore } = await import('./services/agent-runtime.js');
    return { available: await rustCore.isAvailable(), path: rustCore.binaryPath() };
  });
  // NOTE: context_pack was benchmarked in Round 2 (JS 0.2 ms vs Rust 5.7 ms —
  // RPC overhead dominates a trivial string op) and DROPPED from the wiring;
  // context assembly stays in TS. The Rust method remains in the binary but
  // is intentionally unused.
  ipcMain.handle(IPC_CHANNELS.REPOMAP_RENDER, () => repoMapService.render());

  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_LIST_SERVERS, () => mcpClientService.listServers());
  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_SAVE_SERVERS, (_, servers: any[]) =>
    mcpClientService.saveServers(Array.isArray(servers) ? servers : [])
  );
  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_CONNECT, (_, serverId: string) => mcpClientService.connect(serverId));
  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_DISCONNECT, (_, serverId: string) => mcpClientService.disconnect(serverId));
  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_LIST_TOOLS, () => mcpClientService.listTools());
  ipcMain.handle(
    IPC_CHANNELS.MCP_CLIENT_CALL_TOOL,
    (_, { serverId, toolName, args }: { serverId: string; toolName: string; args: Record<string, unknown> }) =>
      mcpClientService.callTool(serverId, toolName, args || {})
  );
  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_STATUS, () => mcpClientService.status());

  ipcMain.handle(IPC_CHANNELS.WORKTREE_CREATE, (_, task: string) => parallelAgentService.createWorktree(task));
  ipcMain.handle(IPC_CHANNELS.WORKTREE_LIST, () => parallelAgentService.listWorktrees());
  ipcMain.handle(IPC_CHANNELS.WORKTREE_REMOVE, (_, { id, force }: { id: string; force?: boolean }) =>
    parallelAgentService.removeWorktree(id, force)
  );

  ipcMain.handle(IPC_CHANNELS.NEXTEDIT_PREDICT, async (_, input: any) => {
    configureAiFeatureServices();
    return nextEditService.predictNextEdit(input);
  });
  ipcMain.handle(IPC_CHANNELS.NEXTEDIT_GHOST, async (_, input: any) => {
    configureAiFeatureServices();
    return nextEditService.ghostComplete(input);
  });

  ipcMain.handle(
    IPC_CHANNELS.PARALLEL_RUN,
    async (_, { roles, task, context }: { roles: string[]; task: string; context?: string }) => {
      const ctx = context || repoMapService.render(30);
      return parallelRunner.runParallel(Array.isArray(roles) && roles.length ? roles : ['architect', 'researcher', 'reviewer'], task, ctx);
    }
  );

  // Architect/Editor split (feature 17): architect plans (plan-gated prompt), editor model implements.
  ipcMain.handle(
    IPC_CHANNELS.AGENT_RUN_SPLIT,
    async (_, { projectPath, prompt }: { projectPath: string; prompt: string }) => {
      const effectiveDir = projectPath || fsService.getWorkspaceRoot() || process.cwd();
      setFeatureWorkspace(effectiveDir);
      const emitEvent = (event: any) => mainWindow?.webContents.send(IPC_CHANNELS.AGENT_STREAM_EVENT, event);
      const planRes = await nvidiaAgentService.runPrompt(
        effectiveDir,
        `[ARCHITECT PHASE — PLAN ONLY]\nDo NOT create, edit or delete files. Produce a precise implementation plan with file names and steps for this task:\n\n${prompt}`,
        settingsStore.getModelForRole('architect'),
        emitEvent,
        0,
        { specialistRole: 'architect', planOnly: true }
      );
      // Never run the editor phase on an empty/failed plan — that silently
      // turned a failed architect phase into a fake "implemented" run.
      if (!planRes?.success || !(planRes?.output || '').trim()) {
        return {
          success: false,
          status: 'failed',
          output:
            'Architect phase produced no usable plan, so the editor phase was not started. Please retry the split run.',
          remainingTodos: [],
        };
      }
      const planText = (planRes?.output || '').slice(0, 6000);
      const editRes = await nvidiaAgentService.runPrompt(
        effectiveDir,
        `[EDITOR PHASE]\nImplement the task below by following the architect plan. Create/edit the actual files.\n\nTASK:\n${prompt}\n\nARCHITECT PLAN:\n${planText}`,
        settingsStore.getModelForRole('coder'),
        emitEvent,
        0,
        { specialistRole: 'coder' }
      );
      return editRes;
    }
  );

  ipcMain.handle(IPC_CHANNELS.USAGE_SUMMARY, () => getUsageService().summary());
  ipcMain.handle(IPC_CHANNELS.USAGE_SET_BUDGET, (_, tokens: number) => getUsageService().setBudget(Number(tokens || 0)));
  ipcMain.handle(IPC_CHANNELS.USAGE_RESET_SESSION, () => getUsageService().resetSession());
  ipcMain.handle(IPC_CHANNELS.PERM_GET, () => permissionModeService.getState());
  ipcMain.handle(IPC_CHANNELS.PERM_SET_MODE, (_, mode: any) => permissionModeService.setMode(mode));
  ipcMain.handle(IPC_CHANNELS.PERM_SET_RULES, (_, rules: any[]) => permissionModeService.setRules(Array.isArray(rules) ? rules : []));
  ipcMain.handle(IPC_CHANNELS.SANDBOX_CHECK, (_, command: string) => sandboxService.checkCommand(command));
  ipcMain.handle(IPC_CHANNELS.SECRETS_SCAN, (_, content: string) => scanForSecrets(content || ''));

  // ===== Phase B–C handlers: schedules / plugins / bundles / web search / GitHub / CI =====
  ipcMain.handle(IPC_CHANNELS.SCHEDULES_LIST, () => schedulesService.list());
  ipcMain.handle(IPC_CHANNELS.SCHEDULES_ADD, (_, job: any) =>
    schedulesService.add({
      name: String(job?.name || 'Job'),
      task: String(job?.task || ''),
      intervalMinutes: Math.max(1, Number(job?.intervalMinutes || 60)),
      enabled: job?.enabled !== false,
    })
  );
  ipcMain.handle(IPC_CHANNELS.SCHEDULES_REMOVE, (_, id: string) => schedulesService.remove(id));
  ipcMain.handle(IPC_CHANNELS.SCHEDULES_RUN_NOW, async () =>
    schedulesService.tick(async (job) => {
      const r = await parallelRunner.runParallel(['researcher'], job.task, repoMapService.render(20));
      return r.merged;
    })
  );

  ipcMain.handle(IPC_CHANNELS.PLUGINS_LIST, () => pluginsService.list());
  // Hub blocks (#16): single-file skill/rule/prompt import & export.
  ipcMain.handle('plugins:export-block', (_, input: { blockType: string; name: string; description?: string; content: string }) =>
    pluginsService.buildBlock(input)
  );
  ipcMain.handle('plugins:import-block', (_, jsonText: string) => pluginsService.importBlock(jsonText));
  ipcMain.handle(IPC_CHANNELS.PLUGINS_INSTALL, (_, sourceDir: string) => pluginsService.installFromFolder(sourceDir));
  ipcMain.handle(IPC_CHANNELS.PLUGINS_TOGGLE, (_, { id, enabled }: { id: string; enabled: boolean }) => {
    const plugins = pluginsService.setEnabled(id, enabled);
    if (enabled) {
      const plugin = plugins.find((p) => p.id === id);
      if (plugin) {
        // Merge plugin hooks + MCP servers into live configs.
        if (plugin.manifest.hooks?.length) {
          const existing = hooksService.list();
          const merged = [
            ...existing,
            ...plugin.manifest.hooks.map((h, i) => ({
              id: `plugin_${id}_${i}`,
              event: h.event as any,
              command: h.command,
              enabled: true,
            })),
          ];
          hooksService.save(merged.filter((h, idx, arr) => arr.findIndex((x) => x.id === h.id) === idx));
        }
        if (plugin.manifest.mcpServers?.length) {
          const existing = mcpClientService.listServers();
          const merged = [
            ...existing,
            ...plugin.manifest.mcpServers.map((s, i) => ({
              id: `plugin_${id}_mcp_${i}`,
              name: s.name,
              command: s.command,
              args: s.args || [],
              scope: 'project' as const,
              enabled: true,
            })),
          ];
          mcpClientService.saveServers(merged.filter((s, idx, arr) => arr.findIndex((x) => x.id === s.id) === idx));
        }
      }
    }
    return plugins;
  });

  ipcMain.handle(IPC_CHANNELS.BUNDLE_EXPORT, () => {
    const root = fsService.getWorkspaceRoot() || process.cwd();
    const bundle = {
      kind: 'monoagent-bundle',
      version: 1,
      exportedAt: Date.now(),
      roleModels: settingsStore.getPublicSettings().roleModels,
      hooks: hooksService.list(),
      mcpServers: mcpClientService.listServers(),
      permissions: permissionModeService.getState(),
    };
    const dest = path.join(root, '.monoagent', 'monoagent-bundle.json');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, JSON.stringify(bundle, null, 2), 'utf-8');
    return { path: dest, bundle };
  });
  ipcMain.handle(IPC_CHANNELS.BUNDLE_IMPORT, () => {
    const root = fsService.getWorkspaceRoot() || process.cwd();
    const src = path.join(root, '.monoagent', 'monoagent-bundle.json');
    if (!fs.existsSync(src)) throw new Error(`No bundle found at ${src}`);
    const bundle = JSON.parse(fs.readFileSync(src, 'utf-8'));
    if (bundle.roleModels) settingsStore.updateSettings({ roleModels: bundle.roleModels });
    if (Array.isArray(bundle.hooks)) hooksService.save(bundle.hooks);
    if (Array.isArray(bundle.mcpServers)) mcpClientService.saveServers(bundle.mcpServers);
    if (bundle.permissions) {
      permissionModeService.setMode(bundle.permissions.mode || 'ask');
      if (Array.isArray(bundle.permissions.rules)) permissionModeService.setRules(bundle.permissions.rules);
    }
    return { imported: true, path: src };
  });

  ipcMain.handle(IPC_CHANNELS.WEB_SEARCH, async (_, query: string) => {
    const q = String(query || '').trim();
    if (!q) throw new Error('Empty search query.');
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
      headers: { 'User-Agent': 'MonoAgent/1.1' },
    });
    if (!res.ok) throw new Error(`Web search HTTP ${res.status}`);
    const html = await res.text();
    const results: Array<{ title: string; url: string; snippet: string }> = [];
    const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
    let m: RegExpExecArray | null;
    const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&[^;]+;/g, ' ').trim();
    while ((m = re.exec(html)) && results.length < 8) {
      let url = m[1];
      const uddg = url.match(/[?&]uddg=([^&]+)/);
      if (uddg) {
        try {
          url = decodeURIComponent(uddg[1]);
        } catch {}
      }
      results.push({ title: strip(m[2]), url, snippet: strip(m[3]).slice(0, 300) });
    }
    return results;
  });

  const ghExec = (args: string[], cwd: string): Promise<string> =>
    new Promise((resolve, reject) => {
      execFile('gh', args, { cwd, timeout: 60_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) reject(new Error(`gh ${args[0]} failed: ${String(stderr || err.message).slice(0, 500)}`));
        else resolve(String(stdout));
      });
    });

  ipcMain.handle(IPC_CHANNELS.GITHUB_ISSUE, async (_, { cwd, issue }: { cwd: string; issue: string }) => {
    const root = cwd || fsService.getWorkspaceRoot() || process.cwd();
    const out = await ghExec(['issue', 'view', String(issue), '--json', 'title,body,url,labels'], root);
    return JSON.parse(out);
  });
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_CREATE_PR,
    async (_, { cwd, title, body, draft }: { cwd: string; title: string; body?: string; draft?: boolean }) => {
      const root = cwd || fsService.getWorkspaceRoot() || process.cwd();
      const args = ['pr', 'create', '--title', String(title || 'MonoAgent changes'), '--body', String(body || 'Created by MonoAgent')];
      if (draft !== false) args.push('--draft');
      const url = await ghExec(args, root);
      return { url: url.trim() };
    }
  );
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_REVIEW_PR,
    async (_, { cwd, pr, post }: { cwd: string; pr: string; post?: boolean }) => {
      const root = cwd || fsService.getWorkspaceRoot() || process.cwd();
      const diff = await ghExec(['pr', 'diff', String(pr)], root);
      const r = await parallelRunner.runParallel(
        ['reviewer'],
        `Review this pull request diff. List blocking issues, risks and a verdict.`,
        diff.slice(0, 14000)
      );
      const review = r.merged;
      let posted = false;
      if (post) {
        await ghExec(['pr', 'comment', String(pr), '--body', review.slice(0, 6000)], root);
        posted = true;
      }
      return { review, posted };
    }
  );
  ipcMain.handle(IPC_CHANNELS.CI_WATCH_ONCE, async (_, { cwd }: { cwd: string }) => {
    const root = cwd || fsService.getWorkspaceRoot() || process.cwd();
    const out = await ghExec(['run', 'list', '--limit', '3', '--json', 'name,status,conclusion,url,createdAt'], root);
    const runs = JSON.parse(out);
    const failed = Array.isArray(runs) ? runs.find((r: any) => r.conclusion === 'failure') : null;
    let diagnosis = '';
    if (failed) {
      const r = await parallelRunner.runParallel(
        ['debugger'],
        `Diagnose this failed CI run and propose a concrete fix: ${failed.name} ${failed.url}`,
        repoMapService.render(20)
      );
      diagnosis = r.merged;
    }
    return { runs, failed, diagnosis };
  });

  ipcMain.handle('codebase:search-symbols', (_, { projectPath, query }: { projectPath: string; query: string }) => {
    return astCodebaseIndexer.searchSymbols(projectPath, query);
  });

  ipcMain.handle(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, (_, url: string) => {
    if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
      shell.openExternal(url);
      return true;
    }
    return false;
  });

  ipcMain.handle(
    IPC_CHANNELS.SEARCH_WORKSPACE,
    (_, { workspaceRoot, options }: { workspaceRoot: string; options: any }) => {
      return searchService.searchWorkspace(workspaceRoot, options);
    }
  );

  ipcMain.handle(IPC_CHANNELS.PTY_CREATE, (_, { id, cwd, shell }: { id: string; cwd: string; shell?: string }) => {
    return terminalService.createTerminal(id, cwd, shell);
  });

  ipcMain.handle(IPC_CHANNELS.PTY_WRITE, (_, { id, data }: { id: string; data: string }) => {
    terminalService.write(id, data);
  });

  ipcMain.handle(IPC_CHANNELS.PTY_RESIZE, (_, { id, cols, rows }: { id: string; cols: number; rows: number }) => {
    terminalService.resize(id, cols, rows);
  });

  ipcMain.handle(IPC_CHANNELS.PTY_KILL, (_, id: string) => {
    terminalService.kill(id);
  });

  ipcMain.handle(IPC_CHANNELS.PTY_GET_SHELLS, () => {
    return terminalService.getAvailableShells();
  });

  terminalService.on('data', (payload) => {
    mainWindow?.webContents.send(IPC_CHANNELS.PTY_DATA, payload);
  });

  ipcMain.handle(IPC_CHANNELS.GIT_STATUS, (_, cwd: string) => gitService.getStatus(cwd));
  ipcMain.handle(IPC_CHANNELS.GIT_STAGE, (_, { cwd, filePath }: { cwd: string; filePath: string }) =>
    gitService.stage(cwd, filePath)
  );
  ipcMain.handle(IPC_CHANNELS.GIT_UNSTAGE, (_, { cwd, filePath }: { cwd: string; filePath: string }) =>
    gitService.unstage(cwd, filePath)
  );
  ipcMain.handle(IPC_CHANNELS.GIT_COMMIT, (_, { cwd, message }: { cwd: string; message: string }) =>
    gitService.commit(cwd, message)
  );
  ipcMain.handle(IPC_CHANNELS.GIT_DIFF, (_, { cwd, filePath }: { cwd: string; filePath?: string }) =>
    gitService.getDiff(cwd, filePath)
  );
  ipcMain.handle(IPC_CHANNELS.GIT_CREATE_CHECKPOINT, (_, { cwd, desc }: { cwd: string; desc: string }) =>
    gitService.createCheckpoint(cwd, desc)
  );
  ipcMain.handle('git:rollback-checkpoint', (_, { cwd, commitHash }: { cwd: string; commitHash?: string }) =>
    gitService.rollbackCheckpoint(cwd, commitHash)
  );
  // Trajectories (#9): list past runs, replay one step by step, or export
  // it as an eval case.
  // ACP client (#18): drive an external ACP-compatible agent over stdio.
  ipcMain.handle(
    'acp:run',
    async (_, opts: { command: string; args?: string[]; cwd: string; prompt: string }) => {
      try {
        const result = await acpClientService.runPrompt({
          command: opts.command,
          args: opts.args || [],
          cwd: opts.cwd || fsService.getWorkspaceRoot() || process.cwd(),
          prompt: opts.prompt,
        });
        return { ok: true, ...result };
      } catch (err: any) {
        return { ok: false, error: err?.message || String(err) };
      }
    }
  );
  // Agent config export/import (#17): one JSON, never includes API keys.
  ipcMain.handle('config:export', () =>
    settingsStore.exportAgentConfig(permissionModeService.getState().mode)
  );
  ipcMain.handle('config:import', (_, jsonText: string) => {
    const result = settingsStore.importAgentConfig(jsonText);
    if (result.permissionMode) {
      permissionModeService.setMode(result.permissionMode as any);
    }
    return result;
  });
  // Recipes (#15): validated parameterised workflows from .monoagent/recipes.
  ipcMain.handle('recipes:list', () => recipesService.listRecipes());
  ipcMain.handle('recipes:render', (_, { id, overrides }: { id: string; overrides?: Record<string, string> }) =>
    recipesService.renderById(id, overrides || {})
  );
  ipcMain.handle('trajectory:list', () => listTrajectories());
  ipcMain.handle('trajectory:get', (_, runId: string) => readTrajectory(runId));
  ipcMain.handle('trajectory:export-eval', (_, runId: string) => trajectoryToEvalCase(runId));
  ipcMain.handle(
    IPC_CHANNELS.GIT_SHOW_FILE,
    (_, { cwd, commitHash, filePath }: { cwd: string; commitHash: string; filePath: string }) =>
      gitService.getFileAtCommit(cwd, commitHash, filePath)
  );
  ipcMain.handle('fs:get-workspace-rules', (_, projectPath: string) =>
    fsService.readWorkspaceRules(projectPath)
  );

  ipcMain.handle('memory:get-projects', () => memoryService.getProjects());
  ipcMain.handle('memory:save-project', (_, project: Project) => memoryService.saveProject(project));
  ipcMain.handle(IPC_CHANNELS.MEMORY_GET_ALL, (_, projectId: string) => memoryService.getMemories(projectId));
  ipcMain.handle(IPC_CHANNELS.MEMORY_SAVE, (_, memory) => memoryService.saveMemory(memory));
  ipcMain.handle(IPC_CHANNELS.MEMORY_DELETE, (_, id: string) => memoryService.deleteMemory(id));
  ipcMain.handle(IPC_CHANNELS.MEMORY_SEARCH, (_, { projectId, query }: { projectId: string; query: string }) =>
    memoryService.searchMemories(projectId, query)
  );
  ipcMain.handle(IPC_CHANNELS.SESSION_LIST, (_, projectPath: string) =>
    memoryService.getChatSessions(projectPath)
  );
  ipcMain.handle(IPC_CHANNELS.SESSION_SAVE, (_, session) => memoryService.saveChatSession(session));
  ipcMain.handle(IPC_CHANNELS.SESSION_DELETE, (_, sessionId: string) =>
    memoryService.deleteChatSession(sessionId)
  );

  securityService.on('approval-needed', (req) => {
    mainWindow?.webContents.send(IPC_CHANNELS.SECURITY_REQUEST_APPROVAL, req);
  });

  ipcMain.handle(IPC_CHANNELS.SECURITY_RESPOND_APPROVAL, (_, { id, approved }: { id: string; approved: boolean }) => {
    securityService.handleResponse(id, approved);
  });

  // Preview & Live Browser
  ipcMain.handle(IPC_CHANNELS.PREVIEW_GET_URL, () => previewService.getPreviewUrl());
  ipcMain.handle(IPC_CHANNELS.PREVIEW_SET_WORKSPACE_ROOT, (_, root: string) => {
    previewService.setWorkspaceRoot(root);
    testService.setWorkspaceRoot(root);
  });
  ipcMain.handle(IPC_CHANNELS.PREVIEW_DETECT_PORTS, () => previewService.detectActivePorts());
  ipcMain.handle('preview:capture-page', async (_, rect?: { x: number; y: number; width: number; height: number }) => {
    if (!mainWindow) return null;
    try {
      const img = rect ? await mainWindow.webContents.capturePage(rect) : await mainWindow.webContents.capturePage();
      return img.toDataURL();
    } catch (e: any) {
      console.error('Failed to capture preview page:', e);
      return null;
    }
  });

  // Autonomous Ultra-Fast Testing Engine & Self-Healing Diagnostics
  ipcMain.handle(IPC_CHANNELS.TEST_DISCOVER, (_, projectPath?: string) => testService.discoverTests(projectPath));
  ipcMain.handle(
    IPC_CHANNELS.TEST_RUN,
    (_, { projectPath, specificFile }: { projectPath?: string; specificFile?: string }) =>
      testService.runTests(projectPath, specificFile)
  );
  ipcMain.handle(IPC_CHANNELS.TEST_TYPECHECK, (_, projectPath?: string) => testService.runTypeCheck(projectPath));

  // 5TB Cloud Drive & Multi-Tenant Auth
  ipcMain.handle(IPC_CHANNELS.AUTH_GET_CURRENT_USER, () => authService.getCurrentUser());
  ipcMain.handle(IPC_CHANNELS.AUTH_LIST_USERS, () => authService.listUsers());
  ipcMain.handle(IPC_CHANNELS.AUTH_SWITCH_USER, (_, userId: string) => authService.switchUser(userId));
  ipcMain.handle(IPC_CHANNELS.AUTH_CREATE_USER, (_, data) => {
    const caller = authService.getCurrentUser();
    return authService.createUser(caller.id, data);
  });

  // Google Account OAuth 2.0 (PKCE) — used only for Cloud Drive sync
  ipcMain.handle(IPC_CHANNELS.GOOGLE_AUTH_STATUS, () => googleAuthService.getStatus());
  ipcMain.handle(
    IPC_CHANNELS.GOOGLE_AUTH_SAVE_CLIENT,
    (_, { clientId, clientSecret }: { clientId: string; clientSecret?: string }) =>
      googleAuthService.saveClientConfig(clientId, clientSecret)
  );
  ipcMain.handle(
    IPC_CHANNELS.GOOGLE_AUTH_LOGIN,
    (_, options?: { label?: string; includeDriveScope?: boolean }) =>
      googleAuthService.signInWithGoogle(options)
  );
  ipcMain.handle(IPC_CHANNELS.GOOGLE_AUTH_CANCEL, () => {
    googleAuthService.cancelLogin();
    return googleAuthService.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.GOOGLE_AUTH_SWITCH, (_, accountId: string) =>
    googleAuthService.switchAccount(accountId)
  );
  ipcMain.handle(IPC_CHANNELS.GOOGLE_AUTH_LOGOUT, (_, accountId: string) =>
    googleAuthService.signOutAccount(accountId)
  );
  ipcMain.handle(
    IPC_CHANNELS.GOOGLE_AUTH_LABEL,
    (_, { accountId, label }: { accountId: string; label: string }) =>
      googleAuthService.setAccountLabel(accountId, label)
  );
  ipcMain.handle(IPC_CHANNELS.DRIVE_GET_STATUS, () => {
    const caller = authService.getCurrentUser();
    return {
      connected: true,
      user: caller,
      isOwner: authService.isOwner(caller.id),
      quota: driveService.getQuota(caller.id),
    };
  });
  ipcMain.handle(IPC_CHANNELS.DRIVE_GET_QUOTA, () => driveService.getQuota());
  ipcMain.handle(IPC_CHANNELS.DRIVE_LIST_PROJECTS, () => driveService.listProjects());
  ipcMain.handle(IPC_CHANNELS.DRIVE_SYNC_FILE, (_, { projectName, relativePath, content }) => {
    const caller = authService.getCurrentUser();
    return driveService.syncFile(caller.id, projectName, relativePath, content);
  });
  ipcMain.handle(IPC_CHANNELS.DRIVE_SYNC_PROJECT, (_, { projectPath, projectName }) => {
    return driveService.syncProject(projectPath, projectName);
  });
  ipcMain.handle(IPC_CHANNELS.DRIVE_DOWNLOAD_PROJECT, (_, { targetTenantId, projectName, targetLocalDir }) => {
    return driveService.downloadProject(targetTenantId, projectName, targetLocalDir);
  });

  driveService.on('sync-event', (event) => {
    mainWindow?.webContents.send(IPC_CHANNELS.DRIVE_SYNC_EVENT, event);
  });

  // Model Context Protocol (MCP) Tools
  ipcMain.handle(IPC_CHANNELS.MCP_LIST_TOOLS, () => driveMCPServer.getTools());
  ipcMain.handle(IPC_CHANNELS.MCP_CALL_TOOL, (_, { name, args }) => driveMCPServer.callTool(name, args));
}

app.whenReady().then(async () => {
  log('Electron app is ready.');
  registerIpcHandlers();
  createWindow();

  // Warm the NVIDIA live-model cache (works without a key; falls back to cache/fallback list)
  nvidiaAgentService.getModels().catch(() => {});

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  log('All windows closed event fired.');
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
