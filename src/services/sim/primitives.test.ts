import { describe, expect, it } from 'vitest';
import type { CharacterProfile, RoundState, WorldConfig, WorldSchema } from '../../types/rpg';
import { startNextRound } from '../rpg/mechanics';
import { buildWorldRuleset } from '../rpg/ruleset';
import { resolveWishLoadout } from '../rpg/wishRoll';
import { createHealthyBody, inflictWound } from './body';
import {
  awardCustomSkillXp,
  buildSpeedByAccountMap,
  computeNutrientAndMoraleModifiers,
  getActorStaminaState,
  buildTurnOrderRibbonSlots,
  clampCharacterPrimitives,
  computeEffectivePrimitives,
  deriveMaxHpFromVitality,
  matchCustomSkillForAction,
  resolveSkillAndPrimitiveSynergy,
} from './primitives';
import { mergeWorldSchemaPatch, parseAndLintSchemaPaste } from './schemaPatch';
import { createDefaultWorldSchema } from './worldSchema';

function makePlayer(overrides: Partial<CharacterProfile> & { accountId: string; name: string }): CharacterProfile {
  return {
    peerId: `peer-${overrides.accountId}`,
    handle: overrides.name.toLowerCase(),
    persona: 'Survivor',
    role: 'host',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    inventory: [],
    gear: [],
    abilities: [],
    currentNodeId: 'node-1',
    ...overrides,
  };
}

