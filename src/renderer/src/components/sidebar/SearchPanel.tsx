import React, { useState, useEffect } from 'react';
import {
  Search,
  FileCode,
  FileCode2,
  FileJson,
  FileText,
  ChevronRight,
  ChevronDown,
  X,
  RefreshCw,
  CaseSensitive,
  WholeWord,
  Regex,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { SearchMatch, SearchResult } from '@shared/types';

export const SearchPanel: React.FC = () => {
  const { activeProject, openFile } = useWorkspaceStore();
  const [query, setQuery] = useState('');
  const [isCaseSensitive, setIsCaseSensitive] = useState(false);
  const [isWholeWord, setIsWholeWord] = useState(false);
  const [isRegex, setIsRegex] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});

  const performSearch = async (searchTerm: string) => {
    if (!activeProject || !searchTerm.trim()) {
      setSearchResult(null);
      return;
    }

    setIsSearching(true);
    try {
      const res = await window.monoagent.fs.searchWorkspace(activeProject.path, {
        query: searchTerm,
        isCaseSensitive,
        isWholeWord,
        isRegex,
        maxResults: 200,
      });
      setSearchResult(res);
    } catch (err) {
      console.error('Search error:', err);
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      performSearch(query);
    }, 280);
    return () => clearTimeout(timer);
  }, [query, isCaseSensitive, isWholeWord, isRegex, activeProject?.path]);

  const toggleFileCollapse = (filePath: string) => {
    setCollapsedFiles((prev) => ({
      ...prev,
      [filePath]: !prev[filePath],
    }));
  };

  // Group matches by file
  const groupedMatches: Record<string, { relativePath: string; matches: SearchMatch[] }> = {};
  if (searchResult) {
    for (const match of searchResult.matches) {
      if (!groupedMatches[match.filePath]) {
        groupedMatches[match.filePath] = {
          relativePath: match.relativePath,
          matches: [],
        };
      }
      groupedMatches[match.filePath].matches.push(match);
    }
  }

  const getFileIcon = (filePath: string) => {
    const ext = filePath.split('.').pop()?.toLowerCase();
    if (ext === 'tsx' || ext === 'jsx') return <FileCode2 size={13} className="text-cyan-400 shrink-0" />;
    if (ext === 'ts' || ext === 'js') return <FileCode size={13} className="text-blue-400 shrink-0" />;
    if (ext === 'json') return <FileJson size={13} className="text-amber-400 shrink-0" />;
    return <FileText size={13} className="text-slate-400 shrink-0" />;
  };

  const handleMatchClick = (filePath: string, line: number) => {
    const fileName = filePath.split(/[\\/]/).pop() || '';
    openFile(filePath, fileName);
  };

  return (
    <div className="wave-tint flex flex-col h-full bg-[#060d1d] select-none overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.08] bg-[#070b16]">
        <span className="text-[11px] font-semibold tracking-wider text-slate-300 uppercase flex items-center gap-1.5">
          <Search size={12} className="text-cyan-400" />
          Full-Text Search
        </span>
        {searchResult && (
          <span className="text-[10px] text-cyan-400/80 font-mono">
            {searchResult.totalMatches} in {searchResult.fileCount} files
          </span>
        )}
      </div>

      {/* Search Input Box with Filters */}
      <div className="p-2.5 border-b border-white/[0.08] flex flex-col gap-2 bg-[#090e1a]/60">
        <div className="relative flex items-center">
          <Search size={13} className="absolute left-2.5 text-slate-500 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search across files..."
            className="w-full bg-[#0d1322] border border-white/[0.08] rounded-md pl-8 pr-20 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/60 font-mono transition-all"
          />

          {/* Filter Toggles */}
          <div className="absolute right-1.5 flex items-center gap-0.5">
            <button
              onClick={() => setIsCaseSensitive(!isCaseSensitive)}
              className={`p-1 rounded text-[10px] cursor-pointer transition-colors ${
                isCaseSensitive
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-500 hover:text-slate-300'
              }`}
              title="Match Case (Alt+C)"
            >
              <CaseSensitive size={13} />
            </button>
            <button
              onClick={() => setIsWholeWord(!isWholeWord)}
              className={`p-1 rounded text-[10px] cursor-pointer transition-colors ${
                isWholeWord
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-500 hover:text-slate-300'
              }`}
              title="Match Whole Word (Alt+W)"
            >
              <WholeWord size={13} />
            </button>
            <button
              onClick={() => setIsRegex(!isRegex)}
              className={`p-1 rounded text-[10px] cursor-pointer transition-colors ${
                isRegex
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-500 hover:text-slate-300'
              }`}
              title="Use Regular Expression (Alt+R)"
            >
              <Regex size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Results Container */}
      <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-1 font-mono text-xs">
        {isSearching && (
          <div className="flex items-center justify-center gap-2 text-xs text-slate-400 py-8">
            <RefreshCw size={13} className="animate-spin text-cyan-400" />
            <span>Searching workspace...</span>
          </div>
        )}

        {!isSearching && query.trim() && searchResult?.totalMatches === 0 && (
          <div className="text-xs text-slate-500 text-center py-8">
            No matches found for <span className="text-slate-300">"{query}"</span>
          </div>
        )}

        {!isSearching && !query.trim() && (
          <div className="text-xs text-slate-500 text-center py-10 px-4 leading-relaxed">
            Type a query to search inside all code and document files across the active workspace.
          </div>
        )}

        {!isSearching &&
          Object.entries(groupedMatches).map(([filePath, group]) => {
            const isCollapsed = collapsedFiles[filePath];
            const fileName = filePath.split(/[\\/]/).pop() || '';

            return (
              <div key={filePath} className="flex flex-col rounded-lg overflow-hidden border border-white/[0.04] bg-[#090d18]/50">
                {/* File Row Header */}
                <div
                  onClick={() => toggleFileCollapse(filePath)}
                  className="flex items-center justify-between px-2 py-1.5 bg-[#0c1222] hover:bg-[#11192e] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isCollapsed ? (
                      <ChevronRight size={12} className="text-slate-500 shrink-0" />
                    ) : (
                      <ChevronDown size={12} className="text-slate-500 shrink-0" />
                    )}
                    {getFileIcon(filePath)}
                    <span className="text-slate-200 font-medium text-[11px] truncate">{fileName}</span>
                    <span className="text-[10px] text-slate-500 truncate">{group.relativePath}</span>
                  </div>
                  <span className="px-1.5 py-0.2 rounded-full bg-cyan-950/60 text-cyan-300 border border-cyan-800/40 text-[10px] shrink-0 font-semibold">
                    {group.matches.length}
                  </span>
                </div>

                {/* Match Lines */}
                {!isCollapsed && (
                  <div className="flex flex-col py-0.5">
                    {group.matches.map((m, idx) => (
                      <div
                        key={`${filePath}_${m.line}_${idx}`}
                        onClick={() => handleMatchClick(filePath, m.line)}
                        className="flex items-start gap-2 px-3 py-1 hover:bg-cyan-500/10 cursor-pointer text-[11px] text-slate-300 transition-colors"
                      >
                        <span className="text-slate-500 w-8 text-right shrink-0 select-none">{m.line}:</span>
                        <span className="truncate flex-1 text-slate-400 hover:text-slate-100">
                          {m.lineContent}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
};
