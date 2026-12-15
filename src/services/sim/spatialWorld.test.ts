import { describe, expect, it } from 'vitest';
import type { CampaignNpc, CharacterProfile, WorldConfig } from '../../types/rpg';
import { resolveAtmosphereVisuals } from '../../components/stage/StageAtmosphere';
import { resolveObjectSpriteId } from '../../components/stage/sprites';
import {
  computeMoonlightFactor,
  formatClockLabelForPreference,
  formatWorldClock,
  getLunarPhaseInfo,
} from './clock';
import {
  buildThreadRagMemoryCue,
  filterEntriesForConversationThread,
  findOrJoinConversationThread,
  makeActorKey,
} from './conversations';
import { computeEnemyDangerTiles, stepRoomEntitiesAi } from './entityAi';
import { formatRoomNpcsForPrompt, tickNpcLifecycle } from './npcs';
import { hasActiveLightInRoom } from './worldGraph';
import {
  findAdjacentInteractables,
  formatSpatialProjectionForPrompt,
  generateInteriorLayout,
  generateOverworldLayout,
  getSubRoomAt,
  isInteriorWalkable,
  isOverworldWalkable,
  resolveBiomePalette,
} from './spatialWorld';

function makeTestWorld(overrides: Partial<WorldConfig> = {}): WorldConfig {
  return {
    title: 'Ashen Frontier',
    setting: 'A quarantined river valley of flooded suburbs and overgrown roads.',
    openingScene: 'Rain drums against the roof.',
    gmInstructions: 'Be grounded.',
    memoryNotes: '',
    gameMode: 'adventure',
    triggerMode: 'every_turn',
    turnTimerSec: 0,
    maxTurnChars: 350,
    roomLocked: false,
    location: 'Elmwood Clinic',
    sceneThreat: '',
    dicePreset: '2d6',
    campaignMap: {
      source: 'procedural',
      sectorNumber: 1,
      goalSummary: 'Survive and explore.',
      activeNodeId: 'n1',
      nodes: [
        {
          id: 'n1',
          title: 'Elmwood Clinic',
          kind: 'start',
          summary: 'A dimly lit clinic lobby with overturned gurneys.',
          objectiveLabel: 'Search the clinic',
          threatLabel: 'Infected patrolling',
          entities: [],
          progressMax: 2,
          layer: 0,
          lane: 0,
          nextNodeIds: ['n2'],
          visited: true,
          cleared: false,
          exits: [
            {
              toNodeId: 'n2',
              label: 'Abandoned Pawn Shop',
              passageLabel: 'Rusted Service Door',
              discovered: true,
            },
          ],
          spots: [
            {
              id: 'sp1',
              name: 'Medicine Cabinet',
              category: 'medical',
              searched: false,
            },
          ],
          enemies: [
            {
              id: 'en1',
              name: 'Shambler',
              threatLevel: 1,
              vitality: 3,
              maxVitality: 3,
              defeated: false,
            },
          ],
        },
        {
          id: 'n2',
          title: 'Abandoned Pawn Shop',
          kind: 'incident',
          summary: 'A shuttered storefront filled with dust.',
          objectiveLabel: 'Scavenge supplies',
          threatLabel: 'Loose shutters',
          entities: [],
          progressMax: 2,
          layer: 1,
          lane: 0,
          nextNodeIds: [],
          visited: false,
          cleared: false,
        },
      ],
    },
    npcs: [
      {
        id: 'npc1',
        name: 'Gus Dalton',
        role: 'trader',
        stance: 'neutral',
        bio: 'A gruff pawn shop owner hoarding bandages.',
        homeNodeId: 'n1',
        currentNodeId: 'n1',
        alive: true,
        disposition: 10,
        trustByActor: {},
        knownByActor: {},
        stock: [
          { item: { id: 'st1', name: 'Clean Bandages', kind: 'medical' }, price: 12, qty: 3 },
          { item: { id: 'st2', name: 'Dry Rations', kind: 'food' }, price: 10, qty: 2 },
        ],
        schedule: [{ startHour: 0, endHour: 24, nodeId: 'n1', activity: 'sorting medical stock' }],
      } as unknown as CampaignNpc,
    ],
    ...overrides,
  };
}

function makeTestActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'acc-1',
    peerId: 'peer-1',
    role: 'host',
    name: 'Kael',
    handle: 'Kael',
    persona: 'A calm field scout.',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 10,
    maxEnergy: 10,
    condition: 'Steady',
    inventory: [],
    gear: [],
    abilities: [],
    currentNodeId: 'n1',
    spatialPos: {
      mode: 'interior',
      nodeId: 'n1',
      x: 5,
      y: 5,
      facing: 'down',
    },
    ...overrides,
  };
}

describe('spatialWorld (adventure 2D Overworld <-> Interior engine)', () => {
  it('resolves genre-agnostic biome palettes from scenario setting & title', () => {
    const cyber = resolveBiomePalette(
      makeTestWorld({ title: 'Neon Spire', setting: 'Cyberpunk megacity of chrome towers and rain' })
    );
    const fantasy = resolveBiomePalette(
      makeTestWorld({ title: 'Elderwood Keep', setting: 'High fantasy forest kingdom with ancient castles' })
    );
    const space = resolveBiomePalette(
      makeTestWorld({ title: 'Orbital Rig 9', setting: 'Deep space starship hull drifting in asteroid belt' })
    );

    expect(cyber.id).not.toBe(fantasy.id);
    expect(space.id).not.toBe(fantasy.id);
    expect(cyber.overworldGround).toMatch(/^#/);
    expect(fantasy.landmarkGlyph).toBeTruthy();
  });

  it('generates deterministic Overworld layout with landmarks and valid walkability', () => {
    const world = makeTestWorld();
    const visible = new Set(['n1', 'n2']);
    const layoutA = generateOverworldLayout(world, visible);
    const layoutB = generateOverworldLayout(world, visible);

    expect(layoutA.width).toBeGreaterThan(8);
    expect(layoutA.height).toBeGreaterThan(6);
    expect(layoutA.landmarks.length).toBeGreaterThanOrEqual(1);
    expect(layoutA.landmarks[0].refId).toBe('n1');
    expect(layoutA.tiles).toEqual(layoutB.tiles);

    // Out-of-bounds is never walkable
    expect(isOverworldWalkable(layoutA, -1, 0)).toBe(false);
    expect(isOverworldWalkable(layoutA, layoutA.width, 0)).toBe(false);

    // Every landmark tile must be walkable so the player can step onto it and enter
    for (const lm of layoutA.landmarks) {
      expect(isOverworldWalkable(layoutA, lm.x, lm.y)).toBe(true);
    }
  });

  it('generates deterministic Interior layout with NPCs, spots, enemies, and exit door', () => {
    const world = makeTestWorld();
    const node = world.campaignMap!.nodes[0];
    const interior = generateInteriorLayout(node, world, 'acc-1');

    expect(isInteriorWalkable(interior, interior.spawnX, interior.spawnY)).toBe(true);
    expect(interior.entities.some((e) => e.kind === 'npc' && e.refId === 'npc1')).toBe(true);
    expect(interior.entities.some((e) => e.kind === 'spot' && e.refId === 'sp1')).toBe(true);
    expect(interior.entities.some((e) => e.kind === 'enemy' && e.refId === 'en1')).toBe(true);
    expect(interior.entities.some((e) => e.kind === 'exit_door')).toBe(true);

    const npcMarker = interior.entities.find((e) => e.kind === 'npc')!;
    const nearby = findAdjacentInteractables(npcMarker.x, npcMarker.y, interior.entities, 1);
    expect(nearby.some((e) => e.id === npcMarker.id)).toBe(true);
  });

  it('projects compact 2D spatial context when actor has spatialPos', () => {
    const actor = makeTestActor();
    const adventureWorld = makeTestWorld({ gameMode: 'adventure' });

    const projection = formatSpatialProjectionForPrompt(adventureWorld, actor);
    expect(projection).toBeTruthy();
    expect(projection).toContain('Kael');

    expect(
      formatSpatialProjectionForPrompt(adventureWorld, { ...actor, spatialPos: undefined })
    ).toBeNull();
  });

  it('emits grounded Visible sensory cues for NPCs in the active room', () => {
    const world = makeTestWorld();
    const actor = makeTestActor();
    const lines = formatRoomNpcsForPrompt(
      world.npcs,
      'n1',
      { name: 'Dollars', symbol: '$', startingBalance: 50 },
      [actor]
    );
    const joined = lines.join('\n');

    expect(joined).toContain('Visible:');
    expect(joined.toLowerCase()).toContain('clean bandages');
    // Unknown NPC still hides real name until introduced
    expect(joined).toContain('Stranger');
  });

  it('auto-tints SVG atmosphere visuals for Acid Rain, Ashfall, Blood Moon & Night', () => {
    const acidRain = resolveAtmosphereVisuals(
      { kind: 'rain', customId: 'acid_rain', customLabel: 'Acid Rain', baseTempC: 18, ambientTempC: 16, wind: 60 },
      'day'
    );
    expect(acidRain.effect).toBe('rain');
    expect(acidRain.particleColor).toBe('#4ade80');
    expect(acidRain.hasWindGusts).toBe(true);

    const bloodMoon = resolveAtmosphereVisuals(
      { kind: 'overcast', customId: 'blood_moon', customLabel: 'Blood Moon Mist', baseTempC: 14, ambientTempC: 12, wind: 20 },
      'night'
    );
    expect(bloodMoon.particleColor).toBe('#f43f5e');
    expect(bloodMoon.ambientOverlayOpacity).toBeGreaterThan(0.2);

    const storm = resolveAtmosphereVisuals(
      { kind: 'storm', baseTempC: 16, ambientTempC: 13, wind: 80 },
      'dusk'
    );
    expect(storm.hasLightning).toBe(true);
    expect(storm.windSlant).toBeGreaterThan(10);
  });

  it('resolves semantic animated SVG object sprites and honors explicit LLM spriteId', () => {
    expect(resolveObjectSpriteId('Sheltered Alcove')).toBe('debris');
    expect(resolveObjectSpriteId('Abandoned Pack')).toBe('pack');
    expect(resolveObjectSpriteId('Medicine Cabinet', 'medical')).toBe('medical_cabinet');
    expect(resolveObjectSpriteId('Dusty Workbench')).toBe('workbench');
    expect(resolveObjectSpriteId('Security Terminal')).toBe('console');
    expect(resolveObjectSpriteId('Runic Altar')).toBe('altar');
    expect(resolveObjectSpriteId('Mystery Pile', undefined, 'vehicle')).toBe('vehicle');
  });

  it('unifies 12h AM/PM and 24h world clock formatting & lunar moonlight attenuation', () => {
    const afternoon = { totalMinutes: 14 * 60 + 35, day: 1, hour: 14, minute: 35 };
    expect(formatWorldClock(afternoon, '12h')).toBe('Day 1 · 2:35 PM');
    expect(formatWorldClock(afternoon, '24h')).toBe('Day 1 · 14:35');
    expect(formatClockLabelForPreference('Day 2 · 00:05', '12h')).toBe('Day 2 · 12:05 AM');
    expect(formatClockLabelForPreference('Day 2 · 2:35 PM', '24h')).toBe('Day 2 · 14:35');

    const fullMoon = getLunarPhaseInfo(4);
    expect(fullMoon.phase).toBe('full_moon');
    const clearMoon = computeMoonlightFactor('full_moon', 'clear');
    const stormMoon = computeMoonlightFactor('full_moon', 'storm');
    expect(clearMoon).toBeGreaterThan(0.8);
    expect(stormMoon).toBeLessThan(0.2);
  });

  it('respects explicit lightSource=none, darknessMode, and outdoor moonlight', () => {
    const world = makeTestWorld();
    const actor = makeTestActor();
    const pitchBunker = { ...world.campaignMap!.nodes[0], lightSource: 'none' as const };
    const hardcoreRes = hasActiveLightInRoom({ [actor.accountId]: actor }, pitchBunker, 'day', {
      darknessMode: 'hardcore',
    });
    expect(hardcoreRes.isDark).toBe(true);
    expect(hardcoreRes.hasLight).toBe(false);
    expect(hardcoreRes.visionRadiusTiles).toBeLessThan(2);

    const outdoorGrove = { ...world.campaignMap!.nodes[0], title: 'Scorched Grove', shelter: 'outdoor' as const };
    const moonlit = hasActiveLightInRoom({ [actor.accountId]: actor }, outdoorGrove, 'night', {
      moonlightFactor: 0.9,
      darknessMode: 'forgiving',
    });
    expect(moonlit.moonlightLit).toBe(true);
    expect(moonlit.isDark).toBe(false);
  });

  it('steps recipe-driven Entity AI to chase visible players or investigate noise ripples', () => {
    const world = makeTestWorld();
    const node = world.campaignMap!.nodes[0];
    const interior = generateInteriorLayout(node, world, 'acc-1');
    const enemy = interior.entities.find((e) => e.kind === 'enemy')!;
    const playerPos = { x: enemy.x + 3, y: enemy.y };

    const res = stepRoomEntitiesAi({
      layout: interior,
      entities: interior.entities,
      currentPositions: {},
      playerPos,
      playerSneaking: false,
      isDarkUnlit: false,
      lastNoisePos: null,
      tickSeed: 15,
    });
    expect(res.chasingEnemyIds).toContain(enemy.id);
    const moved = res.nextPositions[enemy.id];
    expect(moved).toBeTruthy();
    expect(Math.abs(moved.x - playerPos.x) + Math.abs(moved.y - playerPos.y)).toBeLessThan(3);

    const danger = computeEnemyDangerTiles(interior, { x: enemy.x, y: enemy.y }, 3);
    expect(danger.length).toBeGreaterThan(4);
  });

  it('lights a pitch-dark room automatically when a Safehouse Generator facility is built', () => {
    const world = makeTestWorld();
    const actor = makeTestActor();
    const generatorRoom = {
      ...world.campaignMap!.nodes[0],
      lightSource: 'none' as const,
      base: {
        ownership: 'owned' as const,
        condition: 100,
        barricade: 1,
        stash: [],
        facilities: [{ facilityId: 'generator', name: 'Generator', level: 1 as const, condition: 100, builtAtMinute: 510 }],
      },
    };
    const res = hasActiveLightInRoom({ [actor.accountId]: actor }, generatorRoom, 'night', {
      darknessMode: 'hardcore',
    });
    expect(res.isDark).toBe(false);
    expect(res.hasLight).toBe(true);
  });

  it('supports actor-agnostic plug-and-play ConversationThreads with same-day isolation & RAG cue', () => {
    const start = findOrJoinConversationThread({
      threads: [],
      nodeId: 'n1',
      day: 1,
      initiatorKey: makeActorKey('player', 'p1'),
      targetKey: makeActorKey('npc', 'npc1'),
      title: 'Gus Dalton',
    });
    expect(start.joinedExisting).toBe(false);

    // Player 2 drops into the same room today and joins Gus's active thread seamlessly
    const joined = findOrJoinConversationThread({
      threads: start.threads,
      nodeId: 'n1',
      day: 1,
      initiatorKey: makeActorKey('player', 'p2'),
      targetKey: makeActorKey('npc', 'npc1'),
      title: 'Gus Dalton',
    });
    expect(joined.joinedExisting).toBe(true);
    expect(joined.thread.id).toBe(start.thread.id);
    expect(joined.thread.participantIds).toContain('acc:p2');

    // Same-day filtering isolates this thread from unrelated entries or prior days
    const filtered = filterEntriesForConversationThread(
      [
        { id: 'e1', seq: 1, kind: 'dialogue', authorPeerId: 'p1', authorName: 'Kael', content: 'Got bandages?', timestamp: 1, threadId: start.thread.id, dayNumber: 1 },
        { id: 'e2', seq: 2, kind: 'dialogue', authorPeerId: 'p3', authorName: 'Other', content: 'Unrelated chat', timestamp: 2, threadId: 'thr-other', dayNumber: 1 },
        { id: 'e3', seq: 3, kind: 'dialogue', authorPeerId: 'p1', authorName: 'Kael', content: 'Yesterday', timestamp: 3, threadId: start.thread.id, dayNumber: 0 },
      ],
      start.thread.id,
      1
    );
    expect(filtered.map((e) => e.id)).toEqual(['e1']);

    const ragCue = buildThreadRagMemoryCue(joined.thread, filtered);
    expect(ragCue).toContain('Day 1');
    expect(ragCue).toContain('Got bandages?');
  });

  it('ticks companion survival lifecycle & emits care cues while residents self-care', () => {
    const world = makeTestWorld();
    const companion = {
      ...world.npcs![0],
      id: 'comp1',
      name: 'Elena',
      followingAccountId: 'acc-1',
      needs: { hunger: 60, thirst: 68, fatigue: 20 },
    };
    const resident = {
      ...world.npcs![0],
      id: 'res1',
      name: 'Gus',
      followingAccountId: null,
      needs: { hunger: 50, thirst: 50, fatigue: 20 },
    };

    const tick = tickNpcLifecycle([companion, resident], 120, 13);
    const nextComp = tick.npcs.find((n) => n.id === 'comp1')!;
    const nextRes = tick.npcs.find((n) => n.id === 'res1')!;
    expect(nextComp.needs!.thirst).toBeGreaterThan(70);
    expect(tick.careCues.some((c) => c.npcId === 'comp1')).toBe(true);
    // Resident eats/drinks at 13:00 lunch hour autonomously
    expect(nextRes.needs!.hunger).toBeLessThan(50);
  });

  it('generates deterministic multi-room interiors where every sub-room and entity is BFS-reachable + honors LLM interiorTheme', () => {
    const world = makeTestWorld({
      overworldSeed: 1337,
      schema: {
        version: 1,
        name: 'Sci-Fi Deck',
        genre: 'sci-fi',
        geography: {
          regionAnchor: 'Orbital Station',
          allowedPlaceTypes: ['Clinic', 'Airlock'],
          forbiddenMotifs: [],
          mapRoomCount: 6,
          mapMode: 'sandbox',
          interiorTheme: {
            wallStyle: 'metal',
            wallColor: '#334155',
            wallAccentColor: '#38bdf8',
            floorColor: '#0f172a',
            floorAltColor: '#1e293b',
          },
        },
        meters: [],
        weather: { profiles: [] },
        odds: { baseSuccessChance: 50, critChance: 10 },
        currency: { name: 'Credits', symbol: 'CR', startingBalance: 50 },
        customRecipes: [],
        customFacilities: [],
        occupations: [],
        inhabitants: [],
      } as unknown as WorldConfig['schema'],
    });
    const node = world.campaignMap!.nodes[0];
    const layout = generateInteriorLayout(node, world, 'acc-1');

    // Custom LLM theme applied
    expect(layout.wallStyle).toBe('metal');
    expect(layout.wallColor).toBe('#334155');
    expect(layout.wallAccentColor).toBe('#38bdf8');
    expect(layout.palette.interiorFloor).toBe('#0f172a');

    // Multi-room floorplan generated (3 or 4 connected sub-rooms)
    expect(layout.subRooms.length).toBeGreaterThanOrEqual(3);

    // BFS from spawn must reach every sub-room and every placed entity
    const visited = new Set<string>([`${layout.spawnX},${layout.spawnY}`]);
    const queue: Array<{ x: number; y: number }> = [{ x: layout.spawnX, y: layout.spawnY }];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const key = `${nx},${ny}`;
        if (!visited.has(key) && isInteriorWalkable(layout, nx, ny)) {
          visited.add(key);
          queue.push({ x: nx, y: ny });
        }
      }
    }

    for (const room of layout.subRooms) {
      let roomReached = false;
      for (let ry = room.y; ry < room.y + room.h; ry += 1) {
        for (let rx = room.x; rx < room.x + room.w; rx += 1) {
          if (visited.has(`${rx},${ry}`)) roomReached = true;
        }
      }
      expect(roomReached).toBe(true);
    }

    for (const ent of layout.entities) {
      expect(visited.has(`${ent.x},${ent.y}`)).toBe(true);
    }

    const spawnRoom = getSubRoomAt(layout, layout.spawnX, layout.spawnY);
    expect(spawnRoom).not.toBeNull();
  });
});
