import React, { useState } from 'react';
import {
  Settings,
  Shield,
  Cpu,
  Terminal,
  Key,
  Crown,
  Globe,
  Sparkles,
  Maximize2,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { ModelSelectorPopover } from '../chat/ModelSelectorPopover';
import { AboutModal } from '../modals/AboutModal';

export const SettingsPanel: React.FC = () => {
  const { openSettingsModal } = useWorkspaceStore();
  const {
    nvidiaModel,
    setNvidiaModel,
    nvidiaModels,
    nvidiaKeys,
    nvidiaApiKeySet,
    encryptionAvailable,
    refreshNvidiaModels,
  } = useAgentStore();

  const [activeTab, setActiveTab] = useState<'all' | 'engine' | 'security'>('all');
  const [showAboutModal, setShowAboutModal] = useState(false);

  return (
    <div className="wave-tint flex flex-col h-full bg-[#060d1d] overflow-y-auto select-none font-sans text-slate-200 no-scrollbar">
      <div className="px-3.5 py-2.5 border-b border-white/[0.06] bg-[#070b16] sticky top-0 z-10 backdrop-blur-md">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold tracking-wider text-slate-300 uppercase font-mono flex items-center gap-1.5">
            <Settings size={13} className="text-emerald-400" />
            Settings & Engine
          </span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-500/30 font-bold">
            NVIDIA Core
          </span>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-xl bg-black/40 border border-white/[0.08] text-[10px] font-mono">
          {(['all', 'engine', 'security'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 py-1 rounded-lg transition-all cursor-pointer text-center font-medium capitalize ${
                activeTab === tab
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <button
          onClick={openSettingsModal}
          className="w-full mt-2 py-1.5 px-2.5 rounded-xl bg-gradient-to-r from-emerald-500/20 via-cyan-500/15 to-violet-500/20 hover:from-emerald-500/30 hover:to-violet-500/30 border border-emerald-400/40 text-emerald-200 text-[11px] font-mono font-semibold transition-all flex items-center justify-between cursor-pointer shadow-[0_0_15px_rgba(16,185,129,0.15)] group"
          title="Open NVIDIA Model Command Center (Ctrl+,)"
        >
          <div className="flex items-center gap-1.5">
            <Maximize2 size={11} className="text-emerald-400 group-hover:scale-110 transition-transform" />
            <span>NVIDIA Command Center</span>
          </div>
          <span className="text-[9px] px-1.5 py-0.2 rounded bg-black/50 text-emerald-300 border border-emerald-500/30 font-bold">
            Ctrl+,
          </span>
        </button>
      </div>

      <div className="p-3.5 flex flex-col gap-3.5">
        {/* Creator Card */}
        <div className="relative overflow-hidden rounded-2xl border border-cyan-500/35 bg-gradient-to-br from-[#0c142b] via-[#091024] to-[#060a16] p-3.5 shadow-xl shadow-cyan-950/40">
          <div className="flex items-start justify-between mb-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-cyan-500 via-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-md shadow-cyan-500/30 shrink-0">
                <Crown size={20} className="text-amber-300 drop-shadow" />
              </div>
              <div>
                <div className="text-sm font-bold text-white tracking-wide">Imon Khan</div>
                <div className="text-[10px] font-mono text-cyan-300 font-semibold tracking-wider uppercase">
                  Founder & CEO
                </div>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-cyan-950/70 border border-cyan-400/40 text-[9px] font-mono font-bold text-cyan-300">
              CREATOR
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-white/[0.08] flex items-center justify-between text-[11px] font-mono">
            <span className="text-slate-400 flex items-center gap-1">
              <Globe size={11} className="text-cyan-400" /> OREXYB AG AGENCY
            </span>
            <button
              onClick={() => setShowAboutModal(true)}
              className="text-cyan-300 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Sparkles size={10} /> Credentials
            </button>
          </div>
        </div>

        {/* NVIDIA Engine */}
        {(activeTab === 'all' || activeTab === 'engine') && (
          <div className="flex flex-col gap-2.5 bg-[#090f1e]/90 p-3.5 rounded-2xl border border-emerald-500/20">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Cpu size={14} className="text-emerald-400" />
                <span>NVIDIA Core</span>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border bg-emerald-500/20 text-emerald-300 border-emerald-400/40">
                ACTIVE
              </span>
            </div>
            <ModelSelectorPopover
              selectedModel={nvidiaModel}
              availableModels={nvidiaModels}
              onSelectModel={setNvidiaModel}
              onRefreshModels={refreshNvidiaModels}
            />
            <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-[11px] font-mono">
              <span className="text-slate-400 flex items-center gap-1">
                <Key size={11} className="text-emerald-400" />
                {nvidiaApiKeySet ? `${nvidiaKeys.length} key${nvidiaKeys.length === 1 ? '' : 's'} in vault` : 'No API key set'}
              </span>
              <button
                onClick={openSettingsModal}
                className="px-2 py-0.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] text-emerald-300 cursor-pointer"
              >
                Manage Keys & Roles
              </button>
            </div>
          </div>
        )}

        {/* Security */}
        {(activeTab === 'all' || activeTab === 'security') && (
          <div className="flex flex-col gap-1.5 bg-[#090f1e]/90 p-3.5 rounded-2xl border border-white/[0.08]">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Shield size={14} className="text-violet-400" />
              <span>Workspace Security</span>
            </div>
            <div className="bg-black/40 border border-white/[0.06] rounded-xl p-2.5 flex flex-col gap-2 text-[11px] font-mono">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Workspace CWD Binding</span>
                <span className="text-emerald-400 font-semibold">ENFORCED</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">NVIDIA Keys — safeStorage Only</span>
                <span className="text-emerald-400 font-semibold">
                  {encryptionAvailable ? 'ACTIVE' : 'MEMORY ONLY'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300 flex items-center gap-1">
                  <Terminal size={11} className="text-cyan-400" /> Shell
                </span>
                <span className="text-cyan-300 font-semibold">PowerShell</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <AboutModal isOpen={showAboutModal} onClose={() => setShowAboutModal(false)} />
    </div>
  );
};
