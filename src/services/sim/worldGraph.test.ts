import { describe, expect, it } from 'vitest';
import type { CharacterProfile } from '../../types/rpg';
import { buildProceduralCampaignMap } from '../rpg/campaignMap';
import { createHealthyBody } from './body';
import { createInitialNeeds } from './physiology';
import { createInitialSkills, OCCUPATION_PRESETS } from './skills';
import {
  computeCoopRoomBonus,
  dropCorpseInRoom,
  ensureWorldGraph,
  getPlayerVisibleExits,
  inspectRoomFeature,
  lootCorpseInRoom,
  movePlayerToRoom,
  regenWorldGraphOverMinutes,
  scavengeCurrentRoom,
  unlockRoomExit,
} from './worldGraph';

function makeActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  const gear = OCCUPATION_PRESETS.find((o) => o.id === 'ranger')!.starterGear();
  return {
    accountId: 'a1',
    peerId: 'p1',
    handle: 'pats',
    name: 'Pats',
    persona: 'Ranger',
    gender: 'male',
    occupation: 'ranger',
    currentNodeId: 'node-start',
    role: 'host',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    body: createHealthyBody(),
    needs: createInitialNeeds(),
    bodyTempC: 37.0,
    skills: createInitialSkills('ranger'),
    inventory: gear.map((g) => g.name),
    gear,
    abilities: [],
    ...overrides,
  };
}

