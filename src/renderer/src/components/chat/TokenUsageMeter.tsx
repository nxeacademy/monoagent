import React, { useState, useRef, useEffect } from 'react';
import { Zap, RotateCcw, ShieldCheck, Sparkles, ChevronDown, CheckCircle2 } from 'lucide-react';
import { useAgentStore } from '../../store/agentStore';

interface TokenUsageMeterProps {
  compact?: boolean;
  align?: 'left' | 'right';
}

export const TokenUsageMeter: React.FC<TokenUsageMeterProps> = ({ compact = false, align = 'right' }) => {
  const {
    tokensUsed,
    promptTokens,
    completionTokens,
    resetTokens,
    nvidiaModel,
    roleModels,
    activeSpecialist,
    nvidiaModels,
  } = useAgentStore();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close popover when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const activeModelId = roleModels[activeSpecialist] || nvidiaModel;
  const activeModelDef = nvidiaModels.find((m) => m.id === activeModelId);
  const BUDGET = activeModelDef?.contextLimit || 131072;
  const percentage = Math.min(100, Math.round((tokensUsed / BUDGET) * 100));

  // Determine health color according to usage (1M scale)
  const getMeterColor = () => {
    if (percentage < 30) return 'from-emerald-400 to-cyan-400';
    if (percentage < 70) return 'from-cyan-400 to-blue-500';
    return 'from-amber-400 to-rose-500';
  };

  const formatTokens = (n: number) => {
    if (n < 1000) return `${n}`;
    if (n < 1000000) return `${(n / 1000).toFixed(1)}k`;
    return `${(n / 1000000).toFixed(2)}M`;
  };

  const formatBudget = (n: number) => {
    if (n >= 1000000) return `${(n / 1000000).toFixed(0)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(0)}k`;
    return `${n}`;
  };

  return (
    <div className="relative select-none" ref={containerRef}>
      {/* Cupertino / Pixel Glass Capsule Pill */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono transition-all duration-200 cursor-pointer border backdrop-blur-xl ${
          isOpen
            ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 shadow-[0_0_12px_rgba(6,182,212,0.25)]'
            : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] hover:border-cyan-500/30 text-slate-300'
        }`}
        title={`Token Telemetry: ${tokensUsed.toLocaleString()} tokens used (${percentage}% optimal budget). Click for breakdown.`}
      >
        <Zap
          size={11}
          className={`${
            tokensUsed > 0 ? 'text-cyan-400 animate-pulse' : 'text-slate-400'
          }`}
        />
        <span className="font-semibold text-cyan-300">
          {formatTokens(tokensUsed)} <span className="text-slate-400 font-normal">tok</span>
        </span>

        {/* Mini Real-Time Fuel Gauge Bar */}
        <div className="w-6 h-1.5 rounded-full bg-white/10 overflow-hidden shrink-0 border border-white/5">
          <div
            className={`h-full bg-gradient-to-r ${getMeterColor()} transition-all duration-500 rounded-full`}
            style={{ width: `${Math.max(8, percentage)}%` }}
          />
        </div>

        {!compact && (
          <span className="text-[9px] text-emerald-400/90 font-mono hidden sm:inline">
            {percentage < 50 ? 'Dense' : `${percentage}%`}
          </span>
        )}

        <ChevronDown
          size={9}
          className={`text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-cyan-300' : ''}`}
        />
      </button>

      {/* Floating Cupertino Dark Glass Popover */}
      {isOpen && (
        <div className={`absolute bottom-full ${align === 'left' ? 'left-0' : 'right-0'} mb-2 w-72 rounded-2xl bg-[#090f1d]/98 border border-white/[0.15] shadow-[0_25px_60px_rgba(0,0,0,0.9)] backdrop-blur-3xl z-[100] animate-in fade-in zoom-in-95 duration-150 p-3 flex flex-col gap-2.5 text-xs font-sans text-slate-200`}>
          {/* Header */}
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
            <div className="flex items-center gap-1.5">
              <Zap size={14} className="text-cyan-400" />
              <span className="font-semibold text-slate-100">Token Usage Meter</span>
            </div>
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-semibold">
              {formatBudget(BUDGET)} CONTEXT
            </span>
          </div>

          {/* Fuel Gauge & Context Budget */}
          <div className="flex flex-col gap-1 bg-white/[0.03] p-2 rounded-xl border border-white/[0.06]">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-slate-400">Context Budget:</span>
              <span className="text-cyan-300 font-semibold">
                {tokensUsed.toLocaleString()} / {BUDGET.toLocaleString()} ({percentage}%)
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-black/40 overflow-hidden border border-white/5">
              <div
                className={`h-full bg-gradient-to-r ${getMeterColor()} transition-all duration-300 rounded-full`}
                style={{ width: `${Math.max(4, percentage)}%` }}
              />
            </div>
            <span className="text-[9.5px] text-slate-400 pt-0.5">
              NVIDIA streaming telemetry with workspace tool execution.
            </span>
          </div>

          {/* Telemetry Breakdown Cards */}
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
            <div className="p-2 rounded-xl bg-white/[0.02] border border-white/[0.06] flex flex-col">
              <span className="text-slate-400 text-[10px]">Prompt (Input):</span>
              <span className="text-violet-300 font-bold text-xs">{promptTokens.toLocaleString()}</span>
            </div>
            <div className="p-2 rounded-xl bg-white/[0.02] border border-white/[0.06] flex flex-col">
              <span className="text-slate-400 text-[10px]">Completion (Code):</span>
              <span className="text-cyan-300 font-bold text-xs">{completionTokens.toLocaleString()}</span>
            </div>
            <div className="p-2 rounded-xl bg-white/[0.02] border border-white/[0.06] flex flex-col">
              <span className="text-slate-400 text-[10px]">Total Session:</span>
              <span className="text-slate-200 font-bold text-xs">{tokensUsed.toLocaleString()}</span>
            </div>
            <div className="p-2 rounded-xl bg-emerald-950/20 border border-emerald-500/20 flex flex-col">
              <span className="text-emerald-400 text-[10px]">Billing / Tier:</span>
              <span className="text-emerald-300 font-bold text-xs">
                NVIDIA API Key
              </span>
            </div>
          </div>

          {/* Efficiency Seal */}
          <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-cyan-950/20 border border-cyan-500/20 text-[10px] text-cyan-300">
            <ShieldCheck size={12} className="text-cyan-400 shrink-0" />
            <span>Direct AST-scoped prompting saves context overhead.</span>
          </div>

          {/* Reset Counter Button */}
          <button
            type="button"
            onClick={() => {
              resetTokens();
              setIsOpen(false);
            }}
            className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 hover:text-white transition-all text-[11px] font-medium border border-white/[0.08] cursor-pointer"
          >
            <RotateCcw size={11} />
            <span>Reset Token Counter</span>
          </button>
        </div>
      )}
    </div>
  );
};
