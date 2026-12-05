import React, { useState, useRef, useEffect } from 'react';
import { History, Plus, Trash2, MessageSquare, Search, X, Download } from 'lucide-react';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';

function exportMessagesToMarkdown(
  title: string,
  msgs: Array<{ role: string; content: string; model?: string; timestamp?: number }>
) {
  if (!msgs || msgs.length === 0) return;
  const header = `# ${title || 'MonoAgent Conversation'}\n\nExported: ${new Date().toLocaleString()}\n\n---\n\n`;
  const body = msgs
    .map((m) => {
      const who = m.role === 'user' ? 'User' : `MonoAgent${m.model ? ` (${m.model})` : ''}`;
      const when = m.timestamp ? ` — ${new Date(m.timestamp).toLocaleTimeString()}` : '';
      return `## ${who}${when}\n\n${m.content || ''}\n`;
    })
    .join('\n---\n\n');
  const blob = new Blob([header + body], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeSlug = (title || 'monoagent-chat')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  a.href = url;
  a.download = `${safeSlug || 'monoagent-chat'}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export const SessionSwitcherPopover: React.FC = () => {
  const { sessions, sessionId, createNewSession, switchSession, deleteSession } = useAgentStore();
  const { activeProject } = useWorkspaceStore();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  const filtered = sessions.filter((s) =>
    !query.trim() || s.title.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className="relative select-none" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className={`p-1.5 rounded-lg border transition-colors cursor-pointer flex items-center gap-1 text-[11px] font-mono ${
          isOpen
            ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
            : 'bg-[#101728]/80 hover:bg-[#152038] border-white/[0.08] text-slate-400 hover:text-slate-200'
        }`}
        title={`Chat History (${sessions.length} saved sessions)`}
      >
        <History size={13} />
        {sessions.length > 0 && (
          <span className="text-[9px] px-1 rounded bg-white/[0.08] text-slate-300 font-bold">
            {sessions.length}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-2 w-80 rounded-2xl bg-[#090f1d]/98 border border-white/[0.12] shadow-[0_24px_60px_rgba(0,0,0,0.85)] backdrop-blur-2xl z-50 animate-in fade-in zoom-in-95 duration-150 flex flex-col overflow-hidden text-xs">
          <div className="p-2.5 border-b border-white/[0.08] bg-[#0c1426]/80 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                <MessageSquare size={12} className="text-cyan-400" />
                Workspace Sessions
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const state = useAgentStore.getState();
                    const activeSession = sessions.find((s) => s.id === sessionId);
                    exportMessagesToMarkdown(
                      activeSession?.title || 'Current MonoAgent Chat',
                      state.messages
                    );
                  }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-slate-300 hover:text-cyan-200 text-[10px] font-mono cursor-pointer transition-colors"
                  title="Export active conversation as Markdown (.md)"
                >
                  <Download size={10} />
                  <span>.md</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    createNewSession(activeProject?.path);
                    setIsOpen(false);
                  }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-[10px] font-mono font-semibold cursor-pointer"
                >
                  <Plus size={11} />
                  <span>New Chat</span>
                </button>
              </div>
            </div>

            <div className="relative flex items-center">
              <Search size={12} className="absolute left-2.5 text-slate-500 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search past chats..."
                className="w-full pl-7 pr-6 py-1 rounded-lg bg-black/40 border border-white/[0.08] text-[11px] font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-400/50"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 text-slate-400 hover:text-slate-200"
                >
                  <X size={11} />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 flex flex-col gap-1">
            {filtered.length === 0 ? (
              <div className="py-6 text-center text-slate-500 text-[11px] font-mono">
                {sessions.length === 0
                  ? 'No saved sessions in this workspace yet.'
                  : 'No sessions match search.'}
              </div>
            ) : (
              filtered.map((s) => {
                const isActive = s.id === sessionId;
                return (
                  <div
                    key={s.id}
                    onClick={() => {
                      switchSession(s.id);
                      setIsOpen(false);
                    }}
                    className={`group flex items-center justify-between gap-2 p-2 rounded-xl cursor-pointer transition-all border ${
                      isActive
                        ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-100'
                        : 'hover:bg-white/[0.05] border-transparent text-slate-300'
                    }`}
                  >
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-medium text-xs truncate">{s.title}</span>
                      <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500 mt-0.5">
                        <span className="text-emerald-400">NVIDIA</span>
                        <span>•</span>
                        <span>{s.messages?.length || 0} msgs</span>
                        <span>•</span>
                        <span>{formatRelativeTime(s.updatedAt)}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteSession(s.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 transition-all cursor-pointer"
                      title="Delete session"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
