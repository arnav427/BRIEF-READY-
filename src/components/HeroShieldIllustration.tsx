import React from 'react';

interface HeroShieldIllustrationProps {
  className?: string;
}

/**
 * Original inline SVG verification shield artwork for the Home hero banner.
 * Uses layered geometric grid lines, glowing radial gradients, and a crisp
 * translucent shield silhouette matching BriefReady's navy/royal-blue/cyan system.
 */
export const HeroShieldIllustration: React.FC<HeroShieldIllustrationProps> = ({
  className = '',
}) => {
  return (
    <svg
      viewBox="0 0 280 210"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <defs>
        <radialGradient id="brHeroGlow" cx="50%" cy="46%" r="50%">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.42" />
          <stop offset="45%" stopColor="#2563EB" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#071A33" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="brShieldFill" x1="140" y1="26" x2="140" y2="162" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.45" />
          <stop offset="55%" stopColor="#1D4ED8" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#06B6D4" stopOpacity="0.42" />
        </linearGradient>
        <linearGradient id="brShieldStroke" x1="88" y1="24" x2="192" y2="164" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.95" />
          <stop offset="50%" stopColor="#3B82F6" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id="brPedestalTop" x1="76" y1="154" x2="204" y2="196" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.55" />
          <stop offset="50%" stopColor="#2563EB" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id="brBeam" x1="140" y1="30" x2="140" y2="170" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
          <stop offset="50%" stopColor="#38BDF8" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#2563EB" stopOpacity="0.45" />
        </linearGradient>
      </defs>

      {/* Ambient luminous aura */}
      <ellipse cx="140" cy="102" rx="116" ry="86" fill="url(#brHeroGlow)" />

      {/* Subtle architectural concentric rings */}
      <circle cx="140" cy="96" r="82" stroke="#38BDF8" strokeOpacity="0.13" strokeWidth="1" strokeDasharray="3 5" />
      <circle cx="140" cy="96" r="62" stroke="#60A5FA" strokeOpacity="0.16" strokeWidth="1" />

      {/* Vertical light beam behind shield */}
      <path d="M98 44 L182 44 L204 166 L76 166 Z" fill="url(#brBeam)" opacity="0.55" />

      {/* Isometric layered base platform */}
      <path
        d="M140 198 L68 164 L140 138 L212 164 Z"
        fill="#0A2246"
        fillOpacity="0.7"
        stroke="#38BDF8"
        strokeOpacity="0.28"
        strokeWidth="1"
      />
      <path
        d="M140 188 L82 160 L140 138 L198 160 Z"
        fill="#0F3164"
        fillOpacity="0.85"
        stroke="url(#brPedestalTop)"
        strokeWidth="1.25"
      />
      <path
        d="M140 176 L98 156 L140 140 L182 156 Z"
        fill="#2563EB"
        fillOpacity="0.28"
        stroke="#7DD3FC"
        strokeOpacity="0.5"
        strokeWidth="1"
      />

      {/* Outer Shield Layer */}
      <path
        d="M140 20 L194 42 V94 C194 128 171 153 140 166 C109 153 86 128 86 94 V42 L140 20 Z"
        fill="url(#brShieldFill)"
        stroke="url(#brShieldStroke)"
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* Inner Faceted Shield */}
      <path
        d="M140 31 L183 49 V92 C183 120 164 141 140 152 C116 141 97 120 97 92 V49 L140 31 Z"
        fill="#071A33"
        fillOpacity="0.45"
        stroke="#93C5FD"
        strokeOpacity="0.42"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />

      {/* Subtle internal symmetry line */}
      <path d="M140 31 V152" stroke="#7DD3FC" strokeOpacity="0.2" strokeWidth="1" />

      {/* Central Verification Emblem */}
      <circle cx="140" cy="90" r="21" fill="#2563EB" fillOpacity="0.32" stroke="#7DD3FC" strokeOpacity="0.75" strokeWidth="1.5" />
      <circle cx="140" cy="90" r="13" fill="#38BDF8" fillOpacity="0.24" />
      <path
        d="M132.5 90.5 L137.8 95.8 L148.5 84.5"
        stroke="#E0F2FE"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Connected geometric telemetry nodes */}
      <path d="M54 62 H82 L94 74" stroke="#38BDF8" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="2 3" />
      <circle cx="52" cy="62" r="3" fill="#38BDF8" fillOpacity="0.8" />
      <circle cx="52" cy="62" r="6.5" stroke="#38BDF8" strokeOpacity="0.25" strokeWidth="1" />

      <path d="M226 52 H200 L190 64" stroke="#60A5FA" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="2 3" />
      <rect x="223" y="47" width="9" height="9" rx="2" fill="#0B2545" stroke="#7DD3FC" strokeOpacity="0.75" strokeWidth="1.25" />

      <path d="M234 114 H204 L194 106" stroke="#38BDF8" strokeOpacity="0.3" strokeWidth="1" />
      <circle cx="236" cy="114" r="2.75" fill="#7DD3FC" fillOpacity="0.8" />

      <path d="M46 118 H76 L86 110" stroke="#60A5FA" strokeOpacity="0.3" strokeWidth="1" />
      <rect x="38" y="114" width="8" height="8" rx="2" fill="#2563EB" fillOpacity="0.45" stroke="#7DD3FC" strokeOpacity="0.65" strokeWidth="1" />

      {/* Subtle spark dots */}
      <circle cx="104" cy="24" r="1.75" fill="#BAE6FD" fillOpacity="0.85" />
      <circle cx="178" cy="26" r="1.5" fill="#38BDF8" fillOpacity="0.7" />
      <circle cx="212" cy="86" r="1.5" fill="#7DD3FC" fillOpacity="0.65" />
      <circle cx="68" cy="88" r="1.5" fill="#93C5FD" fillOpacity="0.6" />
    </svg>
  );
};
