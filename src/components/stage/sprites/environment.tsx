import type { ReactNode } from 'react';
import type { InteriorWallStyle } from '../../../types/rpg';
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

/**
 * Smart 4-neighbor auto-tiled architectural SVG wall tile.
 * Seamlessly connects horizontal, vertical, corner, and T-junction walls with zero stacked seams,
 * and supports LLM-customizable `wallStyle`, `wallColor`, and `wallAccentColor`.
 */
export function InteriorWallTileSvg({
  wallStyle = 'brick',
  wallColor,
  accent,
  seed,
  hasN = false,
  hasS = false,
  hasE = false,
  hasW = false,
}: {
  wallStyle?: InteriorWallStyle;
  wallColor: string;
  accent: string;
  seed: number;
  hasN?: boolean;
  hasS?: boolean;
  hasE?: boolean;
  hasW?: boolean;
}) {
  if (wallStyle === 'cave') {
    const topPad = hasN ? 0 : 4;
    const botPad = hasS ? 36 : 32;
    const leftPad = hasW ? 0 : 3;
    const rightPad = hasE ? 36 : 33;
    return (
      <g>
        <rect width="36" height="36" fill="#141418" />
        <polygon
          points={`${leftPad},${botPad} ${leftPad + (hasW ? 0 : 2)},${topPad + 5} 18,${topPad} ${rightPad - (hasE ? 0 : 2)},${topPad + 6} ${rightPad},${botPad}`}
          fill={wallColor}
          opacity="0.92"
        />
        <path
          d="M6 26 L14 15 L24 21 L31 13"
          stroke="#000"
          strokeOpacity="0.4"
          strokeWidth="1.3"
          fill="none"
        />
        {!hasS && <rect x={leftPad} y="30" width={rightPad - leftPad} height="6" fill="rgba(0,0,0,0.45)" />}
        {seed % 4 === 0 && <circle cx="19" cy="14" r="1.7" fill={accent} opacity="0.32" />}
      </g>
    );
  }

  return (
    <g>
      {/* Solid wall body */}
      <rect width="36" height="36" fill={wallColor} />

      {/* Continuous material pattern (tile-seamless across N/S/E/W) */}
      {wallStyle === 'brick' && (
        <path
          d="M0 9 H36 M0 18 H36 M0 27 H36 M12 0 V9 M30 0 V9 M6 9 V18 M24 9 V18 M15 18 V27 M33 18 V27 M9 27 V36 M27 27 V36"
          stroke="#000"
          strokeOpacity="0.22"
          strokeWidth="0.95"
        />
      )}
      {wallStyle === 'stone' && (
        <g>
          <path
            d="M0 12 H36 M0 24 H36 M18 0 V12 M9 12 V24 M28 12 V24 M16 24 V36"
            stroke="#000"
            strokeOpacity="0.28"
            strokeWidth="1.1"
          />
          <rect x="2" y="2" width="14" height="8" rx="1" fill="rgba(255,255,255,0.04)" />
          <rect x="11" y="14" width="15" height="8" rx="1" fill="rgba(255,255,255,0.03)" />
        </g>
      )}
      {wallStyle === 'wood' && (
        <g>
          <path
            d={
              hasN || hasS
                ? 'M9 0 V36 M18 0 V36 M27 0 V36'
                : 'M0 9 H36 M0 18 H36 M0 27 H36'
            }
            stroke="#000"
            strokeOpacity="0.28"
            strokeWidth="1"
          />
          <line
            x1="5"
            y1="6"
            x2="31"
            y2="6"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="0.9"
          />
          <line
            x1="5"
            y1="22"
            x2="28"
            y2="22"
            stroke="rgba(255,255,255,0.05)"
            strokeWidth="0.9"
          />
        </g>
      )}
      {wallStyle === 'metal' && (
        <g>
          <rect
            x="2"
            y="2"
            width="32"
            height="32"
            fill="none"
            stroke="rgba(255,255,255,0.07)"
            strokeWidth="1"
          />
          <line x1="0" y1="18" x2="36" y2="18" stroke="#000" strokeOpacity="0.3" strokeWidth="1.1" />
          <circle cx="5" cy="5" r="1" fill={accent} opacity="0.45" />
          <circle cx="31" cy="5" r="1" fill={accent} opacity="0.45" />
          <circle cx="5" cy="31" r="1" fill={accent} opacity="0.45" />
          <circle cx="31" cy="31" r="1" fill={accent} opacity="0.45" />
        </g>
      )}
      {wallStyle === 'bamboo' && (
        <g>
          <path
            d="M6 0 V36 M14 0 V36 M22 0 V36 M30 0 V36"
            stroke="#000"
            strokeOpacity="0.28"
            strokeWidth="1.2"
          />
          <path
            d="M0 11 H36 M0 25 H36"
            stroke={accent}
            strokeOpacity="0.24"
            strokeWidth="1.2"
          />
        </g>
      )}

      {/* Subtle deterministic weathering crack */}
      {seed % 7 === 0 && (
        <path
          d="M11 10 L16 17 L13 24"
          stroke="#000"
          strokeOpacity="0.3"
          strokeWidth="1"
          fill="none"
        />
      )}

      {/* 4-Neighbor Auto-Tiled Exposed Edges (NO stacked seams!) */}
      {!hasN && (
        <g>
          <rect x="0" y="0" width="36" height="3.5" fill={accent} opacity="0.28" />
          <line x1="0" y1="0.8" x2="36" y2="0.8" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
        </g>
      )}
      {!hasS && (
        <g>
          <rect x="0" y="29" width="36" height="7" fill="rgba(0,0,0,0.44)" />
          <line x1="0" y1="29" x2="36" y2="29" stroke={accent} strokeOpacity="0.22" strokeWidth="1" />
        </g>
      )}
      {!hasW && (
        <rect x="0" y="0" width="2.5" height="36" fill="rgba(255,255,255,0.1)" />
      )}
      {!hasE && (
        <rect x="33.5" y="0" width="2.5" height="36" fill="rgba(0,0,0,0.36)" />
      )}
    </g>
  );
}

