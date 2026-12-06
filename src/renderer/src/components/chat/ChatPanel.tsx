import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Search,
  X,
  Square,
  Loader2,
  UploadCloud,
  Sparkles,
} from 'lucide-react';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { ChatHeader } from './ChatHeader';
import { LiveTodoPanel } from './LiveTodoPanel';
import { ChatEmptyState } from './ChatEmptyState';
import { MessageBubble } from './MessageBubble';
import { ChatComposer } from './ChatComposer';
import { sound } from '../../utils/audioFeedback';

export const ChatPanel: React.FC = () => {
  const {
    messages,
    isRunning,
    currentThought,
    currentToolCalls,
    activeTurnTouchedFiles,
    currentTaskSteps,
    runBudget,
    lastKeyRotation,
    interruptedRun,
    resumeInterruptedRun,
    dismissInterruptedRun,
    queuedPrompts,
    abortPrompt,
    editAndResend,
    regenerateFrom,
    forkFromMessage,
    addContextFile,
    sendPrompt,
  } = useAgentStore();

  const { activeProject, setLayoutMode, setBottomPanelTab, chatDock } = useWorkspaceStore();

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [externalDraft, setExternalDraft] = useState<string | undefined>(undefined);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [runElapsedSec, setRunElapsedSec] = useState(0);

  const chatRootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);

  // --- Scroll manager (glitch fix) -------------------------------------------
  // followRef is the single source of truth: streaming auto-scrolls ONLY while
  // the user is at/near the bottom. Any upward wheel/key intent flips follow
  // off IMMEDIATELY (before the next stream chunk can yank the view back).
  const followRef = useRef(true);
  const rafScrollRef = useRef<number | null>(null);
  const [hasUnseen, setHasUnseen] = useState(false);
  const lastSeenSigRef = useRef('');
  // Windowing for long sessions: render at most `visibleCount` messages.
  const [visibleCount, setVisibleCount] = useState(150);
  const prevScrollHeightRef = useRef(0);

  useEffect(() => {
    if (!isRunning) {
      setRunElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      setRunElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  const matchedMsgIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return messages
      .filter(
        (m) =>
          (m.content || '').toLowerCase().includes(q) ||
          (m.thought || '').toLowerCase().includes(q)
      )
      .map((m) => m.id);
  }, [messages, searchQuery]);

  const activeSearchMsgId =
    matchedMsgIds.length > 0 ? matchedMsgIds[searchCursor % matchedMsgIds.length] : null;

  useEffect(() => {
    if (!activeSearchMsgId || !scrollAreaRef.current) return;
    const el = scrollAreaRef.current.querySelector(`[data-msg-id="${activeSearchMsgId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeSearchMsgId]);

  // Ctrl+F toggles in-chat search when focus is inside ChatPanel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') {
        if (chatRootRef.current?.contains(document.activeElement)) {
          e.preventDefault();
          setIsSearchOpen(true);
          setTimeout(() => searchInputRef.current?.focus(), 30);
        }
      } else if (e.key === 'Escape' && isSearchOpen) {
        setIsSearchOpen(false);
        setSearchQuery('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSearchOpen]);

  // Close image lightbox on Esc
  useEffect(() => {
    if (!lightboxImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImage]);

  // Auto-follow: coalesced through a single rAF; runs ONLY in follow mode.
  useEffect(() => {
    const sig = `${messages.length}:${messages[messages.length - 1]?.content?.length || 0}:${currentToolCalls.length}:${currentThought?.length || 0}`;
    if (sig !== lastSeenSigRef.current) {
      if (!followRef.current && lastSeenSigRef.current !== '') setHasUnseen(true);
      lastSeenSigRef.current = sig;
    }
    if (!followRef.current) return;
    if (rafScrollRef.current) return;
    rafScrollRef.current = requestAnimationFrame(() => {
      rafScrollRef.current = null;
      const el = scrollAreaRef.current;
      if (el && followRef.current) el.scrollTop = el.scrollHeight;
    });
  }, [messages, currentThought, currentToolCalls]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    const distFromBottom = target.scrollHeight - target.scrollTop - target.clientHeight;
    if (distFromBottom <= 96) {
      followRef.current = true;
      setHasUnseen(false);
      setShowScrollBottom(false);
    } else {
      followRef.current = false;
      setShowScrollBottom(true);
    }
  };

  // Upward user intent disengages follow instantly — the core anti-hijack rule.
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY < 0) {
      followRef.current = false;
      setShowScrollBottom(true);
    }
  };

  const handleScrollKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (['PageUp', 'ArrowUp', 'Home'].includes(e.key)) {
      followRef.current = false;
      setShowScrollBottom(true);
    }
  };

  const scrollToBottom = useCallback(() => {
    followRef.current = true;
    setHasUnseen(false);
    setShowScrollBottom(false);
    if (scrollAreaRef.current) {
      scrollAreaRef.current.scrollTop = scrollAreaRef.current.scrollHeight;
    }
  }, []);

  // Preserve scroll position when older messages are windowed in.
  useEffect(() => {
    const el = scrollAreaRef.current;
    if (el && prevScrollHeightRef.current > 0) {
      el.scrollTop += el.scrollHeight - prevScrollHeightRef.current;
      prevScrollHeightRef.current = 0;
    }
  }, [visibleCount]);

  const handleCopy = useCallback((text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }, []);

  const handleRollbackTurn = useCallback(
    async (hash?: string) => {
      const projPath = activeProject?.path;
      if (!projPath) return;
      try {
        const ok = await window.monoagent.git.rollbackCheckpoint(projPath, hash);
        if (ok) {
          await useWorkspaceStore.getState().refreshFileTree();
          sound.playSuccess();
          // Combined rewind (#5): the conversation is rewound together
          // with the code — the turn that owned this checkpoint (and
          // everything after it) is removed from the session.
          const rewound = hash ? useAgentStore.getState().rewindToCheckpoint(hash) : false;
          useAgentStore.getState().addMessage({
            id: `msg_rollback_${Date.now()}`,
            sessionId: useAgentStore.getState().sessionId,
            role: 'system',
            content: rewound
              ? '↩️ **Rewound to the pre-turn checkpoint:** workspace files were restored and the conversation was rewound with them — that turn and everything after it were removed.'
              : '↩️ **Workspace Rolled Back Successfully:** All files touched during that turn have been restored cleanly to the pre-turn checkpoint.',
            timestamp: Date.now(),
          });
        }
      } catch (err) {
        console.error('Rollback failed:', err);
      }
    },
    [activeProject?.path]
  );

  const handleEditResend = useCallback(
    (msgId: string, newText: string) => {
      const projPath = activeProject?.path || '';
      editAndResend(projPath, msgId, newText);
    },
    [activeProject?.path, editAndResend]
  );

  const handleRegenerate = useCallback(
    (msgId: string) => {
      const projPath = activeProject?.path || '';
      regenerateFrom(projPath, msgId);
    },
    [activeProject?.path, regenerateFrom]
  );

  const handleForkHere = useCallback(
    (msgId: string) => {
      forkFromMessage(msgId);
      sound.playClick();
    },
    [forkFromMessage]
  );

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    if (e.dataTransfer?.types?.includes('Files')) {
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    if (!e.dataTransfer.files) return;
    for (let i = 0; i < e.dataTransfer.files.length; i++) {
      const file = e.dataTransfer.files[i];
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const dataUrl = ev.target?.result as string;
          if (dataUrl) {
            window.dispatchEvent(
              new CustomEvent('monoagent:attach-snapshot', {
                detail: { name: file.name || 'dropped-image.png', dataUrl },
              })
            );
          }
        };
        reader.readAsDataURL(file);
      } else {
        const filePath = (file as any).path || file.name;
        addContextFile({ path: filePath, name: file.name });
      }
    }
  };

  const handleQuickFollowUp = useCallback(
    (prompt: string) => sendPrompt(activeProject?.path || '', prompt),
    [sendPrompt, activeProject?.path]
  );

  const handleOpenPreview = useCallback(() => {
    setBottomPanelTab('preview');
    setLayoutMode('preview');
  }, [setBottomPanelTab, setLayoutMode]);

  const activeRunningTool =
    currentToolCalls.find((t) => t.status === 'running') ||
    currentToolCalls[currentToolCalls.length - 1];

  // Windowed rendering for long sessions (search always sees everything).
  const searching = searchQuery.trim().length > 0;
  const windowedMessages = searching ? messages : messages.slice(-visibleCount);
  const hiddenCount = messages.length - windowedMessages.length;
  const windowStartIndex = messages.length - windowedMessages.length;

  return (
    <div
      ref={chatRootRef}
      tabIndex={-1}
      onDragEnter={handleDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={handleDragLeave}
      onDrop={handleDropFiles}
      className={`flex flex-col h-full min-w-0 overflow-hidden bg-[#070b14] relative focus:outline-none ${
        chatDock === 'bottom' ? 'border-t border-cyan-400/25' : 'border-l border-[#1e293b]'
      }`}
    >
      {/* Drag & Drop File / Image Overlay */}
      {isDragOver && (
        <div className="absolute inset-3 z-50 rounded-2xl border-2 border-dashed border-cyan-400/70 bg-[#070d1b]/90 backdrop-blur-xl flex flex-col items-center justify-center gap-2 pointer-events-none animate-in fade-in duration-150">
          <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shadow-[0_0_24px_rgba(6,182,212,0.3)]">
            <UploadCloud size={22} />
          </div>
          <p className="text-xs font-semibold text-cyan-200">Drop files or images to attach</p>
          <p className="text-[10.5px] font-mono text-slate-400">
            Code files pin to context · Images attach visually
          </p>
        </div>
      )}

      {/* Header + Engine Mode Switcher */}
      <ChatHeader
        isSearchOpen={isSearchOpen}
        onToggleSearch={() => {
          const next = !isSearchOpen;
          setIsSearchOpen(next);
          if (next) {
            setTimeout(() => searchInputRef.current?.focus(), 30);
          } else {
            setSearchQuery('');
          }
        }}
      />

      {/* Crash-safe resume banner (#13) */}
      {interruptedRun && (
        <div className="relative px-3 py-2 border-b border-amber-400/30 bg-amber-500/10 flex items-center justify-between gap-2 z-20">
          <span className="text-[11px] text-amber-200 truncate">
            ⚠ The previous run was interrupted (the app closed mid-task): “{interruptedRun.prompt.slice(0, 80)}”
          </span>
          <span className="flex gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => resumeInterruptedRun()}
              className="px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/40 text-amber-100 text-[10px] cursor-pointer"
            >
              Resume
            </button>
            <button
              type="button"
              onClick={() => dismissInterruptedRun()}
              className="px-2 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.09] border border-white/15 text-slate-300 text-[10px] cursor-pointer"
            >
              Dismiss
            </button>
          </span>
        </div>
      )}

      {/* Live Todo Panel — pinned in the fixed header area (never scrolls) */}
      <LiveTodoPanel />

      {/* Live Execution Telemetry Strip — two-line grouped layout: primary
          row = agent/tool summary + elapsed + Stop; secondary row = turn /
          context / elapsed metadata as small muted chips that wrap. The old
          single crammed line clipped at chat-panel width. */}
      {isRunning && (
        <div className="relative px-3 py-2 border-b border-cyan-500/25 bg-[#081020]/95 flex flex-col gap-1.5 text-[10.5px] font-mono z-20 min-w-0">
          <div className="absolute top-0 inset-x-0 h-[1.5px] bg-gradient-to-r from-cyan-500/0 via-cyan-400 to-violet-500/0 animate-pulse" />
          <div className="flex items-center gap-2 min-w-0">
            <Loader2 size={11} className="text-cyan-400 animate-spin shrink-0" />
            <span className="text-cyan-200 font-semibold shrink-0">
              NVIDIA
            </span>
            <span className="text-slate-400 truncate min-w-0 flex-1">
              {activeRunningTool
                ? `${activeRunningTool.name} (${currentToolCalls.length} tool${currentToolCalls.length === 1 ? '' : 's'})`
                : currentThought
                  ? 'Reasoning…'
                  : 'Generating…'}
            </span>
            <button
              type="button"
              onClick={abortPrompt}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 text-[9.5px] cursor-pointer transition-colors shrink-0"
              title="Stop active run (Esc)"
            >
              <Square size={8} />
              <span>Stop</span>
            </button>
          </div>
          <div className="flex items-center flex-wrap gap-1.5 min-w-0">
            {runBudget && (
              <>
                <span className="px-1.5 py-0.2 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 text-[9px]" title="Current turn of the run budget">
                  turn {runBudget.turn}/{runBudget.maxTurns}
                </span>
                <span className="px-1.5 py-0.2 rounded bg-white/[0.04] border border-white/[0.1] text-slate-400 text-[9px]" title="Estimated context size">
                  ~{Math.round(runBudget.estContextTokens / 100) / 10}k ctx
                </span>
                {runBudget.compacted && (
                  <span className="px-1.5 py-0.2 rounded bg-violet-500/15 border border-violet-400/30 text-violet-200 text-[9px]">
                    compacted
                  </span>
                )}
              </>
            )}
            <span className="px-1.5 py-0.2 rounded bg-white/[0.04] border border-white/[0.1] text-cyan-300 text-[9px] tabular-nums" title="Elapsed run time">
              {runElapsedSec}s
            </span>
            {lastKeyRotation && (
              <span className="px-1.5 py-0.2 rounded bg-amber-500/20 border border-amber-400/35 text-amber-200 text-[9px] max-w-full truncate" title={`NVIDIA key rotated: ${lastKeyRotation.reason}`}>
                key rotated · {lastKeyRotation.reason}
              </span>
            )}
            {queuedPrompts.length > 0 && (
              <span className="px-1.5 py-0.2 rounded bg-violet-500/20 border border-violet-400/35 text-violet-200 text-[9px]">
                +{queuedPrompts.length} queued
              </span>
            )}
          </div>
        </div>
      )}

      {/* In-Chat Search Bar (Ctrl+F) */}
      {isSearchOpen && (
        <div className="px-3 py-1.5 border-b border-white/[0.08] bg-[#0a101f]/95 backdrop-blur-md flex items-center gap-2 z-20">
          <Search size={12} className="text-cyan-400 shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matchedMsgIds.length > 0) {
                e.preventDefault();
                setSearchCursor((prev) =>
                  e.shiftKey
                    ? (prev - 1 + matchedMsgIds.length) % matchedMsgIds.length
                    : (prev + 1) % matchedMsgIds.length
                );
              }
            }}
            placeholder="Find in conversation..."
            className="flex-1 bg-transparent text-[11px] font-mono text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          {searchQuery.trim() && (
            <span className="text-[10px] font-mono text-slate-400 shrink-0">
              {matchedMsgIds.length > 0
                ? `${(searchCursor % matchedMsgIds.length) + 1}/${matchedMsgIds.length}`
                : '0 matches'}
            </span>
          )}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={matchedMsgIds.length === 0}
              onClick={() =>
                setSearchCursor((prev) => (prev - 1 + matchedMsgIds.length) % matchedMsgIds.length)
              }
              className="p-1 rounded hover:bg-white/[0.08] disabled:opacity-30 text-slate-400 hover:text-cyan-300 cursor-pointer"
              title="Previous match (Shift+Enter)"
            >
              <ChevronUp size={12} />
            </button>
            <button
              type="button"
              disabled={matchedMsgIds.length === 0}
              onClick={() => setSearchCursor((prev) => (prev + 1) % matchedMsgIds.length)}
              className="p-1 rounded hover:bg-white/[0.08] disabled:opacity-30 text-slate-400 hover:text-cyan-300 cursor-pointer"
              title="Next match (Enter)"
            >
              <ChevronDown size={12} />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSearchOpen(false);
                setSearchQuery('');
              }}
              className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-rose-300 cursor-pointer"
              title="Close Search (Esc)"
            >
              <X size={12} />
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Conversation Area — the ONLY scroller in the panel */}
      <div
        ref={scrollAreaRef}
        onScroll={handleScroll}
        onWheel={handleWheel}
        onKeyDown={handleScrollKeys}
        tabIndex={0}
        data-chat-scroller
        className="flex-1 overflow-y-auto overflow-x-hidden px-3.5 py-4 flex flex-col gap-4 relative focus:outline-none min-w-0"
      >
        {messages.length === 0 ? (
          <ChatEmptyState onSelectPrompt={(p) => setExternalDraft(p)} />
        ) : (
          <>
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  prevScrollHeightRef.current = scrollAreaRef.current?.scrollHeight || 0;
                  setVisibleCount((c) => c + 150);
                }}
                className="self-center px-3 py-1 rounded-full bg-white/[0.04] hover:bg-cyan-500/15 border border-white/[0.1] hover:border-cyan-400/40 text-slate-300 hover:text-cyan-200 text-[10.5px] font-mono cursor-pointer transition-colors"
              >
                ↑ Show earlier messages ({hiddenCount} more)
              </button>
            )}
            {windowedMessages.map((msg, wIndex) => {
              const index = windowStartIndex + wIndex;
              const isStreaming =
                isRunning && msg.role !== 'user' && index === messages.length - 1;
              return (
                <MessageBubble
                  key={msg.id}
                  msg={msg}
                  isStreaming={isStreaming}
                  isBusy={isRunning}
                  isLatest={index === messages.length - 1}
                  isSearchMatch={Boolean(searchQuery.trim() && matchedMsgIds.includes(msg.id))}
                  isActiveSearchMatch={activeSearchMsgId === msg.id}
                  liveThought={isStreaming ? currentThought : undefined}
                  liveToolCalls={isStreaming ? currentToolCalls : undefined}
                  liveTouchedFiles={isStreaming ? activeTurnTouchedFiles : undefined}
                  liveTaskSteps={isStreaming ? currentTaskSteps : undefined}
                  onCopy={handleCopy}
                  copiedId={copiedId}
                  onImageClick={setLightboxImage}
                  onRollbackTurn={handleRollbackTurn}
                  onEditResend={handleEditResend}
                  onRegenerate={handleRegenerate}
                  onForkHere={handleForkHere}
                  onQuickFollowUp={handleQuickFollowUp}
                  onOpenPreview={handleOpenPreview}
                />
              );
            })}
          </>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Floating Scroll-to-Bottom Pill tucked cleanly on bottom-right corner without overlapping bubbles */}
      {showScrollBottom && (
        <div className="relative h-0 z-30 flex justify-end pr-4 pointer-events-none">
          <button
            type="button"
            onClick={scrollToBottom}
            className="pointer-events-auto -translate-y-9 flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0c162b]/95 hover:bg-cyan-600 text-cyan-200 hover:text-white shadow-xl shadow-black/60 border border-cyan-400/45 text-[10.5px] font-mono font-semibold backdrop-blur-xl transition-all cursor-pointer"
          >
            {isRunning && <Sparkles size={10} className="text-cyan-300 animate-pulse" />}
            <span>{hasUnseen ? 'New activity' : 'Scroll to bottom'}</span>
            <ChevronDown size={12} />
          </button>
        </div>
      )}

      {/* Always-Responsive Prompt Composer */}
      <ChatComposer
        externalDraft={externalDraft}
        onConsumeExternalDraft={() => setExternalDraft(undefined)}
        onSubmitted={scrollToBottom}
      />

      {/* Full-Screen Image Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-6 animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-5xl max-h-[90vh] flex flex-col items-center"
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute -top-10 right-0 p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 transition-colors cursor-pointer border border-white/20 shadow-lg"
              title="Close (Esc)"
            >
              <X size={18} />
            </button>
            <img
              src={lightboxImage}
              alt="Enlarged view"
              className="max-h-[85vh] max-w-full rounded-xl border border-white/15 shadow-2xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
