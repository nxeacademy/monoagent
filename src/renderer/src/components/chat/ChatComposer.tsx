import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Square,
  Sparkles,
  Paperclip,
  Image as ImageIcon,
  X,
  Mic,
  ListPlus,
  Clock,
  Files,
  Check,
  Slash,
  AtSign,
} from 'lucide-react';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useTerminalStore } from '../../store/terminalStore';
import { SlashCommandMenu, filterSlashCommands } from './SlashCommandMenu';
import { MentionMenu } from './MentionMenu';
import { TokenUsageMeter } from './TokenUsageMeter';
import { QuickPromptsBar } from './QuickPromptsBar';
import { sound } from '../../utils/audioFeedback';

interface ChatComposerProps {
  externalDraft?: string;
  onConsumeExternalDraft?: () => void;
  onSubmitted?: () => void;
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  externalDraft,
  onConsumeExternalDraft,
  onSubmitted,
}) => {
  const {
    messages,
    isRunning,
    tokensUsed,
    contextFiles,
    addContextFile,
    removeContextFile,
    clearContextFiles,
    queuedPrompts,
    removeQueuedPrompt,
    sendPrompt,
    abortPrompt,
    setActiveSpecialist,
    agentMode,
    setAgentMode,
    createNewSession,
  } = useAgentStore();

  const {
    activeProject,
    activeFilePath,
    openFiles,
    setLayoutMode,
    setBottomPanelTab,
    refreshFileTree,
  } = useWorkspaceStore();

  const [inputText, setInputText] = useState('');
  const [slashMenuFilter, setSlashMenuFilter] = useState<string | null>(null);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const [mentionFilter, setMentionFilter] = useState<string | null>(null);
  const [showPromptsTray, setShowPromptsTray] = useState(false);
  const [showOpenTabsMenu, setShowOpenTabsMenu] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [attachedImages, setAttachedImages] = useState<
    { id: string; name: string; dataUrl: string; size: string }[]
  >([]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (externalDraft) {
      setInputText(externalDraft);
      onConsumeExternalDraft?.();
      setTimeout(() => textareaRef.current?.focus(), 40);
    }
  }, [externalDraft, onConsumeExternalDraft]);

  useEffect(() => {
    const handleAttachSnapshot = (e: any) => {
      const detail = e.detail;
      if (detail?.dataUrl) {
        setAttachedImages((prev) => [
          ...prev,
          {
            id: `snap_${Date.now()}`,
            name: detail.name || 'preview-snapshot.png',
            dataUrl: detail.dataUrl,
            size: 'HD Viewport',
          },
        ]);
        if (detail.prompt) setInputText(detail.prompt);
        setTimeout(() => textareaRef.current?.focus(), 50);
      }
    };
    window.addEventListener('monoagent:attach-snapshot', handleAttachSnapshot);
    return () => window.removeEventListener('monoagent:attach-snapshot', handleAttachSnapshot);
  }, []);

  // JOIN Chat (top bar) → focus the composer.
  useEffect(() => {
    const focusComposer = () => setTimeout(() => textareaRef.current?.focus(), 30);
    window.addEventListener('monoagent:focus-composer', focusComposer);
    return () => window.removeEventListener('monoagent:focus-composer', focusComposer);
  }, []);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(Math.max(textareaRef.current.scrollHeight, 38), 180)}px`;
    }
  }, [inputText]);

  const toggleVoiceInput = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';
      recognition.onresult = (e: any) => {
        let transcript = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          transcript += e.results[i][0].transcript;
        }
        setInputText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
      recognition.start();
      recognitionRef.current = recognition;
      setIsListening(true);
      sound.playClick();
    } catch {
      setIsListening(false);
    }
  };

  const processImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (dataUrl) {
        setAttachedImages((prev) => [
          ...prev,
          {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name || 'image.png',
            dataUrl,
            size: `${Math.round(file.size / 1024)} KB`,
          },
        ]);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setInputText(val);
    setHistoryCursor(-1);

    if (val.startsWith('/')) {
      const parts = val.split(' ');
      if (parts.length === 1) {
        setSlashMenuFilter(parts[0]);
        setSlashSelectedIndex(0);
        setMentionFilter(null);
        return;
      }
    }
    setSlashMenuFilter(null);

    const atMatch = val.match(/@(\w*)$/);
    setMentionFilter(atMatch ? atMatch[0] : null);
  };

  const resolveProjectPath = async (): Promise<string> => {
    let projectPath = activeProject?.path || '';
    if (!projectPath && window.monoagent.fs?.getWorkspaceRoot) {
      try {
        const backendRoot = await window.monoagent.fs.getWorkspaceRoot();
        if (backendRoot) {
          projectPath = backendRoot;
          useWorkspaceStore.getState().setActiveProject({
            id: 'ws_root',
            name: backendRoot.split(/[/\\]/).pop() || 'Workspace',
            path: backendRoot,
            lastOpenedAt: Date.now(),
            createdAt: Date.now(),
          });
        }
      } catch {}
    }
    return projectPath;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputText.trim() && attachedImages.length === 0) return;

    const projectPath = await resolveProjectPath();
    const imgUrls = attachedImages.map((i) => i.dataUrl);
    const textToSend = inputText.trim() || 'Please analyze this attached image.';

    // UI-level local slash commands
    if (textToSend === '/clear') {
      createNewSession(projectPath);
      setInputText('');
      setSlashMenuFilter(null);
      return;
    }

    if (textToSend === '/plan') {
      try {
        const current = await (window as any).monoagent.features.planGetState();
        const next = await (window as any).monoagent.features.planSetMode(!current.planMode);
        useAgentStore.getState().addMessage({
          id: `msg_plan_${Date.now()}`,
          sessionId: useAgentStore.getState().sessionId,
          role: 'system',
          content: next
            ? '🧭 **Plan Mode ON:** the agent will explore read-only and produce a plan + todo list. Run `/plan` again to turn it off.'
            : '✅ **Plan Mode OFF:** the agent can edit files again.',
          timestamp: Date.now(),
        });
      } catch (e: any) {
        useAgentStore.getState().addMessage({
          id: `msg_plan_${Date.now()}`,
          sessionId: useAgentStore.getState().sessionId,
          role: 'system',
          content: `⚠️ Plan Mode toggle failed: ${e?.message || String(e)}`,
          timestamp: Date.now(),
        });
      }
      setInputText('');
      setSlashMenuFilter(null);
      return;
    }

    if (textToSend === '/spec') {
      useWorkspaceStore.getState().setActiveSidebarTab('command');
      useAgentStore.getState().addMessage({
        id: `msg_spec_${Date.now()}`,
        sessionId: useAgentStore.getState().sessionId,
        role: 'system',
        content: '📐 **Spec Mode:** opened the Agent Command Center → Spec tab. Write requirements there, then approve each stage (requirements → design → tasks) before implementation.',
        timestamp: Date.now(),
      });
      setInputText('');
      setSlashMenuFilter(null);
      return;
    }

    if (textToSend.startsWith('/checkpoint')) {
      if (projectPath && window.monoagent.git?.createCheckpoint) {
        const desc = textToSend.replace(/^\/checkpoint\s*/i, '').trim() || 'Manual Checkpoint';
        const hash = await window.monoagent.git.createCheckpoint(projectPath, desc);
        useAgentStore.getState().addMessage({
          id: `msg_cp_${Date.now()}`,
          sessionId: useAgentStore.getState().sessionId,
          role: 'system',
          content: hash
            ? `📌 **Git Checkpoint Created:** Commit \`${hash.slice(0, 7)}\` saved cleanly.`
            : '⚠️ **Checkpoint Skipped:** Open folder is not an initialized Git repository.',
          timestamp: Date.now(),
        });
        sound.playSuccess();
      }
      setInputText('');
      setSlashMenuFilter(null);
      return;
    }

    if (textToSend === '/diff') {
      setLayoutMode('diff');
      setInputText('');
      setSlashMenuFilter(null);
      return;
    }

    if (textToSend.startsWith('/browser') || textToSend.startsWith('/preview')) {
      const parts = textToSend.split(/\s+/);
      const targetUrl = parts[1] || 'http://127.0.0.1:3000';
      useTerminalStore.getState().setPreviewUrl(targetUrl);
      setLayoutMode('preview');
      setBottomPanelTab('preview');
      useAgentStore.getState().addMessage({
        id: `msg_browser_${Date.now()}`,
        sessionId: useAgentStore.getState().sessionId,
        role: 'system',
        content: `🌐 **Live Preview Opened:** Navigated viewport to \`${targetUrl}\`.`,
        timestamp: Date.now(),
      });
      setInputText('');
      setSlashMenuFilter(null);
      return;
    }

    if (textToSend.startsWith('/screenshot') || textToSend.startsWith('/snap')) {
      window.monoagent.preview?.capturePage?.().then((dataUrl: string) => {
        if (dataUrl) {
          setAttachedImages((prev) => [
            ...prev,
            { id: `snap_${Date.now()}`, name: 'browser-preview.png', dataUrl, size: 'HD Viewport' },
          ]);
          setInputText('Inspect this browser preview snapshot for visual or layout issues.');
        }
      });
      setInputText('');
      setSlashMenuFilter(null);
      return;
    }

    // Custom commands (feature 6): /.monoagent/commands/<name>.md templates with $ARGUMENTS.
    let commandText = textToSend;
    const cmdMatch = textToSend.match(/^\/([a-z0-9-_]+)\s*([\s\S]*)$/i);
    const builtinCmds = ['clear', 'checkpoint', 'diff', 'browser', 'preview', 'screenshot', 'snap', 'plan', 'spec'];
    if (cmdMatch && !builtinCmds.includes(cmdMatch[1].toLowerCase()) && projectPath) {
      try {
        const tpl = await (window as any).monoagent.fs.readFile(
          `${projectPath}/.monoagent/commands/${cmdMatch[1].toLowerCase()}.md`
        );
        if (tpl) {
          commandText = String(tpl).replace(/\$ARGUMENTS/g, cmdMatch[2] || '');
        }
      } catch {}
    }

    // Output style (feature 8): persisted in localStorage by the Command Center.
    const outputStyle = (typeof localStorage !== 'undefined' && localStorage.getItem('monoagent-output-style')) || '';
    if (outputStyle && outputStyle !== 'default') {
      commandText = `[OUTPUT STYLE: ${outputStyle} — shape your tone and format accordingly]\n\n${commandText}`;
    }

    // @-mention expansion (feature 12): @git @docs @web <url> @terminal attach real context.
    let expandedText = commandText;
    try {
      const extras: string[] = [];
      if (/@git\b/.test(commandText) && projectPath && (window as any).monoagent.git?.status) {
        const st = await (window as any).monoagent.git.status(projectPath);
        extras.push(`[GIT STATUS]\nbranch: ${st?.branch || '?'}\nfiles: ${(st?.files || []).map((f: any) => `${f.status} ${f.path}`).join(', ').slice(0, 1200)}`);
      }
      if (/@docs\b/.test(commandText) && projectPath) {
        for (const docName of ['MONOAGENT.md', 'README.md', 'AGENTS.md']) {
          try {
            const content = await (window as any).monoagent.fs.readFile(`${projectPath}/${docName}`);
            if (content) {
              extras.push(`[DOC ${docName}]\n${String(content).slice(0, 2500)}`);
              break;
            }
          } catch {}
        }
      }
      const webMatch = commandText.match(/@web\s+(https?:\/\/[^\s]+)/);
      if (webMatch) {
        const pageText = await (window as any).monoagent.features.webFetch(webMatch[1]);
        extras.push(`[WEB ${webMatch[1]}]\n${String(pageText).slice(0, 4000)}`);
      }
      if (/@terminal\b/.test(commandText)) {
        const termState: any = useTerminalStore.getState() as any;
        const recent = String(termState.output || termState.buffer || '').slice(-2000);
        if (recent) extras.push(`[RECENT TERMINAL OUTPUT]\n${recent}`);
      }
      if (extras.length) expandedText = `${commandText}\n\n${extras.join('\n\n')}`;
    } catch {}

    onSubmitted?.();
    sendPrompt(projectPath, expandedText, imgUrls);
    refreshFileTree();

    setInputText('');
    setAttachedImages([]);
    setSlashMenuFilter(null);
    setMentionFilter(null);
    setHistoryCursor(-1);
    if (textareaRef.current) textareaRef.current.style.height = '38px';
  };

  const handleAddActiveFile = () => {
    if (!activeFilePath) return;
    const name = activeFilePath.split(/[\\/]/).pop() || activeFilePath;
    addContextFile({ path: activeFilePath, name });
    textareaRef.current?.focus();
  };

  const userHistory = messages.filter((m) => m.role === 'user').map((m) => m.content);

  const triggerSlashMenu = () => {
    setInputText('/');
    setSlashMenuFilter('/');
    setSlashSelectedIndex(0);
    setMentionFilter(null);
    textareaRef.current?.focus();
  };

  const triggerMentionMenu = () => {
    setInputText((prev) => (prev && !prev.endsWith(' ') ? `${prev} @` : `${prev}@`));
    setMentionFilter('@');
    setSlashMenuFilter(null);
    textareaRef.current?.focus();
  };

  return (
    <>
      {messages.length > 0 && showPromptsTray && (
        <div className="px-3 pt-2 bg-[#050811]/90 border-t border-white/[0.06] animate-in fade-in slide-in-from-bottom-2 duration-150">
          <div className="flex items-center justify-between pb-1.5 text-[10px] text-slate-400 font-mono">
            <span>QUICK ACTIONS</span>
            <button
              type="button"
              onClick={() => setShowPromptsTray(false)}
              className="text-slate-500 hover:text-slate-300 cursor-pointer"
            >
              <X size={12} />
            </button>
          </div>
          <QuickPromptsBar
            onSelectPrompt={(p) => {
              setInputText(p);
              setShowPromptsTray(false);
              textareaRef.current?.focus();
            }}
          />
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="p-3 bg-[#090e1a]/80 backdrop-blur-2xl border-t border-white/[0.08] flex flex-col gap-2 relative z-30"
      >
        {/* Queued Follow-Up Messages */}
        {queuedPrompts.length > 0 && (
          <div className="flex flex-col gap-1 px-2.5 py-2 rounded-xl bg-cyan-950/30 border border-cyan-500/30 text-[11px] font-mono">
            <div className="flex items-center gap-1.5 text-cyan-300 font-semibold text-[10px]">
              <Clock size={11} className="animate-pulse" />
              <span>Queued Follow-ups ({queuedPrompts.length}) — auto-runs next</span>
            </div>
            {queuedPrompts.map((q, idx) => (
              <div
                key={q.id}
                className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-black/40 border border-white/[0.06] text-slate-300"
              >
                <span className="truncate">
                  {idx + 1}. {q.text}
                </span>
                <button
                  type="button"
                  onClick={() => removeQueuedPrompt(q.id)}
                  className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                  title="Remove from queue"
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Slash Command Menu (uses exact filtered array length!) */}
        {slashMenuFilter && (
          <SlashCommandMenu
            filter={slashMenuFilter}
            selectedIndex={slashSelectedIndex}
            onSelect={(cmd) => {
              setInputText(`${cmd.command} `);
              setSlashMenuFilter(null);
              textareaRef.current?.focus();
            }}
            onClose={() => setSlashMenuFilter(null)}
          />
        )}

        {/* @ Mention Menu */}
        {mentionFilter && (
          <MentionMenu
            filter={mentionFilter}
            onSelectSpecialist={(role) => {
              setActiveSpecialist(role);
              setInputText((prev) => prev.replace(/@\w*$/, `@${role} `));
              setMentionFilter(null);
              textareaRef.current?.focus();
            }}
            onSelectFile={(filePath, fileName) => {
              if (['@codebase', '@git', '@docs', '@terminal', '@web'].includes(filePath)) {
                setInputText((prev) => prev.replace(/@\w*$/, `${filePath} `));
              } else {
                addContextFile({ path: filePath, name: fileName });
                setInputText((prev) => prev.replace(/@\w*$/, ''));
              }
              setMentionFilter(null);
              textareaRef.current?.focus();
            }}
            onClose={() => setMentionFilter(null)}
          />
        )}

        {/* High Context Hint */}
        {tokensUsed > 120000 && !isRunning && (
          <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-violet-950/40 border border-violet-500/30 text-[11px] text-violet-200">
            <span className="truncate">High session tokens ({tokensUsed.toLocaleString()}).</span>
            <button
              type="button"
              onClick={() => activeProject && sendPrompt(activeProject.path, '/compact')}
              className="px-2 py-0.5 rounded-lg bg-violet-500/25 hover:bg-violet-500/35 border border-violet-400/40 text-violet-200 font-semibold shrink-0 ml-2 cursor-pointer"
            >
              Compact
            </button>
          </div>
        )}

        <div
          className={`relative rounded-2xl grad-border focus-within:ring-2 focus-within:ring-cyan-400/40 transition-all p-2.5 flex flex-col gap-2`}
          style={{ ['--gb-fill' as any]: 'rgba(4,10,24,0.88)' }}
        >
          {/* Voice Dictation Live Indicator */}
          {isListening && (
            <div className="flex items-center justify-between px-2.5 py-1 rounded-xl bg-rose-500/15 border border-rose-400/35 text-[10.5px] font-mono text-rose-200">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" />
                <span>Listening… speak clearly to dictate prompt</span>
              </span>
              <button
                type="button"
                onClick={toggleVoiceInput}
                className="text-[10px] px-1.5 py-0.2 rounded bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/40 cursor-pointer"
              >
                Stop
              </button>
            </div>
          )}

          {/* Removable Context File Chips */}
          {contextFiles.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pb-1.5 border-b border-white/[0.06]">
              <span className="text-[9.5px] font-mono text-cyan-400/85 px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/20">
                {contextFiles.length} ctx
              </span>
              {contextFiles.map((cf) => (
                <span
                  key={cf.path}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-950/60 border border-cyan-500/35 text-[10px] font-mono text-cyan-200"
                >
                  <Paperclip size={9} className="text-cyan-400" />
                  <span className="max-w-[140px] truncate">{cf.name}</span>
                  <button
                    type="button"
                    onClick={() => removeContextFile(cf.path)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                    title="Remove file context"
                  >
                    <X size={9} />
                  </button>
                </span>
              ))}
              {contextFiles.length > 1 && (
                <button
                  type="button"
                  onClick={clearContextFiles}
                  className="ml-auto text-[9.5px] font-mono text-slate-400 hover:text-rose-300 cursor-pointer px-1.5 py-0.5 rounded hover:bg-white/[0.05]"
                  title="Clear all pinned context files"
                >
                  Clear all
                </button>
              )}
            </div>
          )}

          {/* Agent Mode switcher (#20) */}
          <div className="flex items-center gap-1.5 px-0.5">
            <span className="text-[9.5px] font-mono text-slate-500 uppercase tracking-wider">Mode</span>
            {(
              [
                ['orchestrator', 'Orchestrator', 'All tools'],
                ['architect', 'Architect', 'Read-only — plans, no edits'],
                ['debug', 'Debug', 'Read + shell, no file edits'],
              ] as const
            ).map(([mode, label, hint]) => (
              <button
                key={mode}
                type="button"
                title={hint}
                onClick={() => setAgentMode(mode)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border cursor-pointer transition-colors ${
                  agentMode === mode
                    ? 'bg-cyan-500/25 border-cyan-400/50 text-cyan-100'
                    : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Attached Images */}
          {attachedImages.length > 0 && (
            <div className="flex items-center gap-2 p-1.5 overflow-x-auto no-scrollbar border-b border-white/[0.06] bg-black/40 rounded-xl">
              {attachedImages.map((img) => (
                <div
                  key={img.id}
                  className="relative group shrink-0 rounded-lg overflow-hidden border border-cyan-500/40 bg-black/60 shadow-md"
                >
                  <img src={img.dataUrl} alt={img.name} className="h-14 w-18 object-cover" />
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => setAttachedImages((prev) => prev.filter((i) => i.id !== img.id))}
                      className="p-1 rounded-full bg-rose-600/90 text-white hover:bg-rose-500 cursor-pointer"
                    >
                      <X size={10} />
                    </button>
                  </div>
                  <span className="absolute bottom-0 inset-x-0 bg-black/80 text-[8px] font-mono text-cyan-200 truncate px-1 text-center">
                    {img.size}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Always-Responsive Prompt Input (allows queueing follow-ups while running!) */}
          <textarea
            ref={textareaRef}
            value={inputText}
            onChange={handleInputChange}
            onPaste={(e) => {
              const items = e.clipboardData.items;
              for (let i = 0; i < items.length; i++) {
                if (items[i].type.startsWith('image/')) {
                  const file = items[i].getAsFile();
                  if (file) processImageFile(file);
                }
              }
            }}
            onKeyDown={(e) => {
              if (slashMenuFilter) {
                const matching = filterSlashCommands(slashMenuFilter);
                if (matching.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSlashSelectedIndex((prev) => (prev + 1) % matching.length);
                    return;
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSlashSelectedIndex((prev) => (prev - 1 + matching.length) % matching.length);
                    return;
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const picked = matching[slashSelectedIndex] || matching[0];
                    setInputText(`${picked.command} `);
                    setSlashMenuFilter(null);
                    return;
                  } else if (e.key === 'Escape') {
                    setSlashMenuFilter(null);
                    return;
                  }
                }
              }

              // ArrowUp / ArrowDown history recall when input is empty or browsing history
              if (e.key === 'ArrowUp' && (!inputText || historyCursor >= 0) && userHistory.length > 0) {
                e.preventDefault();
                const nextIdx =
                  historyCursor === -1 ? userHistory.length - 1 : Math.max(0, historyCursor - 1);
                setHistoryCursor(nextIdx);
                setInputText(userHistory[nextIdx] || '');
                return;
              }
              if (e.key === 'ArrowDown' && historyCursor >= 0) {
                e.preventDefault();
                if (historyCursor >= userHistory.length - 1) {
                  setHistoryCursor(-1);
                  setInputText('');
                } else {
                  const nextIdx = historyCursor + 1;
                  setHistoryCursor(nextIdx);
                  setInputText(userHistory[nextIdx] || '');
                }
                return;
              }

              if (e.key === 'Escape' && isRunning) {
                e.preventDefault();
                abortPrompt();
                return;
              }

              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              isRunning
                ? 'Type a follow-up to queue next (or press Esc / Stop to abort)...'
                : 'Ask the NVIDIA Agent (/ for commands, @ for files, paste images)...'
            }
            rows={2}
            className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none resize-none leading-relaxed"
          />

          <input
            type="file"
            ref={imageInputRef}
            accept="image/*"
            multiple
            onChange={(e) => {
              if (e.target.files) {
                for (let i = 0; i < e.target.files.length; i++) {
                  processImageFile(e.target.files[i]);
                }
              }
              if (imageInputRef.current) imageInputRef.current.value = '';
            }}
            className="hidden"
          />

          <div className="flex items-center justify-between pt-1.5 border-t border-[#1e293b]/40 gap-1">
            <div className="flex items-center gap-1 min-w-0 flex-wrap">
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="p-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.08] text-slate-400 hover:text-cyan-300 border border-white/[0.06] cursor-pointer shrink-0 transition-colors"
                title="Attach Image(s)"
              >
                <ImageIcon size={13} className="text-cyan-400" />
              </button>

              <button
                type="button"
                onClick={() => setShowPromptsTray((v) => !v)}
                className={`p-1.5 rounded-lg transition-all cursor-pointer border shrink-0 ${
                  showPromptsTray
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : 'bg-white/[0.03] hover:bg-white/[0.08] text-slate-400 border-white/[0.06]'
                }`}
                title="Quick Prompts & Actions"
              >
                <Sparkles size={13} className="text-cyan-400" />
              </button>

              <button
                type="button"
                onClick={triggerSlashMenu}
                className={`p-1.5 rounded-lg transition-all cursor-pointer border shrink-0 ${
                  slashMenuFilter !== null
                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
                    : 'bg-white/[0.03] hover:bg-white/[0.08] text-slate-400 hover:text-cyan-300 border-white/[0.06]'
                }`}
                title="Insert Slash Command (/)"
              >
                <Slash size={12} />
              </button>

              <button
                type="button"
                onClick={triggerMentionMenu}
                className={`p-1.5 rounded-lg transition-all cursor-pointer border shrink-0 ${
                  mentionFilter !== null
                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
                    : 'bg-white/[0.03] hover:bg-white/[0.08] text-slate-400 hover:text-cyan-300 border-white/[0.06]'
                }`}
                title="Mention File or Specialist (@)"
              >
                <AtSign size={12} />
              </button>

              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`p-1.5 rounded-lg transition-all cursor-pointer border shrink-0 ${
                  isListening
                    ? 'bg-rose-500/25 text-rose-300 border-rose-500/50 animate-pulse'
                    : 'bg-white/[0.03] hover:bg-white/[0.08] text-slate-400 border-white/[0.06]'
                }`}
                title={isListening ? 'Stop voice dictation' : 'Voice dictation'}
              >
                <Mic size={13} className={isListening ? 'text-rose-400' : 'text-cyan-400'} />
              </button>

              {activeFilePath && (
                <button
                  type="button"
                  onClick={handleAddActiveFile}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1e293b] hover:bg-[#334155] text-[10px] text-cyan-300 transition-colors shrink-0 max-w-[120px] truncate cursor-pointer"
                  title={`Pin ${activeFilePath.split(/[\\/]/).pop()} as file context`}
                >
                  <Paperclip size={10} className="shrink-0" />
                  <span className="truncate">{activeFilePath.split(/[\\/]/).pop()}</span>
                </button>
              )}

              {openFiles.length > 0 && (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowOpenTabsMenu((v) => !v)}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono border transition-colors cursor-pointer ${
                      showOpenTabsMenu
                        ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                        : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-slate-300'
                    }`}
                    title="Quick-pin open editor tabs to prompt context"
                  >
                    <Files size={10} className="text-cyan-400 shrink-0" />
                    <span>+Tabs ({openFiles.length})</span>
                  </button>

                  {showOpenTabsMenu && (
                    <div className="absolute left-0 bottom-full mb-2 w-60 rounded-xl bg-[#080e1c]/95 backdrop-blur-2xl border border-cyan-500/30 shadow-2xl overflow-hidden z-50">
                      <div className="px-2.5 py-1.5 border-b border-white/[0.08] flex items-center justify-between bg-[#0c1426]/80">
                        <span className="text-[10px] font-mono font-bold text-cyan-300 uppercase tracking-wider">
                          Open Editor Tabs
                        </span>
                        {openFiles.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              openFiles.forEach((f) =>
                                addContextFile({ path: f.path, name: f.name })
                              );
                              setShowOpenTabsMenu(false);
                            }}
                            className="text-[9.5px] font-mono text-emerald-300 hover:text-emerald-200 cursor-pointer"
                          >
                            Pin All
                          </button>
                        )}
                      </div>
                      <div className="max-h-44 overflow-y-auto p-1 flex flex-col gap-0.5">
                        {openFiles.map((f) => {
                          const isPinned = contextFiles.some((c) => c.path === f.path);
                          return (
                            <button
                              key={f.path}
                              type="button"
                              onClick={() => {
                                if (isPinned) removeContextFile(f.path);
                                else addContextFile({ path: f.path, name: f.name });
                              }}
                              className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[10.5px] font-mono text-left transition-colors cursor-pointer ${
                                isPinned
                                  ? 'bg-cyan-500/15 text-cyan-200'
                                  : 'text-slate-300 hover:bg-white/[0.06]'
                              }`}
                            >
                              <span className="truncate">{f.name}</span>
                              {isPinned && <Check size={11} className="text-emerald-400 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <TokenUsageMeter align="left" />
            </div>

            <div className="flex items-center gap-1.5 shrink-0 pl-1">
              <span className="hidden md:inline text-[9.5px] font-mono text-slate-500 mr-1">
                ↵ Send
              </span>
              {isRunning && (
                <button
                  type="button"
                  onClick={abortPrompt}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1 transition-all shadow-md shadow-rose-600/20 cursor-pointer shrink-0"
                  title="Stop generation (Esc)"
                >
                  <Square size={11} />
                  <span>Stop</span>
                </button>
              )}

              {(!isRunning || inputText.trim() || attachedImages.length > 0) && (
                <button
                  type="submit"
                  disabled={!inputText.trim() && attachedImages.length === 0}
                  className="px-3 py-1 rounded-lg text-white text-xs font-semibold flex items-center gap-1 transition-all shadow-md disabled:opacity-30 cursor-pointer shrink-0 bg-gradient-to-r from-[#01a59d] to-[#00c853] hover:brightness-125 shadow-[0_0_18px_rgba(1,165,157,0.45)]"
                  title={isRunning ? 'Queue follow-up prompt' : 'Send message (Enter)'}
                >
                  {isRunning ? <ListPlus size={12} /> : <Send size={11} />}
                  <span>{isRunning ? 'Queue' : 'Send'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </form>
    </>
  );
};
