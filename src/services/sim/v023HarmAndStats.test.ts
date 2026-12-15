import { describe, expect, it } from 'vitest';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { auditNarrationConsistencyFast, judgePreRollAction } from '../decision/client';
import { buildLiveWorldTruthBlock } from '../llm/promptBuilder';
import { extractGmSceneUpdate, resolveTurnConsequences } from '../rpg/director';
import { inspectActionCapabilities } from '../rpg/loadout';
import { computeCharacterRollModifiers, detectDeliberateHarmIntent, parseGmResponseWithChoices } from '../rpg/mechanics';
import { createHealthyBody, inflictWound } from './body';
import { compileAndExecuteTextIntents } from './intentCompiler';
import { executeConsumableItemEffect } from './metabolism';
import { createInitialNeeds } from './physiology';
import { runSimulationLifecycleBenchmark } from './simBenchmark';
import { createInitialSkills } from './skills';
import { generateRoomSpotsForNode, inferNodeRenewable, regenWorldGraphOverMinutes } from './worldGraph';
import { createDefaultWorldSchema } from './worldSchema';

function makeActor(id: string, name: string, overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: id,
    peerId: `peer-${id}`,
    role: id === 'a1' ? 'host' : 'guest',
    handle: name.toLowerCase().replace(/\s+/g, ''),
    name,
    color: '#f59e0b',
    persona: 'Survivor',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    primitives: { vitality: 2, speed: 2, charisma: 1, perception: 1 },
    body: createHealthyBody(),
    needs: createInitialNeeds(),
    bodyTempC: 37,
    inventory: ['Clean Bandages'],
    gear: [
      {
        id: 'item-bandage',
        name: 'Clean Bandages',
        kind: 'consumable',
        effect: 'heal',
        uses: 2,
        tags: ['medical', 'bandage'],
      },
    ],
    abilities: [],
    skills: createInitialSkills('ranger'),
    ...overrides,
  };
}

function makeWorld(): WorldConfig {
  return {
    title: 'Ohio River Quarantine',
    setting: 'Grounded zombie survival.',
    openingScene: 'Sirens wail.',
    gmInstructions: '',
    memoryNotes: '',
    gameMode: 'round_robin',
    triggerMode: 'manual',
    turnTimerSec: 0,
    maxTurnChars: 350,
    roomLocked: false,
    location: 'Quiet Suburban House',
    sceneThreat: 'Infected outside',
    scene: {
      sceneNumber: 1,
      objectiveLabel: 'Secure the house',
      objectiveProgress: 0,
      objectiveMax: 2,
      threatLabel: 'Infected outside',
      threatProgress: 0,
      threatMax: 6,
      entities: [],
      phase: 'standard',
      turnsInRoom: 1,
    },
    schema: createDefaultWorldSchema(),
  };
}

