import React, { useState } from 'react';

/**
 * Hub Blocks (#16): import/export single-file blocks (.monoagent-block.json)
 * carrying one skill, rule, or prompt. Import installs skills/prompts as
 * plugins and rules into MONOAGENT.md; export produces the JSON to share.
 */
const sectionTitle = 'text-[11px] font-bold tracking-widest text-cyan-300 uppercase';
const card =
  'rounded-2xl border border-cyan-400/15 bg-[#0a1428]/80 backdrop-blur-md p-3 space-y-2 shadow-[0_0_24px_rgba(34,211,238,0.06)]';
const btn =
  'px-2.5 py-1 rounded-lg bg-gradient-to-r from-cyan-500/70 to-violet-500/70 hover:from-cyan-400/80 hover:to-violet-400/80 text-white text-[11px] font-semibold cursor-pointer transition-all disabled:opacity-40';
const input =
  'w-full bg-black/30 border border-cyan-300/15 rounded-lg px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-cyan-300/40';
const area =
  'w-full bg-black/30 border border-cyan-300/15 rounded-lg px-2 py-1 text-[10.5px] font-mono text-slate-200 outline-none focus:border-cyan-300/40 min-h-[64px]';

const F = () => (window as any).monoagent.features;

export const BlocksSection: React.FC<{ onPluginsChanged?: (plugins: any[]) => void }> = ({ onPluginsChanged }) => {
  const [importText, setImportText] = useState('');
  const [exportType, setExportType] = useState('skill');
  const [exportName, setExportName] = useState('');
  const [exportContent, setExportContent] = useState('');
  const [exportOut, setExportOut] = useState('');
  const [status, setStatus] = useState('');

  const doImport = async () => {
    const res = await F().pluginsImportBlock(importText);
    if (res?.error) {
      setStatus(`Import failed: ${res.error}`);
      return;
    }
    setStatus(`Imported as ${res.installedAs} (${res.id}).`);
    setImportText('');
    if (Array.isArray(res.plugins)) onPluginsChanged?.(res.plugins);
  };

  const doExport = async () => {
    const res = await F().pluginsExportBlock({ blockType: exportType, name: exportName, content: exportContent });
    if (res?.error) {
      setStatus(`Export failed: ${res.error}`);
      return;
    }
    setExportOut(res.json || '');
    setStatus('Block exported — copy the JSON and share it as a .monoagent-block.json file.');
  };

  return (
    <div className={card}>
      <div className={sectionTitle}>Hub Blocks (skill / rule / prompt)</div>
      <textarea
        className={area}
        placeholder="Paste a .monoagent-block.json here to import it…"
        value={importText}
        onChange={(e) => setImportText(e.target.value)}
      />
      <button className={btn} disabled={!importText.trim()} onClick={doImport}>
        Import block
      </button>
      <div className="flex gap-2">
        <select className={input} value={exportType} onChange={(e) => setExportType(e.target.value)}>
          <option value="skill">skill</option>
          <option value="rule">rule</option>
          <option value="prompt">prompt</option>
        </select>
        <input className={input} placeholder="Block name" value={exportName} onChange={(e) => setExportName(e.target.value)} />
      </div>
      <textarea
        className={area}
        placeholder="Block content (the skill instructions, the rule, or the prompt)…"
        value={exportContent}
        onChange={(e) => setExportContent(e.target.value)}
      />
      <button className={btn} disabled={!exportName.trim() || !exportContent.trim()} onClick={doExport}>
        Export block
      </button>
      {exportOut && <textarea className={area} readOnly value={exportOut} />}
      {status && <div className="text-[10.5px] text-cyan-200">{status}</div>}
    </div>
  );
};
