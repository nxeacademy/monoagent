import React, { useState, useEffect, useRef } from 'react';
import {
  RefreshCw,
  ExternalLink,
  Globe,
  Smartphone,
  Tablet,
  Monitor,
  Terminal,
  ChevronDown,
  ChevronUp,
  Sparkles,
  TerminalSquare,
  Trash2,
  AlertTriangle,
  XCircle,
  Info,
  ZoomIn,
  TestTube2,
  X,
  ArrowLeft,
  ArrowRight,
  Home,
  Lock,
  Camera,
  Crosshair,
  Activity,
  RotateCw,
  Copy,
  Check,
  Play,
  Maximize2,
  Minimize2,
  Layers,
  Code2,
} from 'lucide-react';
import { useTerminalStore } from '../../store/terminalStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAgentStore } from '../../store/agentStore';
import { sound } from '../../utils/audioFeedback';

interface ConsoleMessage {
  id: string;
  level: 'log' | 'warn' | 'error';
  message: string;
  time: number;
}

interface NetworkRequest {
  id: string;
  method: string;
  url: string;
  status: number;
  statusText: string;
  durationMs: number;
  time: number;
}

interface InspectedElement {
  tagName: string;
  id: string;
  className: string;
  innerText: string;
  rect: { width: number; height: number };
}

