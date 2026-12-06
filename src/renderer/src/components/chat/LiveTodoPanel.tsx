import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ShieldCheck,
  X,
  Loader2,
  Circle,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ListChecks,
  Trash2,
} from 'lucide-react';
import { useAgentStore, LiveTodo } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';

/**
 * Live agent-driven todo panel (Claude Code TodoWrite pattern), pinned at the
 * top of the chat panel — part of the fixed header area, never in the scroll
 * stream. The agent creates/updates items via the todowrite tool; completing a
 * step auto-advances; Completed upgrades to Verified ONLY on a real verify
 * pass (applyVerifyResult). Finished items collapse upward into a compact row.
 */
export const LiveTodoPanel: React.FC = () => {
  const { liveTodos, isRunning, sendPrompt, clearLiveTodos } = useAgentStore();
  const { activeProject } = useWorkspaceStore();
  const [collapsed, setCollapsed] = useState(false);
  const [, setTick] = useState(0);

  const active = useMemo(() => liveTodos.find((t) => t.status === 'in_progress'), [liveTodos]);

  // Elapsed timer for the in-progress item.
  useEffect(() => {
    if (!active?.startedAt) return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [active?.id, active?.startedAt]);

  // Noise rule: single-step/trivial work shows no panel.
  if (liveTodos.length < 2) return null;

  const doneCount = liveTodos.filter((t) => t.status === 'completed' || t.status === 'verified').length;
  const total = liveTodos.length;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  const allVerified = liveTodos.every((t) => t.status === 'verified');
  const finished = liveTodos.filter((t) => t.status === 'completed' || t.status === 'verified');
  const remaining = liveTodos.filter((t) => t.status !== 'completed' && t.status !== 'verified');

  const elapsed = (t: LiveTodo): string => {
    if (!t.startedAt) return '';
    const end = t.status === 'in_progress' ? Date.now() : t.updatedAt;
    const sec = Math.max(0, Math.floor((end - t.startedAt) / 1000));
    return sec > 0 ? `${sec}s` : '';
  };

  const renderItem = (t: LiveTodo) => (
    <div
      key={t.id}
      data-todo-id={t.id}
      data-todo-status={t.status}
      className={`flex items-center gap-2 px-2 py-1 rounded-lg text-[11px] ${
        t.status === 'in_progress'
          ? 'bg-cyan-500/12 border border-cyan-400/35 text-cyan-100'
          : t.status === 'failed'
            ? 'bg-rose-500/10 border border-rose-400/35 text-rose-200'
            : 'text-slate-300'
      }`}
    >
      {t.status === 'verified' ? (
        <ShieldCheck size={13} className="text-emerald-400 shrink-0" />
      ) : t.status === 'completed' ? (
        <span className="w-[13px] h-[13px] rounded-full bg-emerald-500/25 border border-emerald-400/50 flex items-center justify-center shrink-0">
          <Check size={9} className="text-emerald-300" />
        </span>
      ) : t.status === 'in_progress' ? (
        <Loader2 size={13} className="text-cyan-300 animate-spin shrink-0" />
      ) : t.status === 'failed' ? (
        <span className="w-[13px] h-[13px] rounded-full bg-rose-500/25 border border-rose-400/50 flex items-center justify-center shrink-0">
          <X size={9} className="text-rose-300" />
        </span>
      ) : (
        <Circle size={13} className="text-slate-600 shrink-0" />
      )}
      <span
        className={`flex-1 truncate ${
          t.status === 'completed' || t.status === 'verified' ? 'text-slate-400 line-through decoration-slate-600' : ''
        }`}
        title={t.title}
      >
        {t.title}
      </span>
      {t.status === 'verified' && (
        <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 shrink-0">
          Verified
        </span>
      )}
      {t.status === 'in_progress' && elapsed(t) && (
        <span className="text-[9.5px] font-mono text-cyan-300/80 shrink-0">{elapsed(t)}</span>
      )}
      {t.status === 'failed' && (
        <button
          type="button"
          disabled={isRunning}
          onClick={() =>
            sendPrompt(
              activeProject?.path || '',
              `Retry the failed step "${t.title}"${t.detail ? ` — previous failure: ${t.detail}` : ''}. Fix the root cause and verify the result.`
            )
          }
          className="flex items-center gap-1 text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100 disabled:opacity-40 cursor-pointer shrink-0"
          title="Ask the agent to retry this step"
        >
          <RotateCcw size={9} />
          Retry
        </button>
      )}
      {(t.status === 'failed' || (t.detail && t.status === 'in_progress' && t.verifyFailures > 0)) && t.detail && (
        <span className="text-[9.5px] text-rose-300/90 truncate max-w-[150px] shrink-0" title={t.detail}>
          {t.detail}
        </span>
      )}
    </div>
  );

  return (
    <div
      data-live-todo-panel
      className="relative border-b border-cyan-400/20 bg-[#060d1d]/95 backdrop-blur-xl px-2.5 py-1.5 z-20 shrink-0 min-w-0 overflow-hidden"
    >
      <div className="flex items-center gap-2 min-w-0">
        <ListChecks size={12} className="text-cyan-300 shrink-0" />
        <span className="text-[10.5px] font-mono font-semibold text-slate-200 shrink-0">
          {doneCount}/{total}
        </span>
        <div className="flex-1 min-w-[40px] h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              allVerified
                ? 'bg-gradient-to-r from-emerald-400 to-teal-300'
                : 'bg-gradient-to-r from-cyan-400 to-violet-400'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        {collapsed && active && (
          <span className="text-[10.5px] text-cyan-200 truncate max-w-[180px]" title={active.title}>
            {active.title}
          </span>
        )}
        {allVerified && (
          <span className="text-[9.5px] font-mono text-emerald-300 shrink-0">ALL VERIFIED</span>
        )}
        {!isRunning && doneCount === total && (
          <button
            type="button"
            onClick={clearLiveTodos}
            className="p-1 rounded hover:bg-white/[0.08] text-slate-500 hover:text-slate-300 cursor-pointer shrink-0"
            title="Clear finished checklist"
          >
            <Trash2 size={11} />
          </button>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-cyan-300 cursor-pointer shrink-0"
          title={collapsed ? 'Expand checklist' : 'Collapse checklist'}
        >
          {collapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
        </button>
      </div>
      {!collapsed && (
        <div className="mt-1.5 space-y-0.5 max-h-[168px] overflow-y-auto pr-0.5">
          {/* Finished items compact on top; active item always in view below them. */}
          {finished.map(renderItem)}
          {remaining.map(renderItem)}
        </div>
      )}
    </div>
  );
};
