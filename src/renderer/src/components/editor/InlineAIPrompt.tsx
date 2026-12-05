import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Send,
  Square,
  Check,
  X,
  GitCompare,
  Zap,
  Bug,
  BookOpen,
  TestTube,
} from 'lucide-react';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';

interface InlineAIPromptProps {
  filePath: string;
  fileContent: string;
  selectedText?: string;
  onClose: () => void;
  onApplyChanges: (newContent: string) => void;
}

export const InlineAIPrompt: React.FC<InlineAIPromptProps> = ({
  filePath,
  fileContent,
  selectedText,
  onClose,
  onApplyChanges,
}) => {
  const { activeProject, setActiveDiff, setLayoutMode } = useWorkspaceStore();
  const { nvidiaModel, roleModels, activeSpecialist } = useAgentStore();
  const selectedModel = roleModels[activeSpecialist] || nvidiaModel;
  const [prompt, setPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [proposedCode, setProposedCode] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && proposedCode) {
        e.preventDefault();
        handleAccept();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && proposedCode) {
        e.preventDefault();
        handleReviewDiff();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, proposedCode]);

  const handleGenerate = async (customPrompt?: string) => {
    const finalPrompt = customPrompt || prompt;
    if (!finalPrompt.trim() || isGenerating) return;

    setIsGenerating(true);
    setProposedCode(null);

    const fileName = filePath.split(/[\\/]/).pop() || '';
    const fullPrompt = `Please modify the file "${fileName}".
Target File Path: "${filePath}"
Current File Content:
\`\`\`
${fileContent}
\`\`\`
${selectedText ? `Selected text to focus on:\n\`\`\`\n${selectedText}\n\`\`\`\n` : ''}
Instruction: ${finalPrompt}

