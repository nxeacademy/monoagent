import React, { useEffect, useState } from 'react';
import { ActivityBar } from './components/activitybar/ActivityBar';
import { FileExplorer } from './components/sidebar/FileExplorer';
import { GitPanel } from './components/sidebar/GitPanel';
import { MemoryVaultPanel } from './components/sidebar/MemoryVaultPanel';
import { SpecialistsPanel } from './components/sidebar/SpecialistsPanel';
import { SearchPanel } from './components/sidebar/SearchPanel';
import { SettingsPanel } from './components/sidebar/SettingsPanel';
import { CommandCenterPanel } from './components/sidebar/CommandCenterPanel';
import { ProjectIntelPanel } from './components/sidebar/ProjectIntelPanel';
import { FloatingSettingsModal } from './components/modals/FloatingSettingsModal';
import { AccountCenterModal } from './components/modals/AccountCenterModal';
import { StatusBar } from './components/statusbar/StatusBar';
import { CommandPalette } from './components/commandpalette/CommandPalette';
import { EditorView } from './components/editor/EditorView';
import { ChatPanel } from './components/chat/ChatPanel';
import { TerminalPanel } from './components/terminal/TerminalPanel';
import { LivePreviewPanel } from './components/preview/LivePreviewPanel';
import { AutoTestPanel } from './components/testing/AutoTestPanel';
import { ApprovalModal } from './components/chat/ApprovalModal';
import { ComposerDiffViewer } from './components/composer/ComposerDiffViewer';
import { ArtifactStudioPanel } from './components/artifacts/ArtifactStudioPanel';
import { Splitter } from './components/common/Splitter';
import { useWorkspaceStore } from './store/workspaceStore';
import { useAgentStore } from './store/agentStore';
import { useAuthStore } from './store/authStore';
import { ModelConfig, ApprovalRequest, Project } from '@shared/types';
import {
  Terminal,
  Globe,
  TestTube2,
  ChevronUp,
  ChevronDown,
  Command,
  Sparkles,
  Code,
  GitCompare,
  Folder,
  Circle,
  Eye,
} from 'lucide-react';

