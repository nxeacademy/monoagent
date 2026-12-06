import React, { useCallback, useEffect, useState } from 'react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { TrajectoriesSection } from './TrajectoriesSection';
import { RecipesSection } from './RecipesSection';
import { BlocksSection } from './BlocksSection';
import { AcpSection } from './AcpSection';

const F = () => (window as any).monoagent.features;
const btn =
  'px-2.5 py-1.5 rounded-lg bg-[#04122e]/85 hover:bg-[#06204d]/90 border-[1.5px] border-cyan-400/70 text-cyan-100 text-[11px] font-semibold transition-all shadow-[0_0_14px_rgba(34,211,238,0.3)] disabled:opacity-40 disabled:cursor-not-allowed';
const btnGhost =
  'px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-cyan-500/10 border border-cyan-400/25 hover:border-cyan-300/50 text-slate-200 text-[11px] font-semibold transition-colors disabled:opacity-40';
const input =
  'w-full bg-[#040b1c] border border-cyan-400/20 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-300/60 focus:ring-1 focus:ring-cyan-400/30';
const sectionTitle = 'text-[11px] font-bold tracking-widest text-cyan-300 uppercase';
const card = 'grad-border rounded-xl p-3 space-y-2';

export const CommandCenterPanel: React.FC = () => {
  const activeProject = useWorkspaceStore((s) => s.activeProject);
  const [tab, setTab] = useState<'plan' | 'spec' | 'index' | 'agents' | 'mcp' | 'system'>('plan');
  const [status, setStatus] = useState('');

  // Plan / todos / context
  const [planMode, setPlanMode] = useState(false);
  const [todos, setTodos] = useState<any[]>([]);
  const [todoText, setTodoText] = useState('');
  const [contextStats, setContextStats] = useState<any>(null);

  // Spec
  const [specState, setSpecState] = useState<any>(null);
  const [specFeature, setSpecFeature] = useState('');
  const [specReq, setSpecReq] = useState('');
  const [specDoc, setSpecDoc] = useState('');

  // Index
  const [indexStats, setIndexStats] = useState<any>(null);
  const [searchQ, setSearchQ] = useState('');
  const [hits, setHits] = useState<any[]>([]);
  const [repoMap, setRepoMap] = useState('');

  // Agents
  const [parallelTask, setParallelTask] = useState('');
  const [parallelOut, setParallelOut] = useState('');
  const [worktrees, setWorktrees] = useState<any[]>([]);
  const [wtTask, setWtTask] = useState('');

  // MCP / hooks
  const [mcpServers, setMcpServers] = useState<any[]>([]);
  const [mcpName, setMcpName] = useState('');
  const [mcpCmd, setMcpCmd] = useState('');
  const [mcpArgs, setMcpArgs] = useState('');
  const [mcpTools, setMcpTools] = useState<any[]>([]);
  const [hooks, setHooks] = useState<any[]>([]);
  const [hookEvent, setHookEvent] = useState('PostToolUse');
  const [hookCmd, setHookCmd] = useState('');

  // Phase B/C extras
  const [schedules, setSchedules] = useState<any[]>([]);
  const [schedName, setSchedName] = useState('');
  const [schedTask, setSchedTask] = useState('');
  const [schedMins, setSchedMins] = useState('60');
  const [plugins, setPlugins] = useState<any[]>([]);
  const [pluginPath, setPluginPath] = useState('');
  const [webQ, setWebQ] = useState('');
  const [webResults, setWebResults] = useState<any[]>([]);
  const [ghIssue, setGhIssue] = useState('');
  const [ghOut, setGhOut] = useState('');
  const [outputStyle, setOutputStyle] = useState<string>(() => localStorage.getItem('monoagent-output-style') || 'default');

  // System
  const [usage, setUsage] = useState<any>(null);
  const [budget, setBudget] = useState('');
  const [permMode, setPermModeState] = useState('ask');
  const [permRules, setPermRules] = useState<any[]>([]);
  const [ruleTool, setRuleTool] = useState('');
  const [ruleDecision, setRuleDecision] = useState('deny');
  const [sandboxCmd, setSandboxCmd] = useState('');
  const [sandboxOut, setSandboxOut] = useState('');

  const [busy, setBusy] = useState(false);
  const run = async (label: string, fn: () => Promise<any>) => {
    setBusy(true);
    setStatus(`${label}…`);
    try {
      const r = await fn();
      setStatus(`${label} — done`);
      return r;
    } catch (e: any) {
      setStatus(`${label} — FAILED: ${e?.message || String(e)}`);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const refreshPlan = useCallback(async () => {
    try {
      const s = await F().planGetState();
      setPlanMode(Boolean(s.planMode));
      setTodos(s.todos || []);
    } catch {}
  }, []);
  const refreshSpec = useCallback(async () => {
    try {
      setSpecState(await F().specGetState());
    } catch {}
  }, []);
  const refreshIndex = useCallback(async () => {
    try {
      setIndexStats(await F().semanticStats());
    } catch {}
  }, []);
  const refreshAgents = useCallback(async () => {
    try {
      setWorktrees(await F().worktreeList());
    } catch {}
  }, []);
  const refreshMcp = useCallback(async () => {
    try {
      setMcpServers(await F().mcpListServers());
      setHooks(await F().hooksList());
      setPlugins(await F().pluginsList());
    } catch {}
  }, []);
  const refreshSchedules = useCallback(async () => {
    try {
      setSchedules(await F().schedulesList());
    } catch {}
  }, []);
  const refreshSystem = useCallback(async () => {
    try {
      setUsage(await F().usageSummary());
      const p = await F().permGet();
      setPermModeState(p.mode);
      setPermRules(p.rules || []);
    } catch {}
  }, []);

  useEffect(() => {
    refreshPlan();
    refreshSpec();
    refreshIndex();
    refreshAgents();
    refreshMcp();
    refreshSystem();
    refreshSchedules();
  }, [activeProject?.path, refreshPlan, refreshSpec, refreshIndex, refreshAgents, refreshMcp, refreshSystem, refreshSchedules]);

  const cycleTodo = async (t: any) => {
    const order = ['pending', 'active', 'completed', 'verified', 'failed'];
    const next = order[(order.indexOf(t.status) + 1) % order.length];
    const updated = await F().planUpdateTodo(t.id, next);
    setTodos(updated || []);
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="px-3 pt-3 pb-2">
        <div className="text-[13px] font-bold text-slate-100">Agent Command Center</div>
        <div className="text-[11px] text-slate-400">Plan · Spec · Index · Parallel Agents · MCP · Usage</div>
        <div className="flex gap-1 mt-2 flex-wrap">
          {(['plan', 'spec', 'index', 'agents', 'mcp', 'system'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold capitalize ${
                tab === t ? 'bg-cyan-500/25 text-cyan-100 border border-cyan-400/40' : 'text-slate-400 hover:bg-white/[0.05]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        {status && <div className="mt-2 text-[11px] text-amber-200/90 break-words">{status}</div>}
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-3">
        {tab === 'plan' && (
          <>
            <div className={card}>
              <div className={sectionTitle}>Plan Mode (read-only)</div>
              <label className="flex items-center gap-2 text-[12px] text-slate-200">
                <input
                  type="checkbox"
                  checked={planMode}
                  onChange={async (e) => {
                    const v = await F().planSetMode(e.target.checked);
                    setPlanMode(Boolean(v));
                    setStatus(v ? 'Plan Mode ON — agent will only plan, not edit.' : 'Plan Mode OFF');
                  }}
                />
                Agent plans only — no file edits or mutating commands
              </label>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Todo Checklist</div>
              <textarea
                className={input}
                rows={3}
                placeholder={'One task per line…'}
                value={todoText}
                onChange={(e) => setTodoText(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  className={btn}
                  disabled={busy || !todoText.trim()}
                  onClick={() =>
                    run('Set todos', async () => {
                      const items = todoText.split('\n').map((s) => s.trim()).filter(Boolean).map((title) => ({ title }));
                      setTodos(await F().planSetTodos(items));
                      setTodoText('');
                    })
                  }
                >
                  Set Todos
                </button>
                <button className={btnGhost} disabled={busy} onClick={() => run('Clear completed', async () => setTodos(await F().planClearCompleted()))}>
                  Clear Completed
                </button>
              </div>
              <div className="text-[10.5px] text-slate-500 leading-snug">
                Manual editor for the shared todo store. During a run, the agent drives the
                LIVE checklist pinned at the top of the chat panel (auto-advance + Verified
                states) — both read/write the same .monoagent/todos.json.
              </div>
              <div className="space-y-1">
                {todos.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => cycleTodo(t)}
                    className="w-full text-left px-2 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] text-[12px] text-slate-200 flex justify-between gap-2"
                    title="Click to cycle status"
                  >
                    <span className={t.status === 'completed' ? 'line-through text-slate-500' : ''}>{t.title}</span>
                    <span className="text-[10px] font-mono text-cyan-300">{t.status}</span>
                  </button>
                ))}
                {todos.length === 0 && <div className="text-[11px] text-slate-500">No todos yet — they persist in .monoagent/todos.json</div>}
              </div>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Context Manager</div>
              <button
                className={btn}
                disabled={busy}
                onClick={() =>
                  run('Context stats', async () => {
                    setContextStats(await F().planContextStats(20000, 131072));
                  })
                }
              >
                Measure Context
              </button>
              {contextStats && (
                <div className="text-[11px] text-slate-300 space-y-1">
                  <div>Total ≈ {contextStats.totalTokens.toLocaleString()} / {contextStats.contextLimit.toLocaleString()} tokens ({contextStats.percentUsed}%)</div>
                  {contextStats.categories.map((c: any) => (
                    <div key={c.name} className="flex justify-between"><span>{c.name}</span><span>{c.percent}%</span></div>
                  ))}
                  <div>{contextStats.shouldCompact ? '⚠ Auto-compaction recommended (≥80%)' : 'Within budget'}</div>
                </div>
              )}
              <button
                className={btnGhost}
                disabled={busy}
                onClick={() =>
                  run('Compact history', async () => {
                    const msgs = useAgentStore.getState().messages || [];
                    const history = msgs.map((m: any) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }));
                    const r = await F().planCompact(history);
                    setStatus(`Compacted ${r.compactedCount} older turns into a summary; kept last ${r.kept.length} turns. Summary preview: ${String(r.summary).slice(0, 160)}…`);
                  })
                }
              >
                Compact Chat History Now
              </button>
            </div>
          </>
        )}

        {tab === 'spec' && (
          <div className={card}>
            <div className={sectionTitle}>Spec Mode (requirements → design → tasks → code)</div>
            <div className="text-[12px] text-slate-300">Stage: <b className="text-cyan-200">{specState?.stage || 'none'}</b>{specState?.feature ? ` — ${specState.feature}` : ''}</div>
            <input className={input} placeholder="Feature name" value={specFeature} onChange={(e) => setSpecFeature(e.target.value)} />
            <textarea className={input} rows={4} placeholder="Requirements (acceptance criteria)…" value={specReq} onChange={(e) => setSpecReq(e.target.value)} />
            <div className="flex gap-2 flex-wrap">
              <button className={btn} disabled={busy || !specFeature.trim() || !specReq.trim()} onClick={() => run('Start spec', async () => setSpecState(await F().specStart(specFeature, specReq)))}>
                Start Spec
              </button>
              <button className={btnGhost} disabled={busy} onClick={() => run('Approve next stage', async () => setSpecState(await F().specApprove()))}>
                Approve Stage →
              </button>
              <button className={btnGhost} disabled={busy} onClick={() => run('Read requirements', async () => setSpecDoc(await F().specReadDoc('requirements.md')))}>
                View Requirements
              </button>
            </div>
            {specDoc && <pre className="text-[11px] text-slate-300 whitespace-pre-wrap max-h-56 overflow-y-auto bg-black/30 rounded-lg p-2">{specDoc}</pre>}
          </div>
        )}

        {tab === 'index' && (
          <>
            <div className={card}>
              <div className={sectionTitle}>Semantic Codebase Index (NVIDIA embeddings)</div>
              <div className="text-[11px] text-slate-400">
                {indexStats ? `${indexStats.files} files · ${indexStats.chunks} chunks${indexStats.indexedAt ? ` · indexed ${new Date(indexStats.indexedAt).toLocaleTimeString()}` : ''}` : 'Not indexed yet — needs an NVIDIA key in Settings.'}
              </div>
              <button className={btn} disabled={busy} onClick={() => run('Index workspace', async () => { const r = await F().semanticIndex(); setIndexStats(await F().semanticStats()); return r; })}>
                Build / Refresh Index
              </button>
              <div className="flex gap-2">
                <input className={input} placeholder="Semantic search…" value={searchQ} onChange={(e) => setSearchQ(e.target.value)} />
                <button className={btn} disabled={busy || !searchQ.trim()} onClick={() => run('Semantic search', async () => setHits(await F().semanticSearch(searchQ)))}>
                  Search
                </button>
              </div>
              <div className="space-y-1">
                {hits.map((h, i) => (
                  <div key={i} className="text-[11px] text-slate-300 bg-white/[0.03] rounded-lg p-2">
                    <div className="font-mono text-cyan-200">{h.filePath}:{h.startLine} · {Number(h.score).toFixed(3)}</div>
                    <div className="line-clamp-2">{h.text}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Web Search</div>
              <div className="flex gap-2">
                <input className={input} placeholder="Search the web…" value={webQ} onChange={(e) => setWebQ(e.target.value)} />
                <button className={btn} disabled={busy || !webQ.trim()} onClick={() => run('Web search', async () => setWebResults(await F().webSearch(webQ)))}>
                  Search
                </button>
              </div>
              <div className="space-y-1">
                {webResults.map((r, i) => (
                  <div key={i} className="text-[11px] text-slate-300 bg-white/[0.03] rounded-lg p-2">
                    <div className="text-cyan-200 font-semibold">{r.title}</div>
                    <div className="text-slate-500 break-all">{r.url}</div>
                    <div className="line-clamp-2">{r.snippet}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Repo Map</div>
              <button className={btnGhost} disabled={busy} onClick={() => run('Build repo map', async () => { await F().repoMapBuild(); setRepoMap(await F().repoMapRender()); })}>
                Build Repo Map
              </button>
              {repoMap && <pre className="text-[10px] text-slate-300 whitespace-pre-wrap max-h-64 overflow-y-auto bg-black/30 rounded-lg p-2">{repoMap}</pre>}
            </div>
          </>
        )}

        {tab === 'agents' && (
          <>
            <div className={card}>
              <div className={sectionTitle}>Parallel Specialists (isolated contexts)</div>
              <textarea className={input} rows={3} placeholder="Task for parallel analysis…" value={parallelTask} onChange={(e) => setParallelTask(e.target.value)} />
              <button className={btn} disabled={busy || !parallelTask.trim()} onClick={() => run('Parallel run', async () => { const r = await F().parallelRun(['architect', 'researcher', 'reviewer'], parallelTask); setParallelOut(r.merged || ''); })}>
                Run 3 Specialists in Parallel
              </button>
              <button className={btnGhost} disabled={busy || !parallelTask.trim() || !activeProject?.path} onClick={() => run('Architect→Editor run (watch Chat for streaming)', async () => F().runSplit(activeProject!.path, parallelTask))}>
                Architect → Editor Split Run
              </button>
              {parallelOut && <pre className="text-[11px] text-slate-300 whitespace-pre-wrap max-h-72 overflow-y-auto bg-black/30 rounded-lg p-2">{parallelOut}</pre>}
            </div>
            <div className={card}>
              <div className={sectionTitle}>Git Worktree Agents</div>
              <div className="flex gap-2">
                <input className={input} placeholder="Worktree task…" value={wtTask} onChange={(e) => setWtTask(e.target.value)} />
                <button className={btn} disabled={busy || !wtTask.trim()} onClick={() => run('Create worktree', async () => { await F().worktreeCreate(wtTask); setWtTask(''); await refreshAgents(); })}>
                  Create
                </button>
              </div>
              <div className="space-y-1">
                {worktrees.map((w) => (
                  <div key={w.id} className="flex justify-between items-center text-[11px] text-slate-300 bg-white/[0.03] rounded-lg px-2 py-1.5 gap-2">
                    <span className="truncate">{w.branch} — {w.task}</span>
                    <button className={btnGhost} onClick={() => run('Remove worktree', async () => { await F().worktreeRemove(w.id, true); await refreshAgents(); })}>Remove</button>
                  </div>
                ))}
                {worktrees.length === 0 && <div className="text-[11px] text-slate-500">No worktrees (workspace must be a git repo).</div>}
              </div>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Scheduled Agents</div>
              <input className={input} placeholder="Job name" value={schedName} onChange={(e) => setSchedName(e.target.value)} />
              <input className={input} placeholder="Task for the agent" value={schedTask} onChange={(e) => setSchedTask(e.target.value)} />
              <div className="flex gap-2">
                <input className={input} placeholder="Every N minutes" value={schedMins} onChange={(e) => setSchedMins(e.target.value)} />
                <button className={btn} disabled={busy || !schedName.trim() || !schedTask.trim()} onClick={() => run('Add schedule', async () => { setSchedules(await F().schedulesAdd({ name: schedName, task: schedTask, intervalMinutes: Number(schedMins || 60), enabled: true })); setSchedName(''); setSchedTask(''); })}>
                  Add
                </button>
                <button className={btnGhost} disabled={busy} onClick={() => run('Run due jobs now', async () => setSchedules(await F().schedulesRunNow()))}>
                  Run Due Now
                </button>
              </div>
              <div className="space-y-1">
                {schedules.map((j) => (
                  <div key={j.id} className="text-[11px] text-slate-300 bg-white/[0.03] rounded-lg px-2 py-1.5">
                    <div className="flex justify-between gap-2">
                      <span className="truncate">{j.name} · every {j.intervalMinutes}m</span>
                      <button className="text-rose-300" onClick={() => run('Remove schedule', async () => setSchedules(await F().schedulesRemove(j.id)))}>✕</button>
                    </div>
                    {j.lastResult && <div className="text-slate-500 line-clamp-2">{j.lastResult}</div>}
                  </div>
                ))}
              </div>
            </div>
            <div className={card}>
              <div className={sectionTitle}>GitHub (via gh CLI)</div>
              <div className="flex gap-2">
                <input className={input} placeholder="Issue # or PR #" value={ghIssue} onChange={(e) => setGhIssue(e.target.value)} />
              </div>
              <div className="flex gap-2 flex-wrap">
                <button className={btnGhost} disabled={busy || !ghIssue.trim() || !activeProject?.path} onClick={() => run('Load issue', async () => { const r = await F().githubIssue(activeProject!.path, ghIssue); setGhOut(`${r.title}\n${r.url}\n\n${String(r.body || '').slice(0, 1500)}`); })}>
                  Load Issue
                </button>
                <button className={btnGhost} disabled={busy || !ghIssue.trim() || !activeProject?.path} onClick={() => run('AI-review PR', async () => { const r = await F().githubReviewPr(activeProject!.path, ghIssue, false); setGhOut(r.review || ''); })}>
                  AI Review PR
                </button>
                <button className={btnGhost} disabled={busy || !activeProject?.path} onClick={() => run('Create draft PR', async () => { const r = await F().githubCreatePr(activeProject!.path, 'MonoAgent changes', 'Created by MonoAgent', true); setGhOut(`Draft PR: ${r.url}`); })}>
                  Create Draft PR
                </button>
                <button className={btnGhost} disabled={busy || !activeProject?.path} onClick={() => run('CI watch', async () => { const r = await F().ciWatchOnce(activeProject!.path); setGhOut(JSON.stringify(r.runs, null, 1).slice(0, 1200) + (r.diagnosis ? `\n\nDIAGNOSIS:\n${r.diagnosis}` : '')); })}>
                  CI Watch Once
                </button>
              </div>
              {ghOut && <pre className="text-[11px] text-slate-300 whitespace-pre-wrap max-h-56 overflow-y-auto bg-black/30 rounded-lg p-2">{ghOut}</pre>}
            </div>
            <RecipesSection />
            <AcpSection />
            <TrajectoriesSection />
          </>
        )}

        {tab === 'mcp' && (
          <>
            <div className={card}>
              <div className={sectionTitle}>MCP Servers (generic client)</div>
              <input className={input} placeholder="Server name" value={mcpName} onChange={(e) => setMcpName(e.target.value)} />
              <input className={input} placeholder="Command (e.g. npx)" value={mcpCmd} onChange={(e) => setMcpCmd(e.target.value)} />
              <input className={input} placeholder="Args (space separated)" value={mcpArgs} onChange={(e) => setMcpArgs(e.target.value)} />
              <button
                className={btn}
                disabled={busy || !mcpName.trim() || !mcpCmd.trim()}
                onClick={() =>
                  run('Save MCP server', async () => {
                    const server = { id: `mcp_${Date.now()}`, name: mcpName, command: mcpCmd, args: mcpArgs.split(/\s+/).filter(Boolean), scope: 'project', enabled: true };
                    setMcpServers(await F().mcpSaveServers([...mcpServers, server]));
                    setMcpName(''); setMcpCmd(''); setMcpArgs('');
                  })
                }
              >
                Add Server
              </button>
              <div className="space-y-1">
                {mcpServers.map((s) => (
                  <div key={s.id} className="flex justify-between items-center text-[11px] text-slate-300 bg-white/[0.03] rounded-lg px-2 py-1.5 gap-2">
                    <span className="truncate">{s.name}: {s.command} {(s.args || []).join(' ')}</span>
                    <button className={btnGhost} onClick={() => run('Connect MCP', async () => { const r = await F().mcpConnect(s.id); setMcpTools(await F().mcpListTools()); return r; })}>Connect</button>
                  </div>
                ))}
              </div>
              {mcpTools.length > 0 && (
                <div className="text-[11px] text-slate-300">
                  <div className="font-semibold text-slate-100">Tools ({mcpTools.length})</div>
                  {mcpTools.map((t, i) => (<div key={i} className="font-mono">{t.serverId}/{t.name}</div>))}
                </div>
              )}
            </div>
            <div className={card}>
              <div className={sectionTitle}>Hooks</div>
              <div className="flex gap-2">
                <select className={input} value={hookEvent} onChange={(e) => setHookEvent(e.target.value)}>
                  {['PreToolUse', 'PostToolUse', 'PreEdit', 'PostEdit', 'Stop', 'SessionStart'].map((ev) => (<option key={ev} value={ev}>{ev}</option>))}
                </select>
                <input className={input} placeholder="Command" value={hookCmd} onChange={(e) => setHookCmd(e.target.value)} />
              </div>
              <button className={btn} disabled={busy || !hookCmd.trim()} onClick={() => run('Save hook', async () => { setHooks(await F().hooksSave([...hooks, { id: `h_${Date.now()}`, event: hookEvent, command: hookCmd, enabled: true }])); setHookCmd(''); })}>
                Add Hook
              </button>
              <div className="space-y-1">
                {hooks.map((h) => (<div key={h.id} className="text-[11px] text-slate-300 font-mono bg-white/[0.03] rounded-lg px-2 py-1">{h.event}: {h.command}</div>))}
              </div>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Plugins (.monoagent/plugins)</div>
              <div className="flex gap-2">
                <input className={input} placeholder="Plugin folder path (with plugin.json)" value={pluginPath} onChange={(e) => setPluginPath(e.target.value)} />
                <button className={btn} disabled={busy || !pluginPath.trim()} onClick={() => run('Install plugin', async () => { setPlugins(await F().pluginsInstall(pluginPath)); setPluginPath(''); })}>
                  Install
                </button>
              </div>
              <div className="space-y-1">
                {plugins.map((p) => (
                  <div key={p.id} className="flex justify-between items-center text-[11px] text-slate-300 bg-white/[0.03] rounded-lg px-2 py-1.5 gap-2">
                    <span className="truncate">{p.manifest.name} {p.manifest.version || ''} — {p.manifest.description || ''}</span>
                    <button className={btnGhost} onClick={() => run('Toggle plugin', async () => setPlugins(await F().pluginsToggle(p.id, !p.enabled)))}>
                      {p.enabled ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                ))}
                {plugins.length === 0 && <div className="text-[11px] text-slate-500">No plugins installed.</div>}
              </div>
            </div>
            <BlocksSection onPluginsChanged={setPlugins} />
          </>
        )}

        {tab === 'system' && (
          <>
            <div className={card}>
              <div className={sectionTitle}>Usage & Budget</div>
              {usage ? (
                <div className="text-[11px] text-slate-300 space-y-1">
                  <div>Total: {usage.totalTokens.toLocaleString()} tokens · {usage.requests} requests</div>
                  <div>Session: {usage.sessionTokens.toLocaleString()} tokens{usage.budgetTokens ? ` / budget ${usage.budgetTokens.toLocaleString()} (${usage.budgetUsedPercent}%)` : ''}</div>
                  {usage.byModel.map((m: any) => (<div key={m.model} className="flex justify-between"><span className="truncate">{m.model}</span><span>{m.tokens.toLocaleString()}</span></div>))}
                </div>
              ) : (<div className="text-[11px] text-slate-500">No usage yet.</div>)}
              <div className="flex gap-2">
                <input className={input} placeholder="Session budget (tokens, 0 = off)" value={budget} onChange={(e) => setBudget(e.target.value)} />
                <button className={btn} disabled={busy} onClick={() => run('Set budget', async () => setUsage(await F().usageSetBudget(Number(budget || 0))))}>Set</button>
                <button className={btnGhost} disabled={busy} onClick={() => run('Reset session', async () => setUsage(await F().usageResetSession()))}>Reset</button>
              </div>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Permission Mode</div>
              <select
                className={input}
                value={permMode}
                onChange={async (e) => {
                  const p = await F().permSetMode(e.target.value);
                  setPermModeState(p.mode);
                  setStatus(`Permission mode: ${p.mode}`);
                }}
              >
                <option value="ask">Ask (default)</option>
                <option value="acceptEdits">Accept Edits</option>
                <option value="plan">Plan only (read-only)</option>
                <option value="auto">Auto (risk classifier)</option>
              </select>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Per-Tool Rules</div>
              <div className="flex gap-2">
                <input className={input} placeholder="Tool (e.g. bash or *)" value={ruleTool} onChange={(e) => setRuleTool(e.target.value)} />
                <select className={input} value={ruleDecision} onChange={(e) => setRuleDecision(e.target.value)}>
                  <option value="allow">allow</option>
                  <option value="ask">ask</option>
                  <option value="deny">deny</option>
                </select>
              </div>
              <button className={btn} disabled={busy || !ruleTool.trim()} onClick={() => run('Add rule', async () => { const p = await F().permSetRules([...permRules, { tool: ruleTool.trim(), decision: ruleDecision }]); setPermRules(p.rules || []); setRuleTool(''); })}>
                Add Rule
              </button>
              <div className="space-y-1">
                {permRules.map((r, i) => (<div key={i} className="text-[11px] font-mono text-slate-300 bg-white/[0.03] rounded-lg px-2 py-1">{r.tool} → {r.decision}</div>))}
              </div>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Output Style & Config Bundle</div>
              <select
                className={input}
                value={outputStyle}
                onChange={(e) => {
                  setOutputStyle(e.target.value);
                  localStorage.setItem('monoagent-output-style', e.target.value);
                  setStatus(`Output style: ${e.target.value}`);
                }}
              >
                <option value="default">Default</option>
                <option value="concise">Concise</option>
                <option value="explanatory">Explanatory</option>
                <option value="learning">Learning</option>
              </select>
              <div className="flex gap-2">
                <button className={btnGhost} disabled={busy} onClick={() => run('Export bundle', async () => { const r = await F().bundleExport(); setStatus(`Bundle exported: ${r.path}`); })}>
                  Export Bundle
                </button>
                <button className={btnGhost} disabled={busy} onClick={() => run('Import bundle', async () => { await F().bundleImport(); await refreshMcp(); await refreshSystem(); })}>
                  Import Bundle
                </button>
              </div>
            </div>
            <div className={card}>
              <div className={sectionTitle}>Sandbox Check</div>
              <div className="flex gap-2">
                <input className={input} placeholder="Command to check…" value={sandboxCmd} onChange={(e) => setSandboxCmd(e.target.value)} />
                <button className={btn} disabled={busy || !sandboxCmd.trim()} onClick={() => run('Sandbox check', async () => { const v = await F().sandboxCheck(sandboxCmd); setSandboxOut(v.allowed ? 'ALLOWED' : `BLOCKED: ${v.reason}`); })}>
                  Check
                </button>
              </div>
              {sandboxOut && <div className="text-[11px] text-slate-200">{sandboxOut}</div>}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
