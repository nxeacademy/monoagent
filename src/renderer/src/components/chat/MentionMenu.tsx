import React, { useEffect, useRef } from 'react';
import { Bot, FileCode, FileCode2, FileJson, FileText, Code2, Sparkles } from 'lucide-react';
import { SPECIALIST_REGISTRY } from '@shared/specialists';
import { SpecialistRole } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';

interface MentionMenuProps {
  filter: string;
  onSelectSpecialist: (role: SpecialistRole) => void;
  onSelectFile: (filePath: string, fileName: string) => void;
  onClose: () => void;
}

export const MentionMenu: React.FC<MentionMenuProps> = ({
  filter,
  onSelectSpecialist,
  onSelectFile,
  onClose,
}) => {
  const { fileTree } = useWorkspaceStore();
  const menuRef = useRef<HTMLDivElement>(null);

  // Extract flat list of files from tree
  const allFiles: { path: string; name: string }[] = [];
  const collectFiles = (nodes: any[]) => {
    for (const node of nodes) {
      if (!node.isDirectory) {
        allFiles.push({ path: node.path, name: node.name });
      }
      if (node.children) {
        collectFiles(node.children);
      }
    }
  };
  collectFiles(fileTree);

  const cleanFilter = filter.replace(/^@/, '').toLowerCase();

  // Filter specialists
  const matchingSpecialists = Object.values(SPECIALIST_REGISTRY).filter(
    (s) =>
      s.role.toLowerCase().includes(cleanFilter) ||
      s.name.toLowerCase().includes(cleanFilter)
  );

  // Filter files
  const matchingFiles = allFiles
    .filter((f) => f.name.toLowerCase().includes(cleanFilter))
    .slice(0, 8);

  const getFileIcon = (name: string) => {
    const ext = name.split('.').pop()?.toLowerCase();
    if (ext === 'tsx' || ext === 'jsx') return <FileCode2 size={12} className="text-cyan-400" />;
    if (ext === 'ts' || ext === 'js') return <FileCode size={12} className="text-blue-400" />;
    if (ext === 'json') return <FileJson size={12} className="text-amber-400" />;
    if (ext === 'md' || ext === 'txt') return <FileText size={12} className="text-violet-400" />;
    return <Code2 size={12} className="text-slate-400" />;
  };

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [onClose]);

  const specialMentions = [
    { token: '@git', desc: 'Live git status & changed files' },
    { token: '@docs', desc: 'Project docs (MONOAGENT.md / README / AGENTS.md)' },
    { token: '@terminal', desc: 'Recent terminal output' },
    { token: '@web', desc: 'Fetch a URL: @web https://…' },
  ].filter((s) => s.token.replace('@', '').includes(cleanFilter) || cleanFilter === '');

  if (matchingSpecialists.length === 0 && matchingFiles.length === 0 && specialMentions.length === 0 && cleanFilter !== '') {
    return null;
  }

  return (
    <div
      ref={menuRef}
      className="absolute bottom-full left-3 mb-2 w-72 max-h-64 bg-[#090d18] border border-cyan-500/30 rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.8)] p-1 text-xs select-none z-50 overflow-y-auto backdrop-blur-2xl animate-in fade-in slide-in-from-bottom-2 duration-100"
    >
      {/* Codebase Global Context Option */}
      {('codebase'.includes(cleanFilter) || cleanFilter === '') && (
        <div className="flex flex-col gap-0.5 mb-1">
          <div className="px-2 py-1 text-[9px] font-bold text-slate-500 uppercase tracking-wider font-mono">
            Global Index Context
          </div>
          <div
            onClick={() => onSelectFile('@codebase', 'Full Codebase Index')}
            className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-cyan-950/30 hover:bg-cyan-500/20 border border-cyan-500/30 cursor-pointer text-cyan-200 transition-colors"
          >
            <Sparkles size={12} className="text-cyan-400 shrink-0" />
            <div className="flex flex-col min-w-0">
              <span className="font-semibold text-cyan-300 text-[11px] font-mono">@codebase</span>
              <span className="text-[9px] text-slate-400 truncate">AST symbol index & architecture blueprint</span>
            </div>
          </div>
        </div>
      )}

      {/* Special context mentions (@git @docs @terminal @web) */}
      {specialMentions.length > 0 && (
        <div className="flex flex-col gap-0.5 mb-1">
          <div className="px-2 py-1 text-[9px] font-bold text-slate-500 uppercase tracking-wider font-mono">
            Context Attachments
          </div>
          {specialMentions.map((s) => (
            <div
              key={s.token}
              onClick={() => onSelectFile(s.token, s.token)}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-cyan-500/20 cursor-pointer text-slate-200 transition-colors"
            >
              <Sparkles size={12} className="text-cyan-400 shrink-0" />
              <div className="flex flex-col min-w-0">
                <span className="font-semibold text-cyan-300 text-[11px] font-mono">{s.token}</span>
                <span className="text-[9px] text-slate-400 truncate">{s.desc}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Specialists Section */}
      {matchingSpecialists.length > 0 && (
        <div className="flex flex-col gap-0.5 mb-1">
          <div className="px-2 py-1 text-[9px] font-bold text-slate-500 uppercase tracking-wider font-mono">
            Specialist Agents
          </div>
          {matchingSpecialists.map((spec) => (
            <div
              key={spec.role}
              onClick={() => onSelectSpecialist(spec.role as SpecialistRole)}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-cyan-500/20 cursor-pointer text-slate-200 transition-colors"
            >
              <div
                className="w-4 h-4 rounded flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: spec.color }}
              >
                <Bot size={10} />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-semibold text-slate-100 text-[11px] truncate">
                  @{spec.role}
                </span>
                <span className="text-[9px] text-slate-400 truncate">{spec.name}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Files Section */}
      {matchingFiles.length > 0 && (
        <div className="flex flex-col gap-0.5 pt-1 border-t border-white/[0.06]">
          <div className="px-2 py-1 text-[9px] font-bold text-slate-500 uppercase tracking-wider font-mono">
            Workspace Files
          </div>
          {matchingFiles.map((file) => (
            <div
              key={file.path}
              onClick={() => onSelectFile(file.path, file.name)}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-cyan-500/20 cursor-pointer text-slate-200 transition-colors"
            >
              {getFileIcon(file.name)}
              <span className="font-mono text-[11px] text-slate-300 truncate">
                @{file.name}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

