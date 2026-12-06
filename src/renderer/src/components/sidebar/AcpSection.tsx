import React, { useState } from 'react';
import { useWorkspaceStore } from '../../store/workspaceStore';

/**
 * ACP Client (#18): drive an external Agent Client Protocol agent
 * (stdio JSON-RPC) with a prompt and see its streamed updates + stop
 * reason. Client only — MonoAgent does not host ACP sessions.
 */
const sectionTitle = 'text-[11px] font-bold tracking-widest text-cyan-300 uppercase';
const card =
  'rounded-2xl border border-cyan-400/15 bg-[#0a1428]/80 backdrop-blur-md p-3 space-y-2 shadow-[0_0_24px_rgba(34,211,238,0.06)]';
const btn =
  'px-2.5 py-1 rounded-lg bg-gradient-to-r from-cyan-500/70 to-violet-500/70 hover:from-cyan-400/80 hover:to-violet-400/80 text-white text-[11px] font-semibold cursor-pointer transition-all disabled:opacity-40';
const input =
  'w-full bg-black/30 border border-cyan-300/15 rounded-lg px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-cyan-300/40';

export const AcpSection: React.FC = () => {
  const activeProject = useWorkspaceStore((s) => s.activeProject);
  const [command, setCommand] = useState(() => localStorage.getItem('monoagent.acp.command') || '');
  const [argsText, setArgsText] = useState(() => localStorage.getItem('monoagent.acp.args') || '');
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!command.trim() || !prompt.trim()) return;
    localStorage.setItem('monoagent.acp.command', command);
    localStorage.setItem('monoagent.acp.args', argsText);
    setBusy(true);
    setOutput('Running…');
    try {
      const res = await (window as any).monoagent?.acp?.run({
        command: command.trim(),
        args: argsText.trim() ? argsText.trim().split(/\s+/) : [],
        cwd: activeProject?.path || '',
        prompt,
      });
      if (!res?.ok) {
        setOutput(`ACP run failed: ${res?.error || 'unknown error'}`);
      } else {
        const chunks = (res.updates || [])
          .map((u: any) => u?.content?.text || '')
          .filter(Boolean)
          .join('');
        setOutput(
          `Agent: ${res.agentInfo?.name || '?'} ${res.agentInfo?.version || ''} · session ${res.sessionId} · stop: ${res.stopReason}\n\n${chunks}`
        );
      }
    } catch (err: any) {
      setOutput(`ACP run failed: ${err?.message || err}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={card}>
      <div className={sectionTitle}>External Agent (ACP client)</div>
      <input className={input} placeholder="Agent command (e.g. my-agent-cli)" value={command} onChange={(e) => setCommand(e.target.value)} />
      <input className={input} placeholder="Args (space separated, e.g. --acp)" value={argsText} onChange={(e) => setArgsText(e.target.value)} />
      <input className={input} placeholder="Prompt for the external agent" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      <button className={btn} disabled={busy || !command.trim() || !prompt.trim()} onClick={run}>
        {busy ? 'Running…' : 'Run via ACP'}
      </button>
      {output && (
        <pre className="text-[10.5px] text-slate-300 whitespace-pre-wrap max-h-48 overflow-y-auto bg-black/30 rounded-lg p-2">{output}</pre>
      )}
    </div>
  );
};
