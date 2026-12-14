import { describe, expect, it } from 'vitest';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { buildProceduralCampaignMap } from '../rpg/campaignMap';
import { createInitialClock } from './clock';
import { evaluateWorldRules } from './rules';
import {
  DEFAULT_FACILITY_CATALOG,
  buildOrUpgradeFacility,
  claimSafehouse,
  resolveBarricadeSiege,
  tickSafehousesOverMinutes,
  trackUpgradeMacGuffin,
} from './safehouse';
import { ensureWorldGraph } from './worldGraph';
import { createDefaultWorldSchema } from './worldSchema';

function makeActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'p1',
    peerId: 'peer1',
    handle: 'bob',
    name: 'Bob',
    persona: 'Mechanic',
    role: 'host',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 4,
    maxEnergy: 4,
    condition: 'Healthy',
    inventory: ['Scrap Metal', '9mm Ammo'],
    gear: [
      { id: 'g1', name: 'Scrap Metal', kind: 'material', effect: 'utility', uses: 2, tags: ['scrap', 'metal', 'material'] },
      { id: 'g2', name: '9mm Ammo', kind: 'consumable', effect: 'utility', uses: 3, tags: ['ammo'] },
    ],
    abilities: [],
    currentNodeId: 'node-start',
    wallet: 200,
    ...overrides,
  };
}

