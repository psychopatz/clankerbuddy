import { describe, expect, it } from 'vitest';
import type { CharacterProfile, GearItem, WorldConfig } from '../../types/rpg';
import { buildProceduralCampaignMap } from '../rpg/campaignMap';
import { createInitialSceneState } from '../rpg/director';
import { createHealthyBody, inflictWound } from './body';
import { createInitialClock, inferInitialWeather } from './clock';
import { applyImprovisedCraft, executeCraftRecipe, listCraftableRecipes } from './crafting';
import { compileAndExecuteTextIntents } from './intentCompiler';
import { createInitialNeeds } from './physiology';
import { createInitialSkills, OCCUPATION_PRESETS } from './skills';
import { ensureWorldGraph } from './worldGraph';

function makeWorld(): WorldConfig {
  const base: WorldConfig = {
    title: 'Cold Outpost',
    setting: 'Snowbound research station.',
    openingScene: 'Wind rattles the shutters.',
    gmInstructions: 'Narrate.',
    memoryNotes: '- Goal: Reach the main transmitter',
    gameMode: 'round_robin',
    triggerMode: 'all_acted',
    turnTimerSec: 90,
    maxTurnChars: 350,
    roomLocked: false,
    location: 'Relay Station',
    sceneThreat: 'Frost and scavengers',
    clock: createInitialClock(9, 0),
    weather: inferInitialWeather({
      title: 'Cold Outpost',
      setting: 'Snowbound research station',
      location: 'Relay Station',
      sceneThreat: 'Frost',
    }),
  };
  base.scene = createInitialSceneState(base);
  base.campaignMap = ensureWorldGraph(buildProceduralCampaignMap(base), base);
  return base;
}

function makeCharacter(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  const gear = OCCUPATION_PRESETS.find((o) => o.id === 'paramedic')!.starterGear();
  return {
    accountId: 'a1',
    peerId: 'p1',
    handle: 'alice',
    name: 'Alice',
    persona: 'Paramedic',
    gender: 'female',
    occupation: 'paramedic',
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
    skills: createInitialSkills('paramedic'),
    inventory: gear.map((g) => g.name),
    gear,
    abilities: [],
    ...overrides,
  };
}

