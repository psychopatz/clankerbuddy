import { describe, expect, it } from 'vitest';
import type { WorldConfig } from '../../types/rpg';
import { buildProceduralCampaignMap } from '../rpg/campaignMap';
import {
  generateOverworldChunk,
  getOverworldTileAt,
  getWorldLandmarkAnchors,
  isInsideWorldBorder,
  isTileFogRevealed,
  maybeSpawnChunkEntities,
  mergePartyFog,
  resolveWorldBorder,
  revealFogRadius,
  tickOverworldEntities,
} from './overworldChunks';
import { ensureBodyState, inflictWound } from './body';
import { createInitialClock } from './clock';
import { advanceSimulationTime } from './simTick';
import { ensureWorldSchema } from './worldSchema';
import { inferNodeShelter, resolvePlayerEffectiveShelter } from './worldGraph';

function makeSeededWorld(borderKind?: 'ocean_island' | 'mountain_ring' | 'quarantine_wall'): WorldConfig {
  const map = buildProceduralCampaignMap({
    title: 'Blackwater Island',
    setting: 'A quarantined island off the coast with foggy roads and bunkers.',
    location: 'Harbor Safehouse',
    sceneThreat: 'Infected',
    memoryNotes: '',
  });
  return {
    title: 'Blackwater Island',
    setting: 'A quarantined island off the coast with foggy roads and bunkers.',
    location: 'Harbor Safehouse',
    sceneThreat: 'Infected',
    openingScene: 'Sirens wail.',
    gmInstructions: 'Be grounded.',
    memoryNotes: '',
    gameMode: 'adventure',
    dicePreset: '2d6',
    triggerMode: 'all_acted',
    turnTimerSec: 0,
    maxTurnChars: 350,
    roomLocked: false,
    overworldSeed: 424242,
    campaignMap: map,
    schema: ensureWorldSchema({
      geography: {
        regionAnchor: 'Blackwater Island',
        allowedPlaceTypes: ['Harbor', 'Bunker', 'Woods'],
        forbiddenMotifs: [],
        mapRoomCount: 7,
        mapMode: 'sandbox',
        ...(borderKind
          ? {
              worldBorder: {
                kind: borderKind,
                label: 'Blackwater Reef',
                radiusChunks: 2,
              },
            }
          : {}),
      },
    }),
  };
}