describe('v0.23.5 Semantic Harm, Unified Primitives, Bandaging & Stamina Rest', () => {
  it('inflicts real PZ anatomical trauma on self-harm and blocks +1 Objective', () => {
    const world = makeWorld();
    const actor = makeActor('a1', 'Dddadad');

    const harm = detectDeliberateHarmIntent({ text: '*kills self*' });
    expect(harm.kind).toBe('self_harm');
    expect(harm.lethalAttempt).toBe(true);

    const compiled = compileAndExecuteTextIntents({
      text: '*kills self*',
      kind: 'action',
      actor,
      participants: { a1: actor },
      world,
    });

    expect(compiled.mutated).toBe(true);
    expect(compiled.blockObjectiveProgress).toBe(true);
    expect(compiled.actor.hp).toBeLessThan(100);
    expect(compiled.actor.body?.openWoundCount ?? 0).toBeGreaterThan(0);

    const inspection = inspectActionCapabilities({
      content: '*kills self*',
      player: compiled.actor,
      world,
    });
    const res = resolveTurnConsequences({
      actor: compiled.actor,
      targetActor: null,
      world,
      actionContent: '*kills self*',
      inspection,
      blockObjectiveProgress: compiled.blockObjectiveProgress,
    });
    expect(res.updatedScene.objectiveProgress).toBe(0);
  });

  it('inflicts Head trauma on BOTH players during mutual head-banging harm', () => {
    const world = makeWorld();
    const a1 = makeActor('a1', 'Dddadad');
    const a2 = makeActor('a2', 'Roberta Fawkwad');

    const compiled = compileAndExecuteTextIntents({
      text: '*attempts suicide with Roberta Fawkwad by banging our heads into the concrete killing us*',
      kind: 'action',
      actor: a1,
      participants: { a1, a2 },
      world,
      targetAccountId: 'a2',
    });

    expect(compiled.mutated).toBe(true);
    expect(compiled.actor.hp).toBeLessThan(100);
    expect(compiled.actor.body?.parts.Head.wounds.length).toBeGreaterThan(0);
    expect(compiled.updatedPeers['a2']).toBeDefined();
    expect(compiled.updatedPeers['a2'].hp).toBeLessThan(100);
    expect(compiled.updatedPeers['a2'].body?.parts.Head.wounds.length).toBeGreaterThan(0);
  });

  it('does not waste Clean Bandages at 100/100 HP, but dresses wounds when injured', () => {
    const world = makeWorld();
    const healer = makeActor('a1', 'Roberta');
    const healthyTarget = makeActor('a2', 'Dddadad');

    const inspHealthy = inspectActionCapabilities({
      content: 'bandage Dddadad',
      player: healer,
      world,
      usedItemId: 'item-bandage',
    });
    const resHealthy = resolveTurnConsequences({
      actor: healer,
      targetActor: healthyTarget,
      world,
      actionContent: 'bandage Dddadad',
      inspection: inspHealthy,
    });
    expect(resHealthy.updatedActor.gear[0].uses).toBe(2);
    expect(resHealthy.deltas[0].summary).toContain('no Clean Bandages wasted');

    // Now wound the target and bandage them
    const woundedBody = inflictWound({
      body: createHealthyBody(),
      partId: 'ForeArm_L',
      baseType: 'laceration',
      severity: 2,
      cause: 'Broken glass',
    }).body;
    const woundedTarget = makeActor('a2', 'Dddadad', {
      body: woundedBody,
      hp: Math.round(woundedBody.overallHealth),
      condition: 'Wounded',
    });
    const resWounded = resolveTurnConsequences({
      actor: healer,
      targetActor: woundedTarget,
      world,
      actionContent: 'bandage Dddadad',
      inspection: inspHealthy,
    });
    expect(resWounded.updatedActor.gear[0].uses).toBe(1);
    expect(resWounded.updatedTargetActor?.body?.bandagedWoundCount).toBeGreaterThan(0);
  });

  it('restores real 0-100 Stamina on Pass instead of +1 legacy energy', () => {
    const world = makeWorld();
    const tiredActor = makeActor('a1', 'Roberta', {
      needs: { ...createInitialNeeds(), exertion: 40, fatigue: 10 },
    });
    const insp = inspectActionCapabilities({ content: '', player: tiredActor, world });
    const res = resolveTurnConsequences({
      actor: tiredActor,
      targetActor: null,
      world,
      inspection: insp,
      isPass: true,
    });
    expect(res.deltas[0].energyDelta).toBeGreaterThanOrEqual(10);
    expect(res.deltas[0].summary).toContain('Stamina');
  });

  it('computes roll modifiers strictly from Universal Primitives without double-counting legacy stats', () => {
    const fragileActor = makeActor('a1', 'Fragile', {
      primitives: { vitality: 0, speed: 2, charisma: 2, perception: 2 },
      stats: { body: -1, mind: 1, craft: 1 },
    });
    const mods = computeCharacterRollModifiers({
      player: fragileActor,
      category: 'Combat',
      actionText: 'I swing my crowbar',
    });
    // Only ONE -1 Low VIT modifier, never -2 from legacy body + Low VIT double-counting
    const vitMods = mods.filter((m) => m.value < 0);
    expect(vitMods).toHaveLength(1);
    expect(vitMods[0].label).toBe('Low VIT');
  });

  it('flags phantom death narration when a player is alive at 100 HP', () => {
    const world = makeWorld();
    const alive = makeActor('a1', 'Dddadad', { hp: 100 });
    const audit = auditNarrationConsistencyFast({
      world,
      participants: [alive],
      recentDeltas: [],
      gmProse: "Dddadad's body lies crumpled near the hallway linen closet.",
    });
    expect(audit.hasDrift).toBe(true);
    expect(audit.correctionNote).toContain('ALIVE at 100/100 HP');
  });

  it('gives GM exact wound type, body part, and item used during healing & sensory prompt', () => {
    const world = makeWorld();
    const healer = makeActor('a1', 'Roberta');
    const woundedBody = inflictWound({
      body: createHealthyBody(),
      partId: 'ForeArm_L',
      baseType: 'laceration',
      severity: 2,
      cause: 'Broken glass',
    }).body;
    const wounded = makeActor('a2', 'Dddadad', {
      body: woundedBody,
      hp: Math.round(woundedBody.overallHealth),
      condition: 'Wounded',
    });

    const truthBefore = buildLiveWorldTruthBlock({
      world,
      participants: [healer, wounded],
      speakerMap: new Map(),
      recentDeltas: [],
    });
    expect(truthBefore).toContain('Left Forearm: Jagged Laceration');
    expect(truthBefore).toContain('bleeding, unbandaged');

    const insp = inspectActionCapabilities({
      content: 'bandage Dddadad',
      player: healer,
      world,
      usedItemId: 'item-bandage',
    });
    const res = resolveTurnConsequences({
      actor: healer,
      targetActor: wounded,
      world,
      actionContent: 'bandage Dddadad',
      inspection: insp,
    });
    expect(res.deltas[0].summary).toContain('Jagged Laceration');
    expect(res.deltas[0].summary).toContain('Left Forearm');
    expect(res.deltas[0].summary).toContain('Clean Bandages');
  });

  it('honors decision-model semanticHarmHint even when phrasing has no hardcoded harm keywords', () => {
    const world = makeWorld();
    const actor = makeActor('a1', 'Dddadad');
    const compiled = compileAndExecuteTextIntents({
      text: '*leans quietly into the spinning industrial blades*',
      kind: 'action',
      actor,
      participants: { a1: actor },
      world,
      semanticHarmHint: 'self',
    });
    expect(compiled.mutated).toBe(true);
    expect(compiled.blockObjectiveProgress).toBe(true);
    expect(compiled.actor.hp).toBeLessThan(100);
  });

  it('generates grounded room loot spots and strips inline DIRECTOR/CHOICES leaks cleanly', () => {
    const spots = generateRoomSpotsForNode({
      id: 'node-house',
      title: 'Quiet Suburban House, Elmwood Heights',
      kind: 'start',
    });
    expect(spots.length).toBeGreaterThanOrEqual(3);
    expect(spots.some((s) => s.name === 'Kitchen Cabinets')).toBe(true);

    const leaked =
      'The hatch slams shut behind him. Noise meter: +5. Stress: 21/100 — Lingering. DIRECTOR: PHASE: standard; MECHANIC: Noise +5. CHOICES: 1. Investigate stairwell; 2. Check elevator.';
    const afterChoices = parseGmResponseWithChoices(leaked, ['bob']);
    const afterDirector = extractGmSceneUpdate(afterChoices.content);
    expect(afterDirector.cleanedProse).toBe('The hatch slams shut behind him.');
  });

  it('updates Stomach Fill, Hydration, Pain, and Stress for scenario consumable items with zero double-consumption', () => {
    const world = makeWorld();
    const beans = {
      id: 'item-canned-beans',
      name: 'Canned Beans',
      kind: 'consumable' as const,
      effect: 'utility' as const,
      uses: 2,
      tags: ['food', 'canned'],
    };
    const water = {
      id: 'item-water-bottle',
      name: 'Water Bottle',
      kind: 'consumable' as const,
      effect: 'utility' as const,
      uses: 2,
      tags: ['drink', 'water'],
    };
    const painkillers = {
      id: 'item-painkillers',
      name: 'Painkillers',
      kind: 'consumable' as const,
      effect: 'utility' as const,
      uses: 3,
      tags: ['medical', 'pills'],
    };
    const actor = makeActor('a1', 'Bob', {
      needs: { ...createInitialNeeds(), thirst: 60, pain: 50 },
      gear: [beans, water, painkillers],
      inventory: ['Canned Beans', 'Water Bottle', 'Painkillers'],
    });

    // Eat Canned Beans -> fills stomach & queues calories/protein
    const ate = executeConsumableItemEffect({ actor, item: beans, schema: world.schema });
    expect(ate.actor.needs!.metabolism!.stomachFill).toBeGreaterThan(25);
    expect(ate.remainingUses).toBe(1);
    expect(ate.summary).toContain('[1 left]');

    // Drink Water Bottle via intentCompiler -> boosts Hydration & Stomach, and director does NOT double-consume!
    const compiled = compileAndExecuteTextIntents({
      text: 'i drink water bottle',
      kind: 'action',
      actor: ate.actor,
      participants: { a1: ate.actor },
      world,
    });
    expect(compiled.consumedItemId).toBe('item-water-bottle');
    expect(compiled.actor.needs!.thirst).toBeLessThan(60);
    expect(compiled.actor.gear.find((g) => g.id === 'item-water-bottle')?.uses).toBe(1);

    const insp = inspectActionCapabilities({
      content: 'i drink water bottle',
      player: compiled.actor,
      world,
      usedItemId: 'item-water-bottle',
    });
    const afterDir = resolveTurnConsequences({
      actor: compiled.actor,
      targetActor: null,
      world,
      actionContent: 'i drink water bottle',
      inspection: insp,
      alreadyConsumedItemId: compiled.consumedItemId,
    });
    // Still 1 left (NOT double-consumed to 0!)
    expect(afterDir.updatedActor.gear.find((g) => g.id === 'item-water-bottle')?.uses).toBe(1);

    // Take Painkillers -> lowers pain
    const pained = executeConsumableItemEffect({
      actor: afterDir.updatedActor,
      item: painkillers,
      schema: world.schema,
    });
    expect(pained.actor.needs!.pain).toBeLessThan(50);
  });

  it('short-circuits routine drinking and sleeping (with typos) to no-roll and renews only renewable biomes', async () => {
    const world = makeWorld();
    const actor = makeActor('a1', 'Bob');
    const settings = {
      provider: 'heuristic' as const,
      onnxModel: '',
      apiBaseUrl: '',
      apiKey: '',
      apiModel: '',
      driftGateEnabled: false,
    };

    const drinkJudge = await judgePreRollAction({
      world,
      player: actor,
      kind: 'action',
      content: 'i drink water canteen',
      settings,
    });
    expect(drinkJudge.requiresRoll).toBe(false);

    const sleepJudge = await judgePreRollAction({
      world,
      player: actor,
      kind: 'action',
      content: 'i sleep fo 7 hours',
      settings,
    });
    expect(sleepJudge.requiresRoll).toBe(false);

    // Renewable forest refreshes spots after 24h; finite house stays picked clean!
    expect(inferNodeRenewable({ title: 'Pine Forest Trail', summary: 'Dense woods' })).toBe(true);
    expect(inferNodeRenewable({ title: 'Quiet Suburban House', summary: 'Indoor home' })).toBe(false);

    const regened = regenWorldGraphOverMinutes(
      {
        sectorNumber: 1,
        source: 'procedural',
        activeNodeId: 'n-forest',
        completed: false,
        goalSummary: 'Survive',
        nodes: [
          {
            id: 'n-forest',
            layer: 0,
            lane: 0,
            nextNodeIds: [],
            kind: 'loot',
            title: 'Pine Forest',
            summary: 'Woods',
            objectiveLabel: 'Forage',
            threatLabel: 'Wolves',
            entities: [],
            progressMax: 2,
            visited: true,
            cleared: true,
            renewable: true,
            renewHours: 24,
            scavengeResource: 0,
            scavengeMax: 60,
            spots: [{ id: 's1', name: 'Berry Bush', category: 'food', searched: true, pickedClean: true }],
          },
          {
            id: 'n-house',
            layer: 0,
            lane: 1,
            nextNodeIds: [],
            kind: 'start',
            title: 'Quiet Suburban House',
            summary: 'Indoor house',
            objectiveLabel: 'Secure',
            threatLabel: 'Dead',
            entities: [],
            progressMax: 2,
            visited: true,
            cleared: true,
            renewable: false,
            scavengeResource: 0,
            scavengeMax: 60,
            spots: [{ id: 's2', name: 'Kitchen Cabinets', category: 'food', searched: true, pickedClean: true }],
          },
        ],
      },
      24 * 60
    );
    expect(regened.nodes[0].spots![0].searched).toBe(false);
    expect(regened.nodes[1].spots![0].searched).toBe(true);
  });

  it('passes all 8 invariants in the Pure Engine (No-LLM) Lifecycle Benchmark', () => {
    const report = runSimulationLifecycleBenchmark(makeWorld());
    expect(report.totalCount).toBe(8);
    expect(report.checks.filter((c) => !c.passed)).toEqual([]);
    expect(report.passedCount).toBe(8);
    expect(report.estimatedPromptTokens).toBeGreaterThan(20);
  });

  it('honors Decision Model semanticActionIntent on creative non-regex phrasing', () => {
    const baseWorld = makeWorld();
    const worldWithMap: WorldConfig = {
      ...baseWorld,
      campaignMap: {
        sectorNumber: 1,
        source: 'procedural',
        activeNodeId: 'n1',
        completed: false,
        goalSummary: 'Survive',
        nodes: [
          {
            id: 'n1',
            layer: 0,
            lane: 0,
            nextNodeIds: [],
            kind: 'start',
            title: 'Quiet Suburban House',
            summary: 'Indoor house',
            objectiveLabel: 'Secure',
            threatLabel: 'Dead',
            entities: [],
            progressMax: 2,
            visited: true,
            cleared: false,
            scavengeResource: 80,
            scavengeMax: 80,
            spots: [{ id: 's1', name: 'Kitchen Pantry', category: 'food', searched: false }],
          },
        ],
      },
    };
    const tiredActor = makeActor('a1', 'Patz', {
      currentNodeId: 'n1',
      needs: { ...createInitialNeeds(), fatigue: 55, exertion: 40 },
    });

    // 1. Creative phrasing for rest/sleep without "sleep/nap/rest" keywords
    const restRes = compileAndExecuteTextIntents({
      text: 'I curl up under the desk and close my eyes for a couple hours',
      kind: 'action',
      actor: tiredActor,
      participants: { a1: tiredActor },
      world: worldWithMap,
      semanticActionIntent: 'rest_sleep',
    });
    expect(restRes.mutated).toBe(true);
    expect(restRes.skipMicroEvent).toBe(true);
    expect(restRes.extraMinutes).toBeGreaterThanOrEqual(60);
    expect(restRes.actor.needs!.fatigue).toBeLessThan(55);

    // 2. Creative phrasing for scavenging without "scavenge/loot/forage/search" keywords
    const lootRes = compileAndExecuteTextIntents({
      text: 'I see if anything useful was left behind in the drawers',
      kind: 'action',
      actor: tiredActor,
      participants: { a1: tiredActor },
      world: worldWithMap,
      semanticActionIntent: 'search_loot',
    });
    expect(lootRes.mutated).toBe(true);
    expect(lootRes.deltas.length).toBeGreaterThan(0);
    expect(lootRes.deltas.some((d) => /scavenged|pantry|nothing|found|empty|picked|searched|house/i.test(d.summary))).toBe(true);
  });
});
