import React, { useState, useRef, useEffect } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCw,
  FlipHorizontal,
  Copy,
  FolderOpen,
  Image as ImageIcon,
  Check,
  Grid,
  Moon,
  Sun,
  Sparkles,
  Info,
  Sliders,
  X,
  FileCode,
  Download,
} from 'lucide-react';
import { useAgentStore } from '../../store/agentStore';
import { useWorkspaceStore } from '../../store/workspaceStore';

interface ImageViewerProps {
  filePath: string;
  fileName: string;
  dataUrl: string;
}

export const ImageViewer: React.FC<ImageViewerProps> = ({ filePath, fileName, dataUrl }) => {
  const [currentDataUrl, setCurrentDataUrl] = useState<string>(dataUrl && dataUrl.startsWith('data:') ? dataUrl : '');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [inverted, setInverted] = useState(false);
  const [bgMode, setBgMode] = useState<'checker-dark' | 'checker-light' | 'obsidian' | 'white'>('checker-dark');
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [fileSizeBytes, setFileSizeBytes] = useState<number>(0);
  const [fileSizeFormatted, setFileSizeFormatted] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  const { activeProject } = useWorkspaceStore();
  const { sendPrompt } = useAgentStore();

  const ext = fileName.split('.').pop()?.toUpperCase() || 'IMG';

  useEffect(() => {
    // If dataUrl is missing or not a valid data: URI, load it cleanly via readImage
    if (!dataUrl || !dataUrl.startsWith('data:')) {
      window.monoagent.fs.readImage(filePath).then((res: any) => {
        if (res && res.dataUrl) {
          setCurrentDataUrl(res.dataUrl);
        }
      }).catch(console.error);
    } else {
      setCurrentDataUrl(dataUrl);
    }
  }, [filePath, dataUrl]);

  useEffect(() => {
    // Reset pan and zoom on file change
    setZoom(1);
    setRotation(0);
    setFlipped(false);
    setInverted(false);
    setPan({ x: 0, y: 0 });

    if (!currentDataUrl) return;

    const img = new Image();
    img.onload = () => {
      setDimensions({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.src = currentDataUrl;

    // Approximate file size from base64
    if (currentDataUrl.includes('base64,')) {
      const b64 = currentDataUrl.split('base64,')[1];
      const bytes = Math.round((b64.length * 3) / 4);
      setFileSizeBytes(bytes);
      if (bytes > 1024 * 1024) {
        setFileSizeFormatted(`${(bytes / (1024 * 1024)).toFixed(2)} MB`);
      } else if (bytes > 1024) {
        setFileSizeFormatted(`${(bytes / 1024).toFixed(1)} KB`);
      } else {
        setFileSizeFormatted(`${bytes} Bytes`);
      }
    }
  }, [filePath, currentDataUrl]);

  const handleZoomIn = () => setZoom((z) => Math.min(6, +(z + 0.25).toFixed(2)));
  const handleZoomOut = () => setZoom((z) => Math.max(0.15, +(z - 0.25).toFixed(2)));
  const handleResetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  const handleFitZoom = () => {
    setZoom(0.85);
    setPan({ x: 0, y: 0 });
  };
  const handleRotate = () => setRotation((r) => (r + 90) % 360);
  const handleFlip = () => setFlipped((f) => !f);

  // Non-passive native wheel listener to support zoom while completely preventing Chrome passive listener errors
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onNativeWheel = (e: WheelEvent) => {
      if (e.cancelable) {
        e.preventDefault();
      }
      if (e.deltaY < 0) {
        handleZoomIn();
      } else {
        handleZoomOut();
      }
    };

    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onNativeWheel);
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoom > 0.5) {
      setIsDragging(true);
      dragStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging) {
      setPan({
        x: e.clientX - dragStart.current.x,
        y: e.clientY - dragStart.current.y,
      });
    }
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleCopyPath = () => {
    navigator.clipboard.writeText(filePath);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleReveal = () => {
    window.monoagent.fs.revealInExplorer(filePath);
  };

  const handleAIInspect = () => {
    if (activeProject && currentDataUrl) {
      sendPrompt(
        activeProject.path,
        `Please inspect this visual asset: "${filePath}".
Analyze its dimensions (${dimensions ? `${dimensions.width}x${dimensions.height}` : 'unknown'}), visual fidelity, and recommend styling or responsive CSS/HTML integration.`,
        [currentDataUrl]
      );
    }
  };

  const calculateAspectRatio = (w: number, h: number) => {
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
    const divisor = gcd(w, h);
    return `${w / divisor}:${h / divisor}`;
  };

  return (
    <div
      ref={containerRef}
      className="flex-1 flex flex-col h-full select-none relative overflow-hidden bg-[#060a14]"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Top Details Pill Bar */}
      <div className="absolute top-3 left-4 z-20 flex items-center gap-2">
        <div className="flex items-center gap-2 px-3 py-1 rounded-xl bg-[#090f1d]/80 border border-white/[0.08] shadow-lg backdrop-blur-xl text-xs font-mono text-slate-300">
          <ImageIcon size={13} className="text-cyan-400" />
          <span className="font-semibold text-slate-200 truncate max-w-[200px]">{fileName}</span>
          <span className="px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 text-[10px] font-bold border border-cyan-400/30">
            {ext}
          </span>
          {dimensions && (
            <span className="text-slate-400 text-[11px] border-l border-white/[0.08] pl-2">
              {dimensions.width} × {dimensions.height} px
              <span className="text-slate-500 ml-1.5">({calculateAspectRatio(dimensions.width, dimensions.height)})</span>
            </span>
          )}
        </div>
      </div>

      {/* Top Right Quick Action Buttons */}
      <div className="absolute top-3 right-4 z-20 flex items-center gap-1.5">
        <button
          onClick={() => setShowInfoDrawer(!showInfoDrawer)}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-xl border text-xs font-mono transition-all backdrop-blur-xl ${
            showInfoDrawer
              ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40 shadow-[0_0_15px_rgba(6,182,212,0.2)]'
              : 'bg-[#090f1d]/80 text-slate-400 border-white/[0.08] hover:text-slate-200 hover:bg-[#121c32]/80'
          }`}
          title="Toggle Image Inspector Details"
        >
          <Info size={13} />
          <span>Info</span>
        </button>

        <button
          onClick={handleAIInspect}
          className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-gradient-to-r from-cyan-600 to-cyan-500 hover:from-cyan-500 hover:to-cyan-400 text-white font-medium text-xs transition-all shadow-[0_4px_16px_rgba(6,182,212,0.35)] border border-cyan-400/40 cursor-pointer"
          title="Analyze and inspect with MONOAGENT"
        >
          <Sparkles size={12} className="animate-pulse" />
          <span>AI Inspect</span>
        </button>
      </div>

      {/* Main Image Canvas */}
      <div
        className={`flex-1 flex items-center justify-center relative overflow-hidden cursor-${
          isDragging ? 'grabbing' : 'grab'
        } ${
          bgMode === 'checker-dark'
            ? 'bg-[#060a14] bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:16px_16px]'
            : bgMode === 'checker-light'
            ? 'bg-slate-300 bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:16px_16px]'
            : bgMode === 'obsidian'
            ? 'bg-[#04060d]'
            : 'bg-[#f8fafc]'
        }`}
      >
        {/* Soft Ambient Center Flare */}
        <div className="absolute w-[500px] h-[500px] bg-cyan-500/[0.07] rounded-full blur-3xl pointer-events-none" />

        {/* The Rendered Image Entity */}
        <div
          className="transition-transform duration-75 ease-out flex items-center justify-center p-8 will-change-transform"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg) scaleX(${
              flipped ? -1 : 1
            })`,
            filter: inverted ? 'invert(1)' : 'none',
          }}
        >
          {currentDataUrl ? (
            <img
              src={currentDataUrl}
              alt={fileName}
              draggable={false}
              className="max-h-[72vh] max-w-[72vw] object-contain shadow-2xl rounded-xl border border-white/[0.08]"
            />
          ) : (
            <div className="flex flex-col items-center justify-center p-8 text-slate-500 font-mono text-xs">
              <ImageIcon size={32} className="text-cyan-400/40 animate-pulse mb-2" />
              <span>Decoding image asset...</span>
            </div>
          )}
        </div>
      </div>

      {/* Floating Apple macOS / Google Pixel Glass Control Capsule */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 p-1.5 rounded-2xl bg-[#090f1d]/85 border border-white/[0.12] shadow-[0_12px_45px_rgba(0,0,0,0.65)] backdrop-blur-2xl text-xs font-mono text-slate-300">
        {/* Zoom Steppers & Readout */}
        <div className="flex items-center gap-1 pl-1">
          <button
            onClick={handleZoomOut}
            className="p-1.5 rounded-xl hover:bg-white/[0.08] text-slate-400 hover:text-slate-100 transition-colors"
            title="Zoom Out (Wheel Down)"
          >
            <ZoomOut size={14} />
          </button>

          {/* Zoom Slider */}
          <input
            type="range"
            min="0.2"
            max="4"
            step="0.05"
            value={zoom}
            onChange={(e) => setZoom(parseFloat(e.target.value))}
            className="w-16 h-1 bg-white/[0.1] rounded-lg appearance-none cursor-pointer accent-cyan-400"
            title={`Zoom Level: ${Math.round(zoom * 100)}%`}
          />

          <button
            onClick={handleResetZoom}
            className="px-2 py-0.5 rounded-xl hover:bg-white/[0.08] text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 transition-colors min-w-[48px] text-center"
            title="Reset to 100% (1:1)"
          >
            {Math.round(zoom * 100)}%
          </button>

          <button
            onClick={handleZoomIn}
            className="p-1.5 rounded-xl hover:bg-white/[0.08] text-slate-400 hover:text-slate-100 transition-colors"
            title="Zoom In (Wheel Up)"
          >
            <ZoomIn size={14} />
          </button>

          <button
            onClick={handleFitZoom}
            className="p-1.5 rounded-xl hover:bg-white/[0.08] text-slate-400 hover:text-slate-100 transition-colors"
            title="Fit to Screen"
          >
            <Maximize2 size={13} />
          </button>
        </div>

        <div className="h-4 w-px bg-white/[0.1] mx-0.5" />

        {/* Orientation & Transform Tools */}
        <div className="flex items-center gap-1">
          <button
            onClick={handleRotate}
            className="p-1.5 rounded-xl hover:bg-white/[0.08] text-slate-400 hover:text-slate-100 transition-colors"
            title="Rotate 90°"
          >
            <RotateCw size={14} />
          </button>

          <button
            onClick={handleFlip}
            className={`p-1.5 rounded-xl transition-colors ${
              flipped ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:bg-white/[0.08]'
            }`}
            title="Flip Horizontal"
          >
            <FlipHorizontal size={14} />
          </button>
        </div>

        <div className="h-4 w-px bg-white/[0.1] mx-0.5" />

        {/* Canvas Background Grid Switcher */}
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => setBgMode('checker-dark')}
            className={`p-1.5 rounded-xl transition-colors ${
              bgMode === 'checker-dark' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:bg-white/[0.08]'
            }`}
            title="Dark Checkerboard Grid"
          >
            <Grid size={14} />
          </button>

          <button
            onClick={() => setBgMode('obsidian')}
            className={`p-1.5 rounded-xl transition-colors ${
              bgMode === 'obsidian' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:bg-white/[0.08]'
            }`}
            title="Obsidian Dark Background"
          >
            <Moon size={14} />
          </button>

          <button
            onClick={() => setBgMode('white')}
            className={`p-1.5 rounded-xl transition-colors ${
              bgMode === 'white' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:bg-white/[0.08]'
            }`}
            title="Light Background"
          >
            <Sun size={14} />
          </button>
        </div>

        <div className="h-4 w-px bg-white/[0.1] mx-0.5" />

        {/* Copy Path & Reveal File */}
        <div className="flex items-center gap-1 pr-1">
          <button
            onClick={handleCopyPath}
            className="p-1.5 rounded-xl hover:bg-white/[0.08] text-slate-400 hover:text-slate-100 transition-colors"
            title="Copy Absolute Path"
          >
            {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
          </button>

          <button
            onClick={handleReveal}
            className="p-1.5 rounded-xl hover:bg-white/[0.08] text-slate-400 hover:text-slate-100 transition-colors"
            title="Reveal in Explorer"
          >
            <FolderOpen size={14} />
          </button>
        </div>
      </div>

      {/* Slide-in Image Inspector Drawer (Apple macOS Get Info style) */}
      {showInfoDrawer && (
        <div className="absolute top-14 right-4 z-30 w-72 p-4 rounded-2xl bg-[#090f1d]/90 border border-white/[0.12] shadow-[0_16px_50px_rgba(0,0,0,0.7)] backdrop-blur-2xl animate-in fade-in slide-in-from-right-4 duration-150 text-xs font-mono">
          <div className="flex items-center justify-between pb-3 border-b border-white/[0.08] mb-3">
            <span className="font-bold text-slate-200 text-sm">Asset Inspector</span>
            <button
              onClick={() => setShowInfoDrawer(false)}
              className="p-1 text-slate-500 hover:text-slate-300 rounded-lg hover:bg-white/[0.06] transition-colors"
            >
              <X size={14} />
            </button>
          </div>

          <div className="flex flex-col gap-2.5 text-slate-400">
            <div>
              <span className="text-[10px] text-slate-500 block uppercase">File Name</span>
              <span className="text-slate-200 font-semibold break-all">{fileName}</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[10px] text-slate-500 block uppercase">Format</span>
                <span className="text-cyan-300 font-bold">{ext}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block uppercase">File Size</span>
                <span className="text-slate-200">{fileSizeFormatted || 'Unknown'}</span>
              </div>
            </div>

            {dimensions && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[10px] text-slate-500 block uppercase">Dimensions</span>
                  <span className="text-slate-200 font-semibold">{dimensions.width} × {dimensions.height} px</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block uppercase">Aspect Ratio</span>
                  <span className="text-slate-200">{calculateAspectRatio(dimensions.width, dimensions.height)}</span>
                </div>
              </div>
            )}

            <div>
              <span className="text-[10px] text-slate-500 block uppercase">Full Path</span>
              <span className="text-[10.5px] text-slate-300 break-all select-all block p-1.5 rounded-lg bg-black/40 border border-white/[0.04]">
                {filePath}
              </span>
            </div>

            <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between text-[11px]">
              <span className="text-slate-500">Color Profile</span>
              <span className="text-emerald-400">sRGB • Alpha</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};