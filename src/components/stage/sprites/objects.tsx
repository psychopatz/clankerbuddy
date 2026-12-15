import type { ReactNode } from 'react';
import { resolveObjectSpriteId, type ObjectSpriteId } from './registry';

/**
 * Modular, semantic animated SVG object renderers.
 * Add new object types by extending `OBJECT_SPRITE_IDS` in `registry.ts` and adding a renderer here.
 */
export function ObjectSpriteSvg({
  label,
  category,
  spriteId,
  accent,
  searched,
}: {
  label: string;
  category?: string;
  spriteId?: string;
  accent: string;
  searched?: boolean;
}): ReactNode {
  const id: ObjectSpriteId = resolveObjectSpriteId(label, category, spriteId);
  const dim = searched ? 0.45 : 1;
  const gleam = searched ? '#71717a' : '#fbbf24';

  switch (id) {
    case 'debris':
      return (
        <g opacity={dim}>
          <ellipse cx="18" cy="28" rx="11" ry="3" fill="#000" opacity="0.38" />
          <polygon points="7,26 12,16 20,20 17,27" fill="#3f3f46" stroke="#71717a" strokeWidth="1.1" />
          <polygon points="16,27 21,14 29,25" fill="#27272a" stroke={accent} strokeWidth="1.2" />
          <line x1="14" y1="15" x2="26" y2="11" stroke="#a1a1aa" strokeWidth="1.4" strokeLinecap="round" />
          {!searched && <circle cx="22" cy="21" r="2" fill={gleam} className="cr-flicker" />}
        </g>
      );

    case 'pack':
      return (
        <g opacity={dim}>
          <ellipse cx="18" cy="28" rx="8.5" ry="2.5" fill="#000" opacity="0.38" />
          <rect x="11" y="12" width="14" height="15" rx="4" fill="#365314" stroke={accent} strokeWidth="1.4" />
          <path d="M13 12 C13 8.5, 23 8.5, 23 12" fill="none" stroke="#a3e635" strokeWidth="1.3" />
          <rect x="13" y="19" width="10" height="5" rx="1.2" fill="#1a2e05" stroke="#84cc16" strokeWidth="0.9" />
          <circle cx="18" cy="17" r="1.4" fill={gleam} />
        </g>
      );

    case 'medical_cabinet':
      return (
        <g opacity={dim}>
          <ellipse cx="18" cy="29" rx="9" ry="2.2" fill="#000" opacity="0.35" />
          <rect x="9" y="9" width="18" height="18" rx="2.5" fill="#e2e8f0" stroke="#10b981" strokeWidth="1.6" />
          <path d="M18 13 V23 M13 18 H23" stroke="#ef4444" strokeWidth="2.8" strokeLinecap="round" />
          {!searched && <circle cx="24" cy="12" r="1.8" fill="#10b981" className="cr-flicker" />}
        </g>
      );

    case 'workbench':
      return (
        <g opacity={dim}>
          <ellipse cx="18" cy="29" rx="11" ry="2.4" fill="#000" opacity="0.35" />
          <rect x="7" y="14" width="22" height="5" rx="1.2" fill="#78350f" stroke={accent} strokeWidth="1.2" />
          <rect x="9" y="19" width="3" height="9" fill="#451a03" />
          <rect x="24" y="19" width="3" height="9" fill="#451a03" />
          {/* Tools / bottles on top */}
          <rect x="11" y="10" width="4" height="4" rx="0.8" fill="#38bdf8" opacity="0.85" />
          <line x1="19" y1="12" x2="25" y2="12" stroke={gleam} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );

    case 'locker':
      return (
        <g opacity={dim}>
          <ellipse cx="18" cy="29" rx="8" ry="2.2" fill="#000" opacity="0.35" />
          <rect x="10" y="7" width="16" height="21" rx="1.5" fill="#334155" stroke={accent} strokeWidth="1.4" />
          <line x1="13" y1="11" x2="23" y2="11" stroke="#94a3b8" strokeWidth="1.1" />
          <line x1="13" y1="14" x2="23" y2="14" stroke="#94a3b8" strokeWidth="1.1" />
          <circle cx="22" cy="20" r="1.5" fill={gleam} />
        </g>
      );

    case 'console':
      return (
        <g opacity={dim}>
          <rect x="8" y="9" width="20" height="18" rx="2.5" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.4" />
          <rect x="11" y="12" width="14" height="8" rx="1" fill="#082f49" stroke="#38bdf8" strokeWidth="0.9" />
          <line x1="13" y1="15" x2="22" y2="15" stroke="#38bdf8" strokeWidth="1.2" className="cr-flicker" />
          <circle cx="13" cy="23.5" r="1.4" fill="#22c55e" className="cr-flicker" />
          <circle cx="18" cy="23.5" r="1.4" fill={gleam} />
        </g>
      );

    case 'altar':
      return (
        <g opacity={dim}>
          <ellipse cx="18" cy="29" rx="10" ry="2.6" fill="#000" opacity="0.4" />
          <polygon points="10,28 13,15 23,15 26,28" fill="#2e1065" stroke="#a78bfa" strokeWidth="1.4" />
          <circle cx="18" cy="11" r="4.2" fill="#c4b5fd" className="cr-pulse" />
        </g>
      );

    case 'corpse':
      return (
        <g opacity={dim}>
          <ellipse cx="18" cy="26" rx="11" ry="3.5" fill="#450a0a" opacity="0.5" />
          <path d="M9 24 Q16 17, 26 23" stroke="#9ca3af" strokeWidth="4.5" strokeLinecap="round" fill="none" />
          <circle cx="11" cy="21" r="3.2" fill="#d1d5db" />
        </g>
      );

    case 'vehicle':
      return (
        <g opacity={dim}>
          <rect x="6" y="14" width="24" height="12" rx="3" fill="#334155" stroke={accent} strokeWidth="1.4" />
          <rect x="11" y="10" width="14" height="6" rx="2" fill="#1e293b" stroke="#94a3b8" strokeWidth="1" />
          <circle cx="11" cy="26" r="2.6" fill="#09090b" stroke="#71717a" strokeWidth="1.2" />
          <circle cx="25" cy="26" r="2.6" fill="#09090b" stroke="#71717a" strokeWidth="1.2" />
        </g>
      );

    case 'crate':
    default:
      return (
        <g opacity={dim}>
          <ellipse cx="18" cy="28" rx="9" ry="2.5" fill="#000" opacity="0.35" />
          <rect x="9" y="13" width="18" height="14" rx="2" fill="#27272a" stroke={accent} strokeWidth="1.5" />
          <line x1="9" y1="19" x2="27" y2="19" stroke={accent} strokeWidth="1.2" />
          <rect
            x="16"
            y="17"
            width="4"
            height="4"
            rx="0.8"
            fill={gleam}
            className={searched ? undefined : 'cr-flicker'}
          />
        </g>
      );
  }
}
