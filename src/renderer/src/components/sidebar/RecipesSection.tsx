import React, { useCallback, useEffect, useState } from 'react';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';

/**
 * Recipes (#15): parameterised workflows from `.monoagent/recipes/*.recipe.yaml`.
 * Pick a recipe, tweak its parameters, and Run — the rendered steps are
 * sent to the agent as one prompt.
 */
const sectionTitle = 'text-[11px] font-bold tracking-widest text-cyan-300 uppercase';
const card =
  'rounded-2xl border border-cyan-400/15 bg-[#0a1428]/80 backdrop-blur-md p-3 space-y-2 shadow-[0_0_24px_rgba(34,211,238,0.06)]';
const btn =
  'px-2.5 py-1 rounded-lg bg-gradient-to-r from-cyan-500/70 to-violet-500/70 hover:from-cyan-400/80 hover:to-violet-400/80 text-white text-[11px] font-semibold cursor-pointer transition-all disabled:opacity-40';
const btnGhost =
  'px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-cyan-300/20 text-cyan-100 text-[11px] cursor-pointer transition-colors disabled:opacity-40';
const input =
  'w-full bg-black/30 border border-cyan-300/15 rounded-lg px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-cyan-300/40';

interface RecipeEntry {
  recipe?: {
    id: string;
    name: string;
    description: string;
    params: Record<string, string>;
    steps: string[];
  };
  error?: string;
  filePath: string;
}

export const RecipesSection: React.FC = () => {
  const [entries, setEntries] = useState<RecipeEntry[]>([]);
  const [overrides, setOverrides] = useState<Record<string, Record<string, string>>>({});
  const [status, setStatus] = useState('');
  const activeProject = useWorkspaceStore((s) => s.activeProject);
  const sendPrompt = useAgentStore((s) => s.sendPrompt);

  const refresh = useCallback(async () => {
    try {
      const list = await (window as any).monoagent?.recipes?.list();
      if (Array.isArray(list)) setEntries(list);
    } catch {}
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh, activeProject?.path]);

  const runRecipe = async (entry: RecipeEntry) => {
    if (!entry.recipe || !activeProject?.path) return;
    const rendered = await (window as any).monoagent?.recipes?.render(
      entry.recipe.id,
      overrides[entry.recipe.id] || {}
    );
    if (!rendered?.prompt) {
      setStatus(rendered?.error || 'Could not render the recipe.');
      return;
    }
    setStatus(`Running recipe "${entry.recipe.name}"…`);
    await sendPrompt(activeProject.path, rendered.prompt);
  };

  return (
    <div className={card}>
      <div className="flex items-center justify-between">
        <div className={sectionTitle}>Recipes</div>
        <button className={btnGhost} onClick={refresh}>
          Refresh
        </button>
      </div>
      <div className="text-[10.5px] text-slate-500">
        Parameterised workflows from <span className="font-mono">.monoagent/recipes/*.recipe.yaml</span>
      </div>
      <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
        {entries.length === 0 && (
          <div className="text-[11px] text-slate-500">No recipes in this workspace yet.</div>
        )}
        {entries.map((entry, i) =>
          entry.error || !entry.recipe ? (
            <div key={i} className="text-[11px] text-rose-300 bg-rose-500/10 rounded-lg px-2 py-1.5">
              {entry.filePath.split('/').pop()}: {entry.error}
            </div>
          ) : (
            <div key={entry.recipe.id} className="text-[11px] text-slate-300 bg-white/[0.03] rounded-lg px-2 py-1.5 space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-slate-100">{entry.recipe.name}</span>
                <span className="text-slate-500">{entry.recipe.steps.length} steps</span>
              </div>
              {entry.recipe.description && <div className="text-slate-400">{entry.recipe.description}</div>}
              {Object.entries(entry.recipe.params).map(([key, def]) => (
                <label key={key} className="flex items-center gap-2">
                  <span className="font-mono text-cyan-300 w-24 shrink-0 truncate">{key}</span>
                  <input
                    className={input}
                    value={overrides[entry.recipe!.id]?.[key] ?? def}
                    onChange={(e) =>
                      setOverrides((prev) => ({
                        ...prev,
                        [entry.recipe!.id]: { ...(prev[entry.recipe!.id] || {}), [key]: e.target.value },
                      }))
                    }
                  />
                </label>
              ))}
              <button className={btn} disabled={!activeProject?.path} onClick={() => runRecipe(entry)}>
                Run recipe
              </button>
            </div>
          )
        )}
      </div>
      {status && <div className="text-[10.5px] text-cyan-200">{status}</div>}
    </div>
  );
};
