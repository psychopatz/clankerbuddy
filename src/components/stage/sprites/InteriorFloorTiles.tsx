import type { InteriorFloorStyle } from '../../../types/rpg';

interface InteriorFloorTileSvgProps {
  floorStyle: InteriorFloorStyle;
  baseColor: string;
  altColor: string;
  seed: number;
  wallN?: boolean;
  wallS?: boolean;
  wallW?: boolean;
  wallE?: boolean;
}

/**
 * Resolves the appropriate procedural SVG material floor style for a sub-room or interior theme.
 * Supports LLM-authored `interiorTheme.floorStyle` override while giving sub-rooms natural variety
 * (Kitchen -> ceramic_tile, Storage/Boiler -> metal_grate/concrete, Hall/House -> wood_planks, Cave -> cave_earth).
 */
export function resolveSubRoomFloorStyle(params: {
  explicitStyle?: InteriorFloorStyle;
  wallStyle?: string;
  subRoomName?: string;
  roomTitle?: string;
}): InteriorFloorStyle {
  if (params.explicitStyle) return params.explicitStyle;
  const sr = (params.subRoomName || '').toLowerCase();
  const rt = (params.roomTitle || '').toLowerCase();

  if (/\b(kitchen|bath|clinic|pharmacy|ward|lab|hospital)\b/.test(sr) || /\b(clinic|hospital|pharmacy|lab)\b/.test(rt)) {
    return 'ceramic_tile';
  }
  if (/\b(boiler|engine|generator|bunker|industrial|factory|dock|garage|storage|vault)\b/.test(`${sr} ${rt}`)) {
    return /\b(boiler|engine|generator|industrial|factory)\b/.test(`${sr} ${rt}`)
      ? 'metal_grate'
      : 'concrete';
  }
  if (params.wallStyle === 'cave_rock' || /\b(cave|cavern|grotto|mine|tunnel|sewer|crypt)\b/.test(`${sr} ${rt}`)) {
    return 'cave_earth';
  }
  if (params.wallStyle === 'stone' || /\b(castle|ruin|temple|tower|keep|cathedral|dungeon)\b/.test(`${sr} ${rt}`)) {
    return 'stone_slab';
  }
  if (params.wallStyle === 'wood' || /\b(house|cabin|cottage|hall|bedroom|inn|tavern|shack)\b/.test(`${sr} ${rt}`)) {
    return 'wood_planks';
  }
  return 'stone_slab';
}

/**
 * Dedicated modular SVG material floor tile with 6 distinct architectural textures +
 * soft wall-edge ambient occlusion shadows (replaces the bland flat checkerboard!).
 */
