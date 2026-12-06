import React, { memo, useState } from 'react';
import {
  Terminal,
  FileCode,
  Eye,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  ExternalLink,
  Globe,
  HelpCircle,
  CheckSquare,
  Sparkles,
  Layers,
  FolderTree,
} from 'lucide-react';
import { ToolCall } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';

interface ToolCallCardProps {
  tool: ToolCall;
}

export const ToolCallCard: React.FC<ToolCallCardProps> = memo(({ tool }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const { openFile, setActiveDiff } = useWorkspaceStore();

  const getToolIcon = () => {
    switch (tool.name) {
      case 'run_command':
      case 'bash':
      case 'terminal':
        return <Terminal size={13} className="text-cyan-400" />;
      case 'edit_file':
      case 'edit':
      case 'write_file':
      case 'write':
      case 'apply_patch':
        return <FileCode size={13} className="text-violet-400" />;
      case 'read_file':
      case 'read':
      case 'cat':
        return <Eye size={13} className="text-emerald-400" />;
      case 'search_code':
      case 'grep':
      case 'find_files':
      case 'glob':
        return <Search size={13} className="text-amber-400" />;
      case 'list_directory':
      case 'list':
        return <FolderTree size={13} className="text-indigo-400" />;
      case 'websearch':
      case 'webfetch':
        return <Globe size={13} className="text-sky-400" />;
      case 'question':
        return <HelpCircle size={13} className="text-pink-400" />;
      case 'todowrite':
        return <CheckSquare size={13} className="text-emerald-400" />;
      case 'skill':
        return <Sparkles size={13} className="text-amber-400" />;
      case 'task':
        return <Layers size={13} className="text-teal-400" />;
      default:
        return <Terminal size={13} className="text-cyan-400" />;
    }
  };

  const getSummary = () => {
    if ((tool.name === 'run_command' || tool.name === 'bash') && (tool.input?.command || tool.input?.cmd)) {
      return tool.input.command || tool.input.cmd;
    }
    if (
      (tool.name === 'edit_file' ||
        tool.name === 'write_file' ||
        tool.name === 'read_file' ||
        tool.name === 'write' ||
        tool.name === 'read' ||
        tool.name === 'edit') &&
      tool.input?.path
    ) {
      return tool.input.path;
    }
    if (tool.name === 'grep' && tool.input?.query) {
      return `query: "${tool.input.query}"`;
    }
    if (tool.name === 'glob' && tool.input?.pattern) {
      return `pattern: "${tool.input.pattern}"`;
    }
    if (tool.name === 'websearch' && tool.input?.query) {
      return tool.input.query;
    }
    return JSON.stringify(tool.input);
  };

  const handleCopyOutput = () => {
    if (tool.output) {
      navigator.clipboard.writeText(tool.output);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleInspectFile = () => {
    const filePath = tool.input?.path || tool.input?.filePath;
    if (filePath) {
      const fileName = filePath.split(/[\\/]/).pop() || '';
      openFile(filePath, fileName);
    }
  };

  const handleReviewDiff = () => {
    const filePath = tool.input?.path || tool.input?.filePath;
    if (filePath && tool.input?.replacement) {
      setActiveDiff({
        filePath,
        originalContent: tool.input.target || '',
        proposedContent: tool.input.replacement || '',
      });
    }
  };

  return (
    <div className="my-2.5 rounded-2xl glass-card overflow-hidden transition-all shadow-lg border border-white/[0.08] hover:border-cyan-500/30 min-w-0 max-w-full">
      {/* Tool Header — name + status badge on the first row; the command /
          path summary wraps in a mono block below instead of truncating
          mid-string or colliding with the badge */}
      <div
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex flex-col gap-1.5 px-3.5 py-2.5 bg-white/[0.02] hover:bg-white/[0.05] cursor-pointer select-none transition-colors min-w-0"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-5 h-5 rounded-md bg-white/[0.05] border border-white/[0.1] flex items-center justify-center shrink-0">
              {getToolIcon()}
            </div>
            <span className="font-mono text-xs font-bold text-slate-200 uppercase tracking-wider truncate">
              {tool.name}
            </span>
          </div>

        <div className="flex items-center gap-2 shrink-0">
          {tool.status === 'running' && (
            <span className="flex items-center gap-1 text-[10px] text-cyan-300 font-semibold bg-cyan-950/50 px-2.5 py-0.5 rounded-full border border-cyan-500/40 shadow-[0_0_10px_rgba(6,182,212,0.2)]">
              <Loader2 size={11} className="animate-spin" />
              Running
            </span>
          )}
          {tool.status === 'success' && (
            <span className="flex items-center gap-1 text-[10px] text-emerald-300 font-semibold bg-emerald-950/50 px-2.5 py-0.5 rounded-full border border-emerald-500/40 shadow-[0_0_10px_rgba(16,185,129,0.2)]">
              <CheckCircle2 size={11} />
              Done
            </span>
          )}
          {tool.status === 'failed' && (
            <span className="flex items-center gap-1 text-[10px] text-rose-300 font-semibold bg-rose-950/50 px-2.5 py-0.5 rounded-full border border-rose-500/40">
              <AlertCircle size={11} />
              Error
            </span>
          )}
          {isExpanded ? <ChevronDown size={14} className="text-slate-400" /> : <ChevronRight size={14} className="text-slate-400" />}
        </div>
        </div>
        {/* Summary (command / path / query) — wraps inside the card */}
        <div className="text-[11px] text-slate-400 font-mono whitespace-pre-wrap break-all leading-relaxed min-w-0">
          {getSummary()}
        </div>
      </div>

      {/* Expanded Accordion Body */}
      {isExpanded && (
        <div className="p-3.5 border-t border-white/[0.08] flex flex-col gap-2.5 bg-[#050811]/70">
          {/* Inputs */}
          <div>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
              Parameters:
            </span>
            <pre className="text-[11px] font-mono bg-black/40 p-2.5 rounded-xl border border-white/[0.06] text-cyan-300 overflow-x-auto whitespace-pre-wrap break-all">
              {JSON.stringify(tool.input, null, 2)}
            </pre>
          </div>

          {/* Outputs */}
          {tool.output && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Output:
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCopyOutput}
                    className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-cyan-400 transition-colors"
                  >
                    {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  {(tool.input?.path || tool.input?.filePath) && (
                    <button
                      onClick={handleInspectFile}
                      className="flex items-center gap-1 text-[10px] text-cyan-400 hover:text-cyan-300 transition-colors font-medium"
                    >
                      <ExternalLink size={11} />
                      <span>Open File</span>
                    </button>
                  )}
                  {tool.input?.replacement && (
                    <button
                      onClick={handleReviewDiff}
                      className="flex items-center gap-1 text-[10px] text-violet-400 hover:text-violet-300 transition-colors font-medium"
                    >
                      <FileCode size={11} />
                      <span>Review Diff</span>
                    </button>
                  )}
                </div>
              </div>
              <pre className="text-[11px] font-mono bg-black/40 p-2.5 rounded-xl border border-white/[0.06] text-slate-300 overflow-x-auto whitespace-pre-wrap break-all max-h-56 leading-relaxed">
                {tool.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
