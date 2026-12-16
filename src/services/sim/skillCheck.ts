import type {
  CharacterProfile,
  CharacterSkills,
  DiceRoll,
  PrimitiveId,
  SkillId,
  WorldSchema,
} from '../../types/rpg';
import { computeBodyImpairment } from './body';
import { getCustomStatusSkillModifiers } from './customStatuses';
import { CORE_SKILL_PRIMITIVE, computeEffectivePrimitives } from './primitives';
import { ensureCharacterSkills, mapCategoryToSkill } from './skills';

export type CheckDifficulty = 'easy' | 'normal' | 'hard' | 'extreme';

const BASE_CHANCE_BY_DIFFICULTY: Record<CheckDifficulty, number> = {
  easy: 76,
  normal: 58,
  hard: 40,
  extreme: 24,
};

export interface SkillCheckBreakdownItem {
  label: string;
  delta: number;
}

export interface SkillCheckOdds {
  chance: number; // 5..95
  critChance: number; // 4..35
  skillId: SkillId;
  skillLevel: number;
  primitive: PrimitiveId;
  breakdown: SkillCheckBreakdownItem[];
}

export interface SkillCheckOutcome {
  band: 'crit' | 'hit' | 'mixed' | 'miss';
  label: string;
  rollPct: number; // 1..100 (lower or equal to chance = success!)
  odds: SkillCheckOdds;
  xpGained: number;
  summary: string;
}

export interface DerivedSkillPerks {
  combatStaminaDiscount: number;
  combatStaggerBonusPct: number;
  combatCritBonusPct: number;
  noiseReductionMult: number;
  fleeBonusPct: number;
  parleyMoraleBonus: number;
  firstAidHealBonus: number;
  propStuntBonusPct: number;
  revealsEnemyTactics: boolean;
}

/**
 * Translates character skill levels into concrete, world-intertwined passive perks
 * shared across Combat, Exploration, Stealth, Scavenging, First Aid, and Parley.
 */
export function computeDerivedSkillPerks(skills?: CharacterSkills): DerivedSkillPerks {
  const s = ensureCharacterSkills(skills);
  const combatLv = s.combat?.level ?? 0;
  const stealthLv = s.stealth?.level ?? 0;
  const scavLv = s.scavenging?.level ?? 0;
  const percLv = s.perception?.level ?? 0;
  const medLv = s.firstAid?.level ?? 0;
  const persLv = s.persuasion?.level ?? 0;
  const mechLv = s.mechanics?.level ?? 0;

  return {
    combatStaminaDiscount: Math.min(3, Math.floor(combatLv / 2)),
    combatStaggerBonusPct: combatLv * 6,
    combatCritBonusPct: combatLv * 4,
    noiseReductionMult: Math.max(0.45, 1 - (stealthLv * 0.08 + scavLv * 0.06)),
    fleeBonusPct: stealthLv * 8,
    parleyMoraleBonus: persLv * 8,
    firstAidHealBonus: medLv * 4,
    propStuntBonusPct: (mechLv + percLv) * 5,
    revealsEnemyTactics: percLv >= 1,
  };
}

/**
 * Computes transparent 0–95% RPG success odds with human-readable modifier breakdown
 * driven by primitives, skill level, PZ wounds, fatigue, darkness, gear, and tactical combos.
 */
