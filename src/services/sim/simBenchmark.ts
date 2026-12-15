import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { buildLiveWorldTruthBlock } from '../llm/promptBuilder';
import { synthesizeEngineOnlyNarration } from '../llm/engineOnlyNarrator';
import { resolveTurnConsequences } from '../rpg/director';
import { inspectActionCapabilities } from '../rpg/loadout';
import { createHealthyBody, inflictWound } from './body';
import { compileAndExecuteTextIntents } from './intentCompiler';
import { executeConsumableItemEffect, tickMetabolismOverMinutes } from './metabolism';
import { createInitialNeeds } from './physiology';
import { createInitialSkills } from './skills';
import { ensureWorldGraph, regenWorldGraphOverMinutes } from './worldGraph';
import { createDefaultWorldSchema } from './worldSchema';

export interface SimBenchmarkCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  durationMs: number;
}

export interface SimBenchmarkReport {
  worldTitle: string;
  ranAt: number;
  totalDurationMs: number;
  passedCount: number;
  totalCount: number;
  estimatedPromptTokens: number;
  checks: SimBenchmarkCheck[];
}

function makeBenchActor(): CharacterProfile {
  return {
    accountId: 'bench-1',
    peerId: 'bench-peer',
    role: 'host',
    handle: 'bench',
    name: 'Bench Survivor',
    color: '#10b981',
    persona: 'Deterministic benchmark survivor',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    primitives: { vitality: 2, speed: 2, charisma: 1, perception: 2 },
    body: createHealthyBody(),
    needs: { ...createInitialNeeds(), thirst: 55, fatigue: 60, pain: 45 },
    bodyTempC: 37,
    inventory: ['Canned Beans', 'Water Bottle', 'Clean Bandages', 'Painkillers'],
    gear: [
      {
        id: 'b-beans',
        name: 'Canned Beans',
        kind: 'consumable',
        effect: 'utility',
        uses: 2,
        tags: ['food', 'canned'],
      },
      {
        id: 'b-water',
        name: 'Water Bottle',
        kind: 'consumable',
        effect: 'utility',
        uses: 2,
        tags: ['drink', 'water'],
      },
      {
        id: 'b-bandage',
        name: 'Clean Bandages',
        kind: 'consumable',
        effect: 'heal',
        uses: 2,
        tags: ['medical', 'bandage'],
      },
      {
        id: 'b-pain',
        name: 'Painkillers',
        kind: 'consumable',
        effect: 'utility',
        uses: 2,
        tags: ['medical', 'pills'],
      },
    ],
    abilities: [],
    skills: createInitialSkills('ranger'),
  };
}

function makeBenchWorld(baseWorld?: WorldConfig | null): WorldConfig {
  const schema = baseWorld?.schema ?? createDefaultWorldSchema();
  const baseMap = baseWorld?.campaignMap ?? {
    sectorNumber: 1,
    source: 'procedural' as const,
    activeNodeId: 'bench-house',
    completed: false,
    goalSummary: 'Benchmark Survival Lifecycle',
    nodes: [
      {
        id: 'bench-house',
        layer: 0,
        lane: 0,
        nextNodeIds: ['bench-forest'],
        kind: 'start' as const,
        title: 'Quiet Suburban House',
        summary: 'Indoor shelter with cabinets and supplies.',
        objectiveLabel: 'Inspect and scavenge',
        threatLabel: 'Infected outside',
        entities: [],
        progressMax: 2,
        visited: true,
        cleared: false,
      },
      {
        id: 'bench-forest',
        layer: 1,
        lane: 0,
        nextNodeIds: [],
        kind: 'loot' as const,
        title: 'Pine Forest Trail',
        summary: 'Natural woods with wild herbs and berries.',
        objectiveLabel: 'Forage safely',
        threatLabel: 'Stray predators',
        entities: [],
        progressMax: 2,
        visited: false,
        cleared: false,
      },
    ],
  };

  const w: WorldConfig = {
    title: baseWorld?.title || 'Benchmark Survival Sandbox',
    setting: baseWorld?.setting || 'Grounded survival simulation.',
    openingScene: baseWorld?.openingScene || 'Start of benchmark.',
    gmInstructions: baseWorld?.gmInstructions || '',
    memoryNotes: '',
    gameMode: 'round_robin',
    triggerMode: 'manual',
    turnTimerSec: 0,
    maxTurnChars: 350,
    roomLocked: false,
    location: baseWorld?.location || 'Quiet Suburban House',
    sceneThreat: baseWorld?.sceneThreat || 'Infected outside',
    scene: {
      sceneNumber: 1,
      objectiveLabel: 'Benchmark',
      objectiveProgress: 0,
      objectiveMax: 2,
      threatLabel: 'Infected outside',
      threatProgress: 0,
      threatMax: 6,
      entities: [],
      phase: 'standard',
      turnsInRoom: 1,
    },
    schema,
    campaignMap: baseMap,
  };
  return {
    ...w,
    campaignMap: ensureWorldGraph(baseMap, w),
  };
}

