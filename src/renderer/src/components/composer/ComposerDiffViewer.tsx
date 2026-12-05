import React from 'react';
import { defineMonoAgentTheme } from '../../utils/monaco-theme';
import { DiffEditor } from '@monaco-editor/react';
import {
  GitCompare,
  CheckCheck,
  XCircle,
  FileCode,
  Check,
  X,
  ChevronRight,
  Sparkles,
  ArrowLeft,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DiffViewer } from '../editor/DiffViewer';

export const ComposerDiffViewer: React.FC = () => {
  const {
    multiDiffReview,
    activeDiff,
    setActiveDiff,
    refreshFileTree,
    setActiveDiffFileIndex,
    acceptAllDiffs,
    rejectAllDiffs,
    acceptSingleDiff,
    rejectSingleDiff,
    setLayoutMode,
  } = useWorkspaceStore();

  if (!multiDiffReview || multiDiffReview.files.length === 0) {
    if (activeDiff) {
      return (
        <DiffViewer
          diff={activeDiff}
          onAccept={async () => {
            if (activeDiff.filePath && activeDiff.proposedContent) {
              await window.monoagent.fs.writeFile(activeDiff.filePath, activeDiff.proposedContent);
              refreshFileTree();
            }
            setActiveDiff(null);
            setLayoutMode('code');
          }}
          onReject={() => {
            setActiveDiff(null);
            setLayoutMode('code');
          }}
        />
      );
    }

    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-[#070b14] text-slate-400 p-6">
        <GitCompare size={36} className="text-cyan-500/50 mb-3 animate-pulse" />
        <h3 className="text-sm font-semibold text-slate-200">No Active Multi-File Diffs</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-sm text-center">
          When MONOAGENT Dual-Builder modifies multiple files in your workspace, they will appear here for side-by-side review.
        </p>
        <button
          onClick={() => setLayoutMode('code')}
          className="mt-4 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-cyan-300 transition-all cursor-pointer"
        >
          <ArrowLeft size={12} />
          <span>Return to Code Editor</span>
        </button>
      </div>
    );
  }

  const activeIndex = multiDiffReview.activeFileIndex ?? 0;
  const activeFile = multiDiffReview.files[activeIndex] || multiDiffReview.files[0];

  const getLanguage = (path: string) => {
    if (path.endsWith('.tsx') || path.endsWith('.ts')) return 'typescript';
    if (path.endsWith('.jsx') || path.endsWith('.js')) return 'javascript';
    if (path.endsWith('.json')) return 'json';
    if (path.endsWith('.html')) return 'html';
    if (path.endsWith('.css')) return 'css';
    if (path.endsWith('.py')) return 'python';
    return 'plaintext';
  };

  const totalFiles = multiDiffReview.files.length;

  return (
    <div className="flex-1 flex flex-col h-full bg-[#060a14] overflow-hidden select-none font-sans">
      {/* Top Luxury Control Center */}
      <div className="h-11 px-3 bg-[#080d19]/90 border-b border-white/[0.08] flex items-center justify-between shrink-0 backdrop-blur-2xl z-10">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.2)]">
            <Sparkles size={13} className="text-cyan-400" />
            <span className="text-xs font-semibold tracking-wide">Composer Multi-File Review</span>
          </div>

          <span className="text-xs text-slate-400 font-mono">
            {totalFiles} file{totalFiles > 1 ? 's' : ''} modified
          </span>
        </div>

        {/* Global Batch Actions (Accept All / Reject All) */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setLayoutMode('code')}
            className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-slate-400 hover:text-slate-200 transition-all cursor-pointer"
            title="Keep reviewing later and return to Code view"
          >
            <ArrowLeft size={12} />
            <span>Close Review</span>
          </button>

          <button
            onClick={rejectAllDiffs}
            className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 hover:text-rose-200 text-xs font-semibold transition-all cursor-pointer shadow-xs"
            title="Discard all proposed modifications across all files"
          >
            <XCircle size={13} />
            <span>Reject All</span>
          </button>

          <button
            onClick={acceptAllDiffs}
            className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white text-xs font-semibold shadow-[0_0_15px_rgba(16,185,129,0.35)] transition-all cursor-pointer"
            title="Accept and write all proposed changes to files"
          >
            <CheckCheck size={13} />
            <span>Accept All ({totalFiles})</span>
          </button>
        </div>
      </div>

      {/* Main Split: File List Accordion + Monaco Diff */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Modified Files Sidebar */}
        <div className="w-64 bg-[#080d19]/60 border-r border-white/[0.06] flex flex-col shrink-0 overflow-y-auto no-scrollbar">
          <div className="p-2.5 text-[11px] font-mono uppercase tracking-wider text-slate-400 font-semibold border-b border-white/[0.04] flex items-center justify-between">
            <span>Pending Files</span>
            <span className="px-1.5 py-0.2 rounded bg-white/[0.06] text-cyan-300">{totalFiles}</span>
          </div>

          <div className="flex-1 p-1.5 flex flex-col gap-1">
            {multiDiffReview.files.map((file, idx) => {
              const isSelected = idx === activeIndex;
              const fileName = file.filePath.split(/[\\/]/).pop() || file.filePath;
              return (
                <div
                  key={file.filePath}
                  onClick={() => setActiveDiffFileIndex(idx)}
                  className={`flex items-center justify-between p-2 rounded-xl text-xs transition-all cursor-pointer group ${
                    isSelected
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30 shadow-[0_0_10px_rgba(6,182,212,0.15)] font-semibold'
                      : 'text-slate-300 hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCode size={13} className={isSelected ? 'text-cyan-400' : 'text-slate-500'} />
                    <div className="flex flex-col min-w-0">
                      <span className="truncate">{fileName}</span>
                      <span className="text-[10px] text-slate-500 truncate font-mono">
                        {file.filePath}
                      </span>
                    </div>
                  </div>

                  {/* Per-File Fast Accept / Reject */}
                  <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 shrink-0 ml-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        rejectSingleDiff(idx);
                      }}
                      className="p-1 rounded-md hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 transition-colors"
                      title="Reject this file only"
                    >
                      <X size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        acceptSingleDiff(idx);
                      }}
                      className="p-1 rounded-md hover:bg-emerald-500/20 text-slate-400 hover:text-emerald-300 transition-colors"
                      title="Accept this file only"
                    >
                      <Check size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Center / Right Side-by-Side Monaco Diff Editor */}
        <div className="flex-1 flex flex-col overflow-hidden bg-[#070b14]">
          {/* Active File Header */}
          <div className="h-8 px-3 bg-[#0a0f1d] border-b border-white/[0.06] flex items-center justify-between text-xs font-mono text-slate-400 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-sans">Active Diff:</span>
              <span className="text-cyan-300 font-semibold">{activeFile.filePath}</span>
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <span className="text-slate-500">Original (Left) vs AI Proposed (Right)</span>
              <button
                onClick={() => acceptSingleDiff(activeIndex)}
                className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/40 font-sans font-semibold transition-colors cursor-pointer"
              >
                <Check size={11} />
                <span>Accept This File</span>
              </button>
            </div>
          </div>

          <div className="flex-1 relative">
            <DiffEditor
              height="100%"
              originalModelPath={`${activeFile.filePath}.orig`}
              modifiedModelPath={`${activeFile.filePath}.mod`}
              keepCurrentOriginalModel={true}
              keepCurrentModifiedModel={true}
              language={getLanguage(activeFile.filePath)}
              original={activeFile.originalContent}
              modified={activeFile.proposedContent}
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
      </div>
    </div>
  );
};
