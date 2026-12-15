import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { buildRpgPrompt } from '../llm/promptBuilder';
import { buildProceduralCampaignMap } from '../rpg/campaignMap';
import { resolveTurnConsequences } from '../rpg/director';
import { inspectActionCapabilities } from '../rpg/loadout';
import { validateGmOutput } from '../rpg/validator';
import { createHealthyBody, inflictWound } from './body';
import { createInitialClock, formatWorldClock, inferInitialWeather } from './clock';
import { enterCombat, resolveCombatTurn } from './combat';
import { executeCraftRecipe } from './crafting';
import { sanitizeJobDef, sanitizeRecurringBillDef } from './ecosystem';
import { evaluateWorldGoals } from './goals';
import { compileAndExecuteTextIntents } from './intentCompiler';
import { seedWorldNpcs } from './npcs';
import { createInitialNeeds } from './physiology';
import { buildTurnOrderRibbonSlots } from './primitives';
import { evaluateWorldRules } from './rules';
import {
  buildOrUpgradeFacility,
  claimSafehouse,
  computeRoomFacilityModifiers,
  getActiveFacilityCatalog,
  stashDepositItem,
} from './safehouse';
import { evaluateScenarioDepth } from './scenarioGrader';
import { mergeWorldSchemaPatch, parseAndLintSchemaPaste } from './schemaPatch';
import { advanceSimulationTime } from './simTick';
import { createInitialSkills } from './skills';
import { applyNpcSocialReaction, getNpcDisplayNameForActor, getNpcTrustForActor } from './socialFeelings';
import {
  ensureWorldGraph,
  getFogSafeNodeDisplay,
  hasActiveLightInRoom,
  inspectRoomFeature,
  scavengeCurrentRoom,
} from './worldGraph';
import { checkForecastAccess, createDefaultWorldSchema, ensureCharacterMeters } from './worldSchema';

const QA_SCENARIO_RAW = fs.readFileSync(
  path.resolve(__dirname, '__fixtures__/qaMasterScenario.json'),
  'utf8'
);

