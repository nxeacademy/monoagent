import React, { useState } from 'react';
import {
  Copy,
  Check,
  GitCompare,
  Info,
  AlertTriangle,
  Lightbulb,
  ShieldAlert,
  CheckCircle2,
  Circle,
  ExternalLink,
  Globe,
  Hash,
  WrapText,
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useTerminalStore } from '../../store/terminalStore';

interface MarkdownMessageProps {
  content: string;
  msgId: string;
  isStreaming?: boolean;
}

const KEYWORDS_REGEX =
  /\b(import|export|from|default|const|let|var|function|return|async|await|if|else|for|while|switch|case|break|continue|try|catch|finally|throw|new|class|extends|implements|interface|type|enum|public|private|protected|readonly|static|true|false|null|undefined|def|elif|pass|with|as|SELECT|FROM|WHERE|INSERT|INTO|UPDATE|DELETE|CREATE|TABLE)\b/g;

function highlightCodeLine(line: string, lang: string): React.ReactNode {
  if (!line) return ' ';
  const lowerLang = lang.toLowerCase();

  // Fast full-line comment check
  const trimmed = line.trim();
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('* ') ||
    trimmed.startsWith('<!--')
  ) {
    return <span className="text-slate-500 italic">{line}</span>;
  }

  // HTML / XML / TSX tag quick styling
  if (lowerLang === 'html' || lowerLang === 'xml' || lowerLang === 'svg') {
    const parts = line.split(/(<\/?[a-zA-Z0-9\-]+(?:\s|>|$)|"[^"]*"|'[^']*')/g);
    return parts.map((p, idx) => {
      if (!p) return null;
      if (p.startsWith('<')) return <span key={idx} className="text-sky-400 font-semibold">{p}</span>;
      if (p.startsWith('"') || p.startsWith("'")) return <span key={idx} className="text-emerald-300">{p}</span>;
      return <span key={idx}>{p}</span>;
    });
  }

  // JSON key/string/number highlighting
  if (lowerLang === 'json') {
    const parts = line.split(/("[^"]+"\s*:|"[^"]*"|\b(?:true|false|null|\d+(?:\.\d+)?)\b)/g);
    return parts.map((p, idx) => {
      if (!p) return null;
      if (p.endsWith(':') && p.startsWith('"')) return <span key={idx} className="text-cyan-300">{p}</span>;
      if (p.startsWith('"')) return <span key={idx} className="text-emerald-300">{p}</span>;
      if (/^(true|false|null)$/.test(p)) return <span key={idx} className="text-violet-400">{p}</span>;
      if (/^\d/.test(p)) return <span key={idx} className="text-amber-300">{p}</span>;
      return <span key={idx}>{p}</span>;
    });
  }

  // General code tokenizer (strings, inline comments, keywords, numbers)
  const tokens = line.split(/(\/\/.*$|`[^`]*`|"[^"]*"|'[^']*'|\b\d+(?:\.\d+)?\b)/g);
  return tokens.map((tok, idx) => {
    if (!tok) return null;
    if (tok.startsWith('//')) return <span key={idx} className="text-slate-500 italic">{tok}</span>;
    if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      return <span key={idx} className="text-emerald-300">{tok}</span>;
    }
    if (/^\d/.test(tok)) {
      return <span key={idx} className="text-amber-300">{tok}</span>;
    }

    const kwParts = tok.split(KEYWORDS_REGEX);
    return kwParts.map((sub, sIdx) => {
      if (!sub) return null;
      if (KEYWORDS_REGEX.test(sub)) {
        KEYWORDS_REGEX.lastIndex = 0;
        return (
          <span key={`${idx}_${sIdx}`} className="text-violet-300 font-medium">
            {sub}
          </span>
        );
      }
      KEYWORDS_REGEX.lastIndex = 0;
      return <span key={`${idx}_${sIdx}`}>{sub}</span>;
    });
  });
}

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(line.trim());
}

function parseTableRow(line: string): string[] {
  const cleaned = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return cleaned.split('|').map((cell) => cell.trim());
}

export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({ content, msgId, isStreaming = false }) => {
  const [copiedBlock, setCopiedBlock] = useState<string | null>(null);
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [wrapLines, setWrapLines] = useState(false);
  const { activeProject, openFiles, activeFilePath, setActiveDiff, setLayoutMode, setBottomPanelTab, openFile } =
    useWorkspaceStore();

  const handleCopy = (text: string, blockId: string) => {
    navigator.clipboard.writeText(text);
    setCopiedBlock(blockId);
    setTimeout(() => setCopiedBlock(null), 2000);
  };

  const handleApplyDiff = (code: string) => {
    const activeFile = openFiles.find((f) => f.path === activeFilePath);
    if (activeFile) {
      setActiveDiff({
        filePath: activeFile.path,
        originalContent: activeFile.content,
        proposedContent: code,
      });
      setLayoutMode('diff');
    }
  };

  const handleOpenFilename = (filename: string) => {
    if (!activeProject?.path || !filename) return;
    const fullPath = `${activeProject.path}/${filename.replace(/^[/\\]+/, '')}`;
    const base = filename.split(/[\\/]/).pop() || filename;
    openFile(fullPath, base);
  };

  const renderInline = (text: string): React.ReactNode => {
    const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|(?<!\*)\*[^*]+\*(?!\*)|\[[^\]]+\]\([^)]+\))/g;
    const parts = text.split(tokenRegex);

    return parts.map((part, i) => {
      if (!part) return null;

      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        // Inline code — tool names like `preview_start` / `preview_console`
        // render as small chips. inline-block + max-w-full + break-all lets
        // a sequence of chips wrap cleanly onto the next line at chat-panel
        // width instead of overflowing or clipping at the panel edge.
        return (
          <code
            key={i}
            className="inline-block align-middle max-w-full px-1.5 py-0.5 mx-0.5 my-0.5 rounded-md bg-white/[0.08] text-cyan-300 font-mono text-[11px] border border-white/[0.08] select-text shadow-2xs break-all whitespace-normal"
          >
            {part.slice(1, -1)}
          </code>
        );
      }

      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={i} className="font-semibold text-white tracking-wide">
            {part.slice(2, -2)}
          </strong>
        );
      }

      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        return (
          <em key={i} className="text-slate-300 italic">
            {part.slice(1, -1)}
          </em>
        );
      }

      const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const href = linkMatch[2];
        return (
          <a
            key={i}
            href={href}
            onClick={(e) => {
              if (href.startsWith('file:///') && activeProject?.path) {
                e.preventDefault();
                const local = decodeURIComponent(href.replace(/^file:\/\/\//, '').split('#')[0]);
                openFile(local, local.split(/[\\/]/).pop() || local);
              }
            }}
            target="_blank"
            rel="noreferrer"
            className="text-cyan-400 hover:text-cyan-300 underline underline-offset-2 transition-colors font-medium"
          >
            {linkMatch[1]}
          </a>
        );
      }

      return <span key={i}>{part}</span>;
    });
  };

  const renderAlert = (alertType: string, bodyText: string, key: string | number) => {
    const type = alertType.toUpperCase();
    let borderColor = 'border-cyan-500/40';
    let bgColor = 'bg-cyan-950/20';
    let textColor = 'text-cyan-300';
    let Icon = Info;

    if (type === 'NOTE') {
      borderColor = 'border-blue-500/40';
      bgColor = 'bg-blue-950/20';
      textColor = 'text-blue-300';
      Icon = Info;
    } else if (type === 'TIP') {
      borderColor = 'border-emerald-500/40';
      bgColor = 'bg-emerald-950/20';
      textColor = 'text-emerald-300';
      Icon = Lightbulb;
    } else if (type === 'IMPORTANT') {
      borderColor = 'border-purple-500/40';
      bgColor = 'bg-purple-950/20';
      textColor = 'text-purple-300';
      Icon = AlertTriangle;
    } else if (type === 'WARNING' || type === 'CAUTION') {
      borderColor = 'border-rose-500/40';
      bgColor = 'bg-rose-950/20';
      textColor = 'text-rose-300';
      Icon = ShieldAlert;
    }

    return (
      <div key={key} className={`my-2 p-3 rounded-xl border ${borderColor} ${bgColor} flex flex-col gap-1 text-xs shadow-xs`}>
        <div className={`flex items-center gap-1.5 font-bold tracking-wider uppercase text-[10px] ${textColor}`}>
          <Icon size={13} />
          <span>{type}</span>
        </div>
        <div className="text-slate-200 leading-relaxed pl-5">{renderInline(bodyText)}</div>
      </div>
    );
  };

  const normalizeContent = (raw: string): { processed: string; isLiveFence: boolean } => {
    let clean = raw.replace(/([^\n])\s+(\d+\.\s+\*\*)/g, '$1\n\n$2');
    const fences = clean.match(/```/g);
    let isLiveFence = false;
    if (fences && fences.length % 2 === 1) {
      clean = clean + '\n```';
      isLiveFence = true;
    }
    return { processed: clean, isLiveFence };
  };

  const { processed, isLiveFence } = normalizeContent(content);
  const codeFenceParts = processed.split(/(```[\s\S]*?```)/g);

  return (
    <div className="markdown-body flex flex-col gap-2 text-xs text-slate-200 leading-relaxed font-sans select-text min-w-0 max-w-full break-words [overflow-wrap:anywhere]">
      {codeFenceParts.map((section, secIdx) => {
        if (section.startsWith('```') && section.endsWith('```')) {
          const lines = section.slice(3, -3).trim().split('\n');
          const firstLine = lines[0]?.trim() || '';
          let lang = 'code';
          let filename = '';
          const langMatch = firstLine.match(/^([a-zA-Z0-9_\-#+.]+)(?:\s+(.*))?$/);
          const hasFenceHeader = Boolean(
            langMatch && !firstLine.includes(';') && !firstLine.includes('{') && !firstLine.includes('=')
          );
          if (hasFenceHeader && langMatch) {
            lang = langMatch[1];
            filename = (langMatch[2] || '').trim();
          }
          const codeLines = hasFenceHeader ? lines.slice(1) : lines;
          const code = codeLines.join('\n');
          const blockId = `${msgId}_code_${secIdx}`;
          const isActivelyStreaming = isStreaming && isLiveFence && secIdx === codeFenceParts.length - 2;
          const isHtmlBlock = lang.toLowerCase() === 'html' || filename.toLowerCase().endsWith('.html');

          return (
            <div
              key={blockId}
              className="my-2.5 rounded-2xl bg-[#060a14] border border-white/[0.12] overflow-hidden shadow-2xl transition-all duration-200 group/code"
            >
              <div className="flex items-center justify-between px-3 py-2 bg-[#090e1d] border-b border-white/[0.08] text-[10px] font-mono select-none gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="flex items-center gap-1.5 mr-1 shrink-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]/90 border border-[#e0443e]/40" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]/90 border border-[#dea123]/40" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]/90 border border-[#1aab29]/40" />
                  </div>

                  <span className="uppercase text-cyan-300 font-bold tracking-wider px-2 py-0.5 rounded-md bg-cyan-950/60 border border-cyan-500/30 text-[9.5px] shrink-0">
                    {lang}
                  </span>

                  {filename && (
                    <button
                      type="button"
                      onClick={() => handleOpenFilename(filename)}
                      className="flex items-center gap-1 text-[10px] font-mono text-amber-300 hover:text-amber-200 font-semibold px-2 py-0.5 rounded-md bg-amber-950/40 hover:bg-amber-950/70 border border-amber-500/30 truncate max-w-[180px] shrink-0 cursor-pointer transition-colors"
                      title={`Open ${filename} in Editor`}
                    >
                      <span className="truncate">{filename}</span>
                      <ExternalLink size={9} />
                    </button>
                  )}

                  <span className="text-[9.5px] font-mono text-slate-500 hidden sm:inline shrink-0">
                    {codeLines.length} lines
                  </span>

                  {isActivelyStreaming && (
                    <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-cyan-950/80 border border-cyan-400/40 text-[9px] font-mono text-cyan-300 font-semibold">
                      <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
                      STREAMING
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWrapLines((v) => !v)}
                    className={`p-1 rounded-md transition-colors cursor-pointer border ${
                      wrapLines
                        ? 'text-cyan-300 bg-white/[0.06] border-white/[0.1]'
                        : 'text-slate-500 border-transparent hover:text-slate-300'
                    }`}
                    title="Toggle soft line wrap"
                  >
                    <WrapText size={10} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLineNumbers((v) => !v)}
                    className={`p-1 rounded-md transition-colors cursor-pointer border ${
                      showLineNumbers
                        ? 'text-cyan-300 bg-white/[0.06] border-white/[0.1]'
                        : 'text-slate-500 border-transparent hover:text-slate-300'
                    }`}
                    title="Toggle line numbers"
                  >
                    <Hash size={10} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(code, blockId)}
                    className="flex items-center gap-1 text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer py-0.5 px-2 rounded-md hover:bg-white/[0.06] border border-transparent hover:border-white/[0.08]"
                    title="Copy code to clipboard"
                  >
                    {copiedBlock === blockId ? (
                      <Check size={11} className="text-emerald-400" />
                    ) : (
                      <Copy size={11} />
                    )}
                    <span>{copiedBlock === blockId ? 'Copied' : 'Copy'}</span>
                  </button>
                  {isHtmlBlock && (
                    <button
                      type="button"
                      onClick={() => {
                        useTerminalStore.getState().setPreviewUrl('http://127.0.0.1:3000');
                        setBottomPanelTab('preview');
                        setLayoutMode('preview');
                      }}
                      className="flex items-center gap-1 text-emerald-300 hover:text-emerald-200 font-semibold transition-colors cursor-pointer py-0.5 px-2 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30"
                      title="Open Live Preview"
                    >
                      <Globe size={11} />
                      <span>Preview</span>
                    </button>
                  )}
                  {activeFilePath && (
                    <button
                      type="button"
                      onClick={() => handleApplyDiff(code)}
                      className="flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-semibold transition-colors cursor-pointer py-0.5 px-2 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30"
                      title="Review differences against active editor file"
                    >
                      <GitCompare size={11} />
                      <span>Diff</span>
                    </button>
                  )}
                </div>
              </div>

              <pre className="p-3 text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed selection:bg-cyan-500/30 bg-[#060a14] border-l-2 border-cyan-500/30">
                {codeLines.map((cl, cIdx) => (
                  <div key={cIdx} className={`flex ${wrapLines ? 'w-full' : 'min-w-max'}`}>
                    {showLineNumbers && (
                      <span className="select-none w-8 pr-3 text-right text-slate-600 shrink-0 text-[10px]">
                        {cIdx + 1}
                      </span>
                    )}
                    <span className={wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}>
                      {highlightCodeLine(cl, lang)}
                    </span>
                  </div>
                ))}
                {isActivelyStreaming && (
                  <span className="inline-block w-1.5 h-3.5 bg-cyan-400 ml-1 rounded-xs animate-pulse align-middle" />
                )}
              </pre>
            </div>
          );
        }

        const lines = section.split('\n');
        const nodes: React.ReactNode[] = [];

        for (let lIdx = 0; lIdx < lines.length; lIdx++) {
          const line = lines[lIdx];
          const trimmed = line.trim();

          if (!trimmed) {
            nodes.push(<div key={lIdx} className="h-1.5" />);
            continue;
          }

          // GFM Pipe Table detection
          if (trimmed.includes('|') && lIdx + 1 < lines.length && isTableSeparator(lines[lIdx + 1])) {
            const headers = parseTableRow(trimmed);
            const rows: string[][] = [];
            let rIdx = lIdx + 2;
            while (rIdx < lines.length && lines[rIdx].trim().includes('|')) {
              rows.push(parseTableRow(lines[rIdx]));
              rIdx++;
            }
            lIdx = rIdx - 1;
            nodes.push(
              <div
                key={`tbl_${secIdx}_${lIdx}`}
                className="my-2 overflow-x-auto rounded-xl border border-white/[0.1] bg-[#060a14]/90 shadow-md"
              >
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-white/[0.04] border-b border-white/[0.08]">
                      {headers.map((h, hIdx) => (
                        <th key={hIdx} className="px-3 py-2 font-mono font-semibold text-cyan-300 whitespace-nowrap">
                          {renderInline(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, rowIdx) => (
                      <tr key={rowIdx} className="border-b border-white/[0.05] last:border-none hover:bg-white/[0.03]">
                        {headers.map((_, colIdx) => (
                          <td key={colIdx} className="px-3 py-1.5 text-slate-300 align-top">
                            {renderInline(row[colIdx] || '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
            continue;
          }

          const alertMatch = trimmed.match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
          if (alertMatch) {
            nodes.push(renderAlert(alertMatch[1], alertMatch[2], `${secIdx}_${lIdx}`));
            continue;
          }

          // Standard blockquote: > quote
          if (trimmed.startsWith('> ')) {
            nodes.push(
              <blockquote
                key={lIdx}
                className="pl-3 py-1 my-1 border-l-2 border-cyan-500/50 bg-white/[0.02] rounded-r-lg text-slate-300 italic text-xs"
              >
                {renderInline(trimmed.slice(2))}
              </blockquote>
            );
            continue;
          }

          if (trimmed.startsWith('# ')) {
            nodes.push(
              <h1
                key={lIdx}
                className="text-base font-bold text-white border-b border-cyan-500/25 pb-1.5 mt-3 mb-1.5 tracking-tight flex items-center gap-2"
              >
                <span className="w-1.5 h-4 rounded-full bg-cyan-400 shrink-0" />
                <span>{renderInline(trimmed.slice(2))}</span>
              </h1>
            );
            continue;
          }
          if (trimmed.startsWith('## ')) {
            nodes.push(
              <h2
                key={lIdx}
                className="text-sm font-bold text-cyan-300 mt-2.5 mb-1 tracking-tight flex items-center gap-1.5"
              >
                <span className="w-1 h-3 rounded-full bg-violet-400 shrink-0" />
                <span>{renderInline(trimmed.slice(3))}</span>
              </h2>
            );
            continue;
          }
          if (trimmed.startsWith('### ')) {
            nodes.push(
              <h3
                key={lIdx}
                className="text-xs font-bold text-slate-200 mt-2 mb-0.5 tracking-wide uppercase flex items-center gap-1"
              >
                <span className="text-cyan-400 font-mono">▸</span>
                <span>{renderInline(trimmed.slice(4))}</span>
              </h3>
            );
            continue;
          }
          if (trimmed.startsWith('#### ')) {
            nodes.push(
              <h4 key={lIdx} className="text-xs font-semibold text-slate-300 mt-1.5 mb-0.5 tracking-wide">
                {renderInline(trimmed.slice(5))}
              </h4>
            );
            continue;
          }

          if (/^[-*_]{3,}$/.test(trimmed)) {
            nodes.push(<hr key={lIdx} className="border-t border-white/[0.08] my-2.5" />);
            continue;
          }

          const checkMatch = trimmed.match(/^[-*•]\s+\[([ xX])\]\s+(.*)$/);
          if (checkMatch) {
            const isDone = checkMatch[1].toLowerCase() === 'x';
            nodes.push(
              <div key={lIdx} className="flex items-start gap-2 pl-2 my-0.5 group/check">
                <span className="mt-0.5 shrink-0">
                  {isDone ? (
                    <CheckCircle2 size={13} className="text-emerald-400" />
                  ) : (
                    <Circle size={13} className="text-slate-500" />
                  )}
                </span>
                <span
                  className={`flex-1 text-slate-200 leading-relaxed text-xs ${
                    isDone ? 'line-through text-slate-400' : ''
                  }`}
                >
                  {renderInline(checkMatch[2])}
                </span>
              </div>
            );
            continue;
          }

          const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
          if (numMatch) {
            nodes.push(
              <div key={lIdx} className="flex items-start gap-2 pl-1 my-0.5">
                <span className="shrink-0 w-4.5 h-4.5 rounded-full bg-cyan-950/70 border border-cyan-500/40 text-cyan-300 font-mono text-[9.5px] font-bold flex items-center justify-center mt-0.5 shadow-2xs">
                  {numMatch[1]}
                </span>
                <div className="flex-1 text-slate-200 leading-relaxed text-xs">{renderInline(numMatch[2])}</div>
              </div>
            );
            continue;
          }

          const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
          if (bulletMatch) {
            nodes.push(
              <div key={lIdx} className="flex items-start gap-2 pl-2 my-0.5">
                <span className="text-cyan-400 mt-1 select-none text-[8px]">◆</span>
                <div className="flex-1 text-slate-200 leading-relaxed text-xs">{renderInline(bulletMatch[1])}</div>
              </div>
            );
            continue;
          }

          nodes.push(
            <p key={lIdx} className="leading-relaxed text-xs text-slate-200">
              {renderInline(line)}
            </p>
          );
        }

        return (
          <div key={secIdx} className="space-y-1.5">
            {nodes}
          </div>
        );
      })}
    </div>
  );
};
