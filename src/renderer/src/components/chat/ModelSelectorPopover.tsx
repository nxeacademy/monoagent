import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Cpu,
  Search,
  Check,
  ChevronDown,
  Sparkles,
  Zap,
  Brain,
  X,
  RefreshCw,
} from 'lucide-react';
import { ModelConfig } from '@shared/types';

interface ModelSelectorPopoverProps {
  selectedModel: string;
  availableModels: ModelConfig[];
  onSelectModel: (modelId: string) => void;
  onRefreshModels?: () => Promise<any> | void;
  placement?: 'top' | 'bottom';
}

type ModelCategory = 'all' | 'fast' | 'reasoning' | 'nvidia';

export const ModelSelectorPopover: React.FC<ModelSelectorPopoverProps> = ({
  selectedModel,
  availableModels,
  onSelectModel,
  onRefreshModels,
  placement = 'bottom',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<ModelCategory>('all');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const formatModelName = (id: string, name?: string) => name || id;

  const currentModelConfig = useMemo(() => {
    return availableModels.find((m) => m.id === selectedModel);
  }, [availableModels, selectedModel]);

  const currentDisplayName = formatModelName(selectedModel, currentModelConfig?.name);

  const compactName = useMemo(() => {
    const idLower = selectedModel.toLowerCase();
    if (idLower.includes('kimi-k3.1')) return 'kimi-k3.1-pro';
    if (idLower.includes('nemotron-3-ultra')) return 'nemotron-550b';
    if (idLower.includes('nemotron-3.5-super')) return 'nemotron-120b';
    if (idLower.includes('nemotron-3.5-lightning')) return 'nemotron-30b';
    if (idLower.includes('glm-5.3')) return 'glm-5.3-flash';
    if (idLower.includes('mistral-large-4')) return 'mistral-large-4';
    if (idLower.includes('laguna')) return 'laguna-xs-2.1';
    if (idLower.includes('starcoder')) return 'starcoder2';
    if (idLower.includes('minimax')) return 'minimax-m3.1';
    const short = currentDisplayName.split('(')[0].trim();
    return short.length > 15 ? short.slice(0, 14) + '…' : short;
  }, [selectedModel, currentDisplayName]);

  const filteredModels = useMemo(() => {
    return availableModels.filter((m) => {
      const id = m.id.toLowerCase();
      const name = (m.name || '').toLowerCase();
      const query = searchQuery.trim().toLowerCase();

      const matchesSearch = !query || id.includes(query) || name.includes(query);
      if (!matchesSearch) return false;

      if (activeCategory === 'fast') {
        return id.includes('flash') || id.includes('lightning') || id.includes('bolt');
      }
      if (activeCategory === 'reasoning') {
        return (
          id.includes('kimi') ||
          id.includes('ultra') ||
          id.includes('coder') ||
          id.includes('pro') ||
          id.includes('laguna') ||
          id.includes('mistral') ||
          id.includes('reasoning')
        );
      }
      if (activeCategory === 'nvidia') {
        return id.startsWith('nvidia/');
      }
      return true;
    });
  }, [availableModels, searchQuery, activeCategory]);

  const nvidiaCount = useMemo(
    () => availableModels.filter((m) => m.id.startsWith('nvidia/')).length,
    [availableModels]
  );

  const handleSelect = (id: string) => {
    onSelectModel(id);
    setIsOpen(false);
  };

  const triggerRefresh = async () => {
    if (!onRefreshModels) return;
    setIsRefreshing(true);
    try {
      await onRefreshModels();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="relative select-none" ref={containerRef}>
      <button
        type="button"
        onClick={() => {
          const next = !isOpen;
          setIsOpen(next);
          if (next) triggerRefresh();
        }}
        className={`flex items-center gap-1.5 px-2 py-1 rounded-xl text-xs font-mono transition-all duration-150 cursor-pointer border backdrop-blur-xl shrink-0 ${
          isOpen
            ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 shadow-[0_0_15px_rgba(6,182,212,0.25)]'
            : 'bg-[#101728]/80 hover:bg-[#152038] border-white/[0.08] hover:border-cyan-500/30 text-slate-300'
        }`}
        title={`Active AI Model: ${selectedModel}`}
      >
        <Cpu size={11} className="text-violet-400 shrink-0" />
        <span className="font-semibold text-cyan-300 truncate max-w-[90px] sm:max-w-[115px]">
          {compactName}
        </span>
        <ChevronDown
          size={10}
          className={`text-slate-400 transition-transform duration-200 shrink-0 ${isOpen ? 'rotate-180 text-cyan-300' : ''}`}
        />
      </button>

      {isOpen && (
        <div
          className={`absolute right-0 w-[min(340px,calc(100vw-24px))] rounded-2xl bg-[#090f1d]/95 border border-white/[0.12] shadow-[0_20px_50px_rgba(0,0,0,0.8)] backdrop-blur-2xl z-50 animate-in fade-in zoom-in-95 duration-150 flex flex-col overflow-hidden text-xs font-sans ${
            placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
          }`}
        >
          <div className="p-2.5 border-b border-white/[0.08] bg-[#0c1426]/70">
            <div className="flex items-center gap-1.5">
              <div className="relative flex items-center flex-1">
                <Search size={13} className="absolute left-2.5 text-slate-400 pointer-events-none" />
                <input
                  ref={inputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search NVIDIA models (nemotron, kimi, glm)..."
                  className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-black/40 border border-white/[0.1] text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-400/60 focus:ring-1 focus:ring-cyan-400/20 transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 text-slate-400 hover:text-slate-200 p-0.5"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              {onRefreshModels && (
                <button
                  type="button"
                  onClick={triggerRefresh}
                  disabled={isRefreshing}
                  className="p-1.5 rounded-xl bg-black/40 hover:bg-white/[0.08] border border-white/[0.1] text-slate-300 hover:text-cyan-300 cursor-pointer transition-colors disabled:opacity-50"
                  title="Refresh live accessible models"
                >
                  <RefreshCw size={12} className={isRefreshing ? 'animate-spin text-cyan-400' : ''} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 mt-2 overflow-x-auto no-scrollbar font-mono text-[10px]">
              <button
                type="button"
                onClick={() => setActiveCategory('all')}
                className={`px-2 py-0.5 rounded-lg border transition-all shrink-0 cursor-pointer ${
                  activeCategory === 'all'
                    ? 'bg-white/[0.12] border-white/[0.25] text-slate-100'
                    : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-slate-200'
                }`}
              >
                All ({availableModels.length})
              </button>

              <button
                type="button"
                onClick={() => setActiveCategory('fast')}
                className={`flex items-center gap-1 px-2 py-0.5 rounded-lg border transition-all shrink-0 cursor-pointer ${
                  activeCategory === 'fast'
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200 shadow-xs'
                    : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Zap size={10} className="text-amber-400" />
                <span>Fast</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveCategory('reasoning')}
                className={`flex items-center gap-1 px-2 py-0.5 rounded-lg border transition-all shrink-0 cursor-pointer ${
                  activeCategory === 'reasoning'
                    ? 'bg-purple-500/20 border-purple-400/50 text-purple-200 shadow-xs'
                    : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Brain size={10} className="text-purple-400" />
                <span>Coding</span>
              </button>

              {nvidiaCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveCategory('nvidia')}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-lg border transition-all shrink-0 cursor-pointer ${
                    activeCategory === 'nvidia'
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 shadow-xs'
                      : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>NVIDIA ({nvidiaCount})</span>
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[300px] overflow-y-auto p-1.5 flex flex-col gap-1 select-none">
            {filteredModels.length === 0 ? (
              <div className="py-8 text-center text-slate-500 text-xs font-mono">
                No matching models found.
              </div>
            ) : (
              filteredModels.map((m) => {
                const isSelected = m.id === selectedModel;
                const isNvidia = m.id.startsWith('nvidia/');
                const isCooldown = m.health === 'cooldown' && m.cooldownUntil && m.cooldownUntil > Date.now();
                const cdMin = isCooldown && m.cooldownUntil ? Math.max(1, Math.ceil((m.cooldownUntil - Date.now()) / 60000)) : 0;
                const cleanName = formatModelName(m.id, m.name);

                return (
                  <div
                    key={m.id}
                    onClick={() => handleSelect(m.id)}
                    className={`flex items-center justify-between p-2 rounded-xl transition-all cursor-pointer group ${
                      isSelected
                        ? 'bg-cyan-500/15 border border-cyan-400/40 text-cyan-100 shadow-[0_2px_12px_rgba(6,182,212,0.15)]'
                        : 'hover:bg-white/[0.05] border border-transparent text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate mr-2">
                      <div
                        className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border ${
                          isNvidia
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                            : 'bg-white/[0.04] border-white/[0.08] text-slate-400'
                        }`}
                      >
                        <Cpu size={12} />
                      </div>

                      <div className="flex flex-col truncate">
                        <div className="flex items-center gap-1.5 truncate">
                          <span
                            className={`font-mono text-xs truncate ${
                              isSelected ? 'font-bold text-cyan-200' : 'group-hover:text-white'
                            }`}
                          >
                            {cleanName}
                          </span>
                          {isNvidia && (
                            <span className="px-1 py-0.1 rounded text-[8px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                              NIM
                            </span>
                          )}
                          {isCooldown && (
                            <span className="px-1 py-0.1 rounded text-[8px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30 shrink-0">
                              CD {cdMin}m
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono truncate">{m.id}</span>
                      </div>
                    </div>

                    {isSelected && <Check size={14} className="text-cyan-400 shrink-0" />}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
