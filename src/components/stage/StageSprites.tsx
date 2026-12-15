import type { ReactNode } from 'react';
import type { SpatialEntityMarker } from '../../services/sim/spatialWorld';

/**
 * Pure, lightweight, color-customizable animated SVG sprites for the Adventure 2D Stage.
 * Zero external image assets or OS-dependent emoji fonts — every sprite tints directly
 * from the active scenario biome palette and entity colors.
 */

export function StageSpriteDefs() {
  return (
    <defs>
      <style>{`
        @keyframes cr-stage-bob {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-2.2px); }
        }
        @keyframes cr-stage-pulse {
          0%, 100% { opacity: 0.72; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.06); }
        }
        @keyframes cr-stage-flicker {
          0%, 100% { opacity: 0.92; }
          45% { opacity: 0.65; }
          70% { opacity: 1; }
        }
        @keyframes cr-stage-sway {
          0%, 100% { transform: rotate(-2deg); }
          50% { transform: rotate(2deg); }
        }
        .cr-bob { animation: cr-stage-bob 1.9s ease-in-out infinite; }
        .cr-bob-fast { animation: cr-stage-bob 1.15s ease-in-out infinite; }
        .cr-pulse { animation: cr-stage-pulse 2.2s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
        .cr-flicker { animation: cr-stage-flicker 2.6s ease-in-out infinite; }
        .cr-sway { animation: cr-stage-sway 3.4s ease-in-out infinite; transform-box: fill-box; transform-origin: bottom center; }
      `}</style>
      <radialGradient id="cr-player-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#fef3c7" stopOpacity="0.45" />
        <stop offset="100%" stopColor="#fef3c7" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="cr-danger-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.4" />
        <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}

/** Genre-agnostic biome scenery prop rendered in Overworld tiles (trees, spires, rocks, dunes, ruins). */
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
    // Glowing monolith / conduit pylon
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
    // Stylized sandstone spire / cactus silhouette
    return (
      <g className="cr-sway">
        <path d="M18 7 V28 M18 16 H12 V12 M18 19 H24 V14" stroke={accent} strokeWidth="3.2" strokeLinecap="round" fill="none" />
        <ellipse cx="18" cy="29" rx="7" ry="2.2" fill={groundAlt} opacity="0.6" />
      </g>
    );
  }
  if (biomeId === 'frozen') {
    // Frost-dusted pine
    return (
      <g className="cr-sway">
        <polygon points="18,5 8,20 28,20" fill="#1e3a5f" stroke={accent} strokeWidth="1" />
        <polygon points="18,12 9,26 27,26" fill="#172554" stroke={accent} strokeWidth="1" />
        <rect x="16" y="26" width="4" height="5" fill="#475569" />
      </g>
    );
  }
  // Default organic tree / overgrown ruin bush (fantasy, urban-apoc, forest, gothic)
  return (
    <g className="cr-sway">
      <ellipse cx="18" cy="29" rx="8" ry="2.6" fill="#000" opacity="0.35" />
      <rect x="16" y="21" width="4" height="8" rx="1" fill="#5c4033" />
      <circle cx="18" cy="15" r="8.5" fill={groundAlt} stroke={accent} strokeWidth="1.2" />
      <circle cx="14" cy="13" r="4.5" fill={accent} opacity="0.25" />
    </g>
  );
}

/** Animated vector character token for the active player. */
export function PlayerTokenSvg({
  color,
  initial,
  facing,
}: {
  color: string;
  initial: string;
  facing: 'up' | 'down' | 'left' | 'right';
}) {
  const eyeOffsetX = facing === 'left' ? -2.2 : facing === 'right' ? 2.2 : 0;
  const eyeOffsetY = facing === 'up' ? -1.5 : 0.8;
  return (
    <g>
      <circle cx="18" cy="18" r="17" fill="url(#cr-player-glow)" className="cr-pulse" />
      <ellipse cx="18" cy="30" rx="9" ry="3" fill="#000" opacity="0.45" />
      <g className="cr-bob-fast">
        {/* Cloak / Torso */}
        <path
          d="M10 27 C10 20, 26 20, 26 27 Z"
          fill={color}
          stroke="#fef3c7"
          strokeWidth="1.5"
        />
        {/* Head */}
        <circle cx="18" cy="14" r="6.8" fill="#fde68a" stroke={color} strokeWidth="1.6" />
        {/* Eyes (hidden when facing straight up) */}
        {facing !== 'up' && (
          <>
            <circle cx={15.6 + eyeOffsetX} cy={13.5 + eyeOffsetY} r="1.15" fill="#18181b" />
            <circle cx={20.4 + eyeOffsetX} cy={13.5 + eyeOffsetY} r="1.15" fill="#18181b" />
          </>
        )}
        {/* Crest badge */}
        <text
          x="18"
          y="25.5"
          textAnchor="middle"
          fontSize="7"
          fontWeight="800"
          fill="#09090b"
          fontFamily="monospace"
        >
          {initial}
        </text>
      </g>
    </g>
  );
}

