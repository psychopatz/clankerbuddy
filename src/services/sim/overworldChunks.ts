import type {
  CampaignMapNode,
  OverworldEntity,
  WorldBorderConfig,
  WorldBorderKind,
  WorldConfig,
} from '../../types/rpg';
import { inferNodeShelter } from './worldGraph';

export const OVERWORLD_CHUNK_SIZE = 16;
export const FOG_CELL_SIZE = 4; // 4x4 grid per 16x16 chunk = 16 bits (0..65535)
const MAX_CACHED_CHUNKS = 36;
const MAX_OVERWORLD_ENTITIES = 12;

export type ChunkTileKind = 'ground' | 'road' | 'water' | 'prop' | 'landmark' | 'border';

export interface OverworldChunkTile {
  kind: ChunkTileKind;
  walkable: boolean;
  variant: number; // 0..3 subtle visual variation
  landmarkNodeId?: string;
}

export interface OverworldChunk {
  cx: number;
  cy: number;
  key: string;
  tiles: OverworldChunkTile[]; // length = 256 (y * 16 + x)
}

export interface OverworldLandmarkAnchor {
  nodeId: string;
  x: number;
  y: number;
  title: string;
  unexploredLabel: string;
  kind: CampaignMapNode['kind'];
  cleared: boolean;
  visited: boolean;
  nextNodeIds: string[];
}

const UNEXPLORED_SILHOUETTES = {
  underground_cave: [
    'Mossy Cave Mouth',
    'Dark Tunnel Entry',
    'Echoing Mineshaft',
    'Sunken Stone Steps',
  ],
  camp_shelter: [
    'Smoldering Campfire',
    'Tattered Tent Ring',
    'Hilltop Lean-To',
    'Charred Bivouac',
  ],
  covered_open: [
    'Collapsed Overpass',
    'Rusted Canopy',
    'Dim Bus Shelter',
    'Dripping Portico',
  ],
  outdoor: [
    'Wrecked Convoy',
    'Overgrown Clearing',
    'Foggy Crossroads',
    'Crumbling Bridge',
  ],
  indoor_sealed: [
    'Boarded-Up Shack',
    'Flickering Storefront',
    'Quiet Watchtower',
    'Tilted Barn Roof',
    'Darkened Clinic',
    'Rusted Warehouse',
  ],
} as const;

export function getAtmosphericUnexploredLabel(node: CampaignMapNode, seed: number): string {
  if (node.unexploredHint && node.unexploredHint.trim()) {
    return node.unexploredHint.trim().slice(0, 28);
  }
  const shelter = inferNodeShelter(node);
  const pool = UNEXPLORED_SILHOUETTES[shelter] ?? UNEXPLORED_SILHOUETTES.indoor_sealed;
  const idx = Math.abs(hashString32(`${seed}:${node.id}:${node.layer}:${node.lane}`)) % pool.length;
  return pool[idx];
}

export interface ResolvedWorldBorder extends Required<WorldBorderConfig> {
  tileColor: string;
  accentColor: string;
}