CRITICAL: Return ONLY the complete updated file content wrapped inside a single standard markdown code block:
\`\`\`
<updated content>
\`\`\`
Do not include any other markdown or conversational filler outside the code block.`;

    try {
      let accumulatedOutput = '';
      const unsub = window.monoagent.agent.onStreamEvent((event: any) => {
        if (event.type === 'delta' || event.type === 'token' || event.type === 'text') {
          accumulatedOutput += event.content || event.text || event.delta || '';
        }
      });

      const res = await window.monoagent.agent.runPrompt(
        activeProject?.path || '',
        fullPrompt,
        selectedModel
      );

      unsub();

      const raw = res.output || accumulatedOutput;
      // Extract code from inside markdown code block
      const match = raw.match(/```(?:[a-zA-Z]*\n)?([\s\S]*?)```/);
      const cleanedCode = match ? match[1] : raw;

      if (cleanedCode.trim()) {
        setProposedCode(cleanedCode);
      } else {
        setProposedCode(raw);
      }
    } catch (err) {
      console.error('Inline AI generation failed:', err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAccept = () => {
    if (proposedCode) {
      onApplyChanges(proposedCode);
      onClose();
    }
  };

  const handleReviewDiff = () => {
    if (proposedCode) {
      setActiveDiff({
        filePath,
        originalContent: fileContent,
        proposedContent: proposedCode,
      });
      setLayoutMode('diff');
      onClose();
    }
  };

  return (
    <div className="absolute top-12 left-1/2 -translate-x-1/2 z-40 w-[600px] max-w-[90%] bg-[#080d1a]/95 backdrop-blur-2xl border border-cyan-500/40 rounded-2xl shadow-[0_16px_50px_rgba(0,0,0,0.8)] p-3 text-xs select-none animate-in fade-in slide-in-from-top-4 duration-150">
      {/* Top Banner */}
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/[0.08]">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-gradient-to-tr from-cyan-500 to-violet-600 flex items-center justify-center text-white">
            <Sparkles size={12} />
          </div>
          <span className="font-semibold text-slate-100 font-mono text-[11px]">
            Inline AI Assistant (Ctrl+K)
          </span>
          <span className="text-[10px] text-cyan-400 font-mono px-1.5 py-0.2 rounded bg-cyan-950/60 border border-cyan-800/40">
            {filePath.split(/[\\/]/).pop()}
          </span>
        </div>

        <button
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
        >
          <X size={14} />
        </button>
      </div>

      {/* Main Prompt Input */}
      {!proposedCode ? (
        <div className="flex flex-col gap-2">
          <div className="relative flex items-center">
            <input
              ref={inputRef}
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleGenerate();
                }
              }}
              placeholder="e.g. Optimize rendering, refactor to async/await, add error handling..."
              disabled={isGenerating}
              className="w-full bg-[#050812] border border-cyan-500/30 focus:border-cyan-400 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 font-mono transition-all"
            />
            <div className="absolute right-2 flex items-center gap-1">
              {isGenerating ? (
                <button
                  onClick={() => window.monoagent.agent.abort()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold text-[11px] cursor-pointer"
                >
                  <Square size={10} />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  onClick={() => handleGenerate()}
                  disabled={!prompt.trim()}
                  className="flex items-center gap-1 px-3 py-1 rounded-lg bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-semibold text-[11px] disabled:opacity-40 cursor-pointer shadow-md shadow-cyan-500/20"
                >
                  <Send size={10} />
                  <span>Generate</span>
                </button>
              )}
            </div>
          </div>

          {/* Quick Preset Pills */}
          <div className="flex items-center gap-1.5 pt-1 overflow-x-auto no-scrollbar">
            <button
              onClick={() => handleGenerate('Optimize performance, remove redundant code and memoize heavy calculations')}
              disabled={isGenerating}
              className="flex items-center gap-1 px-2 py-0.8 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 hover:text-cyan-300 text-[10px] font-mono transition-colors cursor-pointer border border-white/[0.06]"
            >
              <Zap size={10} className="text-amber-400" />
              <span>Optimize</span>
            </button>

            <button
              onClick={() => handleGenerate('Find and fix potential runtime errors, edge cases, and type bugs')}
              disabled={isGenerating}
              className="flex items-center gap-1 px-2 py-0.8 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 hover:text-rose-300 text-[10px] font-mono transition-colors cursor-pointer border border-white/[0.06]"
            >
              <Bug size={10} className="text-rose-400" />
              <span>Fix Bugs</span>
            </button>

            <button
              onClick={() => handleGenerate('Add comprehensive JSDoc comments, type definitions, and clear documentation')}
              disabled={isGenerating}
              className="flex items-center gap-1 px-2 py-0.8 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 hover:text-cyan-300 text-[10px] font-mono transition-colors cursor-pointer border border-white/[0.06]"
            >
              <BookOpen size={10} className="text-cyan-400" />
              <span>Add Docs</span>
            </button>

            <button
              onClick={() => handleGenerate('Generate comprehensive unit test suite covering key functions')}
              disabled={isGenerating}
              className="flex items-center gap-1 px-2 py-0.8 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 hover:text-emerald-300 text-[10px] font-mono transition-colors cursor-pointer border border-white/[0.06]"
            >
              <TestTube size={10} className="text-emerald-400" />
              <span>Unit Tests</span>
            </button>
          </div>
        </div>
      ) : (
        /* Action Confirmation Bar when generation completes */
        <div className="flex flex-col gap-2">
          <div className="p-2.5 rounded-xl bg-cyan-950/30 border border-cyan-500/30 text-xs text-cyan-200 flex items-center justify-between">
            <span className="font-semibold flex items-center gap-1.5">
              <Sparkles size={12} className="text-cyan-400" />
              AI Code Changes Ready
            </span>
            <span className="text-[10px] text-slate-400 font-mono">
              {proposedCode.split('\n').length} lines generated
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              onClick={onClose}
              className="px-3 py-1 rounded-lg text-slate-400 hover:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
            >
              Discard (Esc)
            </button>
            <button
              onClick={handleReviewDiff}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 text-violet-200 border border-violet-500/40 text-xs font-semibold transition-all cursor-pointer"
            >
              <GitCompare size={12} />
              <span>Review Diff</span>
            </button>
            <button
              onClick={handleAccept}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white text-xs font-semibold transition-all shadow-md shadow-emerald-900/30 cursor-pointer"
            >
              <Check size={12} />
              <span>Accept Changes</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

