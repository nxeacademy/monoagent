import React, { useState } from 'react';
import {
  FolderTree,
  Search,
  GitBranch,
  BrainCircuit,
  Bot,
  Rocket,
  Settings,
  FolderOpen,
  Layers,
  UserCircle2,
  Home,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAuthStore } from '../../store/authStore';
import { AboutModal } from '../modals/AboutModal';

interface ActivityBarProps {
  engineOnline: boolean;
}

export const ActivityBar: React.FC<ActivityBarProps> = ({ engineOnline }) => {
  const {
    activeSidebarTab,
    setActiveSidebarTab,
    activeProject,
    setActiveProject,
    refreshFileTree,
    isSettingsModalOpen,
    openSettingsModal,
    layoutMode,
    setLayoutMode,
  } = useWorkspaceStore();
  const { openAccountModal, googleStatus } = useAuthStore();
  const [showAbout, setShowAbout] = useState(false);

  const handleOpenFolder = async () => {
    const proj = await window.monoagent.fs.openDirectoryDialog();
    if (proj) {
      setActiveProject(proj);
      refreshFileTree();
    }
  };

  const navItems = [
    { id: 'files', label: 'File Explorer', icon: FolderTree },
    { id: 'intel', label: 'Project Intelligence', icon: Layers },
    { id: 'search', label: 'Search Codebase', icon: Search },
    { id: 'git', label: 'Source Control & Diffs', icon: GitBranch },
    { id: 'memory', label: 'Memory Vault', icon: BrainCircuit },
    { id: 'specialists', label: 'Autonomous Specialists', icon: Bot },
    { id: 'command', label: 'Agent Command Center', icon: Rocket },
    { id: 'settings', label: 'Settings & Models', icon: Settings },
  ] as const;

  return (
    <aside className="w-13 bg-[#050811] border-r border-white/[0.06] flex flex-col items-center py-3 justify-between select-none z-20">
      <div className="flex flex-col items-center gap-2.5 w-full">
        {/* Authentic Glowing Apple/Pixel Squircle Brand Emblem */}
        <div
          onClick={() => setShowAbout(true)}
          className="relative w-9 h-9 rounded-2xl flex items-center justify-center mb-2 cursor-pointer group shadow-[0_0_20px_rgba(6,182,212,0.25)] transition-all hover:scale-105"
          title="MONOAGENT Studio (Autonomous 10th-Gen) — Click for Creator & Studio Info"
        >
          {/* Ambient Outer Glow */}
          <div className="absolute inset-0 rounded-2xl bg-gradient-to-tr from-cyan-500/30 via-indigo-500/20 to-purple-600/30 blur-md group-hover:blur-lg transition-all" />
          
          {/* Glass Base */}
          <div className="relative w-9 h-9 rounded-2xl bg-[#090f1d]/90 border border-cyan-400/40 group-hover:border-cyan-300/70 flex items-center justify-center transition-all shadow-inner backdrop-blur-md">
            <svg
              className="w-5 h-5 text-cyan-300 group-hover:text-cyan-200 transition-colors drop-shadow-[0_0_6px_rgba(6,182,212,0.6)]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="12 2 2 7 2 17 12 22 22 17 22 7 12 2" />
              <polyline points="2 7 12 12 22 7" />
              <polyline points="12 22 12 12" />
            </svg>
            <div className="absolute 0.5 -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#050811] shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
          </div>
        </div>

        {/* Home (reference: blue square, top of the bar) */}
        <button
          onClick={() => {
            setActiveSidebarTab('files');
            setLayoutMode('code');
          }}
          className={`w-9 h-9 flex items-center justify-center rounded-xl transition-all cursor-pointer ${
            activeSidebarTab === 'files' && layoutMode === 'code'
              ? 'text-white bg-gradient-to-br from-[#1554dd] to-[#0ea5e9] border border-cyan-300/50 shadow-[0_0_16px_rgba(21,84,221,0.55)]'
              : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.06]'
          }`}
          title="Home — Explorer & Code"
        >
          <Home size={18} />
        </button>

        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === 'settings' ? isSettingsModalOpen : activeSidebarTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                if (item.id === 'settings') {
                  openSettingsModal();
                } else {
                  setActiveSidebarTab(item.id);
                }
              }}
              className={`w-9 h-9 flex items-center justify-center rounded-xl transition-all cursor-pointer relative ${
                isActive
                  ? 'text-cyan-200 bg-cyan-500/20 border border-cyan-400/35 shadow-[0_0_15px_rgba(6,182,212,0.22)]'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.06]'
              }`}
              title={item.label}
            >
              <Icon size={18} />
              {isActive && (
                <div className="absolute left-0 top-2 bottom-2 w-0.5 bg-gradient-to-b from-cyan-400 to-indigo-500 rounded-r shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={openAccountModal}
          className="relative w-9 h-9 flex items-center justify-center rounded-xl text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] transition-all cursor-pointer"
          title="Google & AI Accounts Sign-In Hub"
        >
          <UserCircle2 size={18} />
          {googleStatus.accounts.length > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#050811]" />
          )}
        </button>

        <button
          onClick={handleOpenFolder}
          className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-400 hover:text-cyan-300 hover:bg-white/[0.06] transition-all cursor-pointer"
          title="Open Project Folder"
        >
          <FolderOpen size={18} />
        </button>

        {/* NVIDIA Engine Status */}
        <div
          className="w-6 h-6 flex items-center justify-center cursor-pointer"
          title={`NVIDIA Engine: ${engineOnline ? 'Key configured & active' : 'Add an NVIDIA API key in Settings'}`}
        >
          {engineOnline ? (
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-4 ring-emerald-400/20 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
          ) : (
            <div className="w-2.5 h-2.5 rounded-full bg-amber-400 ring-4 ring-amber-400/20" />
          )}
        </div>
      </div>

      <AboutModal isOpen={showAbout} onClose={() => setShowAbout(false)} />
    </aside>
  );
};
