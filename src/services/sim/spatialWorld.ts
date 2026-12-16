import type {
  CampaignMapNode,
  CampaignNpc,
  CharacterProfile,
  FloorAmbientProp,
  InteriorFloorStyle,
  InteriorWallStyle,
  RoomEnemy,
  RoomLootSpot,
  SpatialPosition,
  WorldConfig,
} from '../../types/rpg';
import { getNpcsInRoom } from './npcs';
import { getNpcDisplayNameForActor } from './socialFeelings';
import { getFogSafeNodeDisplay, getPlayerNode, inferNodeShelter } from './worldGraph';

export type OverworldTileKind = 'ground' | 'road' | 'water' | 'prop' | 'landmark';
export type InteriorTileKind = 'floor' | 'wall' | 'window' | 'window_broken' | 'door_exit' | 'counter';

export interface BiomePalette {
  id: string;
  label: string;
  overworldGround: string;
  overworldGroundAlt: string;
  overworldRoad: string;
  overworldWater: string;
  overworldPropGlyph: string;
  interiorFloor: string;
  interiorFloorAlt: string;
  interiorWall: string;
  interiorAccent: string;
  landmarkGlyph: string;
}

export interface SpatialEntityMarker {
  id: string;
  kind: 'landmark' | 'npc' | 'enemy' | 'spot' | 'facility' | 'exit_door' | 'feature' | 'corpse';
  x: number;
  y: number;
  label: string;
  sublabel?: string;
  glyph: string;
  /** Optional sanitized custom inline SVG authored by a scenario JSON. */
  customSvg?: string;
  color: string;
  /** Target ID (nodeId, npcId, spotId, featureId, enemyId, corpseId) */
  refId: string;
  /** Whether the player can interact directly when adjacent or standing on it. */
  interactAction:
    | 'enter_landmark'
    | 'exit_overworld'
    | 'talk_npc'
    | 'search_spot'
    | 'inspect_feature'
    | 'engage_enemy'
    | 'use_facility'
    | 'inspect_corpse';
  searched?: boolean;
  locked?: boolean;
  revealed?: boolean;
}

export interface OverworldLayout {
  width: number;
  height: number;
  tiles: OverworldTileKind[][];
  landmarks: SpatialEntityMarker[];
  palette: BiomePalette;
}