export function computeSkillCheckOdds(params: {
  actor: CharacterProfile;
  category?: string;
  skillId?: SkillId;
  difficulty?: CheckDifficulty;
  schema?: WorldSchema;
  isDarkNoLight?: boolean;
  extraMods?: SkillCheckBreakdownItem[];
}): SkillCheckOdds {
  const difficulty = params.difficulty ?? 'normal';
  const skillId = params.skillId ?? mapCategoryToSkill(params.category ?? 'Combat');
  const primitive = CORE_SKILL_PRIMITIVE[skillId] ?? 'vitality';
  const skills = ensureCharacterSkills(params.actor.skills, params.actor.occupation);
  const skillLevel = skills[skillId]?.level ?? 0;

  const base = BASE_CHANCE_BY_DIFFICULTY[difficulty];
  const breakdown: SkillCheckBreakdownItem[] = [
    { label: `Base (${difficulty})`, delta: base },
  ];

  let total = base;

  // 1. Effective Primitive (includes wounds, nutrients, gear, fatigue)
  const effPrims = computeEffectivePrimitives(params.actor);
  const primVal = effPrims.effective[primitive] ?? 1;
  const primDelta = (primVal - 1) * 6;
  if (primDelta !== 0) {
    total += primDelta;
    breakdown.push({
      label: `${primitive.charAt(0).toUpperCase() + primitive.slice(1)} ${primVal}`,
      delta: primDelta,
    });
  }

  // 2. Skill Level (+8% per level)
  if (skillLevel > 0) {
    const skDelta = skillLevel * 8;
    total += skDelta;
    breakdown.push({
      label: `${skillId.charAt(0).toUpperCase() + skillId.slice(1)} Lv${skillLevel}`,
      delta: skDelta,
    });
  }

  // 3. PZ Anatomical Body Impairment
  const imp = computeBodyImpairment(params.actor.body, params.category ?? skillId);
  if (imp.rollPenalty < 0) {
    const woundDelta = imp.rollPenalty * 9;
    total += woundDelta;
    breakdown.push({
      label: imp.notes[0] || 'Injury',
      delta: woundDelta,
    });
  }

  // 4. Darkness penalty
  if (params.isDarkNoLight) {
    total -= 14;
    breakdown.push({ label: 'Pitch Darkness', delta: -14 });
  }

  // 4b. Active scenario-defined Custom Status Effects (buffs, debuffs, ailments, curses)
  for (const sm of getCustomStatusSkillModifiers(params.actor, params.schema)) {
    total += sm.delta;
    breakdown.push(sm);
  }

  // 4c. Passive Luck / Fate Token Aura (+2% per unspent Fate Token)
  const fateTokens = Math.max(0, Math.min(5, params.actor.fateTokens ?? 0));
  if (fateTokens > 0) {
    const luckDelta = fateTokens * 2;
    total += luckDelta;
    breakdown.push({ label: `🍀 Luck (${fateTokens})`, delta: luckDelta });
  }

  // 5. Caller-supplied tactical modifiers (e.g. Weapon, Follow-Up Combo, Ambush, Target Zone, Cover)
  for (const mod of params.extraMods ?? []) {
    if (mod.delta === 0) continue;
    total += mod.delta;
    breakdown.push(mod);
  }

  const chance = Math.max(5, Math.min(95, Math.round(total)));
  const perks = computeDerivedSkillPerks(skills);
  const critChance = Math.max(
    4,
    Math.min(
      38,
      Math.round(
        6 +
          skillLevel * 3 +
          fateTokens * 2 +
          (skillId === 'combat' ? perks.combatCritBonusPct : 0) +
          Math.max(0, (chance - 65) * 0.25)
      )
    )
  );

  return {
    chance,
    critChance,
    skillId,
    skillLevel,
    primitive,
    breakdown,
  };
}

/**
 * Resolves a transparent 1–100 RPG Skill Check into 4 intuitive bands:
 * - `crit`  (roll <= critChance)
 * - `hit`   (roll <= chance)
 * - `mixed` (roll <= chance + 18 — Partial / Graze with cost)
 * - `miss`  (roll > chance + 18)
 */
export function resolveSkillCheck(params: {
  actor: CharacterProfile;
  category?: string;
  skillId?: SkillId;
  difficulty?: CheckDifficulty;
  schema?: WorldSchema;
  isDarkNoLight?: boolean;
  extraMods?: SkillCheckBreakdownItem[];
  rng?: () => number;
}): SkillCheckOutcome {
  const rng = params.rng ?? Math.random;
  const odds = computeSkillCheckOdds(params);
  const rollPct = Math.max(1, Math.min(100, Math.floor(rng() * 100) + 1));

  let band: SkillCheckOutcome['band'];
  let label: string;
  let xpGained: number;

  if (rollPct <= odds.critChance) {
    band = 'crit';
    label = 'Critical!';
    xpGained = 16;
  } else if (rollPct <= odds.chance) {
    band = 'hit';
    label = 'Clean Success';
    xpGained = 12;
  } else if (rollPct <= Math.min(96, odds.chance + 18)) {
    band = 'mixed';
    label = 'Partial / Graze';
    xpGained = 9;
  } else {
    band = 'miss';
    label = 'Miss';
    xpGained = 5;
  }

  const summary = `${odds.chance}% odds (rolled ${rollPct}) — ${label}`;
  return {
    band,
    label,
    rollPct,
    odds,
    xpGained,
    summary,
  };
}

/**
 * Bridges `SkillCheckOutcome` into the existing `DiceRollResult` display record so
 * StoryFeed / Combat logs render transparent RPG odds cleanly without tabletop "Called #" jargon.
 */
export function skillCheckToRollResult(
  outcome: SkillCheckOutcome,
  category: string
): DiceRoll {
  const modSum = outcome.odds.breakdown
    .slice(1)
    .reduce((acc, b) => acc + b.delta, 0);
  return {
    diceId: '2d6',
    category,
    dice: [outcome.rollPct],
    rawTotal: outcome.rollPct,
    total: outcome.odds.chance,
    modifierTotal: modSum,
    modifiers: outcome.odds.breakdown.map((b) => ({
      label: b.label,
      value: b.delta,
    })),
    band: outcome.band,
    label: `${outcome.label} (${outcome.odds.chance}%)`,
    explanation: outcome.summary,
  };
}
