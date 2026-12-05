import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ChevronRight,
  ChevronDown,
  FolderOpen,
  RefreshCw,
  FilePlus,
  FolderPlus,
  Trash2,
  Copy,
  Check,
  Search,
  X,
  ChevronsDownUp,
  Pencil,
  Crosshair,
  FolderKanban,
} from 'lucide-react';
import { FileNode } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { FileContextMenu } from './FileContextMenu';
import { ConfirmModal } from '../modals/ConfirmModal';
import { FileIcon } from './FileIcon';
import { WaveBackground } from '../WaveBackground';

type GitBadgeType = 'modified' | 'added' | 'untracked';

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase();
}

function resolveCompactNode(
  node: FileNode,
  compactFolders: boolean
): { displayName: string; targetNode: FileNode } {
  if (!compactFolders || !node.isDirectory) {
    return { displayName: node.name, targetNode: node };
  }
  const segments = [node.name];
  let curr = node;
  while (
    curr.isDirectory &&
    curr.children &&
    curr.children.length === 1 &&
    curr.children[0].isDirectory
  ) {
    curr = curr.children[0];
    segments.push(curr.name);
  }
  return { displayName: segments.join('/'), targetNode: curr };
}

function getFolderDirtyState(
  dirPath: string,
  gitStatusMap: Record<string, GitBadgeType>
): GitBadgeType | null {
  const prefix = normalizePath(dirPath).replace(/\/$/, '') + '/';
  let hasUntracked = false;
  for (const [p, status] of Object.entries(gitStatusMap)) {
    if (p.startsWith(prefix)) {
      if (status === 'modified') return 'modified';
      hasUntracked = true;
    }
  }
  return hasUntracked ? 'untracked' : null;
}

