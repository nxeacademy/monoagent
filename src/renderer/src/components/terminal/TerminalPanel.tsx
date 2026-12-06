import React, { useEffect, useState } from 'react';
import {
  Plus,
  X,
  Terminal as TerminalIcon,
  Trash2,
  Square,
  Play,
  GitBranch,
  ChevronDown,
  ZoomIn,
  ZoomOut,
  Sparkles,
  Globe,
  Columns2,
  TestTube2,
  AlertTriangle,
  Folder,
} from 'lucide-react';
import { useTerminalStore } from '../../store/terminalStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { TerminalView } from './TerminalView';

export const TerminalPanel: React.FC = () => {
  const {
    tabs,
    activeTabId,
    availableShells,
    fontSize,
    setFontSize,
    loadShells,
    createTab,
    closeTab,
    setActiveTabId,
    sendInputToActiveTab,
    clearActiveTab,
    interruptActiveTab,
  } = useTerminalStore();

  const {
    activeProject,
    setBottomPanelTab,
    toggleBottomOpen,
    terminalErrorAlert,
    setTerminalErrorAlert,
    setLayoutMode,
  } = useWorkspaceStore();

  const { isRunning, sendPrompt } = useAgentStore();
  const [showShellMenu, setShowShellMenu] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [projectScripts, setProjectScripts] = useState<string[]>(['dev', 'build', 'test']);

  useEffect(() => {
    const closeMenus = () => {
      setShowShellMenu(false);
      setShowToolsMenu(false);
    };
    if (showShellMenu || showToolsMenu) {
      window.addEventListener('mousedown', closeMenus);
    }
    return () => window.removeEventListener('mousedown', closeMenus);
  }, [showShellMenu, showToolsMenu]);

  useEffect(() => {
    loadShells();
  }, []);

  useEffect(() => {
    if (activeProject) {
      window.monoagent.project.scanManifest(activeProject.path).then((m: any) => {
        if (m && m.scripts) {
          setProjectScripts(Object.keys(m.scripts));
        }
      }).catch(() => {});
    }
  }, [activeProject?.path]);

  const handleCreateDefaultTab = () => {
    const cwd = activeProject?.path || '';
    // No explicit shell: the store resolves the platform default from the
    // available-shells list (PowerShell on Windows, bash/zsh elsewhere).
    createTab(cwd);
  };

  const handleCreateCustomShell = (shellPath: string, name: string) => {
    const cwd = activeProject?.path || '';
    createTab(cwd, shellPath, name);
    setShowShellMenu(false);
  };

  const handleQuickCommand = (cmd: string) => {
    sendInputToActiveTab(`${cmd}\r`);
  };

  const handleSyncPath = () => {
    if (!activeProject?.path) return;
    const activeTab = tabs.find((t) => t.id === activeTabId);
    const lowerShell = (activeTab?.shell || '').toLowerCase();
    const isCmd = lowerShell.includes('cmd');
    if (isCmd) {
      sendInputToActiveTab(`cd /d "${activeProject.path}" & cls\r`);
    } else {
      sendInputToActiveTab(`Set-Location -LiteralPath "${activeProject.path}"; Clear-Host\r`);
    }
  };

  const handleAutoFixTerminalError = () => {
    if (!terminalErrorAlert || !activeProject || isRunning) return;
    const errText = terminalErrorAlert;
    setTerminalErrorAlert(null);
    setLayoutMode('autopilot');
    sendPrompt(
      activeProject.path,
      `/fix Terminal crash detected: "${errText}". Analyze the stack trace, locate the root cause file/line, and apply the surgical patch directly.`
    );
  };

  const toggleSplitMode = async () => {
    if (!isSplitMode) {
      if (tabs.length === 1) {
        const cwd = activeProject?.path || '';
        await createTab(cwd, undefined, `${availableShells[0]?.name || 'Terminal'} 2`);
      }
      setIsSplitMode(true);
    } else {
      setIsSplitMode(false);
    }
  };

  const firstTab = tabs[0];
  const secondTab = tabs[1] || tabs[0];

  return (
    <div className="wave-tint flex flex-col h-full bg-[#040918] relative select-none overflow-hidden">
      {/* Unified Clean Dock & Terminal Toolbar (Zero-Overlap) */}
      <div className="h-9 flex items-center justify-between px-2.5 bg-[#070b16] border-b border-white/[0.08] text-xs select-none shrink-0 gap-2">
        {/* Left: Segmented Dock Switcher & Scrollable Shell Tabs */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {/* Bottom Dock Switcher */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#04070e] border border-white/[0.07] gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setBottomPanelTab('terminal')}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold text-cyan-200 bg-cyan-500/15 ring-1 ring-cyan-400/35 cursor-pointer"
            >
              <TerminalIcon size={11} className="text-cyan-400" />
              <span>Terminal</span>
            </button>
            <button
              type="button"
              onClick={() => setBottomPanelTab('preview')}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] transition-colors cursor-pointer"
            >
              <Globe size={11} />
              <span>Browser</span>
            </button>
            <button
              type="button"
              onClick={() => setBottomPanelTab('tests')}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] transition-colors cursor-pointer"
            >
              <TestTube2 size={11} />
              <span>AutoTest</span>
            </button>
          </div>

          {/* Shell Tabs (Scrollable without squeezing tab text) */}
          <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto no-scrollbar">
            {tabs.map((tab) => {
              const isActive = tab.id === activeTabId;
              return (
                <div
                  key={tab.id}
                  onClick={() => setActiveTabId(tab.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono cursor-pointer transition-all rounded-lg shrink-0 ${
                    isActive
                      ? 'bg-gradient-to-r from-[#1554dd]/50 to-cyan-500/25 text-cyan-100 font-semibold border border-cyan-400/50 shadow-[0_0_12px_rgba(34,211,238,0.3)]'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                  <span className="whitespace-nowrap">{tab.title}</span>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      className="p-0.5 text-slate-500 hover:text-rose-400 rounded cursor-pointer"
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
              );
            })}

            {/* New Tab + Shell Picker */}
            <div
              className="relative flex items-center shrink-0"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={handleCreateDefaultTab}
                className="p-1 text-slate-400 hover:text-cyan-300 hover:bg-white/[0.06] rounded-l-md transition-colors cursor-pointer"
                title="New PowerShell Tab"
              >
                <Plus size={12} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowShellMenu((v) => !v);
                  setShowToolsMenu(false);
                }}
                className="p-0.5 text-slate-400 hover:text-cyan-300 hover:bg-white/[0.06] rounded-r-md border-l border-white/[0.08] transition-colors cursor-pointer"
                title="Choose Shell"
              >
                <ChevronDown size={10} />
              </button>

              {showShellMenu && (
                <div className="absolute top-full left-0 mt-1.5 w-44 bg-[#0b1222]/98 backdrop-blur-xl border border-white/[0.12] rounded-xl shadow-2xl p-1 z-50 flex flex-col gap-0.5 font-mono">
                  {availableShells.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleCreateCustomShell(s.shell, s.name)}
                      className="flex items-center gap-2 px-2 py-1.5 text-xs text-left text-slate-300 hover:text-cyan-300 hover:bg-cyan-500/15 rounded-lg transition-colors cursor-pointer"
                    >
                      <TerminalIcon size={11} className="text-cyan-400 shrink-0" />
                      <span className="truncate">{s.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Clean Essential Controls (Scripts/Tools Popover + Split + Stop + Clear + Collapse) */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Compact Scripts & Options Menu */}
          <div className="relative" onMouseDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setShowToolsMenu((v) => !v);
                setShowShellMenu(false);
              }}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-mono transition-colors cursor-pointer ${
                showToolsMenu
                  ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                  : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.08] text-slate-300 hover:text-cyan-300'
              }`}
              title="Scripts, Git, Sync CWD & Text Size"
            >
              <Play size={10} className="text-cyan-400" />
              <span>Run</span>
              <ChevronDown size={10} className="text-slate-400" />
            </button>

            {showToolsMenu && (
              <div className="absolute top-full right-0 mt-1.5 w-52 bg-[#0b1222]/98 backdrop-blur-2xl border border-white/[0.12] rounded-xl shadow-2xl p-1.5 z-50 flex flex-col gap-1 font-mono text-[11px]">
                {projectScripts.length > 0 && (
                  <>
                    <div className="px-2 py-0.5 text-[9.5px] uppercase tracking-wider text-slate-500 font-bold">
                      Package Scripts
                    </div>
                    <div className="max-h-36 overflow-y-auto flex flex-col gap-0.5">
                      {projectScripts.slice(0, 8).map((script) => (
                        <button
                          key={script}
                          type="button"
                          onClick={() => {
                            handleQuickCommand(`npm run ${script}`);
                            setShowToolsMenu(false);
                          }}
                          className="flex items-center gap-2 px-2 py-1 rounded-lg text-left text-slate-300 hover:text-cyan-200 hover:bg-cyan-500/15 transition-colors cursor-pointer"
                        >
                          <Play size={10} className="text-cyan-400 shrink-0" />
                          <span className="truncate">npm run {script}</span>
                        </button>
                      ))}
                    </div>
                    <div className="border-t border-white/[0.07] my-0.5" />
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    handleQuickCommand('git status');
                    setShowToolsMenu(false);
                  }}
                  className="flex items-center gap-2 px-2 py-1 rounded-lg text-left text-slate-300 hover:text-violet-200 hover:bg-violet-500/15 transition-colors cursor-pointer"
                >
                  <GitBranch size={11} className="text-violet-400 shrink-0" />
                  <span>git status</span>
                </button>

                {activeProject && (
                  <button
                    type="button"
                    onClick={() => {
                      handleSyncPath();
                      setShowToolsMenu(false);
                    }}
                    className="flex items-center gap-2 px-2 py-1 rounded-lg text-left text-slate-300 hover:text-cyan-200 hover:bg-cyan-500/15 transition-colors cursor-pointer"
                    title={activeProject.path}
                  >
                    <Folder size={11} className="text-cyan-400 shrink-0" />
                    <span className="truncate">cd {activeProject.name}</span>
                  </button>
                )}

                <div className="border-t border-white/[0.07] my-0.5" />

                <div className="flex items-center justify-between px-2 py-1 text-slate-400">
                  <span className="text-[10px]">Font Size</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setFontSize(fontSize - 1)}
                      className="p-0.5 rounded hover:bg-white/[0.1] hover:text-white cursor-pointer"
                    >
                      <ZoomOut size={11} />
                    </button>
                    <span className="w-5 text-center text-slate-200">{fontSize}</span>
                    <button
                      type="button"
                      onClick={() => setFontSize(fontSize + 1)}
                      className="p-0.5 rounded hover:bg-white/[0.1] hover:text-white cursor-pointer"
                    >
                      <ZoomIn size={11} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleSplitMode}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              isSplitMode
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
            }`}
            title="Split Terminal Side-by-Side"
          >
            <Columns2 size={12} />
          </button>

          <button
            type="button"
            onClick={interruptActiveTab}
            className="p-1.5 text-slate-400 hover:text-amber-400 hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
            title="Interrupt Process (Ctrl+C)"
          >
            <Square size={11} />
          </button>

          <button
            type="button"
            onClick={clearActiveTab}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
            title="Clear Terminal"
          >
            <Trash2 size={12} />
          </button>

          <button
            type="button"
            onClick={toggleBottomOpen}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
            title="Collapse Bottom Panel"
          >
            <ChevronDown size={13} />
          </button>
        </div>
      </div>

      {/* Terminal Viewports */}
      <div className="flex-1 relative overflow-hidden bg-[#050811]">
        {/* Real-Time Terminal Crash Sentinel Banner */}
        {terminalErrorAlert && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-[#1c080e]/95 border border-rose-500/50 text-xs shadow-[0_10px_35px_rgba(244,63,94,0.4)] backdrop-blur-2xl animate-in fade-in slide-in-from-top-2 duration-200">
            <AlertTriangle size={14} className="text-rose-400 shrink-0 animate-pulse" />
            <div className="flex flex-col min-w-0 max-w-xs sm:max-w-md">
              <span className="text-[10px] text-rose-400 font-mono font-bold uppercase tracking-wider">
                Terminal Crash Interceptor
              </span>
              <span className="text-rose-200 font-medium truncate font-mono text-[11px]">
                {terminalErrorAlert}
              </span>
            </div>
            <button
              onClick={handleAutoFixTerminalError}
              disabled={isRunning || !activeProject}
              className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-gradient-to-r from-rose-500 to-amber-600 hover:from-rose-400 hover:to-amber-500 text-white text-[11px] font-bold shadow-md cursor-pointer shrink-0 transition-all disabled:opacity-40"
              title="Dispatch Agent 2 (Bug Hunter) to fix this crash immediately"
            >
              <Sparkles size={11} />
              <span>Auto-Fix with Agent 2</span>
            </button>
            <button
              onClick={() => setTerminalErrorAlert(null)}
              className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
              title="Dismiss Alert"
            >
              <X size={12} />
            </button>
          </div>
        )}
        {isSplitMode && tabs.length >= 2 ? (
          /* Split View Layout */
          <div className="absolute inset-0 flex">
            <div className="w-1/2 h-full border-r border-white/[0.08] p-2 relative">
              <TerminalView
                id={firstTab.id}
                shell={firstTab.shell}
                isActive={true}
                fontSize={fontSize}
              />
            </div>
            <div className="w-1/2 h-full p-2 relative">
              <TerminalView
                id={secondTab.id}
                shell={secondTab.shell}
                isActive={true}
                fontSize={fontSize}
              />
            </div>
          </div>
        ) : (
          /* Single Tab Viewport */
          tabs.map((tab) => (
            <div
              key={tab.id}
              className={`absolute inset-0 p-2 ${tab.id === activeTabId ? 'block' : 'hidden'}`}
            >
              <TerminalView
                id={tab.id}
                shell={tab.shell}
                isActive={tab.id === activeTabId}
                fontSize={fontSize}
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
};
