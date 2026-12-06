import React, { useCallback, useEffect, useState } from 'react';

/**
 * Run Trajectories (#9): every agent run leaves a tool-level trajectory.
 * This section lists past runs, replays one step by step, and exports a
 * run as an eval case (for the eval harness) in one click.
 */
const sectionTitle = 'text-[11px] font-bold tracking-widest text-cyan-300 uppercase';
const card =
  'rounded-2xl border border-cyan-400/15 bg-[#0a1428]/80 backdrop-blur-md p-3 space-y-2 shadow-[0_0_24px_rgba(34,211,238,0.06)]';
const btnGhost =
  'px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-cyan-300/20 text-cyan-100 text-[11px] cursor-pointer transition-colors disabled:opacity-40';

interface TrajSummary {
  runId: string;
  startedAt: number;
  prompt: string;
  model: string;
  status: string;
  steps: number;
}

export const TrajectoriesSection: React.FC = () => {
  const [runs, setRuns] = useState<TrajSummary[]>([]);
  const [open, setOpen] = useState<{ header: any; steps: any[]; footer: any } | null>(null);
  const [evalOut, setEvalOut] = useState('');

  const refresh = useCallback(async () => {
    try {
      const list = await (window as any).monoagent?.trajectories?.list();
      if (Array.isArray(list)) setRuns(list);
    } catch {}
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const statusColor = (s: string) =>
    s === 'completed' ? 'text-emerald-300' : s === 'plan_ready' ? 'text-cyan-300' : 'text-rose-300';

  return (
    <div className={card}>
      <div className="flex items-center justify-between">
        <div className={sectionTitle}>Run Trajectories</div>
        <button className={btnGhost} onClick={refresh}>
          Refresh
        </button>
      </div>
      <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
        {runs.length === 0 && (
          <div className="text-[11px] text-slate-500">No recorded runs yet — trajectories appear after an agent run finishes.</div>
        )}
        {runs.map((r) => (
          <div key={r.runId} className="text-[11px] text-slate-300 bg-white/[0.03] rounded-lg px-2 py-1.5">
            <div className="flex justify-between gap-2">
              <span className="truncate" title={r.prompt}>
                {new Date(r.startedAt).toLocaleTimeString()} · {r.prompt.slice(0, 60)}
              </span>
              <span className={`shrink-0 ${statusColor(r.status)}`}>
                {r.status} · {r.steps} steps
              </span>
            </div>
            <div className="flex gap-2 mt-1">
              <button
                className={btnGhost}
                onClick={async () => {
                  const t = await (window as any).monoagent?.trajectories?.get(r.runId);
                  setOpen(t || null);
                }}
              >
                Replay
              </button>
              <button
                className={btnGhost}
                onClick={async () => {
                  const evalCase = await (window as any).monoagent?.trajectories?.exportEval(r.runId);
                  setEvalOut(evalCase ? JSON.stringify(evalCase, null, 1) : 'Export failed');
                }}
              >
                Export as eval case
              </button>
            </div>
          </div>
        ))}
      </div>
      {open && (
        <div className="space-y-1 max-h-72 overflow-y-auto bg-black/30 rounded-lg p-2">
          <div className="text-[11px] text-cyan-200 font-semibold">
            Replay — {open.header?.model} · {open.footer?.status || 'unknown'}
          </div>
          {open.steps.map((s: any, i: number) => (
            <div key={i} className="text-[10.5px] text-slate-300 font-mono whitespace-pre-wrap break-words">
              {s.kind === 'tool' ? (
                <>
                  <span className={s.success ? 'text-emerald-300' : 'text-rose-300'}>{s.success ? '✓' : '✗'}</span>{' '}
                  <span className="text-cyan-200">{s.tool}</span> {String(s.argsSummary || '').slice(0, 120)}
                  {s.filesChanged?.length > 0 && <span className="text-violet-300"> → {s.filesChanged.length} file(s)</span>}
                </>
              ) : (
                <span className="text-amber-200">⚠ gate: {String(s.note || '').slice(0, 220)}</span>
              )}
            </div>
          ))}
          <button className={btnGhost} onClick={() => setOpen(null)}>
            Close replay
          </button>
        </div>
      )}
      {evalOut && (
        <pre className="text-[10.5px] text-slate-300 whitespace-pre-wrap max-h-48 overflow-y-auto bg-black/30 rounded-lg p-2">{evalOut}</pre>
      )}
    </div>
  );
};