function buildQaWorldAndActor(): { world: WorldConfig; actor: CharacterProfile; peer: CharacterProfile } {
  const parsed = parseAndLintSchemaPaste(QA_SCENARIO_RAW);
  expect(parsed.ok).toBe(true);
  const schema = mergeWorldSchemaPatch(createDefaultWorldSchema(), parsed.schemaPatch, 'merge');
  const baseWorld: WorldConfig = {
    title: parsed.worldTextPatch?.title || 'Blackwater Quarantine (QA Suite)',
    setting: parsed.worldTextPatch?.setting || '',
    openingScene: parsed.worldTextPatch?.openingScene || '',
    location: parsed.worldTextPatch?.location || 'Elmwood Clinic Basement',
    sceneThreat: parsed.worldTextPatch?.sceneThreat || 'Failing backup generator',
    memoryNotes: parsed.worldTextPatch?.memoryNotes || '',
    gmInstructions: '',
    gameMode: 'round_robin',
    triggerMode: 'all_acted',
    turnTimerSec: 90,
    maxTurnChars: 350,
    roomLocked: false,
    dicePreset: '2d6',
    schema,
    clock: createInitialClock(8, 30),
  };
  const map = ensureWorldGraph(buildProceduralCampaignMap(baseWorld), baseWorld);
  const startNodeId = map.activeNodeId;
  const world: WorldConfig = {
    ...baseWorld,
    campaignMap: map,
    weather: inferInitialWeather(baseWorld),
    npcs: seedWorldNpcs(baseWorld, map),
    scene: {
      sceneNumber: 1,
      objectiveLabel: 'Secure Elmwood Clinic Basement',
      objectiveProgress: 0,
      objectiveMax: 2,
      threatLabel: baseWorld.sceneThreat,
      threatProgress: 0,
      threatMax: 6,
      entities: [],
      phase: 'standard',
      turnsInRoom: 0,
    },
  };

  const makeChar = (id: string, name: string): CharacterProfile => ({
    accountId: id,
    peerId: `peer-${id}`,
    role: 'host',
    name,
    handle: name.toLowerCase(),
    persona: 'Grounded survivor',
    color: '#f59e0b',
    occupation: 'paramedic',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    body: createHealthyBody(),
    needs: createInitialNeeds(),
    skills: createInitialSkills('paramedic'),
    customMeters: ensureCharacterMeters(undefined, schema),
    wallet: schema.currency?.startingBalance ?? 75,
    currentNodeId: startNodeId,
    inventory: ['Purified Water Bottle', 'Water Canteen', 'Smoked Beef Jerky', 'Sterile Bandages', 'Hand Flashlight', 'Ripped Sheets', 'Alcohol Wipes'],
    gear: [
      { id: 'item-purified-water', name: 'Purified Water Bottle', kind: 'consumable', effect: 'utility', uses: 2, tags: ['drink', 'water'] },
      { id: 'item-canteen', name: 'Water Canteen', kind: 'consumable', effect: 'utility', uses: 3, tags: ['drink', 'water'] },
      { id: 'item-jerky', name: 'Smoked Beef Jerky', kind: 'consumable', effect: 'utility', uses: 2, tags: ['food', 'protein', 'jerky'] },
      { id: 'item-bandage', name: 'Sterile Bandages', kind: 'consumable', effect: 'heal', uses: 3, medicalAction: 'bandage', tags: ['medical', 'bandage'] },
      { id: 'item-flashlight', name: 'Hand Flashlight', kind: 'light', effect: 'utility', equipped: false, lightMinutes: 120, tags: ['light', 'flashlight'] },
      { id: 'item-sheets', name: 'Ripped Sheets', kind: 'material', effect: 'utility', uses: 2, tags: ['cloth', 'material'] },
      { id: 'item-alcohol', name: 'Alcohol Wipes', kind: 'consumable', effect: 'utility', uses: 2, tags: ['alcohol', 'medical'] },
      { id: 'item-scrap', name: 'Salvaged Scrap', kind: 'material', effect: 'utility', uses: 4, tags: ['metal', 'scrap', 'wood', 'material'] },
    ],
    abilities: [],
    stats: { body: 2, mind: 2, craft: 2 },
    primitives: { vitality: 2, speed: 2, charisma: 1, perception: 2 },
  });

  return { world, actor: makeChar('p1', 'Tester'), peer: makeChar('p2', 'Ally') };
}