export interface InteriorSubRoom {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface InteriorLayout {
  nodeId: string;
  title: string;
  width: number;
  height: number;
  tiles: InteriorTileKind[][];
  entities: SpatialEntityMarker[];
  subRooms: InteriorSubRoom[];
  wallStyle: InteriorWallStyle;
  floorStyle?: InteriorFloorStyle;
  ambientProps?: FloorAmbientProp[];
  ambientColor?: string;
  wallColor: string;
  wallAccentColor: string;
  spawnX: number;
  spawnY: number;
  palette: BiomePalette;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Genre-agnostic biome palette resolver: derives crisp Overworld & Interior visuals
 * from any LLM-authored WorldSchema geography, setting, and title.
 */
export function resolveBiomePalette(world: WorldConfig): BiomePalette {
  const hay = `${world.title} ${world.setting} ${world.schema?.geography?.regionAnchor || ''} ${(world.schema?.geography?.allowedPlaceTypes ?? []).join(' ')}`.toLowerCase();

  if (/\b(fantasy|castle|kingdom|dungeon|tavern|guild|dragon|magic|keep|manor|medieval|elf|wizard)\b/.test(hay)) {
    return {
      id: 'fantasy_realm',
      label: 'Kingdom Wilds',
      overworldGround: '#1e3a24',
      overworldGroundAlt: '#24452b',
      overworldRoad: '#6b573b',
      overworldWater: '#1e4e6e',
      overworldPropGlyph: '🌲',
      interiorFloor: '#2a241d',
      interiorFloorAlt: '#312a22',
      interiorWall: '#4b443c',
      interiorAccent: '#d97706',
      landmarkGlyph: '🏰',
    };
  }
  if (/\b(sci-?fi|space|station|orbital|cyberpunk|neon|colony|starship|mech|corporate|deck|airlock)\b/.test(hay)) {
    return {
      id: 'scifi_station',
      label: 'Orbital Sector',
      overworldGround: '#111827',
      overworldGroundAlt: '#162033',
      overworldRoad: '#334155',
      overworldWater: '#0c4a6e',
      overworldPropGlyph: '📡',
      interiorFloor: '#182230',
      interiorFloorAlt: '#1d293a',
      interiorWall: '#3b4a5e',
      interiorAccent: '#38bdf8',
      landmarkGlyph: '🏢',
    };
  }
  if (/\b(desert|wasteland|dune|canyon|arid|mesa|oasis|mad max|raider)\b/.test(hay)) {
    return {
      id: 'wasteland',
      label: 'Arid Frontier',
      overworldGround: '#543c24',
      overworldGroundAlt: '#5e4328',
      overworldRoad: '#785a3a',
      overworldWater: '#1d5b6e',
      overworldPropGlyph: '🌵',
      interiorFloor: '#2d251e',
      interiorFloorAlt: '#352c24',
      interiorWall: '#59483a',
      interiorAccent: '#f59e0b',
      landmarkGlyph: '🏚️',
    };
  }
  if (/\b(arctic|snow|tundra|blizzard|glacier|ice|frozen|winter|frost)\b/.test(hay)) {
    return {
      id: 'arctic',
      label: 'Frozen Expanse',
      overworldGround: '#334155',
      overworldGroundAlt: '#3c4c63',
      overworldRoad: '#64748b',
      overworldWater: '#0f3654',
      overworldPropGlyph: '❄️',
      interiorFloor: '#242933',
      interiorFloorAlt: '#2b313d',
      interiorWall: '#475569',
      interiorAccent: '#7dd3fc',
      landmarkGlyph: '⛺',
    };
  }
  // Default: Grounded Modern / Quarantine / River City
  return {
    id: 'river_city',
    label: 'Quarantine District',
    overworldGround: '#1d2922',
    overworldGroundAlt: '#223128',
    overworldRoad: '#33363d',
    overworldWater: '#16364d',
    overworldPropGlyph: '🌳',
    interiorFloor: '#232329',
    interiorFloorAlt: '#28282f',
    interiorWall: '#3f3f46',
    interiorAccent: world.schema?.uiTheme?.accentHex || '#f59e0b',
    landmarkGlyph: '🏚️',
  };
}

function pickLandmarkGlyph(node: CampaignMapNode, fallback: string): string {
  const t = node.title.toLowerCase();
  if (/castle|keep|citadel|fort|stronghold/.test(t)) return '🏰';
  if (/clinic|hospital|pharmacy|med|ward/.test(t)) return '🏥';
  if (/pawn|shop|store|market|tavern|inn|bar/.test(t)) return '🏪';
  if (/warehouse|dock|garage|depot|factory/.test(t)) return '🏭';
  if (/house|home|suburban|apartment|cabin/.test(t)) return '🏠';
  if (/forest|grove|woods|park/.test(t)) return '🌲';
  if (/police|station|office|civic/.test(t)) return '🏛️';
  if (node.kind === 'boss') return '☠️';
  if (node.kind === 'camp') return '⛺';
  return fallback;
}

function pickSpotGlyph(spot: RoomLootSpot): string {
  switch (spot.category) {
    case 'food':
      return '🥫';
    case 'medical':
      return '🩹';
    case 'tools':
      return '🧰';
    case 'materials':
      return '📦';
    default:
      return '🎒';
  }
}

/**
 * Generates a deterministic 18×12 Final Fantasy-style Overworld tilemap containing
 * all CampaignMap nodes as walkable landmarks connected by roads/paths.
 */
export function generateOverworldLayout(
  world: WorldConfig,
  visibleNodeIds: Set<string>
): OverworldLayout {
  const width = 28;
  const height = 18;
  const palette = resolveBiomePalette(world);
  const seed = hashStr(world.title || 'clankersrealm');
  const tiles: OverworldTileKind[][] = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const h = (seed ^ Math.imul(x + 11, 73856093) ^ Math.imul(y + 17, 19349663)) >>> 0;
      if (y === height - 1 && palette.id === 'river_city') return 'water';
      if (h % 13 === 0) return 'prop';
      return 'ground';
    })
  );

  const map = world.campaignMap;
  const nodes = map?.nodes ?? [];
  const maxLayer = Math.max(1, ...nodes.map((n) => n.layer));
  const landmarks: SpatialEntityMarker[] = [];
  const posById = new Map<string, { x: number; y: number }>();

  const byLayer = new Map<number, CampaignMapNode[]>();
  for (const n of nodes) {
    const arr = byLayer.get(n.layer) ?? [];
    arr.push(n);
    byLayer.set(n.layer, arr);
  }

  for (const [layer, layerNodes] of byLayer.entries()) {
    const colX = Math.max(
      2,
      Math.min(width - 3, Math.round(2 + (layer / Math.max(1, maxLayer)) * (width - 5)))
    );
    layerNodes.forEach((node, idx) => {
      const spacing = Math.floor((height - 3) / Math.max(1, layerNodes.length));
      const rowY = Math.max(
        2,
        Math.min(height - 3, Math.round(2 + idx * spacing + Math.floor(spacing / 2)))
      );
      posById.set(node.id, { x: colX, y: rowY });
    });
  }

  // Carve roads between visible connected nodes
  for (const node of nodes) {
    if (!visibleNodeIds.has(node.id)) continue;
    const p1 = posById.get(node.id);
    if (!p1) continue;
    for (const nextId of node.nextNodeIds) {
      if (!visibleNodeIds.has(nextId)) continue;
      const ex = (node.exits ?? []).find((e) => e.toNodeId === nextId);
      const target = nodes.find((n) => n.id === nextId);
      if (target && !target.visited && !target.scouted && ex && !ex.discovered) continue;
      const p2 = posById.get(nextId);
      if (!p2) continue;
      let cx = p1.x;
      let cy = p1.y;
      while (cx !== p2.x) {
        if (tiles[cy]?.[cx] !== 'landmark') tiles[cy][cx] = 'road';
        cx += cx < p2.x ? 1 : -1;
      }
      while (cy !== p2.y) {
        if (tiles[cy]?.[cx] !== 'landmark') tiles[cy][cx] = 'road';
        cy += cy < p2.y ? 1 : -1;
      }
    }
  }

  // Place landmark markers
  for (const node of nodes) {
    if (!visibleNodeIds.has(node.id)) continue;
    const p = posById.get(node.id);
    if (!p) continue;
    tiles[p.y][p.x] = 'landmark';
    const revealed = Boolean(node.visited || node.scouted);
    const fog = getFogSafeNodeDisplay(node, null);
    landmarks.push({
      id: `lm:${node.id}`,
      kind: 'landmark',
      x: p.x,
      y: p.y,
      label: revealed ? node.title : fog.title,
      sublabel: revealed ? (node.cleared ? 'Cleared' : node.kind) : 'Unexplored',
      glyph: revealed ? pickLandmarkGlyph(node, palette.landmarkGlyph) : '❓',
      color: node.cleared ? '#34d399' : '#f59e0b',
      refId: node.id,
      interactAction: 'enter_landmark',
      revealed,
    });
  }

  return { width, height, tiles, landmarks, palette };
}

