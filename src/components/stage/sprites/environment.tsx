import type { ReactNode } from 'react';
import type { SpatialEntityMarker } from '../../../services/sim/spatialWorld';
import { sanitizeInlineSvg } from '../../../services/sim/svgSanitize';
import { EnemySpriteSvg, NpcSpriteSvg } from './characters';
import { ObjectSpriteSvg } from './objects';

/**
 * Biome scenery props, Overworld landmarks, floor decor details, exit doors & facilities.
 */

export function BiomePropSvg({
  biomeId,
  accent,
  groundAlt,
}: {
  biomeId: string;
  accent: string;
  groundAlt: string;
}) {
  if (biomeId === 'cyberpunk' || biomeId === 'scifi') {
    return (
      <g className="cr-flicker">
        <rect x="11" y="8" width="14" height="22" rx="2" fill="#1e293b" stroke={accent} strokeWidth="1.2" />
        <line x1="15" y1="12" x2="21" y2="12" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
        <line x1="15" y1="17" x2="21" y2="17" stroke={accent} strokeWidth="1.2" strokeOpacity="0.7" strokeLinecap="round" />
        <circle cx="18" cy="24" r="2" fill={accent} />
      </g>
    );
  }
  if (biomeId === 'desert') {
    return (
      <g className="cr-sway">
        <path d="M18 7 V28 M18 16 H12 V12 M18 19 H24 V14" stroke={accent} strokeWidth="3.2" strokeLinecap="round" fill="none" />
        <ellipse cx="18" cy="29" rx="7" ry="2.2" fill={groundAlt} opacity="0.6" />
      </g>
    );
  }
  if (biomeId === 'frozen') {
    return (
      <g className="cr-sway">
        <polygon points="18,5 8,20 28,20" fill="#1e3a5f" stroke={accent} strokeWidth="1" />
        <polygon points="18,12 9,26 27,26" fill="#172554" stroke={accent} strokeWidth="1" />
        <rect x="16" y="26" width="4" height="5" fill="#475569" />
      </g>
    );
  }
  return (
    <g className="cr-sway">
      <ellipse cx="18" cy="29" rx="8" ry="2.6" fill="#000" opacity="0.35" />
      <rect x="16" y="21" width="4" height="8" rx="1" fill="#5c4033" />
      <circle cx="18" cy="15" r="8.5" fill={groundAlt} stroke={accent} strokeWidth="1.2" />
      <circle cx="14" cy="13" r="4.5" fill={accent} opacity="0.25" />
    </g>
  );
}

/** Subtle deterministic interior floor details (cracks, scuffed patches, small stains) for room variety. */
export function FloorDecorSvg({ seed, accent }: { seed: number; accent: string }) {
  const variant = seed % 11;
  if (variant === 0) {
    return (
      <path
        d="M8 14 L15 19 L12 25 M15 19 L23 22"
        stroke="#000"
        strokeOpacity="0.35"
        strokeWidth="1.1"
        fill="none"
      />
    );
  }
  if (variant === 3) {
    return <ellipse cx="18" cy="18" rx="7" ry="4" fill={accent} opacity="0.06" />;
  }
  if (variant === 7) {
    return (
      <g opacity="0.22">
        <circle cx="13" cy="15" r="1.4" fill="#a1a1aa" />
        <circle cx="22" cy="23" r="1.1" fill="#a1a1aa" />
      </g>
    );
  }
  return null;
}

/** Unified dispatcher mapping any SpatialEntityMarker to its modular animated SVG component. */
export function EntityMarkerSvg({
  entity,
  biomeAccent,
}: {
  entity: SpatialEntityMarker;
  biomeAccent: string;
}): ReactNode {
  const c = entity.color || biomeAccent;

  // Render scenario-authored sanitized inline SVG directly on the 2D Adventure Stage when provided!
  if (entity.customSvg) {
    const safeSvg = sanitizeInlineSvg(entity.customSvg);
    if (safeSvg) {
      return (
        <g style={{ color: c }}>
          <ellipse cx="18" cy="29" rx="9" ry="2.6" fill="#000" opacity="0.4" />
          <g className={entity.kind === 'enemy' ? 'cr-bob-fast' : 'cr-bob'}>
            <circle cx="18" cy="17" r="13" fill={`${c}22`} stroke={c} strokeWidth="1.4" />
            <g
              transform="translate(6, 5)"
              dangerouslySetInnerHTML={{ __html: safeSvg }}
            />
          </g>
        </g>
      );
    }
  }

  switch (entity.kind) {
    case 'landmark':
      return (
        <g>
          <ellipse cx="18" cy="29" rx="11" ry="3.2" fill="#000" opacity="0.4" />
          <g className="cr-bob">
            <polygon points="18,6 6,16 30,16" fill={c} stroke="#f8fafc" strokeWidth="1.2" />
            <rect x="9" y="16" width="18" height="12" rx="1.5" fill="#1e293b" stroke={c} strokeWidth="1.3" />
            <path d="M15 28 V21 A3 3 0 0 1 21 21 V28 Z" fill="#fbbf24" className="cr-flicker" />
            {entity.locked && (
              <circle cx="27" cy="10" r="4" fill="#f43f5e" stroke="#fff" strokeWidth="1" />
            )}
          </g>
        </g>
      );

    case 'npc':
      return <NpcSpriteSvg color={c} role={entity.sublabel} />;

    case 'enemy':
      return <EnemySpriteSvg color={c} />;

    case 'spot':
      return (
        <ObjectSpriteSvg
          label={entity.label}
          category={entity.sublabel}
          accent={c}
          searched={entity.searched}
        />
      );

    case 'feature':
      return (
        <g className="cr-pulse">
          <circle cx="18" cy="18" r="10" fill={`${c}22`} stroke={c} strokeWidth="1.5" strokeDasharray="3 2" />
          <circle cx="18" cy="18" r="3.5" fill={c} />
        </g>
      );

    case 'facility':
      return (
        <g>
          <rect x="8" y="10" width="20" height="17" rx="3" fill="#1e1b4b" stroke={c} strokeWidth="1.5" />
          <path d="M13 18 L17 14 L23 20 M15 22 L21 16" stroke={c} strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );

    case 'exit_door':
      return (
        <g>
          <rect x="9" y="7" width="18" height="22" rx="2" fill="#0c4a6e" stroke="#38bdf8" strokeWidth="1.6" />
          <path
            d="M18 13 V23 M14 19 L18 23 L22 19"
            stroke="#e0f2fe"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="cr-bob"
          />
        </g>
      );
  }
}
