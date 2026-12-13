import { describe, expect, it } from 'vitest';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { auditNarrationConsistencyFast } from '../decision/client';
import { extractReasoningAndContent } from '../llm/reasoning';
import { buildProceduralCampaignMap, deduplicateMapNodeTitles } from '../rpg/campaignMap';
import { sanitizeAndGroundChoices } from '../rpg/director';
import { enterCombat, resolveCombatTurn } from './combat';
import { createInitialNeeds, tickPhysiologyOverMinutes } from './physiology';
import { ensureBodyState } from './body';
import { createInitialSkills, getGenreOccupationLabel } from './skills';
import {
  ensureWorldGraph,
  getFogSafeNodeDisplay,
  inferNodeShelter,
  scoutAdjacentRoom,
} from './worldGraph';

function makeTestActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'acct-1',
    peerId: 'peer-1',
    role: 'host',
    handle: 'patz',
    name: 'Patz',
    color: '#f59e0b',
    persona: 'Resourceful survivor',
    hp: 8,
    maxHp: 8,
    energy: 4,
    maxEnergy: 4,
    condition: 'Healthy',
    inventory: ['Flashlight'],
    gear: [
      {
        id: 'item-light',
        name: 'Flashlight',
        kind: 'light',
        effect: 'utility',
        tags: ['light', 'flashlight'],
      },
    ],
    abilities: [],
    skills: createInitialSkills('ranger'),
    currentNodeId: 'node-start',
    ...overrides,
  };
}

function makeTestWorld(overrides: Partial<WorldConfig> = {}): WorldConfig {
  const base: WorldConfig = {
    title: 'Dead Rain',
    setting: 'Flooded coastal city under storm',
    openingScene: 'Inside the shuttered pharmacy.',
    gmInstructions: 'Be grounded.',
    memoryNotes: '- Reach the evac roof',
    gameMode: 'round_robin',
    triggerMode: 'manual',
    turnTimerSec: 0,
    maxTurnChars: 350,
    roomLocked: false,
    location: 'Shuttered Pharmacy',
    sceneThreat: 'Stalkers outside',
    ...overrides,
  };
  const map = ensureWorldGraph(buildProceduralCampaignMap(base), base);
  return { ...base, campaignMap: map };
}

