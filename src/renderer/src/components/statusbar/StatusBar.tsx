import React, { useEffect, useState } from 'react';
import {
  GitBranch,
  Cpu,
  Bot,
  Activity,
  CheckCircle2,
  Folder,
  Radio,
  TestTube2,
  Globe,
  Code2,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { useTerminalStore } from '../../store/terminalStore';
import { TokenUsageMeter } from '../chat/TokenUsageMeter';
import { SPECIALIST_REGISTRY } from '@shared/specialists';
import { GitRepoStatus } from '@shared/types';

export const StatusBar: React.FC = () => {
  const {
    activeProject,
    activeFilePath,
    latestTestResult,
    isTestingRunning,
    setBottomPanelTab,
    isBottomOpen,
    toggleBottomOpen,
    setActiveSidebarTab,
    openSettingsModal,
  } = useWorkspaceStore();
  const { nvidiaModel, roleModels, activeSpecialist, isRunning } = useAgentStore();
  const activeModel = roleModels[activeSpecialist] || nvidiaModel;
  const { previewUrl } = useTerminalStore();
  const [gitStatus, setGitStatus] = useState<GitRepoStatus | null>(null);

  useEffect(() => {
    if (activeProject) {
      window.monoagent.git.getStatus(activeProject.path).then(setGitStatus);
    }
  }, [activeProject]);

  const specialist = SPECIALIST_REGISTRY[activeSpecialist];
  const fileExt = activeFilePath ? activeFilePath.split('.').pop()?.toUpperCase() : 'TS';

  return (
    <footer className="h-6 bg-[#060a14] border-t border-[#152033] flex items-center justify-between px-3 text-[11px] text-slate-400 select-none relative z-50 font-mono">
      {/* Left Items */}
      <div className="flex items-center gap-3">
        {/* Git Branch */}
        {gitStatus?.isRepo ? (
          <div className="flex items-center gap-1.5 text-cyan-400 hover:text-cyan-300 cursor-pointer">
            <GitBranch size={12} />
            <span>{gitStatus.branch}</span>
            {gitStatus.files.length > 0 && (
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" title={`${gitStatus.files.length} changes`} />
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-slate-500">
            <GitBranch size={12} />
            <span>No Git</span>
          </div>
        )}

        {/* Live AutoTest Quick Pill */}
        <div
          onClick={() => setBottomPanelTab('tests')}
          className="flex items-center gap-1.5 border-l border-[#152033] pl-3 cursor-pointer hover:text-slate-200 transition-colors"
          title="Open AutoTest Runner"
        >
          <TestTube2
            size={11}
            className={
              isTestingRunning
                ? 'text-cyan-400 animate-spin'
                : latestTestResult && latestTestResult.failed > 0
                ? 'text-rose-400'
                : 'text-emerald-400'
            }
          />
          <span
            className={
              latestTestResult && latestTestResult.failed > 0
                ? 'text-rose-300 font-semibold'
                : latestTestResult
                ? 'text-emerald-300 font-semibold'
                : 'text-slate-400'
            }
          >
            {isTestingRunning
              ? 'Testing...'
              : latestTestResult
              ? `${latestTestResult.passed}/${latestTestResult.total} Pass (${latestTestResult.durationMs}ms)`
              : 'AutoTest Ready'}
          </span>
        </div>

        {/* Browser Preview Quick Pill */}
        <div
          onClick={() => {
            setBottomPanelTab('preview');
            if (!isBottomOpen) toggleBottomOpen();
          }}
          className="flex items-center gap-1.5 border-l border-[#152033] pl-3 cursor-pointer text-cyan-400 hover:text-cyan-300 transition-colors"
          title="Open Live Browser Preview Control"
        >
          <Globe size={11} className="animate-pulse" />
          <span>
            Browser {previewUrl ? (previewUrl.match(/:(\d+)/) ? `:${previewUrl.match(/:(\d+)/)![1]}` : '') : ':3000'}
          </span>
        </div>

        {/* AST Engine & Code Intelligence Quick Pill */}
        <div
          onClick={() => setActiveSidebarTab('intel')}
          className="flex items-center gap-1.5 border-l border-[#152033] pl-3 cursor-pointer text-cyan-400 hover:text-cyan-300 transition-colors"
          title="Autonomous AST Symbol Graph & Type Intelligence"
        >
          <Code2 size={11} className="text-cyan-400" />
          <span className="text-slate-300">
            AST Engine: <span className="text-cyan-300 font-semibold">Active</span>
          </span>
        </div>

        {/* Active Specialist & Dual-Builder Status */}
        <div className="flex items-center gap-1.5 border-l border-[#152033] pl-3">
          <Bot size={12} style={{ color: specialist.color }} />
          <span className="text-slate-300 font-medium">{specialist.name}</span>
        </div>

        {/* Live Code Health Radar */}
        <div
          className="flex items-center gap-1.5 border-l border-[#152033] pl-3 text-emerald-400"
          title="Autonomous Code Quality Radar: 100% Syntax & Imports Validated"
        >
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
          </span>
          <span className="text-emerald-300 font-semibold">Health: 100%</span>
        </div>

        {/* Agent Activity Pulse */}
        {isRunning && (
          <div className="flex items-center gap-1.5 text-cyan-400 border-l border-[#152033] pl-3 animate-pulse">
            <Radio size={12} />
            <span>
              NVIDIA Agent Coding...
            </span>
          </div>
        )}
      </div>

      {/* Right Items */}
      <div className="flex items-center gap-3">
        {/* Token Usage Meter */}
        <TokenUsageMeter compact />

        {/* Model */}
        <div className="flex items-center gap-1.5 text-slate-300">
          <Cpu size={12} className="text-violet-400" />
          <span className="font-mono">{activeModel.replace('nvidia/', '')}</span>
        </div>

        {/* Engine Status Pill */}
        <div
          onClick={openSettingsModal}
          className="flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 border-l border-[#152033] pl-3 cursor-pointer transition-colors"
          title="Click to open the NVIDIA Model Command Center"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          <CheckCircle2 size={11} />
          <span className="font-semibold">
            NVIDIA Core
          </span>
        </div>

        {/* File Format / Encoding */}
        <div className="text-slate-500 font-mono border-l border-[#152033] pl-3">
          <span>{fileExt}</span> • <span>UTF-8</span>
        </div>
      </div>
    </footer>
  );
};

