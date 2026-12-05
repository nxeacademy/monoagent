import React, { useEffect, useMemo, useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import { Check, X, GitCompare, ListChecks } from 'lucide-react';
import { DiffReview } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { defineMonoAgentTheme } from '../../utils/monaco-theme';

interface DiffViewerProps {
  diff: DiffReview;
  onAccept: () => void;
  onReject: () => void;
}

type LineOp =
  | { kind: 'equal'; line: string }
  | { kind: 'del'; line: string; hunk: number }
  | { kind: 'add'; line: string; hunk: number };

interface Hunk {
  id: number;
  startLine: number;
  removed: string[];
  added: string[];
}

/** Line-level LCS diff, grouping changes into hunks (feature 23: per-hunk review). */
function computeHunks(original: string, proposed: string): { ops: LineOp[]; hunks: Hunk[] } {
  const a = original.split('\n');
  const b = proposed.split('\n');
  const n = a.length;
  const m = b.length;
  // DP LCS (files in review are capped for sanity)
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const raw: Array<{ kind: 'equal' | 'del' | 'add'; line: string }> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({ kind: 'equal', line: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ kind: 'del', line: a[i] });
      i++;
    } else {
      raw.push({ kind: 'add', line: b[j] });
      j++;
    }
  }
  while (i < n) raw.push({ kind: 'del', line: a[i++] });
  while (j < m) raw.push({ kind: 'add', line: b[j++] });

  const hunks: Hunk[] = [];
  const ops: LineOp[] = [];
  let lineNo = 1;
  let k = 0;
  while (k < raw.length) {
    if (raw[k].kind === 'equal') {
      ops.push({ kind: 'equal', line: raw[k].line });
      lineNo++;
      k++;
    } else {
      const id = hunks.length;
      const hunk: Hunk = { id, startLine: lineNo, removed: [], added: [] };
      while (k < raw.length && raw[k].kind !== 'equal') {
        if (raw[k].kind === 'del') {
          hunk.removed.push(raw[k].line);
          ops.push({ kind: 'del', line: raw[k].line, hunk: id });
          lineNo++;
        } else {
          hunk.added.push(raw[k].line);
          ops.push({ kind: 'add', line: raw[k].line, hunk: id });
        }
        k++;
      }
      hunks.push(hunk);
    }
  }
  return { ops, hunks };
}

function applyAccepted(ops: LineOp[], accepted: Set<number>): string {
  const out: string[] = [];
  for (const op of ops) {
    if (op.kind === 'equal') out.push(op.line);
    else if (op.kind === 'del') {
      if (!accepted.has(op.hunk)) out.push(op.line);
    } else {
      if (accepted.has(op.hunk)) out.push(op.line);
    }
  }
  return out.join('\n');
}

/** Convert monoagent-core (Rust Myers) hunks into the local ops/hunks model. */
function convertRustHunks(original: string, rust: any): { ops: LineOp[]; hunks: Hunk[] } | null {
  if (!rust || !Array.isArray(rust.hunks)) return null;
  const origLines = (original || '').split('\n');
  const ops: LineOp[] = [];
  const hunks: Hunk[] = [];
  let cursor = 1; // 1-based line in original
  for (const rh of rust.hunks) {
    const start = Number(rh.oldStart) || cursor;
    while (cursor < start && cursor <= origLines.length) {
      ops.push({ kind: 'equal', line: origLines[cursor - 1] });
      cursor++;
    }
    const id = hunks.length;
    const hunk: Hunk = { id, startLine: start, removed: [], added: [] };
    for (const l of rh.lines || []) {
      if (l.t === '-') {
        hunk.removed.push(l.text);
        ops.push({ kind: 'del', line: l.text, hunk: id });
        cursor++;
      } else if (l.t === '+') {
        hunk.added.push(l.text);
        ops.push({ kind: 'add', line: l.text, hunk: id });
      } else {
        ops.push({ kind: 'equal', line: l.text });
        cursor++;
      }
    }
    if (hunk.removed.length || hunk.added.length) hunks.push(hunk);
  }
  while (cursor <= origLines.length) {
    ops.push({ kind: 'equal', line: origLines[cursor - 1] });
    cursor++;
  }
  return { ops, hunks };
}

