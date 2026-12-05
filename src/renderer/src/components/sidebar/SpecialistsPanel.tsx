import React, { useState, useMemo } from 'react';
import {
  Cpu,
  Compass,
  Search,
  Layout,
  Server,
  Database,
  Code2,
  Bug,
  CheckCircle2,
  ShieldAlert,
  BookOpen,
  Play,
  RotateCcw,
  Sparkles,
  Zap,
  ChevronDown,
  ChevronRight,
  X,
} from 'lucide-react';
import { SPECIALIST_REGISTRY } from '@shared/specialists';
import { CLAUDE_AGENT_SKILLS, SkillId } from '@shared/skills';
import { SpecialistRole } from '@shared/types';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';

const ICON_MAP: Record<string, React.FC<{ size?: number; className?: string }>> = {
  Cpu,
  Compass,
  Search,
  Layout,
  Server,
  Database,
  Code2,
  Bug,
  CheckCircle2,
  ShieldAlert,
  BookOpen,
};

const SPECIALIST_QUICK_TASKS: Record<SpecialistRole, { label: string; prompt: string }> = {
  orchestrator: {
    label: 'Plan Milestone',
    prompt: '/plan inspect workspace architecture and outline the highest-impact next milestone.',
  },
  architect: {
    label: 'Map Architecture',
    prompt:
      '/architect audit module boundaries, state stores, and TypeScript contracts in this workspace.',
  },
  researcher: {
    label: 'Audit Dependencies',
    prompt: 'Analyze package dependencies, configurations, and technical constraints cleanly.',
  },
  frontend: {
    label: 'Polish UI/UX',
    prompt:
      'Audit React UI components for layout, responsiveness, accessibility, and visual polish.',
  },
  backend: {
    label: 'Audit Services',
    prompt:
      'Review main-process services, IPC contracts, and error handling for reliability improvements.',
  },
  database: {
    label: 'Review Storage',
    prompt: 'Inspect local persistence, schemas, and query safety across stores and vaults.',
  },
  coder: {
    label: 'Clean Refactor',
    prompt: 'Identify duplicated or overly complex code paths and suggest surgical cleanups.',
  },
  debugger: {
    label: 'Bug Hunter',
    prompt:
      '/fix scan all project files for syntax, runtime, or state bugs and apply surgical repairs.',
  },
  tester: {
    label: 'Run & Verify Tests',
    prompt: '/test run existing tests, check edge cases, and report any regressions.',
  },
  reviewer: {
    label: 'Security Audit',
    prompt:
      'Audit the codebase for security risks, missing input checks, and performance bottlenecks.',
  },
  documentation: {
    label: 'Update Docs',
    prompt: 'Generate concise, accurate developer documentation summarizing project modules and usage.',
  },
};

