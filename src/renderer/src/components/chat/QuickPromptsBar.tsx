import React from 'react';
import { Sparkles, Terminal, Shield, TestTube2, Compass } from 'lucide-react';

interface QuickPromptsBarProps {
  onSelectPrompt: (prompt: string) => void;
}

export const QuickPromptsBar: React.FC<QuickPromptsBarProps> = ({ onSelectPrompt }) => {
  const prompts = [
    {
      label: '/plan Blueprint',
      prompt: '/plan ',
      icon: Compass,
      accent: 'text-cyan-400',
    },
    {
      label: '/fix Bug Hunter',
      prompt:
        '/fix scan all project files for syntax errors, missing imports, unclosed tags, and repair them immediately.',
      icon: Shield,
      accent: 'text-rose-400',
    },
    {
      label: 'Run AutoTests',
      prompt: 'Run the workspace test suite, analyze failed assertions, and patch regressions.',
      icon: TestTube2,
      accent: 'text-emerald-400',
    },
    {
      label: 'Explain Architecture',
      prompt:
        'Scan the codebase, identify key entry points, contracts, state stores, and architecture structure.',
      icon: Sparkles,
      accent: 'text-amber-400',
    },
    {
      label: 'Dev Server & Preview',
      prompt:
        'Check package.json dev script, launch the local development server, and open the Live Preview studio.',
      icon: Terminal,
      accent: 'text-violet-400',
    },
  ];

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 py-1">
      {prompts.map((p) => {
        const Icon = p.icon;
        return (
          <button
            key={p.label}
            type="button"
            onClick={() => onSelectPrompt(p.prompt)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full backdrop-blur-md bg-white/[0.035] hover:bg-white/[0.08] text-slate-300 hover:text-white border border-white/[0.08] hover:border-cyan-400/40 text-[10.5px] font-medium transition-all cursor-pointer shadow-xs hover:shadow-[0_0_14px_rgba(6,182,212,0.18)]"
          >
            <Icon size={11} className={p.accent} />
            <span>{p.label}</span>
          </button>
        );
      })}
    </div>
  );
};