describe('Grounded Crafting & Unified Natural-Language Intent Compiler (Phase R3)', () => {
  it('crafts grounded recipes, enforces heat sources, patches damaged clothing, and verifies improvised crafts', () => {
    const baseGear: GearItem[] = [
      {
        id: 'rag-1',
        name: 'Ripped Sheets',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'bandage',
        uses: 2,
        tags: ['rag', 'sheet', 'bandage', 'cloth'],
      },
      {
        id: 'alc-1',
        name: 'Rubbing Alcohol',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'disinfect',
        uses: 1,
        tags: ['alcohol', 'disinfect'],
      },
      {
        id: 'wood-1',
        name: 'Sturdy Wood Plank',
        kind: 'material',
        effect: 'utility',
        uses: 1,
        tags: ['wood', 'plank', 'material'],
      },
      {
        id: 'jacket-1',
        name: 'Heavy Fur Jacket',
        kind: 'clothing',
        effect: 'utility',
        condition: 60,
        equipped: true,
        clothing: {
          slot: 'torso',
          covers: ['Torso_Upper', 'Torso_Lower'],
          insulation: 88,
          waterproof: 58,
          protection: 42,
        },
        tags: ['clothing', 'jacket', 'fur'],
      },
      {
        id: 'water-1',
        name: 'Dirty Water',
        kind: 'water',
        effect: 'utility',
        uses: 1,
        nutrition: { hungerDelta: 0, thirstDelta: -30, tainted: true },
        tags: ['water', 'dirty'],
      },
    ];

    // Boiling water requires heatSource!
    const noHeat = listCraftableRecipes(baseGear, createInitialSkills('mechanic'), { heatSource: false });
    expect(noHeat.find((r) => r.recipe.id === 'clean-boiled-water')?.canCraft).toBe(false);

    const withHeat = executeCraftRecipe({
      recipeId: 'clean-boiled-water',
      gear: baseGear,
      room: { heatSource: true },
    });
    expect(withHeat.ok).toBe(true);
    expect(withHeat.craftedItem?.name).toBe('Clean Boiled Water');

    // Craft Sterilized Bandage
    const sband = executeCraftRecipe({ recipeId: 'sterilized-bandage', gear: baseGear });
    expect(sband.ok).toBe(true);
    expect(sband.craftedItem?.name).toBe('Sterilized Bandage');

    // Patch damaged clothing in place (+35% condition)
    const patched = executeCraftRecipe({ recipeId: 'patch-clothing', gear: baseGear });
    expect(patched.ok).toBe(true);
    expect(patched.gear.find((g) => g.id === 'jacket-1')?.condition).toBe(95);

    // Improvised craft rejects phantom ingredients and accepts genuinely owned ones
    const badImp = applyImprovisedCraft({
      gear: baseGear,
      outputName: 'Molotov',
      ingredientNames: ['gasoline', 'bottle'],
    });
    expect(badImp.ok).toBe(false);

    const okImp = applyImprovisedCraft({
      gear: baseGear,
      outputName: 'Padded Wood Club',
      ingredientNames: ['Wood Plank', 'Ripped Sheets'],
    });
    expect(okImp.ok).toBe(true);
    expect(okImp.craftedItem?.name).toBe('Padded Wood Club');
  });

  it('compiles and executes emergent natural-language intents atomically (give apple, bandage ally, eat, wear, inspect, craft) and enforces room proximity', () => {
    const world = makeWorld();
    const apple: GearItem = {
      id: 'apple-1',
      name: 'Fresh Apple',
      kind: 'food',
      effect: 'utility',
      uses: 1,
      nutrition: { hungerDelta: -25, thirstDelta: -10 },
      tags: ['food', 'apple'],
    };
    const furJacket: GearItem = {
      id: 'fur-1',
      name: 'Heavy Fur Jacket',
      kind: 'clothing',
      effect: 'utility',
      equipped: false,
      condition: 100,
      clothing: {
        slot: 'torso',
        covers: ['Torso_Upper', 'Torso_Lower'],
        insulation: 88,
        waterproof: 58,
        protection: 42,
      },
      tags: ['clothing', 'jacket', 'fur'],
    };

    const alice = makeCharacter({
      accountId: 'a1',
      name: 'Alice',
      currentNodeId: 'node-start',
      needs: { ...createInitialNeeds(), hunger: 70 },
    });
    alice.gear.push(apple, furJacket);

    const woundedBobBody = inflictWound({
      body: createHealthyBody(),
      partId: 'ForeArm_L',
      baseType: 'laceration',
      severity: 2,
      cause: 'Broken glass',
      rng: () => 0.9,
    }).body;
    const bob = makeCharacter({
      accountId: 'a2',
      name: 'Bob',
      currentNodeId: 'node-start',
      body: woundedBobBody,
    });

    // 1. "I give Bob my apple" -> atomic transfer!
    const giveRes = compileAndExecuteTextIntents({
      text: 'I give Bob my apple so he keeps his strength up',
      kind: 'action',
      actor: alice,
      participants: { a1: alice, a2: bob },
      world,
    });
    expect(giveRes.mutated).toBe(true);
    expect(giveRes.actor.gear.some((g) => g.id === 'apple-1')).toBe(false);
    expect(giveRes.updatedPeers.a2.gear.some((g) => g.id === 'apple-1')).toBe(true);

    // 2. Proximity guard: if Bob is in another room, cannot give item or bandage him!
    const farBob = { ...bob, currentNodeId: 'node-1a' };
    const blockedRes = compileAndExecuteTextIntents({
      text: 'I give Bob my apple',
      kind: 'action',
      actor: alice,
      participants: { a1: alice, a2: farBob },
      world,
    });
    expect(blockedRes.mutated).toBe(false);
    expect(blockedRes.warnings[0]).toContain('another room');

    // 3. "I bandage Bob's left forearm" -> consumes Alice's bandage and stops Bob's bleeding!
    const healRes = compileAndExecuteTextIntents({
      text: "I quickly bandage Bob's left forearm",
      kind: 'action',
      actor: alice,
      participants: { a1: alice, a2: bob },
      world,
    });
    expect(healRes.mutated).toBe(true);
    expect(healRes.updatedPeers.a2.body!.bleedingRate).toBe(0);
    expect(healRes.updatedPeers.a2.body!.parts.ForeArm_L.wounds[0].bandaged).toBe(true);

    // 4. "I eat the apple and put on the fur jacket" -> eats apple + equips fur jacket!
    const eatWearRes = compileAndExecuteTextIntents({
      text: 'I eat the apple and put on the fur jacket',
      kind: 'action',
      actor: alice,
      participants: { a1: alice, a2: bob },
      world,
    });
    expect(eatWearRes.mutated).toBe(true);
    expect(eatWearRes.actor.needs!.hunger).toBeLessThan(70);
    expect(eatWearRes.actor.gear.find((g) => g.id === 'fur-1')?.equipped).toBe(true);

    // 5. "I inspect the room for exits" -> uncovers hidden exits on the World Graph!
    const inspectRes = compileAndExecuteTextIntents({
      text: 'I inspect the room carefully and search for exits',
      kind: 'action',
      actor: alice,
      participants: { a1: alice },
      world,
    });
    expect(inspectRes.mutated).toBe(true);
    expect(inspectRes.world.campaignMap?.nodes[0].exits?.some((e) => e.discovered)).toBe(true);
  });
});
