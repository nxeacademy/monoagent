import React, { useEffect, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  X,
  Save,
  Code2,
  FileCode,
  FileCode2,
  FileJson,
  FileText,
  Palette,
  ChevronRight,
  FolderOpen,
  FilePlus,
  Sparkles,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DiffViewer } from './DiffViewer';
import { InlineAIPrompt } from './InlineAIPrompt';
import { ImageViewer } from './ImageViewer';
import { FileIcon } from '../sidebar/FileIcon';
import { WaveBackground } from '../WaveBackground';
import { defineMonoAgentTheme } from '../../utils/monaco-theme';

export const EditorView: React.FC = () => {
  const {
    activeProject,
    openFiles,
    activeFilePath,
    activeDiff,
    setActiveDiff,
    closeFile,
    updateFileContent,
    saveActiveFile,
    openFile,
  } = useWorkspaceStore();

  const activeFile = openFiles.find((f) => f.path === activeFilePath);
  const [showInlineAI, setShowInlineAI] = useState(false);

  if (activeDiff) {
    return (
      <DiffViewer
        diff={activeDiff}
        onAccept={async () => {
          await window.monoagent.fs.writeFile(activeDiff.filePath, activeDiff.proposedContent);
          setActiveDiff(null);
          openFile(activeDiff.filePath, activeDiff.filePath.split(/[\\/]/).pop() || '');
        }}
        onReject={() => setActiveDiff(null)}
      />
    );
  }

  // Keyboard shortcuts: Ctrl+S (Save), Ctrl+K (Inline AI)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveActiveFile();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowInlineAI((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [saveActiveFile]);

  const getLanguage = (path?: string) => {
    if (!path) return 'typescript';
    const low = path.toLowerCase();
    if (low.endsWith('.tsx') || low.endsWith('.ts')) return 'typescript';
    if (low.endsWith('.jsx') || low.endsWith('.js') || low.endsWith('.mjs') || low.endsWith('.cjs'))
      return 'javascript';
    if (low.endsWith('.json')) return 'json';
    if (low.endsWith('.html') || low.endsWith('.htm')) return 'html';
    if (low.endsWith('.css') || low.endsWith('.scss')) return 'css';
    if (low.endsWith('.py')) return 'python';
    if (low.endsWith('.php')) return 'php';
    if (low.endsWith('.sql')) return 'sql';
    if (low.endsWith('.yaml') || low.endsWith('.yml')) return 'yaml';
    if (low.endsWith('.xml') || low.endsWith('.svg')) return 'xml';
    if (low.endsWith('.sh')) return 'shell';
    if (low.endsWith('.ps1')) return 'powershell';
    if (low.endsWith('.md')) return 'markdown';
    return 'plaintext';
  };

  const handleCreateNewFile = async () => {
    if (!activeProject) return;
    const name = `untitled_${Date.now().toString().slice(-4)}.ts`;
    const fullPath = `${activeProject.path}/${name}`.replace(/\\/g, '/');
    await window.monoagent.fs.writeFile(fullPath, '// New TypeScript File\n');
    await useWorkspaceStore.getState().refreshFileTree();
    openFile(fullPath, name);
  };

  const handleOpenFolder = async () => {
    const proj = await window.monoagent.fs.openDirectoryDialog();
    if (proj) {
      useWorkspaceStore.getState().setActiveProject(proj);
      await useWorkspaceStore.getState().refreshFileTree();
    }
  };

  const [nextEdit, setNextEdit] = useState<{ text: string; reason: string } | null>(null);
  const [nextEditStatus, setNextEditStatus] = useState('');

  const handlePredictNextEdit = async () => {
    if (!activeFile) return;
    setNextEditStatus('Predicting next edit…');
    try {
      const pred = await (window as any).monoagent.features.nextEditPredict({
        filePath: activeFile.path,
        content: activeFile.content,
        cursorLine: 1,
        recentEdits: [],
      });
      if (pred && pred.editText) {
        setNextEdit({ text: pred.editText, reason: pred.reason || '' });
        setNextEditStatus(pred.targetLine ? `Prediction targets line ${pred.targetLine}` : 'Prediction ready');
      } else {
        setNextEdit(null);
        setNextEditStatus('No prediction returned (needs an NVIDIA key, or the model did not propose an edit).');
      }
    } catch (e: any) {
      setNextEditStatus(`Prediction failed: ${e?.message || String(e)}`);
    }
  };

  // Configure Monaco diagnostics cleanly without hijacking active chat IPC
  const handleEditorDidMount = (_editor: any, monaco: any) => {
    defineMonoAgentTheme(monaco);
    try {
      monaco.languages?.typescript?.typescriptDefaults?.setDiagnosticsOptions?.({
        noSemanticValidation: false,
        noSyntaxValidation: false,
      });
    } catch {}
    // Ghost-text autocomplete (feature 24): NVIDIA-backed inline completions, debounced.
    try {
      if (!(window as any).__monoGhostRegistered) {
        (window as any).__monoGhostRegistered = true;
        let timer: any = null;
        monaco.languages.registerInlineCompletionsProvider('*', {
          provideInlineCompletions: async (model: any, position: any) => {
            const full = model.getValue();
            const offset = model.getOffsetAt(position);
            const prefix = full.slice(Math.max(0, offset - 2000), offset);
            if (prefix.trim().length < 8) return { items: [] };
            await new Promise((r) => {
              clearTimeout(timer);
              timer = setTimeout(r, 350);
            });
            try {
              const ghost = await (window as any).monoagent.features.nextEditGhost({
                filePath: model.uri?.path || 'untitled',
                prefix,
                suffix: full.slice(offset, offset + 500),
              });
              if (!ghost) return { items: [] };
              return {
                items: [
                  {
                    insertText: ghost,
                    range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column),
                  },
                ],
              };
            } catch {
              return { items: [] };
            }
          },
          freeInlineCompletions: () => {},
          // Monaco calls this when the provider registration is disposed;
          // without it the editor throws on unmount.
          disposeInlineCompletions: () => {},
        });
      }
    } catch {}
  };

  if (!activeFile) {
    return (
      <div className="flex-1 relative flex flex-col bg-[#010511] select-none p-2.5 overflow-hidden">
        {/* Wave hero panel with glowing gradient border (per UI reference) */}
        <div className="grad-border relative flex-1 rounded-[24px] overflow-hidden flex flex-col items-center justify-center text-slate-500 p-6">
          <WaveBackground variant="hero" className="absolute inset-0 w-full h-full pointer-events-none" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#010511]/55 via-transparent to-transparent pointer-events-none" />
        <div className="relative w-[84px] h-[84px] rounded-[24px] bg-[#02112d]/85 border border-cyan-300/70 flex items-center justify-center text-cyan-300 mb-5 shadow-[0_0_55px_rgba(9,250,254,0.5),inset_0_0_22px_rgba(34,211,238,0.3)]">
          <Code2 size={42} />
        </div>
        <h3 className="relative text-xl font-extrabold text-[#f2f7ff] mb-2 tracking-tight">
          MONOAGENT Studio
        </h3>
        <p className="relative text-xs text-[#8ea2c9] mb-7 max-w-md text-center leading-relaxed">
          Open a file from the explorer, select an open tab, or prompt MONOAGENT in the chatbot to build solutions.
        </p>

        {/* Quick Start Action Cards — DARK GLASS buttons with glowing borders
            (reference spec: translucent navy fill, bright coloured border +
            outer glow, coloured icon, white bold text, ~14px radius) */}
        <div className="relative flex items-center gap-3.5">
          <button
            onClick={handleCreateNewFile}
            className="flex items-center gap-2.5 px-7 py-3.5 rounded-[14px] bg-[#04122e]/80 hover:bg-[#06204d]/85 text-white border-[1.5px] border-cyan-400 text-[13px] font-bold transition-all shadow-[0_0_28px_rgba(34,211,238,0.45),inset_0_0_14px_rgba(34,211,238,0.12)] cursor-pointer backdrop-blur-sm"
          >
            <FilePlus size={17} className="text-cyan-300" />
            <span>Create File</span>
          </button>
          <button
            onClick={handleOpenFolder}
            className="flex items-center gap-2.5 px-7 py-3.5 rounded-[14px] bg-[#150b33]/80 hover:bg-[#1d0f45]/85 text-white border-[1.5px] border-violet-400 text-[13px] font-bold transition-all shadow-[0_0_28px_rgba(167,139,250,0.45),inset_0_0_14px_rgba(124,58,237,0.15)] cursor-pointer backdrop-blur-sm"
          >
            <FolderOpen size={17} className="text-violet-200" />
            <span>Open Folder</span>
          </button>
        </div>

        <div className="relative text-[11px] text-[#5f74a3] flex items-center gap-4 text-center font-mono mt-9">
          <span>Ctrl + N</span>
          <span>•</span>
          <span>Ctrl + O</span>
          <span>•</span>
          <span>Ctrl + P</span>
          <span>|</span>
          <span>Forward Delete</span>
        </div>
        </div>
      </div>
    );
  }

  // Calculate breadcrumbs path
  const relativePath = activeProject
    ? activeFile.path.replace(activeProject.path, '').replace(/^[\\/]+/, '')
    : activeFile.name;
  const pathParts = relativePath.split(/[\\/]/);

  const isImageFile =
    Boolean(activeFile.isImage) ||
    ['.png', '.jpg', '.jpeg', '.ico', '.svg', '.gif', '.webp', '.bmp', '.avif'].some((ext) =>
      activeFile.path.toLowerCase().endsWith(ext)
    );

  return (
    <div className="flex-1 flex flex-col h-full bg-[#060a14] overflow-hidden">
      {/* File Tabs Bar */}
      <div className="flex items-center justify-between bg-[#080d19] border-b border-white/[0.08] overflow-x-auto select-none">
        <div className="flex items-center">
          {openFiles.map((file) => {
            const isActive = file.path === activeFilePath;
            return (
              <div
                key={file.path}
                onClick={() => openFile(file.path, file.name)}
                className={`flex items-center gap-2 px-3 py-2 text-xs border-r border-white/[0.06] cursor-pointer transition-all ${
                  isActive
                    ? 'bg-[#060a14] text-cyan-200 font-semibold border-t-2 border-t-cyan-400 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]'
                }`}
              >
                <FileIcon name={file.name} size={13} />
                <span className="truncate max-w-[150px] font-mono text-[11px]">{file.name}</span>
                {file.isDirty ? (
                  <span className="w-2 h-2 rounded-full bg-amber-400" title="Unsaved changes" />
                ) : (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closeFile(file.path);
                    }}
                    className="p-0.5 text-slate-500 hover:text-rose-400 rounded transition-colors"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 px-3">
          <button
            onClick={() => setShowInlineAI(!showInlineAI)}
            className={`flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg transition-all font-mono cursor-pointer ${
              showInlineAI
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30'
                : 'text-slate-400 hover:text-cyan-300 hover:bg-white/[0.04]'
            }`}
            title="Inline AI Assistant (Ctrl+K)"
          >
            <Sparkles size={12} className="text-cyan-400" />
            <span>AI Edit</span>
            <span className="text-[9px] text-slate-500 bg-black/40 px-1 rounded ml-0.5">Ctrl+K</span>
          </button>

          <button
            onClick={handlePredictNextEdit}
            className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg text-violet-300 hover:bg-violet-500/10 transition-colors font-mono cursor-pointer"
            title="Predict the next logical edit with the fast NVIDIA model"
          >
            <Sparkles size={12} className="text-violet-400" />
            <span>Next Edit</span>
          </button>

          <button
            onClick={saveActiveFile}
            disabled={!activeFile.isDirty}
            className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg text-cyan-400 hover:bg-cyan-500/10 disabled:opacity-30 transition-colors font-mono cursor-pointer"
            title="Save (Ctrl+S)"
          >
            <Save size={13} />
            <span>Save</span>
          </button>
        </div>
      </div>

      {/* Breadcrumbs Path Bar */}
      <div className="flex items-center justify-between px-3.5 py-1 bg-[#070b16] border-b border-white/[0.04] text-[11px] font-mono text-slate-400 select-none overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-cyan-400 font-bold">{activeProject?.name || 'Workspace'}</span>
          {pathParts.map((part, i) => (
            <React.Fragment key={i}>
              <ChevronRight size={11} className="text-slate-600 shrink-0" />
              <span className={i === pathParts.length - 1 ? 'text-slate-100 font-semibold' : 'text-slate-400 hover:text-slate-200'}>
                {part}
              </span>
            </React.Fragment>
          ))}
        </div>

        <span className="px-2 py-0.2 rounded bg-white/[0.04] text-[10px] uppercase font-bold text-cyan-400 border border-white/[0.06] shrink-0 ml-3">
          {isImageFile ? `IMAGE • ${activeFile.name.split('.').pop()?.toUpperCase()}` : getLanguage(activeFile.path)}
        </span>
      </div>

      {(nextEditStatus || nextEdit) && !isImageFile && (
        <div className="px-3.5 py-2 bg-violet-950/40 border-b border-violet-500/25 text-[11px] text-violet-100 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span>{nextEditStatus}</span>
            <button onClick={() => { setNextEdit(null); setNextEditStatus(''); }} className="text-violet-300 hover:text-white font-bold px-1">✕</button>
          </div>
          {nextEdit && (
            <>
              {nextEdit.reason && <div className="text-violet-300">{nextEdit.reason}</div>}
              <pre className="whitespace-pre-wrap font-mono text-[10px] max-h-28 overflow-y-auto bg-black/40 rounded-lg p-2">{nextEdit.text}</pre>
            </>
          )}
        </div>
      )}

      {/* Editor or Image Viewer Container */}
      <div className="flex-1 relative flex flex-col overflow-hidden">
        {isImageFile ? (
          <ImageViewer
            filePath={activeFile.path}
            fileName={activeFile.name}
            dataUrl={activeFile.content}
          />
        ) : (
          <>
            {showInlineAI && (
              <InlineAIPrompt
                filePath={activeFile.path}
                fileContent={activeFile.content}
                onClose={() => setShowInlineAI(false)}
                onApplyChanges={(newContent) => {
                  updateFileContent(activeFile.path, newContent);
                  saveActiveFile();
                }}
              />
            )}

            <Editor
              height="100%"
              path={activeFile.path}
              keepCurrentModel={true}
              language={getLanguage(activeFile.path)}
              value={activeFile.content}
              theme="monoagent-neon"
              beforeMount={defineMonoAgentTheme}
              onMount={handleEditorDidMount}
              onChange={(val) => updateFileContent(activeFile.path, val || '')}
              options={{
                fontFamily: "'Fira Code', 'Cascadia Code', Consolas, monospace",
                fontSize: 13,
                lineHeight: 20,
                inlineSuggest: { enabled: true },
                suggest: { preview: true },
                minimap: {
                  enabled: true,
                  renderCharacters: false,
                  showSlider: 'mouseover',
                },
                scrollBeyondLastLine: false,
                smoothScrolling: true,
                cursorBlinking: 'smooth',
                automaticLayout: true,
                tabSize: 2,
                padding: { top: 10, bottom: 10 },
              }}
            />
          </>
        )}
      </div>
    </div>
  );
};
