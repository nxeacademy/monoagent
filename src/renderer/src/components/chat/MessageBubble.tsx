import React, { useState, memo } from 'react';
import {
  Bot,
  User,
  Copy,
  Check,
  RotateCcw,
  RefreshCw,
  GitBranch,
  Pencil,
  CheckCircle2,
  Sparkles,
  Zap,
  Paperclip,
  Terminal,
  Wrench,
  ExternalLink,
  FileText,
  AlertTriangle,
  AlertCircle,
  ListChecks,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { AgentMessage, TaskStep, ToolCall, TouchedFile } from '@shared/types';
import { SPECIALIST_REGISTRY } from '@shared/specialists';
import { CLAUDE_AGENT_SKILLS, SkillId } from '@shared/skills';
import { ThinkingBlock } from './ThinkingBlock';
import { TaskPlanChecklist } from './TaskPlanChecklist';
import { MarkdownMessage } from './MarkdownMessage';
import { FilesChangedTray } from './FilesChangedTray';

interface ParsedProviderError {
  providerLabel: string;
  code?: string;
  status?: string;
  message: string;
  raw: string;
}

function parseProviderError(content: string): ParsedProviderError | null {
  if (!content) return null;
  const trimmed = content.trim();
  const match = trimmed.match(
    /^\*{0,2}(NVIDIA NIM Error|NVIDIA Agent Error|Agent Error):\*{0,2}\s*([\s\S]+)$/i
  );
  if (!match) return null;

  const providerLabel = match[1];
  const raw = match[2].trim();
  let code: string | undefined;
  let status: string | undefined;
  let message = raw;

  const httpMatch = raw.match(/HTTP\s+(\d{3})/i);
  if (httpMatch) code = httpMatch[1];

  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart));
      const errObj = parsed?.error || parsed;
      if (errObj?.code) code = String(errObj.code);
      if (errObj?.status) status = String(errObj.status);
      if (errObj?.message) message = String(errObj.message);
    } catch {
      const msgMatch = raw.match(/"message"\s*:\s*"([^"]+)"/);
      const stMatch = raw.match(/"status"\s*:\s*"([^"]+)"/);
      if (msgMatch) message = msgMatch[1];
      if (stMatch) status = stMatch[1];
    }
  }

  return { providerLabel, code, status, message, raw };
}