describe('Full 6-Domain Simulation & Grounding Audit (QA Master Scenario)', () => {
  it('Domain 6 (#18): parses occupations (name/skills), customFacilities, jobs & bills and grades Rank S', () => {
    const parsed = parseAndLintSchemaPaste(QA_SCENARIO_RAW);
    expect(parsed.ok).toBe(true);
    const schema = mergeWorldSchemaPatch(createDefaultWorldSchema(), parsed.schemaPatch, 'merge');
    expect(schema.occupations?.length).toBe(3);
    expect(schema.occupations?.some((o) => o.label === 'River Scout')).toBe(true);
    expect(schema.facilities?.length).toBeGreaterThanOrEqual(2);
    expect(schema.jobs?.[0]?.payPerShift).toBe(25);
    expect(schema.recurringBills?.[0]?.everyNDays).toBe(2);

    const report = evaluateScenarioDepth(schema, {
      title: parsed.worldTextPatch?.title,
      setting: parsed.worldTextPatch?.setting,
      openingScene: parsed.worldTextPatch?.openingScene,
    });
    expect(report.total).toBeGreaterThanOrEqual(90);
    expect(report.grade).toBe('S');

    // Direct alias sanity check
    expect(sanitizeJobDef({ title: 'Night Watch', payMoney: 40, minutesSpent: 60 })?.payPerShift).toBe(40);
    expect(sanitizeRecurringBillDef({ label: 'Rent', amount: 50, everyDays: 3 })?.everyNDays).toBe(3);
  });

  it('Domain 2 (#5–#7): clock, gated forecast, Fog-of-War, unique exits, darkness & scavenging', () => {
    const { world, actor } = buildQaWorldAndActor();
    const startNode = world.campaignMap!.nodes.find((n) => n.id === world.campaignMap!.activeNodeId)!;

    // 1. Forecast is LOCKED without NOAA Weather Radio or ham_radio facility
    const lockedForecast = checkForecastAccess(world, actor, startNode);
    expect(lockedForecast.unlocked).toBe(false);
    expect(lockedForecast.config.lockedHint).toMatch(/radio/i);

    // 2. Carrying a radio-tagged item unlocks forecast immediately
    const actorWithRadio: CharacterProfile = {
      ...actor,
      gear: [...actor.gear, { id: 'qa-weather-radio', name: 'NOAA Weather Radio', kind: 'tool', effect: 'utility', tags: ['radio', 'forecast'] }],
    };
    const unlockedForecast = checkForecastAccess(world, actorWithRadio, startNode);
    expect(unlockedForecast.unlocked).toBe(true);

    // 3. Unique forward exit passageLabels per room + Fog-of-War hides unvisited node titles
    for (const node of world.campaignMap!.nodes) {
      const forwardLabels = (node.exits ?? [])
        .filter((e) => node.nextNodeIds.includes(e.toNodeId))
        .map((e) => e.passageLabel);
      expect(new Set(forwardLabels).size).toBe(forwardLabels.length);
    }
    const unvisited = world.campaignMap!.nodes.find((n) => !n.visited && !n.scouted);
    if (unvisited) {
      const fogDisp = getFogSafeNodeDisplay(unvisited, null);
      expect(fogDisp.revealed).toBe(false);
      expect(fogDisp.title).not.toBe(unvisited.title);
    }

    // 4. Darkness check flips from pitch-dark to lit when Hand Flashlight is equipped
    const darkRoom = { ...startNode, lightLevel: 'dark' as const };
    expect(hasActiveLightInRoom({ p1: actor }, darkRoom, 'day')).toMatchObject({ isDark: true, hasLight: false });
    const litActor: CharacterProfile = {
      ...actor,
      gear: actor.gear.map((g) => (g.id === 'item-flashlight' ? { ...g, equipped: true } : g)),
    };
    expect(hasActiveLightInRoom({ p1: litActor }, darkRoom, 'day')).toMatchObject({ isDark: true, hasLight: true });

    // 5. Inspecting & scavenging mutate canonical worldGraph cleanly
    const insp = inspectRoomFeature({ map: world.campaignMap!, actor });
    expect(insp.summary.length).toBeGreaterThan(5);
    const scav = scavengeCurrentRoom({
      map: insp.map,
      actor: insp.actor,
      participants: { p1: insp.actor },
      daylight: 'day',
      currentMinute: world.clock!.totalMinutes,
      schema: world.schema,
    });
    expect(scav.summary.length).toBeGreaterThan(5);

    // 6. Master simulation tick advances clock cleanly
    const ticked = advanceSimulationTime({
      world,
      participants: { p1: actor },
      minutes: 45,
    });
    expect(ticked.world.clock!.totalMinutes).toBe(world.clock!.totalMinutes + 45);
    expect(formatWorldClock(ticked.world.clock)).toBe('Day 1 · 09:15');
  });

  it('Domain 3 (#8–#10): safehouse claim/facility/stash, crafting & world goals', () => {
    const { world, actor } = buildQaWorldAndActor();
    const startId = world.campaignMap!.activeNodeId;
    // Mark starting room cleared so it can be claimed as a safehouse
    const clearedMap = {
      ...world.campaignMap!,
      nodes: world.campaignMap!.nodes.map((n) => (n.id === startId ? { ...n, cleared: true } : n)),
    };

    const claimed = claimSafehouse({ map: clearedMap, nodeId: startId, actor });
    expect(claimed.ok).toBe(true);

    const catalog = getActiveFacilityCatalog(world.schema);
    const beddingDef = catalog.find((f) => f.id === 'bedding')!;
    expect(beddingDef).toBeDefined();
    const built = buildOrUpgradeFacility({
      map: claimed.map,
      nodeId: startId,
      facilityDef: beddingDef,
      paymentMode: 'money',
      catalog,
      actor: { ...actor, wallet: 500 },
    });
    expect(built.ok).toBe(true);
    const updatedNode = built.map.nodes.find((n) => n.id === startId)!;
    const mods = computeRoomFacilityModifiers(updatedNode, catalog);
    expect(mods.restRecoveryBonus).toBeGreaterThan(0);

    // Stash deposit moves item out of gear into base stash
    const deposited = stashDepositItem({
      map: built.map,
      nodeId: startId,
      actor: built.actor,
      itemId: 'item-jerky',
      catalog,
    });
    expect(deposited.ok).toBe(true);
    expect(deposited.actor.gear.some((g) => g.id === 'item-jerky')).toBe(false);

    // Crafting Sterilized Bandage consumes Ripped Sheets + Alcohol Wipes
    const crafted = executeCraftRecipe({
      recipeId: 'sterilized-bandage',
      gear: actor.gear,
      skills: actor.skills,
      room: updatedNode,
    });
    expect(crafted.ok).toBe(true);
    expect(crafted.craftedItem?.name).toMatch(/sterilized/i);

    // World Goals evaluation tracks survive_days cleanly
    const day1Goals = evaluateWorldGoals({
      goals: world.schema!.goals!,
      world,
      participants: [actor],
      clock: createInitialClock(8, 30),
    });
    expect(day1Goals.goals.find((g) => g.title.includes('3 Days'))?.status).toBe('active');
    const completedDay3 = evaluateWorldGoals({
      goals: world.schema!.goals!,
      world,
      participants: [actor],
      clock: { totalMinutes: 3 * 1440, day: 3, hour: 8, minute: 30 },
    });
    expect(completedDay3.goals.find((g) => g.title.includes('3 Days'))?.status).toBe('completed');
  });

  it('Domain 4 (#11–#13): NPC fog-of-war, multi-actor social feelings isolation & combat victory', () => {
    const { world, actor, peer } = buildQaWorldAndActor();
    const elena = world.npcs!.find((n) => n.name === 'Elena Vance');
    const gus = world.npcs!.find((n) => n.name === 'Gus Dalton');
    expect(elena).toBeDefined();
    expect(gus).toBeDefined();

    // Gus starts unintroduced -> masked as Stranger (Pawn Shop Trader)
    expect(getNpcDisplayNameForActor(gus!, actor.accountId)).toMatch(/^Stranger \(/);

    // Multi-actor trust isolation: Player 1 insulting Elena does NOT poison Player 2's fresh trust
    const insultRes = applyNpcSocialReaction({
      npcs: world.npcs!,
      targetNameOrId: elena!.id,
      text: 'shut up you useless idiot',
      actor,
      clockTotalMinutes: 515,
    });
    const updatedElena = insultRes.npcs.find((n) => n.id === elena!.id)!;
    expect(getNpcTrustForActor(updatedElena, actor.accountId)).toBeLessThan(
      getNpcTrustForActor(elena!, actor.accountId)
    );
    expect(getNpcTrustForActor(updatedElena, peer.accountId)).toBeGreaterThanOrEqual(10);

    // Tactical Combat: ambush -> defeat enemy -> clears ambush & completes objective
    const combatNode = world.campaignMap!.nodes.find((n) => (n.enemies ?? []).length > 0)!;
    expect(combatNode).toBeDefined();
    const ambushWorld: WorldConfig = {
      ...world,
      scene: { ...world.scene!, phase: 'ambush' },
    };
    const entered = enterCombat(ambushWorld, combatNode.id, 'enemy_ambush');
    expect(entered.entered).toBe(true);
    let cWorld = entered.world;
    let cActor: CharacterProfile = { ...actor, currentNodeId: combatNode.id };
    for (let i = 0; i < 6 && cWorld.combat?.active; i += 1) {
      const turn = resolveCombatTurn({
        world: cWorld,
        actor: cActor,
        actionKind: 'strike',
        roll: {
          dice: [4, 4],
          total: 8,
          calledNumber: 8,
          band: 'crit',
          label: 'Critical Bullseye!',
          category: 'Combat',
          modifiers: [],
        },
        coopBonus: 0,
        weaponBonus: 2,
      });
      cWorld = turn.world;
      cActor = turn.actor;
    }
    expect(Boolean(cWorld.combat?.active)).toBe(false);
    expect(cWorld.scene?.phase).toBe('breather');
  });

  it('Domain 5 & 6 (#14–#17): wound rules reveal hidden Infection, zero double-consume, grounded prompt & prompt-leak stripper', () => {
    const { world, actor } = buildQaWorldAndActor();
    const startNode = world.campaignMap!.nodes.find((n) => n.id === world.campaignMap!.activeNodeId)!;

    // 1. Typed drink consumes ONLY Purified Water Bottle (never Water Canteen) and grants +0 Obj
    const compiledDrink = compileAndExecuteTextIntents({
      text: 'I drink from my purified water bottle',
      kind: 'action',
      actor,
      participants: { p1: actor },
      world,
    });
    expect(compiledDrink.mutated).toBe(true);
    expect(compiledDrink.blockObjectiveProgress).toBe(true);
    expect(compiledDrink.consumedItemId).toBe('item-purified-water');

    const inspDrink = inspectActionCapabilities({
      content: 'I drink from my purified water bottle',
      player: compiledDrink.actor,
      world: compiledDrink.world,
    });
    const consDrink = resolveTurnConsequences({
      actor: compiledDrink.actor,
      targetActor: null,
      world: compiledDrink.world,
      actionContent: 'I drink from my purified water bottle',
      inspection: inspDrink,
      blockObjectiveProgress: compiledDrink.blockObjectiveProgress,
      alreadyConsumedItemId: compiledDrink.consumedItemId,
    });
    // Water Canteen must still have all 3 uses!
    expect(consDrink.updatedActor.gear.find((g) => g.id === 'item-canteen')?.uses).toBe(3);
    expect(consDrink.updatedScene.objectiveProgress).toBe(0);

    // 2. on_wound_inflicted rule reveals hidden Infection meter & bumps Stress
    const woundedBody = inflictWound({
      body: createHealthyBody(),
      partId: 'ForeArm_L',
      baseType: 'laceration',
      severity: 2,
      cause: 'Broken glass',
    }).body;
    const woundedActor: CharacterProfile = { ...actor, body: woundedBody, hp: Math.round(woundedBody.overallHealth) };
    const ruleRes = evaluateWorldRules({
      trigger: 'on_wound_inflicted',
      actor: woundedActor,
      schema: world.schema!,
      room: startNode,
      clock: world.clock,
      weather: world.weather,
      aloneInRoom: false,
      isDarkRoom: false,
      minutesElapsed: 5,
      woundArchetype: 'laceration',
    });
    expect(ruleRes.actor.customMeters?.infection).toBeGreaterThan(0);
    expect(ruleRes.actor.customMeters?.stress).toBeGreaterThan(10);

    // 3. Prompt builder grounds exact wounded limb + inventory + weather
    const builtPrompt = buildRpgPrompt({
      world,
      participants: [woundedActor],
      entries: [],
      mode: 'respond',
      maxContextLength: 4096,
      maxLength: 512,
    });
    const fullPrompt = builtPrompt.messages.map((m) => m.content).join('\n');
    expect(fullPrompt).toContain('Left Forearm');
    expect(fullPrompt).toContain('Elmwood Clinic Basement');

    // 4. Validator strips leaked CONTENT NOTES / DIRECTOR RULES prompt tails
    const leaked =
      'Rain hammers the basement grate while Tester clutches his bleeding left forearm beside Elena Vance in the dim glow of the clinic generator.\n\nChoices leads grounded, relevant, and 1-2 hops away.\n• Use the DIRECTOR block only when something has changed.\nCONTENT NOTES\n• Avoid overly gory descriptions.';
    const validated = validateGmOutput({
      rawText: leaked,
      participantNames: ['Tester'],
    });
    expect(validated.valid).toBe(true);
    expect(validated.parsed.content).not.toMatch(/CONTENT NOTES|DIRECTOR block|Choices leads grounded/i);
  });

  it('Multiplayer Split-Party Spatial Isolation: ORDER ribbon & prompt strictly scope NPCs/enemies to each player room', () => {
    const { world, actor, peer } = buildQaWorldAndActor();
    const roomA = world.campaignMap!.nodes[0];
    const roomB = world.campaignMap!.nodes.find((n) => n.id !== roomA.id)!;

    // Place Player 1 + Elena (follower) + Shambler Pack in Room A; place Player 2 alone in Room B
    const splitWorld: WorldConfig = {
      ...world,
      npcs: (world.npcs ?? []).map((n) =>
        n.name === 'Elena Vance'
          ? { ...n, currentNodeId: roomA.id, followingAccountId: actor.accountId }
          : n
      ),
      campaignMap: {
        ...world.campaignMap!,
        nodes: world.campaignMap!.nodes.map((n) =>
          n.id === roomA.id
            ? {
                ...n,
                enemies: [
                  {
                    id: 'en-split-1',
                    name: 'Shambler Pack',
                    threatLevel: 2,
                    vitality: 3,
                    maxVitality: 3,
                    defeated: false,
                  },
                ],
              }
            : { ...n, enemies: [] }
        ),
      },
    };
    const p1 = { ...actor, currentNodeId: roomA.id };
    const p2 = { ...peer, currentNodeId: roomB.id };
    const roundState = {
      roundNumber: 1,
      phase: 'collecting' as const,
      turnOrder: [p1.accountId, p2.accountId],
      activeTurnAccountId: p1.accountId,
      actedAccountIds: [],
      turnStartedAt: null,
      turnDeadlineAt: null,
    };

    // Player 1 (in Room A) sees Elena & Shambler Pack, and sees Ally (p2) marked away
    const p1Slots = buildTurnOrderRibbonSlots({
      participants: { [p1.accountId]: p1, [p2.accountId]: p2 },
      onlineAccountIds: [p1.accountId, p2.accountId],
      myAccountId: p1.accountId,
      world: splitWorld,
      roundState,
    });
    expect(p1Slots.some((s) => s.kind === 'ally' && s.name === 'Elena Vance')).toBe(true);
    expect(p1Slots.some((s) => s.kind === 'enemy' && s.name === 'Shambler Pack')).toBe(true);
    expect(p1Slots.find((s) => s.id === p2.accountId)?.inSameRoom).toBe(false);

    // Player 2 (in Room B) does NOT see Elena or Shambler Pack, and sees Tester (p1) marked away
    const p2Slots = buildTurnOrderRibbonSlots({
      participants: { [p1.accountId]: p1, [p2.accountId]: p2 },
      onlineAccountIds: [p1.accountId, p2.accountId],
      myAccountId: p2.accountId,
      world: splitWorld,
      roundState,
    });
    expect(p2Slots.some((s) => s.kind === 'ally')).toBe(false);
    expect(p2Slots.some((s) => s.kind === 'enemy')).toBe(false);
    expect(p2Slots.find((s) => s.id === p1.accountId)?.inSameRoom).toBe(false);

    // PromptBuilder enforces STRICT SPATIAL WALL + PROSE & SPATIAL LAW across split rooms
    const prompt = buildRpgPrompt({
      world: splitWorld,
      participants: [p1, p2],
      entries: [],
      mode: 'respond',
      maxContextLength: 4096,
      maxLength: 512,
    });
    const fullText = prompt.messages.map((m) => m.content).join('\n');
    expect(fullText).toContain('SPLIT PARTY');
    expect(fullText).toContain('PROSE & SPATIAL LAW');
  });
});