describe('Seeded Chunked Overworld, Natural Borders, Fog of War & Persistent Roaming Entities', () => {
  it('generates 100% deterministic chunks across independent clients from worldSeed alone', () => {
    const clientA = makeSeededWorld('ocean_island');
    const clientB = makeSeededWorld('ocean_island');

    const chunkA = generateOverworldChunk(clientA, 0, 0);
    const chunkB = generateOverworldChunk(clientB, 0, 0);
    expect(chunkA.tiles).toEqual(chunkB.tiles);

    const anchorsA = getWorldLandmarkAnchors(clientA);
    const anchorsB = getWorldLandmarkAnchors(clientB);
    expect(anchorsA).toEqual(anchorsB);
    expect(anchorsA[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('enforces organic impassable natural world borders beyond radiusChunks', () => {
    const world = makeSeededWorld('ocean_island');
    const border = resolveWorldBorder(world);
    expect(border.kind).toBe('ocean_island');
    expect(isInsideWorldBorder(424242, 0, 0, border)).toBe(true);
    expect(isInsideWorldBorder(424242, 48, 48, border)).toBe(false);

    const outerTile = getOverworldTileAt(world, 48, 48);
    expect(outerTile.kind).toBe('border');
    expect(outerTile.walkable).toBe(false);
  });

  it('tracks shared party Fog of War in compact 16-bit chunk bitmasks and merges cleanly via bitwise OR', () => {
    const r1 = revealFogRadius({}, 0, 0, 5);
    expect(r1.changed).toBe(true);
    expect(isTileFogRevealed(r1.nextFog, 0, 0)).toBe(true);
    expect(isTileFogRevealed(r1.nextFog, 24, 24)).toBe(false);

    const r2 = revealFogRadius({}, 20, -12, 4);
    const merged = mergePartyFog(r1.nextFog, r2.nextFog);
    expect(isTileFogRevealed(merged, 0, 0)).toBe(true);
    expect(isTileFogRevealed(merged, 20, -12)).toBe(true);
  });

  it('spawns persistent roaming Overworld entities lazily and ticks them toward nearby players', () => {
    const world = makeSeededWorld('quarantine_wall');
    let entities = world.overworldEntities ?? [];
    for (const key of ['1,0', '-1,0', '0,1', '0,-1', '1,1', '-1,-1']) {
      entities = maybeSpawnChunkEntities(world, key, entities);
    }
    expect(entities.length).toBeGreaterThan(0);

    // Re-running on same chunks never duplicates spawns
    const beforeLen = entities.length;
    entities = maybeSpawnChunkEntities(world, entities[0].spawnChunk, entities);
    expect(entities.length).toBe(beforeLen);

    // Stalking hostile moves closer on discrete world tick
    const hostile = entities.find((e) => e.kind === 'hostile') ?? {
      ...entities[0],
      kind: 'hostile' as const,
      behavior: 'stalker' as const,
    };
    const ticked = tickOverworldEntities(
      { ...world, overworldEntities: [hostile] },
      [{ accountId: 'p1', x: hostile.x + 2, y: hostile.y }]
    );
    const after = ticked.nextEntities[0];
    const distBefore = Math.abs(hostile.x + 2 - hostile.x);
    const distAfter = Math.abs(hostile.x + 2 - after.x) + Math.abs(hostile.y - after.y);
    expect(distAfter).toBeLessThanOrEqual(distBefore);
  });

  it('exposes Overworld players to storm wetness & bleeding via unified resolvePlayerEffectiveShelter and generates atmospheric unexplored labels', () => {
    const world = makeSeededWorld('ocean_island');
    world.clock = createInitialClock(10, 0);
    world.weather = { kind: 'storm', baseTempC: 10, ambientTempC: 8, wind: 60 };

    const anchors = getWorldLandmarkAnchors(world);
    for (const a of anchors) {
      expect(a.unexploredLabel).not.toMatch(/unexplored area/i);
      expect(a.unexploredLabel.length).toBeGreaterThan(4);
    }

    // Verify new 5-tier shelter variants
    expect(
      inferNodeShelter({
        ...world.campaignMap!.nodes[0],
        shelter: undefined,
        title: 'Mossy Limestone Cave',
        summary: 'A damp underground cavern.',
      })
    ).toBe('underground_cave');
    expect(
      inferNodeShelter({
        ...world.campaignMap!.nodes[0],
        shelter: undefined,
        title: 'Hilltop Campfire Clearing',
        summary: 'A warm bivouac beside embers.',
      })
    ).toBe('camp_shelter');

    // Player standing OUTSIDE on the Overworld despite currentNodeId being indoor Harbor Safehouse
    const woundedBody = inflictWound({
      body: ensureBodyState(undefined),
      partId: 'Torso_Upper',
      baseType: 'laceration',
      severity: 2,
      cause: 'Test',
      currentMinute: 600,
    }).body;
    const outdoorPlayer = {
      accountId: 'p1',
      peerId: 'p1',
      name: 'Bram',
      handle: 'bram',
      color: '#f59e0b',
      bio: '',
      persona: 'Scout',
      role: 'host' as const,
      hp: Math.round(woundedBody.overallHealth),
      maxHp: 100,
      energy: 80,
      maxEnergy: 100,
      condition: 'Healthy',
      currentNodeId: world.campaignMap!.nodes[0].id,
      spatialPos: { mode: 'overworld' as const, nodeId: world.campaignMap!.nodes[0].id, x: 4, y: 2 },
      body: woundedBody,
      bodyTempC: 37.0,
      inventory: [],
      gear: [],
      abilities: [],
    };

    const eff = resolvePlayerEffectiveShelter(world, outdoorPlayer);
    expect(eff.shelter).toBe('outdoor');
    expect(eff.isOverworld).toBe(true);

    const sim = advanceSimulationTime({
      world,
      participants: { p1: outdoorPlayer },
      minutes: 60,
      skipPursuit: true,
    });
    const afterP = sim.participants.p1;
    expect(afterP.needs!.wetness).toBeGreaterThan(10);
    expect(afterP.hp).toBeLessThan(outdoorPlayer.hp);
  });
});