export const LivePreviewPanel: React.FC = () => {
  const { previewUrl, setPreviewUrl } = useTerminalStore();
  const {
    activeProject,
    layoutMode,
    setLayoutMode,
    setBottomPanelTab,
    toggleBottomOpen,
  } = useWorkspaceStore();
  const { sendPrompt, setActiveSpecialist } = useAgentStore();

  // Navigation & History State
  const defaultUrl = previewUrl || 'http://127.0.0.1:3000';
  const [urlInput, setUrlInput] = useState(defaultUrl);
  const [history, setHistory] = useState<string[]>([defaultUrl]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [iframeKey, setIframeKey] = useState(1);
  const [isReloading, setIsReloading] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Viewport & Orientation State
  const [deviceMode, setDeviceMode] = useState<'responsive' | 'tablet' | 'mobile'>('responsive');
  const [isLandscape, setIsLandscape] = useState(false);
  const [zoomScale, setZoomScale] = useState<number>(100);
  const [detectedPorts, setDetectedPorts] = useState<{ port: number; label: string; open: boolean }[]>([]);

  // Browser Control: Snapshot & Inspection
  const [isCapturing, setIsCapturing] = useState(false);
  const [snapshotFeedback, setSnapshotFeedback] = useState<string | null>(null);
  const [inspectActive, setInspectActive] = useState(false);
  const [inspectedElement, setInspectedElement] = useState<InspectedElement | null>(null);

  // Embedded Drawer State (Console, Network, Inspector)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeDrawerTab, setActiveDrawerTab] = useState<'console' | 'network' | 'inspector'>('console');
  const [consoleMessages, setConsoleMessages] = useState<ConsoleMessage[]>([]);
  const [consoleFilter, setConsoleFilter] = useState<'all' | 'log' | 'warn' | 'error'>('all');
  const [networkRequests, setNetworkRequests] = useState<NetworkRequest[]>([]);

  const consoleBottomRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const isSplitMode = layoutMode === 'preview';

  // Synchronize input with external changes to previewUrl
  useEffect(() => {
    if (previewUrl && previewUrl !== urlInput) {
      setUrlInput(previewUrl);
      setHistory((prev) => (prev[prev.length - 1] === previewUrl ? prev : [...prev, previewUrl]));
      setHistoryIndex((prev) => prev + 1);
    }
  }, [previewUrl]);

  // Scan open dev ports in parallel every 2.5s
  useEffect(() => {
    const scanPorts = async () => {
      try {
        const ports = await window.monoagent.preview?.detectPorts?.();
        if (ports) {
          setDetectedPorts(ports.filter((p: { port: number; label: string; open: boolean }) => p.open));
        }
      } catch {}
    };
    scanPorts();
    const timer = setInterval(scanPorts, 2500);
    return () => clearInterval(timer);
  }, []);

  // Safe Instant Hot-Reload when HTML/CSS/JS files change in workspace
  useEffect(() => {
    const unsub = window.monoagent.fs?.onFileChanges?.((data: { eventType: string; filename: string }) => {
      if (data && data.filename && data.filename.match(/\.(html|css|js|jsx|ts|tsx)$/i)) {
        setIframeKey((k) => k + 1);
      }
    });
    return () => unsub?.();
  }, []);

  // Sync preview URL from main process if available on startup
  useEffect(() => {
    window.monoagent.preview
      ?.getUrl?.()
      .then((url: string) => {
        if (url && (previewUrl === 'http://localhost:5173' || !previewUrl)) {
          setPreviewUrl(url);
          setUrlInput(url);
        }
      })
      .catch(() => {});
  }, []);

  // Sync workspace root to preview service
  useEffect(() => {
    if (activeProject?.path) {
      window.monoagent.preview?.setWorkspaceRoot?.(activeProject.path);
    }
  }, [activeProject?.path]);

  // Listen for console bridge, network requests, and element inspect events from iframe
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (!e.data || typeof e.data !== 'object') return;

      if (e.data.type === 'MONOAGENT_CONSOLE') {
        const newMsg: ConsoleMessage = {
          id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          level: e.data.level || 'log',
          message: e.data.message || '',
          time: e.data.time || Date.now(),
        };
        setConsoleMessages((prev) => [...prev.slice(-300), newMsg]);
      } else if (e.data.type === 'MONOAGENT_NETWORK') {
        const newReq: NetworkRequest = {
          id: `net_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          method: e.data.method || 'GET',
          url: e.data.url || '',
          status: e.data.status || 0,
          statusText: e.data.statusText || '',
          durationMs: e.data.durationMs || 0,
          time: e.data.time || Date.now(),
        };
        setNetworkRequests((prev) => [...prev.slice(-200), newReq]);
      } else if (e.data.type === 'MONOAGENT_ELEMENT_INSPECTED') {
        setInspectedElement({
          tagName: e.data.tagName || 'div',
          id: e.data.id || '',
          className: e.data.className || '',
          innerText: e.data.innerText || '',
          rect: e.data.rect || { width: 0, height: 0 },
        });
        setInspectActive(false);
        setActiveDrawerTab('inspector');
        setDrawerOpen(true);
        sound.playSuccess();
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  // Auto-scroll console
  useEffect(() => {
    if (drawerOpen && activeDrawerTab === 'console') {
      consoleBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [consoleMessages, drawerOpen, activeDrawerTab]);

  // ---------------------------------------------------------------------------
  // NAVIGATION HANDLERS
  // ---------------------------------------------------------------------------
  const navigateTo = (targetUrl: string) => {
    let url = targetUrl.trim();
    if (!url) {
      url = 'http://127.0.0.1:3000';
    } else if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'http://' + url;
    }
    setPreviewUrl(url);
    setUrlInput(url);
    setIframeKey((prev) => prev + 1);

    const nextHistory = history.slice(0, historyIndex + 1);
    nextHistory.push(url);
    setHistory(nextHistory);
    setHistoryIndex(nextHistory.length - 1);
  };

  const handleNavigate = (e: React.FormEvent) => {
    e.preventDefault();
    navigateTo(urlInput);
  };

  const handleGoBack = () => {
    if (historyIndex > 0) {
      const prevUrl = history[historyIndex - 1];
      setHistoryIndex(historyIndex - 1);
      setPreviewUrl(prevUrl);
      setUrlInput(prevUrl);
      setIframeKey((k) => k + 1);
    }
  };

  const handleGoForward = () => {
    if (historyIndex < history.length - 1) {
      const nextUrl = history[historyIndex + 1];
      setHistoryIndex(historyIndex + 1);
      setPreviewUrl(nextUrl);
      setUrlInput(nextUrl);
      setIframeKey((k) => k + 1);
    }
  };

  const handleGoHome = () => {
    const homeUrl = detectedPorts.length > 0 ? `http://127.0.0.1:${detectedPorts[0].port}` : 'http://127.0.0.1:3000';
    navigateTo(homeUrl);
  };

  const handleRefresh = () => {
    setIsReloading(true);
    setIframeKey((prev) => prev + 1);
    iframeRef.current?.contentWindow?.postMessage({ type: 'MONOAGENT_RELOAD' }, '*');
    setTimeout(() => setIsReloading(false), 500);
  };

  const handleHardReload = () => {
    setIsReloading(true);
    setConsoleMessages([]);
    setNetworkRequests([]);
    setIframeKey((prev) => prev + 1);
    setTimeout(() => setIsReloading(false), 600);
  };

  const switchPreset = (port: number) => {
    navigateTo(`http://127.0.0.1:${port}`);
  };

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(previewUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleOpenExternal = async () => {
    if (previewUrl && window.monoagent.shell?.openExternal) {
      await window.monoagent.shell.openExternal(previewUrl);
    } else {
      window.open(previewUrl, '_blank');
    }
  };

  // ---------------------------------------------------------------------------
  // BROWSER CONTROL: 1-CLICK SNAPSHOT TO CHAT
  // ---------------------------------------------------------------------------
  const handleCaptureSnapshot = async () => {
    try {
      setIsCapturing(true);
      sound.playClick();

      let dataUrl: string | null = null;
      if (window.monoagent.preview?.capturePage) {
        dataUrl = await window.monoagent.preview.capturePage();
      }

      if (dataUrl) {
        window.dispatchEvent(
          new CustomEvent('monoagent:attach-snapshot', {
            detail: {
              dataUrl,
              prompt: `Inspect this live preview snapshot of ${previewUrl} for visual defects, layout issues, or styling alignment.`,
              name: `preview-${Date.now()}.png`,
            },
          })
        );
        sound.playSuccess();
        setSnapshotFeedback('Snapshot Attached to Chat!');
        setTimeout(() => setSnapshotFeedback(null), 2500);
      } else {
        setSnapshotFeedback('Captured view!');
        setTimeout(() => setSnapshotFeedback(null), 1500);
      }
    } catch (e: any) {
      console.error('Capture snapshot failed:', e);
    } finally {
      setIsCapturing(false);
    }
  };

  // ---------------------------------------------------------------------------
  // BROWSER CONTROL: ELEMENT INSPECTOR
  // ---------------------------------------------------------------------------
  const toggleInspect = () => {
    const nextState = !inspectActive;
    setInspectActive(nextState);
    iframeRef.current?.contentWindow?.postMessage({ type: 'MONOAGENT_SET_INSPECT', enabled: nextState }, '*');
    if (nextState) {
      sound.playClick();
    }
  };

  const handleAskAIToModifyElement = () => {
    if (!inspectedElement || !activeProject) return;
    const selector = `<${inspectedElement.tagName}${inspectedElement.className ? '.' + inspectedElement.className.split(' ').join('.') : ''}>`;
    const prompt = `/ui Please inspect and update this UI element in "${activeProject.path}":
Element: \`${selector}\`
Dimensions: ${inspectedElement.rect.width}x${inspectedElement.rect.height}px
Text / Content: "${inspectedElement.innerText}"

Requirement: Modern dark glass aesthetic, responsive layout, smooth hover transition, and clean Tailwind styling.`;

    setActiveSpecialist('orchestrator');
    sendPrompt(activeProject.path, prompt);
    setInspectedElement(null);
  };

  // ---------------------------------------------------------------------------
  // CONSOLE & AI ERROR FIXING
  // ---------------------------------------------------------------------------
  const clearConsole = () => setConsoleMessages([]);
  const clearNetwork = () => setNetworkRequests([]);

  const errorCount = consoleMessages.filter((m) => m.level === 'error').length;
  const warnCount = consoleMessages.filter((m) => m.level === 'warn').length;

  const filteredConsole = consoleMessages.filter((m) => {
    if (consoleFilter === 'all') return true;
    return m.level === consoleFilter;
  });

  const handleSendErrorsToAI = () => {
    if (!activeProject) return;
    const errors = consoleMessages
      .filter((m) => m.level === 'error')
      .slice(-5)
      .map((e) => `• [${new Date(e.time).toLocaleTimeString()}] ${e.message}`)
      .join('\n');

    setActiveSpecialist('debugger');
    const prompt = `/fix The live browser preview at ${previewUrl} encountered runtime console errors:
${errors}

Please investigate the active project scripts, fix the cause of these console errors, and ensure the page executes cleanly.`;

    sendPrompt(activeProject.path, prompt);
  };

  // ---------------------------------------------------------------------------
  // RENDER
  // ---------------------------------------------------------------------------
  const isHttps = urlInput.startsWith('https://');
  const isLocal = urlInput.includes('127.0.0.1') || urlInput.includes('localhost');

  return (
    <div className="wave-tint flex flex-col h-full bg-[#040918] overflow-hidden select-none">
      {/* ========================================================================= */}
      {/* 1. TOP BROWSER CONTROLS TOOLBAR */}
      {/* ========================================================================= */}
      <div className="h-9 flex items-center justify-between gap-1.5 px-2 bg-[#070b16] border-b border-white/[0.08] select-none text-xs shrink-0">
        {/* Left: Dock Switcher OR Split Header Title + Nav Buttons */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!isSplitMode ? (
            <div className="flex items-center gap-1 pr-1.5 border-r border-white/[0.08]">
              <button
                onClick={() => setBottomPanelTab('terminal')}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
              >
                <Terminal size={11} />
                <span>Terminal</span>
              </button>
              <button
                onClick={() => setBottomPanelTab('preview')}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold text-cyan-400 bg-cyan-950/40 border border-cyan-800/40 cursor-pointer shadow-[0_0_8px_rgba(6,182,212,0.15)]"
              >
                <Globe size={11} className="animate-pulse" />
                <span>Browser</span>
              </button>
              <button
                onClick={() => setBottomPanelTab('tests')}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
              >
                <TestTube2 size={11} />
                <span>AutoTest</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 pr-2 border-r border-white/[0.08] text-cyan-400 font-mono font-bold text-[11px]">
              <Globe size={12} className="text-cyan-400" />
              <span>LIVE BROWSER</span>
            </div>
          )}

          {/* Browser Navigation History: Back, Forward, Reload, Home */}
          <div className="flex items-center gap-0.5">
            <button
              onClick={handleGoBack}
              disabled={historyIndex <= 0}
              className={`p-1 rounded transition-colors cursor-pointer ${
                historyIndex > 0 ? 'text-slate-300 hover:text-cyan-400 hover:bg-white/[0.05]' : 'text-slate-600 cursor-not-allowed'
              }`}
              title="Back"
            >
              <ArrowLeft size={12} />
            </button>
            <button
              onClick={handleGoForward}
              disabled={historyIndex >= history.length - 1}
              className={`p-1 rounded transition-colors cursor-pointer ${
                historyIndex < history.length - 1 ? 'text-slate-300 hover:text-cyan-400 hover:bg-white/[0.05]' : 'text-slate-600 cursor-not-allowed'
              }`}
              title="Forward"
            >
              <ArrowRight size={12} />
            </button>
            <button
              onClick={handleRefresh}
              className={`p-1 text-slate-400 hover:text-cyan-400 hover:bg-white/[0.05] rounded transition-all cursor-pointer ${
                isReloading ? 'animate-spin text-cyan-400' : ''
              }`}
              title="Reload Preview (Ctrl+R)"
            >
              <RefreshCw size={12} />
            </button>
            <button
              onClick={handleGoHome}
              className="p-1 text-slate-400 hover:text-cyan-400 hover:bg-white/[0.05] rounded transition-colors cursor-pointer"
              title="Go Home (Workspace Root / Port 3000)"
            >
              <Home size={12} />
            </button>
          </div>
        </div>

        {/* Center: Address Bar & Quick Port Presets */}
        <div className="flex-1 max-w-xl flex items-center gap-1.5">
          <form onSubmit={handleNavigate} className="flex-1 flex items-center">
            <div className="w-full relative flex items-center">
              {/* Protocol Badge */}
              <div className="absolute left-2 flex items-center text-slate-400 pointer-events-none">
                {isHttps ? (
                  <Lock size={10} className="text-emerald-400" />
                ) : isLocal ? (
                  <span className="text-[9px] font-mono text-cyan-400 font-bold">DEV</span>
                ) : (
                  <Globe size={11} className="text-slate-400" />
                )}
              </div>
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="http://127.0.0.1:3000"
                className="w-full bg-[#0a0f1d] border border-white/[0.08] rounded-md pl-9 pr-12 py-0.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/60 font-mono transition-all"
              />
              <div className="absolute right-1 flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="p-0.5 text-slate-400 hover:text-cyan-300 rounded cursor-pointer transition-colors"
                  title="Copy URL"
                >
                  {copiedUrl ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                </button>
              </div>
            </div>
          </form>

          {/* Quick Preset Port Pills with Live Port Detection */}
          <div className="flex items-center gap-1 shrink-0">
            {detectedPorts.length > 0 ? (
              detectedPorts.map((p) => {
                const isActive = previewUrl.includes(`:${p.port}`);
                return (
                  <button
                    key={p.port}
                    onClick={() => switchPreset(p.port)}
                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono transition-all cursor-pointer ${
                      isActive
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold shadow-[0_0_8px_rgba(6,182,212,0.2)]'
                        : 'bg-white/[0.04] text-slate-300 hover:text-slate-100 hover:bg-white/[0.08]'
                    }`}
                    title={`Connect to active port ${p.port}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span>:{p.port}</span>
                  </button>
                );
              })
            ) : (
              <>
                <button
                  onClick={() => switchPreset(3000)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer ${
                    previewUrl.includes(':3000')
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold'
                      : 'bg-white/[0.04] text-slate-400 hover:text-slate-200 hover:bg-white/[0.08]'
                  }`}
                  title="Static Workspace Server (Port 3000)"
                >
                  :3000
                </button>
                <button
                  onClick={() => switchPreset(5173)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer ${
                    previewUrl.includes(':5173')
                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40 font-semibold'
                      : 'bg-white/[0.04] text-slate-400 hover:text-slate-200 hover:bg-white/[0.08]'
                  }`}
                  title="Vite Dev Server (Port 5173)"
                >
                  :5173
                </button>
              </>
            )}
          </div>
        </div>

        {/* Right: Flagship Tools & Viewport Mode Toggles */}
        <div className="flex items-center gap-1 border-l border-white/[0.08] pl-1.5 shrink-0">
          {/* 1-Click Snapshot to Chat Button */}
          <button
            onClick={handleCaptureSnapshot}
            disabled={isCapturing}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold transition-all cursor-pointer border ${
              snapshotFeedback
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border-cyan-500/35 hover:shadow-[0_0_10px_rgba(6,182,212,0.25)]'
            }`}
            title="📸 Snapshot Viewport directly to Chat for Visual AI inspection"
          >
            <Camera size={11} className={isCapturing ? 'animate-pulse text-cyan-300' : 'text-cyan-400'} />
            <span className="hidden sm:inline">{snapshotFeedback || 'Snapshot'}</span>
          </button>

          {/* Element Inspector Crosshair Toggle */}
          <button
            onClick={toggleInspect}
            className={`p-1 rounded cursor-pointer transition-all ${
              inspectActive
                ? 'bg-cyan-500/30 text-cyan-300 border border-cyan-400/50 shadow-[0_0_8px_rgba(6,182,212,0.3)]'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
            }`}
            title="Inspect Element (Click any element in preview to view or ask AI to edit)"
          >
            <Crosshair size={12} className={inspectActive ? 'animate-spin' : ''} />
          </button>

          {/* Viewport Modes */}
          <div className="flex items-center bg-black/40 p-0.5 rounded border border-white/[0.06] ml-0.5">
            <button
              onClick={() => setDeviceMode('responsive')}
              className={`p-1 rounded cursor-pointer transition-colors ${
                deviceMode === 'responsive' ? 'text-cyan-300 bg-white/[0.1]' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Desktop / Responsive Fluid"
            >
              <Monitor size={11} />
            </button>
            <button
              onClick={() => setDeviceMode('tablet')}
              className={`p-1 rounded cursor-pointer transition-colors ${
                deviceMode === 'tablet' ? 'text-cyan-300 bg-white/[0.1]' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Tablet View (768px)"
            >
              <Tablet size={11} />
            </button>
            <button
              onClick={() => setDeviceMode('mobile')}
              className={`p-1 rounded cursor-pointer transition-colors ${
                deviceMode === 'mobile' ? 'text-cyan-300 bg-white/[0.1]' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Mobile View (375px)"
            >
              <Smartphone size={11} />
            </button>
          </div>

          {/* Orientation Rotate (for tablet & mobile) */}
          {(deviceMode === 'mobile' || deviceMode === 'tablet') && (
            <button
              onClick={() => setIsLandscape(!isLandscape)}
              className={`p-1 rounded cursor-pointer transition-colors ${
                isLandscape ? 'text-cyan-300 bg-cyan-950/40' : 'text-slate-400 hover:text-slate-200'
              }`}
              title={`Rotate to ${isLandscape ? 'Portrait' : 'Landscape'}`}
            >
              <RotateCw size={11} />
            </button>
          )}

          {/* Zoom Scaling Toggle */}
          <button
            onClick={() => setZoomScale((z) => (z === 100 ? 125 : z === 125 ? 75 : 100))}
            className="px-1.5 py-0.5 rounded text-[10px] font-mono text-slate-400 hover:text-slate-200 cursor-pointer"
            title="Zoom Scaling (75%, 100%, 125%)"
          >
            {zoomScale}%
          </button>

          {/* Dev Drawer Pill (Console & Errors) */}
          <button
            onClick={() => setDrawerOpen(!drawerOpen)}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer ml-0.5 ${
              drawerOpen
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200 bg-white/[0.04]'
            }`}
            title="Toggle Live Console & Dev Drawer"
          >
            <TerminalSquare size={11} />
            <span className="hidden md:inline">DevTools</span>
            {errorCount > 0 && (
              <span className="px-1 py-0.1 bg-rose-500/30 text-rose-300 border border-rose-500/50 rounded-full text-[9px] font-bold animate-pulse">
                {errorCount}
              </span>
            )}
          </button>

          {/* Open in External OS Browser */}
          <button
            onClick={handleOpenExternal}
            className="p-1 text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
            title="Open in default browser (Chrome/Edge)"
          >
            <ExternalLink size={12} />
          </button>

          {/* Close / Collapse Button */}
          {isSplitMode ? (
            <button
              onClick={() => setLayoutMode('code')}
              className="p-1 text-slate-400 hover:text-rose-400 hover:bg-white/[0.05] rounded transition-colors ml-0.5 cursor-pointer"
              title="Close Split Preview (Return to Code Mode)"
            >
              <X size={13} />
            </button>
          ) : (
            <button
              onClick={toggleBottomOpen}
              className="p-1 text-slate-400 hover:text-slate-200 hover:bg-white/[0.05] rounded transition-colors ml-0.5 cursor-pointer"
              title="Collapse Bottom Panel"
            >
              <ChevronDown size={13} />
            </button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. LIVE BROWSER FRAME & VIEWPORT CONTAINER */}
      {/* ========================================================================= */}
      <div className="flex-1 bg-[#03060f] flex items-center justify-center p-2 overflow-hidden relative">
        {/* Inspect Mode Active Banner */}
        {inspectActive && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 px-3 py-1 bg-cyan-950/90 border border-cyan-500/60 rounded-full shadow-[0_0_15px_rgba(6,182,212,0.4)] flex items-center gap-2 text-cyan-200 text-xs font-mono animate-bounce backdrop-blur-md">
            <Crosshair size={12} className="text-cyan-400 animate-spin" />
            <span>Hover & click any element in the preview to inspect</span>
            <button
              onClick={() => setInspectActive(false)}
              className="p-0.5 hover:text-white rounded"
            >
              <X size={11} />
            </button>
          </div>
        )}

        {/* Device Viewport Frame with Realistic Hardware Bezel */}
        <div
          style={{ transform: `scale(${zoomScale / 100})`, transformOrigin: 'center center' }}
          className={`h-full transition-all overflow-hidden flex flex-col relative ${
            deviceMode === 'mobile'
              ? isLandscape
                ? 'w-[720px] h-[375px] rounded-3xl shadow-2xl border-4 border-[#1e293b] bg-black'
                : 'w-[375px] h-[720px] max-h-full rounded-3xl shadow-2xl border-4 border-[#1e293b] bg-black'
              : deviceMode === 'tablet'
              ? isLandscape
                ? 'w-[960px] h-[700px] max-h-full rounded-2xl shadow-xl border-3 border-[#1e293b] bg-black'
                : 'w-[768px] h-[920px] max-h-full rounded-2xl shadow-xl border-3 border-[#1e293b] bg-black'
              : 'w-full rounded-lg border border-white/[0.08] bg-black/60 shadow-lg'
          }`}
        >
          {/* Mobile Speaker Notch */}
          {deviceMode === 'mobile' && !isLandscape && (
            <div className="h-4 bg-[#111827] flex items-center justify-center shrink-0">
              <div className="w-16 h-1 rounded-full bg-slate-700/60" />
            </div>
          )}

          <iframe
            ref={iframeRef}
            key={iframeKey}
            src={previewUrl}
            className="w-full h-full border-none bg-white flex-1"
            title="Live Preview"
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"
          />
        </div>

        {/* Floating Inspected Element Pill */}
        {inspectedElement && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-xl w-[90%] bg-[#090e1d]/95 border border-cyan-500/50 rounded-xl shadow-2xl backdrop-blur-md p-2 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 truncate">
              <span className="w-2 h-2 rounded-full bg-cyan-400 shrink-0" />
              <div className="truncate font-mono">
                <span className="text-cyan-300 font-bold">&lt;{inspectedElement.tagName}&gt;</span>
                {inspectedElement.className && (
                  <span className="text-slate-400 text-[11px] ml-1 truncate">.{inspectedElement.className.split(' ')[0]}</span>
                )}
                <span className="text-slate-500 text-[10px] ml-2">
                  ({inspectedElement.rect.width}×{inspectedElement.rect.height}px)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={handleAskAIToModifyElement}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-[11px] font-semibold transition-all cursor-pointer"
                title="Send element selector to AI to edit or restyle"
              >
                <Sparkles size={11} />
                <span>Ask AI to Edit</span>
              </button>
              <button
                onClick={() => setInspectedElement(null)}
                className="p-1 text-slate-400 hover:text-slate-200 rounded cursor-pointer"
              >
                <X size={12} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 3. DUAL-AGENT LIVE DEVTOOLS DRAWER (Console, Network, Inspector) */}
      {/* ========================================================================= */}
      {drawerOpen && (
        <div className="h-48 bg-[#070b16] border-t border-white/[0.08] flex flex-col shrink-0 font-mono text-[11px] z-30 shadow-2xl">
          {/* Drawer Header Tabs */}
          <div className="h-7 bg-[#090e1d] border-b border-white/[0.06] flex items-center justify-between px-3">
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setActiveDrawerTab('console')}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                    activeDrawerTab === 'console'
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <TerminalSquare size={11} />
                  <span>Console ({consoleMessages.length})</span>
                  {errorCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse ml-0.5" />}
                </button>
                <button
                  onClick={() => setActiveDrawerTab('network')}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                    activeDrawerTab === 'network'
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Activity size={11} />
                  <span>Network ({networkRequests.length})</span>
                </button>
                {inspectedElement && (
                  <button
                    onClick={() => setActiveDrawerTab('inspector')}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                      activeDrawerTab === 'inspector'
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Crosshair size={11} />
                    <span>DOM Inspector</span>
                  </button>
                )}
              </div>

              {/* Sub-Filters for Console */}
              {activeDrawerTab === 'console' && (
                <div className="flex items-center gap-1 ml-3 border-l border-white/[0.08] pl-3">
                  <button
                    onClick={() => setConsoleFilter('all')}
                    className={`px-1.5 py-0.2 rounded text-[10px] cursor-pointer ${
                      consoleFilter === 'all' ? 'bg-white/[0.1] text-cyan-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    All
                  </button>
                  <button
                    onClick={() => setConsoleFilter('log')}
                    className={`px-1.5 py-0.2 rounded text-[10px] cursor-pointer ${
                      consoleFilter === 'log' ? 'bg-cyan-500/20 text-cyan-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Logs
                  </button>
                  <button
                    onClick={() => setConsoleFilter('warn')}
                    className={`px-1.5 py-0.2 rounded text-[10px] cursor-pointer flex items-center gap-1 ${
                      consoleFilter === 'warn' ? 'bg-amber-500/20 text-amber-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Warn ({warnCount})
                  </button>
                  <button
                    onClick={() => setConsoleFilter('error')}
                    className={`px-1.5 py-0.2 rounded text-[10px] cursor-pointer flex items-center gap-1 ${
                      consoleFilter === 'error' ? 'bg-rose-500/20 text-rose-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Err ({errorCount})
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* 1-Click Fix Console Errors with AI */}
              {activeDrawerTab === 'console' && errorCount > 0 && (
                <button
                  onClick={handleSendErrorsToAI}
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-[10px] font-semibold transition-all cursor-pointer shadow-[0_0_8px_rgba(6,182,212,0.2)]"
                  title="Prompt MONOAGENT Dual-Agent swarm to repair these console errors"
                >
                  <Sparkles size={10} className="text-cyan-400" />
                  <span>Fix with AI ({errorCount})</span>
                </button>
              )}

              {activeDrawerTab === 'console' && (
                <button
                  onClick={clearConsole}
                  className="p-1 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                  title="Clear Console"
                >
                  <Trash2 size={11} />
                </button>
              )}

              {activeDrawerTab === 'network' && (
                <button
                  onClick={clearNetwork}
                  className="p-1 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                  title="Clear Network History"
                >
                  <Trash2 size={11} />
                </button>
              )}

              <button
                onClick={() => setDrawerOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                title="Close Drawer"
              >
                <ChevronDown size={13} />
              </button>
            </div>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 overflow-y-auto p-2">
            {/* TAB 1: CONSOLE */}
            {activeDrawerTab === 'console' && (
              <div className="flex flex-col gap-0.5">
                {filteredConsole.length === 0 && (
                  <div className="text-slate-500 text-center py-6 text-[10px] italic">
                    No console messages logged yet. Any script console output from your preview will appear here in real time.
                  </div>
                )}
                {filteredConsole.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-2 py-0.5 px-1.5 rounded ${
                      msg.level === 'error'
                        ? 'bg-rose-950/30 text-rose-300 border-l-2 border-l-rose-500'
                        : msg.level === 'warn'
                        ? 'bg-amber-950/30 text-amber-300 border-l-2 border-l-amber-500'
                        : 'text-slate-300 hover:bg-white/[0.02]'
                    }`}
                  >
                    <span className="text-slate-500 text-[9px] shrink-0 select-none">
                      {new Date(msg.time).toLocaleTimeString()}
                    </span>
                    <span className="shrink-0">
                      {msg.level === 'error' ? (
                        <XCircle size={11} className="text-rose-400 inline" />
                      ) : msg.level === 'warn' ? (
                        <AlertTriangle size={11} className="text-amber-400 inline" />
                      ) : (
                        <Info size={11} className="text-cyan-400 inline" />
                      )}
                    </span>
                    <span className="break-all whitespace-pre-wrap">{msg.message}</span>
                  </div>
                ))}
                <div ref={consoleBottomRef} />
              </div>
            )}

            {/* TAB 2: NETWORK MONITOR */}
            {activeDrawerTab === 'network' && (
              <div className="flex flex-col gap-1">
                {networkRequests.length === 0 && (
                  <div className="text-slate-500 text-center py-6 text-[10px] italic">
                    No fetch/XHR network activity intercepted yet.
                  </div>
                )}
                {networkRequests.map((req) => (
                  <div
                    key={req.id}
                    className="flex items-center justify-between py-1 px-2 rounded bg-black/30 border border-white/[0.04] text-[10px] font-mono hover:bg-white/[0.02]"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className="px-1 py-0.2 bg-cyan-950 text-cyan-300 border border-cyan-800 rounded text-[9px] font-bold">
                        {req.method}
                      </span>
                      <span className="text-slate-200 truncate">{req.url}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-semibold ${
                          req.status >= 200 && req.status < 300
                            ? 'text-emerald-400'
                            : req.status === 0 || req.status >= 400
                            ? 'text-rose-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {req.status || 'ERR'}
                      </span>
                      <span className="text-slate-500 text-[9px]">{req.durationMs}ms</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* TAB 3: DOM INSPECTOR */}
            {activeDrawerTab === 'inspector' && inspectedElement && (
              <div className="flex flex-col gap-2 p-1">
                <div className="flex items-center justify-between pb-1 border-b border-white/[0.06]">
                  <span className="text-cyan-300 font-bold">&lt;{inspectedElement.tagName}&gt;</span>
                  <span className="text-slate-500">
                    Dimensions: {inspectedElement.rect.width} × {inspectedElement.rect.height}px
                  </span>
                </div>
                {inspectedElement.className && (
                  <div className="text-[10px]">
                    <span className="text-slate-500">Classes: </span>
                    <span className="text-slate-300 font-mono break-all">{inspectedElement.className}</span>
                  </div>
                )}
                {inspectedElement.innerText && (
                  <div className="text-[10px]">
                    <span className="text-slate-500">Text Content: </span>
                    <span className="text-slate-300 italic truncate">"{inspectedElement.innerText}"</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
