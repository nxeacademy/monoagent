import React, { useEffect, useState } from 'react';
import {
  GitBranch,
  Plus,
  Minus,
  Check,
  ShieldCheck,
  RefreshCw,
  History,
  GitCommit as CommitIcon,
  FileCode,
  FileText,
  FileJson,
  FileSpreadsheet,
  Layers,
  ExternalLink,
} from 'lucide-react';
import { GitRepoStatus, GitFileStatus } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';

function getFileBadge(filePath: string) {
  const ext = filePath.split('.').pop()?.toLowerCase();
  if (ext === 'ts') return <span className="text-[10px] font-mono font-bold text-sky-400 w-5 shrink-0">TS</span>;
  if (ext === 'tsx') return <span className="text-[10px] font-mono font-bold text-cyan-400 w-5 shrink-0">⚛️</span>;
  if (ext === 'js') return <span className="text-[10px] font-mono font-bold text-amber-400 w-5 shrink-0">JS</span>;
  if (ext === 'jsx') return <span className="text-[10px] font-mono font-bold text-amber-300 w-5 shrink-0">JSX</span>;
  if (ext === 'css') return <span className="text-[10px] font-mono font-bold text-teal-400 w-5 shrink-0">CSS</span>;
  if (ext === 'json') return <span className="text-[10px] font-mono font-bold text-violet-400 w-5 shrink-0">{`{}`}</span>;
  if (ext === 'md') return <span className="text-[10px] font-mono font-bold text-slate-400 w-5 shrink-0">MD</span>;
  if (ext === 'html') return <span className="text-[10px] font-mono font-bold text-orange-400 w-5 shrink-0">HTML</span>;
  return <FileCode size={12} className="text-slate-400 w-5 shrink-0" />;
}