export const DiffViewer: React.FC<DiffViewerProps> = ({ diff, onAccept, onReject }) => {
  const [showHunks, setShowHunks] = useState(false);
  const [accepted, setAccepted] = useState<Set<number>>(new Set());
  const [writeStatus, setWriteStatus] = useState('');
  const [rustDiff, setRustDiff] = useState<{ ops: LineOp[]; hunks: Hunk[] } | null>(null);
  const localDiff = useMemo(
    () => computeHunks(diff.originalContent || '', diff.proposedContent || ''),
    [diff.originalContent, diff.proposedContent]
  );
  // Rust diff engine (Round 2): Myers hunks from monoagent-core when available;
  // the local LCS result is the always-available fallback.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await (window as any).monoagent.features.diffHunks(
          diff.originalContent || '',
          diff.proposedContent || ''
        );
        const converted = r ? convertRustHunks(diff.originalContent || '', r) : null;
        if (!cancelled) setRustDiff(converted);
      } catch {
        if (!cancelled) setRustDiff(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [diff.originalContent, diff.proposedContent]);
  const { ops, hunks } = rustDiff ?? localDiff;

  const getLanguage = (path: string) => {
    if (path.endsWith('.tsx') || path.endsWith('.ts')) return 'typescript';
    if (path.endsWith('.jsx') || path.endsWith('.js')) return 'javascript';
    if (path.endsWith('.json')) return 'json';
    if (path.endsWith('.html')) return 'html';
    if (path.endsWith('.css')) return 'css';
    if (path.endsWith('.py')) return 'python';
    return 'plaintext';
  };

  const toggleHunk = (id: number) => {
    setAccepted((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setWriteStatus('');
  };

  const writeAcceptedHunks = async () => {
    if (accepted.size === 0) {
      setWriteStatus('No hunks accepted yet — accept at least one hunk first.');
      return;
    }
    try {
      const content = applyAccepted(ops, accepted);
      await (window as any).monoagent.fs.writeFile(diff.filePath, content);
      setWriteStatus(`Wrote ${accepted.size} accepted hunk(s) to ${diff.filePath}. Reload the file to see the result.`);
    } catch (e: any) {
      setWriteStatus(`Write FAILED: ${e?.message || String(e)}`);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#090d16] overflow-hidden">
      {/* Header Bar */}
      <div className="flex items-center justify-between px-3 py-2 bg-[#0d121f] border-b border-[#1e293b]">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <GitCompare size={14} className="text-cyan-400" />
          <span>Reviewing AI Code Changes:</span>
          <span className="text-cyan-300 font-mono">{diff.filePath}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowHunks((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1 rounded text-xs text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 transition-colors"
          >
            <ListChecks size={13} />
            Review by Hunk ({hunks.length})
          </button>
          <button
            onClick={onReject}
            className="flex items-center gap-1.5 px-3 py-1 rounded text-xs text-slate-300 hover:bg-[#1e293b] transition-colors"
          >
            <X size={13} className="text-red-400" />
            Reject
          </button>
          <button
            onClick={onAccept}
            className="flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
          >
            <Check size={13} />
            Accept Changes
          </button>
        </div>
      </div>

      {showHunks && (
        <div className="max-h-64 overflow-y-auto border-b border-[#1e293b] bg-[#0a0f1a] px-3 py-2 space-y-2">
          {hunks.length === 0 && <div className="text-xs text-slate-400">No differing hunks.</div>}
          {hunks.map((h) => (
            <div key={h.id} className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono text-slate-300">
                  Hunk {h.id + 1} · line {h.startLine} · <span className="text-red-300">-{h.removed.length}</span>{' '}
                  <span className="text-emerald-300">+{h.added.length}</span>
                </span>
                <button
                  onClick={() => toggleHunk(h.id)}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                    accepted.has(h.id)
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
                  }`}
                >
                  {accepted.has(h.id) ? 'Accepted ✓' : 'Accept Hunk'}
                </button>
              </div>
              <pre className="mt-1 text-[10px] leading-4 whitespace-pre-wrap font-mono">
                {h.removed.map((l, idx) => (
                  <div key={`r${idx}`} className="text-red-300/80">- {l}</div>
                ))}
                {h.added.map((l, idx) => (
                  <div key={`a${idx}`} className="text-emerald-300/80">+ {l}</div>
                ))}
              </pre>
            </div>
          ))}
          {hunks.length > 0 && (
            <div className="flex items-center gap-2 pb-1">
              <button
                onClick={writeAcceptedHunks}
                className="px-3 py-1.5 rounded text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white"
              >
                Write Accepted Hunks to File
              </button>
              {writeStatus && <span className="text-[11px] text-amber-200">{writeStatus}</span>}
            </div>
          )}
        </div>
      )}

      {/* Monaco Side-by-Side Diff Editor */}
      <div className="flex-1 relative">
        <DiffEditor
          height="100%"
          originalModelPath={`${diff.filePath}.orig`}
          modifiedModelPath={`${diff.filePath}.mod`}
          keepCurrentOriginalModel={true}
          keepCurrentModifiedModel={true}
          language={getLanguage(diff.filePath)}
          original={diff.originalContent}
          modified={diff.proposedContent}
          theme="monoagent-neon"
          beforeMount={defineMonoAgentTheme}
          options={{
            fontFamily: "'Fira Code', 'Cascadia Code', Consolas, monospace",
            fontSize: 13,
            lineHeight: 20,
            minimap: { enabled: false },
            readOnly: true,
            renderSideBySide: true,
            smoothScrolling: true,
            automaticLayout: true,
          }}
        />
      </div>
    </div>
  );
};
