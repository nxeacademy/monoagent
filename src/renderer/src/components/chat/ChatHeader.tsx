import React, { useState, useRef, useEffect } from 'react';
import { Bot, ChevronDown, Zap, Sparkles, Plus, Code2, Key, Search, PanelRight, PanelBottom } from 'lucide-react';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { SPECIALIST_REGISTRY } from '@shared/specialists';
import { CLAUDE_AGENT_SKILLS } from '@shared/skills';
import { SpecialistRole } from '@shared/types';
import { ModelSelectorPopover } from './ModelSelectorPopover';
import { SessionSwitcherPopover } from './SessionSwitcherPopover';

interface ChatHeaderProps {
  isSearchOpen?: boolean;
  onToggleSearch?: () => void;
}

export const ChatHeader: React.FC<ChatHeaderProps> = ({ isSearchOpen, onToggleSearch }) => {
  const {
    activeSpecialist,
    setActiveSpecialist,
    activeSkill,
    setActiveSkill,
    roleModels,
    setRoleModel,
    nvidiaModels,
    nvidiaApiKeySet,
    refreshNvidiaModels,
    createNewSession,
  } = useAgentStore();

  const { activeProject, openSettingsModal, chatDock, setChatDock, setLayoutMode } = useWorkspaceStore();

  const [showSpecialistDropdown, setShowSpecialistDropdown] = useState(false);
  const [showSkillDropdown, setShowSkillDropdown] = useState(false);
  const specialistDropdownRef = useRef<HTMLDivElement>(null);
  const skillDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (specialistDropdownRef.current && !specialistDropdownRef.current.contains(e.target as Node)) {
        setShowSpecialistDropdown(false);
      }
      if (skillDropdownRef.current && !skillDropdownRef.current.contains(e.target as Node)) {
        setShowSkillDropdown(false);
      }
    };
    if (showSpecialistDropdown || showSkillDropdown) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showSpecialistDropdown, showSkillDropdown]);

  const specialistDef = SPECIALIST_REGISTRY[activeSpecialist] || SPECIALIST_REGISTRY.orchestrator;

  return (
    <>
      {/* Row 1: Agent Persona, Skill & Session Actions (Zero-Overlap Responsive Layout) */}
      <div className="flex items-center justify-between px-2.5 py-2 border-b border-[#1e293b]/90 bg-[#090d16]/95 backdrop-blur-xl select-none z-30 gap-1.5">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          {/* Specialist Dropdown */}
          <div className="relative min-w-0 shrink" ref={specialistDropdownRef}>
            <button
              type="button"
              onClick={() => {
                setShowSpecialistDropdown((v) => !v);
                setShowSkillDropdown(false);
              }}
              className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-[#101728]/90 hover:bg-[#152038] border border-white/[0.08] hover:border-cyan-500/35 transition-all cursor-pointer backdrop-blur-xl max-w-full"
              title={`Active Specialist: ${specialistDef.name}`}
            >
              <div
                className="w-3.5 h-3.5 rounded-md flex items-center justify-center text-white shrink-0 shadow-xs"
                style={{ backgroundColor: specialistDef.color }}
              >
                <Bot size={10} />
              </div>
              <span className="text-[11px] font-semibold text-slate-200 truncate">
                {specialistDef.name.replace(' Specialist', '').replace('MONOAGENT ', '')}
              </span>
              <ChevronDown size={10} className="text-slate-400 shrink-0" />
            </button>

            {showSpecialistDropdown && (
              <div className="absolute top-full left-0 mt-2 w-60 max-w-[calc(100vw-24px)] bg-[#090f1d]/98 border border-white/[0.12] rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.85)] backdrop-blur-2xl p-1.5 flex flex-col gap-1 z-50 animate-in fade-in zoom-in-95 duration-150">
                {Object.values(SPECIALIST_REGISTRY).map((s) => (
                  <div
                    key={s.role}
                    onClick={() => {
                      setActiveSpecialist(s.role as SpecialistRole);
                      setShowSpecialistDropdown(false);
                    }}
                    className={`flex items-center gap-2 p-2 rounded-xl cursor-pointer text-xs transition-colors min-w-0 ${
                      activeSpecialist === s.role
                        ? 'bg-cyan-500/20 text-cyan-200 font-semibold border border-cyan-400/30'
                        : 'text-slate-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div
                      className="w-4 h-4 rounded-md flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: s.color }}
                    >
                      <Bot size={10} />
                    </div>
                    <span className="truncate">{s.name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Skill Dropdown */}
          <div className="relative min-w-0 shrink" ref={skillDropdownRef}>
            <button
              type="button"
              onClick={() => {
                setShowSkillDropdown((v) => !v);
                setShowSpecialistDropdown(false);
              }}
              className={`flex items-center gap-1 px-2 py-1 rounded-xl border transition-all cursor-pointer backdrop-blur-xl max-w-full ${
                activeSkill
                  ? 'bg-cyan-950/40 border-cyan-500/50 text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.2)]'
                  : 'bg-[#101728]/80 hover:bg-[#152038] border-white/[0.08] hover:border-cyan-500/30 text-slate-300'
              }`}
              title={`Skill Mode: ${activeSkill ? CLAUDE_AGENT_SKILLS[activeSkill].name : 'Auto-Adaptive'}`}
            >
              <Zap size={10} className={`shrink-0 ${activeSkill ? 'text-cyan-400' : 'text-slate-400'}`} />
              <span className="text-[11px] font-semibold truncate">
                {activeSkill ? CLAUDE_AGENT_SKILLS[activeSkill].name.split(' ')[0] : 'Skill'}
              </span>
              <ChevronDown size={10} className="text-slate-400 shrink-0" />
            </button>

            {showSkillDropdown && (
              <div className="absolute top-full left-0 mt-2 w-[300px] max-w-[calc(100vw-24px)] bg-[#090f1d]/98 border border-white/[0.12] rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.85)] backdrop-blur-2xl p-2 flex flex-col gap-1 z-50 animate-in fade-in zoom-in-95 duration-150">
                <div
                  onClick={() => {
                    setActiveSkill(null);
                    setShowSkillDropdown(false);
                  }}
                  className={`flex items-center justify-between p-2 rounded-xl cursor-pointer text-xs transition-colors ${
                    activeSkill === null
                      ? 'bg-cyan-500/20 text-cyan-200 font-semibold border border-cyan-400/30'
                      : 'text-slate-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles size={12} className="text-cyan-400 shrink-0" />
                    <span className="font-semibold truncate">Auto-Adaptive</span>
                  </div>
                  <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-cyan-300 font-bold">
                    GENERAL
                  </span>
                </div>

                <div className="border-t border-white/[0.06] my-0.5" />

                {Object.values(CLAUDE_AGENT_SKILLS).map((skill) => {
                  const isSelected = activeSkill === skill.id;
                  return (
                    <div
                      key={skill.id}
                      onClick={() => {
                        setActiveSkill(skill.id);
                        setShowSkillDropdown(false);
                      }}
                      className={`flex flex-col gap-0.5 p-2 rounded-xl cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                          : 'text-slate-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-xs font-semibold flex items-center gap-1.5 min-w-0 truncate">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: skill.color }}
                          />
                          <span className="truncate">{skill.name}</span>
                        </span>
                        <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-cyan-300 font-bold shrink-0">
                          {skill.badge}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 leading-tight pl-3.5 line-clamp-2">
                        {skill.tagline}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Conversation Search, History & New Chat */}
        <div className="flex items-center gap-1 shrink-0">
          {onToggleSearch && (
            <button
              type="button"
              onClick={onToggleSearch}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isSearchOpen
                  ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                  : 'bg-[#101728]/80 hover:bg-[#152038] border-white/[0.08] hover:border-cyan-500/30 text-slate-400 hover:text-cyan-300'
              }`}
              title="Search Conversation (Ctrl+F)"
            >
              <Search size={13} />
            </button>
          )}

          <SessionSwitcherPopover />

          <button
            type="button"
            onClick={() => {
              const next = chatDock === 'right' ? 'bottom' : 'right';
              setChatDock(next);
              if (next === 'bottom') setLayoutMode('code');
            }}
            className="p-1.5 rounded-lg bg-[#101728]/80 hover:bg-[#152038] border border-white/[0.08] hover:border-cyan-500/30 text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
            title={chatDock === 'right' ? 'Dock chat to bottom' : 'Dock chat to right'}
          >
            {chatDock === 'right' ? <PanelBottom size={13} /> : <PanelRight size={13} />}
          </button>

          <button
            type="button"
            onClick={() => createNewSession(activeProject?.path)}
            className="p-1.5 rounded-lg bg-[#101728]/80 hover:bg-[#152038] border border-white/[0.08] hover:border-cyan-500/30 text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
            title="Start New Chat Session"
          >
            <Plus size={13} />
          </button>
        </div>
      </div>

      {/* Row 2: NVIDIA Engine Badge + Role Model Selector */}
      <div className="px-2.5 py-1.5 border-b border-white/[0.06] bg-[#070b15]/95 flex items-center justify-between gap-1.5 select-none text-[10.5px] font-mono shrink-0 flex-wrap z-20">
        <div className="inline-flex items-center p-0.5 rounded-xl bg-[#04070e] border border-white/[0.07] gap-0.5 max-w-full">
          <span
            className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-200 font-semibold shadow-[0_0_12px_rgba(16,185,129,0.2)] ring-1 ring-emerald-400/45"
            title="NVIDIA is MonoAgent's only AI engine"
          >
            <Code2 size={10} className="text-emerald-400" />
            <span>NVIDIA Core</span>
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                nvidiaApiKeySet ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
              }`}
            />
          </span>
        </div>

        <div className="flex items-center gap-1 ml-auto shrink-0">
          {!nvidiaApiKeySet && (
            <button
              type="button"
              onClick={openSettingsModal}
              className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-300 text-[9.5px] font-semibold cursor-pointer transition-colors"
              title="Add your NVIDIA API key in the Command Center"
            >
              <Key size={10} />
              <span>Add Key</span>
            </button>
          )}

          <span className="text-[9.5px] text-slate-500 hidden xl:inline">
            {specialistDef.name} model:
          </span>
          <ModelSelectorPopover
            selectedModel={roleModels[activeSpecialist]}
            availableModels={nvidiaModels}
            onSelectModel={(id) => setRoleModel(activeSpecialist, id)}
            onRefreshModels={refreshNvidiaModels}
          />
        </div>
      </div>
    </>
  );
};