export const GitPanel: React.FC = () => {
  const { activeProject, openFile } = useWorkspaceStore();
  const [gitStatus, setGitStatus] = useState<GitRepoStatus | null>(null);
  const [commitMsg, setCommitMsg] = useState('');
  const [isCommitting, setIsCommitting] = useState(false);
  const [checkpointMsg, setCheckpointMsg] = useState('');

  const refreshGit = async () => {
    if (!activeProject) return;
    const status = await window.monoagent.git.getStatus(activeProject.path);
    setGitStatus(status);
  };

  useEffect(() => {
    refreshGit();
  }, [activeProject]);

  const handleStage = async (file: string) => {
    if (!activeProject) return;
    await window.monoagent.git.stage(activeProject.path, file);
    refreshGit();
  };

  const handleUnstage = async (file: string) => {
    if (!activeProject) return;
    await window.monoagent.git.unstage(activeProject.path, file);
    refreshGit();
  };

  const handleCommit = async () => {
    if (!activeProject || !commitMsg.trim()) return;
    setIsCommitting(true);
    await window.monoagent.git.commit(activeProject.path, commitMsg.trim());
    setCommitMsg('');
    setIsCommitting(false);
    refreshGit();
  };

  const handleCreateCheckpoint = async () => {
    if (!activeProject) return;
    const desc = checkpointMsg.trim() || 'Manual Checkpoint';
    await window.monoagent.git.createCheckpoint(activeProject.path, desc);
    setCheckpointMsg('');
    refreshGit();
  };

  if (!gitStatus?.isRepo) {
    return (
      <div className="p-4 text-xs text-slate-500 text-center">
        No Git repository detected in the current workspace.
      </div>
    );
  }

  const stagedFiles = gitStatus.files.filter((f) => f.staged);
  const unstagedFiles = gitStatus.files.filter((f) => !f.staged);

  return (
    <div className="wave-tint flex flex-col h-full bg-[#060d1d]">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#1e293b]">
        <div className="flex items-center gap-1.5 text-xs text-cyan-400 font-medium">
          <GitBranch size={14} />
          <span>{gitStatus.branch}</span>
        </div>
        <button
          onClick={refreshGit}
          className="text-slate-400 hover:text-slate-200 transition-colors"
          title="Refresh Git"
        >
          <RefreshCw size={13} />
        </button>
      </div>

      {/* Commit Input */}
      <div className="p-3 border-b border-[#1e293b] flex flex-col gap-2">
        <input
          type="text"
          value={commitMsg}
          onChange={(e) => setCommitMsg(e.target.value)}
          placeholder="Commit message (Enter to commit)..."
          className="w-full bg-[#131b2e] border border-[#1e293b] rounded px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          onKeyDown={(e) => e.key === 'Enter' && handleCommit()}
        />
        <button
          onClick={handleCommit}
          disabled={!commitMsg.trim() || isCommitting}
          className="w-full bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white rounded py-1.5 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
        >
          <Check size={14} />
          Commit Changes
        </button>
      </div>

      {/* Checkpoint Section */}
      <div className="p-3 border-b border-[#1e293b] bg-cyan-950/20 flex flex-col gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
          <ShieldCheck size={14} />
          <span>Safety Checkpoint</span>
        </div>
        <input
          type="text"
          value={checkpointMsg}
          onChange={(e) => setCheckpointMsg(e.target.value)}
          placeholder="Checkpoint label (e.g. Before AI refactor)..."
          className="w-full bg-[#131b2e] border border-[#1e293b] rounded px-2.5 py-1 text-xs text-slate-200 placeholder-slate-500 focus:outline-none"
        />
        <button
          onClick={handleCreateCheckpoint}
          className="w-full bg-[#131b2e] hover:bg-[#1e293b] text-cyan-400 border border-cyan-500/30 rounded py-1 text-xs font-medium transition-colors"
        >
          Save Rollback Snapshot
        </button>
      </div>

      {/* Changes List */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
        {/* Staged */}
        {stagedFiles.length > 0 && (
          <div>
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 flex items-center justify-between">
              <span>Staged Changes ({stagedFiles.length})</span>
            </div>
            <div className="flex flex-col gap-0.5">
              {stagedFiles.map((f) => {
                const parts = f.path.replace(/\\/g, '/').split('/');
                const fileName = parts.pop() || f.path;
                const dirPath = parts.join('/');
                const fullPath = activeProject ? `${activeProject.path}/${f.path}`.replace(/\\/g, '/') : f.path;

                return (
                  <div
                    key={f.path}
                    onClick={() => openFile(fullPath, fileName)}
                    className="group flex items-center justify-between py-1 px-1.5 rounded-lg hover:bg-white/[0.06] cursor-pointer transition-colors"
                    title={`Click to open ${f.path}`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1 mr-2">
                      {getFileBadge(fileName)}
                      <span className="text-slate-200 font-mono text-[11px] font-medium truncate shrink-0">
                        {fileName}
                      </span>
                      {dirPath && (
                        <span className="text-[10px] text-slate-500 font-mono truncate" title={dirPath}>
                          .../{dirPath}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center gap-1 font-mono text-[10px] font-semibold">
                        <span className="text-emerald-400">+{f.additions ?? 0}</span>
                        <span className="text-rose-400">-{f.deletions ?? 0}</span>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleUnstage(f.path);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-amber-400 rounded transition-opacity"
                        title="Unstage file"
                      >
                        <Minus size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Unstaged */}
        <div>
          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 flex items-center justify-between">
            <span>Changes ({unstagedFiles.length})</span>
          </div>
          {unstagedFiles.length === 0 ? (
            <div className="text-xs text-slate-500 italic py-1">Working tree clean</div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {unstagedFiles.map((f) => {
                const parts = f.path.replace(/\\/g, '/').split('/');
                const fileName = parts.pop() || f.path;
                const dirPath = parts.join('/');
                const fullPath = activeProject ? `${activeProject.path}/${f.path}`.replace(/\\/g, '/') : f.path;

                return (
                  <div
                    key={f.path}
                    onClick={() => openFile(fullPath, fileName)}
                    className="group flex items-center justify-between py-1 px-1.5 rounded-lg hover:bg-white/[0.06] cursor-pointer transition-colors"
                    title={`Click to open ${f.path}`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1 mr-2">
                      {getFileBadge(fileName)}
                      <span className="text-slate-200 font-mono text-[11px] font-medium truncate shrink-0">
                        {fileName}
                      </span>
                      {dirPath && (
                        <span className="text-[10px] text-slate-500 font-mono truncate" title={dirPath}>
                          .../{dirPath}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center gap-1 font-mono text-[10px] font-semibold">
                        <span className="text-emerald-400">+{f.additions ?? 0}</span>
                        <span className="text-rose-400">-{f.deletions ?? 0}</span>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStage(f.path);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-cyan-400 rounded transition-opacity"
                        title="Stage file"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Visual Commit History / Time Machine */}
        {gitStatus.commits && gitStatus.commits.length > 0 && (
          <div className="pt-2 border-t border-[#1e293b]">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <History size={12} className="text-violet-400" />
              <span>Commit History ({gitStatus.commits.length})</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {gitStatus.commits.map((c) => (
                <div
                  key={c.hash}
                  className="p-2 rounded bg-[#131b2e]/50 border border-[#1e293b] flex flex-col gap-1 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] text-cyan-400 font-semibold">{c.shortHash}</span>
                    <span className="text-[10px] text-slate-500">{c.date}</span>
                  </div>
                  <p className="text-slate-300 text-[11px] font-medium truncate">{c.message}</p>
                  <span className="text-[10px] text-slate-500">{c.author}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
