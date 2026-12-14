import { describe, expect, it } from 'vitest';
import { enterCombat, resolveCombatTurn } from './combat';
import { tickEnemyPursuitOverMinutes } from './worldGraph';
import { sanitizeInhabitantDef } from './worldSchema';
import type { CampaignMap, CharacterProfile, DiceRoll, WorldConfig } from '../../types/rpg';

function makeActor(nodeId = 'n1'): CharacterProfile {
  return {
    accountId: 'acc-1',
    peerId: 'peer-1',
    handle: 'bob',
    name: 'Bob',
    persona: 'Survivor',
    role: 'host',
    color: '#f59e0b',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    currentNodeId: nodeId,
    wallet: 40,
    inventory: [],
    gear: [],
    abilities: [],
  };
}

function makeThreeRoomMap(): CampaignMap {
  return {
    source: 'procedural',
    sectorNumber: 1,
    goalSummary: 'Survive',
    activeNodeId: 'n1',
    nodes: [
      {
        id: 'n1',
        title: 'Pawn Shop',
        kind: 'monster',
        layer: 0,
        lane: 1,
        nextNodeIds: ['n2'],
        visited: true,
        cleared: false,
        threatLabel: 'Raiders',
        objectiveLabel: 'Clear',
        progressMax: 1,
        entities: [],
        exits: [{ id: 'e12', toNodeId: 'n2', label: 'Alley', discovered: true, locked: false, unlocked: true }],
        enemies: [
          {
            id: 'en-1',
            inhabitantId: 'raider_scavengers',
            name: 'Riverside Raiders',
            threatLevel: 2,
            vitality: 1,
            maxVitality: 3,
            pursuitSpeedMinutes: 15,
            drops: [
              { itemName: 'Pipe Wrench', kind: 'weapon', effect: 'damage', chancePercent: 100, moneyMin: 15, moneyMax: 15 },
            ],
          },
        ],
      },
      {
        id: 'n2',
        title: 'Service Alley',
        kind: 'loot',
        layer: 1,
        lane: 1,
        nextNodeIds: ['n3'],
        visited: true,
        cleared: true,
        threatLabel: 'Damp',
        objectiveLabel: 'Pass',
        progressMax: 1,
        entities: [],
        exits: [
          { id: 'e21', toNodeId: 'n1', label: 'Pawn Shop', discovered: true, locked: false, unlocked: true },
          { id: 'e23', toNodeId: 'n3', label: 'Clinic', discovered: true, locked: false, unlocked: true },
        ],
        enemies: [],
      },
      {
        id: 'n3',
        title: 'Hospital Ward',
        kind: 'camp',
        layer: 2,
        lane: 1,
        nextNodeIds: [],
        visited: true,
        cleared: true,
        threatLabel: 'Safe',
        objectiveLabel: 'Rest',
        progressMax: 1,
        entities: [],
        exits: [{ id: 'e32', toNodeId: 'n2', label: 'Service Alley', discovered: true, locked: false, unlocked: true }],
        enemies: [],
      },
    ],
  } as unknown as CampaignMap;
}

describe('v0.7.0 enemy loot drops, respawnable/requiresFlag sanitizer & time-driven BFS pursuit', () => {
  it('sanitizes drops, respawnable, requiresFlag, and pursuitSpeedMinutes on WorldInhabitantDef', () => {
    const def = sanitizeInhabitantDef({
      id: 'sprinter_dead',
      name: 'Fresh Sprinter',
      faction: 'enemy',
      role: 'Fast Predator',
      description: 'Fast corpse.',
      respawnable: true,
      requiresFlag: 'outbreak_active',
      pursuitSpeedMinutes: 10,
      drops: [{ itemName: 'Torn Jacket', chancePercent: 80, moneyMin: 5, moneyMax: 12 }],
    });
    expect(def?.respawnable).toBe(true);
    expect(def?.requiresFlag).toBe('outbreak_active');
    expect(def?.pursuitSpeedMinutes).toBe(10);
    expect(def?.drops?.[0]).toMatchObject({ itemName: 'Torn Jacket', chancePercent: 80, moneyMin: 5, moneyMax: 12 });
  });

  it('drops lootable RoomCorpse items and currency when an enemy is defeated in combat', () => {
    const actor = makeActor('n1');
    const baseWorld = {
      title: 'Test World',
      location: 'Pawn Shop',
      campaignMap: makeThreeRoomMap(),
      clock: { totalMinutes: 600, day: 1, hour: 10, minute: 0 },
    } as unknown as WorldConfig;

    const entered = enterCombat(baseWorld, 'n1');
    expect(entered.entered).toBe(true);

    const hitRoll: DiceRoll = { dice: [5, 5], total: 10, band: 'hit', label: 'Strong Hit' };
    const res = resolveCombatTurn({
      world: entered.world,
      actor,
      actionKind: 'strike',
      roll: hitRoll,
      rng: () => 0.1,
    });

    expect(res.victory).toBe(true);
    expect(res.actor.wallet).toBe(55); // 40 + 15 dropped money
    const n1 = res.world.campaignMap?.nodes.find((n) => n.id === 'n1');
    expect(n1?.corpses?.length).toBe(1);
    expect(n1?.corpses?.[0].loot[0].name).toBe('Pipe Wrench');
    expect(res.delta.summary).toContain('Pipe Wrench');
  });

  it('latches pursuit on flee and steps enemies hop-by-hop along BFS based on elapsed time', () => {
    const actor = makeActor('n1');
    const baseWorld = {
      title: 'Test World',
      location: 'Pawn Shop',
      campaignMap: makeThreeRoomMap(),
      clock: { totalMinutes: 600, day: 1, hour: 10, minute: 0 },
    } as unknown as WorldConfig;

    const entered = enterCombat(baseWorld, 'n1');
    const fleeRoll: DiceRoll = { dice: [5, 5], total: 10, band: 'hit', label: 'Strong Hit' };
    const fled = resolveCombatTurn({
      world: entered.world,
      actor,
      actionKind: 'flee',
      roll: fleeRoll,
    });
    expect(fled.fled).toBe(true);

    // Player runs 2 rooms away to n3 (Hospital Ward)
    const movedPlayer = { ...actor, currentNodeId: 'n3' };

    // After 10 minutes (< 15m pursuitSpeedMinutes), enemy has not crossed yet
    const tick1 = tickEnemyPursuitOverMinutes({
      map: fled.world.campaignMap,
      participants: { [movedPlayer.accountId]: movedPlayer },
      minutes: 10,
    });
    expect(tick1.events.length).toBe(0);

    // After another 10 minutes (total 20m >= 15m), enemy steps 1 hop into n2 (Service Alley)
    const tick2 = tickEnemyPursuitOverMinutes({
      map: tick1.map,
      participants: { [movedPlayer.accountId]: movedPlayer },
      minutes: 10,
    });
    expect(tick2.events.length).toBe(1);
    expect(tick2.events[0]).toMatchObject({
      enemyName: 'Riverside Raiders',
      toNodeId: 'n2',
      caughtUp: false,
      hopsRemaining: 1,
    });

    // After another 15 minutes (accum 5 + 15 = 20 >= 15), enemy catches up in n3 (Hospital Ward)!
    const tick3 = tickEnemyPursuitOverMinutes({
      map: tick2.map,
      participants: { [movedPlayer.accountId]: movedPlayer },
      minutes: 15,
    });
    expect(tick3.events.length).toBe(1);
    expect(tick3.events[0]).toMatchObject({
      enemyName: 'Riverside Raiders',
      toNodeId: 'n3',
      caughtUp: true,
      hopsRemaining: 0,
    });
  });
});
