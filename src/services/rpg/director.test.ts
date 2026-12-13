import { describe, expect, it } from 'vitest';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import {
  buildContextualChoices,
  createInitialSceneState,
  extractGmSceneUpdate,
  resolveTurnConsequences,
  upsertCampaignNpc,
} from './director';
import { inspectActionCapabilities } from './loadout';
import { buildWorldRuleset, createStarterLoadout, inferWorldGenre } from './ruleset';

function makeTestWorld(genre: 'survival' | 'fantasy' | 'scifi' = 'survival'): WorldConfig {
  const ruleset = buildWorldRuleset(genre);
  const world: WorldConfig = {
    title: genre === 'fantasy' ? 'Ashen Frontier' : 'Static Repair Dispatch',
    location: 'Storm-wracked Pier',
    sceneThreat: 'Live power cable snapping across the pier',
    setting:
      genre === 'fantasy'
        ? 'Cursed borderlands filled with arcane wards and mercenaries.'
        : 'Post-apocalyptic coastal town with failing power grids.',
    openingScene: 'Rain hammers the pier.',
    gmInstructions: 'Narrate cleanly.',
    memoryNotes: '- Restore the Harbor Comms Relay',
    gameMode: 'round_robin',
    triggerMode: 'all_acted',
    turnTimerSec: 90,
    maxTurnChars: 350,
    roomLocked: false,
    ruleset,
  };
  world.scene = createInitialSceneState(world);
  return world;
}

function makeTestPlayer(world: WorldConfig, overrides?: Partial<CharacterProfile>): CharacterProfile {
  const loadout = createStarterLoadout(world.ruleset!, 'engineer', 0);
  return {
    accountId: 'p1',
    peerId: 'peer1',
    handle: 'patz',
    name: 'Patrick',
    persona: 'Radio engineer',
    role: 'host',
    color: '#38bdf8',
    hp: 6,
    maxHp: 6,
    energy: 4,
    maxEnergy: 4,
    condition: 'Healthy',
    inventory: loadout.gear.map((g) => g.name),
    gear: loadout.gear,
    abilities: loadout.abilities,
    ...overrides,
  };
}

