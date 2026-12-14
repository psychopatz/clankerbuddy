import { useId } from 'react';

interface ClankersRealmLogoProps {
  size?: number;
  className?: string;
  animated?: boolean;
}

export function ClankersRealmLogo({
  size = 44,
  className = '',
  animated = true,
}: ClankersRealmLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `cr-bg-${uid}`;
  const goldId = `cr-gold-${uid}`;
  const visorId = `cr-visor-${uid}`;
  const auraId = `cr-aura-${uid}`;
  const frameClipId = `cr-clip-${uid}`;
  const visorClipId = `cr-vclip-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={`shrink-0 overflow-visible ${animated ? 'cr-logo-float' : ''} ${className}`}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={auraId} cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.42" />
          <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#09090b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={bgId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#202026" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
        <linearGradient id={goldId} x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="45%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
        <linearGradient id={visorId} x1="18" y1="24" x2="46" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#a78bfa" />
          <stop offset="100%" stopColor="#fbbf24" />
        </linearGradient>
        <clipPath id={frameClipId}>
          <rect x="3" y="3" width="58" height="58" rx="16" />
        </clipPath>
        <clipPath id={visorClipId}>
          <rect x="19" y="25" width="26" height="14" rx="5.5" />
        </clipPath>
      </defs>

      {/* Soft ambient realm halo */}
      <circle cx="32" cy="32" r="33" fill={`url(#${auraId})`} />

      {/* Outer armored crest tile */}
      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="16"
        fill={`url(#${bgId})`}
        stroke={`url(#${goldId})`}
        strokeWidth="2.4"
      />

      {/* Slowly orbiting arcane-circuit ring */}
      <circle
        cx="32"
        cy="32"
        r="25"
        stroke={`url(#${visorId})`}
        strokeOpacity="0.28"
        strokeWidth="1.15"
        strokeDasharray="4 5 1.5 5"
        className={animated ? 'cr-ring-spin' : ''}
      />

      {/* Metallic sheen sweep clipped to crest */}
      {animated && (
        <g clipPath={`url(#${frameClipId})`}>
          <rect
            x="0"
            y="0"
            width="18"
            height="64"
            fill="#fef3c7"
            className="cr-sheen-sweep"
          />
        </g>
      )}

      {/* Hexagonal d20 core */}
      <polygon
        points="32,8 52,20 52,44 32,56 12,44 12,20"
        fill="#111116"
        stroke={`url(#${goldId})`}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M32 8 L20 22 L44 22 Z" fill="#f59e0b" fillOpacity="0.18" />
      <path
        d="M12 20 L20 22 M52 20 L44 22 M12 44 L22 42 M52 44 L42 42 M32 56 L22 42 L42 42 Z"
        stroke="#f59e0b"
        strokeOpacity="0.38"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />

      {/* Clanker Visor housing */}
      <rect
        x="19"
        y="25"
        width="26"
        height="14"
        rx="5.5"
        fill="#07070a"
        stroke={`url(#${visorId})`}
        strokeWidth="1.9"
      />

      {/* Subtle scanning light inside visor */}
      {animated && (
        <g clipPath={`url(#${visorClipId})`}>
          <rect
            x="19"
            y="25"
            width="6"
            height="14"
            fill="#38bdf8"
            fillOpacity="0.24"
            className="cr-visor-scan"
          />
        </g>
      )}

      {/* Living blinking eyes (amber + arcane cyan) */}
      <g className={animated ? 'cr-eye-blink' : ''}>
        <circle cx="27" cy="32" r="2.7" fill="#fcd34d" />
        <circle cx="26.2" cy="31.1" r="0.85" fill="#fffbeb" />
        <circle cx="37" cy="32" r="2.7" fill="#38bdf8" />
        <circle cx="36.2" cy="31.1" r="0.85" fill="#e0f2fe" />
      </g>

      {/* Pulsing crown gem */}
      <circle
        cx="32"
        cy="14.5"
        r="2.1"
        fill="#fde68a"
        className={animated ? 'cr-gem-pulse' : ''}
      />
    </svg>
  );
}

interface ClankersRealmWordmarkProps {
  size?: 'hero' | 'header' | 'compact';
  className?: string;
}

/**
 * Stylized forged-gold + arcane-cyan ClankersRealm wordmark with subtle animated shimmer
 * and ornamental rune flourish. Shared across AccountGate and LobbyView.
 */
export function ClankersRealmWordmark({
  size = 'header',
  className = '',
}: ClankersRealmWordmarkProps) {
  if (size === 'hero') {
    return (
      <div className={`inline-flex flex-col items-center select-none ${className}`}>
        <div className="relative flex items-baseline gap-1 font-black tracking-[0.14em] uppercase text-3xl sm:text-4xl drop-shadow-[0_4px_20px_rgba(245,158,11,0.28)]">
          <span className="cr-wordmark-shimmer bg-gradient-to-r from-amber-100 via-amber-400 to-amber-200 bg-clip-text text-transparent">
            Clankers
          </span>
          <span className="cr-wordmark-shimmer bg-gradient-to-r from-sky-200 via-cyan-300 to-sky-400 bg-clip-text text-transparent">
            Realm
          </span>
        </div>
        {/* Ornamental forge-rune divider */}
        <div className="mt-1.5 flex items-center gap-2">
          <span className="h-[1.5px] w-12 rounded-full bg-gradient-to-r from-transparent via-amber-400/70 to-amber-300" />
          <span className="h-2 w-2 rotate-45 rounded-[2px] border border-amber-300/80 bg-sky-400/60 shadow-[0_0_8px_rgba(56,189,248,0.7)]" />
          <span className="h-[1.5px] w-12 rounded-full bg-gradient-to-l from-transparent via-sky-400/70 to-cyan-300" />
        </div>
      </div>
    );
  }

  if (size === 'compact') {
    return (
      <span
        className={`inline-flex items-baseline gap-0.5 font-extrabold tracking-[0.08em] uppercase text-sm select-none ${className}`}
      >
        <span className="bg-gradient-to-r from-amber-200 to-amber-400 bg-clip-text text-transparent">
          Clankers
        </span>
        <span className="bg-gradient-to-r from-sky-300 to-cyan-400 bg-clip-text text-transparent">
          Realm
        </span>
      </span>
    );
  }

  return (
    <div className={`inline-flex flex-col select-none ${className}`}>
      <h1 className="flex items-baseline gap-1 font-black tracking-[0.11em] uppercase text-2xl sm:text-[1.7rem] leading-none drop-shadow-[0_2px_14px_rgba(245,158,11,0.22)]">
        <span className="cr-wordmark-shimmer bg-gradient-to-r from-amber-100 via-amber-400 to-amber-200 bg-clip-text text-transparent">
          Clankers
        </span>
        <span className="cr-wordmark-shimmer bg-gradient-to-r from-sky-200 via-cyan-300 to-sky-400 bg-clip-text text-transparent">
          Realm
        </span>
      </h1>
      <div className="mt-1 flex items-center gap-1.5">
        <span className="h-[1.5px] w-10 rounded-full bg-gradient-to-r from-amber-400/80 to-sky-400/80" />
        <span className="h-1.5 w-1.5 rotate-45 bg-amber-300/90" />
        <span className="h-[1px] flex-1 bg-gradient-to-r from-sky-400/40 to-transparent" />
      </div>
    </div>
  );
}
