import {
  isInteriorWalkable,
  type InteriorLayout,
  type SpatialEntityMarker,
} from './spatialWorld';

export type EntityAiRecipe = 'stalker' | 'guard' | 'skittish' | 'companion';

export interface GridCoord {
  x: number;
  y: number;
}

export function resolveEntityAiRecipe(entity: SpatialEntityMarker): EntityAiRecipe {
  const hay = `${entity.label} ${entity.sublabel ?? ''}`.toLowerCase();
  if (entity.kind === 'enemy') {
    if (/(sentry|turret|guard|warden|sentinel|watchman)/.test(hay)) return 'guard';
    return 'stalker';
  }
  if (entity.kind === 'npc') {
    if (entity.sublabel === 'guard') return 'guard';
    if (entity.sublabel === 'companion') return 'companion';
    return 'skittish';
  }
  return 'guard';
}

function manhattan(a: GridCoord, b: GridCoord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * Computes Terminus-style Danger / Aggro Tiles around a hostile entity
 * so players can hover an enemy and see exactly which tiles trigger chase/combat.
 */
export function computeEnemyDangerTiles(
  layout: InteriorLayout,
  enemyPos: GridCoord,
  sightRange: number
): GridCoord[] {
  const tiles: GridCoord[] = [];
  const r = Math.max(1, Math.min(6, Math.round(sightRange)));
  for (let y = Math.max(0, enemyPos.y - r); y <= Math.min(layout.height - 1, enemyPos.y + r); y += 1) {
    for (let x = Math.max(0, enemyPos.x - r); x <= Math.min(layout.width - 1, enemyPos.x + r); x += 1) {
      const d = Math.abs(x - enemyPos.x) + Math.abs(y - enemyPos.y);
      if (d >= 1 && d <= r && isInteriorWalkable(layout, x, y)) {
        tiles.push({ x, y });
      }
    }
  }
  return tiles;
}

/**
 * Pure, deterministic <1ms step for all mobile room entities (enemies & NPCs) on the 2D grid.
 * Respects Sneak stance, darkness/moonlight visibility, and recent noise ripples.
 */
export function stepRoomEntitiesAi(params: {
  layout: InteriorLayout;
  entities: SpatialEntityMarker[];
  currentPositions: Record<string, GridCoord>;
  playerPos: GridCoord;
  playerSneaking: boolean;
  isDarkUnlit: boolean;
  lastNoisePos?: GridCoord | null;
  tickSeed: number;
}): {
  nextPositions: Record<string, GridCoord>;
  chasingEnemyIds: string[];
} {
  const {
    layout,
    entities,
    currentPositions,
    playerPos,
    playerSneaking,
    isDarkUnlit,
    lastNoisePos,
    tickSeed,
  } = params;

  const nextPositions: Record<string, GridCoord> = { ...currentPositions };
  const chasingEnemyIds: string[] = [];

  const occupied = new Set<string>([`${playerPos.x},${playerPos.y}`]);
  for (const ent of entities) {
    const p = nextPositions[ent.id] ?? { x: ent.x, y: ent.y };
    occupied.add(`${p.x},${p.y}`);
  }

  const dirs: GridCoord[] = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ];

  const tryStepToward = (from: GridCoord, target: GridCoord): GridCoord | null => {
    const candidates = dirs
      .map((d) => ({ x: from.x + d.x, y: from.y + d.y }))
      .filter(
        (c) =>
          isInteriorWalkable(layout, c.x, c.y) &&
          !occupied.has(`${c.x},${c.y}`) &&
          manhattan(c, target) < manhattan(from, target)
      )
      .sort((a, b) => manhattan(a, target) - manhattan(b, target));
    return candidates[0] ?? null;
  };

  const tryStepAway = (from: GridCoord, threat: GridCoord): GridCoord | null => {
    const candidates = dirs
      .map((d) => ({ x: from.x + d.x, y: from.y + d.y }))
      .filter(
        (c) =>
          isInteriorWalkable(layout, c.x, c.y) &&
          !occupied.has(`${c.x},${c.y}`) &&
          manhattan(c, threat) > manhattan(from, threat)
      )
      .sort((a, b) => manhattan(b, threat) - manhattan(a, threat));
    return candidates[0] ?? null;
  };

  const activeEnemyPositions = entities
    .filter((e) => e.kind === 'enemy')
    .map((e) => nextPositions[e.id] ?? { x: e.x, y: e.y });

  const sightRange = Math.max(
    1,
    (playerSneaking ? 2 : 5) - (isDarkUnlit ? 2 : 0)
  );

  for (let i = 0; i < entities.length; i += 1) {
    const ent = entities[i];
    if (ent.kind !== 'enemy' && ent.kind !== 'npc') continue;

    const cur = nextPositions[ent.id] ?? { x: ent.x, y: ent.y };
    const recipe = resolveEntityAiRecipe(ent);
    let chosen: GridCoord | null = null;

    if (ent.kind === 'enemy') {
      const distPlayer = manhattan(cur, playerPos);
      if (distPlayer <= 1) {
        chasingEnemyIds.push(ent.id);
        continue;
      }

      if (recipe === 'stalker' && distPlayer <= sightRange) {
        chasingEnemyIds.push(ent.id);
        chosen = tryStepToward(cur, playerPos);
      } else if (recipe === 'guard' && distPlayer <= 2) {
        chasingEnemyIds.push(ent.id);
        chosen = tryStepToward(cur, playerPos);
      } else if (lastNoisePos && manhattan(cur, lastNoisePos) <= 7 && manhattan(cur, lastNoisePos) > 1) {
        chasingEnemyIds.push(ent.id);
        chosen = tryStepToward(cur, lastNoisePos);
      } else if (recipe === 'stalker') {
        // Gentle deterministic patrol 1 tile
        const d = dirs[(tickSeed + i * 3) % dirs.length];
        const cand = { x: cur.x + d.x, y: cur.y + d.y };
        if (isInteriorWalkable(layout, cand.x, cand.y) && !occupied.has(`${cand.x},${cand.y}`)) {
          chosen = cand;
        }
      }
    } else if (ent.kind === 'npc' && recipe === 'skittish') {
      const nearbyThreat = activeEnemyPositions.find((ep) => manhattan(cur, ep) <= 2);
      if (nearbyThreat) {
        chosen = tryStepAway(cur, nearbyThreat);
      }
    }

    if (chosen) {
      occupied.delete(`${cur.x},${cur.y}`);
      occupied.add(`${chosen.x},${chosen.y}`);
      nextPositions[ent.id] = chosen;
    }
  }

  return { nextPositions, chasingEnemyIds };
}
