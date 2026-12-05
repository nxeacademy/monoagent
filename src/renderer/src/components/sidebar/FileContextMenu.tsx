import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  FilePlus,
  FolderPlus,
  Trash2,
  Copy,
  ExternalLink,
  FileCode,
  Pencil,
  Files,
  MessageSquarePlus,
} from 'lucide-react';
import { FileNode } from '@shared/types';

interface FileContextMenuProps {
  x: number;
  y: number;
  node: FileNode;
  onClose: () => void;
  onNewFile: (targetDir: string) => void;
  onNewFolder: (targetDir: string) => void;
  onDelete: (node: FileNode) => void;
  onRename?: (node: FileNode) => void;
  onDuplicate?: (node: FileNode) => void;
  onAddToChatContext?: (node: FileNode) => void;
}

export const FileContextMenu: React.FC<FileContextMenuProps> = ({
  x,
  y,
  node,
  onClose,
  onNewFile,
  onNewFolder,
  onDelete,
  onRename,
  onDuplicate,
  onAddToChatContext,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const targetDir = node.isDirectory ? node.path : node.path.replace(/[\\/][^\\/]+$/, '');

  const handleCopyPath = () => {
    navigator.clipboard.writeText(node.path);
    onClose();
  };

  const handleCopyRelative = () => {
    const rel = node.path.split(/[\\/]/).slice(-2).join('/');
    navigator.clipboard.writeText(rel);
    onClose();
  };

  const handleReveal = () => {
    window.monoagent.fs.revealInExplorer(node.path);
    onClose();
  };

  // Adjust coordinates so menu doesn't get clipped by window edges
  const menuWidth = 240;
  const adjustedX = Math.max(8, Math.min(x, window.innerWidth - menuWidth - 12));
  const adjustedY = Math.max(8, Math.min(y, window.innerHeight - 300));

  const menuNode = (
    <div
      ref={menuRef}
      style={{ left: `${adjustedX}px`, top: `${adjustedY}px` }}
      className="fixed z-[999999] w-60 min-w-[240px] bg-[#090d18]/98 border border-white/[0.14] rounded-xl shadow-[0_16px_50px_rgba(0,0,0,0.9)] p-1.5 text-xs text-slate-200 select-none backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-100 font-sans shrink-0"
    >
      <button
        onClick={() => {
          onNewFile(targetDir);
          onClose();
        }}
        className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-cyan-500/20 hover:text-cyan-200 text-left transition-colors cursor-pointer whitespace-nowrap"
      >
        <FilePlus size={14} className="text-cyan-400 shrink-0" />
        <span className="font-medium">New File</span>
      </button>

      <button
        onClick={() => {
          onNewFolder(targetDir);
          onClose();
        }}
        className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-amber-500/20 hover:text-amber-200 text-left transition-colors cursor-pointer whitespace-nowrap"
      >
        <FolderPlus size={14} className="text-amber-400 shrink-0" />
        <span className="font-medium">New Folder</span>
      </button>

      <div className="my-1 border-t border-white/[0.08]" />

      {onRename && (
        <button
          onClick={() => {
            onRename(node);
            onClose();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-white/[0.08] hover:text-slate-100 text-left transition-colors cursor-pointer whitespace-nowrap"
        >
          <Pencil size={14} className="text-slate-400 shrink-0" />
          <span className="font-medium">Rename...</span>
          <span className="ml-auto text-[10px] text-slate-500 font-mono">F2</span>
        </button>
      )}

      {onDuplicate && !node.isDirectory && (
        <button
          onClick={() => {
            onDuplicate(node);
            onClose();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-white/[0.08] hover:text-slate-100 text-left transition-colors cursor-pointer whitespace-nowrap"
        >
          <Files size={14} className="text-slate-400 shrink-0" />
          <span className="font-medium">Duplicate</span>
        </button>
      )}

      {onAddToChatContext && !node.isDirectory && (
        <button
          onClick={() => {
            onAddToChatContext(node);
            onClose();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-cyan-500/15 hover:text-cyan-200 text-left transition-colors cursor-pointer whitespace-nowrap"
        >
          <MessageSquarePlus size={14} className="text-cyan-400 shrink-0" />
          <span className="font-medium">Add to Chat Context</span>
        </button>
      )}

      <button
        onClick={handleCopyPath}
        className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-white/[0.08] hover:text-slate-100 text-left transition-colors cursor-pointer whitespace-nowrap"
      >
        <Copy size={14} className="text-slate-400 shrink-0" />
        <span className="font-medium">Copy Path</span>
      </button>

      <button
        onClick={handleCopyRelative}
        className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-white/[0.08] hover:text-slate-100 text-left transition-colors cursor-pointer whitespace-nowrap"
      >
        <FileCode size={14} className="text-slate-400 shrink-0" />
        <span className="font-medium">Copy Relative Path</span>
      </button>

      <button
        onClick={handleReveal}
        className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-white/[0.08] hover:text-slate-100 text-left transition-colors cursor-pointer whitespace-nowrap"
      >
        <ExternalLink size={14} className="text-slate-400 shrink-0" />
        <span className="font-medium">Reveal in File Explorer</span>
      </button>

      <div className="my-1 border-t border-white/[0.08]" />

      <button
        onClick={() => {
          onDelete(node);
          onClose();
        }}
        className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg hover:bg-rose-500/20 hover:text-rose-200 text-left text-rose-400 transition-colors cursor-pointer whitespace-nowrap"
      >
        <Trash2 size={14} className="shrink-0" />
        <span className="font-medium">Delete</span>
      </button>
    </div>
  );

  return createPortal(menuNode, document.body);
};
