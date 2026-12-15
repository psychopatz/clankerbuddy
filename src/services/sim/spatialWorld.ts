import type {
  CampaignMapNode,
  CampaignNpc,
  CharacterProfile,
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
  kind: 'landmark' | 'npc' | 'enemy' | 'spot' | 'facility' | 'exit_door' | 'feature';
  x: number;
  y: number;
  label: string;
  sublabel?: string;
  glyph: string;
  /** Optional sanitized custom inline SVG authored by a scenario JSON. */
  customSvg?: string;
  color: string;
  /** Target ID (nodeId, npcId, spotId, featureId, enemyId) */
  refId: string;
  /** Whether the player can interact directly when adjacent or standing on it. */
  interactAction: 'enter_landmark' | 'exit_overworld' | 'talk_npc' | 'search_spot' | 'inspect_feature' | 'engage_enemy' | 'use_facility';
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

export interface InteriorLayout {
  nodeId: string;
  title: string;
  width: number;
  height: number;
  tiles: InteriorTileKind[][];
  entities: SpatialEntityMarker[];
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
 * Generates a zoomed-in 14×10 walkable Interior floorplan for a specific CampaignMapNode
 * containing walls, windows, exit door, loot containers, safehouse facilities, NPCs & enemies.
 */
export function generateInteriorLayout(
  node: CampaignMapNode,
  world: WorldConfig,
  viewerAccountId?: string
): InteriorLayout {
  const palette = resolveBiomePalette(world);
  const shelter = inferNodeShelter(node);
  const isOutdoor = shelter !== 'indoor_sealed';
  const width = isOutdoor ? 18 : 14;
  const height = isOutdoor ? 12 : 10;
  const doorLeftX = Math.floor(width / 2) - 1;
  const doorRightX = doorLeftX + 1;

  const tiles: InteriorTileKind[][] = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const onBorder = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      if (!onBorder) return 'floor';
      if (y === height - 1 && (x === doorLeftX || x === doorRightX)) return 'door_exit';
      if (isOutdoor) return 'floor';
      if (y === 0 && (x === 4 || x === width - 5)) {
        return node.windowsBroken ? 'window_broken' : 'window';
      }
      return 'wall';
    })
  );

  // Add a thematic counter/table obstacle in shops/clinics/houses
  const lowTitle = node.title.toLowerCase();
  if (!isOutdoor && /pawn|shop|store|clinic|pharmacy|tavern|bar|office/.test(lowTitle)) {
    tiles[3][5] = 'counter';
    tiles[3][6] = 'counter';
    tiles[3][7] = 'counter';
  }

  const entities: SpatialEntityMarker[] = [];
  const used = new Set<string>([
    `${doorLeftX},${height - 2}`,
    `${doorRightX},${height - 2}`,
    `${doorLeftX},${height - 3}`,
    `${doorRightX},${height - 3}`,
  ]);

  const reserve = (x: number, y: number): { x: number; y: number } => {
    const key = `${x},${y}`;
    if (!used.has(key) && tiles[y]?.[x] === 'floor') {
      used.add(key);
      return { x, y };
    }
    for (let ry = 2; ry < height - 2; ry += 1) {
      for (let rx = 2; rx < width - 2; rx += 1) {
        const k = `${rx},${ry}`;
        if (!used.has(k) && tiles[ry][rx] === 'floor') {
          used.add(k);
          return { x: rx, y: ry };
        }
      }
    }
    return { x: 2, y: 2 };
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

  // Loot Containers (spots[])
  const spotAnchors = [
    { x: 2, y: 2 },
    { x: 11, y: 2 },
    { x: 2, y: 6 },
    { x: 11, y: 6 },
  ];
  (node.spots ?? []).slice(0, 4).forEach((sp, i) => {
    const anchor = spotAnchors[i] ?? { x: 3 + i * 2, y: 2 };
    const pos = reserve(anchor.x, anchor.y);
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
    const pos = reserve(i === 0 ? 1 : width - 2, 4);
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

  // Present NPCs (non-following NPCs stand at their post; followers trail the player!)
  const roomNpcs: CampaignNpc[] = getNpcsInRoom(world.npcs, node.id).filter(
    (n) => n.alive && !n.followingAccountId
  );
  roomNpcs.forEach((npc, i) => {
    const pos = reserve(i === 0 ? 6 : 9, 2);
    const displayName = viewerAccountId ? getNpcDisplayNameForActor(npc, viewerAccountId) : npc.name;
    entities.push({
      id: `npc:${npc.id}`,
      kind: 'npc',
      x: pos.x,
      y: pos.y,
      label: displayName,
      sublabel: npc.role,
      glyph:
        npc.role === 'trader'
          ? '🧳'
          : npc.role === 'medic'
            ? '🩺'
            : npc.role === 'guard' || npc.role === 'companion'
              ? '🛡️'
              : '🧑',
      color: '#38bdf8',
      refId: npc.id,
      interactAction: 'talk_npc',
    });
  });

  // Active Enemies
  const enemies: RoomEnemy[] = (node.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);
  enemies.forEach((en, i) => {
    const pos = reserve(4 + i * 3, 5);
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
    const pos = reserve(4 + i * 2, 7);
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
  if (world.gameMode !== 'adventure' || !actor?.spatialPos || !world.campaignMap) return null;
  const pos: SpatialPosition = actor.spatialPos;
  const node = getPlayerNode(world.campaignMap, actor);
  if (!node) return null;

  if (pos.mode === 'overworld') {
    return `  2D Overworld Position: ${actor.name} is walking across the ${resolveBiomePalette(world).label} near "${node.title}" (${pos.x},${pos.y}).`;
  }

  const interior = generateInteriorLayout(node, world, actor.accountId);
  const nearby = findAdjacentInteractables(pos.x, pos.y, interior.entities, 2)
    .filter((e) => e.kind !== 'exit_door')
    .slice(0, 3)
    .map((e) => `${e.label.toLowerCase()} (${Math.abs(e.x - pos.x) + Math.abs(e.y - pos.y)} tile away)`);
  if (nearby.length === 0) {
    return `  2D Interior Position: ${actor.name} stands in the middle of ${node.title.toLowerCase()}.`;
  }
  return `  2D Interior Position: ${actor.name} stands right beside ${nearby.join(', ')}.`;
}