/** Deterministic 32-bit FNV-1a string hash. */
export function hashString32(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic integer coordinate hash -> [0, 1). */
export function hashCoords(seed: number, x: number, y: number, salt = 0): number {
  let h = (seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** Smooth 2D value noise in [0, 1] for organic coastlines, mountain rings, and terrain patches. */
export function valueNoise2D(seed: number, x: number, y: number, scale = 8, salt = 0): number {
  const sx = x / scale;
  const sy = y / scale;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const n00 = hashCoords(seed, x0, y0, salt);
  const n10 = hashCoords(seed, x0 + 1, y0, salt);
  const n01 = hashCoords(seed, x0, y0 + 1, salt);
  const n11 = hashCoords(seed, x0 + 1, y0 + 1, salt);

  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

export function deriveOverworldSeed(world: Pick<WorldConfig, 'overworldSeed' | 'title' | 'setting' | 'location'>): number {
  if (typeof world.overworldSeed === 'number' && Number.isFinite(world.overworldSeed)) {
    return world.overworldSeed >>> 0;
  }
  return hashString32(`${world.title}|${world.location}|${world.setting.slice(0, 80)}`);
}

export function worldToChunkCoord(w: number): number {
  return Math.floor(w / OVERWORLD_CHUNK_SIZE);
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export function resolveWorldBorder(world: WorldConfig): ResolvedWorldBorder {
  const authored = world.schema?.geography?.worldBorder;
  const blob = `${world.title} ${world.setting} ${world.schema?.geography?.regionAnchor ?? ''}`.toLowerCase();

  let kind: WorldBorderKind = authored?.kind ?? 'mountain_ring';
  if (!authored?.kind) {
    if (/island|archipelago|coast|bay|harbor|sea|ocean|reef/.test(blob)) {
      kind = 'ocean_island';
    } else if (/quarantine|outbreak|city|metro|urban|district|sector|bunker|wall/.test(blob)) {
      kind = 'quarantine_wall';
    } else if (/canyon|mesa|desert|chasm|gorge|ravine/.test(blob)) {
      kind = 'canyon_chasm';
    } else if (/wasteland|radiation|nuclear|toxic|ash|fallout/.test(blob)) {
      kind = 'wasteland_storm';
    } else if (/forest|woods|jungle|swamp|marsh/.test(blob)) {
      kind = 'dense_wilderness';
    }
  }

  const defaults: Record<
    WorldBorderKind,
    { label: string; reason: string; tileColor: string; accentColor: string }
  > = {
    ocean_island: {
      label: 'Deep Coastal Waters',
      reason: 'Churning deep water blocks further travel without a vessel.',
      tileColor: '#0c2742',
      accentColor: '#38bdf8',
    },
    mountain_ring: {
      label: 'Impassable Alpine Peaks',
      reason: 'Sheer cliff faces and jagged peaks seal off the valley.',
      tileColor: '#27272a',
      accentColor: '#a1a1aa',
    },
    quarantine_wall: {
      label: 'Containment Perimeter Wall',
      reason: 'Reinforced concrete barricades and razor wire seal the zone.',
      tileColor: '#292524',
      accentColor: '#f59e0b',
    },
    canyon_chasm: {
      label: 'Bottomless Gorge',
      reason: 'A sheer, uncrossable chasm cuts off the frontier.',
      tileColor: '#1c1412',
      accentColor: '#fb923c',
    },
    wasteland_storm: {
      label: 'Lethal Ash & Radiation Front',
      reason: 'Blinding toxic squalls make crossing past this perimeter suicidal.',
      tileColor: '#2e1d11',
      accentColor: '#eab308',
    },
    dense_wilderness: {
      label: 'Impenetrable Ancient Thicket',
      reason: 'Tangled, sunless undergrowth forms an impassable wall.',
      tileColor: '#0a2216',
      accentColor: '#34d399',
    },
  };

  const d = defaults[kind];
  return {
    kind,
    label: authored?.label?.trim() || d.label,
    radiusChunks: Math.max(1, Math.min(4, Math.round(authored?.radiusChunks ?? 2))),
    impassableReason: authored?.impassableReason?.trim() || d.reason,
    tileColor: d.tileColor,
    accentColor: d.accentColor,
  };
}

/**
 * Checks whether a global Overworld tile `(wx, wy)` is inside the organically shaped natural border.
 */
export function isInsideWorldBorder(
  seed: number,
  wx: number,
  wy: number,
  border: ResolvedWorldBorder
): boolean {
  const baseRadius = border.radiusChunks * OVERWORLD_CHUNK_SIZE - 4;
  // Smooth organic edge wobble (+/- 5 tiles) so islands & valleys look natural
  const wobble = (valueNoise2D(seed, wx, wy, 12, 77) - 0.5) * 10;
  const dist = Math.hypot(wx, wy);
  return dist <= baseRadius + wobble;
}

/**
 * Deterministically anchors every CampaignMapNode onto well-spaced global Overworld coordinates
 * inside the playable region (start node at `(0, 0)`, subsequent layers fanning outward).
 */
export function getWorldLandmarkAnchors(world: WorldConfig): OverworldLandmarkAnchor[] {
  const nodes = world.campaignMap?.nodes ?? [];
  if (nodes.length === 0) return [];
  const seed = deriveOverworldSeed(world);
  const border = resolveWorldBorder(world);
  const maxSafeRadius = Math.max(10, border.radiusChunks * OVERWORLD_CHUNK_SIZE - 9);
  const maxLayer = Math.max(1, nodes.reduce((m, n) => Math.max(m, n.layer), 0));

  const occupied = new Set<string>();
  const anchors: OverworldLandmarkAnchor[] = [];

  for (const node of nodes) {
    let x = 0;
    let y = 0;
    if (node.layer === 0 && node.kind === 'start') {
      x = 0;
      y = 0;
    } else {
      const layerFraction = Math.min(1, node.layer / maxLayer);
      const ringRadius = Math.max(7, Math.round(layerFraction * maxSafeRadius * 0.88));
      const laneOffset = (node.lane - 1) * 0.72; // -0.72, 0, +0.72 rad spread
      const jitterAngle = (hashCoords(seed, node.layer, node.lane, 19) - 0.5) * 0.45;
      const baseAngle = (node.layer * 1.15 + laneOffset + jitterAngle) % (Math.PI * 2);
      x = Math.round(Math.cos(baseAngle) * ringRadius);
      y = Math.round(Math.sin(baseAngle) * ringRadius);
    }

    // Ensure no two landmarks collide or sit outside the border
    let guard = 0;
    while ((occupied.has(`${x},${y}`) || !isInsideWorldBorder(seed, x, y, border)) && guard < 16) {
      x = Math.round(x * 0.85) + (guard % 2 === 0 ? 1 : -1);
      y = Math.round(y * 0.85);
      guard += 1;
    }
    occupied.add(`${x},${y}`);

    anchors.push({
      nodeId: node.id,
      x,
      y,
      title: node.title,
      unexploredLabel: getAtmosphericUnexploredLabel(node, seed),
      kind: node.kind,
      cleared: node.cleared,
      visited: node.visited,
      nextNodeIds: node.nextNodeIds,
    });
  }

  return anchors;
}

// LRU Chunk Cache shared across stage and MapModal
const chunkCache = new Map<string, OverworldChunk>();

function buildRoadSetForAnchors(anchors: OverworldLandmarkAnchor[]): Set<string> {
  const roads = new Set<string>();
  const byId = new Map(anchors.map((a) => [a.nodeId, a]));
  for (const a of anchors) {
    for (const nextId of a.nextNodeIds) {
      const b = byId.get(nextId);
      if (!b) continue;
      // Clean L-shaped road connecting landmark a -> b
      let cx = a.x;
      let cy = a.y;
      const stepX = b.x >= cx ? 1 : -1;
      while (cx !== b.x) {
        roads.add(`${cx},${cy}`);
        cx += stepX;
      }
      const stepY = b.y >= cy ? 1 : -1;
      while (cy !== b.y) {
        roads.add(`${cx},${cy}`);
        cy += stepY;
      }
      roads.add(`${b.x},${b.y}`);
    }
  }
  return roads;
}

export function generateOverworldChunk(
  world: WorldConfig,
  cx: number,
  cy: number,
  precomputedAnchors?: OverworldLandmarkAnchor[],
  precomputedRoads?: Set<string>
): OverworldChunk {
  const seed = deriveOverworldSeed(world);
  const border = resolveWorldBorder(world);
  const anchors = precomputedAnchors ?? getWorldLandmarkAnchors(world);
  const cacheId = `${seed}:${border.kind}:${border.radiusChunks}:${anchors.length}:${cx},${cy}`;
  const cached = chunkCache.get(cacheId);
  if (cached) {
    // Refresh LRU position
    chunkCache.delete(cacheId);
    chunkCache.set(cacheId, cached);
    return cached;
  }

  const roads = precomputedRoads ?? buildRoadSetForAnchors(anchors);
  const anchorByCoord = new Map(anchors.map((a) => [`${a.x},${a.y}`, a]));
  const tiles: OverworldChunkTile[] = new Array(OVERWORLD_CHUNK_SIZE * OVERWORLD_CHUNK_SIZE);

  const baseWx = cx * OVERWORLD_CHUNK_SIZE;
  const baseWy = cy * OVERWORLD_CHUNK_SIZE;

  for (let ly = 0; ly < OVERWORLD_CHUNK_SIZE; ly += 1) {
    for (let lx = 0; lx < OVERWORLD_CHUNK_SIZE; lx += 1) {
      const wx = baseWx + lx;
      const wy = baseWy + ly;
      const idx = ly * OVERWORLD_CHUNK_SIZE + lx;
      const coordKey = `${wx},${wy}`;
      const variant = Math.floor(hashCoords(seed, wx, wy, 5) * 4);

      const anchor = anchorByCoord.get(coordKey);
      if (anchor) {
        tiles[idx] = { kind: 'landmark', walkable: true, variant, landmarkNodeId: anchor.nodeId };
        continue;
      }

      if (!isInsideWorldBorder(seed, wx, wy, border)) {
        tiles[idx] = { kind: 'border', walkable: false, variant };
        continue;
      }

      if (roads.has(coordKey)) {
        tiles[idx] = { kind: 'road', walkable: true, variant };
        continue;
      }

      // Check organic water streams / ponds (never blocking roads or landmarks)
      const waterNoise = valueNoise2D(seed, wx, wy, 9, 31);
      if (waterNoise > 0.83) {
        tiles[idx] = { kind: 'water', walkable: false, variant };
        continue;
      }

      // Trees / rocks / rubble props (keep 1-tile clearance around landmarks)
      const nearLandmark = anchors.some(
        (a) => Math.abs(a.x - wx) <= 1 && Math.abs(a.y - wy) <= 1
      );
      const propNoise = hashCoords(seed, wx, wy, 13);
      if (!nearLandmark && propNoise > 0.89) {
        tiles[idx] = { kind: 'prop', walkable: false, variant };
        continue;
      }

      tiles[idx] = { kind: 'ground', walkable: true, variant };
    }
  }

  const chunk: OverworldChunk = { cx, cy, key: chunkKey(cx, cy), tiles };
  chunkCache.set(cacheId, chunk);
  if (chunkCache.size > MAX_CACHED_CHUNKS) {
    const oldest = chunkCache.keys().next().value;
    if (oldest) chunkCache.delete(oldest);
  }
  return chunk;
}

export function getOverworldTileAt(
  world: WorldConfig,
  wx: number,
  wy: number,
  precomputedAnchors?: OverworldLandmarkAnchor[],
  precomputedRoads?: Set<string>
): OverworldChunkTile {
  const cx = worldToChunkCoord(wx);
  const cy = worldToChunkCoord(wy);
  const chunk = generateOverworldChunk(world, cx, cy, precomputedAnchors, precomputedRoads);
  const lx = ((wx % OVERWORLD_CHUNK_SIZE) + OVERWORLD_CHUNK_SIZE) % OVERWORLD_CHUNK_SIZE;
  const ly = ((wy % OVERWORLD_CHUNK_SIZE) + OVERWORLD_CHUNK_SIZE) % OVERWORLD_CHUNK_SIZE;
  return chunk.tiles[ly * OVERWORLD_CHUNK_SIZE + lx];
}

// ---------------------------------------------------------------------------
// Ultra-Compact Shared Party Fog of War (16 bits per 16x16 chunk!)
// ---------------------------------------------------------------------------

function fogBitIndex(wx: number, wy: number): { key: string; bit: number } {
  const cx = worldToChunkCoord(wx);
  const cy = worldToChunkCoord(wy);
  const lx = ((wx % OVERWORLD_CHUNK_SIZE) + OVERWORLD_CHUNK_SIZE) % OVERWORLD_CHUNK_SIZE;
  const ly = ((wy % OVERWORLD_CHUNK_SIZE) + OVERWORLD_CHUNK_SIZE) % OVERWORLD_CHUNK_SIZE;
  const cellX = Math.floor(lx / FOG_CELL_SIZE);
  const cellY = Math.floor(ly / FOG_CELL_SIZE);
  return { key: chunkKey(cx, cy), bit: cellY * 4 + cellX };
}

export function isTileFogRevealed(
  fog: Record<string, number> | undefined,
  wx: number,
  wy: number
): boolean {
  if (!fog) return false;
  const { key, bit } = fogBitIndex(wx, wy);
  const mask = fog[key] ?? 0;
  return (mask & (1 << bit)) !== 0;
}

export function revealFogRadius(
  fog: Record<string, number> | undefined,
  centerX: number,
  centerY: number,
  radiusTiles = 5
): { nextFog: Record<string, number>; newlyRevealedChunks: string[]; changed: boolean } {
  const nextFog: Record<string, number> = { ...(fog ?? {}) };
  const newlyRevealedChunks: string[] = [];
  let changed = false;

  const r = Math.max(2, Math.min(10, Math.round(radiusTiles)));
  for (let dy = -r; dy <= r; dy += 2) {
    for (let dx = -r; dx <= r; dx += 2) {
      if (dx * dx + dy * dy > r * r) continue;
      const { key, bit } = fogBitIndex(centerX + dx, centerY + dy);
      const prev = nextFog[key] ?? 0;
      const updated = prev | (1 << bit);
      if (updated !== prev) {
        if (prev === 0) newlyRevealedChunks.push(key);
        nextFog[key] = updated;
        changed = true;
      }
    }
  }

  return { nextFog, newlyRevealedChunks, changed };
}

export function mergePartyFog(
  base: Record<string, number> | undefined,
  incoming: Record<string, number> | undefined
): Record<string, number> {
  const out: Record<string, number> = { ...(base ?? {}) };
  if (!incoming) return out;
  for (const [k, mask] of Object.entries(incoming)) {
    if (typeof mask === 'number' && Number.isFinite(mask)) {
      out[k] = (out[k] ?? 0) | (mask & 0xffff);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Persistent, Synced, Ultra-Light Overworld Roaming Entities
// ---------------------------------------------------------------------------

export function maybeSpawnChunkEntities(
  world: WorldConfig,
  targetChunkKey: string,
  existing: OverworldEntity[]
): OverworldEntity[] {
  const alive = existing.filter((e) => !e.defeated && e.hp > 0);
  if (alive.length >= MAX_OVERWORLD_ENTITIES) return existing;
  if (existing.some((e) => e.spawnChunk === targetChunkKey)) return existing;

  const [cxStr, cyStr] = targetChunkKey.split(',');
  const cx = Number(cxStr);
  const cy = Number(cyStr);
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return existing;

  const seed = deriveOverworldSeed(world);
  // Don't drop a hostile directly on top of the starting origin chunk (0,0) on turn 1
  const roll = hashCoords(seed, cx, cy, 91);
  if (cx === 0 && cy === 0) return existing;
  if (roll < 0.42) return existing; // ~58% of explored chunks host a persistent roaming encounter

  const chunk = generateOverworldChunk(world, cx, cy);
  const baseWx = cx * OVERWORLD_CHUNK_SIZE;
  const baseWy = cy * OVERWORLD_CHUNK_SIZE;

  // Find a deterministic walkable ground/road tile inside this chunk
  let spawnX: number | null = null;
  let spawnY: number | null = null;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const lx = Math.floor(hashCoords(seed, cx * 31 + attempt, cy, 103) * OVERWORLD_CHUNK_SIZE);
    const ly = Math.floor(hashCoords(seed, cx, cy * 31 + attempt, 107) * OVERWORLD_CHUNK_SIZE);
    const tile = chunk.tiles[ly * OVERWORLD_CHUNK_SIZE + lx];
    if (tile && tile.walkable && tile.kind !== 'landmark') {
      spawnX = baseWx + lx;
      spawnY = baseWy + ly;
      break;
    }
  }
  if (spawnX === null || spawnY === null) return existing;

  const inhabitants = world.schema?.inhabitants ?? [];
  const hostiles = inhabitants.filter((i) => i.faction === 'enemy');
  const friendlies = inhabitants.filter((i) => i.faction !== 'enemy');
  const isHostile = roll >= 0.62;

  let entity: OverworldEntity;
  if (isHostile) {
    const pick =
      hostiles.length > 0
        ? hostiles[Math.floor(hashCoords(seed, cx, cy, 113) * hostiles.length)]
        : null;
    entity = {
      id: `ow-ent-${cx}-${cy}`,
      kind: 'hostile',
      name: pick?.name || 'Roaming Stalkers',
      role: pick?.role || 'Hostile Patrol',
      x: spawnX,
      y: spawnY,
      hp: 3,
      maxHp: 3,
      behavior: roll > 0.82 ? 'stalker' : 'patrol',
      homeX: spawnX,
      homeY: spawnY,
      spawnChunk: targetChunkKey,
      accent: '#f43f5e',
    };
  } else {
    const pick =
      friendlies.length > 0
        ? friendlies[Math.floor(hashCoords(seed, cx, cy, 127) * friendlies.length)]
        : null;
    const isTrader = pick?.role?.toLowerCase().includes('trader') || roll < 0.52;
    const schemaPool = world.schema?.geography?.npcNamePool ?? [];
    const fallbackNames = [
      'Caleb Brooks',
      'Nadia Reyes',
      'Sora Lin',
      'Tomasz Kowalski',
      'Hector Ruiz',
      'Maya Okafor',
      'Devon Mercer',
      'Kira Solis',
    ];
    const activePool = schemaPool.length > 0 ? schemaPool : fallbackNames;
    const generatedName =
      activePool[Math.floor(hashCoords(seed, cx, cy, 211) * activePool.length)] ||
      activePool[0];
    entity = {
      id: `ow-ent-${cx}-${cy}`,
      kind: isTrader ? 'trader' : 'survivor',
      name: pick?.name || generatedName,
      role: pick?.role || (isTrader ? 'Trader' : 'Scout'),
      x: spawnX,
      y: spawnY,
      hp: 4,
      maxHp: 4,
      behavior: 'wander',
      homeX: spawnX,
      homeY: spawnY,
      spawnChunk: targetChunkKey,
      accent: isTrader ? '#f59e0b' : '#38bdf8',
    };
  }

  return [...existing, entity];
}

export function tickOverworldEntities(
  world: WorldConfig,
  overworldPlayers: { accountId: string; x: number; y: number }[]
): {
  nextEntities: OverworldEntity[];
  engagedHostile?: { entity: OverworldEntity; targetAccountId: string };
} {
  const entities = world.overworldEntities ?? [];
  if (entities.length === 0) return { nextEntities: entities };

  const seed = deriveOverworldSeed(world);
  const tickSalt = (world.clock?.totalMinutes ?? 0) + 1;
  const anchors = getWorldLandmarkAnchors(world);
  const roads = buildRoadSetForAnchors(anchors);
  let engagedHostile: { entity: OverworldEntity; targetAccountId: string } | undefined;

  const nextEntities = entities.map((ent, idx) => {
    if (ent.defeated || ent.hp <= 0) return ent;
    if (ent.behavior === 'camp') return ent;

    // Find closest player on the Overworld within aggro/interest range
    let nearestPlayer: { accountId: string; x: number; y: number; dist: number } | null = null;
    for (const p of overworldPlayers) {
      const dist = Math.abs(p.x - ent.x) + Math.abs(p.y - ent.y);
      if (!nearestPlayer || dist < nearestPlayer.dist) {
        nearestPlayer = { ...p, dist };
      }
    }

    let dx = 0;
    let dy = 0;
    if (ent.kind === 'hostile' && nearestPlayer && nearestPlayer.dist <= (ent.behavior === 'stalker' ? 7 : 4)) {
      if (Math.abs(nearestPlayer.x - ent.x) >= Math.abs(nearestPlayer.y - ent.y)) {
        dx = nearestPlayer.x > ent.x ? 1 : nearestPlayer.x < ent.x ? -1 : 0;
      } else {
        dy = nearestPlayer.y > ent.y ? 1 : nearestPlayer.y < ent.y ? -1 : 0;
      }
    } else {
      const dirRoll = hashCoords(seed, ent.x + idx, ent.y + tickSalt, 149);
      if (dirRoll < 0.2) dx = 1;
      else if (dirRoll < 0.4) dx = -1;
      else if (dirRoll < 0.6) dy = 1;
      else if (dirRoll < 0.8) dy = -1;
      // Keep wandering entities within 5 tiles of home
      if (Math.abs(ent.x + dx - ent.homeX) > 5) dx = ent.homeX > ent.x ? 1 : -1;
      if (Math.abs(ent.y + dy - ent.homeY) > 5) dy = ent.homeY > ent.y ? 1 : -1;
    }

    const nx = ent.x + dx;
    const ny = ent.y + dy;
    const tile = getOverworldTileAt(world, nx, ny, anchors, roads);
    const moved =
      tile.walkable && tile.kind !== 'landmark'
        ? { ...ent, x: nx, y: ny }
        : ent;

    if (
      !engagedHostile &&
      moved.kind === 'hostile' &&
      nearestPlayer &&
      Math.abs(moved.x - nearestPlayer.x) + Math.abs(moved.y - nearestPlayer.y) <= 1
    ) {
      engagedHostile = { entity: moved, targetAccountId: nearestPlayer.accountId };
    }

    return moved;
  });

  return { nextEntities, engagedHostile };
}

export function computeOverworldDangerTiles(
  entity: OverworldEntity,
  world: WorldConfig
): { x: number; y: number }[] {
  if (entity.kind !== 'hostile' || entity.defeated) return [];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const out: { x: number; y: number }[] = [];
  for (const [dx, dy] of dirs) {
    const nx = entity.x + dx;
    const ny = entity.y + dy;
    const tile = getOverworldTileAt(world, nx, ny);
    if (tile.walkable) out.push({ x: nx, y: ny });
  }
  return out;
}