function formatMessageTime(ts?: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function parsePlanChecklist(content: string) {
  if (!content) return [];
  const lines = content.split('\n');
  const steps: any[] = [];
  let idx = 1;
  for (const line of lines) {
    const m = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (m) {
      steps.push({
        id: `plan_step_${idx++}`,
        title: m[2].trim(),
        specialist: 'architect',
        status: m[1].toLowerCase() === 'x' ? 'completed' : 'pending',
      });
    }
  }
  return steps;
}

interface MessageBubbleProps {
  msg: AgentMessage;
  isStreaming: boolean;
  isBusy: boolean;
  isLatest?: boolean;
  isSearchMatch?: boolean;
  isActiveSearchMatch?: boolean;
  liveThought?: string | null;
  liveToolCalls?: ToolCall[];
  liveTouchedFiles?: TouchedFile[];
  liveTaskSteps?: TaskStep[];
  onCopy: (text: string, id: string) => void;
  copiedId: string | null;
  onImageClick: (dataUrl: string) => void;
  onRollbackTurn: (hash?: string) => void;
  onEditResend: (msgId: string, newText: string) => void;
  onRegenerate: (msgId: string) => void;
  onForkHere: (msgId: string) => void;
  onQuickFollowUp?: (prompt: string) => void;
  onOpenPreview?: () => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = memo(
  ({
    msg,
    isStreaming,
    isBusy,
    isLatest = false,
    isSearchMatch = false,
    isActiveSearchMatch = false,
    liveThought,
    liveToolCalls = [],
    liveTouchedFiles = [],
    liveTaskSteps = [],
    onCopy,
    copiedId,
    onImageClick,
    onRollbackTurn,
    onEditResend,
    onRegenerate,
    onForkHere,
    onQuickFollowUp,
    onOpenPreview,
  }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [draftText, setDraftText] = useState(msg.content);
    const [showRawError, setShowRawError] = useState(false);

    const isUser = msg.role === 'user';
    const parsedError = !isUser && !isStreaming ? parseProviderError(msg.content) : null;
    const msgTime = formatMessageTime(msg.timestamp);
    const specialistDef =
      (msg.specialistRole && SPECIALIST_REGISTRY[msg.specialistRole]) ||
      SPECIALIST_REGISTRY.orchestrator;

    const displayedTouched = isStreaming ? liveTouchedFiles : msg.touchedFiles || [];
    const hasWebFiles = displayedTouched.some((f) =>
      /\.(html?|tsx|jsx|css|scss|vue|svelte)$/i.test(f.path)
    );
    const planSteps =
      isStreaming && liveTaskSteps.length > 0
        ? liveTaskSteps
        : msg.taskSteps && msg.taskSteps.length > 0
          ? msg.taskSteps
          : parsePlanChecklist(msg.content);

    const handleSaveEdit = () => {
      if (draftText.trim() && !isBusy) {
        setIsEditing(false);
        onEditResend(msg.id, draftText.trim());
      }
    };

    return (
      <div
        data-msg-id={msg.id}
        className={`group/msg flex flex-col gap-1.5 text-xs leading-relaxed w-full min-w-0 ${
          isUser ? 'items-end' : 'items-start'
        }`}
      >
        {/* Header Badge */}
        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-semibold px-1 select-none flex-wrap max-w-full">
          {isUser ? (
            <>
              <div className="opacity-0 group-hover/msg:opacity-100 flex items-center gap-1 mr-1 transition-opacity">
                {!isBusy && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftText(msg.content);
                      setIsEditing(true);
                    }}
                    className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-cyan-300 cursor-pointer"
                    title="Edit prompt & re-run from here"
                  >
                    <Pencil size={10} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onForkHere(msg.id)}
                  className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-violet-300 cursor-pointer"
                  title="Fork into new session up to this turn"
                >
                  <GitBranch size={10} />
                </button>
              </div>
              <span>You</span>
              {msgTime && (
                <span className="text-[9px] font-mono text-slate-500 font-normal">{msgTime}</span>
              )}
              <div className="w-4 h-4 rounded-full bg-cyan-600 flex items-center justify-center text-white">
                <User size={10} />
              </div>
            </>
          ) : (
            <>
              <div
                className="w-4 h-4 rounded-full flex items-center justify-center text-white shrink-0 shadow-sm"
                style={{ backgroundColor: specialistDef.color }}
              >
                <Bot size={10} />
              </div>
              <span className="text-slate-200 font-bold">{specialistDef.name}</span>

              {msg.modelId && (
                <span className="px-1.5 py-0.2 rounded-md text-[9px] font-mono bg-white/[0.05] text-slate-300 border border-white/[0.08] truncate min-w-0 max-w-[130px]" title={msg.modelId}>
                  {msg.modelId}
                </span>
              )}

              {msgTime && !isStreaming && (
                <span className="text-[9px] font-mono text-slate-500 font-normal">{msgTime}</span>
              )}

              {isStreaming && (
                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-cyan-950/80 text-cyan-300 border border-cyan-400/40 font-semibold flex items-center gap-1 shadow-[0_0_10px_rgba(6,182,212,0.3)] animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
                  NVIDIA AGENT
                </span>
              )}

              {msg.skillId && CLAUDE_AGENT_SKILLS[msg.skillId as SkillId] && (
                <span
                  className="px-1.5 py-0.2 rounded-md font-mono text-[9px] font-semibold border flex items-center gap-1"
                  style={{
                    color: CLAUDE_AGENT_SKILLS[msg.skillId as SkillId].color,
                    backgroundColor: `${CLAUDE_AGENT_SKILLS[msg.skillId as SkillId].color}18`,
                    borderColor: `${CLAUDE_AGENT_SKILLS[msg.skillId as SkillId].color}40`,
                  }}
                >
                  <Zap size={9} />
                  <span>{CLAUDE_AGENT_SKILLS[msg.skillId as SkillId].name}</span>
                </span>
              )}

              {msg.checkpointHash && (
                <button
                  type="button"
                  onClick={() => onRollbackTurn(msg.checkpointHash)}
                  className="ml-auto flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-mono text-slate-400 hover:text-amber-300 hover:bg-amber-950/40 border border-white/[0.08] hover:border-amber-500/40 transition-all cursor-pointer"
                  title="Undo changes: Rollback workspace files to checkpoint before this turn"
                >
                  <RotateCcw size={9} />
                  <span>Undo Changes</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Message Bubble */}
        <div
          className={`relative overflow-hidden p-3.5 rounded-2xl max-w-[94%] min-w-0 transition-all ${
            isUser
              ? 'bg-gradient-to-br from-cyan-600/95 via-cyan-600/90 to-sky-600/90 text-white rounded-tr-xs shadow-[0_6px_25px_rgba(6,182,212,0.22)] border border-cyan-400/40 backdrop-blur-xl'
              : parsedError
                ? 'bg-rose-950/25 text-slate-200 border border-rose-500/35 rounded-tl-xs shadow-[0_12px_36px_rgba(0,0,0,0.45)] backdrop-blur-2xl'
                : 'glass-card text-slate-200 border border-white/[0.08] rounded-tl-xs shadow-[0_12px_40px_rgba(0,0,0,0.45)] backdrop-blur-2xl'
          } ${
            isActiveSearchMatch
              ? 'ring-2 ring-amber-400/80 border-amber-400/70'
              : isSearchMatch
                ? 'ring-1 ring-amber-400/35'
                : ''
          }`}
        >
          {isStreaming && !isUser && (
            <div className="absolute top-0 inset-x-0 h-[1.5px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent animate-pulse" />
          )}
          {/* User Context File Pills */}
          {isUser && msg.contextFiles && msg.contextFiles.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-2">
              {msg.contextFiles.map((cf) => (
                <span
                  key={cf.path}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/25 border border-white/20 text-[10px] font-mono text-cyan-100"
                >
                  <Paperclip size={9} />
                  <span>{cf.name}</span>
                </span>
              ))}
            </div>
          )}

          {/* Attached Images */}
          {msg.images && msg.images.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2.5">
              {msg.images.map((img, idx) => (
                <div
                  key={idx}
                  onClick={() => onImageClick(img)}
                  className="rounded-xl overflow-hidden border border-white/[0.15] shadow-lg max-w-xs max-h-48 bg-black/40 cursor-zoom-in hover:brightness-110 hover:border-cyan-400/50 transition-all group"
                  title="Click to expand"
                >
                  <img
                    src={img}
                    alt={`attachment-${idx}`}
                    className="object-cover max-h-48 w-auto group-hover:scale-102 transition-transform"
                  />
                </div>
              ))}
            </div>
          )}

          {/* Inline Edit Mode for User Turn */}
          {isUser && isEditing ? (
            <div className="flex flex-col gap-2 min-w-[240px]">
              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSaveEdit();
                  } else if (e.key === 'Escape') {
                    setIsEditing(false);
                  }
                }}
                rows={3}
                autoFocus
                className="w-full p-2 rounded-xl bg-black/35 border border-white/25 text-xs text-white focus:outline-none resize-none"
              />
              <div className="flex justify-end gap-1.5 text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-2 py-1 rounded-lg bg-black/30 hover:bg-black/50 text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="px-2.5 py-1 rounded-lg bg-white text-cyan-900 font-bold hover:bg-cyan-100 cursor-pointer"
                >
                  Save & Re-Run
                </button>
              </div>
            </div>
          ) : isUser ? (
            <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] select-text min-w-0">{msg.content}</div>
          ) : (
            <>
              {/* Thinking & Tool Trace */}
              {isStreaming ? (
                (liveThought || liveToolCalls.length > 0) && (
                  <ThinkingBlock
                    thought={liveThought || undefined}
                    toolCalls={liveToolCalls}
                    isStreaming={true}
                    hasContent={Boolean(msg.content && msg.content.trim().length > 0)}
                  />
                )
              ) : (
                (msg.thought || (msg.toolCalls && msg.toolCalls.length > 0)) && (
                  <ThinkingBlock
                    thought={msg.thought}
                    durationSec={msg.thoughtDurationSec}
                    toolCalls={msg.toolCalls}
                    isStreaming={false}
                    hasContent={Boolean(msg.content && msg.content.trim().length > 0)}
                  />
                )
              )}

              {/* Plan Checklist if present */}
              {planSteps.length > 0 && (
                <TaskPlanChecklist steps={planSteps} rawPlanMarkdown={msg.content} />
              )}

              {/* Assistant Markdown Content or Diagnostic Error Card */}
              {parsedError ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-lg bg-rose-500/20 border border-rose-400/35 flex items-center justify-center text-rose-300 shrink-0">
                        <AlertTriangle size={13} />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-xs font-bold text-rose-200">
                          {parsedError.providerLabel}
                        </span>
                        {(parsedError.code || parsedError.status) && (
                          <span className="text-[9.5px] font-mono text-rose-300/80">
                            {[parsedError.code ? `HTTP ${parsedError.code}` : '', parsedError.status]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )}
                      </div>
                    </div>

                    {!isBusy && (
                      <button
                        type="button"
                        onClick={() => onRegenerate(msg.id)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 text-[10.5px] font-semibold transition-colors cursor-pointer"
                      >
                        <RefreshCw size={11} />
                        <span>Retry</span>
                      </button>
                    )}
                  </div>

                  <p className="text-xs text-slate-200 leading-relaxed bg-black/25 rounded-xl px-3 py-2 border border-white/[0.06]">
                    {parsedError.message}
                  </p>

                  {parsedError.raw !== parsedError.message && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowRawError((v) => !v)}
                        className="flex items-center gap-1 text-[10px] font-mono text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        {showRawError ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                        <span>{showRawError ? 'Hide raw payload' : 'Show raw payload'}</span>
                      </button>
                      {showRawError && (
                        <pre className="mt-1.5 p-2 rounded-lg bg-black/50 border border-white/[0.06] text-[10px] font-mono text-slate-400 overflow-x-auto whitespace-pre-wrap">
                          {parsedError.raw}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              ) : msg.content ? (
                <div className="relative">
                  {msg.runStatus === 'incomplete' && (
                    <div className="flex items-center gap-2 p-2.5 mb-1.5 rounded-xl bg-amber-950/30 border border-amber-500/40 text-amber-200 text-xs font-mono">
                      <AlertCircle size={13} className="text-amber-400 shrink-0" />
                      <span className="font-bold">Run incomplete — this task is NOT finished.</span>
                    </div>
                  )}
                  {msg.runStatus === 'failed' && (
                    <div className="flex items-center gap-2 p-2.5 mb-1.5 rounded-xl bg-red-950/30 border border-red-500/40 text-red-200 text-xs font-mono">
                      <AlertCircle size={13} className="text-red-400 shrink-0" />
                      <span className="font-bold">Run failed.</span>
                    </div>
                  )}
                  {msg.runStatus === 'plan_ready' && (
                    <div className="flex items-center gap-2 p-2.5 mb-1.5 rounded-xl bg-cyan-950/30 border border-cyan-500/40 text-cyan-200 text-xs font-mono">
                      <ListChecks size={13} className="text-cyan-400 shrink-0" />
                      <span className="font-bold">Plan ready — not yet implemented.</span>
                    </div>
                  )}
                  {(msg.content.trim() === 'Task completed.' || msg.content.trim() === 'Task completed') &&
                  msg.runStatus !== 'incomplete' &&
                  msg.runStatus !== 'failed' &&
                  msg.runStatus !== 'plan_ready' &&
                  (displayedTouched.length > 0 || (msg.toolCalls && msg.toolCalls.length > 0)) ? (
                    <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/30 text-emerald-200 text-xs font-mono my-1">
                      <div className="flex items-center gap-2 font-bold text-emerald-300">
                        <CheckCircle2 size={14} className="text-emerald-400" />
                        <span>Execution Verified & Complete</span>
                      </div>
                      <span className="text-slate-300 leading-relaxed">
                        All requested code files and verification steps have been processed.
                      </span>
                    </div>
                  ) : (
                    <MarkdownMessage content={msg.content} msgId={msg.id} isStreaming={isStreaming} />
                  )}
                  {isStreaming && (
                    <span className="inline-block w-1.5 h-3.5 bg-cyan-400 ml-1 rounded-xs animate-pulse align-middle shadow-[0_0_8px_rgba(6,182,212,0.8)]" />
                  )}
                </div>
              ) : isStreaming ? (
                <span className="inline-flex items-center gap-1.5 text-cyan-300 animate-pulse font-mono py-1 text-[11px]">
                  <Sparkles size={12} className="text-cyan-400 animate-spin" /> Synthesizing response...
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-slate-400 font-mono py-1 text-[11px]">
                  {msg.runStatus === 'incomplete'
                    ? '⚠ Run incomplete — not finished.'
                    : msg.runStatus === 'failed'
                      ? '✗ Run failed.'
                      : msg.runStatus === 'plan_ready'
                        ? '🧭 Plan ready — not yet implemented.'
                        : msg.toolCalls && msg.toolCalls.length > 0
                          ? '✓ All tool operations completed.'
                          : '✓ Turn completed.'}
                </span>
              )}

              {/* Per-Turn Live Active Tool Stream Strip (always visible near bottom cursor while running) */}
              {isStreaming &&
                (() => {
                  const running = liveToolCalls.filter((t) => t.status === 'running');
                  if (running.length === 0) return null;
                  const active = running[running.length - 1];
                  const target =
                    active.input?.path ||
                    active.input?.filePath ||
                    active.input?.command ||
                    active.input?.cmd ||
                    active.input?.query ||
                    '';
                  const kb = active.input?._streamingBytes
                    ? ` (${(Number(active.input._streamingBytes) / 1024).toFixed(1)} KB)`
                    : '';
                  const outTail = active.output
                    ? active.output.trim().split(/\r?\n/).slice(-4).join('\n')
                    : '';
                  return (
                    <div className="mt-2 rounded-xl bg-[#050914]/90 border border-cyan-500/35 px-2.5 py-2 font-mono text-[10.5px] flex flex-col gap-1.5 min-w-0 max-w-full overflow-hidden">
                      {/* Header row: tool name + status badge, badge never
                          collides with the command (it lives on its own row) */}
                      <div className="flex items-center justify-between gap-2 text-cyan-200 min-w-0">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping shrink-0" />
                          <span className="font-bold uppercase text-cyan-300 truncate">
                            {active.name}
                          </span>
                        </span>
                        <span className="text-[9.5px] text-amber-300 shrink-0 px-1.5 py-0.2 rounded-full bg-amber-500/10 border border-amber-400/30">
                          {running.length > 1 ? `${running.length} active` : 'live'}
                          {kb}
                        </span>
                      </div>
                      {/* Command/path as a proper mono block: wraps inside
                          the card instead of truncating mid-string */}
                      {target && (
                        <div className="px-2 py-1.5 rounded-lg bg-black/50 border border-white/[0.06] text-[10.5px] text-slate-200 whitespace-pre-wrap break-all leading-relaxed max-h-24 overflow-y-auto">
                          {String(target)}
                        </div>
                      )}
                      {outTail && (
                        <pre className="p-1.5 rounded-lg bg-black/50 border border-white/[0.06] text-[10px] text-emerald-300/90 whitespace-pre-wrap break-all max-h-20 overflow-y-auto">
                          {outTail}
                        </pre>
                      )}
                    </div>
                  );
                })()}

              {/* Per-Turn Files Changed Interactive Strip */}
              <FilesChangedTray
                files={displayedTouched}
                checkpointHash={msg.checkpointHash}
                onUndoTurn={onRollbackTurn}
              />

              {/* Assistant Subtle Turn Action Bar */}
              {!isStreaming && msg.role === 'assistant' && (
                <div className="mt-2 pt-1.5 border-t border-white/[0.05] flex items-center gap-2 opacity-0 group-hover/msg:opacity-100 transition-opacity text-[10px] font-mono text-slate-500">
                  <button
                    type="button"
                    onClick={() => onCopy(msg.content, msg.id)}
                    className="flex items-center gap-1 hover:text-cyan-300 cursor-pointer"
                    title="Copy response"
                  >
                    {copiedId === msg.id ? (
                      <Check size={10} className="text-emerald-400" />
                    ) : (
                      <Copy size={10} />
                    )}
                    <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                  </button>
                  {!isBusy && (
                    <button
                      type="button"
                      onClick={() => onRegenerate(msg.id)}
                      className="flex items-center gap-1 hover:text-cyan-300 cursor-pointer"
                      title="Regenerate this response"
                    >
                      <RefreshCw size={10} />
                      <span>Regenerate</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onForkHere(msg.id)}
                    className="flex items-center gap-1 hover:text-violet-300 cursor-pointer"
                    title="Fork session from this response"
                  >
                    <GitBranch size={10} />
                    <span>Fork</span>
                  </button>
                </div>
              )}

              {/* Suggested Next-Step Action Pills on Latest Completed Turn */}
              {isLatest && !isStreaming && !isBusy && msg.role === 'assistant' && onQuickFollowUp && (
                <div className="mt-2 pt-2 border-t border-white/[0.06] flex flex-wrap items-center gap-1.5">
                  <span className="text-[9.5px] font-mono text-slate-500 uppercase tracking-wider mr-0.5">
                    Next
                  </span>
                  {hasWebFiles && onOpenPreview && (
                    <button
                      type="button"
                      onClick={onOpenPreview}
                      className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 text-[10px] font-mono transition-colors cursor-pointer"
                    >
                      <ExternalLink size={9.5} />
                      <span>Live Preview</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onQuickFollowUp('Run the project build / tests and fix any errors.')
                    }
                    className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.04] hover:bg-emerald-500/15 border border-white/[0.1] hover:border-emerald-400/35 text-slate-300 hover:text-emerald-200 text-[10px] font-mono transition-colors cursor-pointer"
                  >
                    <Terminal size={9.5} />
                    <span>Run Tests</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onQuickFollowUp(
                        'Audit recent changes for bugs, edge cases, or missing error handling and fix them.'
                      )
                    }
                    className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.04] hover:bg-amber-500/15 border border-white/[0.1] hover:border-amber-400/35 text-slate-300 hover:text-amber-200 text-[10px] font-mono transition-colors cursor-pointer"
                  >
                    <Wrench size={9.5} />
                    <span>Audit & Fix</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onQuickFollowUp('Give a crisp summary of all modified files and how to verify.')
                    }
                    className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.04] hover:bg-violet-500/15 border border-white/[0.1] hover:border-violet-400/35 text-slate-300 hover:text-violet-200 text-[10px] font-mono transition-colors cursor-pointer"
                  >
                    <FileText size={9.5} />
                    <span>Summarize</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }
);
