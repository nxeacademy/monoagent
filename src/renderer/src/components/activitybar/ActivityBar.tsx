import React, { useState } from 'react';
import {
  Files,
  Search,
  GitBranch,
  Archive,
  Bug,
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

/**
 * Icon rail matching Boss's UI reference: large bright glowing icons —
 * Home (filled blue tile) · Files · Layers · Search · Source Control ·
 * Debug/Specialists · Vault · Settings; bottom cluster: Command Center,
 * account, open-folder, gold avatar (About).
 */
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
    { id: 'files', label: 'Files', icon: Files },
    { id: 'intel', label: 'Project Intelligence (Layers)', icon: Layers },
    { id: 'search', label: 'Search Codebase', icon: Search },
    { id: 'git', label: 'Source Control & Diffs', icon: GitBranch },
    { id: 'specialists', label: 'Autonomous Specialists & Debug', icon: Bug },
    { id: 'memory', label: 'Memory Vault', icon: Archive },
  ] as const;

  const iconBtn =
    'w-10 h-10 flex items-center justify-center rounded-xl transition-all cursor-pointer relative';
  const iconIdle =
    'text-[#a8d8f0] hover:text-white hover:bg-cyan-400/10 drop-shadow-[0_0_7px_rgba(56,189,248,0.45)]';
  const iconActive =
    'text-cyan-100 bg-cyan-400/20 border border-cyan-300/60 shadow-[0_0_16px_rgba(34,211,238,0.4)]';

  return (
    <aside className="relative w-[52px] bg-gradient-to-b from-[#071633] via-[#050B1D] to-[#03050D] border-r border-cyan-400/15 flex flex-col items-center py-3 justify-between select-none z-20 overflow-hidden">
      {/* Blue gradient ambience on the rail's left edge (reference) */}
      <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-cyan-400/70 via-[#1554dd]/40 to-violet-500/50 pointer-events-none" />
      <div className="absolute -left-6 top-16 w-12 h-64 bg-[#1554dd]/25 blur-2xl rounded-full pointer-events-none" />

      <div className="relative flex flex-col items-center gap-2 w-full">
        {/* Home — filled blue glowing tile (reference top icon) */}
        <button
          onClick={() => {
            setActiveSidebarTab('files');
            setLayoutMode('code');
          }}
          className={`w-10 h-10 flex items-center justify-center rounded-xl transition-all cursor-pointer ${
            layoutMode === 'code'
              ? 'text-white bg-gradient-to-br from-[#1554dd] to-[#0ea5e9] border border-cyan-300/60 shadow-[0_0_18px_rgba(21,84,221,0.65)]'
              : 'text-[#a8d8f0] hover:text-white hover:bg-cyan-400/10'
          }`}
          title="Home — Explorer & Code"
        >
          <Home size={21} />
        </button>

        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSidebarTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveSidebarTab(item.id)}
              className={`${iconBtn} ${isActive ? iconActive : iconIdle}`}
              title={item.label}
            >
              <Icon size={21} />
              {isActive && (
                <div className="absolute left-0 top-2 bottom-2 w-0.5 bg-gradient-to-b from-cyan-300 to-indigo-400 rounded-r shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
              )}
            </button>
          );
        })}

        {/* Settings (gear) — opens the Settings modal */}
        <button
          onClick={() => openSettingsModal()}
          className={`${iconBtn} ${isSettingsModalOpen ? iconActive : iconIdle}`}
          title="Settings & Models"
        >
          <Settings size={21} />
        </button>
      </div>

      <div className="relative flex flex-col items-center gap-2.5">
        <button
          onClick={() => setActiveSidebarTab('command')}
          className={`${iconBtn} ${activeSidebarTab === 'command' ? iconActive : iconIdle}`}
          title="Agent Command Center"
        >
          <Rocket size={20} />
        </button>

        <button
          type="button"
          onClick={openAccountModal}
          className={`relative ${iconBtn} ${iconIdle}`}
          title="Google & AI Accounts Sign-In Hub"
        >
          <UserCircle2 size={21} />
          {googleStatus.accounts.length > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#050811]" />
          )}
        </button>

        <button onClick={handleOpenFolder} className={`${iconBtn} ${iconIdle}`} title="Open Project Folder">
          <FolderOpen size={21} />
        </button>

        {/* Gold avatar — About / studio info (reference bottom gold dot) */}
        <button
          onClick={() => setShowAbout(true)}
          className="relative w-8 h-8 rounded-full bg-gradient-to-br from-[#f5c542] to-[#cb8d00] border border-amber-200/70 shadow-[0_0_14px_rgba(203,141,0,0.55)] flex items-center justify-center text-[11px] font-black text-[#231a00] cursor-pointer hover:brightness-110 transition-all"
          title="MONOAGENT Studio — About"
        >
          M
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#050811] ${
              engineOnline ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
            title={`NVIDIA Engine: ${engineOnline ? 'Key configured & active' : 'Add an NVIDIA API key in Settings'}`}
          />
        </button>
      </div>

      <AboutModal isOpen={showAbout} onClose={() => setShowAbout(false)} />
    </aside>
  );
};
