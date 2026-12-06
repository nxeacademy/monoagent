import React, { useState } from 'react';

/**
 * Agent Config transfer (#17): export the agent configuration (role
 * models, formatter, permission mode) as one JSON document, or import
 * one. API keys are never part of the export — they stay in the vault.
 */
export const AgentConfigSection: React.FC = () => {
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');

  const doExport = async () => {
    try {
      const json = await (window as any).monoagent?.config?.export();
      setText(typeof json === 'string' ? json : '');
      setStatus('Exported — copy this JSON to move your agent setup to another machine.');
    } catch (err: any) {
      setStatus(`Export failed: ${err?.message || err}`);
    }
  };

  const doImport = async () => {
    try {
      const res = await (window as any).monoagent?.config?.import(text);
      if (res?.error) {
        setStatus(`Import failed: ${res.error}`);
      } else {
        setStatus(`Imported: ${(res?.applied || []).join(', ')}.`);
      }
    } catch (err: any) {
      setStatus(`Import failed: ${err?.message || err}`);
    }
  };

  return (
    <div className="flex flex-col gap-2 pt-3 border-t border-white/[0.08]">
      <label className="text-xs font-mono font-semibold text-slate-200">
        Agent Config — Export / Import
      </label>
      <p className="text-[11px] text-slate-400">
        One JSON with role models, formatter and permission mode. API keys are never exported.
      </p>
      <textarea
        className="w-full bg-black/30 border border-white/10 rounded-lg px-2 py-1.5 text-[10.5px] font-mono text-slate-200 outline-none focus:border-emerald-400/40 min-h-[72px]"
        placeholder="Exported config JSON appears here — or paste a config to import it…"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={doExport}
          className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-100 text-[11px] font-semibold cursor-pointer"
        >
          Export config
        </button>
        <button
          type="button"
          onClick={doImport}
          disabled={!text.trim()}
          className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/15 text-slate-200 text-[11px] cursor-pointer disabled:opacity-40"
        >
          Import config
        </button>
      </div>
      {status && <div className="text-[10.5px] text-emerald-200">{status}</div>}
    </div>
  );
};