export const SpecialistsPanel: React.FC = () => {
  const {
    activeSpecialist,
    setActiveSpecialist,
    activeSkill,
    setActiveSkill,
    isRunning,
    sendPrompt,
  } = useAgentStore();
  const { activeProject } = useWorkspaceStore();

  const [tab, setTab] = useState<'agents' | 'skills'>('agents');
  const [query, setQuery] = useState('');
  const [expandedPromptRole, setExpandedPromptRole] = useState<string | null>(null);

  const specialists = useMemo(() => Object.values(SPECIALIST_REGISTRY), []);
  const skills = useMemo(() => Object.values(CLAUDE_AGENT_SKILLS), []);

  const filteredSpecialists = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return specialists;
    return specialists.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.tagline.toLowerCase().includes(q) ||
        s.role.toLowerCase().includes(q)
    );
  }, [specialists, query]);

  const filteredSkills = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.tagline.toLowerCase().includes(q) ||
        s.badge.toLowerCase().includes(q)
    );
  }, [skills, query]);

  const activeSpecDef = SPECIALIST_REGISTRY[activeSpecialist] || SPECIALIST_REGISTRY.orchestrator;
  const ActiveSpecIcon = ICON_MAP[activeSpecDef.avatarIcon] || Cpu;

  const handleDispatchTask = (role: SpecialistRole, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveSpecialist(role);
    if (isRunning) return;
    const task = SPECIALIST_QUICK_TASKS[role];
    if (task) {
      sendPrompt(activeProject?.path || '', task.prompt);
    }
  };

  return (
    <div className="wave-tint flex flex-col h-full bg-[#080d19]/95 backdrop-blur-xl select-none text-slate-200">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.08] bg-[#060a14]/90 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles size={13} className="text-cyan-400 shrink-0" />
          <span className="text-[11px] font-bold tracking-wider text-slate-200 uppercase truncate">
            Agent Studio ({specialists.length})
          </span>
        </div>

        {activeSpecialist !== 'orchestrator' && (
          <button
            type="button"
            onClick={() => setActiveSpecialist('orchestrator')}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[10px] font-mono text-slate-300 hover:text-cyan-300 transition-colors cursor-pointer shrink-0"
            title="Reset back to MONOAGENT Lead auto-coordinator"
          >
            <RotateCcw size={9.5} />
            <span>Lead</span>
          </button>
        )}
      </div>

      {/* Active Agent Summary Card */}
      <div className="px-2.5 pt-2.5 pb-2 border-b border-white/[0.06] shrink-0">
        <div
          className="relative overflow-hidden rounded-xl p-2.5 bg-[#0c1426]/90 border border-white/[0.1]"
          style={{ borderColor: `${activeSpecDef.color}55` }}
        >
          <div
            className="absolute top-0 inset-x-0 h-[1.5px]"
            style={{
              background: `linear-gradient(90deg, transparent, ${activeSpecDef.color}, transparent)`,
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0 shadow-md"
                style={{ backgroundColor: activeSpecDef.color }}
              >
                <ActiveSpecIcon size={14} />
              </div>
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11.5px] font-bold text-white truncate">
                    {activeSpecDef.name}
                  </span>
                  {isRunning && (
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping shrink-0" />
                  )}
                </div>
                <span className="text-[10px] text-slate-400 truncate">
                  {activeSkill
                    ? `Skill: ${CLAUDE_AGENT_SKILLS[activeSkill].name}`
                    : 'Auto-Adaptive Mode'}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={isRunning}
              onClick={(e) => handleDispatchTask(activeSpecialist, e)}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-[10px] font-semibold cursor-pointer disabled:opacity-40 transition-colors shrink-0"
              title={SPECIALIST_QUICK_TASKS[activeSpecialist]?.label}
            >
              <Play size={9.5} fill="currentColor" />
              <span>Run</span>
            </button>
          </div>
        </div>

        {/* Filter + Sub-tabs */}
        <div className="mt-2 flex flex-col gap-1.5">
          <div className="relative flex items-center">
            <Search size={11} className="absolute left-2.5 text-slate-500 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tab === 'agents' ? 'Search specialists…' : 'Search skill modes…'}
              className="w-full h-7 bg-[#050811]/90 border border-white/[0.08] focus:border-cyan-500/60 rounded-lg pl-7 pr-7 text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 text-slate-500 hover:text-slate-300 cursor-pointer"
              >
                <X size={11} />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 p-0.5 rounded-lg bg-[#050811] border border-white/[0.07] text-[10.5px] font-mono">
            <button
              type="button"
              onClick={() => setTab('agents')}
              className={`py-1 rounded-md transition-colors cursor-pointer font-semibold ${
                tab === 'agents'
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/35'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Specialists ({specialists.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('skills')}
              className={`py-1 rounded-md transition-colors cursor-pointer font-semibold ${
                tab === 'skills'
                  ? 'bg-violet-500/20 text-violet-200 ring-1 ring-violet-400/35'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Skills ({skills.length})
            </button>
          </div>
        </div>
      </div>

      {/* Roster / Skills List */}
      <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5">
        {tab === 'agents' ? (
          filteredSpecialists.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No specialist matches "{query}".
            </div>
          ) : (
            filteredSpecialists.map((spec) => {
              const Icon = ICON_MAP[spec.avatarIcon] || Cpu;
              const isActive = activeSpecialist === spec.role;
              const isPromptOpen = expandedPromptRole === spec.role;
              const quickTask = SPECIALIST_QUICK_TASKS[spec.role as SpecialistRole];

              return (
                <div
                  key={spec.role}
                  onClick={() => setActiveSpecialist(spec.role as SpecialistRole)}
                  className={`group/card relative overflow-hidden rounded-xl p-2.5 cursor-pointer transition-all border ${
                    isActive
                      ? 'bg-[#0d182d]/95 border-cyan-400/50 shadow-[0_6px_20px_rgba(6,182,212,0.14)]'
                      : 'bg-[#0c1220]/70 border-white/[0.07] hover:bg-[#111a2e] hover:border-white/[0.15]'
                  }`}
                >
                  {/* Color Left Rail */}
                  <span
                    className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r-full transition-opacity"
                    style={{
                      backgroundColor: spec.color,
                      opacity: isActive ? 1 : 0.45,
                    }}
                  />

                  <div className="flex items-start justify-between gap-2 pl-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className="w-6 h-6 rounded-lg flex items-center justify-center text-white shrink-0 shadow-xs"
                        style={{ backgroundColor: spec.color }}
                      >
                        <Icon size={12} />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11.5px] font-semibold text-slate-100 truncate">
                          {spec.name}
                        </span>
                        <span className="text-[10px] text-slate-400 leading-snug line-clamp-2">
                          {spec.tagline}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isActive && (
                        <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[9px] font-mono font-bold">
                          ACTIVE
                        </span>
                      )}
                      {quickTask && !isRunning && (
                        <button
                          type="button"
                          onClick={(e) => handleDispatchTask(spec.role as SpecialistRole, e)}
                          className="hidden group-hover/card:flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/[0.08] hover:bg-cyan-500/25 border border-white/[0.12] hover:border-cyan-400/45 text-[9.5px] font-mono text-slate-200 hover:text-cyan-100 cursor-pointer"
                          title={quickTask.label}
                        >
                          <Play size={8.5} fill="currentColor" />
                          <span>Run</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Subtle Toggle for Role Instructions */}
                  <div className="mt-1.5 pl-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedPromptRole(isPromptOpen ? null : spec.role);
                      }}
                      className="inline-flex items-center gap-1 text-[9.5px] font-mono text-slate-500 hover:text-slate-300 cursor-pointer"
                    >
                      {isPromptOpen ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                      <span>System directive</span>
                    </button>

                    {isPromptOpen && (
                      <div className="mt-1.5 p-2 rounded-lg bg-black/45 border border-white/[0.06] text-[10px] font-mono text-slate-400 leading-relaxed whitespace-pre-wrap select-text">
                        {spec.systemPrompt}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )
        ) : (
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => setActiveSkill(null)}
              className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                activeSkill === null
                  ? 'bg-cyan-500/15 border-cyan-400/45 text-cyan-100'
                  : 'bg-[#0c1220]/70 border-white/[0.07] hover:bg-[#111a2e] text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles size={13} className="text-cyan-400 shrink-0" />
                <div className="flex flex-col min-w-0">
                  <span className="text-[11.5px] font-semibold">Auto-Adaptive Skill</span>
                  <span className="text-[10px] text-slate-400">
                    Automatically matches skill mode to your prompt
                  </span>
                </div>
              </div>
              {activeSkill === null && (
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[9px] font-mono font-bold">
                  AUTO
                </span>
              )}
            </button>

            {filteredSkills.map((skill) => {
              const selected = activeSkill === skill.id;
              return (
                <button
                  key={skill.id}
                  type="button"
                  onClick={() => setActiveSkill(selected ? null : (skill.id as SkillId))}
                  className={`flex flex-col gap-1 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    selected
                      ? 'bg-[#0d182d]/95 border-violet-400/50 text-white'
                      : 'bg-[#0c1220]/70 border-white/[0.07] hover:bg-[#111a2e] text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="flex items-center gap-1.5 text-[11.5px] font-semibold truncate">
                      <Zap size={11} style={{ color: skill.color }} className="shrink-0" />
                      <span className="truncate">{skill.name}</span>
                    </span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/[0.1] text-slate-300 shrink-0">
                      {skill.badge}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400 leading-snug">{skill.tagline}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
