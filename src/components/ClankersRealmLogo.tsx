import { useId } from 'react';

interface ClankersRealmLogoProps {
  size?: number;
  className?: string;
}

export function ClankersRealmLogo({ size = 36, className = '' }: ClankersRealmLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `cb-bg-${uid}`;
  const goldId = `cb-gold-${uid}`;
  const visorId = `cb-visor-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#18181b" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
        <linearGradient id={goldId} x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fcd34d" />
          <stop offset="55%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
        <linearGradient id={visorId} x1="18" y1="24" x2="46" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill={`url(#${bgId})`}
        stroke={`url(#${goldId})`}
        strokeWidth="2.5"
      />
      <polygon
        points="32,8 52,20 52,44 32,56 12,44 12,20"
        fill="#121216"
        stroke={`url(#${goldId})`}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M32 8 L20 22 L44 22 Z" fill="#f59e0b" fillOpacity="0.16" />
      <path
        d="M12 20 L20 22 M52 20 L44 22 M12 44 L22 42 M52 44 L42 42 M32 56 L22 42 L42 42 Z"
        stroke="#f59e0b"
        strokeOpacity="0.35"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <rect
        x="19"
        y="25"
        width="26"
        height="14"
        rx="5.5"
        fill="#09090b"
        stroke={`url(#${visorId})`}
        strokeWidth="1.8"
      />
      <circle cx="27" cy="32" r="2.6" fill="#fcd34d" />
      <circle cx="37" cy="32" r="2.6" fill="#38bdf8" />
      <circle cx="32" cy="14.5" r="2" fill="#fde68a" />
    </svg>
  );
}
