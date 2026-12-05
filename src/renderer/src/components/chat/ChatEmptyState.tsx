import React from 'react';
import {
  Sparkles,
  ListChecks,
  Bot,
  Zap,
  ShieldCheck,
  Folder,
  FolderOpen,
  Code2,
  ArrowUpRight,
  Cpu,
  UserCheck,
} from 'lucide-react';
import { QuickPromptsBar } from './QuickPromptsBar';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { useAuthStore } from '../../store/authStore';

interface ChatEmptyStateProps {
  onSelectPrompt: (prompt: string) => void;
}

export const ChatEmptyState: React.FC<ChatEmptyStateProps> = ({ onSelectPrompt }) => {
  const { activeProject, setActiveProject, refreshFileTree } = useWorkspaceStore();
  const { nvidiaModel, roleModels, activeSpecialist } = useAgentStore();
  const { googleStatus, openAccountModal } = useAuthStore();

  const activeGoogle = googleStatus.accounts.find((a) => a.id === googleStatus.activeAccountId);

  const activeModel = roleModels[activeSpecialist] || nvidiaModel;

  const engineMeta = {
    name: 'NVIDIA',
    subtitle: 'High-speed reasoning & tool calling engine',
    glow: 'from-emerald-500/35 via-cyan-500/20 to-teal-500/35',
    border: 'border-emerald-400/40',
    iconBg: 'text-emerald-300 shadow-[0_8px_32px_rgba(16,185,129,0.28)]',
    badgeClass: 'bg-emerald-950/60 border-emerald-500/35 text-emerald-300',
    Icon: Code2,
  };

  const EngineIcon = engineMeta.Icon;

  const handleOpenFolder = async () => {
    try {
      const proj = await window.monoagent.fs.openDirectoryDialog();
      if (proj) {
        setActiveProject(proj);
        await refreshFileTree();
      }
    } catch {}
  };

  const actionCards = [
    {
      title: 'Build Web App',
      cmd: '/build',
      desc: 'Plan architecture & scaffold production files',
      prompt:
        '/plan and build a complete responsive web app with modular architecture, interactive UI, and clean styles',
      icon: ListChecks,
      color: 'text-cyan-300',
      iconColor: 'text-cyan-400',
      hoverBorder: 'hover:border-cyan-400/45',
      topLine: 'from-cyan-400/60 to-transparent',
      grad: 'linear-gradient(140deg, rgba(34,211,238,0.85), rgba(21,84,221,0.55))',
      glow: 'rgba(34,211,238,0.35)',
    },
    {
      title: '1-Click Bug Hunter',
      cmd: '/fix',
      desc: 'Deep audit, catch errors & apply surgical patches',
      prompt: '/fix scan all project files, catch syntax and import errors, and apply surgical repairs',
      icon: Bot,
      color: 'text-rose-300',
      iconColor: 'text-rose-400',
      hoverBorder: 'hover:border-rose-400/45',
      topLine: 'from-rose-400/60 to-transparent',
      grad: 'linear-gradient(140deg, rgba(251,113,133,0.85), rgba(225,29,72,0.5))',
      glow: 'rgba(244,63,94,0.35)',
    },
    {
      title: 'Architect Code',
      cmd: '/architect',
      desc: 'Modular TypeScript components, stores & contracts',
      prompt:
        '/architect design and scaffold clean TypeScript modules with strict types and contracts',
      icon: Zap,
      color: 'text-amber-300',
      iconColor: 'text-amber-400',
      hoverBorder: 'hover:border-amber-400/45',
      topLine: 'from-amber-400/60 to-transparent',
      grad: 'linear-gradient(140deg, rgba(245,197,66,0.9), rgba(203,141,0,0.55))',
      glow: 'rgba(203,141,0,0.38)',
    },
    {
      title: 'Test Autopilot',
      cmd: '/test',
      desc: 'Automated test suites & regression checks',
      prompt: '/test write and execute automated tests to verify edge cases',
      icon: ShieldCheck,
      color: 'text-emerald-300',
      iconColor: 'text-emerald-400',
      hoverBorder: 'hover:border-emerald-400/45',
      topLine: 'from-emerald-400/60 to-transparent',
      grad: 'linear-gradient(140deg, rgba(52,255,170,0.9), rgba(0,158,106,0.55))',
      glow: 'rgba(16,185,129,0.38)',
    },
  ];

  return (
    <div className="grad-border grad-border-green relative flex flex-col items-center justify-center px-4 py-5 text-center select-none my-1 rounded-[22px] overflow-hidden">
      {/* Ambient Hero Icon — glowing green double-ring (per UI reference) */}
      <div className="relative mb-3">
        <div className="absolute -inset-3 rounded-full bg-emerald-500/25 blur-xl pointer-events-none" />
        <div className="relative w-20 h-20 rounded-full border-2 border-emerald-400/80 shadow-[0_0_38px_rgba(16,185,129,0.55),inset_0_0_18px_rgba(16,185,129,0.3)] flex items-center justify-center">
          <div className="w-[62px] h-[62px] rounded-full border border-emerald-300/50 bg-emerald-500/10 flex items-center justify-center text-emerald-300">
            <EngineIcon size={30} className="animate-pulse" />
          </div>
        </div>
      </div>

      {/* Studio Title & Active Engine Subtitle */}
      <h2 className="text-lg font-bold bg-gradient-to-r from-white via-cyan-100 to-slate-300 bg-clip-text text-transparent tracking-tight">
        MONOAGENT Studio
      </h2>
      <p className="text-[11.5px] text-slate-400 max-w-xs mt-1 mb-3 leading-snug">
        <span className="text-slate-200 font-semibold">{engineMeta.name}</span>
        <span className="mx-1.5 text-slate-600">·</span>
        <span>{engineMeta.subtitle}</span>
      </p>

      {/* Status Badges Strip — reference: gold-glass Open Folder + green-glass pill */}
      <div className="flex flex-wrap items-center justify-center gap-2 mb-4 text-[10px] font-mono max-w-sm">
        {!activeProject && (
          <button
            type="button"
            onClick={handleOpenFolder}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1a1206]/85 hover:bg-[#2a1d08]/90 border-[1.5px] border-[#f5c542]/80 text-amber-100 text-[11px] font-bold shadow-[0_0_18px_rgba(203,141,0,0.4),inset_0_0_10px_rgba(203,141,0,0.12)] transition-all cursor-pointer"
            title="Open a project workspace folder"
          >
            <FolderOpen size={12} className="shrink-0 text-[#f5c542]" />
            <span>Open Folder</span>
          </button>
        )}

        {activeProject ? (
          <span
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#04160d]/85 border-[1.5px] border-emerald-400/75 text-emerald-100 text-[11px] shadow-[0_0_16px_rgba(16,185,129,0.35)] max-w-[230px]"
            title={activeProject.path}
          >
            <Folder size={11} className="text-emerald-300 shrink-0" />
            <span className="truncate">{activeProject.path}</span>
          </span>
        ) : (
          <span
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#04160d]/85 border-[1.5px] border-emerald-400/75 text-emerald-100 text-[11px] shadow-[0_0_16px_rgba(16,185,129,0.35)] max-w-[230px]"
            title={activeModel}
          >
            <Cpu size={11} className="shrink-0 text-emerald-300" />
            <span className="truncate">{activeModel}</span>
          </span>
        )}

        {activeGoogle && (
          <button
            type="button"
            onClick={openAccountModal}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 transition-colors cursor-pointer max-w-[160px]"
            title="Manage Google Account"
          >
            <UserCheck size={9.5} className="shrink-0" />
            <span className="truncate">{activeGoogle.email.split('@')[0]}</span>
          </button>
        )}
      </div>

      {/* 2x2 Action Blueprint Grid */}
      <div className="grid grid-cols-2 gap-2 w-full max-w-sm mb-3">
        {actionCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => onSelectPrompt(card.prompt)}
              style={{
                background: `linear-gradient(#050f22, #050f22) padding-box, ${card.grad} border-box`,
                border: '1px solid transparent',
                boxShadow: `0 0 16px -4px ${card.glow}`,
              }}
              className={`relative overflow-hidden flex flex-col items-start p-2.5 rounded-xl ${card.hoverBorder} text-left transition-all duration-200 cursor-pointer group hover:-translate-y-0.5`}
            >
              <div
                className={`absolute top-0 inset-x-0 h-[1px] bg-gradient-to-r ${card.topLine} opacity-60 group-hover:opacity-100 transition-opacity`}
              />
              <div className="flex items-center justify-between w-full mb-1">
                <div className={`flex items-center gap-1.5 ${card.color} text-[11.5px] font-semibold`}>
                  <Icon size={13} className={`${card.iconColor} shrink-0`} />
                  <span className="truncate">{card.title}</span>
                </div>
                <ArrowUpRight
                  size={11}
                  className="text-slate-600 group-hover:text-slate-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
                />
              </div>
              <span className="text-[10px] text-slate-400 group-hover:text-slate-300 leading-snug line-clamp-2">
                {card.desc}
              </span>
              <span className="mt-1.5 text-[9px] font-mono px-1.5 py-0.2 rounded bg-white/[0.04] border border-white/[0.06] text-slate-400 group-hover:text-cyan-300">
                {card.cmd}
              </span>
            </button>
          );
        })}
      </div>

      <div className="w-full max-w-sm">
        <QuickPromptsBar onSelectPrompt={onSelectPrompt} />
      </div>
    </div>
  );
};