function sortTreeNodes(nodes: FileNode[]): FileNode[] {
  return [...nodes].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

function flattenVisiblePaths(
  nodes: FileNode[],
  expandedMap: Record<string, boolean>,
  compactFolders: boolean,
  filter: string
): FileNode[] {
  const out: FileNode[] = [];
  const q = filter.trim().toLowerCase();

  const matches = (n: FileNode): boolean => {
    if (!q) return true;
    if (n.name.toLowerCase().includes(q)) return true;
    return n.children ? n.children.some(matches) : false;
  };

  for (const raw of sortTreeNodes(nodes)) {
    const { targetNode } = resolveCompactNode(raw, compactFolders && !q);
    if (q && !matches(raw) && !matches(targetNode)) continue;
    out.push(targetNode);
    const isExpanded = Boolean(q) || Boolean(expandedMap[targetNode.path]);
    if (targetNode.isDirectory && isExpanded && targetNode.children) {
      out.push(...flattenVisiblePaths(targetNode.children, expandedMap, compactFolders, filter));
    }
  }
  return out;
}

interface FileTreeItemProps {
  node: FileNode;
  level: number;
  filter: string;
  compactFolders: boolean;
  expandedMap: Record<string, boolean>;
  onToggleExpand: (dirPath: string) => void;
  focusedPath: string | null;
  onFocusNode: (path: string) => void;
  gitStatusMap: Record<string, GitBadgeType>;
  onContextMenu: (e: React.MouseEvent, node: FileNode) => void;
  onDeleteRequest: (node: FileNode) => void;
  renamingNode: FileNode | null;
  onStartRename: (node: FileNode) => void;
  onCommitRename: (node: FileNode, newName: string) => Promise<void>;
  onCancelRename: () => void;
  creatingInDir: string | null;
  creatingType: 'file' | 'folder' | null;
  onCommitCreate: (dirPath: string, name: string, isFolder: boolean) => Promise<void>;
  onCancelCreate: () => void;
  onStartCreateInDir: (dirPath: string, type: 'file' | 'folder') => void;
  dragOverDir: string | null;
  onDragOverDir: (dirPath: string | null) => void;
  onMoveNode: (sourcePath: string, targetDirPath: string) => Promise<void>;
}

const INDENT_STEP = 11;
const BASE_PADDING = 8;

const FileTreeItem: React.FC<FileTreeItemProps> = ({
  node,
  level,
  filter,
  compactFolders,
  expandedMap,
  onToggleExpand,
  focusedPath,
  onFocusNode,
  gitStatusMap,
  onContextMenu,
  onDeleteRequest,
  renamingNode,
  onStartRename,
  onCommitRename,
  onCancelRename,
  creatingInDir,
  creatingType,
  onCommitCreate,
  onCancelCreate,
  onStartCreateInDir,
  dragOverDir,
  onDragOverDir,
  onMoveNode,
}) => {
  const q = filter.trim().toLowerCase();
  const { displayName, targetNode } = useMemo(
    () => resolveCompactNode(node, compactFolders && !q),
    [node, compactFolders, q]
  );

  const [copied, setCopied] = useState(false);
  const [tempRenameName, setTempRenameName] = useState(targetNode.name);
  const [inlineCreateName, setInlineCreateName] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);
  const createInputRef = useRef<HTMLInputElement>(null);

  const { openFile, activeFilePath } = useWorkspaceStore();
  const isOpen = Boolean(q) || Boolean(expandedMap[targetNode.path]);
  const isSelected = activeFilePath === targetNode.path;
  const isFocused = focusedPath === targetNode.path;
  const isRenaming = renamingNode?.path === targetNode.path;
  const isCreatingHere = targetNode.isDirectory && creatingInDir === targetNode.path;
  const isDropTarget = targetNode.isDirectory && dragOverDir === targetNode.path;

  useEffect(() => {
    if (isRenaming) {
      setTempRenameName(targetNode.name);
      setTimeout(() => {
        if (renameInputRef.current) {
          renameInputRef.current.focus();
          const dotIdx = targetNode.name.lastIndexOf('.');
          if (dotIdx > 0 && !targetNode.isDirectory) {
            renameInputRef.current.setSelectionRange(0, dotIdx);
          } else {
            renameInputRef.current.select();
          }
        }
      }, 20);
    }
  }, [isRenaming, targetNode.name, targetNode.isDirectory]);

  useEffect(() => {
    if (isCreatingHere) {
      setInlineCreateName('');
      setTimeout(() => createInputRef.current?.focus(), 20);
    }
  }, [isCreatingHere]);

  const hasMatch = useCallback(
    (n: FileNode): boolean => {
      if (!q) return true;
      if (n.name.toLowerCase().includes(q)) return true;
      return n.children ? n.children.some(hasMatch) : false;
    },
    [q]
  );

  if (q && !node.name.toLowerCase().includes(q) && !hasMatch(node)) {
    return null;
  }

  const normPath = normalizePath(targetNode.path);
  const gitStatus = targetNode.isDirectory
    ? getFolderDirtyState(targetNode.path, gitStatusMap)
    : gitStatusMap[normPath];

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onFocusNode(targetNode.path);
    if (isRenaming) return;
    if (targetNode.isDirectory) {
      onToggleExpand(targetNode.path);
    } else {
      openFile(targetNode.path, targetNode.name);
    }
  };

  const handleCopyPath = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(targetNode.path);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const sortedChildren = useMemo(
    () => (targetNode.children ? sortTreeNodes(targetNode.children) : []),
    [targetNode.children]
  );

  return (
    <div>
      <div
        data-tree-path={targetNode.path}
        draggable={!isRenaming}
        onDragStart={(e) => {
          e.stopPropagation();
          e.dataTransfer.setData('text/monoagent-path', targetNode.path);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          if (!targetNode.isDirectory) return;
          if (e.dataTransfer.types.includes('text/monoagent-path')) {
            e.preventDefault();
            e.stopPropagation();
            if (dragOverDir !== targetNode.path) onDragOverDir(targetNode.path);
          }
        }}
        onDragLeave={(e) => {
          e.stopPropagation();
          if (dragOverDir === targetNode.path) onDragOverDir(null);
        }}
        onDrop={(e) => {
          const srcPath = e.dataTransfer.getData('text/monoagent-path');
          if (srcPath && targetNode.isDirectory) {
            e.preventDefault();
            e.stopPropagation();
            onDragOverDir(null);
            onMoveNode(srcPath, targetNode.path);
          }
        }}
        onClick={handleClick}
        onContextMenu={(e) => {
          onFocusNode(targetNode.path);
          onContextMenu(e, targetNode);
        }}
        style={{ paddingLeft: `${level * INDENT_STEP + BASE_PADDING}px` }}
        className={`group/row relative h-[22px] flex items-center justify-between pr-1.5 text-[12px] cursor-pointer select-none transition-colors ${
          isDropTarget
            ? 'bg-cyan-500/25 ring-1 ring-cyan-400/70 text-white'
            : isSelected
              ? 'bg-[#0e2a47]/90 text-white font-medium'
              : isFocused
                ? 'bg-white/[0.06] text-slate-100'
                : 'text-slate-300 hover:bg-white/[0.045] hover:text-slate-100'
        }`}
        title={targetNode.path}
      >
        {/* Clean VS Code Indent Guides */}
        {Array.from({ length: level }).map((_, idx) => (
          <span
            key={idx}
            aria-hidden="true"
            style={{ left: `${idx * INDENT_STEP + BASE_PADDING + 5}px` }}
            className="absolute top-0 bottom-0 w-px bg-white/[0.07] group-hover/row:bg-white/[0.12] pointer-events-none"
          />
        ))}

        {/* Active Row Left Indicator */}
        {isSelected && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-0 bottom-0 w-[2px] bg-cyan-400"
          />
        )}

        <div className="flex items-center gap-1 min-w-0 flex-1">
          {targetNode.isDirectory ? (
            <ChevronRight
              size={12}
              className={`shrink-0 transition-transform duration-100 ${
                isOpen ? 'rotate-90 text-slate-300' : 'text-slate-500 group-hover/row:text-slate-300'
              }`}
            />
          ) : (
            <span className="w-3 shrink-0" />
          )}

          <FileIcon
            name={targetNode.name}
            isDirectory={targetNode.isDirectory}
            isOpen={isOpen}
            size={14}
          />

          {isRenaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onCommitRename(targetNode, tempRenameName);
              }}
              className="flex-1 min-w-0"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                ref={renameInputRef}
                type="text"
                value={tempRenameName}
                onChange={(e) => setTempRenameName(e.target.value)}
                onBlur={() => onCommitRename(targetNode, tempRenameName)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    onCancelRename();
                  }
                }}
                className="w-full h-[18px] bg-[#040812] border border-cyan-400 rounded-xs px-1 text-[11.5px] text-cyan-100 font-sans focus:outline-none"
              />
            </form>
          ) : (
            <span
              className={`truncate leading-none ${
                gitStatus === 'modified'
                  ? 'text-amber-300'
                  : gitStatus === 'untracked'
                    ? 'text-emerald-300'
                    : ''
              }`}
            >
              {displayName}
            </span>
          )}
        </div>

        {/* Git Decoration (hidden while hovered if action bar displays cleanly over right edge) */}
        {gitStatus && !isRenaming && (
          <span
            className={`shrink-0 ml-1 group-hover/row:hidden font-mono font-bold ${
              targetNode.isDirectory
                ? `w-1.5 h-1.5 rounded-full mr-0.5 ${
                    gitStatus === 'modified' ? 'bg-amber-400' : 'bg-emerald-400'
                  }`
                : `text-[10px] ${
                    gitStatus === 'modified' ? 'text-amber-400' : 'text-emerald-400'
                  }`
            }`}
          >
            {targetNode.isDirectory ? '' : gitStatus === 'modified' ? 'M' : 'U'}
          </span>
        )}

        {/* Hover Quick Actions — `hidden` when idle so 100% of width goes to filename */}
        {!isRenaming && (
          <div className="hidden group-hover/row:flex items-center gap-0.5 shrink-0 pl-1 bg-[#0b1322]/95 rounded">
            {targetNode.isDirectory ? (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartCreateInDir(targetNode.path, 'file');
                  }}
                  className="p-0.5 text-slate-400 hover:text-cyan-300 rounded cursor-pointer"
                  title="New File..."
                >
                  <FilePlus size={11} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartCreateInDir(targetNode.path, 'folder');
                  }}
                  className="p-0.5 text-slate-400 hover:text-amber-300 rounded cursor-pointer"
                  title="New Folder..."
                >
                  <FolderPlus size={11} />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onStartRename(targetNode);
                }}
                className="p-0.5 text-slate-400 hover:text-cyan-300 rounded cursor-pointer"
                title="Rename (F2)"
              >
                <Pencil size={11} />
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyPath}
              className="p-0.5 text-slate-400 hover:text-cyan-300 rounded cursor-pointer"
              title="Copy Path"
            >
              {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteRequest(targetNode);
              }}
              className="p-0.5 text-slate-400 hover:text-rose-400 rounded cursor-pointer"
              title="Delete (Del)"
            >
              <Trash2 size={11} />
            </button>
          </div>
        )}
      </div>

      {/* Nested Children (ZERO double-margin!) */}
      {targetNode.isDirectory && isOpen && (
        <div>
          {isCreatingHere && (
            <div
              style={{ paddingLeft: `${(level + 1) * INDENT_STEP + BASE_PADDING}px` }}
              className="flex items-center gap-1.5 h-[24px] pr-2 bg-cyan-950/30 border-y border-cyan-500/40"
            >
              {creatingType === 'folder' ? (
                <FolderPlus size={12} className="text-amber-400 shrink-0" />
              ) : (
                <FilePlus size={12} className="text-cyan-400 shrink-0" />
              )}
              <input
                ref={createInputRef}
                type="text"
                value={inlineCreateName}
                onChange={(e) => setInlineCreateName(e.target.value)}
                placeholder={creatingType === 'folder' ? 'folder name…' : 'file.ts…'}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onCommitCreate(targetNode.path, inlineCreateName, creatingType === 'folder');
                  }
                  if (e.key === 'Escape') onCancelCreate();
                }}
                onBlur={() => {
                  if (inlineCreateName.trim()) {
                    onCommitCreate(targetNode.path, inlineCreateName, creatingType === 'folder');
                  } else {
                    onCancelCreate();
                  }
                }}
                className="flex-1 bg-transparent text-[11.5px] text-cyan-100 focus:outline-none placeholder-slate-500"
              />
            </div>
          )}

          {sortedChildren.map((child) => (
            <FileTreeItem
              key={child.path}
              node={child}
              level={level + 1}
              filter={filter}
              compactFolders={compactFolders}
              expandedMap={expandedMap}
              onToggleExpand={onToggleExpand}
              focusedPath={focusedPath}
              onFocusNode={onFocusNode}
              gitStatusMap={gitStatusMap}
              onContextMenu={onContextMenu}
              onDeleteRequest={onDeleteRequest}
              renamingNode={renamingNode}
              onStartRename={onStartRename}
              onCommitRename={onCommitRename}
              onCancelRename={onCancelRename}
              creatingInDir={creatingInDir}
              creatingType={creatingType}
              onCommitCreate={onCommitCreate}
              onCancelCreate={onCancelCreate}
              onStartCreateInDir={onStartCreateInDir}
              dragOverDir={dragOverDir}
              onDragOverDir={onDragOverDir}
              onMoveNode={onMoveNode}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const FileExplorer: React.FC = () => {
  const {
    activeProject,
    fileTree,
    refreshFileTree,
    openFiles,
    activeFilePath,
    openFile,
    closeFile,
    setActiveProject,
  } = useWorkspaceStore();

  const { addContextFile } = useAgentStore();

  const [filterQuery, setFilterQuery] = useState('');
  const [compactFolders, setCompactFolders] = useState(true);
  const [openEditorsCollapsed, setOpenEditorsCollapsed] = useState(false);
  const [workspaceCollapsed, setWorkspaceCollapsed] = useState(false);
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [gitStatusMap, setGitStatusMap] = useState<Record<string, GitBadgeType>>({});
  const [nodeToDelete, setNodeToDelete] = useState<FileNode | null>(null);
  const [renamingNode, setRenamingNode] = useState<FileNode | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dragOverDir, setDragOverDir] = useState<string | null>(null);

  // Inline creation state
  const [creatingInDir, setCreatingInDir] = useState<string | null>(null);
  const [creatingType, setCreatingType] = useState<'file' | 'folder' | null>(null);
  const [rootCreateName, setRootCreateName] = useState('');
  const rootCreateRef = useRef<HTMLInputElement>(null);
  const treeScrollRef = useRef<HTMLDivElement>(null);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    node: FileNode;
  } | null>(null);

  // Expand top-level directories cleanly when opening a new project (only depth 0, not deep builds!)
  useEffect(() => {
    if (!activeProject?.path) return;
    setExpandedMap({});
  }, [activeProject?.path]);

  const fetchGitStatus = async () => {
    if (!activeProject) return;
    try {
      const res = await window.monoagent.git.getStatus(activeProject.path);
      if (res && res.files) {
        const map: Record<string, GitBadgeType> = {};
        for (const f of res.files) {
          const fullPath = normalizePath(`${activeProject.path}/${f.path}`);
          map[fullPath] = f.status === 'untracked' ? 'untracked' : 'modified';
        }
        setGitStatusMap(map);
      }
    } catch {}
  };

  useEffect(() => {
    fetchGitStatus();
    const unsub = window.monoagent.fs?.onFileChanges?.(() => {
      refreshFileTree();
      fetchGitStatus();
    });
    return () => unsub?.();
  }, [activeProject]);

  const handleToggleExpand = useCallback((dirPath: string) => {
    setExpandedMap((prev) => ({ ...prev, [dirPath]: !prev[dirPath] }));
  }, []);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshFileTree();
      await fetchGitStatus();
    } finally {
      setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  const handleCollapseAll = () => {
    setExpandedMap({});
  };

  const handleRevealActiveFile = () => {
    if (!activeFilePath) return;
    const normTarget = normalizePath(activeFilePath);
    const toExpand: Record<string, boolean> = {};

    const walk = (nodes: FileNode[]): boolean => {
      for (const n of nodes) {
        if (normalizePath(n.path) === normTarget) return true;
        if (n.isDirectory && n.children && walk(n.children)) {
          const { targetNode } = resolveCompactNode(n, compactFolders);
          toExpand[n.path] = true;
          toExpand[targetNode.path] = true;
          return true;
        }
      }
      return false;
    };

    walk(fileTree);
    setWorkspaceCollapsed(false);
    setExpandedMap((prev) => ({ ...prev, ...toExpand }));
    setFocusedPath(activeFilePath);

    setTimeout(() => {
      const el = treeScrollRef.current?.querySelector(
        `[data-tree-path="${CSS.escape(activeFilePath)}"]`
      );
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const handleContextMenu = (e: React.MouseEvent, node: FileNode) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, node });
  };

  const handleCommitRename = async (node: FileNode, newName: string) => {
    setRenamingNode(null);
    const clean = newName.trim();
    if (!clean || clean === node.name) return;

    try {
      const dir = node.path.replace(/[\\/][^\\/]+$/, '');
      const newPath = `${dir}/${clean}`.replace(/\\/g, '/');
      await window.monoagent.fs.renamePath(node.path, newPath);
      await refreshFileTree();
      if (activeFilePath === node.path) {
        openFile(newPath, clean);
      }
    } catch (err) {
      console.error('Rename failed:', err);
    }
  };

  const handleMoveNode = async (sourcePath: string, targetDirPath: string) => {
    const normSrc = normalizePath(sourcePath);
    const normDestDir = normalizePath(targetDirPath);
    if (normSrc === normDestDir || normDestDir.startsWith(normSrc + '/')) return;

    const baseName = sourcePath.split(/[\\/]/).pop();
    if (!baseName) return;
    const newPath = `${targetDirPath}/${baseName}`.replace(/\\/g, '/');
    if (normalizePath(newPath) === normSrc) return;

    try {
      await window.monoagent.fs.renamePath(sourcePath, newPath);
      setExpandedMap((prev) => ({ ...prev, [targetDirPath]: true }));
      await refreshFileTree();
    } catch (err) {
      console.error('Move failed:', err);
    }
  };

  const handleDuplicate = async (node: FileNode) => {
    if (node.isDirectory) return;
    try {
      const content = await window.monoagent.fs.readFile(node.path);
      const dir = node.path.replace(/[\\/][^\\/]+$/, '');
      const ext = node.name.includes('.') ? '.' + node.name.split('.').pop() : '';
      const base = node.name.includes('.')
        ? node.name.slice(0, node.name.lastIndexOf('.'))
        : node.name;
      const newName = `${base}.copy${ext}`;
      const newPath = `${dir}/${newName}`.replace(/\\/g, '/');
      await window.monoagent.fs.writeFile(newPath, content);
      await refreshFileTree();
      openFile(newPath, newName);
    } catch (err) {
      console.error('Duplicate file failed:', err);
    }
  };

  const handleStartCreate = (dirPath: string, type: 'file' | 'folder') => {
    setWorkspaceCollapsed(false);
    if (dirPath && dirPath !== activeProject?.path) {
      setExpandedMap((prev) => ({ ...prev, [dirPath]: true }));
    }
    setCreatingInDir(dirPath);
    setCreatingType(type);
    if (!dirPath || dirPath === activeProject?.path) {
      setRootCreateName('');
      setTimeout(() => rootCreateRef.current?.focus(), 20);
    }
  };

  const handleCommitCreate = async (dirPath: string, name: string, isFolder: boolean) => {
    setCreatingInDir(null);
    setCreatingType(null);
    setRootCreateName('');
    const cleanName = name.trim().replace(/^[/\\]+/, '');
    if (!cleanName || !activeProject) return;

    const baseDir = dirPath || activeProject.path;
    const fullPath = `${baseDir}/${cleanName}`.replace(/\\/g, '/');

    try {
      if (isFolder) {
        await window.monoagent.fs.writeFile(`${fullPath}/.gitkeep`, '');
      } else {
        await window.monoagent.fs.writeFile(fullPath, '');
        openFile(fullPath, cleanName.split('/').pop() || cleanName);
      }
      await refreshFileTree();
    } catch (err) {
      console.error('Create failed:', err);
    }
  };

  const handleOpenFolder = async () => {
    const proj = await window.monoagent.fs.openDirectoryDialog();
    if (proj) {
      setActiveProject(proj);
      await refreshFileTree();
    }
  };

  const visibleNodes = useMemo(
    () => flattenVisiblePaths(fileTree, expandedMap, compactFolders, filterQuery),
    [fileTree, expandedMap, compactFolders, filterQuery]
  );

  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (renamingNode || creatingInDir) return;
    if (visibleNodes.length === 0) return;

    const currentIdx = visibleNodes.findIndex((n) => n.path === (focusedPath || activeFilePath));
    const currentNode = currentIdx >= 0 ? visibleNodes[currentIdx] : visibleNodes[0];

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = visibleNodes[Math.min(visibleNodes.length - 1, Math.max(0, currentIdx + 1))];
      if (next) setFocusedPath(next.path);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = visibleNodes[Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1)];
      if (prev) setFocusedPath(prev.path);
    } else if (e.key === 'ArrowRight' && currentNode?.isDirectory) {
      e.preventDefault();
      if (!expandedMap[currentNode.path]) {
        setExpandedMap((prev) => ({ ...prev, [currentNode.path]: true }));
      }
    } else if (e.key === 'ArrowLeft' && currentNode?.isDirectory && expandedMap[currentNode.path]) {
      e.preventDefault();
      setExpandedMap((prev) => ({ ...prev, [currentNode.path]: false }));
    } else if (e.key === 'Enter' && currentNode) {
      e.preventDefault();
      if (currentNode.isDirectory) {
        handleToggleExpand(currentNode.path);
      } else {
        openFile(currentNode.path, currentNode.name);
      }
    } else if (e.key === 'F2' && currentNode) {
      e.preventDefault();
      setRenamingNode(currentNode);
    } else if (e.key === 'Delete' && currentNode) {
      e.preventDefault();
      setNodeToDelete(currentNode);
    }
  };

  const sortedRoot = useMemo(() => sortTreeNodes(fileTree), [fileTree]);

  const countMatches = (nodes: FileNode[], query: string): number => {
    if (!query.trim()) return 0;
    const q = query.toLowerCase();
    let count = 0;
    for (const n of nodes) {
      if (!n.isDirectory && n.name.toLowerCase().includes(q)) count++;
      if (n.children) count += countMatches(n.children, query);
    }
    return count;
  };
  const matchCount = filterQuery.trim() ? countMatches(fileTree, filterQuery) : 0;

  return (
    <div className="relative flex flex-col h-full bg-[#04102A] backdrop-blur-xl select-none text-slate-200 overflow-hidden">
      {/* Wave background sweeping through the panel (per UI reference) */}
      <WaveBackground variant="panel" className="absolute inset-0 w-full h-full pointer-events-none" />
      {/* Bright dotted texture rising from the bottom (per UI reference) */}
      <div className="dot-texture absolute bottom-0 left-0 right-0 h-[38%] pointer-events-none" aria-hidden />
      {/* VS Code Explorer Top Bar */}
      <div className="relative flex items-center justify-between px-3 py-2 border-b border-cyan-400/15 bg-[#060a14]/60 shrink-0 z-10">
        <span className="text-[12px] font-bold tracking-[0.14em] text-slate-100 uppercase">
          Explorer
        </span>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleOpenFolder}
            className="p-1 text-cyan-200 hover:text-cyan-100 hover:bg-cyan-400/10 rounded transition-colors cursor-pointer"
            title="Open Folder..."
          >
            <FolderOpen size={16} />
          </button>
          {activeFilePath && (
            <button
              type="button"
              onClick={handleRevealActiveFile}
              className="p-1 text-slate-400 hover:text-cyan-300 hover:bg-white/[0.06] rounded transition-colors cursor-pointer"
              title="Reveal Active File in Explorer"
            >
              <Crosshair size={15} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCompactFolders((v) => !v)}
            className={`p-1 rounded transition-colors cursor-pointer ${
              compactFolders
                ? 'text-cyan-400 bg-cyan-500/10'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
            }`}
            title={
              compactFolders ? 'Compact Folders: ON (Click to disable)' : 'Compact Folders: OFF'
            }
          >
            <FolderKanban size={15} />
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="relative z-10 px-2 py-1.5 border-b border-white/[0.06] shrink-0">
        <div className="relative flex items-center">
          <Search size={13} className="absolute left-2 text-cyan-300/80 pointer-events-none" />
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter files…"
            className="w-full h-8 bg-[#030a1c]/85 border-[1.5px] border-cyan-400/45 focus:border-cyan-300 rounded-lg pl-7 pr-12 text-[11.5px] text-slate-100 placeholder-slate-400 focus:outline-none transition-all shadow-[0_0_14px_rgba(34,211,238,0.22)]"
          />
          {filterQuery && (
            <div className="absolute right-1.5 flex items-center gap-1">
              <span className="text-[9.5px] font-mono px-1 rounded bg-cyan-950/80 text-cyan-300 border border-cyan-800/40">
                {matchCount}
              </span>
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                className="text-slate-500 hover:text-slate-300 cursor-pointer"
              >
                <X size={11} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible OPEN EDITORS Section */}
      {openFiles.length > 0 && (
        <div className="relative z-10 border-b border-white/[0.06] shrink-0">
          <div
            onClick={() => setOpenEditorsCollapsed(!openEditorsCollapsed)}
            className="h-6 flex items-center justify-between px-2 text-[10.5px] font-bold tracking-wider text-slate-400 uppercase hover:bg-white/[0.03] cursor-pointer"
          >
            <div className="flex items-center gap-1">
              {openEditorsCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              <span>Open Editors</span>
            </div>
            <span className="text-[10px] font-mono text-slate-400 px-1.5">
              {openFiles.length}
            </span>
          </div>

          {!openEditorsCollapsed && (
            <div className="pb-1 max-h-36 overflow-y-auto">
              {openFiles.map((file) => {
                const isActive = file.path === activeFilePath;
                return (
                  <div
                    key={file.path}
                    onClick={() => openFile(file.path, file.name)}
                    className={`h-[22px] flex items-center justify-between px-2.5 text-[12px] cursor-pointer group transition-colors ${
                      isActive
                        ? 'bg-[#0e2a47]/90 text-white font-medium border-l-2 border-cyan-400'
                        : 'text-slate-300 hover:bg-white/[0.045] hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <FileIcon name={file.name} size={13} />
                      <span className="truncate">{file.name}</span>
                      {file.isDirty && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                          title="Unsaved changes"
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeFile(file.path);
                      }}
                      className="hidden group-hover:flex p-0.5 text-slate-400 hover:text-rose-400 rounded cursor-pointer"
                      title="Close"
                    >
                      <X size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VS Code Root Project Section Header (Actions inside on hover!) */}
      {activeProject ? (
        <div
          onClick={() => setWorkspaceCollapsed(!workspaceCollapsed)}
          title={activeProject.path}
          className="group/proj h-6 px-2 text-[10.5px] font-bold tracking-wider uppercase text-slate-200 border-b border-white/[0.06] flex items-center justify-between bg-[#0a101e] cursor-pointer hover:bg-white/[0.04] transition-colors shrink-0"
        >
          <div className="flex items-center gap-1 min-w-0">
            <ChevronRight
              size={12}
              className={`shrink-0 transition-transform duration-100 ${
                workspaceCollapsed ? '' : 'rotate-90 text-slate-300'
              }`}
            />
            <span className="truncate">{activeProject.name}</span>
          </div>

          <div
            className="flex items-center gap-0.5 shrink-0 opacity-75 group-hover/proj:opacity-100 transition-opacity"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => handleStartCreate(activeProject.path, 'file')}
              className="p-0.5 text-slate-400 hover:text-cyan-300 hover:bg-white/[0.08] rounded cursor-pointer"
              title="New File..."
            >
              <FilePlus size={12} />
            </button>
            <button
              type="button"
              onClick={() => handleStartCreate(activeProject.path, 'folder')}
              className="p-0.5 text-slate-400 hover:text-amber-300 hover:bg-white/[0.08] rounded cursor-pointer"
              title="New Folder..."
            >
              <FolderPlus size={12} />
            </button>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="p-0.5 text-slate-400 hover:text-cyan-300 hover:bg-white/[0.08] rounded cursor-pointer disabled:opacity-50"
              title="Refresh Explorer"
            >
              <RefreshCw size={11} className={isRefreshing ? 'animate-spin text-cyan-400' : ''} />
            </button>
            <button
              type="button"
              onClick={handleCollapseAll}
              className="p-0.5 text-slate-400 hover:text-slate-100 hover:bg-white/[0.08] rounded cursor-pointer"
              title="Collapse Folders in Explorer"
            >
              <ChevronsDownUp size={12} />
            </button>
          </div>
        </div>
      ) : (
        <div className="relative z-10 p-4 text-xs text-slate-400 text-center flex flex-col items-center gap-2 my-auto">
          <FolderOpen size={46} className="text-cyan-300 drop-shadow-[0_0_14px_rgba(34,211,238,0.65)]" />
          <span className="text-slate-200 text-[12.5px]">No folder opened</span>
          <button
            type="button"
            onClick={handleOpenFolder}
            className="flex items-center gap-2 px-5 py-2.5 rounded-[12px] bg-[#04122e]/85 hover:bg-[#06204d]/90 text-white border-[1.5px] border-cyan-400 shadow-[0_0_22px_rgba(34,211,238,0.45),inset_0_0_12px_rgba(34,211,238,0.12)] text-[12px] font-bold transition-all cursor-pointer"
          >
            <FolderOpen size={15} className="text-cyan-300" />
            Open Folder
          </button>
        </div>
      )}

      {/* Inline Root Creator */}
      {creatingInDir === activeProject?.path && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (activeProject) {
              handleCommitCreate(activeProject.path, rootCreateName, creatingType === 'folder');
            }
          }}
          className="px-2 py-1 bg-cyan-950/25 border-b border-cyan-500/30 flex items-center gap-1.5 shrink-0"
        >
          {creatingType === 'folder' ? (
            <FolderPlus size={12} className="text-amber-400 shrink-0" />
          ) : (
            <FilePlus size={12} className="text-cyan-400 shrink-0" />
          )}
          <input
            ref={rootCreateRef}
            type="text"
            autoFocus
            value={rootCreateName}
            onChange={(e) => setRootCreateName(e.target.value)}
            placeholder={creatingType === 'folder' ? 'folder name…' : 'file name…'}
            className="flex-1 bg-black/60 border border-cyan-500/50 rounded px-2 py-0.5 text-[11.5px] text-cyan-100 focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setCreatingInDir(null);
                setCreatingType(null);
              }
            }}
          />
        </form>
      )}

      {/* Scrollable Tree Content */}
      {!workspaceCollapsed && activeProject && (
        <div
          ref={treeScrollRef}
          tabIndex={0}
          onKeyDown={handleTreeKeyDown}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('text/monoagent-path')) {
              e.preventDefault();
            }
          }}
          onDrop={(e) => {
            const srcPath = e.dataTransfer.getData('text/monoagent-path');
            if (srcPath && activeProject) {
              e.preventDefault();
              setDragOverDir(null);
              handleMoveNode(srcPath, activeProject.path);
            }
          }}
          className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden py-0.5 focus:outline-none"
        >
          {sortedRoot.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 flex flex-col items-center gap-2 my-auto">
              <FolderPlus size={22} className="text-slate-600/80" />
              <span className="font-medium text-slate-400">Workspace is empty</span>
            </div>
          ) : (
            sortedRoot.map((node) => (
              <FileTreeItem
                key={node.path}
                node={node}
                level={0}
                filter={filterQuery}
                compactFolders={compactFolders}
                expandedMap={expandedMap}
                onToggleExpand={handleToggleExpand}
                focusedPath={focusedPath}
                onFocusNode={setFocusedPath}
                gitStatusMap={gitStatusMap}
                onContextMenu={handleContextMenu}
                onDeleteRequest={(targetNode) => setNodeToDelete(targetNode)}
                renamingNode={renamingNode}
                onStartRename={(target) => setRenamingNode(target)}
                onCommitRename={handleCommitRename}
                onCancelRename={() => setRenamingNode(null)}
                creatingInDir={creatingInDir}
                creatingType={creatingType}
                onCommitCreate={handleCommitCreate}
                onCancelCreate={() => {
                  setCreatingInDir(null);
                  setCreatingType(null);
                }}
                onStartCreateInDir={handleStartCreate}
                dragOverDir={dragOverDir}
                onDragOverDir={setDragOverDir}
                onMoveNode={handleMoveNode}
              />
            ))
          )}
        </div>
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <FileContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          node={contextMenu.node}
          onClose={() => setContextMenu(null)}
          onNewFile={(targetDir) => handleStartCreate(targetDir, 'file')}
          onNewFolder={(targetDir) => handleStartCreate(targetDir, 'folder')}
          onRename={(target) => setRenamingNode(target)}
          onDuplicate={handleDuplicate}
          onAddToChatContext={(target) =>
            addContextFile({ path: target.path, name: target.name })
          }
          onDelete={(target) => setNodeToDelete(target)}
        />
      )}

      {/* Delete Confirm Modal */}
      <ConfirmModal
        isOpen={!!nodeToDelete}
        title={`Delete "${nodeToDelete?.name}"?`}
        message={`Are you sure you want to delete "${nodeToDelete?.name}" permanently? This action cannot be undone.`}
        confirmLabel="Delete"
        isDanger={true}
        onConfirm={async () => {
          if (nodeToDelete) {
            await window.monoagent.fs.deleteFile(nodeToDelete.path);
            setNodeToDelete(null);
            refreshFileTree();
          }
        }}
        onCancel={() => setNodeToDelete(null)}
      />
    </div>
  );
};
