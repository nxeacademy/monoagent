import React, { useEffect, useState } from 'react';
import { Layers, Play, Package, Terminal, RefreshCw, Code2 } from 'lucide-react';
import { ProjectManifest } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useTerminalStore } from '../../store/terminalStore';

export const ProjectIntelPanel: React.FC = () => {
  const { activeProject, setBottomPanelTab } = useWorkspaceStore();
  const { createTab } = useTerminalStore();
  const [manifest, setManifest] = useState<ProjectManifest | null>(null);

  const loadManifest = async () => {
    if (!activeProject) return;
    const data = await window.monoagent.project.scanManifest(activeProject.path);
    setManifest(data);
  };

  useEffect(() => {
    loadManifest();
  }, [activeProject]);

  const handleRunScript = async (scriptName: string) => {
    if (!activeProject) return;
    const cmd = `${manifest?.packageManager === 'pnpm' ? 'pnpm' : 'npm'} run ${scriptName}\r`;
    const tabId = await createTab(activeProject.path, 'powershell.exe');
    setBottomPanelTab('terminal');
    // Send command to terminal
    setTimeout(() => {
      window.monoagent.pty.write(tabId, cmd);
    }, 500);
  };

  if (!manifest) {
    return (
      <div className="p-4 text-xs text-slate-500 text-center">
        Scanning project manifest...
      </div>
    );
  }

  const scriptKeys = Object.keys(manifest.scripts || {});
  const depKeys = Object.keys(manifest.dependencies || {});
  const devDepKeys = Object.keys(manifest.devDependencies || {});

  return (
    <div className="wave-tint flex flex-col h-full bg-[#060d1d] overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#1e293b]">
        <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
          <Layers size={13} className="text-cyan-400" />
          Project Intelligence
        </span>
        <button
          onClick={loadManifest}
          className="text-slate-400 hover:text-slate-200 transition-colors"
          title="Rescan Manifest"
        >
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="p-3 flex flex-col gap-4">
        {/* Framework & Stack Badges */}
        <div className="flex flex-wrap gap-1.5">
          <span className="px-2 py-0.5 rounded bg-cyan-950/40 text-cyan-300 border border-cyan-500/30 text-[11px] font-semibold">
            {manifest.framework}
          </span>
          <span className="px-2 py-0.5 rounded bg-violet-950/40 text-violet-300 border border-violet-500/30 text-[11px] font-semibold">
            {manifest.language}
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-[#1e293b] text-[11px] font-mono">
            {manifest.packageManager}
          </span>
        </div>

        {/* Runnable Scripts */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            Runnable Scripts ({scriptKeys.length})
          </span>
          {scriptKeys.length === 0 ? (
            <div className="text-xs text-slate-500 italic">No scripts defined in package.json</div>
          ) : (
            <div className="flex flex-col gap-1">
              {scriptKeys.map((script) => (
                <div
                  key={script}
                  className="flex items-center justify-between p-2 rounded bg-[#131b2e] border border-[#1e293b] text-xs hover:border-cyan-500/40 transition-colors"
                >
                  <div className="flex items-center gap-2 truncate">
                    <Terminal size={13} className="text-cyan-400" />
                    <span className="font-mono text-slate-200 font-semibold">{script}</span>
                    <span className="text-[10px] text-slate-500 truncate max-w-[100px]">
                      {manifest.scripts[script]}
                    </span>
                  </div>
                  <button
                    onClick={() => handleRunScript(script)}
                    className="p-1 rounded bg-cyan-600/20 text-cyan-400 hover:bg-cyan-600 hover:text-white transition-colors"
                    title={`Run "${script}" in terminal`}
                  >
                    <Play size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Dependencies */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <Package size={12} className="text-slate-400" />
            Dependencies ({depKeys.length})
          </span>
          <div className="max-h-40 overflow-y-auto flex flex-col gap-1 pr-1">
            {depKeys.map((dep) => (
              <div
                key={dep}
                className="flex items-center justify-between py-0.5 text-[11px] text-slate-300 font-mono"
              >
                <span className="truncate">{dep}</span>
                <span className="text-slate-500 text-[10px]">{manifest.dependencies[dep]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

