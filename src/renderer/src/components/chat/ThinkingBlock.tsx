import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  Terminal,
  FileCode,
  FileCode2,
  FileJson,
  FileText,
  Code2,
  Check,
  GitCompare,
  Search,
  ArrowDown,
  Copy,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { ToolCall } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { FileIcon } from '../sidebar/FileIcon';

interface ThinkingBlockProps {
  thought?: string;
  durationSec?: number;
  toolCalls?: ToolCall[];
  isStreaming?: boolean;
  hasContent?: boolean;
}

export const ThinkingBlock: React.FC<ThinkingBlockProps> = ({
  thought,
  durationSec,
  toolCalls = [],
  isStreaming = false,
  hasContent = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(isStreaming && !hasContent);
  const [seconds, setSeconds] = useState(durationSec || 1);
  const [activeStepDetail, setActiveStepDetail] = useState<string | null>(null);
  const [autoScrollActive, setAutoScrollActive] = useState(true);
  const [isMaximized, setIsMaximized] = useState(false);
  const [copied, setCopied] = useState(false);

  const thoughtContainerRef = useRef<HTMLDivElement>(null);
  const bottomSentinelRef = useRef<HTMLDivElement>(null);
  const isUserScrolledUpThoughtRef = useRef(false);
  const { openFile } = useWorkspaceStore();

  const hasRunningTools = toolCalls.some((t) => t.status === 'running');

  // Keep open during active streaming if thoughts are flowing OR any tool is currently executing!
  // Only auto-collapse once response text streams AND no live tool is running.
  useEffect(() => {
    if (!isStreaming) {
      setIsExpanded(false);
    } else if (hasRunningTools || !hasContent) {
      setIsExpanded(true);
    } else {
      setIsExpanded(false);
    }
  }, [isStreaming, hasContent, hasRunningTools]);

  // Sync persisted duration when finalized
  useEffect(() => {
    if (!isStreaming && durationSec && durationSec > 0) {
      setSeconds(durationSec);
    }
  }, [isStreaming, durationSec]);

  // Real-time elapsed timer while streaming
  useEffect(() => {
    if (!isStreaming) return;
    setSeconds(1);
    const timer = setInterval(() => {
      setSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isStreaming]);

  // High-performance intelligent auto-scroll for streaming thoughts
  useEffect(() => {
    if (isStreaming && autoScrollActive && !isUserScrolledUpThoughtRef.current && thoughtContainerRef.current) {
      thoughtContainerRef.current.scrollTop = thoughtContainerRef.current.scrollHeight;
    }
  }, [thought, isStreaming, autoScrollActive]);

  if (!thought && toolCalls.length === 0) return null;

  const handleThoughtScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    const isNearBottom = target.scrollHeight - target.scrollTop - target.clientHeight < 30;
    isUserScrolledUpThoughtRef.current = !isNearBottom;
    setAutoScrollActive(isNearBottom);
  };

  const handleResumeAutoScroll = () => {
    if (thoughtContainerRef.current) {
      thoughtContainerRef.current.scrollTop = thoughtContainerRef.current.scrollHeight;
    }
    isUserScrolledUpThoughtRef.current = false;
    setAutoScrollActive(true);
  };

  const formatLineRange = (input: Record<string, any>) => {
    const start = input.StartLine || input.start_line;
    const end = input.EndLine || input.end_line;
    if (start && end) return `#L${start}-${end}`;
    if (start) return `#L${start}`;
    return '';
  };

  const handleStepClick = (tool: ToolCall) => {
    if (tool.input?.path || tool.input?.Path) {
      const p = tool.input.path || tool.input.Path;
      const fileName = p.split(/[\\/]/).pop() || '';
      openFile(p, fileName);
    } else {
      setActiveStepDetail((prev) => (prev === tool.id ? null : tool.id));
    }
  };

  const isPlaceholderThought = !thought || !thought.trim();
  const activeTool =
    toolCalls.find((t) => t.status === 'running') || toolCalls[toolCalls.length - 1];
  const activeToolLabel = activeTool?.name
    ? String(activeTool.name).replace(/^mcp__[^_]+__/, '')
    : null;

  return (
    <div className="mt-1.5 mb-3 select-none text-xs font-sans min-w-0 max-w-full">
      {/* Header: spinner + label + elapsed aligned on the left, small
          controls next, and the collapsible chevron pinned to the far
          right — clean padding, nothing cramped or misaligned. */}
      <div className="flex items-center flex-wrap gap-x-2 gap-y-1 py-1.5 px-1.5 rounded-md hover:bg-white/[0.04] transition-colors min-w-0">
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="flex items-center gap-2 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer group min-w-0 flex-1"
        >
          {isStreaming ? (
            <Loader2 size={12} className="text-cyan-400 animate-spin shrink-0" />
          ) : null}
          <span className="text-[12px] font-medium text-slate-400 group-hover:text-slate-200 shrink-0">
            {isStreaming ? 'Thinking' : 'Thought for'}
          </span>
          <span className="text-[11px] font-mono text-cyan-400/90 font-semibold shrink-0 tabular-nums">
            {isStreaming ? `(${seconds}s)` : `${seconds}s`}
          </span>
          {isStreaming && activeToolLabel && (
            <span className="ml-0.5 px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/25 text-[9.5px] font-mono text-cyan-300 truncate min-w-0 max-w-[160px]">
              {activeTool?.status === 'running'
                ? `${activeToolLabel}...`
                : `${toolCalls.length} step${toolCalls.length === 1 ? '' : 's'}`}
            </span>
          )}
        </button>

        {isExpanded && !isPlaceholderThought && (
          <div className="flex items-center gap-1.5">
            {/* Real-time Auto-Scroll Indicator & Toggle */}
            {isStreaming && (
              <button
                type="button"
                onClick={() => {
                  const next = !autoScrollActive;
                  setAutoScrollActive(next);
                  if (next && thoughtContainerRef.current) {
                    isUserScrolledUpThoughtRef.current = false;
                    thoughtContainerRef.current.scrollTop = thoughtContainerRef.current.scrollHeight;
                  }
                }}
                className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-mono font-semibold transition-all border cursor-pointer ${
                  autoScrollActive
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/25 shadow-[0_0_10px_rgba(52,211,153,0.2)]'
                    : 'bg-amber-500/15 border-amber-400/40 text-amber-300 hover:bg-amber-500/25'
                }`}
                title={
                  autoScrollActive
                    ? 'Auto-Scroll active: following token stream in real time (Click to pause)'
                    : 'Auto-Scroll paused: you scrolled up (Click to follow latest)'
                }
              >
                <span className={`w-1.5 h-1.5 rounded-full ${autoScrollActive ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                <span>Auto-Scroll {autoScrollActive ? 'ON' : 'PAUSED'}</span>
              </button>
            )}

            {/* Copy Thoughts Button */}
            <button
              type="button"
              onClick={() => {
                if (thought) {
                  navigator.clipboard.writeText(thought);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }
              }}
              className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
              title="Copy reasoning trace to clipboard"
            >
              {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
            </button>

            {/* Height Expansion Toggle */}
            <button
              type="button"
              onClick={() => setIsMaximized(!isMaximized)}
              className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
              title={isMaximized ? 'Compact view' : 'Expand full height'}
            >
              {isMaximized ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
            </button>
          </div>
        )}

        {/* Collapsible chevron — pinned to the far right of the header */}
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="p-1 rounded text-slate-500 hover:text-slate-300 hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0 self-center"
          title={isExpanded ? 'Collapse' : 'Expand'}
        >
          {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
      </div>

      {/* Expanded Antigravity Trace Steps */}
      {isExpanded && (
        <div className="mt-1 ml-2 pl-2.5 border-l border-cyan-500/20 flex flex-col gap-1.5 text-[11px] font-mono leading-relaxed text-slate-400 animate-in fade-in duration-150 min-w-0">
          {/* Tool Invocation Items */}
          {toolCalls
            .filter((tool, idx, self) => {
              if (!tool.id) return false;
              if (self.findIndex((t) => t.id === tool.id) !== idx) return false;
              const hasFile = Boolean(tool.input?.path || tool.input?.Path || tool.input?.file || tool.input?.filePath);
              const hasCmd = Boolean(tool.input?.CommandLine || tool.input?.command || tool.input?.toolSummary);
              const hasQuery = Boolean(tool.input?.query || tool.input?.pattern);
              // Cleanly filter out generic 'tool' entries that have no identifiable input
              if ((!tool.name || tool.name === 'tool') && !hasFile && !hasCmd && !hasQuery) {
                return false;
              }
              return true;
            })
            .map((tool) => {
            const rawPath = tool.input?.path || tool.input?.Path || tool.input?.file || tool.input?.filePath || '';
            const fileName = rawPath ? rawPath.split(/[\\/]/).pop() : '';
            const lineRange = formatLineRange(tool.input || {});

            const isWriteOrEdit =
              tool.name === 'write' ||
              tool.name === 'write_file' ||
              tool.name === 'edit' ||
              tool.name === 'edit_file' ||
              tool.name === 'create' ||
              (tool.name === 'tool' && Boolean(rawPath));

            const isRead =
              tool.name === 'read' ||
              tool.name === 'read_file' ||
              tool.name === 'cat';

            const isCommand =
              tool.name === 'run_command' ||
              tool.name === 'terminal' ||
              tool.name === 'bash' ||
              tool.name === 'sh' ||
              (tool.name === 'tool' && (tool.input?.CommandLine || tool.input?.command));

            const isSearch =
              tool.name === 'search_workspace' ||
              tool.name === 'grep' ||
              tool.name === 'search_code' ||
              tool.name === 'search';

            if (isSearch) {
              const query = tool.input?.query || tool.input?.pattern || '';
              return (
                <div
                  key={tool.id}
                  onClick={() => setActiveStepDetail(activeStepDetail === tool.id ? null : tool.id)}
                  className="flex items-center gap-1.5 hover:text-slate-200 cursor-pointer transition-colors py-0.5"
                >
                  <span className="text-slate-400">Ran search for</span>
                  <span className="text-cyan-300 font-semibold">{query || 'codebase'}</span>
                  <ChevronRight size={10} className="text-slate-600" />
                </div>
              );
            }

            if (isRead) {
              return (
                <div
                  key={tool.id}
                  onClick={() => handleStepClick(tool)}
                  className="flex items-center gap-1.5 hover:text-slate-200 cursor-pointer transition-colors py-0.5 group/step"
                >
                  <span className="text-slate-400">Analyzed</span>
                  <FileIcon name={fileName || rawPath} size={11} />
                  <span className="text-slate-300 group-hover/step:text-cyan-300 font-medium">
                    {fileName || rawPath}
                  </span>
                  {lineRange && (
                    <span className="text-slate-500 group-hover/step:text-slate-400">
                      {lineRange}
                    </span>
                  )}
                </div>
              );
            }

            if (isWriteOrEdit) {
              const fullDir = rawPath.replace(/\\/g, '/').split('/');
              fullDir.pop();
              const dirDisplay = fullDir.length > 0 ? `.../${fullDir.slice(-2).join('/')}` : '';
              const isEdit = tool.name.includes('edit');

              return (
                <div
                  key={tool.id}
                  onClick={() => handleStepClick(tool)}
                  className="flex items-center justify-between hover:text-slate-200 cursor-pointer transition-colors py-1 px-1.5 rounded-lg hover:bg-white/[0.04] group/step font-mono text-[11px]"
                  title={`Click to open ${rawPath || fileName}`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 truncate">
                    <span className={`font-semibold text-[10px] px-1 py-0.2 rounded ${isEdit ? 'text-cyan-400 bg-cyan-950/40' : 'text-emerald-400 bg-emerald-950/40'}`}>
                      {isEdit ? 'EDIT' : 'WRITE'}
                    </span>
                    <FileIcon name={fileName || rawPath} size={12} />
                    <span className="text-slate-200 group-hover/step:text-cyan-300 font-medium">
                      {fileName || rawPath || 'file'}
                    </span>
                    {dirDisplay && (
                      <span className="text-[10px] text-slate-500 truncate">{dirDisplay}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0 text-[10px] font-semibold">
                    {tool.status === 'running' ? (
                      <span className="text-amber-400 animate-pulse">
                        {tool.input?._streamingBytes
                          ? `⚡ ${(Number(tool.input._streamingBytes) / 1024).toFixed(1)} KB…`
                          : '⚡ generating...'}
                      </span>
                    ) : (
                      <span className="text-emerald-400">✓ applied</span>
                    )}
                  </div>
                </div>
              );
            }

            if (isCommand) {
              const cmd = tool.input?.CommandLine || tool.input?.command || tool.input?.toolSummary || '';
              const liveTail =
                tool.status === 'running' && tool.output
                  ? tool.output.trim().split(/\r?\n/).slice(-6).join('\n')
                  : '';
              return (
                <div key={tool.id} className="flex flex-col gap-1 min-w-0">
                  <div
                    onClick={() => setActiveStepDetail(activeStepDetail === tool.id ? null : tool.id)}
                    className="flex items-center justify-between gap-1.5 hover:text-slate-200 cursor-pointer transition-colors py-0.5 min-w-0"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {tool.status === 'running' && (
                        <Loader2 size={10} className="text-cyan-400 animate-spin shrink-0" />
                      )}
                      <span className="text-slate-400 shrink-0">
                        {tool.status === 'running' ? 'Running' : 'Ran command'}
                      </span>
                    </div>
                    <ChevronRight size={10} className="text-slate-600 shrink-0" />
                  </div>
                  {/* Command text wraps inside its own mono block — never
                      truncated mid-string, never pushes past the panel */}
                  <div className="px-2 py-1 rounded-lg bg-[#04070f] border border-cyan-500/20 text-cyan-300 whitespace-pre-wrap break-all leading-relaxed max-h-24 overflow-y-auto">
                    {cmd || 'command'}
                  </div>
                  {liveTail && (
                    <pre className="p-2 rounded-lg bg-[#04070f] border border-cyan-500/25 text-[10px] font-mono text-emerald-300/90 whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
                      {liveTail}
                    </pre>
                  )}
                </div>
              );
            }

            const displayName = tool.name && tool.name !== 'tool' ? tool.name : 'Operation';
            return (
              <div
                key={tool.id}
                onClick={() => setActiveStepDetail(activeStepDetail === tool.id ? null : tool.id)}
                className="flex items-center gap-1.5 hover:text-slate-200 cursor-pointer transition-colors py-0.5 group/step"
              >
                <Terminal size={11} className="text-cyan-400 shrink-0" />
                <span className="text-slate-400">Step:</span>
                <span className="text-slate-200 font-semibold">{displayName}</span>
                <ChevronRight size={10} className="text-slate-600" />
              </div>
            );
          })}

          {/* Active Detail Modal / Expandable Output */}
          {activeStepDetail && (() => {
            const activeTool = toolCalls.find((t) => t.id === activeStepDetail);
            const targetPath = activeTool?.input?.path || activeTool?.input?.Path || activeTool?.input?.file || activeTool?.input?.filePath || '';
            const outputText = activeTool?.output || (targetPath ? `File created/updated on disk: ${targetPath}` : (activeTool?.status === 'running' ? '⚡ Executing operation in workspace...' : '✓ Operation executed successfully to workspace.'));
            return (
              <div className="my-1.5 p-2.5 bg-[#050811] rounded-lg border border-white/[0.08] text-[10px] text-slate-300 max-h-36 overflow-y-auto whitespace-pre-wrap font-mono">
                {outputText}
              </div>
            );
          })()}

          {/* Clean Thought Content with Real-Time Auto-Scroll Engine */}
          {!isPlaceholderThought && (
            <div className="relative group/thought mt-1">
              <div
                ref={thoughtContainerRef}
                onScroll={handleThoughtScroll}
                className={`p-2.5 pb-6 bg-[#050811]/90 rounded-xl border border-white/[0.08] text-slate-300 text-[11px] font-mono leading-relaxed overflow-y-auto overflow-x-hidden pr-3 whitespace-pre-wrap break-words select-text shadow-inner transition-all duration-200 ${
                  isMaximized ? 'max-h-[480px]' : 'max-h-56'
                }`}
              >
                {thought}
                {isStreaming && (
                  <span className="inline-block w-1.5 h-3 bg-cyan-400 ml-1 rounded-xs animate-pulse align-middle" />
                )}
                <div ref={bottomSentinelRef} className="h-2 shrink-0 pointer-events-none" />
              </div>

              {/* Floating "Resume Auto-Scroll" Quick Pill */}
              {isStreaming && !autoScrollActive && (
                <button
                  type="button"
                  onClick={handleResumeAutoScroll}
                  className="absolute bottom-2.5 right-3.5 z-10 px-2.5 py-1 rounded-full bg-cyan-950/95 border border-cyan-400/60 text-[10px] font-mono font-bold text-cyan-200 shadow-[0_4px_20px_rgba(6,182,212,0.45)] flex items-center gap-1.5 cursor-pointer hover:bg-cyan-900 transition-all hover:scale-105 backdrop-blur-md animate-in fade-in zoom-in-95 duration-150"
                  title="Click to jump to the latest streaming tokens and resume auto-scroll"
                >
                  <ArrowDown size={11} className="text-cyan-300 animate-bounce" />
                  <span>Resume Auto-Scroll</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