describe('Split-Party World Graph, Inspection, Puzzles, Scavenging & Corpses (Phase R2)', () => {
  it('hides forward exits until inspected, plants solvable cross-room keys, and supports backtracking', () => {
    const base = buildProceduralCampaignMap({
      title: 'Quarantine Sector',
      setting: 'Coastal outbreak.',
      location: 'Shuttered Pharmacy',
      sceneThreat: 'Stalkers outside',
      memoryNotes: '- Goal: Activate St. Jude Beacon',
    });
    const map = ensureWorldGraph(base);
    const actor = makeActor();

    // Forward exits from node-start are hidden until inspected!
    expect(getPlayerVisibleExits(map, 'node-start')).toHaveLength(0);
    expect(movePlayerToRoom({ map, actor, toNodeId: 'node-1b' }).ok).toBe(false);

    // Inspect features to uncover exits
    const i1 = inspectRoomFeature({ map, actor });
    expect(i1.discoveredExits.length).toBe(1);
    const i2 = inspectRoomFeature({ map: i1.map, actor: i1.actor });
    expect(getPlayerVisibleExits(i2.map, 'node-start').length).toBe(2);

    // Travel to node-1b (where the Master Access Key is deterministically planted)
    const moved = movePlayerToRoom({ map: i2.map, actor: i2.actor, toNodeId: 'node-1b' });
    expect(moved.ok).toBe(true);
    expect(moved.actor.currentNodeId).toBe('node-1b');

    // Backtracking to visited node-start is immediately available!
    const exitsAt1b = getPlayerVisibleExits(moved.map, 'node-1b');
    expect(exitsAt1b.some((e) => e.toNodeId === 'node-start' && e.isBacktrack)).toBe(true);

    // Inspect node-1b's key container to acquire the planted puzzle key
    const node1b = moved.map.nodes.find((n) => n.id === 'node-1b')!;
    const keyFeat = node1b.features!.find((f) => Boolean(f.containsKeyId))!;
    const found = inspectRoomFeature({ map: moved.map, actor: moved.actor, featureId: keyFeat.id });
    expect(found.foundKey?.keyId).toBe('key-sector-1-master');

    // Move to node-2b (camp) -> boss door is locked until unlocked with the planted key
    const to2b = movePlayerToRoom({
      map: {
        ...found.map,
        nodes: found.map.nodes.map((n) =>
          n.id === 'node-1b'
            ? { ...n, exits: n.exits?.map((e) => ({ ...e, discovered: true })) }
            : n
        ),
      },
      actor: found.actor,
      toNodeId: 'node-2b',
    });
    expect(to2b.ok).toBe(true);
    // An actor without the required key is blocked from entering the locked boss room
    const actorWithoutKey = { ...to2b.actor, gear: [], inventory: [] };
    expect(movePlayerToRoom({ map: to2b.map, actor: actorWithoutKey, toNodeId: 'node-boss' }).ok).toBe(false);

    const unlocked = unlockRoomExit({
      map: to2b.map,
      actor: to2b.actor,
      toNodeId: 'node-boss',
    });
    expect(unlocked.ok).toBe(true);
    expect(movePlayerToRoom({ map: unlocked.map, actor: to2b.actor, toNodeId: 'node-boss' }).ok).toBe(true);
  });

  it('tracks hidden scavenge resource depletion + slow regen, split-party co-op bonus, and corpse loot recovery', () => {
    const base = buildProceduralCampaignMap({
      title: 'Cold Outpost',
      setting: 'Snowy outpost.',
      location: 'Relay Station',
      sceneThreat: 'Wolves',
      memoryNotes: '',
    });
    let map = ensureWorldGraph(base);
    const alice = makeActor({ accountId: 'a1', name: 'Alice', currentNodeId: 'node-start' });
    const bob = makeActor({ accountId: 'a2', name: 'Bob', currentNodeId: 'node-start' });

    // Co-op bonus when both are in the same room vs split up
    expect(computeCoopRoomBonus({ a1: alice, a2: bob }, 'node-start').bonus).toBe(1);
    expect(
      computeCoopRoomBonus({ a1: alice, a2: { ...bob, currentNodeId: 'node-1a' } }, 'node-start')
        .bonus
    ).toBe(0);

    // Scavenge drains hidden scavengeResource
    const beforePool = map.nodes[0].scavengeResource!;
    const scav = scavengeCurrentRoom({
      map,
      actor: alice,
      participants: { a1: alice },
      daylight: 'day',
      currentMinute: 500,
      rng: () => 0.25, // Clean RPG Skill Check success -> finds item
    });
    expect(scav.foundItem).toBeTruthy();
    expect(scav.map.nodes[0].scavengeResource!).toBeLessThan(beforePool);

    // Slow time-based regeneration over 24 hours recovers part of the pool in renewable rooms (never instant)
    const strippedMap = {
      ...scav.map,
      nodes: scav.map.nodes.map((n, i) =>
        i === 0 ? { ...n, renewable: true, scavengeResource: 10, noiseLevel: 60 } : n
      ),
    };
    const regened = regenWorldGraphOverMinutes(strippedMap, 1440);
    expect(regened.nodes[0].scavengeResource!).toBeGreaterThan(10);
    expect(regened.nodes[0].noiseLevel!).toBe(0);

    // Permadeath drops corpse with all gear into the room; ally can recover it!
    const deadAlice: CharacterProfile = {
      ...alice,
      body: { ...alice.body!, overallHealth: 0, deceased: true, deathCause: 'Bled out' },
    };
    map = dropCorpseInRoom(map, deadAlice, 720);
    const corpses = map.nodes[0].corpses!;
    expect(corpses).toHaveLength(1);
    expect(corpses[0].loot.length).toBe(alice.gear.length);

    const recovered = lootCorpseInRoom({
      map,
      actor: bob,
      corpseId: corpses[0].id,
      itemId: corpses[0].loot[0].id,
    });
    expect(recovered.ok).toBe(true);
    expect(recovered.taken).toHaveLength(1);
    expect(recovered.actor.gear.length).toBe(bob.gear.length + 1);
  });

  it('seeds monster and boss nodes from WorldSchema inhabitants with icons and signature moves', () => {
    const base = buildProceduralCampaignMap({
      title: 'Iron Marches',
      setting: 'Dark fantasy borderlands.',
      location: 'Crossroads Tavern',
      sceneThreat: 'Ghouls on the road',
      memoryNotes: '',
    });
    const map = ensureWorldGraph(base, {
      title: 'Iron Marches',
      setting: 'Dark fantasy borderlands.',
      location: 'Crossroads Tavern',
      sceneThreat: 'Ghouls on the road',
      schema: {
        schemaVersion: 1,
        coreNeeds: { hunger: true, thirst: true, fatigue: true, boredom: false, temperature: true, lethalMode: true },
        odds: { needsPace: 1, scavengeFindChance: 60, scavengeWoundChance: 50, encounterChance: 40, clothingProtectionScale: 1, weatherShiftChance: 30 },
        uiTheme: {},
        afflictions: {},
        meters: [],
        weathers: [],
        geography: { regionAnchor: 'Iron Marches', allowedPlaceTypes: [], forbiddenMotifs: [], mapRoomCount: 7, mapMode: 'expedition' },
        currency: { name: 'Gold', symbol: 'G', startingBalance: 40 },
        customItems: [],
        customRecipes: [],
        rules: [],
        inhabitants: [
          {
            id: 'inh-ghoul',
            name: 'Ash-Caked Ghoul',
            faction: 'enemy',
            role: 'Crypt scavenger',
            description: 'Prowls damp stonework.',
            icon: { kind: 'emoji', value: '🧟' },
            vitality: 3,
            threatLevel: 2,
            signatureMoves: ['Cinder Claw'],
          },
          {
            id: 'inh-wraith',
            name: 'Bellwatch Wraith',
            faction: 'boss',
            role: 'Sanctum guardian',
            description: 'Wreathed in mist.',
            icon: { kind: 'emoji', value: '👻' },
            vitality: 5,
            threatLevel: 3,
            signatureMoves: ['Soul Siphon'],
          },
        ],
      },
    });
    const monsterNode = map.nodes.find((n) => n.kind === 'monster');
    const bossNode = map.nodes.find((n) => n.kind === 'boss');
    expect(monsterNode?.enemies?.[0].name).toBe('Ash-Caked Ghoul');
    expect(monsterNode?.enemies?.[0].inhabitantId).toBe('inh-ghoul');
    expect(monsterNode?.enemies?.[0].signatureMoves).toEqual(['Cinder Claw']);
    expect(bossNode?.enemies?.[0].name).toBe('Bellwatch Wraith');
    expect(bossNode?.enemies?.[0].inhabitantId).toBe('inh-wraith');
    expect(bossNode?.enemies?.[0].icon).toEqual({ kind: 'emoji', value: '👻' });
  });
});
