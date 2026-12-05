import React from 'react';

// ============================================================================
// 🎨 REAL DEVELOPER & PROGRAMMING VECTOR SVG ICON COLLECTION
// Pixel-perfect, high-DPI, accurate brand colors, zero lag
// ============================================================================

const ReactIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <ellipse cx="12" cy="12" rx="10" ry="4" stroke="#00D8FF" strokeWidth="1.5" />
    <ellipse cx="12" cy="12" rx="10" ry="4" stroke="#00D8FF" strokeWidth="1.5" transform="rotate(60 12 12)" />
    <ellipse cx="12" cy="12" rx="10" ry="4" stroke="#00D8FF" strokeWidth="1.5" transform="rotate(120 12 12)" />
    <circle cx="12" cy="12" r="1.8" fill="#00D8FF" />
  </svg>
);

const TypeScriptIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2" y="2" width="20" height="20" rx="3.5" fill="#3178C6" />
    <path d="M5.5 10h6M8.5 10v8" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M14 17.5c1 .7 2.2.9 3.2.4s1.2-1.4.7-2.1c-.6-.8-2.2-1.1-2.5-2-.3-.8.2-1.7 1.1-2.1 1-.4 2.1 0 2.7.7" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

const JavaScriptIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2" y="2" width="20" height="20" rx="3.5" fill="#F7DF1E" />
    <path d="M8.5 13.5v3.5c0 1.2-.7 1.8-1.7 1.6-.7-.1-1.2-.5-1.3-1" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M13.5 17.5c1 .7 2.2.9 3.2.4s1.2-1.4.7-2.1c-.6-.8-2.2-1.1-2.5-2-.3-.8.2-1.7 1.1-2.1 1-.4 2.1 0 2.7.7" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

const HtmlIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M4 3l1.5 16.5L12 22l6.5-2.5L20 3H4z" fill="#E34F26" />
    <path d="M12 4.5v15.7l5.2-1.9L18.4 4.5H12z" fill="#EF652A" />
    <path d="M7.5 7.5h9l-.3 3.5h-5.5l.2 2.5h5l-.5 5-3.9 1.1-3.9-1.1-.3-3h2.3l.1 1.6 1.8.5 1.8-.5.2-2H8l-.5-6.6z" fill="#ffffff" />
  </svg>
);

const CssIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M4 3l1.5 16.5L12 22l6.5-2.5L20 3H4z" fill="#1572B6" />
    <path d="M12 4.5v15.7l5.2-1.9L18.4 4.5H12z" fill="#33A9DC" />
    <path d="M7.5 7.5h9l-.8 8.5-3.7 1.1-3.7-1.1-.3-3.2h2.3l.1 1.7 1.6.4 1.6-.4.4-4.5H7.7l-.2-2.5z" fill="#ffffff" />
  </svg>
);

const SassIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2" y="2" width="20" height="20" rx="4" fill="#CF649A" />
    <text x="12" y="16.5" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="bold" fontFamily="sans-serif">
      S
    </text>
  </svg>
);

const PythonIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M11.8 2c-4 0-3.8 1.7-3.8 1.7v1.8h3.9v.6H6.5S3 5.7 3 9.8c0 4 3.1 3.9 3.1 3.9h1.8v-2.6s-.1-3.1 3.1-3.1h5.3s3 0 3-3V6.2S19.5 2 11.8 2zm-2.2 1.4c.5 0 .9.4.9.9 0 .5-.4.9-.9.9-.5 0-.9-.4-.9-.9s.4-.9.9-.9z" fill="#3776AB" />
    <path d="M12.2 22c4 0 3.8-1.7 3.8-1.7v-1.8h-3.9v-.6h5.4s3.5.4 3.5-3.7c0-4-3.1-3.9-3.1-3.9h-1.8v2.6s.1 3.1-3.1 3.1H7.7s-3 0-3 3v1.8s-.2 4.2 7.5 4.2zm2.2-1.4c-.5 0-.9-.4-.9-.9 0-.5.4-.9.9-.9.5 0 .9.4.9.9s-.4.9-.9.9z" fill="#FFD43B" />
  </svg>
);

const JsonIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2.5" y="2.5" width="19" height="19" rx="4" fill="#2d2208" stroke="#F59E0B" strokeWidth="1.2" />
    <text x="12" y="15.5" textAnchor="middle" fill="#FBBF24" fontSize="11" fontWeight="bold" fontFamily="monospace">
      &#123;&#125;
    </text>
  </svg>
);

const NodeIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M12 2l9 5.2v10.4l-9 5.2-9-5.2V7.2L12 2z" fill="#539E43" />
    <path d="M12 4.5l7 4v8.2l-7 4-7-4V8.5l7-4z" fill="#1e293b" />
    <path d="M9 8.5v7l3-1.8v-3.4l3 1.7V8.5L9 8.5z" fill="#539E43" />
  </svg>
);

const GitIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M21.6 10.8l-8.4-8.4a1.7 1.7 0 00-2.4 0l-8.4 8.4a1.7 1.7 0 000 2.4l8.4 8.4a1.7 1.7 0 002.4 0l8.4-8.4a1.7 1.7 0 000-2.4z" fill="#F05032" />
    <circle cx="12" cy="12" r="1.8" fill="#ffffff" />
    <circle cx="15.5" cy="8.5" r="1.8" fill="#ffffff" />
    <circle cx="8.5" cy="15.5" r="1.8" fill="#ffffff" />
    <path d="M12 12l3.5-3.5M12 12l-3.5 3.5" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

const TailwindIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M7 11.5c1.5-3 3.5-4 6-3 1.5.6 2.5 1.6 3.5 2.6 1.6 1.6 3.3 2.4 6 1.4-1.5 3-3.5 4-6 3-1.5-.6-2.5-1.6-3.5-2.6-1.6-1.6-3.3-2.4-6-1.4zM1.5 17.5c1.5-3 3.5-4 6-3 1.5.6 2.5 1.6 3.5 2.6 1.6 1.6 3.3 2.4 6 1.4-1.5 3-3.5 4-6 3-1.5-.6-2.5-1.6-3.5-2.6-1.6-1.6-3.3-2.4-6-1.4z" fill="#06B6D4" />
  </svg>
);

const VueIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M2 3h4.5l5.5 9.5L17.5 3H22L12 20.5 2 3z" fill="#42B883" />
    <path d="M6.5 3h3.5l2 3.5 2-3.5h3.5L12 12.5 6.5 3z" fill="#35495E" />
  </svg>
);

const SvelteIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M19 8.5c-.7-2.6-3.2-3.8-5.8-3.3-1.3.3-2.5 1-3.4 2l2.3 1.8c.5-.6 1.2-1 2-1.2 1.3-.2 2.6.4 3 1.6.4 1.3-.2 2.6-1.5 3.1l-4.2 1.5c-2.8 1-4.2 3.8-3.4 6.5.7 2.6 3.2 3.8 5.8 3.3 1.3-.3 2.5-1 3.4-2l-2.3-1.8c-.5.6-1.2 1-2 1.2-1.3.2-2.6-.4-3-1.6-.4-1.3.2-2.6 1.5-3.1l4.2-1.5c2.7-1 4.1-3.9 3.4-6.5z" fill="#FF3E00" />
  </svg>
);

const RustIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <circle cx="12" cy="12" r="9.5" fill="#291a13" stroke="#DEA584" strokeWidth="1.5" />
    <text x="12" y="16.5" textAnchor="middle" fill="#DEA584" fontSize="13" fontWeight="bold" fontFamily="sans-serif">
      R
    </text>
  </svg>
);

const GoIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2" y="3.5" width="20" height="17" rx="3.5" fill="#00ADD8" />
    <text x="12" y="16" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="bold" fontFamily="sans-serif">
      GO
    </text>
  </svg>
);

const CppIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2" y="3.5" width="20" height="17" rx="3.5" fill="#00599C" />
    <text x="12" y="15.5" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="bold" fontFamily="sans-serif">
      C++
    </text>
  </svg>
);

const CIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2" y="3.5" width="20" height="17" rx="3.5" fill="#5C6F84" />
    <text x="12" y="16" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="bold" fontFamily="sans-serif">
      C
    </text>
  </svg>
);

const CSharpIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2" y="3.5" width="20" height="17" rx="3.5" fill="#68217A" />
    <text x="12" y="15.5" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="bold" fontFamily="sans-serif">
      C#
    </text>
  </svg>
);

const PhpIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <ellipse cx="12" cy="12" rx="10" ry="7" fill="#777BB4" />
    <text x="12" y="15" textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="bold" fontFamily="sans-serif">
      PHP
    </text>
  </svg>
);

const MarkdownIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2" y="4" width="20" height="16" rx="3" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.2" />
    <path d="M5 15V9l2.5 3L10 9v6M14 12l2.5 3 2.5-3M16.5 9v6" stroke="#38bdf8" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const DockerIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M22 13c-.5-1.2-1.7-1.7-2.6-1.6-.2-.8-.8-1.5-1.6-1.7-.2 0-.4 0-.6.1-.7-1.3-2.1-2-3.6-1.8H12V5h-3v3H6V5H3v3H1c-.3 2.2.4 4.5 2 6 2 2 5.5 2.5 8 2.5 4.5 0 8.5-1.5 10.5-3.5h.5z" fill="#2496ED" />
  </svg>
);

const DatabaseIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <ellipse cx="12" cy="5" rx="8" ry="3" fill="#10B981" />
    <path d="M4 5v5c0 1.7 3.6 3 8 3s8-1.3 8-3V5" stroke="#10B981" strokeWidth="1.5" />
    <path d="M4 10v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5" stroke="#10B981" strokeWidth="1.5" />
    <path d="M4 15v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4" stroke="#10B981" strokeWidth="1.5" />
  </svg>
);

const RealImageIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2.5" y="3" width="19" height="18" rx="3.5" fill="#3b0764" stroke="#c084fc" strokeWidth="1.2" />
    <circle cx="8" cy="8" r="2" fill="#f472b6" />
    <path d="M4 18l5.5-6.5 4 5 3.5-4.5 4 6H4z" fill="#c084fc" />
  </svg>
);

const SvgIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2.5" y="3" width="19" height="18" rx="3.5" fill="#3b2d13" stroke="#FFB13B" strokeWidth="1.2" />
    <circle cx="7" cy="7" r="1.5" fill="#FFB13B" />
    <circle cx="17" cy="7" r="1.5" fill="#FFB13B" />
    <circle cx="12" cy="17" r="1.5" fill="#FFB13B" />
    <path d="M7 7c3 2 7 2 10 0M17 7c-2 4-3 7-5 10M7 7c2 4 3 7 5 10" stroke="#FFB13B" strokeWidth="1.2" />
  </svg>
);

const LockIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="4" y="10" width="16" height="12" rx="3" fill="#be123c" />
    <path d="M7 10V6.5a5 5 0 0110 0V10" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="16" r="1.8" fill="#ffffff" />
  </svg>
);

const EnvIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="3" y="3" width="18" height="18" rx="4" fill="#3d2f09" stroke="#EAB308" strokeWidth="1.2" />
    <path d="M12 7v5l3 2" stroke="#FDE047" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="12" cy="12" r="7" stroke="#FDE047" strokeWidth="1.5" />
  </svg>
);

const TerminalIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="2.5" y="3.5" width="19" height="17" rx="3.5" fill="#022c22" stroke="#10B981" strokeWidth="1.2" />
    <path d="M6 8l4 4-4 4M12 16h6" stroke="#34D399" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const AudioIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="3" y="3" width="18" height="18" rx="3.5" fill="#3b0764" stroke="#a855f7" strokeWidth="1.2" />
    <path d="M9 17a2 2 0 100-4 2 2 0 000 4zM16 15a2 2 0 100-4 2 2 0 000 4zM11 15V7l7-2v8" stroke="#d8b4fe" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const VideoIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <rect x="3" y="3" width="18" height="18" rx="3.5" fill="#4c0519" stroke="#f43f5e" strokeWidth="1.2" />
    <polygon points="10 8 16 12 10 16 10 8" fill="#fda4af" />
  </svg>
);