/**
 * Resolves the interior wall material and color palette for a node, honoring any
 * LLM-authored `world.schema.geography.interiorTheme` overrides with smart biome fallbacks.
 */
export function resolveInteriorTheme(
  world: WorldConfig,
  node: CampaignMapNode,
  palette: BiomePalette
): {
  wallStyle: InteriorWallStyle;
  floorStyle?: InteriorFloorStyle;
  ambientProps?: FloorAmbientProp[];
  ambientColor?: string;
  wallColor: string;
  wallAccentColor: string;
  floorColor: string;
  floorAltColor: string;
} {
  const shelter = inferNodeShelter(node);
  const custom = world.schema?.geography?.interiorTheme;
  const defaultStyle: InteriorWallStyle =
    shelter === 'underground_cave'
      ? 'cave'
      : shelter === 'camp_shelter'
        ? 'wood'
        : palette.id === 'scifi_station'
          ? 'metal'
          : palette.id === 'fantasy_realm'
            ? 'stone'
            : 'brick';

  return {
    wallStyle: custom?.wallStyle ?? defaultStyle,
    wallColor: custom?.wallColor ?? palette.interiorWall,
    wallAccentColor: custom?.wallAccentColor ?? palette.interiorAccent,
    floorColor: custom?.floorColor ?? palette.interiorFloor,
    floorAltColor: custom?.floorAltColor ?? palette.interiorFloorAlt,
  };
}