describe('v0.20.0 Universal Primitives, Custom Skills & Darkest Dungeon Turn-Order', () => {
  it('clamps primitive budgets and derives max HP from Vitality', () => {
    const clamped = clampCharacterPrimitives({ vitality: 3, speed: 3, charisma: 3, perception: 3 }, 6);
    expect(clamped.vitality + clamped.speed + clamped.charisma + clamped.perception).toBe(6);
    expect(deriveMaxHpFromVitality(0)).toBe(80);
    expect(deriveMaxHpFromVitality(2)).toBe(100);
    expect(deriveMaxHpFromVitality(5)).toBe(130);
  });

  it('applies anatomical wound & entry affliction penalties to Effective Primitives', () => {
    const body = createHealthyBody();
    const wounded = inflictWound({
      body,
      partId: 'LowerLeg_L',
      baseType: 'laceration',
      severity: 2,
      cause: 'broken glass',
    });
    const runner = makePlayer({
      accountId: 'a1',
      name: 'Patz',
      primitives: { vitality: 2, speed: 3, charisma: 1, perception: 2 },
      body: wounded.body,
      entryAfflictions: [
        {
          id: 'aff-twisted-ankle',
          label: 'Twisted Ankle',
          description: '-1 Speed',
          primitivePenalties: { speed: -1 },
        },
      ],
    });

    const eff = computeEffectivePrimitives(runner);
    // Base speed 3 - 1 (Twisted Ankle) - 1 (Leg/Foot Wound) = 1
    expect(eff.effective.speed).toBe(1);
    expect(eff.effective.vitality).toBe(1); // -1 Active Bleeding
    expect(eff.notes.some((n) => n.reason === 'Leg/Foot Wound')).toBe(true);
    expect(eff.notes.some((n) => n.reason === 'Twisted Ankle')).toBe(true);
  });

  it('parses, merges, matches, and awards XP for scenario-authored schema.skills[] with primitive synergy', () => {
    const base: WorldSchema = createDefaultWorldSchema();
    const parsed = parseAndLintSchemaPaste(
      JSON.stringify({
        schema: {
          skills: [
            {
              id: 'hotwiring',
              label: 'Hotwiring',
              linkedPrimitive: 'speed',
              keywords: ['hotwire', 'bypass', 'ignition'],
              synergyWith: ['mechanics'],
            },
          ],
        },
      }),
      base
    );
    expect(parsed.ok).toBe(true);
    const merged = mergeWorldSchemaPatch(base, parsed.schemaPatch, 'merge');
    expect(merged.skills?.length).toBe(1);
    expect(merged.skills?.[0].id).toBe('hotwiring');

    const matched = matchCustomSkillForAction('I hotwire the abandoned truck ignition', 'Tech', merged);
    expect(matched?.id).toBe('hotwiring');

    const actor = makePlayer({
      accountId: 'a1',
      name: 'Patz',
      primitives: { vitality: 1, speed: 3, charisma: 1, perception: 1 },
      skills: {
        firstAid: { level: 0, xp: 0 },
        combat: { level: 0, xp: 0 },
        stealth: { level: 0, xp: 0 },
        scavenging: { level: 0, xp: 0 },
        mechanics: { level: 2, xp: 0 },
        endurance: { level: 0, xp: 0 },
        perception: { level: 0, xp: 0 },
        persuasion: { level: 0, xp: 0 },
        scouting: { level: 0, xp: 0 },
      },
      customSkills: { hotwiring: { level: 2, xp: 90 } },
    });

    const syn = resolveSkillAndPrimitiveSynergy({ actor, customSkill: matched });
    // Hotwiring Lv2 (+1) + SPD Synergy (+1) + Cross-Skill Synergy mechanics Lv2 (+1) = +3
    expect(syn.totalMod).toBe(3);

    const xp = awardCustomSkillXp(actor.customSkills, 'hotwiring', 20);
    expect(xp.leveledUp).toBe(true);
    expect(xp.newLevel).toBe(3);
  });

  it('orders turn queue and Darkest Dungeon ribbon by live Effective Speed (players + enemies)', () => {
    const fastPlayer = makePlayer({
      accountId: 'a-fast',
      name: 'Sprinter Patz',
      primitives: { vitality: 1, speed: 4, charisma: 0, perception: 1 }, // Init 12
    });
    const slowPlayer = makePlayer({
      accountId: 'a-slow',
      name: 'Tank Bob',
      primitives: { vitality: 3, speed: 1, charisma: 1, perception: 1 }, // Init 6
    });
    const participants = {
      'a-fast': fastPlayer,
      'a-slow': slowPlayer,
    };

    const round1: RoundState = {
      roundNumber: 1,
      phase: 'resolving',
      turnOrder: ['a-slow', 'a-fast'],
      activeTurnAccountId: null,
      actedAccountIds: ['a-slow', 'a-fast'],
      turnStartedAt: null,
      turnDeadlineAt: null,
    };

    const speedMap = buildSpeedByAccountMap(participants, ['a-slow', 'a-fast']);
    const round2 = startNextRound(round1, ['a-slow', 'a-fast'], 90, 5000, speedMap);
    expect(round2.turnOrder).toEqual(['a-fast', 'a-slow']);

    const world = {
      campaignMap: {
        source: 'procedural',
        activeNodeId: 'node-1',
        goalSummary: 'Survive',
        nodes: [
          {
            id: 'node-1',
            layer: 0,
            lane: 0,
            kind: 'monster',
            title: 'Garage',
            summary: 'Dark garage',
            objectiveLabel: 'Clear',
            threatLabel: 'Infected',
            entities: [],
            progressMax: 2,
            visited: true,
            cleared: false,
            nextNodeIds: [],
            enemies: [
              {
                id: 'en-sprinter',
                name: 'Fresh Sprinter',
                threatLevel: 3,
                speed: 4, // Init 10 (sits BETWEEN Sprinter Patz 12 and Tank Bob 6!)
                vitality: 2,
                maxVitality: 2,
                defeated: false,
                signatureMoves: ['Lunge'],
              },
            ],
          },
        ],
      },
    } as unknown as WorldConfig;

    const ribbon = buildTurnOrderRibbonSlots({
      participants,
      onlineAccountIds: ['a-fast', 'a-slow'],
      myAccountId: 'a-fast',
      world,
      roundState: round2,
    });
    expect(ribbon.map((s) => s.name)).toEqual(['Sprinter Patz', 'Fresh Sprinter', 'Tank Bob']);
    expect(ribbon.map((s) => s.initiative)).toEqual([12, 10, 6]);
  });

  it('awards a bonus primitive on Crit Greed Roll and inflicts an Entry Affliction on high-Greed Miss', () => {
    const ruleset = buildWorldRuleset('survival');
    const critRes = resolveWishLoadout({
      mode: 'refinement',
      wishText: 'Crowbar, Bandages, Water Bottle, Flashlight',
      ruleset,
      diceId: '4d6',
      calledNumber: 14,
      preResolvedSeed: 77,
      allocatedPrimitives: { vitality: 2, speed: 2, charisma: 1, perception: 1 },
      preResolvedRoll: {
        dice: [4, 4, 3, 3],
        total: 14,
        band: 'crit',
        label: 'Critical Hit',
        calledNumber: 14,
        callMatch: 'exact',
      },
    });
    expect(critRes.bonusPrimitive).toBeDefined();
    expect(critRes.entryAffliction).toBeUndefined();
    const totalPrimAfterCrit =
      (critRes.grantedPrimitives?.vitality ?? 0) +
      (critRes.grantedPrimitives?.speed ?? 0) +
      (critRes.grantedPrimitives?.charisma ?? 0) +
      (critRes.grantedPrimitives?.perception ?? 0);
    expect(totalPrimAfterCrit).toBe(7);

    const bustRes = resolveWishLoadout({
      mode: 'refinement',
      wishText: 'Crowbar, Bandages, Water Bottle, Flashlight',
      ruleset,
      diceId: '4d6',
      calledNumber: 20,
      preResolvedSeed: 78,
      allocatedPrimitives: { vitality: 2, speed: 2, charisma: 1, perception: 1 },
      preResolvedRoll: {
        dice: [1, 1, 2, 2],
        total: 6,
        band: 'miss',
        label: 'Miss',
        calledNumber: 20,
        callMatch: 'none',
      },
    });
    expect(bustRes.entryAffliction).toBeDefined();
    expect(bustRes.bonusPrimitive).toBeUndefined();
  });

  it('caps Stamina dynamically on Incapacitated/Dehydrated/Hypothermic states and computes Protein/Vitamin C/Boredom modifiers', () => {
    const incapActor = makePlayer({
      accountId: 'a-incap',
      name: 'Wounded',
      hp: 18,
      primitives: { vitality: 4, speed: 1, charisma: 1, perception: 1 }, // max stamina 120
      needs: {
        hunger: 20,
        thirst: 95,
        fatigue: 15,
        exertion: 0,
        boredom: 98,
        stress: 10,
        pain: 0,
        wetness: 0,
        sickness: 0,
        metabolism: {
          stomachFill: 0,
          calories: 8,
          protein: 15,
          vitaminC: 18,
          nausea: 0,
          pendingCalories: 0,
          pendingProtein: 0,
          pendingVitaminC: 0,
        },
      },
    });
    const st = getActorStaminaState(incapActor);
    expect(st.tiredCapPct).toBe(25);
    expect(st.capReason).toBe('Incapacitated');
    expect(st.effectiveCap).toBe(30);
    expect(st.current).toBe(30);
    expect(st.state).toBe('exhausted');

    const mods = computeNutrientAndMoraleModifiers(incapActor.needs);
    expect(mods.proteinHealMult).toBe(0.5);
    expect(mods.proteinCarryMult).toBe(0.8);
    expect(mods.proteinPhysicalMod).toBe(-1);
    expect(mods.vitaminCImmunityMult).toBe(2.0);
    expect(mods.boredomFocusMod).toBe(-2);
    expect(mods.calorieWarmthC).toBe(-0.5);
  });
});