/** Architectural SVG window embedded seamlessly inside an auto-tiled exterior wall. */
export function InteriorWindowTileSvg({
  wallColor,
  accent,
  daylight,
  broken,
}: {
  wallColor: string;
  accent: string;
  daylight: string;
  broken?: boolean;
}) {
  const glassFill = broken
    ? '#18181b'
    : daylight === 'night'
      ? '#172554'
      : daylight === 'dusk' || daylight === 'dawn'
        ? '#78350f'
        : '#0c4a6e';
  const glassGlow = broken
    ? '#f43f5e'
    : daylight === 'night'
      ? '#3b82f6'
      : daylight === 'dusk' || daylight === 'dawn'
        ? '#fbbf24'
        : '#7dd3fc';

  return (
    <g>
      {/* Continuous wall backdrop with top cap + south baseboard */}
      <rect width="36" height="36" fill={wallColor} />
      <rect x="0" y="0" width="36" height="3.5" fill={accent} opacity="0.28" />
      <rect x="0" y="29" width="36" height="7" fill="rgba(0,0,0,0.44)" />
      {/* Recessed window frame */}
      <rect x="5" y="7" width="26" height="19" rx="2" fill="#1e293b" stroke="#0f172a" strokeWidth="1.5" />
      {/* Glass pane */}
      <rect x="7" y="9" width="22" height="15" rx="1" fill={glassFill} />
      {/* Soft ambient glass reflection */}
      {!broken ? (
        <>
          <polygon points="8,10 17,10 10,23 8,23" fill={glassGlow} opacity="0.28" />
          {/* 4-pane window mullions */}
          <line x1="18" y1="9" x2="18" y2="24" stroke="#334155" strokeWidth="1.4" />
          <line x1="7" y1="16.5" x2="29" y2="16.5" stroke="#334155" strokeWidth="1.4" />
        </>
      ) : (
        <>
          <path
            d="M8 10 L15 16 L11 23 M28 10 L21 15 L26 23 M15 16 L21 15"
            stroke={glassGlow}
            strokeOpacity="0.65"
            strokeWidth="1.1"
            fill="none"
          />
          <polygon points="15,16 21,15 18,22" fill="#09090b" />
        </>
      )}
      {/* Bottom sill */}
      <rect x="4" y="25" width="28" height="3" rx="1" fill="#475569" stroke="#0f172a" strokeWidth="0.8" />
    </g>
  );
}

/** Wooden counter / desk / workbench interior furniture tile. */
export function InteriorCounterTileSvg({ accent }: { accent: string }) {
  return (
    <g>
      <rect x="2" y="4" width="32" height="28" rx="3" fill="#5c422e" stroke="#2e1f14" strokeWidth="1.4" />
      <rect x="4" y="6" width="28" height="10" rx="1.5" fill="#75543b" />
      <line x1="6" y1="11" x2="30" y2="11" stroke="#4a3322" strokeWidth="0.9" opacity="0.65" />
      <rect x="7" y="19" width="9" height="8" rx="1" fill="#3f2c1e" stroke={accent} strokeOpacity="0.25" strokeWidth="0.8" />
      <rect x="20" y="19" width="9" height="8" rx="1" fill="#3f2c1e" stroke={accent} strokeOpacity="0.25" strokeWidth="0.8" />
    </g>
  );
}

/** Subtle deterministic interior floor details (cracks, scuffed patches, floorboards, small stains) for room variety. */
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
  if (variant === 2 || variant === 5) {
    return (
      <g opacity="0.14">
        <line x1="2" y1="12" x2="34" y2="12" stroke="#000" strokeWidth="0.8" />
        <line x1="2" y1="24" x2="34" y2="24" stroke="#000" strokeWidth="0.8" />
      </g>
    );
  }
  if (variant === 3) {
    return <ellipse cx="18" cy="18" rx="7" ry="4" fill={accent} opacity="0.06" />;
  }
  if (variant === 7) {
    return (
      <g opacity="0.24">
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

  if (entity.kind === 'corpse') {
    const isBones = entity.color === '#e2e8f0';
    const isRotten = entity.color === '#84cc16';
    return (
      <g>
        <ellipse cx="18" cy="27" rx="12" ry="4" fill="#000" opacity="0.45" />
        {/* Fallen shrouded form tinted by decay stage (fresh -> stale -> rotten -> bones) */}
        <path
          d="M7 23 Q12 16 19 18 Q26 17 29 24 Q22 27 12 26 Z"
          fill={isBones ? '#cbd5e1' : isRotten ? '#365314' : '#334155'}
          stroke={entity.color || '#94a3b8'}
          strokeWidth="1.1"
        />
        <circle
          cx="11"
          cy="20"
          r="3.4"
          fill={isBones ? '#f1f5f9' : isRotten ? '#4d7c0f' : '#475569'}
          stroke={entity.color || '#cbd5e1'}
          strokeWidth="1"
        />
        {/* Subtle loot glint when unlooted items remain */}
        {!entity.searched && (
          <circle cx="23" cy="21" r="2.2" fill="#fbbf24" opacity="0.9">
            <animate attributeName="opacity" values="0.35;1;0.35" dur="1.8s" repeatCount="indefinite" />
          </circle>
        )}
      </g>
    );
  }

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
