import React, { useState, useEffect } from 'react';
import { BrainCircuit, Pin, Trash2, Plus, Search } from 'lucide-react';
import { ProjectMemory } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';

export const MemoryVaultPanel: React.FC = () => {
  const { activeProject } = useWorkspaceStore();
  const [memories, setMemories] = useState<ProjectMemory[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<ProjectMemory['category']>('convention');

  const loadMemories = async () => {
    if (!activeProject) return;
    if (searchQuery.trim()) {
      const results = await window.monoagent.memory.searchMemories(activeProject.id, searchQuery.trim());
      setMemories(results);
    } else {
      const all = await window.monoagent.memory.getMemories(activeProject.id);
      setMemories(all);
    }
  };

  useEffect(() => {
    loadMemories();
  }, [activeProject, searchQuery]);

  const handleSaveMemory = async () => {
    if (!activeProject || !newTitle.trim() || !newContent.trim()) return;
    const mem: ProjectMemory = {
      id: `mem_${Date.now()}`,
      projectId: activeProject.id,
      category: newCategory,
      title: newTitle.trim(),
      content: newContent.trim(),
      pinned: false,
      createdAt: Date.now(),
    };
    await window.monoagent.memory.saveMemory(mem);
    setNewTitle('');
    setNewContent('');
    setIsAdding(false);
    loadMemories();
  };

  const handleTogglePin = async (mem: ProjectMemory) => {
    await window.monoagent.memory.saveMemory({ ...mem, pinned: !mem.pinned });
    loadMemories();
  };

  const handleDelete = async (id: string) => {
    await window.monoagent.memory.deleteMemory(id);
    loadMemories();
  };

  return (
    <div className="wave-tint flex flex-col h-full bg-[#060d1d]">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#1e293b]">
        <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase flex items-center gap-1.5">
          <BrainCircuit size={13} className="text-violet-400" />
          Memory Vault
        </span>
        <button
          onClick={() => setIsAdding(!isAdding)}
          className="text-slate-400 hover:text-cyan-400 transition-colors"
          title="Add Memory"
        >
          <Plus size={14} />
        </button>
      </div>

      {/* Search */}
      <div className="p-2 border-b border-[#1e293b]">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-2.5 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search memories..."
            className="w-full bg-[#131b2e] border border-[#1e293b] rounded pl-8 pr-2 py-1 text-xs text-slate-200 placeholder-slate-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Add New Form */}
      {isAdding && (
        <div className="p-3 border-b border-[#1e293b] bg-[#131b2e]/60 flex flex-col gap-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Title (e.g. JWT Auth Pattern)"
            className="w-full bg-[#0d121f] border border-[#1e293b] rounded px-2 py-1 text-xs text-slate-200 focus:outline-none"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as any)}
            className="w-full bg-[#0d121f] border border-[#1e293b] rounded px-2 py-1 text-xs text-slate-300 focus:outline-none"
          >
            <option value="convention">Coding Convention</option>
            <option value="architecture">Architecture Decision</option>
            <option value="dependency">Dependency Note</option>
            <option value="bug_fix">Bug Fix Record</option>
          </select>
          <textarea
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Detailed instruction or context..."
            rows={3}
            className="w-full bg-[#0d121f] border border-[#1e293b] rounded px-2 py-1 text-xs text-slate-200 focus:outline-none resize-none"
          />
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setIsAdding(false)}
              className="text-xs text-slate-400 hover:text-slate-200 px-2 py-1"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveMemory}
              className="bg-cyan-600 hover:bg-cyan-500 text-white rounded px-3 py-1 text-xs font-medium"
            >
              Save Memory
            </button>
          </div>
        </div>
      )}

      {/* Memory List */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5">
        {memories.length === 0 ? (
          <div className="text-xs text-slate-500 text-center py-6">
            No memories saved yet. Memories persist project-wide instructions and patterns.
          </div>
        ) : (
          memories.map((mem) => (
            <div
              key={mem.id}
              className={`p-2.5 rounded border ${
                mem.pinned
                  ? 'border-violet-500/50 bg-violet-950/20'
                  : 'border-[#1e293b] bg-[#131b2e]/40'
              } flex flex-col gap-1.5`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200 truncate">{mem.title}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleTogglePin(mem)}
                    className={`${mem.pinned ? 'text-violet-400' : 'text-slate-500 hover:text-slate-300'}`}
                    title={mem.pinned ? 'Unpin' : 'Pin to Context'}
                  >
                    <Pin size={12} />
                  </button>
                  <button
                    onClick={() => handleDelete(mem.id)}
                    className="text-slate-500 hover:text-red-400"
                    title="Delete"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
              <span className="text-[10px] text-cyan-400/90 font-mono uppercase">{mem.category}</span>
              <p className="text-xs text-slate-400 line-clamp-3">{mem.content}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
