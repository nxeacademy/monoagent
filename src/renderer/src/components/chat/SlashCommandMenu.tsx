import React from 'react';
import {
  ListChecks,
  Bug,
  CheckCircle2,
  ShieldCheck,
  BookOpen,
  GitBranch,
  Play,
  Sparkles,
  Layers,
  Layout,
  RefreshCw,
  Shield,
  GitCompare,
  Archive,
  Globe,
  Camera,
} from 'lucide-react';

interface SlashCommandItem {
  command: string;
  label: string;
  description: string;
  icon: React.FC<{ size?: number; className?: string }>;
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    command: '/architect',
    label: 'Architect & Scaffold',
    description: 'System design, schema contracts & modular project scaffolding',
    icon: Layers,
  },
  {
    command: '/ui',
    label: 'UI Virtuoso',
    description: 'Production-grade React 19, Tailwind v4 & pixel-perfect glass UI',
    icon: Layout,
  },
  {
    command: '/refactor',
    label: 'Smart Refactor',
    description: 'Clean Architecture, SOLID & atomic multi-file refactoring',
    icon: RefreshCw,
  },
  {
    command: '/test',
    label: 'Test-Driven Autopilot',
    description: 'Self-healing unit tests, edge-case validation & regression defense',
    icon: CheckCircle2,
  },
  {
    command: '/audit',
    label: 'Security & Hardening Audit',
    description: 'OWASP vulnerability scanning, sanitization & runtime defense',
    icon: Shield,
  },
  {
    command: '/fix',
    label: 'Bug Investigator & Repair',
    description: 'Stack trace dissection, compiler diagnosis & surgical bug repair',
    icon: Bug,
  },
  {
    command: '/plan',
    label: 'Toggle Plan Mode (read-only)',
    description: 'Agent explores and plans only — no file edits until you turn it off',
    icon: ListChecks,
  },
  {
    command: '/spec',
    label: 'Spec Mode (Kiro-style)',
    description: 'Requirements → design → tasks with approval gates, in the Command Center',
    icon: ListChecks,
  },
  {
    command: '/review',
    label: 'Quality & Code Standards Review',
    description: 'Review code standards, architectural compliance, and performance',
    icon: ShieldCheck,
  },
  {
    command: '/checkpoint',
    label: 'Create Safety Checkpoint',
    description: 'Save a restorable git snapshot before making code changes',
    icon: GitBranch,
  },
  {
    command: '/browser',
    label: 'Browser Control & Live Viewport',
    description: 'Navigate live browser, test responsive layouts & inspect DOM elements',
    icon: Globe,
  },
  {
    command: '/screenshot',
    label: 'Snapshot Browser to Chat',
    description: 'Capture instant HD preview screenshot for visual AI inspection & debugging',
    icon: Camera,
  },
  {
    command: '/preview',
    label: 'Launch Live Preview Studio',
    description: 'Start dev server and open Chromium Live Preview browser',
    icon: Play,
  },
  {
    command: '/compact',
    label: 'Compact Context Window',
    description: 'Summarize previous turns, prune token bloat, and save context budget',
    icon: Archive,
  },
  {
    command: '/diff',
    label: 'Composer Multi-File Diff',
    description: 'Open side-by-side multi-file review with 1-click Accept All Changes',
    icon: GitCompare,
  },
  {
    command: '/doc',
    label: 'Generate Documentation',
    description: 'Create technical specs, API docs, and update README',
    icon: BookOpen,
  },
  {
    command: '/clear',
    label: 'New Chat Session',
    description: 'Save current chat thread and start a clean session',
    icon: Archive,
  },
];

export function filterSlashCommands(filter: string): SlashCommandItem[] {
  const query = (filter || '').replace(/^\//, '').toLowerCase();
  return SLASH_COMMANDS.filter(
    (c) => c.command.toLowerCase().includes(query) || c.label.toLowerCase().includes(query)
  );
}

interface SlashCommandMenuProps {
  filter: string;
  onSelect: (cmd: SlashCommandItem) => void;
  onClose: () => void;
  selectedIndex: number;
}

export const SlashCommandMenu: React.FC<SlashCommandMenuProps> = ({
  filter,
  onSelect,
  selectedIndex,
}) => {
  const matching = filterSlashCommands(filter);

  if (matching.length === 0) return null;

  return (
    <div className="grad-border absolute bottom-full left-0 mb-2 w-80 rounded-xl overflow-hidden z-40 backdrop-blur-md" style={{ ["--gb-fill" as any]: "rgba(5,11,26,0.97)" }}>
      <div className="px-3 py-1.5 bg-[#090d16] border-b border-[#1e293b] text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
        <Sparkles size={11} className="text-cyan-400" />
        <span>Slash Commands</span>
      </div>
      <div className="max-h-60 overflow-y-auto p-1 flex flex-col gap-0.5">
        {matching.map((cmd, idx) => {
          const Icon = cmd.icon;
          const isSelected = idx === selectedIndex;
          return (
            <div
              key={cmd.command}
              onClick={() => onSelect(cmd)}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer text-xs transition-colors ${
                isSelected ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-300 hover:bg-[#131b2e]'
              }`}
            >
              <div className="w-6 h-6 rounded flex items-center justify-center bg-[#131b2e] text-cyan-400 shrink-0">
                <Icon size={13} />
              </div>
              <div className="flex flex-col truncate">
                <span className="font-mono font-semibold text-slate-100">{cmd.command}</span>
                <span className="text-[10px] text-slate-400 truncate">{cmd.description}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

