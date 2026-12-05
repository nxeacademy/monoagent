import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  FileCode,
  Bot,
  Play,
  GitBranch,
  Settings,
  Terminal,
  Cpu,
  X,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { useTerminalStore } from '../../store/terminalStore';
import { SPECIALIST_REGISTRY } from '@shared/specialists';
import { SpecialistRole } from '@shared/types';

interface CommandItem {
  id: string;
  category: 'Files' | 'Specialists' | 'Scripts' | 'Git' | 'View' | 'Settings';
  title: string;
  subtitle?: string;
  icon: React.FC<{ size?: number; className?: string }>;
  action: () => void;
}

export const CommandPalette: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const {
    fileTree,
    openFile,
    activeProject,
    setActiveSidebarTab,
    toggleBottomOpen,
    setBottomPanelTab,
    openSettingsModal,
  } = useWorkspaceStore();
  const { setActiveSpecialist, nvidiaModels, setNvidiaModel } = useAgentStore();
  const { createTab } = useTerminalStore();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (e.shiftKey) {
          setQuery('> ');
        } else {
          setQuery('');
        }
        setIsOpen((prev) => !prev);
      } else if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
      setSelectedIndex(0);
    }
  }, [isOpen]);

  // Build commands
  const commands: CommandItem[] = [];

  // 1. Files
  const collectFiles = (nodes: any[]) => {
    for (const node of nodes) {
      if (!node.isDirectory) {
        commands.push({
          id: `file_${node.path}`,
          category: 'Files',
          title: node.name,
          subtitle: node.path,
          icon: FileCode,
          action: () => {
            openFile(node.path, node.name);
            setIsOpen(false);
          },
        });
      }
      if (node.children) collectFiles(node.children);
    }
  };
  collectFiles(fileTree);

  // 2. Specialists
  for (const spec of Object.values(SPECIALIST_REGISTRY)) {
    commands.push({
      id: `spec_${spec.role}`,
      category: 'Specialists',
      title: `Switch to ${spec.name}`,
      subtitle: spec.tagline,
      icon: Bot,
      action: () => {
        setActiveSpecialist(spec.role as SpecialistRole);
        setActiveSidebarTab('specialists');
        setIsOpen(false);
      },
    });
  }

  // 3. Quick Actions
  commands.push(
    {
      id: 'act_term',
      category: 'View',
      title: 'Open Terminal',
      subtitle: 'Toggle bottom terminal drawer',
      icon: Terminal,
      action: () => {
        setBottomPanelTab('terminal');
        setIsOpen(false);
      },
    },
    {
      id: 'act_preview',
      category: 'View',
      title: 'Open Live Preview Studio',
      subtitle: 'Open web preview on port 5173/3000',
      icon: Play,
      action: () => {
        setBottomPanelTab('preview');
        setIsOpen(false);
      },
    },
    {
      id: 'act_git_checkpoint',
      category: 'Git',
      title: 'Create Safety Git Checkpoint',
      subtitle: 'Save a restorable snapshot before AI edits',
      icon: GitBranch,
      action: async () => {
        if (activeProject) {
          await window.monoagent.git.createCheckpoint(activeProject.path, 'Palette Snapshot');
        }
        setIsOpen(false);
      },
    },
    {
      id: 'act_settings',
      category: 'Settings',
      title: 'Open Studio Settings & Control',
      subtitle: 'Floating window: NVIDIA Model Command Center — keys, models & roles (Ctrl+,)',
      icon: Settings,
      action: () => {
        setIsOpen(false);
        openSettingsModal();
      },
    }
  );

  const isActionOnly = query.startsWith('>');
  const cleanQ = (isActionOnly ? query.slice(1) : query).trim().toLowerCase();

  const filtered = cleanQ
    ? commands
        .filter((c) => {
          if (isActionOnly && c.category === 'Files') return false;
          return (
            c.title.toLowerCase().includes(cleanQ) ||
            c.subtitle?.toLowerCase().includes(cleanQ) ||
            c.category.toLowerCase().includes(cleanQ)
          );
        })
        .sort((a, b) => {
          if (!isActionOnly) {
            if (a.category === 'Files' && b.category !== 'Files') return -1;
            if (a.category !== 'Files' && b.category === 'Files') return 1;
          }
          return 0;
        })
        .slice(0, 30)
    : (isActionOnly ? commands.filter((c) => c.category !== 'Files') : commands).slice(0, 20);

  const handleKeyDownList = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % (filtered.length || 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filtered.length) % (filtered.length || 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[selectedIndex]) {
        filtered[selectedIndex].action();
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center pt-24 p-4">
      <div className="grad-border rounded-2xl max-w-xl w-full flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-100" style={{ ["--gb-fill" as any]: "rgba(5,11,26,0.98)" }}>
        {/* Input */}
        <div className="flex items-center gap-3 px-3.5 py-3 border-b border-[#1e293b] bg-[#090d16]">
          <Search size={16} className="text-cyan-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDownList}
            placeholder="Type a file name, specialist, or command (Ctrl+P / Ctrl+K)..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <button
            onClick={() => setIsOpen(false)}
            className="text-slate-500 hover:text-slate-300"
          >
            <X size={15} />
          </button>
        </div>

        {/* Results List */}
        <div className="max-h-80 overflow-y-auto p-1.5 flex flex-col gap-0.5">
          {filtered.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-6">No matching commands or files</div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={item.id}
                  onClick={item.action}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer text-xs transition-colors ${
                    isSelected ? 'bg-cyan-500/15 text-cyan-300' : 'text-slate-300 hover:bg-[#131b2e]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Icon size={14} className={isSelected ? 'text-cyan-400' : 'text-slate-500'} />
                    <span className="font-medium truncate">{item.title}</span>
                    {item.subtitle && (
                      <span className="text-[11px] text-slate-500 truncate max-w-xs">{item.subtitle}</span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider font-mono ml-2">
                    {item.category}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-3 py-1.5 bg-[#090d16] border-t border-[#1e293b] flex items-center justify-between text-[11px] text-slate-500 font-mono">
          <span>↑↓ to navigate</span>
          <span>Enter to execute</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
};

