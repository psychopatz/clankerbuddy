import type { FloorAmbientProp, InteriorFloorStyle } from '../../../types/rpg';

interface InteriorFloorTileSvgProps {
  floorStyle: InteriorFloorStyle;
  baseColor: string;
  altColor: string;
  seed: number;
  ambientProps?: FloorAmbientProp[];
  ambientColor?: string;
  wallN?: boolean;
  wallS?: boolean;
  wallW?: boolean;
  wallE?: boolean;
}

/**
 * Resolves the appropriate procedural SVG material floor style for a sub-room or interior theme.
 * Supports LLM-authored `interiorTheme.floorStyle` override while giving sub-rooms natural variety.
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
 * Soft, painterly modular SVG architectural floor tile with 6 subtle material textures,
 * smooth wall-edge ambient occlusion, and sparse LLM-customizable ambient storytelling details
 * (moss, cracks, clutter, puddles, ash, cobwebs, rugs).
 */
export function InteriorFloorTileSvg({
  floorStyle,
  baseColor,
  altColor,
  seed,
  ambientProps,
  ambientColor,
  wallN = false,
  wallS = false,
  wallW = false,
  wallE = false,
}: InteriorFloorTileSvgProps) {
  const h = Math.abs(seed);
  const propsToUse: FloorAmbientProp[] =
    ambientProps && ambientProps.length > 0
      ? ambientProps
      : floorStyle === 'cave_earth'
        ? ['moss', 'puddles', 'cracks']
        : floorStyle === 'metal_grate' || floorStyle === 'concrete'
          ? ['cracks', 'clutter', 'puddles']
          : ['cracks', 'clutter', 'cobwebs'];

  // Sparse organic ambient prop selection (~22% of tiles so floors stay clean and readable!)
  const showAmbient = h % 9 === 0 || h % 13 === 0;
  const pickedProp = showAmbient ? propsToUse[h % propsToUse.length] : null;
  const nearCorner = (wallN && wallW) || (wallN && wallE) || (wallS && wallW) || (wallS && wallE);

  return (
    <g>
      {/* Smooth base fill with gentle tile-to-tile luminance variation */}
      <rect width="36" height="36" fill={h % 4 === 0 ? altColor : baseColor} />

      {floorStyle === 'wood_planks' && (
        <g>
          <rect x="0" y="0" width="36" height="12" fill={baseColor} opacity="0.96" />
          <rect x="0" y="12" width="36" height="12" fill={altColor} opacity="0.52" />
          <rect x="0" y="24" width="36" height="12" fill={baseColor} opacity="0.92" />
          <line x1="0" y1="12" x2="36" y2="12" stroke="rgba(0,0,0,0.16)" strokeWidth="0.7" />
          <line x1="0" y1="24" x2="36" y2="24" stroke="rgba(0,0,0,0.16)" strokeWidth="0.7" />
          <line x1={(h % 20) + 8} y1="0" x2={(h % 20) + 8} y2="12" stroke="rgba(0,0,0,0.14)" strokeWidth="0.6" />
          <line x1={((h * 5) % 20) + 8} y1="12" x2={((h * 5) % 20) + 8} y2="24" stroke="rgba(0,0,0,0.14)" strokeWidth="0.6" />
          <path d="M2 6 Q18 5 34 6.5" fill="none" stroke="rgba(255,255,255,0.035)" strokeWidth="0.6" />
          <path d="M2 30 Q16 31 34 29.5" fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="0.6" />
        </g>
      )}

      {floorStyle === 'stone_slab' && (
        <g>
          <rect x="0.8" y="0.8" width="17" height="17" rx="1.2" fill={baseColor} opacity="0.9" stroke="rgba(0,0,0,0.14)" strokeWidth="0.65" />
          <rect x="18.2" y="0.8" width="17" height="17" rx="1.2" fill={altColor} opacity="0.45" stroke="rgba(0,0,0,0.14)" strokeWidth="0.65" />
          <rect x="0.8" y="18.2" width="21" height="17" rx="1.2" fill={altColor} opacity="0.38" stroke="rgba(0,0,0,0.14)" strokeWidth="0.65" />
          <rect x="22.2" y="18.2" width="13" height="17" rx="1.2" fill={baseColor} opacity="0.92" stroke="rgba(0,0,0,0.14)" strokeWidth="0.65" />
          <line x1="2" y1="1.8" x2="16" y2="1.8" stroke="rgba(255,255,255,0.04)" strokeWidth="0.6" />
        </g>
      )}

      {floorStyle === 'concrete' && (
        <g>
          <rect x="0.5" y="0.5" width="35" height="35" fill="none" stroke="rgba(0,0,0,0.1)" strokeWidth="0.6" />
          <circle cx={(h % 24) + 6} cy={((h * 3) % 24) + 6} r="0.9" fill="rgba(255,255,255,0.035)" />
          <circle cx={((h * 7) % 24) + 6} cy={((h * 11) % 24) + 6} r="0.8" fill="rgba(0,0,0,0.12)" />
          {h % 7 === 0 && <ellipse cx="18" cy="18" rx="10" ry="6" fill="rgba(0,0,0,0.07)" />}
        </g>
      )}

      {floorStyle === 'ceramic_tile' && (
        <g>
          <rect x="0.6" y="0.6" width="17.2" height="17.2" rx="0.6" fill={baseColor} stroke="rgba(0,0,0,0.13)" strokeWidth="0.55" />
          <rect x="18.2" y="0.6" width="17.2" height="17.2" rx="0.6" fill={altColor} opacity="0.48" stroke="rgba(0,0,0,0.13)" strokeWidth="0.55" />
          <rect x="0.6" y="18.2" width="17.2" height="17.2" rx="0.6" fill={altColor} opacity="0.48" stroke="rgba(0,0,0,0.13)" strokeWidth="0.55" />
          <rect x="18.2" y="18.2" width="17.2" height="17.2" rx="0.6" fill={baseColor} stroke="rgba(0,0,0,0.13)" strokeWidth="0.55" />
          <line x1="2" y1="2" x2="15" y2="2" stroke="rgba(255,255,255,0.045)" strokeWidth="0.55" />
        </g>
      )}

      {floorStyle === 'metal_grate' && (
        <g>
          <rect x="0.8" y="0.8" width="34.4" height="34.4" fill={baseColor} stroke="rgba(0,0,0,0.22)" strokeWidth="0.7" />
          <g fill="rgba(0,0,0,0.18)">
            <rect x="4" y="6" width="12" height="2.4" rx="1" />
            <rect x="20" y="6" width="12" height="2.4" rx="1" />
            <rect x="4" y="16.5" width="12" height="2.4" rx="1" />
            <rect x="20" y="16.5" width="12" height="2.4" rx="1" />
            <rect x="4" y="27" width="12" height="2.4" rx="1" />
            <rect x="20" y="27" width="12" height="2.4" rx="1" />
          </g>
          <circle cx="3" cy="3" r="0.7" fill="rgba(255,255,255,0.08)" />
          <circle cx="33" cy="33" r="0.7" fill="rgba(255,255,255,0.08)" />
        </g>
      )}

      {floorStyle === 'cave_earth' && (
        <g>
          <ellipse cx="15" cy="16" rx="12" ry="9" fill={altColor} opacity="0.42" />
          <circle cx={(h % 22) + 7} cy={((h * 5) % 22) + 7} r="1.4" fill="rgba(255,255,255,0.04)" />
          <circle cx={((h * 7) % 22) + 7} cy={((h * 13) % 22) + 7} r="1.1" fill="rgba(0,0,0,0.16)" />
        </g>
      )}

      {/* Sparse Organic Ambient Storytelling Details (LLM-customizable!) */}
      {pickedProp === 'moss' && (
        <g opacity="0.65">
          <ellipse cx={(h % 14) + 10} cy={((h * 3) % 14) + 10} rx="5.5" ry="3.2" fill={ambientColor || '#3f6212'} />
          <circle cx={(h % 14) + 14} cy={((h * 3) % 14) + 8} r="2.2" fill={ambientColor || '#4d7c0f'} />
        </g>
      )}
      {pickedProp === 'cracks' && (
        <path
          d={`M${(h % 10) + 5} ${(h % 8) + 6} L${(h % 10) + 13} ${(h % 8) + 15} L${(h % 10) + 10} ${(h % 8) + 23} M${(h % 10) + 13} ${(h % 8) + 15} L${(h % 10) + 20} ${(h % 8) + 18}`}
          fill="none"
          stroke="rgba(0,0,0,0.28)"
          strokeWidth="0.75"
          strokeLinecap="round"
        />
      )}
      {pickedProp === 'clutter' && (
        <g opacity="0.55">
          <rect
            x={(h % 14) + 8}
            y={((h * 3) % 14) + 9}
            width="6"
            height="4.2"
            rx="0.5"
            transform={`rotate(${(h % 50) - 25} ${(h % 14) + 11} ${((h * 3) % 14) + 11})`}
            fill={ambientColor || '#94a3b8'}
            opacity="0.45"
          />
          <circle cx={((h * 5) % 16) + 10} cy={((h * 7) % 16) + 10} r="1.1" fill="rgba(0,0,0,0.32)" />
        </g>
      )}
      {pickedProp === 'puddles' && (
        <g opacity="0.55">
          <ellipse cx="18" cy="19" rx="7.5" ry="4.5" fill={ambientColor || '#0ea5e9'} opacity="0.22" />
          <path d="M13 18 Q18 16.5 22 18" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="0.7" />
        </g>
      )}
      {pickedProp === 'ash' && (
        <g opacity="0.6">
          <ellipse cx="16" cy="18" rx="6" ry="3.5" fill="rgba(15,23,42,0.45)" />
          <circle cx="15" cy="17" r="1.1" fill={ambientColor || '#fb923c'} opacity="0.7" />
          <circle cx="20" cy="19" r="0.8" fill={ambientColor || '#f97316'} opacity="0.55" />
        </g>
      )}
      {pickedProp === 'rugs' && (
        <rect
          x="4"
          y="6"
          width="28"
          height="24"
          rx="2"
          fill={ambientColor || '#7f1d1d'}
          opacity="0.28"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="0.7"
        />
      )}
      {(pickedProp === 'cobwebs' || (nearCorner && h % 3 === 0)) && nearCorner && (
        <path
          d={wallN && wallW ? 'M0 0 L12 0 M0 0 L0 12 M0 0 L9 9 M4 0 Q4 4 0 4 M8 0 Q7 7 0 8' : 'M36 0 L24 0 M36 0 L36 12 M36 0 L27 9 M32 0 Q32 4 36 4'}
          fill="none"
          stroke="rgba(226,232,240,0.16)"
          strokeWidth="0.6"
        />
      )}

      {/* Soft Wall-Edge Ambient Occlusion Shadows */}
      {wallN && <rect x="0" y="0" width="36" height="6" fill="rgba(0,0,0,0.22)" />}
      {wallS && <rect x="0" y="31" width="36" height="5" fill="rgba(0,0,0,0.14)" />}
      {wallW && <rect x="0" y="0" width="5" height="36" fill="rgba(0,0,0,0.16)" />}
      {wallE && <rect x="31" y="0" width="5" height="36" fill="rgba(0,0,0,0.14)" />}
    </g>
  );
}
