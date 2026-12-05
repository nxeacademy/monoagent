import React from 'react';

/**
 * Flowing wave artwork recreated from Boss's UI reference (docs/UI_REFERENCE.png):
 * deep-navy base with luminous azure→cyan wave bands sweeping diagonally and a
 * violet band low-right. Colours sampled from the reference pixels
 * (docs/UI_TOKENS.md): core cyan #09FAFE, azure #1554DD / #8FB8E6, base #02112D.
 */
export const WaveBackground: React.FC<{ variant?: 'hero' | 'app' | 'panel'; className?: string }> = ({
  variant = 'hero',
  className = '',
}) => {
  if (variant === 'panel') {
    // Explorer/panel treatment (reference explorer background): deep-blue base
    // with one large soft wave sweeping through the lower half.
    return (
      <svg className={className} viewBox="0 0 400 800" preserveAspectRatio="none" aria-hidden focusable="false">
        <defs>
          <linearGradient id="wp-base" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#071633" />
            <stop offset="55%" stopColor="#04102A" />
            <stop offset="100%" stopColor="#020A1E" />
          </linearGradient>
          <linearGradient id="wp-band" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#1554DD" />
            <stop offset="55%" stopColor="#0EA5E9" />
            <stop offset="100%" stopColor="#1554DD" />
          </linearGradient>
          <filter id="wp-blur" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="26" />
          </filter>
        </defs>
        <rect width="400" height="800" fill="url(#wp-base)" />
        <path d="M-40 500 C 90 410, 210 630, 460 505 L 460 840 L -40 840 Z" fill="url(#wp-band)" opacity="0.3" filter="url(#wp-blur)" />
        <path d="M-40 605 C 110 535, 240 700, 460 605 L 460 840 L -40 840 Z" fill="#7C3AED" opacity="0.13" filter="url(#wp-blur)" />
        <path d="M-40 500 C 90 410, 210 630, 460 505" fill="none" stroke="#38BDF8" strokeWidth="2" opacity="0.32" />
      </svg>
    );
  }
  const uid = variant;
  return (
    <svg
      className={className}
      viewBox="0 0 1565 1005"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
      focusable="false"
    >
      <defs>
        <linearGradient id={`wb-base-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#02112D" />
          <stop offset="55%" stopColor="#01071C" />
          <stop offset="100%" stopColor="#01040F" />
        </linearGradient>
        <linearGradient id={`wb-azure-${uid}`} x1="0" y1="0" x2="1" y2="0.35">
          <stop offset="0%" stopColor="#1554DD" />
          <stop offset="45%" stopColor="#0EA5E9" />
          <stop offset="75%" stopColor="#09FAFE" />
          <stop offset="100%" stopColor="#1554DD" />
        </linearGradient>
        <linearGradient id={`wb-violet-${uid}`} x1="0" y1="0" x2="1" y2="0.2">
          <stop offset="0%" stopColor="#00154B" />
          <stop offset="55%" stopColor="#3B1D8F" />
          <stop offset="100%" stopColor="#7C3AED" />
        </linearGradient>
        <filter id={`wb-soft-${uid}`} x="-20%" y="-40%" width="140%" height="180%">
          <feGaussianBlur stdDeviation="18" />
        </filter>
        <filter id={`wb-soft2-${uid}`} x="-20%" y="-40%" width="140%" height="180%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>

      <rect width="1565" height="1005" fill={`url(#wb-base-${uid})`} />

      {/* Broad luminous wave mass sweeping from top-left to center-right */}
      <g filter={`url(#wb-soft-${uid})`} opacity="0.85">
        <path
          d="M-80,330 C260,180 520,120 820,210 C1120,300 1330,240 1660,120 L1660,-60 L-80,-60 Z"
          fill={`url(#wb-azure-${uid})`}
          opacity="0.5"
        />
        <path
          d="M-80,470 C300,330 640,300 940,390 C1210,470 1420,420 1660,300 L1660,60 C1330,240 1120,300 820,210 C520,120 260,180 -80,330 Z"
          fill="#0B3B8F"
          opacity="0.55"
        />
      </g>

      {/* Violet under-wave, low right */}
      <g filter={`url(#wb-soft-${uid})`} opacity="0.8">
        <path
          d="M-80,760 C320,640 700,700 1010,640 C1280,590 1470,640 1660,560 L1660,1060 L-80,1060 Z"
          fill={`url(#wb-violet-${uid})`}
          opacity="0.5"
        />
        <path
          d="M-80,880 C360,780 760,830 1080,770 C1330,725 1500,760 1660,700 L1660,1060 L-80,1060 Z"
          fill="#0B093D"
          opacity="0.7"
        />
      </g>

      {/* Bright crest lines (the luminous edges in the reference) */}
      <g filter={`url(#wb-soft2-${uid})`} fill="none" strokeLinecap="round">
        <path
          d="M-40,345 C280,195 540,140 830,225 C1110,305 1330,250 1605,140"
          stroke="#09FAFE"
          strokeWidth="10"
          opacity="0.55"
        />
        <path
          d="M-40,470 C300,335 640,305 940,392 C1210,468 1420,420 1605,305"
          stroke="#38BDF8"
          strokeWidth="7"
          opacity="0.4"
        />
        <path
          d="M-40,745 C330,632 705,695 1010,638 C1285,588 1475,638 1605,560"
          stroke="#7C3AED"
          strokeWidth="8"
          opacity="0.45"
        />
      </g>
      <g fill="none" strokeLinecap="round">
        <path
          d="M-40,345 C280,195 540,140 830,225 C1110,305 1330,250 1605,140"
          stroke="#D8F1FF"
          strokeWidth="2.2"
          opacity="0.8"
        />
        <path
          d="M-40,745 C330,632 705,695 1010,638 C1285,588 1475,638 1605,560"
          stroke="#A78BFA"
          strokeWidth="1.8"
          opacity="0.6"
        />
      </g>
    </svg>
  );
};
