import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Circle,
  Loader2,
  AlertCircle,
  ListChecks,
  Sparkles,
  Bot,
  Play,
  Check,
} from 'lucide-react';
import { TaskStep } from '@shared/types';
import { SPECIALIST_REGISTRY } from '@shared/specialists';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';

interface TaskPlanChecklistProps {
  steps: TaskStep[];
  rawPlanMarkdown?: string;
  onExecutePlan?: () => void;
}

export const TaskPlanChecklist: React.FC<TaskPlanChecklistProps> = ({
  steps,
  rawPlanMarkdown,
  onExecutePlan,
}) => {
  if (!steps || steps.length === 0) return null;

  // Local state synchronized with live streaming todowrite updates
  const [localSteps, setLocalSteps] = useState<TaskStep[]>(steps);
  useEffect(() => {
    setLocalSteps(steps);
  }, [steps]);
  const { sendPrompt, isRunning } = useAgentStore();
  const { activeProject, addOrUpdateArtifact, setLayoutMode } = useWorkspaceStore();

  const handleToggleStep = (idx: number) => {
    setLocalSteps((prev) =>
      prev.map((s, i) => {
        if (i === idx) {
          return {
            ...s,
            status: s.status === 'completed' ? 'pending' : 'completed',
          };
        }
        return s;
      })
    );
  };

  const completedCount = localSteps.filter((s) => s.status === 'completed').length;
  const progressPercent = Math.round((completedCount / localSteps.length) * 100);

  const handleExecuteNext = () => {
    const projectPath = activeProject?.path;
    if (!projectPath || isRunning) return;
    const pendingStep = localSteps.find((s) => s.status !== 'completed');
    if (pendingStep) {
      sendPrompt(projectPath, `Execute and implement step: "${pendingStep.title}"`);
    } else {
      sendPrompt(projectPath, `All plan steps completed. Run verification and tests.`);
    }
  };

  const handleProceedAll = () => {
    if (onExecutePlan) {
      onExecutePlan();
      return;
    }
    const projectPath = activeProject?.path;
    if (!projectPath || isRunning) return;
    const remaining = localSteps.filter((s) => s.status !== 'completed').map((s) => `- ${s.title}`).join('\n');
    sendPrompt(
      projectPath,
      remaining
        ? `Implement all remaining plan steps completely inside "${projectPath}" and verify:\n${remaining}`
        : `Verify the completed implementation and run tests.`
    );
  };

  const handleOpenArtifactStudio = () => {
    const md =
      rawPlanMarkdown ||
      `# Implementation Plan\n\n${localSteps
        .map((s) => `- [${s.status === 'completed' ? 'x' : ' '}] ${s.title}`)
        .join('\n')}`;
    addOrUpdateArtifact({
      id: `art_plan_${Date.now()}`,
      title: 'Implementation Plan',
      category: 'plan',
      content: md,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      status: 'active',
      tags: ['plan'],
    });
    setLayoutMode('artifacts');
  };

  return (
    <div className="my-3 rounded-2xl glass-panel border border-cyan-500/30 overflow-hidden shadow-[0_12px_40px_rgba(0,0,0,0.5)] backdrop-blur-2xl relative select-none">
      {/* Ambient background glow flares */}
      <div className="absolute -top-12 -left-12 w-36 h-36 bg-cyan-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-12 -right-12 w-36 h-36 bg-violet-600/15 rounded-full blur-3xl pointer-events-none" />

      {/* Glass Header */}
      <div className="px-4 py-2.5 bg-gradient-to-r from-cyan-950/40 via-slate-900/40 to-violet-950/40 border-b border-white/[0.08] flex items-center justify-between relative z-10">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-lg bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.3)]">
            <ListChecks size={13} />
          </div>
          <div>
            <span className="text-xs font-bold text-slate-100 tracking-wide block">
              Implementation Plan
            </span>
            <span className="text-[10px] text-slate-400 font-mono">
              Antigravity Interactive Checklist
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-950/50 border border-cyan-500/30 text-[11px] font-mono text-cyan-300 font-semibold shadow-xs">
            <Sparkles size={11} className="text-cyan-400" />
            <span>{completedCount}/{localSteps.length} Steps</span>
            <span className="text-slate-400">({progressPercent}%)</span>
          </div>
        </div>
      </div>

      {/* Shimmering Glass Progress Bar */}
      <div className="w-full bg-white/[0.04] h-1.5 relative overflow-hidden">
        <div
          className="bg-gradient-to-r from-cyan-400 via-sky-400 to-emerald-400 h-full transition-all duration-300 relative"
          style={{ width: `${progressPercent}%` }}
        >
          <div className="absolute inset-0 bg-white/20 animate-pulse" />
        </div>
      </div>

      {/* Steps List */}
      <div className="p-2.5 flex flex-col gap-1.5 relative z-10 bg-transparent">
        {localSteps.map((step, idx) => {
          const specialist = SPECIALIST_REGISTRY[step.specialist] || SPECIALIST_REGISTRY.orchestrator;
          const isActive = step.status === 'active' || (step.status as string) === 'in_progress';
          const isDone = step.status === 'completed';
          const isFailed = step.status === 'failed';
          const showSpecialistBadge = Boolean(step.specialist && step.specialist !== 'orchestrator');
          const stepNum = String(idx + 1).padStart(2, '0');

          return (
            <div
              key={step.id || idx}
              onClick={() => handleToggleStep(idx)}
              className={`flex items-center justify-between p-2 rounded-xl border backdrop-blur-md transition-all duration-150 cursor-pointer ${
                isActive
                  ? 'bg-cyan-950/30 border-cyan-500/50 text-cyan-100 shadow-[0_4px_20px_rgba(6,182,212,0.15)] ring-1 ring-cyan-400/20'
                  : isDone
                  ? 'bg-emerald-950/20 border-emerald-500/30 text-slate-300 shadow-xs'
                  : isFailed
                  ? 'bg-rose-950/20 border-rose-500/40 text-rose-200'
                  : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
              }`}
              title="Click to toggle checkbox"
            >
              {/* Left Step Title & Checkbox */}
              <div className="flex items-center gap-2.5 truncate flex-1 mr-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleStep(idx);
                  }}
                  className={`w-5 h-5 rounded-md flex items-center justify-center font-mono text-[10px] font-bold shrink-0 border transition-all ${
                    isDone
                      ? 'bg-emerald-500/30 border-emerald-400/70 text-emerald-300'
                      : isActive
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                      : 'bg-white/[0.04] border-white/[0.12] text-slate-500 hover:border-cyan-400/50'
                  }`}
                >
                  {isDone ? <Check size={11} strokeWidth={3} /> : stepNum}
                </button>

                <div className="flex items-center gap-2 truncate">
                  {isActive && (
                    <Loader2 size={12} className="text-cyan-400 animate-spin shrink-0" />
                  )}
                  {isFailed && (
                    <AlertCircle size={12} className="text-rose-400 shrink-0" />
                  )}
                  <span
                    className={`truncate text-xs ${
                      isActive
                        ? 'font-semibold text-white'
                        : isDone
                        ? 'line-through text-slate-400/80'
                        : 'text-slate-200'
                    }`}
                  >
                    {step.title}
                  </span>
                </div>
              </div>

              {/* Right Specialist Pill (only shown for specialized steps so titles stay readable) */}
              {showSpecialistBadge && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <div
                    className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-mono font-medium border"
                    style={{
                      backgroundColor: `${specialist.color}15`,
                      borderColor: `${specialist.color}40`,
                      color: specialist.color,
                    }}
                  >
                    <Bot size={10} />
                    <span>{specialist.name.replace(' Specialist', '')}</span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Action Footer: Open in Studio, Execute Step, Proceed All */}
      <div className="px-3 py-2 bg-black/20 border-t border-white/[0.06] flex items-center justify-between gap-2 text-xs flex-wrap">
        <button
          type="button"
          onClick={handleOpenArtifactStudio}
          className="text-[11px] text-slate-400 hover:text-cyan-300 font-mono cursor-pointer transition-colors"
          title="Open checklist in Artifact Studio"
        >
          Open in Studio ↗
        </button>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExecuteNext}
            disabled={isRunning || !activeProject}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-slate-200 font-medium text-[11px] transition-all cursor-pointer disabled:opacity-50"
          >
            <Play size={10} />
            <span>{completedCount === localSteps.length ? 'Verify' : 'Next Step'}</span>
          </button>
          <button
            type="button"
            onClick={handleProceedAll}
            disabled={isRunning || !activeProject}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gradient-to-r from-cyan-500 to-violet-600 hover:from-cyan-400 hover:to-violet-500 text-white font-semibold text-[11px] transition-all cursor-pointer disabled:opacity-50 shadow-md shadow-cyan-900/30"
          >
            <Play size={10} fill="currentColor" />
            <span>Proceed All</span>
          </button>
        </div>
      </div>
    </div>
  );
};