export const App: React.FC = () => {
  const {
    activeSidebarTab,
    bottomPanelTab,
    setBottomPanelTab,
    isBottomOpen,
    toggleBottomOpen,
    activeProject,
    setActiveProject,
    refreshFileTree,
    layoutMode,
    setLayoutMode,
    chatDock,
    isSettingsModalOpen,
    openSettingsModal,
    closeSettingsModal,
  } = useWorkspaceStore();

  const {
    setNvidiaModels,
    nvidiaApiKeySet,
    loadSettings,
    loadSessionsForProject,
    addTokens,
    updateLastAssistantMessage,
    setCurrentThought,
    appendThought,
    setPendingApproval,
    addToolCall,
    updateToolCall,
    appendToolOutput,
    addTouchedFiles,
    setCurrentTaskSteps,
    syncTaskPlan,
    applyVerifyResult,
    hydrateLiveTodos,
  } = useAgentStore();

  const { googleStatus, loadAuth, openAccountModal } = useAuthStore();
  const activeGoogleAccount =
    googleStatus.accounts.find((a) => a.id === googleStatus.activeAccountId) ||
    googleStatus.accounts[0] ||
    null;

  const engineOnline = nvidiaApiKeySet;
  const [chatWidth, setChatWidth] = useState(420);
  const [chatBottomHeight, setChatBottomHeight] = useState(320);
  const [bottomHeight, setBottomHeight] = useState(260);
  const [sidebarWidth, setSidebarWidth] = useState(260);

  // Global Keyboard Shortcuts (Ctrl+, for Settings)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        if (isSettingsModalOpen) closeSettingsModal();
        else openSettingsModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSettingsModalOpen, closeSettingsModal, openSettingsModal]);

  useEffect(() => {
    // 1. Load persisted NVIDIA settings & auth
    loadSettings();
    loadAuth();

    // 2. Discover live NVIDIA models
    window.monoagent.agent.getNvidiaModels?.().then((models: ModelConfig[]) => {
      setNvidiaModels(models || []);
    });

    // 3. Listen to NVIDIA streaming events
    const unsubStream = window.monoagent.agent.onStreamEvent((event: any) => {
      const text = event.content || event.text || event.message;
      const thought = event.thought || (event.type === 'reasoning' ? event.text : null);

      if (event.type === 'thought_delta' && event.delta) {
        appendThought(event.delta);
      } else if (event.type === 'thought' && (thought || text)) {
        setCurrentThought(thought || text);
      } else if (event.type === 'status' && event.text) {
        setCurrentThought(event.text);
      } else if (event.type === 'task_plan' && Array.isArray(event.steps)) {
        setCurrentTaskSteps(event.steps);
        syncTaskPlan(event.steps);
      } else if (event.type === 'run_finished') {
        // Authoritative run outcome from the main process. The store tags the
        // final message with this status in sendPrompt's finally block; here
        // we only surface it in the thought line so an incomplete/failed run
        // never looks like a clean finish while it settles.
        if (event.status === 'incomplete') {
          setCurrentThought('⚠ Run incomplete — remaining steps are listed in the chat. Type "continue" to resume.');
        } else if (event.status === 'failed') {
          setCurrentThought('❌ Run failed — see the chat for details.');
        } else if (event.status === 'plan_ready') {
          setCurrentThought('🧭 Plan ready — not yet implemented.');
        }
      } else if (event.type === 'verify_result') {
        applyVerifyResult({ success: Boolean(event.success), summary: event.summary || '' });
      } else if (event.type === 'thought_ended') {
        // Keep currentThought intact so agentStore snapshots it onto msg.thought in finally
      } else if (event.type === 'tokens') {
        addTokens(Number(event.prompt || 0), Number(event.completion || 0));
      } else if (event.type === 'budget') {
        useAgentStore.getState().setRunBudget({
          turn: Number(event.turn || 0),
          maxTurns: Number(event.maxTurns || 0),
          estContextTokens: Number(event.estContextTokens || 0),
          compacted: Boolean(event.compacted),
        });
      } else if (event.type === 'key_rotation') {
        useAgentStore.getState().noteKeyRotation(String(event.reason || 'key rotated'));
      } else if (event.type === 'text' && text) {
        const isDirective =
          text.includes('[WORKSPACE DIRECTORY:') || text.includes('[HOST OS:');
        if (!isDirective) {
          updateLastAssistantMessage(text);
        }
      } else if (event.type === 'tool_call' || event.type === 'tool-call') {
        const toolId = event.data?.id;
        if (!toolId) return;
        const toolName = event.data?.name || event.data?.tool || event.name || 'write';
        addToolCall({
          id: toolId,
          name: toolName,
          input: event.data?.input || {},
          status: event.data?.status || 'running',
        });
        refreshFileTree();
      } else if (event.type === 'tool_output_delta' && event.id && event.chunk) {
        appendToolOutput(event.id, event.chunk);
      } else if (event.type === 'tool_result' || event.type === 'tool-result') {
        if (event.data?.id) {
          updateToolCall(event.data.id, {
            status: event.data?.status === 'failed' ? 'failed' : 'success',
            output: event.data?.output || 'Execution complete',
          });
        }
        refreshFileTree();
      } else if (event.type === 'files_changed') {
        if (Array.isArray(event.files) && event.files.length > 0) {
          addTouchedFiles(event.files);
        }
        refreshFileTree();
      } else if (text && !event.type) {
        const isDirective =
          text.includes('[WORKSPACE DIRECTORY:') || text.includes('[HOST OS:');
        if (!isDirective) {
          updateLastAssistantMessage(text);
        }
      }
    });

    // 4. Listen to Security Approvals
    const unsubApproval = window.monoagent.security.onApprovalRequest((req: ApprovalRequest) => {
      setPendingApproval(req);
    });

    // 5. Load recent project or current directory + its persisted chat sessions
    // Crash-safe resume (#13): if the previous process died mid-run, offer it.
    useAgentStore.getState().checkInterruptedRun();
    window.monoagent.memory.getProjects().then((projects: Project[]) => {
      if (projects.length > 0) {
        const proj = projects[0];
        window.monoagent.fs.setWorkspaceRoot(proj.path);
        setActiveProject(proj);
        refreshFileTree();
        loadSessionsForProject(proj.path);
      }
    });

    return () => {
      unsubStream();
      unsubApproval();
    };
  }, []);

  // Automatically load saved chat sessions whenever user opens or switches workspace folders
  useEffect(() => {
    if (activeProject?.path) {
      loadSessionsForProject(activeProject.path);
      // Restore the live todo list exactly as persisted in .monoagent/todos.json
      (window as any).monoagent?.features
        ?.planGetState?.()
        .then((s: any) => {
          if (s && Array.isArray(s.todos)) hydrateLiveTodos(activeProject.path, s.todos);
        })
        .catch(() => {});
    }
  }, [activeProject?.path, loadSessionsForProject, hydrateLiveTodos]);

  // Test/automation hook: lets the scripted Electron verification drive the
  // real stores (same actions the IPC stream handlers call).
  useEffect(() => {
    (window as any).__mono = { useAgentStore, useWorkspaceStore };
  }, []);

  const renderSidebar = () => {
    switch (activeSidebarTab) {
      case 'files':
        return <FileExplorer />;
      case 'intel':
        return <ProjectIntelPanel />;
      case 'git':
        return <GitPanel />;
      case 'memory':
        return <MemoryVaultPanel />;
      case 'specialists':
        return <SpecialistsPanel />;
      case 'search':
        return <SearchPanel />;
      case 'settings':
        return <SettingsPanel />;
      case 'command':
        return <CommandCenterPanel />;
      default:
        return <FileExplorer />;
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-[#050811] text-[#e2e8f0] overflow-hidden select-none">
      {/* Top Glassmorphic Chrome Header */}
      <header className="h-10 bg-[#070b15]/90 backdrop-blur-xl border-b border-white/[0.08] flex items-center justify-between px-3 select-none app-drag-region z-30">
        {/* Brand & Workspace Path Badge */}
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-black tracking-wider bg-gradient-to-r from-cyan-400 via-sky-300 to-violet-400 bg-clip-text text-transparent font-mono">
              MONOAGENT
            </span>
            <span className="px-1.5 py-0.2 rounded-md bg-cyan-950/40 text-[9px] font-mono text-cyan-400 border border-cyan-800/40">
              10th Gen
            </span>
          </div>

          {activeProject && (
            <div
              className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-white/[0.03] border border-white/[0.06] text-xs text-slate-300 font-mono hover:bg-white/[0.06] transition-colors cursor-pointer"
              title={`Workspace: ${activeProject.path}`}
            >
              <Folder size={11} className="text-cyan-400 shrink-0" />
              <span className="text-cyan-200 font-semibold truncate max-w-[140px]">{activeProject.name}</span>
            </div>
          )}

          {/* JOIN Chat pill (reference) — focuses the chat composer */}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('monoagent:focus-composer'))}
            className="hidden md:flex items-center px-2 py-0.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-300 text-[10px] font-bold tracking-wide transition-colors cursor-pointer shadow-[0_0_12px_rgba(16,185,129,0.25)]"
            title="Jump to the chat and start typing"
          >
            JOIN Chat
          </button>

          {/* NVIDIA chip (reference) */}
          <div
            className="hidden md:flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#0a1a12] border border-emerald-500/35 text-[10px] font-mono text-emerald-300"
            title={engineOnline ? 'NVIDIA Core online' : 'NVIDIA: no key configured'}
          >
            <Eye size={11} className="text-emerald-400" />
            <span className="font-bold tracking-wide">NVIDIA</span>
            <Circle
              size={5}
              className={engineOnline ? 'text-emerald-400 fill-emerald-400 animate-pulse' : 'text-slate-600'}
            />
          </div>

          {/* + Add key ghost button (reference) */}
          <button
            type="button"
            onClick={openSettingsModal}
            className="hidden md:flex items-center px-2 py-0.5 rounded-full bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.12] text-slate-300 text-[10px] font-mono transition-colors cursor-pointer"
            title="Add an NVIDIA API key (Settings → NVIDIA Model Command Center)"
          >
            + Add key
          </button>
        </div>

        {/* Adaptive Studio Mode Switcher */}
        <div className="flex items-center gap-1 backdrop-blur-2xl bg-black/40 p-1 rounded-xl border border-white/[0.08] shadow-[0_4px_24px_rgba(0,0,0,0.4)]">
          <button
            onClick={() => setLayoutMode('autopilot')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
              layoutMode === 'autopilot'
                ? 'bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-[0_0_15px_rgba(6,182,212,0.4)]'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
            }`}
            title="Autopilot Focus: Agent Chat & Synthesis Center Stage"
          >
            <Sparkles size={11} />
            <span>Autopilot</span>
          </button>

          <button
            onClick={() => setLayoutMode('code')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
              layoutMode === 'code'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30 shadow-[0_0_12px_rgba(6,182,212,0.25)]'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
            }`}
            title="Code Focus: Monaco Editor Center Stage"
          >
            <Code size={11} />
            <span>Code</span>
          </button>

          <button
            onClick={() => setLayoutMode('diff')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
              layoutMode === 'diff'
                ? 'bg-violet-500/20 text-violet-300 border border-violet-400/30 shadow-[0_0_12px_rgba(139,92,246,0.25)]'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
            }`}
            title="Diff Review: Side-by-Side Monaco Diff Editor"
          >
            <GitCompare size={11} />
            <span>Diff Review</span>
          </button>

          <button
            onClick={() => setLayoutMode('preview')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
              layoutMode === 'preview'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shadow-[0_0_12px_rgba(16,185,129,0.25)]'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
            }`}
            title="Preview Mode: Split Code & Live Browser"
          >
            <Globe size={11} />
            <span>Preview</span>
          </button>
        </div>

        {/* Right Tools, Account Hub & Palette */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openAccountModal}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors cursor-pointer ${
              activeGoogleAccount
                ? 'bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 border-white/[0.08] hover:border-cyan-400/40'
                : 'bg-gradient-to-r from-[#cb8d00]/25 to-[#f5c542]/20 hover:brightness-125 text-[#f5c542] border-[#cb8d00]/50 shadow-[0_0_14px_rgba(203,141,0,0.3)]'
            }`}
            title={
              activeGoogleAccount
                ? `Signed in as ${activeGoogleAccount.email} — Manage Google & AI Accounts`
                : 'Sign in with Google & Connect AI Accounts'
            }
          >
            {activeGoogleAccount ? (
              <>
                <span className="w-4 h-4 rounded-full bg-gradient-to-tr from-sky-500 to-cyan-500 text-white text-[9px] font-bold flex items-center justify-center shrink-0">
                  {activeGoogleAccount.name.charAt(0).toUpperCase()}
                </span>
                <span className="truncate max-w-[110px] text-cyan-200">
                  {activeGoogleAccount.label || activeGoogleAccount.name}
                </span>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-[#cb8d00]" />
                <span className="text-[#f5c542] font-semibold">Sign In</span>
              </>
            )}
          </button>

          <button
            onClick={() => {
              window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true }));
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 text-[11px] font-mono border border-white/[0.08] transition-colors cursor-pointer"
            title="Open Command Palette (Ctrl+P / Ctrl+K)"
          >
            <Command size={11} className="text-cyan-400" />
            <span>Palette</span>
            <span className="text-[9px] text-slate-500 bg-black/40 px-1 rounded ml-0.5">Ctrl+P</span>
          </button>
        </div>
      </header>

      {/* Main Workspace Body with Resizable Splitters */}
      <div className="flex-1 flex overflow-hidden">
        {/* Leftmost Activity Bar */}
        <ActivityBar engineOnline={engineOnline} />

        {/* Resizable Sidebar */}
        <div
          style={{ width: `${sidebarWidth}px` }}
          className="min-w-[180px] max-w-[420px] flex flex-col overflow-hidden bg-[#070b15]/95 border-r border-white/[0.06] shrink-0"
        >
          {renderSidebar()}
        </div>

        {/* Sidebar Splitter Handle */}
        <Splitter
          direction="horizontal"
          onResize={(delta) => setSidebarWidth((w) => Math.max(180, Math.min(420, w + delta)))}
        />

        {/* MODE 1: AUTOPILOT MODE (Agent Chat Center Hero, Editor Right) */}
        {layoutMode === 'autopilot' && (
          <div className="flex-1 flex overflow-hidden">
            <div className="flex-1 flex flex-col overflow-hidden">
              <ChatPanel />
            </div>
            <Splitter
              direction="horizontal"
              onResize={(delta) => setChatWidth((w) => Math.max(300, Math.min(800, w + delta)))}
            />
            <div style={{ width: `${chatWidth}px` }} className="flex flex-col overflow-hidden bg-[#070b15]">
              <EditorView />
            </div>
          </div>
        )}

        {/* MODE 2: CODE FOCUS MODE (Monaco Editor Center Hero, Terminal Bottom, Chat Right/Bottom) */}
        {layoutMode === 'code' && (
          <div className={`flex-1 flex overflow-hidden ${chatDock === 'bottom' ? 'flex-col' : ''}`}>
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* Monaco Editor Container */}
              <div className="flex-1 overflow-hidden flex flex-col">
                <EditorView />
              </div>

              {/* Bottom Dockable Panel with Drag Splitter */}
              {isBottomOpen && (
                <Splitter
                  direction="vertical"
                  onResize={(delta) => setBottomHeight((h) => Math.max(140, Math.min(550, h - delta)))}
                />
              )}

              <div
                style={{ height: isBottomOpen ? `${bottomHeight}px` : '30px' }}
                className="border-t border-white/[0.08] bg-[#070b14] flex flex-col transition-[height] duration-75 shrink-0"
              >
                {!isBottomOpen ? (
                  <div className="h-[30px] bg-[#080c17] flex items-center justify-between px-2.5 select-none">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setBottomPanelTab('terminal');
                          toggleBottomOpen();
                        }}
                        className="flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium text-slate-400 hover:text-cyan-300 hover:bg-white/[0.04] transition-colors cursor-pointer"
                      >
                        <Terminal size={11} />
                        <span>Terminal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBottomPanelTab('preview');
                          toggleBottomOpen();
                        }}
                        className="flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium text-slate-400 hover:text-cyan-300 hover:bg-white/[0.04] transition-colors cursor-pointer"
                      >
                        <Globe size={11} />
                        <span>Browser</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBottomPanelTab('tests');
                          toggleBottomOpen();
                        }}
                        className="flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium text-slate-400 hover:text-cyan-300 hover:bg-white/[0.04] transition-colors cursor-pointer"
                      >
                        <TestTube2 size={11} />
                        <span>AutoTest</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={toggleBottomOpen}
                      className="text-slate-400 hover:text-slate-200 transition-colors p-0.5 cursor-pointer"
                      title="Expand Bottom Panel"
                    >
                      <ChevronUp size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="flex-1 overflow-hidden">
                    {bottomPanelTab === 'terminal' ? (
                      <TerminalPanel />
                    ) : bottomPanelTab === 'tests' ? (
                      <AutoTestPanel />
                    ) : (
                      <LivePreviewPanel />
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Splitter between Editor and Chat (orientation follows the dock) */}
            <Splitter
              direction={chatDock === 'bottom' ? 'vertical' : 'horizontal'}
              onResize={(delta) =>
                chatDock === 'bottom'
                  ? setChatBottomHeight((h) => Math.max(200, Math.min(600, h - delta)))
                  : setChatWidth((w) => Math.max(280, Math.min(700, w - delta)))
              }
            />

            {/* Chat Panel — right dock (default, per reference) or bottom dock */}
            <div
              style={
                chatDock === 'bottom'
                  ? { height: `${chatBottomHeight}px` }
                  : { width: `${chatWidth}px` }
              }
              className="flex flex-col overflow-hidden bg-[#070b15] shrink-0"
            >
              <ChatPanel />
            </div>
          </div>
        )}

        {/* MODE 3: DIFF REVIEW MODE (Side-by-Side Diff Hero, Chat Right) */}
        {layoutMode === 'diff' && (
          <div className="flex-1 flex overflow-hidden">
            <div className="flex-1 flex flex-col overflow-hidden">
              <ComposerDiffViewer />
            </div>
            <Splitter
              direction="horizontal"
              onResize={(delta) => setChatWidth((w) => Math.max(280, Math.min(650, w - delta)))}
            />
            <div style={{ width: `${chatWidth}px` }} className="flex flex-col overflow-hidden bg-[#070b15]">
              <ChatPanel />
            </div>
          </div>
        )}

        {/* MODE 3B: ARTIFACT STUDIO MODE (Interactive Plan Studio Hero, Chat Right) */}
        {layoutMode === 'artifacts' && (
          <div className="flex-1 flex overflow-hidden">
            <div className="flex-1 flex flex-col overflow-hidden">
              <ArtifactStudioPanel />
            </div>
            <Splitter
              direction="horizontal"
              onResize={(delta) => setChatWidth((w) => Math.max(280, Math.min(650, w - delta)))}
            />
            <div style={{ width: `${chatWidth}px` }} className="flex flex-col overflow-hidden bg-[#070b15]">
              <ChatPanel />
            </div>
          </div>
        )}

        {/* MODE 4: LIVE PREVIEW MODE (Split Code Left, Browser Right) */}
        {layoutMode === 'preview' && (
          <div className="flex-1 flex overflow-hidden">
            <div className="w-[50%] flex flex-col overflow-hidden border-r border-white/[0.08]">
              <EditorView />
            </div>
            <div className="w-[50%] flex flex-col overflow-hidden">
              <LivePreviewPanel />
            </div>
          </div>
        )}
      </div>

      {/* Global Pro Status Bar */}
      <StatusBar />

      {/* Global Modals & Palette */}
      <CommandPalette />
      <ApprovalModal />
      <FloatingSettingsModal />
      <AccountCenterModal />
    </div>
  );
};

export default App;
