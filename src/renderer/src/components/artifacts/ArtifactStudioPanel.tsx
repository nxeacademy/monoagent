import React, { useState } from 'react';
import {
  FileText,
  Plus,
  Play,
  CheckCircle2,
  Circle,
  Sparkles,
  Copy,
  Check,
  Trash2,
  Edit3,
  Eye,
  Layers,
  ArrowLeft,
  Calendar,
  Share2,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { ArtifactItem } from '@shared/types';
import { MarkdownMessage } from '../chat/MarkdownMessage';

export const ArtifactStudioPanel: React.FC = () => {
  const {
    artifacts,
    activeArtifact,
    setActiveArtifact,
    addOrUpdateArtifact,
    setLayoutMode,
    activeProject,
  } = useWorkspaceStore();

  const { isRunning, sendPrompt } = useAgentStore();

  const [activeTab, setActiveTab] = useState<'all' | 'plan' | 'spec' | 'diagram'>('all');
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [copied, setCopied] = useState(false);

  const selectedArtifact = activeArtifact || artifacts[0] || null;

  // Filter artifacts by category
  const filteredArtifacts = artifacts.filter(
    (a) => activeTab === 'all' || a.category === activeTab
  );

  const handleSelectArtifact = (artifact: ArtifactItem) => {
    setActiveArtifact(artifact);
    setIsEditing(false);
  };

  const handleCreateNewArtifact = () => {
    const newArt: ArtifactItem = {
      id: `art_${Date.now()}`,
      title: 'New Implementation Plan',
      category: 'plan',
      content: `# Implementation Plan: New Feature

Comprehensive architectural specification and task checklist.

## 1. Overview & Architecture
- Core design patterns and module boundaries.
- State management and API interfaces.

## 2. Target File Structure
- \`src/core/index.ts\`
- \`src/ui/Component.tsx\`

## 3. Step-by-Step Execution Plan
- [ ] Step 1: Scaffold baseline directory and contract types
- [ ] Step 2: Implement state models and logic engine
- [ ] Step 3: Implement reactive UI components and controls
- [ ] Step 4: Verify syntax and run automated test suites

## 4. Verification Plan
- Acceptance criteria and terminal checks`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      status: 'active',
      tags: ['plan', 'architecture'],
    };
    addOrUpdateArtifact(newArt);
    setActiveArtifact(newArt);
    setIsEditing(true);
    setEditContent(newArt.content);
  };

  const handleSaveEdit = () => {
    if (!selectedArtifact) return;
    const updated: ArtifactItem = {
      ...selectedArtifact,
      content: editContent,
      updatedAt: Date.now(),
    };
    addOrUpdateArtifact(updated);
    setIsEditing(false);
  };

  const handleToggleChecklistStep = (stepText: string, currentCompleted: boolean) => {
    if (!selectedArtifact) return;
    const targetLine = currentCompleted
      ? `- [x] ${stepText}`
      : `- [ ] ${stepText}`;
    const replacementLine = currentCompleted
      ? `- [ ] ${stepText}`
      : `- [x] ${stepText}`;

    const newContent = selectedArtifact.content.replace(targetLine, replacementLine);
    addOrUpdateArtifact({
      ...selectedArtifact,
      content: newContent,
      updatedAt: Date.now(),
    });
  };

  const handleRunMilestone = (stepText: string) => {
    if (!activeProject || isRunning) return;
    setLayoutMode('autopilot');
    sendPrompt(
      activeProject.path,
      `Execute Milestone from Plan: "${stepText}". Ensure complete production code and zero errors.`
    );
  };

  const handleCopyMarkdown = () => {
    if (!selectedArtifact) return;
    navigator.clipboard.writeText(selectedArtifact.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Parse checklist steps from markdown
  const parseSteps = (content: string) => {
    const lines = content.split('\n');
    const steps: { title: string; completed: boolean }[] = [];
    for (const line of lines) {
      const match = line.match(/^[-*•]\s+\[([ xX])\]\s+(.+)$/);
      if (match) {
        steps.push({
          completed: match[1].toLowerCase() === 'x',
          title: match[2].trim(),
        });
      }
    }
    return steps;
  };

  const checklistSteps = selectedArtifact ? parseSteps(selectedArtifact.content) : [];
  const completedCount = checklistSteps.filter((s) => s.completed).length;
  const progressPercent = checklistSteps.length > 0 ? Math.round((completedCount / checklistSteps.length) * 100) : 0;

  return (
    <div className="wave-tint flex-1 flex flex-col h-full bg-[#060a14] overflow-hidden select-none font-sans text-slate-200">
      {/* Top Header Control Center */}
      <div className="h-11 px-3 bg-[#080d19]/90 border-b border-white/[0.08] flex items-center justify-between shrink-0 backdrop-blur-2xl z-10">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-300 shadow-[0_0_12px_rgba(139,92,246,0.2)]">
            <Layers size={13} className="text-violet-400" />
            <span className="text-xs font-semibold tracking-wide">Live Artifact Studio</span>
          </div>
          <span className="text-xs text-slate-400 font-mono hidden sm:inline">
            Interactive Implementation Plans, Checklists & System Blueprints
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setLayoutMode('code')}
            className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-slate-400 hover:text-slate-200 transition-all cursor-pointer"
          >
            <ArrowLeft size={12} />
            <span>Return to Editor</span>
          </button>

          <button
            onClick={handleCreateNewArtifact}
            className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/30 text-cyan-200 text-xs font-semibold shadow-[0_0_12px_rgba(6,182,212,0.2)] transition-all cursor-pointer"
          >
            <Plus size={13} />
            <span>New Artifact</span>
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar: Artifacts Roster */}
        <div className="w-64 bg-[#080d19]/60 border-r border-white/[0.06] flex flex-col shrink-0 overflow-y-auto no-scrollbar">
          {/* Segmented Category Filters */}
          <div className="p-2 border-b border-white/[0.04] flex items-center gap-1">
            {(['all', 'plan', 'spec', 'diagram'] as const).map((cat) => (
              <button
                key={cat}
                onClick={() => setActiveTab(cat)}
                className={`flex-1 py-1 rounded-lg text-[10px] font-mono uppercase tracking-wider transition-all cursor-pointer text-center ${
                  activeTab === cat
                    ? 'bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-400/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Artifact List */}
          <div className="flex-1 p-2 flex flex-col gap-1.5">
            {filteredArtifacts.map((art) => {
              const isSelected = selectedArtifact?.id === art.id;
              return (
                <div
                  key={art.id}
                  onClick={() => handleSelectArtifact(art)}
                  className={`flex flex-col gap-1 p-2.5 rounded-2xl text-xs transition-all cursor-pointer border ${
                    isSelected
                      ? 'bg-gradient-to-r from-violet-500/20 to-cyan-500/10 text-slate-100 border-violet-400/40 shadow-[0_4px_16px_rgba(139,92,246,0.18)]'
                      : 'text-slate-300 hover:bg-white/[0.04] border-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold truncate flex-1">{art.title}</span>
                    <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-full uppercase bg-white/[0.08] text-violet-300 shrink-0 border border-white/[0.06]">
                      {art.category}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-400 pt-0.5">
                    <span className="flex items-center gap-1 font-mono">
                      <Calendar size={10} />
                      {new Date(art.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {art.status && (
                      <span className="text-emerald-400 font-mono font-medium">• {art.status}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Center / Right: Interactive Artifact Viewer / Editor */}
        {selectedArtifact ? (
          <div className="flex-1 flex flex-col overflow-hidden bg-[#070b14]">
            {/* Artifact Top Bar */}
            <div className="h-11 px-4 bg-[#090e1c] border-b border-white/[0.06] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <FileText size={15} className="text-violet-400 shrink-0" />
                <span className="font-bold text-sm text-slate-100 truncate max-w-md">
                  {selectedArtifact.title}
                </span>
                {checklistSteps.length > 0 && (
                  <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-medium shrink-0">
                    {completedCount} / {checklistSteps.length} Steps ({progressPercent}%)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={handleCopyMarkdown}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-xs text-slate-300 transition-colors cursor-pointer border border-white/[0.06]"
                  title="Copy full markdown content to clipboard"
                >
                  {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>

                <button
                  onClick={() => {
                    if (isEditing) {
                      handleSaveEdit();
                    } else {
                      setEditContent(selectedArtifact.content);
                      setIsEditing(true);
                    }
                  }}
                  className={`flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-semibold transition-all cursor-pointer border ${
                    isEditing
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/50'
                      : 'bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border-white/[0.06]'
                  }`}
                >
                  {isEditing ? <Check size={12} /> : <Edit3 size={12} />}
                  <span>{isEditing ? 'Save' : 'Edit'}</span>
                </button>

                <button
                  onClick={() => {
                    if (activeProject) {
                      setLayoutMode('autopilot');
                      sendPrompt(
                        activeProject.path,
                        `/plan Execute full implementation plan: "${selectedArtifact.title}". Scaffold baseline files and verify.`
                      );
                    }
                  }}
                  disabled={isRunning || !activeProject}
                  className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 hover:from-cyan-400 hover:to-violet-500 text-white text-xs font-semibold shadow-[0_0_15px_rgba(6,182,212,0.3)] transition-all cursor-pointer disabled:opacity-40"
                  title="Execute this entire plan"
                >
                  <Play size={11} className="fill-white" />
                  <span>Execute Plan</span>
                </button>
              </div>
            </div>

            {/* Interactive Checklist Quick Bar (If steps exist) */}
            {checklistSteps.length > 0 && !isEditing && (
              <div className="p-3.5 bg-[#0a0f21]/80 border-b border-white/[0.06] flex flex-col gap-2.5 shrink-0">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Sparkles size={13} className="text-cyan-400" />
                    <span>Interactive Milestone Execution</span>
                  </span>
                  <span className="text-[11px] font-mono text-cyan-300 font-medium">
                    {completedCount} of {checklistSteps.length} complete ({progressPercent}%)
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="w-full bg-white/[0.06] rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-cyan-400 to-emerald-400 h-full rounded-full transition-all duration-300 shadow-[0_0_8px_rgba(52,211,153,0.5)]"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                {/* Milestone Cards (Responsive, Non-Truncated) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 pt-1 max-h-48 overflow-y-auto no-scrollbar">
                  {checklistSteps.map((step, idx) => (
                    <div
                      key={idx}
                      className={`flex items-center justify-between p-2.5 rounded-xl border text-xs transition-all ${
                        step.completed
                          ? 'bg-emerald-950/20 border-emerald-500/25 text-emerald-300'
                          : 'bg-white/[0.02] border-white/[0.06] text-slate-300 hover:border-cyan-500/30'
                      }`}
                    >
                      <div
                        onClick={() => handleToggleChecklistStep(step.title, step.completed)}
                        className="flex items-center gap-2 cursor-pointer flex-1 min-w-0 pr-2"
                        title="Click to toggle milestone completion"
                      >
                        {step.completed ? (
                          <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                        ) : (
                          <Circle size={15} className="text-slate-500 hover:text-cyan-400 shrink-0" />
                        )}
                        <span className={`text-xs font-mono leading-snug break-words ${step.completed ? 'line-through opacity-70' : ''}`}>
                          {step.title}
                        </span>
                      </div>

                      {!step.completed && (
                        <button
                          type="button"
                          onClick={() => handleRunMilestone(step.title)}
                          disabled={isRunning || !activeProject}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[10px] font-semibold transition-all shrink-0 cursor-pointer disabled:opacity-40"
                          title="Execute this milestone now"
                        >
                          <Play size={9} className="fill-cyan-400" />
                          <span>Build</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Artifact Content Area */}
            <div className="flex-1 overflow-y-auto p-6 leading-relaxed">
              {isEditing ? (
                <div className="max-w-4xl mx-auto h-full">
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    className="w-full h-full bg-[#080d19]/80 border border-white/[0.08] rounded-2xl p-4 font-mono text-xs text-slate-100 placeholder-slate-500 resize-none focus:outline-none focus:border-cyan-500/50 leading-relaxed shadow-inner"
                    placeholder="Write markdown plan specifications..."
                  />
                </div>
              ) : (
                <div className="max-w-4xl mx-auto p-6 bg-[#080d1a]/50 rounded-3xl border border-white/[0.06] shadow-xl">
                  <MarkdownMessage content={selectedArtifact.content} msgId={selectedArtifact.id} />
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-500">
            <FileText size={32} className="mb-2 opacity-40" />
            <span>Select or create an artifact</span>
          </div>
        )}
      </div>
    </div>
  );
};
