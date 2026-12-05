import React, { useState } from 'react';
import { FileCode, GitCompare, Globe, RotateCcw, ExternalLink, Layers } from 'lucide-react';
import { TouchedFile, DiffReview } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useTerminalStore } from '../../store/terminalStore';
import { FileIcon } from '../sidebar/FileIcon';

interface FilesChangedTrayProps {
  files: TouchedFile[];
  checkpointHash?: string;
  onUndoTurn?: (hash?: string) => void;
}

export const FilesChangedTray: React.FC<FilesChangedTrayProps> = ({
  files,
  checkpointHash,
  onUndoTurn,
}) => {
  const {
    activeProject,
    openFile,
    setActiveDiff,
    setMultiDiffReview,
    setLayoutMode,
    setBottomPanelTab,
  } = useWorkspaceStore();
  const [isLoadingMulti, setIsLoadingMulti] = useState(false);
  const [showAllFiles, setShowAllFiles] = useState(false);

  if (!files || files.length === 0) return null;

  const visibleFiles = showAllFiles || files.length <= 4 ? files : files.slice(0, 4);

  const resolveAbsPath = (file: TouchedFile) =>
    file.path ||
    (activeProject?.path ? `${activeProject.path}/${file.relativePath}` : file.relativePath);

  const loadFileDiffPair = async (file: TouchedFile): Promise<DiffReview> => {
    const absPath = resolveAbsPath(file);
    let original = '';
    let current = '';

    if (activeProject?.path && checkpointHash && window.monoagent.git?.getFileAtCommit) {
      try {
        const res = await window.monoagent.git.getFileAtCommit(
          activeProject.path,
          checkpointHash,
          absPath
        );
        original = res.original;
        current = res.current;
      } catch {}
    }

    if (!current && window.monoagent.fs?.readFile) {
      try {
        current = await window.monoagent.fs.readFile(absPath);
      } catch {}
    }

    return {
      filePath: absPath,
      originalContent: original,
      proposedContent: current,
    };
  };

  const handleOpenFile = (file: TouchedFile) => {
    const absPath = resolveAbsPath(file);
    const name = absPath.split(/[\\/]/).pop() || file.relativePath;
    openFile(absPath, name);
  };

  const handleOpenDiff = async (file: TouchedFile) => {
    const diff = await loadFileDiffPair(file);
    setActiveDiff(diff);
    setLayoutMode('diff');
  };

  const handleReviewAll = async () => {
    setIsLoadingMulti(true);
    try {
      const diffs = await Promise.all(files.map((f) => loadFileDiffPair(f)));
      if (diffs.length === 1) {
        setActiveDiff(diffs[0]);
      } else {
        setMultiDiffReview({
          id: `diff_turn_${Date.now()}`,
          title: `Turn Review (${diffs.length} files)`,
          files: diffs,
          activeFileIndex: 0,
          createdAt: Date.now(),
        });
      }
      setLayoutMode('diff');
    } finally {
      setIsLoadingMulti(false);
    }
  };

  const hasWebFiles = files.some((f) => /\.(html|css|jsx|tsx)$/i.test(f.relativePath));

  return (
    <div className="mt-2.5 pt-2 border-t border-white/[0.08] flex flex-col gap-1.5 select-none">
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 gap-2 flex-wrap">
        <span className="flex items-center gap-1.5 font-semibold text-emerald-300">
          <FileCode size={11} className="text-emerald-400" />
          <span>
            {files.length} {files.length === 1 ? 'File' : 'Files'} Changed
          </span>
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isLoadingMulti}
            onClick={handleReviewAll}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 cursor-pointer transition-colors disabled:opacity-50"
            title="Inspect all changed files side-by-side in Monaco Diff Viewer"
          >
            <Layers size={9} />
            <span>{isLoadingMulti ? 'Loading...' : `Review All (${files.length})`}</span>
          </button>

          {hasWebFiles && (
            <button
              type="button"
              onClick={() => {
                useTerminalStore.getState().setPreviewUrl('http://127.0.0.1:3000');
                setBottomPanelTab('preview');
                setLayoutMode('preview');
              }}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 cursor-pointer transition-colors"
              title="Open Live Preview"
            >
              <Globe size={9} />
              <span>Preview</span>
            </button>
          )}
          {checkpointHash && onUndoTurn && (
            <button
              type="button"
              onClick={() => onUndoTurn(checkpointHash)}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 cursor-pointer transition-colors"
              title="Revert all files touched in this turn to pre-turn checkpoint"
            >
              <RotateCcw size={9} />
              <span>Undo Turn</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {visibleFiles.map((f) => {
          const name = f.relativePath.split(/[\\/]/).pop() || f.relativePath;
          return (
            <div
              key={f.relativePath}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-black/40 border border-white/[0.08] hover:border-cyan-400/40 text-[10.5px] font-mono transition-colors group"
            >
              <FileIcon name={name} size={11} />
              <span
                onClick={() => handleOpenFile(f)}
                className="text-slate-200 hover:text-cyan-300 cursor-pointer truncate max-w-[140px]"
                title={`Open ${f.relativePath}`}
              >
                {f.relativePath}
              </span>
              <span
                className={`text-[8.5px] px-1 rounded font-bold ${
                  f.action === 'modified'
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {f.action === 'modified' ? 'M' : 'A'}
              </span>
              <button
                type="button"
                onClick={() => handleOpenDiff(f)}
                className="p-0.5 text-slate-400 hover:text-cyan-300 cursor-pointer"
                title="View before vs after Diff"
              >
                <GitCompare size={10} />
              </button>
              <button
                type="button"
                onClick={() => handleOpenFile(f)}
                className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                title="Open in Editor"
              >
                <ExternalLink size={9} />
              </button>
            </div>
          );
        })}
        {files.length > 4 && (
          <button
            type="button"
            onClick={() => setShowAllFiles((v) => !v)}
            className="px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[10px] font-mono text-cyan-300 cursor-pointer transition-colors"
          >
            {showAllFiles ? 'Show less' : `+${files.length - 4} more files`}
          </button>
        )}
      </div>
    </div>
  );
};