describe('Phase 1-3 Revamp: Fog, Shelter, Scouting, Think, Drift Guard & JRPG Combat', () => {
  it('deduplicates room titles against startLoc and siblings', () => {
    const world = makeTestWorld({
      location: 'Shuttered Pharmacy',
      schema: {
        schemaVersion: 1,
        coreNeeds: { hunger: true, thirst: true, fatigue: true, boredom: true, temperature: true, lethalMode: true },
        meters: [],
        weathers: [],
        afflictions: {},
        odds: {
          needsPace: 1,
          scavengeFindChance: 60,
          scavengeWoundChance: 25,
          encounterChance: 35,
          clothingProtectionScale: 1,
          weatherShiftChance: 25,
        },
        uiTheme: {},
        geography: {
          regionAnchor: 'Old Town',
          allowedPlaceTypes: ['Shuttered Pharmacy', 'Pharmacy', 'Abandoned Gas Station'],
          forbiddenMotifs: [],
          mapRoomCount: 7,
          mapMode: 'expedition',
        },
        currency: { name: 'Credits', symbol: '$', startingBalance: 0 },
        customItems: [],
        customRecipes: [],
        rules: [],
      },
    });

    const titles = world.campaignMap!.nodes.map((n) => n.title.toLowerCase());
    expect(new Set(titles).size).toBe(titles.length);
    const manual = deduplicateMapNodeTitles(world.campaignMap!.nodes);
    expect(manual[0].title).toBe('Shuttered Pharmacy');
  });

  it('keeps unvisited rooms shrouded in Fog of War until visited or scouted via Very Hard 4d6 Scouting', () => {
    const world = makeTestWorld();
    const map = world.campaignMap!;
    const target = map.nodes.find((n) => n.id === 'node-1a')!;
    const exit = map.nodes[0].exits?.find((e) => e.toNodeId === target.id);

    const before = getFogSafeNodeDisplay(target, exit);
    expect(before.revealed).toBe(false);
    expect(before.title).not.toContain(target.title);
    expect(before.badgeLabel).toBe('Unexplored');

    // Very Hard Scouting (4d6 base, high roll succeeds and reveals target!)
    const actor = makeTestActor();
    const res = scoutAdjacentRoom({
      map,
      actor,
      targetNodeId: target.id,
      rng: () => 0.99,
    });
    expect(res.ok).toBe(true);
    expect(res.roll?.diceCount).toBe(4);
    expect(res.revealed).toBe(true);

    const updatedTarget = res.map.nodes.find((n) => n.id === target.id)!;
    const after = getFogSafeNodeDisplay(updatedTarget, exit);
    expect(after.revealed).toBe(true);
    expect(after.title).toBe(target.title);
  });

  it('models 3-tier shelter (indoor_sealed vs covered_open roof vs outdoor) in physiology', () => {
    const baseNode = makeTestWorld().campaignMap!.nodes[0];
    expect(inferNodeShelter({ ...baseNode, title: 'Abandoned Gas Station Canopy', shelter: undefined, indoor: undefined })).toBe(
      'covered_open'
    );
    expect(inferNodeShelter({ ...baseNode, title: 'Shuttered Pharmacy', shelter: undefined, indoor: undefined })).toBe(
      'indoor_sealed'
    );

    const body = ensureBodyState(undefined);
    const needs = createInitialNeeds();
    const covered = tickPhysiologyOverMinutes({
      needs,
      body,
      bodyTempC: 37,
      gear: [],
      minutes: 60,
      thermal: {
        ambientTempC: 12,
        weather: 'rain',
        wind: 60,
        indoor: true,
        shelter: 'covered_open',
        roofIntact: true,
        activity: 'idle',
      },
    });
    const outdoor = tickPhysiologyOverMinutes({
      needs,
      body,
      bodyTempC: 37,
      gear: [],
      minutes: 60,
      thermal: {
        ambientTempC: 12,
        weather: 'rain',
        wind: 60,
        indoor: false,
        shelter: 'outdoor',
        activity: 'idle',
      },
    });
    expect(covered.needs.wetness).toBe(0);
    expect(outdoor.needs.wetness).toBeGreaterThan(10);
  });

  it('strips extended <thinking>, <|begin_of_thought|>, and plain Thinking Process blocks', () => {
    const r1 = extractReasoningAndContent('<thinking>Plan move</thinking>The hatch creaks open.');
    expect(r1.content).toBe('The hatch creaks open.');
    expect(r1.reasoning).toBe('Plan move');

    const r2 = extractReasoningAndContent('<|begin_of_thought|>Check gear<|end_of_thought|>You hold steady.');
    expect(r2.content).toBe('You hold steady.');
    expect(r2.reasoning).toBe('Check gear');
  });

  it('catches indoor rain, phantom weapons, phantom ailments, and Critical contradictions pre-commit', () => {
    const world = makeTestWorld();
    const actor = makeTestActor();
    const audit = auditNarrationConsistencyFast({
      world,
      participants: [actor],
      recentDeltas: [{ actorAccountId: actor.accountId, actorName: 'Patz', summary: '2d6 = CRITICAL CALL!' }],
      gmProse:
        'Rain needles against your hoodie as your bad back aches. You pry with your katana, but the hatch refuses to budge.',
    });
    expect(audit.hasDrift).toBe(true);
    expect(audit.reasons.length).toBeGreaterThanOrEqual(3);
    expect(audit.correctionNote).toContain('katana');
    expect(audit.correctionNote).toContain('CRITICAL SUCCESS');
  });

  it('sanitizes LLM choices referencing unowned gear and adapts occupation labels by genre', () => {
    const world = makeTestWorld();
    const actor = makeTestActor();
    const grounded = sanitizeAndGroundChoices({
      rawChoices: [
        { id: 'c1', text: 'Pry open the hatch with your katana or ak45', openEnded: false, autoRoll: true },
        { id: 'c2', text: 'Listen quietly at the cracked door', openEnded: false, autoRoll: false },
      ],
      world,
      participants: [actor],
      activeNode: world.campaignMap!.nodes[0],
    });
    expect(grounded[0].text.toLowerCase()).not.toContain('katana');
    expect(grounded[0].text.toLowerCase()).not.toContain('ak45');
    expect(getGenreOccupationLabel('paramedic', 'fantasy')).toBe('Field Apothecary');
  });

  it('runs full JRPG combat loop: enter, guard momentum, tactical stagger, strike victory', () => {
    const world = makeTestWorld();
    const monsterNode = world.campaignMap!.nodes.find((n) => n.kind === 'monster')!;
    const actor = makeTestActor({ currentNodeId: monsterNode.id });

    const entered = enterCombat(world, monsterNode.id);
    expect(entered.entered).toBe(true);
    expect(entered.world.combat?.active).toBe(true);

    // 1. Guard grants +1 momentum
    const g = resolveCombatTurn({
      world: entered.world,
      actor,
      actionKind: 'guard',
    });
    expect(g.world.combat?.momentumByAccount[actor.accountId]).toBe(1);
    expect(g.sfxKind).toBe('combat_guard');

    // 2. Tactical Hit staggers enemy
    const t = resolveCombatTurn({
      world: g.world,
      actor,
      actionKind: 'tactical',
      roll: {
        diceId: '2d6',
        sides: 6,
        diceCount: 2,
        dice: [5, 5],
        rawTotal: 10,
        modifierTotal: 0,
        total: 10,
        band: 'hit',
        label: 'Strong Hit',
        explanation: 'Clean',
      },
    });
    const enemyAfterTactical = t.world.campaignMap!.nodes.find((n) => n.id === monsterNode.id)!.enemies![0];
    expect(enemyAfterTactical.stance).toBe('staggered');

    // 3. Critical Strike defeats enemy & exits combat cleanly
    const s = resolveCombatTurn({
      world: t.world,
      actor,
      actionKind: 'strike',
      coopBonus: 1,
      roll: {
        diceId: '2d6',
        sides: 6,
        diceCount: 2,
        dice: [6, 6],
        rawTotal: 12,
        modifierTotal: 0,
        total: 12,
        band: 'crit',
        label: 'Critical Hit!',
        explanation: 'Crit',
      },
    });
    expect(s.victory).toBe(true);
    expect(s.world.combat).toBeNull();
    expect(s.sfxKind).toBe('combat_victory');
  });
});