describe('Scene Director, Ruleset & Owned Loadout Harness', () => {
  it('infers adaptive genre rulesets (Mana for fantasy, Stamina for survival, Charge for scifi)', () => {
    expect(
      inferWorldGenre({
        title: 'Ashen Frontier',
        setting: 'Cursed borderlands with arcane wards and dragons.',
        location: 'Crossroads Tavern',
        sceneThreat: 'Moonrise curse',
      })
    ).toBe('fantasy');

    expect(
      inferWorldGenre({
        title: 'Neon Debt',
        setting: 'Cyberpunk megacorp sprawl with drones and hackers.',
        location: 'Helix Tower',
        sceneThreat: 'Drone net',
      })
    ).toBe('scifi');

    expect(buildWorldRuleset('fantasy')).toMatchObject({
      resourceLabel: 'Mana',
      magicAllowed: true,
    });
    expect(buildWorldRuleset('survival')).toMatchObject({
      resourceLabel: 'Stamina',
      magicAllowed: false,
    });
  });

  it('auto-links owned gear and blocks unowned firearm/magic phantom claims', () => {
    const world = makeTestWorld('survival');
    const player = makeTestPlayer(world);

    const owned = inspectActionCapabilities({
      content: 'I wrap my wounds with my Field Bandages quickly.',
      player,
      world,
    });
    expect(owned.status).toBe('auto_linked');
    expect(owned.linkedItem?.name).toBe('Field Bandages');

    const magicInSurvival = inspectActionCapabilities({
      content: 'I cast fireball at the broken tower!',
      player,
      world,
    });
    expect(magicInSurvival.status).toBe('no_magic');
    expect(magicInSurvival.warning).toContain('Magic');

    const unownedGun = inspectActionCapabilities({
      content: 'I spray the shadows with my AK-47 rifle!',
      player,
      world,
    });
    expect(unownedGun.status).toBe('unowned_improvised');
    expect(unownedGun.warning).toContain("don't own");
  });

  it('deterministically applies HP damage, Conditions, Downed state, Healing, and Clock Threshold Events', () => {
    const world = makeTestWorld('survival');
    const player = makeTestPlayer(world, { hp: 2 });

    // Combat miss at 2 HP -> -1 HP (1/6), inflicts condition, +2 Threat
    const missRes = resolveTurnConsequences({
      actor: player,
      targetActor: null,
      world,
      actionContent: 'I strike the creature with my crowbar',
      roll: { dice: [1, 2], total: 3, band: 'miss', label: 'Miss', category: 'Combat' },
      inspection: { status: 'ok', warning: null, linkedItem: null, linkedAbility: null, rollModifier: 0 },
    });
    expect(missRes.updatedActor.hp).toBe(1);
    expect(missRes.updatedActor.condition).not.toBe('Healthy');
    expect(missRes.updatedScene.threatProgress).toBe(2);

    // Second combat miss -> drops to 0 HP (Downed) & crosses Threat 3/6 -> triggers Escalation Scene Event!
    const worldAfter1 = { ...world, scene: missRes.updatedScene };
    const miss2 = resolveTurnConsequences({
      actor: missRes.updatedActor,
      targetActor: null,
      world: worldAfter1,
      actionContent: 'I swing again to hold it back',
      roll: { dice: [1, 1], total: 2, band: 'miss', label: 'Miss', category: 'Combat' },
      inspection: { status: 'ok', warning: null, linkedItem: null, linkedAbility: null, rollModifier: 0 },
    });
    expect(miss2.updatedActor.hp).toBe(0);
    expect(miss2.updatedActor.condition).toBe('Downed');
    expect(miss2.updatedScene.threatProgress).toBe(4);
    expect(miss2.deltas[0].sceneEvent).toBeTruthy();

    // Ally heals Downed player with Field Bandages -> +2 HP, revives to Healthy, consumes 1 charge
    const ally = makeTestPlayer(world, { accountId: 'p2', name: 'Mira' });
    const healItem = ally.gear.find((g) => g.effect === 'heal')!;
    const healRes = resolveTurnConsequences({
      actor: ally,
      targetActor: miss2.updatedActor,
      world: { ...world, scene: miss2.updatedScene },
      inspection: {
        status: 'ok',
        warning: null,
        linkedItem: healItem,
        linkedAbility: null,
        rollModifier: 0,
      },
    });
    expect(healRes.updatedTargetActor?.hp).toBe(2);
    expect(healRes.updatedTargetActor?.condition).toBe('Healthy');
    expect(healRes.updatedActor.gear.find((g) => g.id === healItem.id)?.uses).toBe(1);
  });

  it('parses DIRECTOR blocks for loot_round / bonus_round / rewards and applies loot_round mechanics', () => {
    const world = makeTestWorld('survival');
    const player = makeTestPlayer(world);

    const rawGm = `The emergency locker clicks open, spilling sealed ration packs and a spare radio coil onto the wet tile.

DIRECTOR:
PHASE: loot_round
PROGRESS: +1
ROOM_CLEARED: yes
NOTE: Unlocked pharmacy supply cache — grab what you can before the upstairs footsteps descend!
REWARD: Sealed Trauma Kit
TARGETS: Supply Cache, Creaking Stairwell, Back Alley Door`;

    const evo = extractGmSceneUpdate(rawGm);
    expect(evo.cleanedProse).not.toContain('DIRECTOR:');
    expect(evo.phase).toBe('loot_round');
    expect(evo.progressDelta).toBe(1);
    expect(evo.roomCleared).toBe(true);
    expect(evo.phaseNote).toContain('Unlocked pharmacy supply cache');
    expect(evo.rewardItem).toBe('Sealed Trauma Kit');
    expect(evo.entities).toHaveLength(3);

    // Non-roll meaningful roleplay move also nudges objective progress so rooms don't stall
    const safeMove = resolveTurnConsequences({
      actor: player,
      targetActor: null,
      world,
      actionContent: 'I inspect the dead generator switch and trace the cable to the hatch',
      inspection: { status: 'ok', warning: null, linkedItem: null, linkedAbility: null, rollModifier: 0 },
    });
    expect(safeMove.updatedScene.objectiveProgress).toBe(1);

    // During loot_round, a Mixed roll awards gear with 0 Threat increase, and a Miss takes 0 HP damage!
    const lootWorld: WorldConfig = {
      ...world,
      scene: { ...world.scene!, phase: 'loot_round', phaseNote: evo.phaseNote },
    };
    const lootMiss = resolveTurnConsequences({
      actor: player,
      targetActor: null,
      world: lootWorld,
      roll: { dice: [1, 2], total: 3, band: 'miss', label: 'Miss' },
      inspection: { status: 'ok', warning: null, linkedItem: null, linkedAbility: null, rollModifier: 0 },
    });
    expect(lootMiss.updatedActor.hp).toBe(player.hp); // 0 HP damage in loot_round!
    expect(lootMiss.updatedScene.threatProgress).toBe(1);

    const lootMixed = resolveTurnConsequences({
      actor: player,
      targetActor: null,
      world: lootWorld,
      roll: { dice: [4, 4], total: 8, band: 'mixed', label: 'Mixed Success' },
      inspection: { status: 'ok', warning: null, linkedItem: null, linkedAbility: null, rollModifier: 0 },
    });
    expect(lootMixed.updatedActor.gear.length).toBe(player.gear.length + 1);
    expect(lootMixed.updatedScene.threatProgress).toBe(0);
  });

  it('strips headerless **PHASE:** / **LOCATION:** / **OBJECTIVE:** blocks so metadata never leaks into prose', () => {
    const rawHeaderless = `The floor shifts beneath your boots as the void-leech coils around the gallery beams.

**PHASE:** ambush
**LOCATION:** Blackrock Lighthouse Gallery
**OBJECTIVE:** Decipher the lighthouse keeper's log`;

    const evo = extractGmSceneUpdate(rawHeaderless);
    expect(evo.cleanedProse).toBe(
      'The floor shifts beneath your boots as the void-leech coils around the gallery beams.'
    );
    expect(evo.phase).toBe('ambush');
    expect(evo.location).toBe('Blackrock Lighthouse Gallery');
    expect(evo.objectiveLabel).toBe("Decipher the lighthouse keeper's log");
  });

  it('generates contextual choices prioritizing downed teammates and active scene entities', () => {
    const world = makeTestWorld('survival');
    const downed = makeTestPlayer(world, { hp: 0, condition: 'Downed', name: 'Mira' });
    const choices = buildContextualChoices(world.scene, [downed]);
    expect(choices).toHaveLength(3);
    expect(choices[0].text).toContain('Mira');
    expect(choices[2].openEnded).toBe(true);
  });

  it('parses NPC_STANCE updates from DIRECTOR blocks and upserts persistent NPCs', () => {
    const raw = `Dr. Vance lowers his lantern, eyeing your medkit with grudging respect.

DIRECTOR:
PHASE: standard
NPC_STANCE: Dr. Vance | allied | Agreed to share the rooftop keycode`;

    const evo = extractGmSceneUpdate(raw);
    expect(evo.cleanedProse).not.toContain('NPC_STANCE');
    expect(evo.npcUpdates).toHaveLength(1);
    expect(evo.npcUpdates?.[0]).toMatchObject({
      name: 'Dr. Vance',
      stance: 'allied',
      note: 'Agreed to share the rooftop keycode',
    });

    const list1 = upsertCampaignNpc([], evo.npcUpdates![0], 'node-1b');
    expect(list1).toHaveLength(1);
    expect(list1[0].stance).toBe('allied');

    const list2 = upsertCampaignNpc(
      list1,
      { name: 'Dr. Vance', stance: 'hostile', note: 'Betrayed at the checkpoint' },
      'node-2a'
    );
    expect(list2).toHaveLength(1);
    expect(list2[0].stance).toBe('hostile');
    expect(list2[0].lastSeenNodeId).toBe('node-2a');
  });

  it('parses and strips WOUND_DETAIL, CRAFT, and clamped TIME_MINS from DIRECTOR blocks', () => {
    const raw = `Glass shatters across the wet counter as you lash the steel pipe with torn cloth.

DIRECTOR:
PHASE: ambush
WOUND_DETAIL: Hand_R | Shattered Vial Gash | amber glass shard
CRAFT: Muffled Pipe Club | Scrap Metal Pipe + Ripped Sheets
TIME_MINS: 45`;

    const evo = extractGmSceneUpdate(raw);
    expect(evo.cleanedProse).not.toContain('WOUND_DETAIL');
    expect(evo.cleanedProse).not.toContain('CRAFT:');
    expect(evo.cleanedProse).not.toContain('TIME_MINS');
    expect(evo.woundDetails).toEqual([
      { partId: 'Hand_R', displayName: 'Shattered Vial Gash', lodgedObject: 'amber glass shard' },
    ]);
    expect(evo.craftRequests).toEqual([
      { outputName: 'Muffled Pipe Club', ingredientNames: ['Scrap Metal Pipe', 'Ripped Sheets'] },
    ]);
    expect(evo.timeMinutes).toBe(45);
  });
});