/**
 * Pure 0ms Simulation Lifecycle Benchmark Runner (No LLM calls).
 * Exercises the exact production modules end-to-end and verifies 8 core invariants:
 * 1. Grounded Room Spot Scavenging
 * 2. Stomach & Nutrient Ingestion + Hydration (Scenario Consumables)
 * 3. Zero Double-Consumption across intentCompiler -> director
 * 4. Painkiller Pain Reduction + Digestion Tick
 * 5. Self-Harm PZ Anatomical Trauma + Objective Block
 * 6. Bandaging Active PZ Wound (with Item + Body Part Name)
 * 7. Renewable Forest vs. Finite Indoor 24h Regeneration
 * 8. Full PromptBuilder + Engine-Only Narrator Token Budget
 */
export function runSimulationLifecycleBenchmark(activeWorld?: WorldConfig | null): SimBenchmarkReport {
  const suiteStart = performance.now();
  const checks: SimBenchmarkCheck[] = [];
  let world = makeBenchWorld(activeWorld);
  let actor = makeBenchActor();

  const runCheck = (id: string, label: string, fn: () => { passed: boolean; detail: string }) => {
    const t0 = performance.now();
    try {
      const res = fn();
      checks.push({
        id,
        label,
        passed: res.passed,
        detail: res.detail,
        durationMs: Number((performance.now() - t0).toFixed(2)),
      });
    } catch (err) {
      checks.push({
        id,
        label,
        passed: false,
        detail: err instanceof Error ? err.message : 'Exception thrown',
        durationMs: Number((performance.now() - t0).toFixed(2)),
      });
    }
  };

  // 1. Grounded Room Spot Scavenging
  runCheck('spots', 'Grounded Room Spot Scavenging', () => {
    const firstSpot = world.campaignMap!.nodes[0].spots?.[0];
    const compiled = compileAndExecuteTextIntents({
      text: firstSpot ? `Search ${firstSpot.name} for supplies` : 'Scavenge this area for supplies',
      kind: 'action',
      actor,
      participants: { [actor.accountId]: actor },
      world,
    });
    actor = compiled.actor;
    world = compiled.world;
    const searchedCount = (world.campaignMap!.nodes[0].spots ?? []).filter((s) => s.searched).length;
    return {
      passed: compiled.mutated && searchedCount >= 1,
      detail: `${compiled.deltas[0]?.summary || 'No delta'} (searched spots: ${searchedCount})`,
    };
  });

  // 2. Stomach & Nutrient Ingestion + Hydration (Scenario Consumables)
  runCheck('stomach', 'Stomach Fill & Hydration (Canned Beans)', () => {
    const beans = actor.gear.find((g) => g.id === 'b-beans')!;
    const beforeFill = actor.needs!.metabolism!.stomachFill;
    const res = executeConsumableItemEffect({ actor, item: beans, schema: world.schema });
    actor = res.actor;
    const afterFill = actor.needs!.metabolism!.stomachFill;
    return {
      passed: afterFill > beforeFill && res.remainingUses === 1,
      detail: `Stomach ${Math.round(beforeFill)}% -> ${Math.round(afterFill)}% · ${res.summary}`,
    };
  });

  // 3. Zero Double-Consumption (intentCompiler -> director)
  runCheck('no_double_consume', 'Zero Double-Consumption (Water Bottle)', () => {
    const beforeThirst = actor.needs!.thirst;
    const compiled = compileAndExecuteTextIntents({
      text: 'i drink water bottle',
      kind: 'action',
      actor,
      participants: { [actor.accountId]: actor },
      world,
    });
    const insp = inspectActionCapabilities({
      content: 'i drink water bottle',
      player: compiled.actor,
      world: compiled.world,
      usedItemId: 'b-water',
    });
    const afterDir = resolveTurnConsequences({
      actor: compiled.actor,
      targetActor: null,
      world: compiled.world,
      actionContent: 'i drink water bottle',
      inspection: insp,
      alreadyConsumedItemId: compiled.consumedItemId,
    });
    actor = afterDir.updatedActor;
    const usesLeft = actor.gear.find((g) => g.id === 'b-water')?.uses ?? 0;
    return {
      passed: usesLeft === 1 && actor.needs!.thirst < beforeThirst,
      detail: `Hydration ${Math.round(100 - beforeThirst)}% -> ${Math.round(100 - actor.needs!.thirst)}% · Uses left: ${usesLeft} (expected 1)`,
    };
  });

  // 4. Painkiller Reduction + 3h Digestion Tick
  runCheck('pain_digest', 'Painkillers & 3h Stomach Digestion Tick', () => {
    const painItem = actor.gear.find((g) => g.id === 'b-pain')!;
    const beforePain = actor.needs!.pain;
    const pRes = executeConsumableItemEffect({ actor, item: painItem, schema: world.schema });
    actor = pRes.actor;
    const fillBeforeTick = actor.needs!.metabolism!.stomachFill;
    const ticked = tickMetabolismOverMinutes({ needs: actor.needs!, minutes: 180 });
    actor = { ...actor, needs: ticked.needs };
    return {
      passed: actor.needs!.pain < beforePain && ticked.needs.metabolism!.stomachFill < fillBeforeTick,
      detail: `Pain ${beforePain} -> ${actor.needs!.pain} · Stomach digested ${Math.round(fillBeforeTick)}% -> ${Math.round(ticked.needs.metabolism!.stomachFill)}%`,
    };
  });

  // 5. Self-Harm PZ Anatomical Trauma + Objective Block
  runCheck('self_harm', 'Self-Harm PZ Trauma & Objective Guard', () => {
    const beforeHp = actor.hp;
    const compiled = compileAndExecuteTextIntents({
      text: '*bangs head into the concrete wall*',
      kind: 'action',
      actor,
      participants: { [actor.accountId]: actor },
      world,
    });
    actor = compiled.actor;
    return {
      passed: compiled.mutated && Boolean(compiled.blockObjectiveProgress) && actor.hp < beforeHp,
      detail: `HP ${beforeHp} -> ${actor.hp} · Open wounds: ${actor.body?.openWoundCount ?? 0} · Obj blocked: ${Boolean(compiled.blockObjectiveProgress)}`,
    };
  });

  // 6. Bandaging Active PZ Wound (Exact Wound + Body Part + Item)
  runCheck('bandage', 'PZ Bandaging & Item/Part Grounding', () => {
    // Ensure a bleeding forearm laceration exists to test bandaging cleanly
    const hit = inflictWound({
      body: actor.body!,
      partId: 'ForeArm_L',
      baseType: 'laceration',
      severity: 2,
      cause: 'Benchmark glass',
    });
    actor = { ...actor, body: hit.body, hp: Math.round(hit.body.overallHealth), condition: 'Wounded' };
    const insp = inspectActionCapabilities({
      content: 'bandage myself',
      player: actor,
      world,
      usedItemId: 'b-bandage',
    });
    const res = resolveTurnConsequences({
      actor,
      targetActor: null,
      world,
      actionContent: 'bandage myself',
      inspection: insp,
    });
    actor = res.updatedActor;
    const summary = res.deltas[0]?.summary || '';
    return {
      passed:
        (actor.body?.bandagedWoundCount ?? 0) > 0 &&
        summary.includes('Clean Bandages'),
      detail: summary,
    };
  });

  // 7. Renewable Biome vs. Finite Indoor 24h Regeneration
  runCheck('renewables', '24h Renewable Biome vs. Finite Indoor Room', () => {
    const mapWithBoth = {
      ...world.campaignMap!,
      nodes: world.campaignMap!.nodes.map((n) => ({
        ...n,
        spots: (n.spots ?? []).map((s) => ({ ...s, searched: true, pickedClean: true })),
      })),
    };
    const regened = regenWorldGraphOverMinutes(mapWithBoth, 24 * 60);
    const finiteNode = regened.nodes.find((n) => !n.renewable);
    const renewNode = regened.nodes.find((n) => n.renewable);
    const finiteOk = !finiteNode || finiteNode.spots!.every((s) => s.searched);
    const renewOk = !renewNode || renewNode.spots!.every((s) => !s.searched);
    return {
      passed: finiteOk && renewOk,
      detail: `Finite indoor stayed searched: ${finiteOk} · Renewable biome refreshed: ${renewOk}`,
    };
  });

  // 8. Full PromptBuilder + 0ms Engine-Only Narrator Token Budget
  let estimatedPromptTokens = 0;
  runCheck('engine_narrator', 'PromptBuilder + 0ms Engine-Only Narrator', () => {
    const truth = buildLiveWorldTruthBlock({
      world,
      participants: [actor],
      speakerMap: new Map(),
      recentDeltas: [
        {
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: 'Benchmark turn settled cleanly.',
        },
      ],
    });
    const out = synthesizeEngineOnlyNarration([
      { role: 'system', content: truth },
      { role: 'user', content: 'Benchmark verify turn' },
    ]);
    estimatedPromptTokens = out.estimatedPromptTokens;
    return {
      passed: out.text.includes('Engine-Only Benchmark') && out.estimatedPromptTokens > 20,
      detail: `~${out.estimatedPromptTokens} tokens (${out.promptChars} chars) synthesized in 0ms`,
    };
  });

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    worldTitle: world.title,
    ranAt: Date.now(),
    totalDurationMs: Number((performance.now() - suiteStart).toFixed(2)),
    passedCount,
    totalCount: checks.length,
    estimatedPromptTokens,
    checks,
  };
}