function pickSubRoomNames(nodeTitle: string, shelter: string): [string, string, string, string] {
  if (shelter === 'underground_cave') {
    return ['Main Cavern', 'North Grotto', 'Deep Alcove', 'Side Tunnel'];
  }
  const low = nodeTitle.toLowerCase();
  if (/shop|pawn|store|market|pharmacy|clinic|hospital|med/.test(low)) {
    return ['Front Counter', 'Supply Room', 'Back Office', 'Side Bay'];
  }
  if (/tavern|bar|inn|pub|saloon/.test(low)) {
    return ['Taproom', 'Kitchen', 'Cellar Store', 'Back Lounge'];
  }
  if (/station|bunker|lab|deck|ship|airlock|facility|warehouse/.test(low)) {
    return ['Entry Bay', 'Control Room', 'Supply Locker', 'Side Wing'];
  }
  return ['Entry Hall', 'Kitchen', 'Back Storage', 'Side Room'];
}

/** Returns the semantic indoor sub-room containing `(x, y)`, if any. */
export function getSubRoomAt(layout: InteriorLayout, x: number, y: number): InteriorSubRoom | null {
  for (const r of layout.subRooms) {
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
      return r;
    }
  }
  return layout.subRooms[0] ?? null;
}

/**
 * Generates a deterministic, seeded multi-room walkable Interior floorplan for a CampaignMapNode
 * (0 bytes over P2P — derived purely from `overworldSeed` + `node.id`).
 * Includes connected indoor sub-rooms with guaranteed doorways, auto-tiled walls, windows,
 * wooden counters, exit door, loot containers, safehouse facilities, NPCs & enemies.
 */
