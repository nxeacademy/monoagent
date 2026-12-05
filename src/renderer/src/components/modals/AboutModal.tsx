import React from 'react';
import { createPortal } from 'react-dom';
import { X, Crown, Award, Code2, Globe, ShieldCheck, Cpu } from 'lucide-react';

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const content = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in select-none">
      <div className="relative w-full max-w-md rounded-2xl bg-[#070b16] border border-cyan-500/40 shadow-2xl shadow-cyan-950/60 overflow-hidden font-sans">
        {/* Ambient Top Glow */}
        <div className="absolute -top-10 left-1/2 -translate-x-1/2 w-72 h-36 bg-gradient-to-b from-cyan-500/25 via-violet-600/15 to-transparent blur-3xl pointer-events-none" />

        {/* Header with Close */}
        <div className="flex items-center justify-between px-5 pt-4 pb-2 relative z-10">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
            <span className="text-xs font-mono font-bold tracking-widest text-cyan-400 uppercase">
              STUDIO INTELLIGENCE
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Emblem & Title */}
        <div className="flex flex-col items-center text-center px-6 pt-2 pb-4 relative z-10">
          {/* Logo Hex Emblem */}
          <div className="relative w-16 h-16 rounded-2xl bg-[#0b1222] border-2 border-cyan-400/60 flex items-center justify-center shadow-xl shadow-cyan-500/20 mb-3 group">
            <div className="absolute inset-0 rounded-2xl bg-gradient-to-tr from-cyan-500/30 via-indigo-500/20 to-purple-600/30 blur-md" />
            <svg
              className="w-9 h-9 text-cyan-400"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="12 2 2 7 2 17 12 22 22 17 22 7 12 2" />
              <polyline points="2 7 12 12 22 7" />
              <polyline points="12 22 12 12" />
            </svg>
          </div>

          <h2 className="text-lg font-black tracking-wider text-white font-mono flex items-center gap-2">
            <span>MONOAGENT</span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-950/80 text-cyan-300 border border-cyan-500/30">
              10th Gen
            </span>
          </h2>
          <p className="text-xs text-slate-400 font-mono mt-0.5">
            Autonomous AI Software Engineer Desktop Studio
          </p>
        </div>

        {/* Creator & Executive Leadership Card */}
        <div className="mx-5 mb-4 p-4 rounded-xl bg-gradient-to-br from-[#0c1328] via-[#090f20] to-[#060a14] border border-cyan-500/40 relative overflow-hidden shadow-lg shadow-cyan-950/30">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-tr from-cyan-500 via-indigo-600 to-purple-600 flex items-center justify-center text-white shadow-md shadow-cyan-500/30 shrink-0">
              <Crown size={22} className="text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-white tracking-wide">Imon Khan</span>
                <span className="px-1.5 py-0.2 rounded bg-amber-500/20 border border-amber-400/40 text-[9px] font-mono font-bold text-amber-300 uppercase">
                  Creator
                </span>
              </div>
              <div className="text-[11px] font-mono text-cyan-300 font-semibold tracking-wide">
                Founder & CEO • Lead Engineer
              </div>
            </div>
          </div>

          <div className="pt-2.5 border-t border-white/[0.08] flex flex-col gap-2 font-mono text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400 flex items-center gap-1.5">
                <Globe size={12} className="text-cyan-400" />
                Agency:
              </span>
              <span className="font-bold text-cyan-200 tracking-wider">OREXYB AG AGENCY</span>
            </div>

            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400 flex items-center gap-1.5">
                <Award size={12} className="text-violet-400" />
                Leadership Role:
              </span>
              <span className="text-slate-200 font-medium">Founder and CEO</span>
            </div>

            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400 flex items-center gap-1.5">
                <Code2 size={12} className="text-emerald-400" />
                Technical Role:
              </span>
              <span className="text-emerald-300 font-medium">Lead Engineer</span>
            </div>
          </div>
        </div>

        {/* System & Architecture Specs */}
        <div className="mx-5 mb-5 p-3 rounded-xl bg-black/40 border border-white/[0.06] flex flex-col gap-1.5 font-mono text-[11px]">
          <div className="flex items-center justify-between text-slate-400">
            <span>Engine:</span>
            <span className="text-slate-200 font-semibold">NVIDIA Core (multi-model, multi-key)</span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>Runtime:</span>
            <span className="text-slate-200">Electron 39 / React 18 / Node.js 22</span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>Security Model:</span>
            <span className="text-emerald-400 font-semibold">Zero-Trust Strict Jailing</span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#060913] border-t border-white/[0.06] flex items-center justify-between text-[11px] font-mono text-slate-400">
          <span>© 2026 OREXYB AG AGENCY</span>
          <button
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-cyan-950/60 hover:bg-cyan-900/60 text-cyan-300 border border-cyan-500/40 font-semibold transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
};