export function InteriorFloorTileSvg({
  floorStyle,
  baseColor,
  altColor,
  seed,
  wallN = false,
  wallS = false,
  wallW = false,
  wallE = false,
}: InteriorFloorTileSvgProps) {
  const h = Math.abs(seed);
  const tone = h % 3 === 0 ? altColor : baseColor;

  return (
    <g>
      <rect width="36" height="36" fill={tone} />

      {floorStyle === 'wood_planks' && (
        <g>
          {/* 3 horizontal floorboards with staggered vertical joins & subtle wood grain */}
          <rect x="0" y="0" width="36" height="12" fill={h % 2 === 0 ? baseColor : altColor} />
          <rect x="0" y="12" width="36" height="12" fill={h % 2 === 0 ? altColor : baseColor} />
          <rect x="0" y="24" width="36" height="12" fill={baseColor} opacity="0.92" />
          <line x1="0" y1="12" x2="36" y2="12" stroke="rgba(0,0,0,0.34)" strokeWidth="0.9" />
          <line x1="0" y1="24" x2="36" y2="24" stroke="rgba(0,0,0,0.34)" strokeWidth="0.9" />
          <line x1="0" y1="35.5" x2="36" y2="35.5" stroke="rgba(0,0,0,0.28)" strokeWidth="0.7" />
          {/* Staggered plank seam & nail heads */}
          <line x1={(h % 22) + 7} y1="0" x2={(h % 22) + 7} y2="12" stroke="rgba(0,0,0,0.3)" strokeWidth="0.8" />
          <line x1={((h * 5) % 22) + 7} y1="12" x2={((h * 5) % 22) + 7} y2="24" stroke="rgba(0,0,0,0.3)" strokeWidth="0.8" />
          <circle cx={(h % 22) + 5} cy="6" r="0.8" fill="rgba(0,0,0,0.4)" />
          <circle cx={((h * 5) % 22) + 9} cy="18" r="0.8" fill="rgba(0,0,0,0.4)" />
          {/* Subtle wood grain highlight */}
          <path d="M2 5 Q14 4 34 6" fill="none" stroke="rgba(255,255,255,0.045)" strokeWidth="0.7" />
          <path d="M1 29 Q18 31 35 28" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="0.7" />
        </g>
      )}

      {floorStyle === 'stone_slab' && (
        <g>
          {/* Flagstone masonry blocks with bevel highlight & mortar */}
          <rect x="1" y="1" width="16.5" height="16.5" rx="1.5" fill={baseColor} stroke="rgba(0,0,0,0.35)" strokeWidth="0.9" />
          <rect x="18.5" y="1" width="16.5" height="16.5" rx="1.5" fill={altColor} stroke="rgba(0,0,0,0.35)" strokeWidth="0.9" />
          <rect x="1" y="18.5" width="21" height="16.5" rx="1.5" fill={altColor} stroke="rgba(0,0,0,0.35)" strokeWidth="0.9" />
          <rect x="23" y="18.5" width="12" height="16.5" rx="1.5" fill={baseColor} stroke="rgba(0,0,0,0.35)" strokeWidth="0.9" />
          <line x1="2" y1="2" x2="16" y2="2" stroke="rgba(255,255,255,0.06)" strokeWidth="0.7" />
          <line x1="19.5" y1="2" x2="34" y2="2" stroke="rgba(255,255,255,0.05)" strokeWidth="0.7" />
          {h % 4 === 0 && (
            <path d="M6 22 L11 26 L9 30" fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth="0.7" />
          )}
        </g>
      )}

      {floorStyle === 'concrete' && (
        <g>
          {/* Poured industrial concrete with expansion seam & aggregate speckles */}
          <rect x="0.5" y="0.5" width="35" height="35" fill="none" stroke="rgba(0,0,0,0.22)" strokeWidth="0.8" />
          <circle cx={(h % 26) + 5} cy={((h * 3) % 26) + 5} r="1" fill="rgba(255,255,255,0.045)" />
          <circle cx={((h * 7) % 26) + 5} cy={((h * 11) % 26) + 5} r="0.9" fill="rgba(0,0,0,0.22)" />
          {h % 5 === 0 && (
            <ellipse cx="18" cy="18" rx="9" ry="5" fill="rgba(0,0,0,0.12)" />
          )}
          {h % 6 === 1 && (
            <path d="M4 10 L13 15 L18 13 L25 20" fill="none" stroke="rgba(0,0,0,0.28)" strokeWidth="0.7" />
          )}
        </g>
      )}

      {floorStyle === 'ceramic_tile' && (
        <g>
          {/* 2x2 glazed kitchen / clinic tile with subtle grout & specular sheen */}
          <rect x="1" y="1" width="16.5" height="16.5" rx="0.8" fill={baseColor} stroke="rgba(0,0,0,0.28)" strokeWidth="0.8" />
          <rect x="18.5" y="1" width="16.5" height="16.5" rx="0.8" fill={altColor} stroke="rgba(0,0,0,0.28)" strokeWidth="0.8" />
          <rect x="1" y="18.5" width="16.5" height="16.5" rx="0.8" fill={altColor} stroke="rgba(0,0,0,0.28)" strokeWidth="0.8" />
          <rect x="18.5" y="18.5" width="16.5" height="16.5" rx="0.8" fill={baseColor} stroke="rgba(0,0,0,0.28)" strokeWidth="0.8" />
          <line x1="2.5" y1="2.5" x2="15" y2="2.5" stroke="rgba(255,255,255,0.08)" strokeWidth="0.7" />
          <line x1="20" y1="20" x2="32.5" y2="20" stroke="rgba(255,255,255,0.07)" strokeWidth="0.7" />
        </g>
      )}

      {floorStyle === 'metal_grate' && (
        <g>
          {/* Industrial riveted boiler-room grating with dark under-slots */}
          <rect x="1" y="1" width="34" height="34" fill={baseColor} stroke="rgba(0,0,0,0.45)" strokeWidth="1" />
          <g fill="rgba(0,0,0,0.34)">
            <rect x="4" y="5" width="12" height="3" rx="1" />
            <rect x="20" y="5" width="12" height="3" rx="1" />
            <rect x="4" y="12" width="12" height="3" rx="1" />
            <rect x="20" y="12" width="12" height="3" rx="1" />
            <rect x="4" y="21" width="12" height="3" rx="1" />
            <rect x="20" y="21" width="12" height="3" rx="1" />
            <rect x="4" y="28" width="12" height="3" rx="1" />
            <rect x="20" y="28" width="12" height="3" rx="1" />
          </g>
          {/* Corner rivets */}
          <circle cx="3" cy="3" r="0.9" fill="rgba(255,255,255,0.14)" />
          <circle cx="33" cy="3" r="0.9" fill="rgba(255,255,255,0.14)" />
          <circle cx="3" cy="33" r="0.9" fill="rgba(255,255,255,0.14)" />
          <circle cx="33" cy="33" r="0.9" fill="rgba(255,255,255,0.14)" />
        </g>
      )}

      {floorStyle === 'cave_earth' && (
        <g>
          {/* Organic cavern floor with packed earth patches & smooth pebbles */}
          <ellipse cx="14" cy="15" rx="11" ry="8" fill={altColor} opacity="0.65" />
          <ellipse cx="26" cy="26" rx="7" ry="5" fill="rgba(0,0,0,0.16)" />
          <circle cx={(h % 24) + 6} cy={((h * 5) % 24) + 6} r="1.7" fill="rgba(255,255,255,0.06)" />
          <circle cx={((h * 7) % 24) + 6} cy={((h * 13) % 24) + 6} r="1.2" fill="rgba(0,0,0,0.28)" />
        </g>
      )}

      {/* Soft Wall-Edge Ambient Occlusion Shadows for grounded 3D depth */}
      {wallN && <rect x="0" y="0" width="36" height="7" fill="rgba(0,0,0,0.34)" />}
      {wallS && <rect x="0" y="30" width="36" height="6" fill="rgba(0,0,0,0.22)" />}
      {wallW && <rect x="0" y="0" width="6" height="36" fill="rgba(0,0,0,0.26)" />}
      {wallE && <rect x="30" y="0" width="6" height="36" fill="rgba(0,0,0,0.22)" />}
    </g>
  );
}