export function generateInteriorLayout(
  node: CampaignMapNode,
  world: WorldConfig,
  viewerAccountId?: string
): InteriorLayout {
  const basePalette = resolveBiomePalette(world);
  const theme = resolveInteriorTheme(world, node, basePalette);
  const palette: BiomePalette = {
    ...basePalette,
    interiorFloor: theme.floorColor,
    interiorFloorAlt: theme.floorAltColor,
    interiorWall: theme.wallColor,
    interiorAccent: theme.wallAccentColor,
  };
  const shelter = inferNodeShelter(node);
  const isOpenOutdoor =
    shelter === 'outdoor' || shelter === 'camp_shelter' || shelter === 'covered_open';
  const isCave = shelter === 'underground_cave';
  const isPartitionedIndoor = shelter === 'indoor_sealed';
  const width = isOpenOutdoor ? 18 : 16;
  const height = isOpenOutdoor ? 12 : 12;
  const doorLeftX = Math.floor(width / 2) - 1;
  const doorRightX = doorLeftX + 1;
  const seed = hashStr(`${world.overworldSeed ?? 0}:${node.id}:${node.title}`);

  const tiles: InteriorTileKind[][] = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const onBorder = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      if (!onBorder) return 'floor';
      if (y === height - 1 && (x === doorLeftX || x === doorRightX)) return 'door_exit';
      if (isOpenOutdoor) return 'floor';
      if (!isCave && y === 0 && (x === 3 || x === width - 4)) {
        return node.windowsBroken ? 'window_broken' : 'window';
      }
      return 'wall';
    })
  );

  // Build deterministic connected indoor sub-rooms with guaranteed 1-2 tile doorways!
  const subRooms: InteriorSubRoom[] = [];
  const [nameMain, nameNW, nameNE, nameSide] = pickSubRoomNames(node.title, shelter);

  if (isOpenOutdoor) {
    if (shelter === 'covered_open') {
      // Open-sided overhang / underpass with 4 structural support pillars (no indoor Kitchen walls!)
      tiles[2][3] = 'wall';
      tiles[2][width - 4] = 'wall';
      tiles[height - 4][3] = 'wall';
      tiles[height - 4][width - 4] = 'wall';
    }
    subRooms.push({
      id: `${node.id}:open`,
      name:
        shelter === 'camp_shelter'
          ? 'Campgrounds'
          : shelter === 'covered_open'
            ? 'Sheltered Bay'
            : 'Open Clearing',
      x: 1,
      y: 1,
      w: width - 2,
      h: height - 2,
    });
  } else if (isCave) {
    // Organic cave rock ribs dividing Main Cavern, North Grotto, and Side Tunnel
    const splitY = 5;
    const splitX = 7 + (seed % 3);
    for (let x = 1; x < width - 1; x += 1) {
      if (x !== 3 && x !== 4 && x !== width - 4 && x !== width - 3) {
        tiles[splitY][x] = 'wall';
      }
    }
    for (let y = 1; y < splitY; y += 1) {
      if (y !== 3) tiles[y][splitX] = 'wall';
    }
    subRooms.push(
      { id: `${node.id}:r0`, name: nameMain, x: 1, y: splitY + 1, w: width - 2, h: height - splitY - 2 },
      { id: `${node.id}:r1`, name: nameNW, x: 1, y: 1, w: splitX - 1, h: splitY - 1 },
      { id: `${node.id}:r2`, name: nameNE, x: splitX + 1, y: 1, w: width - splitX - 2, h: splitY - 1 }
    );
  } else if (isPartitionedIndoor) {
    // Architectural 3- or 4-room building floorplan:
    // South Entry Hall spanning entrance + 2 North Rooms (NW & NE) + optional East/West Side Room
    const splitY = 5 + (seed % 2); // y = 5 or 6
    const splitX = 6 + ((seed >>> 3) % 4); // x = 6..9
    const hasSideWing = (seed >>> 6) % 2 === 0;
    const sideSplitX = width - 5; // x = 11

    // Horizontal partition separating North wing from South Entry Hall
    const doorNW = Math.max(2, Math.min(splitX - 2, Math.floor(splitX / 2)));
    const doorNE = Math.max(splitX + 2, Math.min(width - 3, Math.floor((splitX + width - 1) / 2)));
    for (let x = 1; x < width - 1; x += 1) {
      if (x === doorNW || x === doorNE) continue; // Guaranteed doorways!
      tiles[splitY][x] = 'wall';
    }

    // Vertical partition separating NW room from NE room (with connecting doorway at y = 2 or 3)
    const upperDoorY = 2 + ((seed >>> 8) % 2);
    for (let y = 1; y < splitY; y += 1) {
      if (y === upperDoorY) continue;
      tiles[y][splitX] = 'wall';
    }

    // Optional East Side Room in the lower half (never blocking main exit doorLeftX/doorRightX)
    if (hasSideWing && sideSplitX > doorRightX + 1) {
      const sideDoorY = splitY + 2;
      for (let y = splitY + 1; y < height - 1; y += 1) {
        if (y === sideDoorY) continue;
        tiles[y][sideSplitX] = 'wall';
      }
      subRooms.push(
        { id: `${node.id}:r0`, name: nameMain, x: 1, y: splitY + 1, w: sideSplitX - 1, h: height - splitY - 2 },
        { id: `${node.id}:r1`, name: nameNW, x: 1, y: 1, w: splitX - 1, h: splitY - 1 },
        { id: `${node.id}:r2`, name: nameNE, x: splitX + 1, y: 1, w: width - splitX - 2, h: splitY - 1 },
        { id: `${node.id}:r3`, name: nameSide, x: sideSplitX + 1, y: splitY + 1, w: width - sideSplitX - 2, h: height - splitY - 2 }
      );
    } else {
      subRooms.push(
        { id: `${node.id}:r0`, name: nameMain, x: 1, y: splitY + 1, w: width - 2, h: height - splitY - 2 },
        { id: `${node.id}:r1`, name: nameNW, x: 1, y: 1, w: splitX - 1, h: splitY - 1 },
        { id: `${node.id}:r2`, name: nameNE, x: splitX + 1, y: 1, w: width - splitX - 2, h: splitY - 1 }
      );
    }

    // Place a thematic wooden counter/table in Entry Hall or Kitchen (strictly away from doorways & exit!)
    const counterY = splitY + 2;
    const counterStartX = 2;
    if (
      counterY < height - 2 &&
      tiles[counterY]?.[counterStartX] === 'floor' &&
      tiles[counterY]?.[counterStartX + 1] === 'floor' &&
      counterStartX + 1 < doorLeftX - 1
    ) {
      tiles[counterY][counterStartX] = 'counter';
      tiles[counterY][counterStartX + 1] = 'counter';
    }
  }

  const entities: SpatialEntityMarker[] = [];
  const used = new Set<string>([
    `${doorLeftX},${height - 2}`,
    `${doorRightX},${height - 2}`,
    `${doorLeftX},${height - 3}`,
    `${doorRightX},${height - 3}`,
  ]);

  const isTileClearForPlacement = (x: number, y: number): boolean => {
    if (x <= 0 || y <= 0 || x >= width - 1 || y >= height - 1) return false;
    if (tiles[y]?.[x] !== 'floor') return false;
    if (used.has(`${x},${y}`)) return false;
    // Never block a 1-tile doorway (horizontal or vertical pinch between 2 walls)
    const wallW = tiles[y]?.[x - 1] === 'wall';
    const wallE = tiles[y]?.[x + 1] === 'wall';
    const wallN = tiles[y - 1]?.[x] === 'wall';
    const wallS = tiles[y + 1]?.[x] === 'wall';
    if ((wallW && wallE) || (wallN && wallS)) return false;
    return true;
  };

  const reserve = (x: number, y: number, preferredRoom?: InteriorSubRoom): { x: number; y: number } => {
    if (isTileClearForPlacement(x, y)) {
      used.add(`${x},${y}`);
      return { x, y };
    }
    if (preferredRoom) {
      for (let ry = preferredRoom.y; ry < preferredRoom.y + preferredRoom.h; ry += 1) {
        for (let rx = preferredRoom.x; rx < preferredRoom.x + preferredRoom.w; rx += 1) {
          if (isTileClearForPlacement(rx, ry)) {
            used.add(`${rx},${ry}`);
            return { x: rx, y: ry };
          }
        }
      }
    }
    for (let ry = 1; ry < height - 1; ry += 1) {
      for (let rx = 1; rx < width - 1; rx += 1) {
        if (isTileClearForPlacement(rx, ry)) {
          used.add(`${rx},${ry}`);
          return { x: rx, y: ry };
        }
      }
    }
    return { x: doorLeftX, y: height - 2 };
  };

  // Exit door marker (step onto it to physically walk back out to the Overworld)
  entities.push({
    id: `exit:${node.id}`,
    kind: 'exit_door',
    x: doorLeftX,
    y: height - 1,
    label: 'Exit to Overworld',
    sublabel: 'Step here to leave',
    glyph: '🚪',
    color: '#38bdf8',
    refId: node.id,
    interactAction: 'exit_overworld',
  });

  // Loot Containers (spots[]) distributed across distinct sub-rooms!
  (node.spots ?? []).slice(0, 6).forEach((sp, i) => {
    const targetRoom = subRooms[(i + 1) % subRooms.length] ?? subRooms[0];
    const anchorX = targetRoom ? targetRoom.x + 1 + (i % Math.max(1, targetRoom.w - 2)) : 2;
    const anchorY = targetRoom ? targetRoom.y + 1 : 2;
    const pos = reserve(anchorX, anchorY, targetRoom);
    entities.push({
      id: `spot:${sp.id}`,
      kind: 'spot',
      x: pos.x,
      y: pos.y,
      label: sp.name,
      sublabel: sp.searched ? 'Searched' : `Unsearched (${sp.category})`,
      glyph: sp.searched ? '📭' : pickSpotGlyph(sp),
      color: sp.searched ? '#71717a' : '#34d399',
      refId: sp.id,
      interactAction: 'search_spot',
      searched: Boolean(sp.searched),
    });
  });

  // Uninspected Room Features (up to 2)
  const uninspectedFeatures = (node.features ?? []).filter((f) => !f.inspected).slice(0, 2);
  uninspectedFeatures.forEach((feat, i) => {
    const targetRoom = subRooms[i % subRooms.length];
    const anchorX = targetRoom ? targetRoom.x + targetRoom.w - 1 : i === 0 ? 2 : width - 3;
    const anchorY = targetRoom ? targetRoom.y + Math.floor(targetRoom.h / 2) : 4;
    const pos = reserve(anchorX, anchorY, targetRoom);
    entities.push({
      id: `feat:${feat.id}`,
      kind: 'feature',
      x: pos.x,
      y: pos.y,
      label: feat.name,
      sublabel: 'Inspect to uncover route/clue',
      glyph: '🔎',
      color: '#fbbf24',
      refId: feat.id,
      interactAction: 'inspect_feature',
    });
  });

  // Fallen Corpses / Remains (spawned on lethal combat victory or survivor death!)
  const roomCorpses = (node.corpses ?? []).filter((c) => !c.disposed);
  roomCorpses.forEach((corpse, i) => {
    const targetRoom = subRooms[i % subRooms.length];
    const anchorX = targetRoom ? targetRoom.x + Math.floor(targetRoom.w / 2) : Math.floor(width / 2);
    const anchorY = targetRoom ? targetRoom.y + Math.floor(targetRoom.h / 2) : Math.floor(height / 2);
    const pos = reserve(anchorX, anchorY, targetRoom);
    const stage = corpse.decayStage ?? 'fresh';
    const stageColor =
      stage === 'rotten' ? '#84cc16' : stage === 'bones' ? '#e2e8f0' : stage === 'stale' ? '#94a3b8' : '#cbd5e1';
    entities.push({
      id: `corpse-${corpse.id}`,
      kind: 'corpse',
      x: pos.x,
      y: pos.y,
      label: corpse.characterName,
      sublabel:
        corpse.loot.length > 0
          ? `${stage} · ${corpse.loot.length} item${corpse.loot.length > 1 ? 's' : ''} · ${corpse.cause}`
          : `${stage} · ${corpse.cause}`,
      glyph: '💀',
      color: stageColor,
      refId: corpse.id,
      interactAction: 'inspect_corpse',
      searched: corpse.loot.length === 0,
    });
  });

  // Present NPCs (non-following NPCs stand at their post in Entry Hall or adjacent room)
  const roomNpcs: CampaignNpc[] = getNpcsInRoom(world.npcs, node.id).filter(
    (n) => n.alive && !n.followingAccountId
  );
  roomNpcs.forEach((npc, i) => {
    const targetRoom = i === 0 ? subRooms[0] : subRooms[i % subRooms.length];
    const anchorX = targetRoom ? targetRoom.x + Math.floor(targetRoom.w / 2) : 6;
    const anchorY = targetRoom ? targetRoom.y + 1 : 2;
    const pos = reserve(anchorX, anchorY, targetRoom);
    const displayName = viewerAccountId ? getNpcDisplayNameForActor(npc, viewerAccountId) : npc.name;
    const isHostileNpc = npc.stance === 'hostile';
    entities.push({
      id: `npc:${npc.id}`,
      kind: isHostileNpc ? 'enemy' : 'npc',
      x: pos.x,
      y: pos.y,
      label: displayName,
      sublabel: isHostileNpc ? `Hostile ${npc.role}` : npc.role,
      glyph: isHostileNpc
        ? '⚔️'
        : npc.role === 'trader'
          ? '🧳'
          : npc.role === 'medic'
            ? '🩺'
            : npc.role === 'guard' || npc.role === 'companion'
              ? '🛡️'
              : '🧑',
      color: isHostileNpc ? '#f43f5e' : '#38bdf8',
      refId: npc.id,
      interactAction: isHostileNpc ? 'engage_enemy' : 'talk_npc',
    });
  });

  // Active Enemies (placed in inner sub-rooms so they don't spawn directly on top of the entry door)
  const enemies: RoomEnemy[] = (node.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);
  enemies.forEach((en, i) => {
    const targetRoom = subRooms[Math.min(subRooms.length - 1, 1 + (i % Math.max(1, subRooms.length - 1)))];
    const anchorX = targetRoom ? targetRoom.x + Math.floor(targetRoom.w / 2) : 5 + i * 2;
    const anchorY = targetRoom ? targetRoom.y + Math.floor(targetRoom.h / 2) : 4;
    const pos = reserve(anchorX, anchorY, targetRoom);
    entities.push({
      id: `enemy:${en.id}`,
      kind: 'enemy',
      x: pos.x,
      y: pos.y,
      label: en.name,
      sublabel: `VIT ${en.vitality}/${en.maxVitality}`,
      glyph: en.icon?.kind === 'emoji' ? en.icon.value : '🧟',
      customSvg: en.icon?.kind === 'svg' ? en.icon.svg : undefined,
      color: '#f43f5e',
      refId: en.id,
      interactAction: 'engage_enemy',
    });
  });

  // Safehouse facilities
  (node.base?.facilities ?? []).slice(0, 3).forEach((fac, i) => {
    const targetRoom = subRooms[0];
    const pos = reserve(doorLeftX - 2 + i * 2, height - 3, targetRoom);
    entities.push({
      id: `fac:${fac.facilityId}`,
      kind: 'facility',
      x: pos.x,
      y: pos.y,
      label: `${fac.facilityId.replace(/_/g, ' ')} Lv${fac.level}`,
      sublabel: 'Safehouse Facility',
      glyph: '🛠️',
      color: '#a78bfa',
      refId: fac.facilityId,
      interactAction: 'use_facility',
    });
  });

  // Apply Host-authoritative live grid coordinates (synced across all multiplayer clients)
  const syncedEntities = node.entityGridPos
    ? entities.map((ent) => {
        const live = node.entityGridPos?.[ent.id];
        if (live && live.x >= 0 && live.x < width && live.y >= 0 && live.y < height) {
          return { ...ent, x: live.x, y: live.y };
        }
        return ent;
      })
    : entities;

  return {
    nodeId: node.id,
    title: node.title,
    width,
    height,
    tiles,
    entities: syncedEntities,
    subRooms,
    wallStyle: theme.wallStyle,
    ...(world.schema?.geography?.interiorTheme?.floorStyle
      ? { floorStyle: world.schema.geography.interiorTheme.floorStyle }
      : {}),
    ...(world.schema?.geography?.interiorTheme?.ambientProps
      ? { ambientProps: world.schema.geography.interiorTheme.ambientProps }
      : {}),
    ...(world.schema?.geography?.interiorTheme?.ambientColor
      ? { ambientColor: world.schema.geography.interiorTheme.ambientColor }
      : {}),
    wallColor: theme.wallColor,
    wallAccentColor: theme.wallAccentColor,
    spawnX: doorLeftX,
    spawnY: height - 2,
    palette,
  };
}