const ViteIcon: React.FC<{ size: number; className?: string }> = ({ size, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    <path d="M20 4.5l-8 16L4 4.5l10.5-2.5L20 4.5z" fill="#BD34FE" />
    <path d="M12 6.5l-4 8 4-2 1 4 4-8-4 1-1-3z" fill="#FFD43B" />
  </svg>
);

const RealFolderIcon: React.FC<{ size: number; isOpen?: boolean; color?: string; className?: string }> = ({
  size,
  isOpen = false,
  color = '#38bdf8',
  className = '',
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
    {isOpen ? (
      <>
        <path d="M3 5a2 2 0 012-2h4.5a2 2 0 011.5.7L13 6h6a2 2 0 012 2v2H3V5z" fill={color} fillOpacity="0.4" />
        <path d="M2.5 10h19l-2.2 10.5a2 2 0 01-2 1.5H6.7a2 2 0 01-2-1.5L2.5 10z" fill={color} />
      </>
    ) : (
      <>
        <path d="M3 6a2 2 0 012-2h4.5a2 2 0 011.5.7L13 7h6a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V6z" fill={color} />
        <path d="M3 9.5h18v9.5a2 2 0 01-2 2H5a2 2 0 01-2-2V9.5z" fill={color} fillOpacity="0.8" />
      </>
    )}
  </svg>
);

// ============================================================================
// MAIN FILE ICON COMPONENT
// ============================================================================

export interface FileIconProps {
  name: string;
  isDirectory?: boolean;
  isOpen?: boolean;
  className?: string;
  size?: number;
}

export const FileIcon: React.FC<FileIconProps> = ({
  name,
  isDirectory = false,
  isOpen = false,
  className = '',
  size = 14,
}) => {
  const lowerName = name.toLowerCase();

  // 1. DIRECTORY ICONS (Contextual Pro Colors & Types)
  if (isDirectory) {
    if (['src', 'source', 'app'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#00D8FF" className={className} />;
    }
    if (['components', 'widgets', 'ui'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#A855F7" className={className} />;
    }
    if (['assets', 'images', 'img', 'media', 'icons'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#14B8A6" className={className} />;
    }
    if (['styles', 'css', 'style', 'scss', 'sass'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#EC4899" className={className} />;
    }
    if (['scripts', 'js', 'javascript', 'ts'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#F59E0B" className={className} />;
    }
    if (['tests', '__tests__', 'test', 'spec'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#10B981" className={className} />;
    }
    if (['public', 'static'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#3B82F6" className={className} />;
    }
    if (['api', 'routes', 'server', 'controllers'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#F97316" className={className} />;
    }
    if (['utils', 'helpers', 'lib', 'common'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#6366F1" className={className} />;
    }
    if (['hooks', 'store', 'state', 'context'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#06B6D4" className={className} />;
    }
    if (['.git', '.github', '.vscode', '.cursor'].includes(lowerName)) {
      return <RealFolderIcon size={size} isOpen={isOpen} color="#64748B" className={className} />;
    }

    // Default Folder (macOS Cyan Folder)
    return <RealFolderIcon size={size} isOpen={isOpen} color="#38BDF8" className={className} />;
  }

  // 2. SPECIFIC FILE NAMES
  if (lowerName === 'package.json') {
    return <NodeIcon size={size} className={className} />;
  }
  if (lowerName === 'package-lock.json' || lowerName === 'pnpm-lock.yaml' || lowerName === 'yarn.lock' || lowerName === 'cargo.lock') {
    return <LockIcon size={size} className={className} />;
  }
  if (lowerName.startsWith('tsconfig') && lowerName.endsWith('.json')) {
    return <TypeScriptIcon size={size} className={className} />;
  }
  if (lowerName.startsWith('vite.config')) {
    return <ViteIcon size={size} className={className} />;
  }
  if (lowerName.startsWith('tailwind.config')) {
    return <TailwindIcon size={size} className={className} />;
  }
  if (lowerName.startsWith('.git') || lowerName === '.gitignore' || lowerName === '.gitattributes') {
    return <GitIcon size={size} className={className} />;
  }
  if (lowerName.startsWith('.env')) {
    return <EnvIcon size={size} className={className} />;
  }
  if (lowerName === 'dockerfile' || lowerName.startsWith('docker-compose')) {
    return <DockerIcon size={size} className={className} />;
  }
  if (lowerName === 'readme.md' || lowerName === 'claude.md') {
    return <MarkdownIcon size={size} className={className} />;
  }

  // 3. FILE EXTENSIONS
  const ext = lowerName.split('.').pop() || '';

  // React
  if (ext === 'tsx' || ext === 'jsx') {
    return <ReactIcon size={size} className={className} />;
  }

  // TypeScript
  if (ext === 'ts' || ext === 'mts' || ext === 'cts') {
    return <TypeScriptIcon size={size} className={className} />;
  }

  // JavaScript
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') {
    return <JavaScriptIcon size={size} className={className} />;
  }

  // HTML
  if (ext === 'html' || ext === 'htm') {
    return <HtmlIcon size={size} className={className} />;
  }

  // CSS
  if (ext === 'css') {
    return <CssIcon size={size} className={className} />;
  }

  // Sass / SCSS
  if (ext === 'scss' || ext === 'sass' || ext === 'less') {
    return <SassIcon size={size} className={className} />;
  }

  // Python
  if (ext === 'py' || ext === 'pyw' || ext === 'ipynb') {
    return <PythonIcon size={size} className={className} />;
  }

  // JSON
  if (ext === 'json' || ext === 'jsonc') {
    return <JsonIcon size={size} className={className} />;
  }

  // Markdown
  if (ext === 'md' || ext === 'mdx' || ext === 'markdown') {
    return <MarkdownIcon size={size} className={className} />;
  }

  // Vue
  if (ext === 'vue') {
    return <VueIcon size={size} className={className} />;
  }

  // Svelte
  if (ext === 'svelte') {
    return <SvelteIcon size={size} className={className} />;
  }

  // Rust
  if (ext === 'rs') {
    return <RustIcon size={size} className={className} />;
  }

  // Go
  if (ext === 'go') {
    return <GoIcon size={size} className={className} />;
  }

  // C++
  if (['cpp', 'cc', 'cxx', 'hpp', 'hxx'].includes(ext)) {
    return <CppIcon size={size} className={className} />;
  }

  // C
  if (ext === 'c' || ext === 'h') {
    return <CIcon size={size} className={className} />;
  }

  // C#
  if (ext === 'cs') {
    return <CSharpIcon size={size} className={className} />;
  }

  // PHP
  if (ext === 'php') {
    return <PhpIcon size={size} className={className} />;
  }

  // Database / SQL
  if (['sql', 'sqlite', 'db', 'prisma'].includes(ext)) {
    return <DatabaseIcon size={size} className={className} />;
  }

  // SVG
  if (ext === 'svg') {
    return <SvgIcon size={size} className={className} />;
  }

  // Image files (PNG, JPG, WEBP, AVIF, GIF, ICO, BMP)
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'ico', 'avif', 'bmp'].includes(ext)) {
    return <RealImageIcon size={size} className={className} />;
  }

  // Audio files
  if (['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a'].includes(ext)) {
    return <AudioIcon size={size} className={className} />;
  }

  // Video files
  if (['mp4', 'webm', 'mov', 'mkv', 'avi', 'flv'].includes(ext)) {
    return <VideoIcon size={size} className={className} />;
  }

  // Shell scripts
  if (['sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd'].includes(ext)) {
    return <TerminalIcon size={size} className={className} />;
  }

  // Config files
  if (['yaml', 'yml', 'toml', 'ini', 'xml'].includes(ext)) {
    return <EnvIcon size={size} className={className} />;
  }

  // Default File
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`}>
      <path d="M4 4a2 2 0 012-2h8l6 6v12a2 2 0 01-2 2H6a2 2 0 01-2-2V4z" fill="#1e293b" stroke="#64748B" strokeWidth="1.2" />
      <path d="M14 2v6h6" stroke="#64748B" strokeWidth="1.2" />
    </svg>
  );
};