describe('Safehouse, Facilities, Planted MacGuffins & Mod-Script Rules', () => {
  it('claims a building, builds Lv1 facility, plants Lv2 MacGuffin in a distant room, and produces items in rain', () => {
    const baseMap = ensureWorldGraph(
      buildProceduralCampaignMap({
        title: 'Ohio River Quarantine',
        setting: 'Grounded zombie survival.',
        location: 'Safe House',
        sceneThreat: 'Infected',
        memoryNotes: '',
      })
    );
    const actor = makeActor();
    const claimed = claimSafehouse({ map: baseMap, nodeId: 'node-start', actor });
    expect(claimed.ok).toBe(true);
    expect(claimed.map.nodes[0].base?.condition).toBeGreaterThan(0);

    // Build Rain Collector Lv1 via Cash
    const rainDef = DEFAULT_FACILITY_CATALOG.find((f) => f.id === 'water_collector')!;
    const built = buildOrUpgradeFacility({
      map: claimed.map,
      nodeId: 'node-start',
      actor,
      facilityDef: rainDef,
      paymentMode: 'money',
      catalog: DEFAULT_FACILITY_CATALOG,
    });
    expect(built.ok).toBe(true);
    expect(built.actor.wallet).toBe(200 - rainDef.buildCostMoney);

    // Track Lv2 Upgrade MacGuffin -> plants item in a distant room + creates side goal
    const dummyWorld: WorldConfig = {
      title: 'Ohio River Quarantine',
      setting: 'Grounded',
      openingScene: 'Quiet.',
      gmInstructions: 'Be grounded.',
      memoryNotes: '',
      gameMode: 'round_robin',
      triggerMode: 'all_acted',
      turnTimerSec: 90,
      maxTurnChars: 350,
      roomLocked: false,
      location: 'Safe House',
      sceneThreat: 'Infected',
      campaignMap: built.map,
    };
    const tracked = trackUpgradeMacGuffin({
      map: built.map,
      world: dummyWorld,
      nodeId: 'node-start',
      facilityDef: rainDef,
      targetLevel: 2,
    });
    expect(tracked.ok).toBe(true);
    expect(tracked.partName).toBe('Activated Carbon Filter');
    expect(tracked.newGoal?.conditions[0].kind).toBe('collect_items');
    const plantedNode = tracked.map.nodes.find((n) =>
      (n.floorItems ?? []).some((i) => i.name === 'Activated Carbon Filter')
    );
    expect(plantedNode).toBeTruthy();
    expect(plantedNode?.id).not.toBe('node-start');

    // Tick 6 hours of rain -> Rain Collector deposits Collected Water into base.stash!
    const ticked = tickSafehousesOverMinutes({
      map: tracked.map,
      minutes: 360,
      weather: { kind: 'rain', baseTempC: 14, ambientTempC: 12, wind: 20 },
      day: 1,
      catalog: DEFAULT_FACILITY_CATALOG,
    });
    const baseStash = ticked.map?.nodes.find((n) => n.id === 'node-start')?.base?.stash ?? [];
    expect(baseStash.some((i) => i.name === 'Collected Water')).toBe(true);
  });

  it('blocks pursuers at a barricaded safehouse, applies turret defense counter-damage, and runs on_barricade_hit mod rules', () => {
    const baseMap = ensureWorldGraph(
      buildProceduralCampaignMap({
        title: 'Ohio River Quarantine',
        setting: 'Grounded zombie survival.',
        location: 'Safe House',
        sceneThreat: 'Infected',
        memoryNotes: '',
      })
    );
    const actor = makeActor();
    const claimed = claimSafehouse({ map: baseMap, nodeId: 'node-start', actor });
    const defFac = DEFAULT_FACILITY_CATALOG.find((f) => f.id === 'perimeter_defense')!;
    const built = buildOrUpgradeFacility({
      map: claimed.map,
      nodeId: 'node-start',
      actor,
      facilityDef: defFac,
      paymentMode: 'money',
      catalog: DEFAULT_FACILITY_CATALOG,
    });
    const adjId = built.map.nodes.find((n) => n.id !== 'node-start')!.id;
    const enemy = {
      id: 'e1',
      name: 'Fresh Sprinter',
      vitality: 1,
      maxVitality: 2,
      threatLevel: 2 as const,
      defeated: false,
      chasingAccountId: 'p1',
    };
    const mapWithEnemy = {
      ...built.map,
      nodes: built.map.nodes.map((n) => (n.id === adjId ? { ...n, enemies: [enemy] } : n)),
    };

    const siege = resolveBarricadeSiege({
      map: mapWithEnemy,
      targetNodeId: 'node-start',
      attackerFromNodeId: adjId,
      enemy,
      catalog: DEFAULT_FACILITY_CATALOG,
    });
    expect(siege.blocked).toBe(true);
    expect(siege.enemyDefeated).toBe(true);

    // Custom LLM-authored Mod-Script Rule: ammo-fed Auto-Turret on on_barricade_hit
    const schema = createDefaultWorldSchema({
      rules: [
        {
          id: 'mod-turret-ammo',
          name: 'Ammo-Fed Auto-Turret',
          enabled: true,
          trigger: 'on_barricade_hit',
          logic: 'ALL',
          conditions: [
            { kind: 'room_has_facility', facilityId: 'perimeter_defense', minLevel: 1 },
            { kind: 'has_item_tag', tag: 'ammo' },
          ],
          actions: [
            { kind: 'consume_item', itemNameOrTag: 'ammo' },
            { kind: 'damage_pursuer', amount: 2 },
            { kind: 'adjust_room_noise', delta: 20 },
            { kind: 'toast', text: 'Auto-Turret shreds the attacker!', tone: 'success' },
          ],
        },
      ],
    });
    const safeNode = siege.map.nodes.find((n) => n.id === 'node-start')!;
    const modRes = evaluateWorldRules({
      trigger: 'on_barricade_hit',
      schema,
      actor: built.actor,
      room: safeNode,
      clock: createInitialClock(22, 0),
      minutesElapsed: 1,
      isDarkRoom: false,
      aloneInRoom: true,
    });
    expect(modRes.firedRuleNames).toContain('Ammo-Fed Auto-Turret');
    expect(modRes.pursuerDamage).toBe(2);
    expect(modRes.roomNoiseDelta).toBe(20);
    // Consumed 1 charge of 9mm Ammo (3 -> 2)
    expect(modRes.actor.gear.find((g) => g.name === '9mm Ammo')?.uses).toBe(2);
  });
});