export function isOverworldWalkable(layout: OverworldLayout, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= layout.width || y >= layout.height) return false;
  const tile = layout.tiles[y][x];
  return tile !== 'water' && tile !== 'prop';
}

export function isInteriorWalkable(layout: InteriorLayout, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= layout.width || y >= layout.height) return false;
  const tile = layout.tiles[y][x];
  return tile === 'floor' || tile === 'door_exit';
}

export function findAdjacentInteractables(
  x: number,
  y: number,
  entities: SpatialEntityMarker[],
  maxDist = 1
): SpatialEntityMarker[] {
  return entities
    .map((ent) => ({
      ent,
      dist: Math.abs(ent.x - x) + Math.abs(ent.y - y),
    }))
    .filter((item) => item.dist <= maxDist)
    .sort((a, b) => a.dist - b.dist)
    .map((item) => item.ent);
}

/**
 * Compact ~25-token Spatial Projection for the LLM prompt in `adventure` mode.
 */
export function formatSpatialProjectionForPrompt(
  world: WorldConfig,
  actor: CharacterProfile | undefined
): string | null {
  if (!actor?.spatialPos || !world.campaignMap) return null;
  const pos: SpatialPosition = actor.spatialPos;
  const node = getPlayerNode(world.campaignMap, actor);
  if (!node) return null;

  if (pos.mode === 'overworld') {
    return `  2D Overworld Position: ${actor.name} is walking across the ${resolveBiomePalette(world).label} near "${node.title}" (${pos.x},${pos.y}).`;
  }

  const interior = generateInteriorLayout(node, world, actor.accountId);
  const subRoom = getSubRoomAt(interior, pos.x, pos.y);
  const subRoomPhrase = subRoom ? ` in the ${subRoom.name} of ${node.title}` : ` inside ${node.title}`;
  const nearby = findAdjacentInteractables(pos.x, pos.y, interior.entities, 2)
    .filter((e) => e.kind !== 'exit_door')
    .slice(0, 3)
    .map((e) => `${e.label.toLowerCase()} (${Math.abs(e.x - pos.x) + Math.abs(e.y - pos.y)} tile away)`);
  if (nearby.length === 0) {
    return `  2D Interior Position: ${actor.name} stands${subRoomPhrase}.`;
  }
  return `  2D Interior Position: ${actor.name} stands${subRoomPhrase}, right beside ${nearby.join(', ')}.`;
}