/** Animated vector token for a trailing companion / follower. */
export function FollowerTokenSvg({ role }: { role: string }) {
  const accent = role === 'medic' ? '#34d399' : role === 'trader' ? '#fbbf24' : '#38bdf8';
  return (
    <g>
      <ellipse cx="18" cy="29" rx="7.5" ry="2.5" fill="#000" opacity="0.4" />
      <g className="cr-bob">
        <path d="M11 27 C11 21, 25 21, 25 27 Z" fill="#064e3b" stroke={accent} strokeWidth="1.4" />
        <circle cx="18" cy="15" r="5.5" fill="#d1fae5" stroke={accent} strokeWidth="1.3" />
        {/* Role emblem */}
        {role === 'medic' ? (
          <path d="M18 22 V26 M16 24 H20" stroke={accent} strokeWidth="1.5" strokeLinecap="round" />
        ) : (
          <circle cx="18" cy="24" r="1.6" fill={accent} />
        )}
      </g>
    </g>
  );
}

/** Unified animated vector entity sprite for Landmarks, NPCs, Enemies, Containers, Features, Facilities & Exit Doors. */
export function EntityMarkerSvg({
  entity,
  biomeAccent,
}: {
  entity: SpatialEntityMarker;
  biomeAccent: string;
}): ReactNode {
  const c = entity.color || biomeAccent;

  switch (entity.kind) {
    case 'landmark':
      return (
        <g>
          <ellipse cx="18" cy="29" rx="11" ry="3.2" fill="#000" opacity="0.4" />
          <g className="cr-bob">
            {/* Roof + Keep / Building Silhouette */}
            <polygon points="18,6 6,16 30,16" fill={c} stroke="#f8fafc" strokeWidth="1.2" />
            <rect x="9" y="16" width="18" height="12" rx="1.5" fill="#1e293b" stroke={c} strokeWidth="1.3" />
            {/* Warm lit doorway */}
            <path d="M15 28 V21 A3 3 0 0 1 21 21 V28 Z" fill="#fbbf24" className="cr-flicker" />
            {entity.locked && (
              <circle cx="27" cy="10" r="4" fill="#f43f5e" stroke="#fff" strokeWidth="1" />
            )}
          </g>
        </g>
      );

    case 'npc':
      return (
        <g>
          <ellipse cx="18" cy="29" rx="8" ry="2.6" fill="#000" opacity="0.4" />
          <g className="cr-bob">
            <path d="M10.5 27 C10.5 20.5, 25.5 20.5, 25.5 27 Z" fill="#0f172a" stroke={c} strokeWidth="1.6" />
            <circle cx="18" cy="14" r="5.8" fill="#e2e8f0" stroke={c} strokeWidth="1.4" />
            <circle cx="16" cy="14" r="1" fill="#0f172a" />
            <circle cx="20" cy="14" r="1" fill="#0f172a" />
            {/* Role pip */}
            {entity.sublabel === 'trader' && (
              <rect x="22" y="19" width="5" height="6" rx="1" fill="#fbbf24" stroke="#78350f" strokeWidth="0.8" />
            )}
            {entity.sublabel === 'medic' && (
              <path d="M18 22 V26 M16 24 H20" stroke="#34d399" strokeWidth="1.5" strokeLinecap="round" />
            )}
          </g>
        </g>
      );

    case 'enemy':
      return (
        <g>
          <circle cx="18" cy="18" r="16" fill="url(#cr-danger-glow)" className="cr-pulse" />
          <ellipse cx="18" cy="29" rx="9" ry="2.8" fill="#000" opacity="0.5" />
          <g className="cr-bob-fast">
            {/* Jagged hostile silhouette */}
            <polygon
              points="18,7 26,15 24,27 12,27 10,15"
              fill="#4c0519"
              stroke={c}
              strokeWidth="1.6"
            />
            {/* Glowing eyes */}
            <circle cx="15" cy="16" r="1.7" fill="#fda4af" className="cr-flicker" />
            <circle cx="21" cy="16" r="1.7" fill="#fda4af" className="cr-flicker" />
            <path d="M14 22 L16 20 L18 22 L20 20 L22 22" stroke="#fda4af" strokeWidth="1.2" fill="none" />
          </g>
        </g>
      );

    case 'spot':
      return (
        <g opacity={entity.searched ? 0.48 : 1}>
          <ellipse cx="18" cy="28" rx="9" ry="2.5" fill="#000" opacity="0.35" />
          {/* Crate / Chest */}
          <rect x="9" y="13" width="18" height="14" rx="2" fill="#27272a" stroke={c} strokeWidth="1.5" />
          <line x1="9" y1="19" x2="27" y2="19" stroke={c} strokeWidth="1.2" />
          <rect
            x="16"
            y="17"
            width="4"
            height="4"
            rx="0.8"
            fill={entity.searched ? '#71717a' : '#fbbf24'}
            className={entity.searched ? undefined : 'cr-flicker'}
          />
        </g>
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
          <path d="M18 13 V23 M14 19 L18 23 L22 19" stroke="#e0f2fe" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="cr-bob" />
        </g>
      );
  }
}
