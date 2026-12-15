import type {
  CampaignNpc,
  CharacterPrimitives,
  CharacterProfile,
  CharacterStats,
  CustomSkillDef,
  DiceRoll,
  EntryAffliction,
  PrimitiveId,
  RollModifierItem,
  RoomEnemy,
  RoundState,
  SkillId,
  SkillProgress,
  WorldConfig,
  WorldSchema,
} from '../../types/rpg';
import { getPlayerNodeId } from './worldGraph';

export interface PrimitiveMeta {
  id: PrimitiveId;
  label: string;
  shortLabel: string;
  emoji: string;
  description: string;
  accentClass: string;
}

export const PRIMITIVE_ORDER: PrimitiveId[] = ['vitality', 'speed', 'charisma', 'perception'];

export const PRIMITIVE_CATALOG: Record<PrimitiveId, PrimitiveMeta> = {
  vitality: {
    id: 'vitality',
    label: 'Vitality',
    shortLabel: 'VIT',
    emoji: '❤️',
    description: 'PZ anatomical resilience: limb trauma resistance, slower bleeding, faster healing, and Stamina capacity.',
    accentClass: 'text-rose-300',
  },
  speed: {
    id: 'speed',
    label: 'Speed',
    shortLabel: 'SPD',
    emoji: '⚡',
    description: 'Turn-order initiative placement (Darkest Dungeon ribbon), dodging, and escape pace.',
    accentClass: 'text-amber-300',
  },
  charisma: {
    id: 'charisma',
    label: 'Charisma',
    shortLabel: 'CHA',
    emoji: '💬',
    description: 'Relationship trust/affection gain, barter discounts, persuasion, and calming panic.',
    accentClass: 'text-sky-300',
  },
  perception: {
    id: 'perception',
    label: 'Perception',
    shortLabel: 'PER',
    emoji: '👁️',
    description: 'Room inspection, spotting hidden exits/ambushes, scouting, and ranged precision.',
    accentClass: 'text-emerald-300',
  },
};

export const PRIMITIVE_CREATION_BUDGET = 4;
export const ZERO_PRIMITIVES: CharacterPrimitives = {
  vitality: 0,
  speed: 0,
  charisma: 0,
  perception: 0,
};
export const DEFAULT_PRIMITIVES: CharacterPrimitives = {
  vitality: 2,
  speed: 2,
  charisma: 1,
  perception: 1,
};

export interface VitalityBodyModifiers {
  /** Incoming limb damage multiplier (VIT 0 = 1.10x fragile, VIT 2 = 0.94x, VIT 5 = 0.70x tough). */
  damageTakenScale: number;
  /** Bleeding rate multiplier (VIT 0 = 1.05x, VIT 5 = 0.55x). */
  bleedRateScale: number;
  /** Natural wound healing speed multiplier (VIT 0 = 1.0x, VIT 5 = 1.6x). */
  healSpeedScale: number;
}

export function computeVitalityBodyModifiers(vitality: number): VitalityBodyModifiers {
  const safe = Math.max(0, Math.min(5, Math.round(vitality)));
  return {
    damageTakenScale: Number(Math.max(0.65, 1.1 - safe * 0.08).toFixed(2)),
    bleedRateScale: Number(Math.max(0.55, 1.05 - safe * 0.1).toFixed(2)),
    healSpeedScale: Number((1 + safe * 0.12).toFixed(2)),
  };
}

export interface PrimitiveGambleOutcome {
  stake: 1 | 2 | 3;
  diceCount: 2 | 3 | 4;
  pointsDelta: number;
  entryAffliction?: EntryAffliction;
  summary: string;
}

/**
 * Resolves the optional 1-shot 3D Dice Gamble to grow a character's unallocated Primitive Point pool.
 * - Stake +1 (2 Dice): Crit +2, Hit +1, Mixed +1, Miss -1
 * - Stake +2 (3 Dice): Crit +3, Hit +2, Mixed +1 + Affliction, Miss -1 + Affliction
 * - Stake +3 (4 Dice): Crit +4, Hit +3, Mixed +1 + Affliction, Miss -2 + Affliction
 */
export function resolvePrimitivePointGamble(params: {
  stake: 1 | 2 | 3;
  roll: DiceRoll;
  seed: number;
}): PrimitiveGambleOutcome {
  const { stake, roll, seed } = params;
  const diceCount = (stake + 1) as 2 | 3 | 4;
  const band = roll.band;

  const gambleAfflictions: EntryAffliction[] = [
    {
      id: 'aff-gamble-strain',
      label: 'Pulled Hamstring',
      description: 'Overpushed during early survival (-1 Speed until rested).',
      primitivePenalties: { speed: -1 },
    },
    {
      id: 'aff-gamble-nerves',
      label: 'Frayed Nerves',
      description: 'Shaken by a rough start (-1 Charisma until calmed).',
      primitivePenalties: { charisma: -1 },
    },
    {
      id: 'aff-gamble-migraine',
      label: 'Splitting Migraine',
      description: 'Blurred focus from stress (-1 Perception until rested).',
      primitivePenalties: { perception: -1 },
    },
  ];
  const pickAffliction = () => gambleAfflictions[Math.abs(seed) % gambleAfflictions.length];

  let pointsDelta = 0;
  let entryAffliction: EntryAffliction | undefined;

  if (band === 'crit') {
    pointsDelta = stake + 1;
  } else if (band === 'hit') {
    pointsDelta = stake;
  } else if (band === 'mixed') {
    pointsDelta = 1;
    if (stake >= 2) entryAffliction = pickAffliction();
  } else {
    pointsDelta = stake === 3 ? -2 : -1;
    if (stake >= 2) entryAffliction = pickAffliction();
  }

  const deltaLabel = pointsDelta >= 0 ? `+${pointsDelta}` : `${pointsDelta}`;
  const summary =
    band === 'crit'
      ? `Jackpot (${roll.label})! Gained ${deltaLabel} bonus primitive points.`
      : band === 'hit'
        ? `Clean win (${roll.label})! Gained ${deltaLabel} bonus primitive point${Math.abs(pointsDelta) === 1 ? '' : 's'}.`
        : band === 'mixed'
          ? `Mixed Gamble (${roll.label}): ${deltaLabel} pt${entryAffliction ? `, but caught ${entryAffliction.label}` : ''}.`
          : `Gamble Busted (${roll.label}): ${deltaLabel} pt${Math.abs(pointsDelta) === 1 ? '' : 's'}${entryAffliction ? ` + ${entryAffliction.label}` : ''}.`;

  return { stake, diceCount, pointsDelta, entryAffliction, summary };
}

/** Maps each core built-in SkillId to its governing universal Primitive for cross-synergy. */
export const CORE_SKILL_PRIMITIVE: Record<SkillId, PrimitiveId> = {
  firstAid: 'perception',
  combat: 'vitality',
  stealth: 'speed',
  scavenging: 'perception',
  mechanics: 'perception',
  endurance: 'vitality',
  perception: 'perception',
  persuasion: 'charisma',
  scouting: 'perception',
};

export function clampCharacterPrimitives(
  raw?: Partial<CharacterPrimitives> | null,
  budget = PRIMITIVE_CREATION_BUDGET
): CharacterPrimitives {
  const out: CharacterPrimitives = {
    vitality: Math.max(0, Math.min(5, Math.round(Number(raw?.vitality ?? DEFAULT_PRIMITIVES.vitality)))),
    speed: Math.max(0, Math.min(5, Math.round(Number(raw?.speed ?? DEFAULT_PRIMITIVES.speed)))),
    charisma: Math.max(0, Math.min(5, Math.round(Number(raw?.charisma ?? DEFAULT_PRIMITIVES.charisma)))),
    perception: Math.max(0, Math.min(5, Math.round(Number(raw?.perception ?? DEFAULT_PRIMITIVES.perception)))),
  };
  let sum = out.vitality + out.speed + out.charisma + out.perception;
  const trimOrder: PrimitiveId[] = ['perception', 'charisma', 'speed', 'vitality'];
  while (sum > budget) {
    let trimmed = false;
    for (const k of trimOrder) {
      if (out[k] > 0 && sum > budget) {
        out[k] -= 1;
        sum -= 1;
        trimmed = true;
      }
    }
    if (!trimmed) break;
  }
  return out;
}

/**
 * Seamless backward-compatible derivation for legacy saves that only have `stats: { body, mind, craft }`.
 */
export function derivePrimitivesFromLegacyStats(
  stats?: CharacterStats | null
): CharacterPrimitives {
  if (!stats) return { ...DEFAULT_PRIMITIVES };
  return {
    vitality: Math.max(0, Math.min(5, 1 + Math.round(stats.body ?? 0))),
    speed: Math.max(0, Math.min(5, 1 + Math.round(stats.craft ?? 0))),
    charisma: Math.max(0, Math.min(5, 1 + Math.max(0, Math.round((stats.mind ?? 0) * 0.5)))),
    perception: Math.max(0, Math.min(5, 1 + Math.round(stats.mind ?? 0))),
  };
}

/**
 * Keeps legacy `stats: { body, mind, craft }` aligned with the 4 universal primitives
 * so any legacy consumer stays coherent without split-system drift.
 */
export function deriveLegacyStatsFromPrimitives(
  primitives: CharacterPrimitives
): CharacterStats {
  const body = Math.max(-1, Math.min(3, primitives.vitality - 1));
  const mind = Math.max(-1, Math.min(3, Math.round((primitives.perception + primitives.charisma) / 2) - 1));
  const craft = Math.max(-1, Math.min(3, primitives.speed - 1));
  return { body, mind, craft };
}

export function getActorBasePrimitives(
  actor?: Pick<CharacterProfile, 'primitives' | 'stats'> | null
): CharacterPrimitives {
  if (actor?.primitives) {
    return {
      vitality: Math.max(0, Math.min(5, Math.round(actor.primitives.vitality ?? 1))),
      speed: Math.max(0, Math.min(5, Math.round(actor.primitives.speed ?? 1))),
      charisma: Math.max(0, Math.min(5, Math.round(actor.primitives.charisma ?? 1))),
      perception: Math.max(0, Math.min(5, Math.round(actor.primitives.perception ?? 1))),
    };
  }
  return derivePrimitivesFromLegacyStats(actor?.stats);
}

/** Max HP derived directly from Vitality (Lv 0 = 80, Lv 2 = 100, Lv 5 = 130). */
export function deriveMaxHpFromVitality(vitality: number): number {
  const safe = Math.max(0, Math.min(5, Math.round(vitality)));
  return 80 + safe * 10;
}

/** Max Stamina derived from Vitality (Lv 0 = 80, Lv 2 = 100, Lv 5 = 130). */
export function deriveMaxStaminaFromVitality(vitality: number): number {
  const safe = Math.max(0, Math.min(5, Math.round(vitality)));
  return 80 + safe * 10;
}

export interface StaminaState {
  current: number;
  max: number;
  /** Effective max stamina after all active physiological bottlenecks (Incapacitated, Dehydrated, Cold, Tired, etc.). */
  effectiveCap: number;
  pct: number;
  /** Lowest active stamina cap percentage (25..100). Kept as `tiredCapPct` for backward compatibility. */
  tiredCapPct: number;
  /** Human-readable bottleneck label when `tiredCapPct < 100` (e.g., "Incapacitated", "Dehydrated", "Tired"). */
  capReason?: string;
  state: 'fresh' | 'winded' | 'exhausted';
}

export interface NutrientMoraleModifiers {
  /** Carry capacity multiplier from Protein (0.80 when <25%, 1.0 normal). */
  proteinCarryMult: number;
  /** Systemic/wound healing multiplier from Protein (0.50 when <25%, 1.25 when >=65%). */
  proteinHealMult: number;
  /** Physical/melee roll modifier from Protein (-1 when <25%, 0 normal). */
  proteinPhysicalMod: number;
  /** Sickness/infection buildup multiplier from Vitamin C (2.0 when <25%, 0.5 when >=65%). */
  vitaminCImmunityMult: number;
  /** Passive sickness clearance per hour when Vitamin C >= 65% (-6/hr). */
  vitaminCSicknessClearPerHr: number;
  /** Focus/perception modifier from Boredom (-2 at >=95%, -1 at >=75%, 0 normal). */
  boredomFocusMod: number;
  /** Sleep quality multiplier from Boredom (0.85 when >=85%, 1.0 normal). */
  boredomSleepMult: number;
  /** Metabolic warmth °C shift from Calories (+0.4 when >=50%, -0.5 when <=10%). */
  calorieWarmthC: number;
  /** Active human-readable modifier chips for Vitals UI. */
  activeEffects: string[];
}

/**
 * Single canonical resolver for Protein, Vitamin C, Boredom & Calorie gameplay effects.
 */
export function computeNutrientAndMoraleModifiers(
  needs?: CharacterProfile['needs'] | null
): NutrientMoraleModifiers {
  const protein = needs?.metabolism?.protein ?? 65;
  const vitC = needs?.metabolism?.vitaminC ?? 65;
  const calories = needs?.metabolism?.calories ?? Math.max(0, 100 - (needs?.hunger ?? 15));
  const boredom = needs?.boredom ?? 0;

  const proteinCarryMult = protein < 25 ? 0.8 : 1.0;
  const proteinHealMult = protein < 25 ? 0.5 : protein >= 65 ? 1.25 : 1.0;
  const proteinPhysicalMod = protein < 25 ? -1 : 0;

  const vitaminCImmunityMult = vitC < 25 ? 2.0 : vitC >= 65 ? 0.5 : 1.0;
  const vitaminCSicknessClearPerHr = vitC >= 65 ? 6 : 0;

  const boredomFocusMod = boredom >= 95 ? -2 : boredom >= 75 ? -1 : 0;
  const boredomSleepMult = boredom >= 85 ? 0.85 : 1.0;

  const calorieWarmthC = calories >= 50 ? 0.4 : calories <= 10 ? -0.5 : 0;

  const activeEffects: string[] = [];
  if (protein < 25) activeEffects.push('Low Protein: -50% Healing, -20% Carry, -1 Might');
  else if (protein >= 65) activeEffects.push('High Protein: +25% Sleep Healing');
  if (vitC < 25) activeEffects.push('Low Vitamin C: 2x Infection & Sickness');
  else if (vitC >= 65) activeEffects.push('Strong Immunity (Vit C): -50% Infection');
  if (boredom >= 95) activeEffects.push('Severe Boredom: -2 Focus, +Stress');
  else if (boredom >= 75) activeEffects.push('Restless (Boredom): -1 Focus, +Stress');
  if (calories <= 10) activeEffects.push('Empty Fuel: -0.5°C Body Heat');

  return {
    proteinCarryMult,
    proteinHealMult,
    proteinPhysicalMod,
    vitaminCImmunityMult,
    vitaminCSicknessClearPerHr,
    boredomFocusMod,
    boredomSleepMult,
    calorieWarmthC,
    activeEffects,
  };
}

/**
 * Unified Stamina Primitive (short-term physical wind, synced 1:1 with `needs.exertion`).
 * Intertwined across ALL live physical states — picks the strictest active bottleneck:
 * - Incapacitated (HP <= 22%): 25% cap
 * - Hypothermia (<= 35.2°C) / Heatstroke (>= 39.2°C): 50% cap
 * - Tiredness (>= 90% / >= 70%): 50% / 75% cap
 * - Severe Dehydration (thirst >= 85%): 55% cap
 * - Injured (HP <= 55%): 65% cap
 * - Starvation (hunger >= 85%): 65% cap
 */
export function getActorStaminaState(
  actor?: Pick<CharacterProfile, 'primitives' | 'stats' | 'needs' | 'body' | 'hp' | 'bodyTempC'> | null
): StaminaState {
  const base = getActorBasePrimitives(actor);
  const max = deriveMaxStaminaFromVitality(base.vitality);
  const fatigue = Math.max(0, Math.min(100, actor?.needs?.fatigue ?? 10));
  const thirst = Math.max(0, Math.min(100, actor?.needs?.thirst ?? 15));
  const hunger = Math.max(0, Math.min(100, actor?.needs?.hunger ?? 15));
  const hp = actor?.body?.overallHealth ?? actor?.hp ?? 100;
  const bodyTempC = actor?.bodyTempC ?? 37.0;

  let capPct = 100;
  let capReason: string | undefined;
  const applyCap = (pct: number, reason: string) => {
    if (pct < capPct) {
      capPct = pct;
      capReason = reason;
    }
  };

  if (actor?.body?.deceased || hp <= 0) {
    applyCap(0, 'Deceased');
  } else if (actor?.body?.incapacitated || hp <= 22) {
    applyCap(25, 'Incapacitated');
  } else if (hp <= 55) {
    applyCap(65, 'Injured');
  }

  if (bodyTempC <= 35.2) applyCap(50, 'Hypothermic');
  else if (bodyTempC >= 39.2) applyCap(50, 'Overheated');

  if (fatigue >= 90) applyCap(50, 'Tired');
  else if (fatigue >= 70) applyCap(75, 'Drowsy');

  if (thirst >= 85) applyCap(55, 'Dehydrated');
  if (hunger >= 85) applyCap(65, 'Starving');

  const effectiveCap = Math.round((max * capPct) / 100);
  const exertion = Math.max(0, Math.min(100, actor?.needs?.exertion ?? 5));
  const rawCurrent = Math.round(((100 - exertion) * max) / 100);
  const current = Math.max(0, Math.min(effectiveCap, rawCurrent));
  const pct = Math.max(0, Math.min(100, Math.round((current / Math.max(1, max)) * 100)));
  const state: StaminaState['state'] =
    pct <= 10 || capPct <= 25 ? 'exhausted' : pct < 50 || capPct <= 55 ? 'winded' : 'fresh';
  return { current, max, effectiveCap, pct, tiredCapPct: capPct, capReason, state };
}

/**
 * Spends Stamina on an active physical task (Combat, Travel, Scavenge, Craft, Work).
 * Mutates `needs.exertion` cleanly so there is zero split state.
 */
export function spendActorStamina(
  actor: CharacterProfile,
  staminaCost: number
): { actor: CharacterProfile; spent: number; stamina: StaminaState } {
  const cost = Math.max(0, Math.round(staminaCost));
  if (cost <= 0) {
    return { actor, spent: 0, stamina: getActorStaminaState(actor) };
  }
  const base = getActorBasePrimitives(actor);
  const max = deriveMaxStaminaFromVitality(base.vitality);
  const exertionDelta = (cost / Math.max(1, max)) * 100;
  const prevNeeds = actor.needs ?? {
    hunger: 15,
    thirst: 15,
    fatigue: 10,
    exertion: 5,
    boredom: 10,
    stress: 10,
    pain: 0,
    wetness: 0,
    sickness: 0,
  };
  const nextExertion = Math.max(0, Math.min(100, Math.round(prevNeeds.exertion + exertionDelta)));
  const nextActor: CharacterProfile = {
    ...actor,
    needs: { ...prevNeeds, exertion: nextExertion },
    energy: Math.max(0, Math.round(100 - nextExertion)),
  };
  return {
    actor: nextActor,
    spent: cost,
    stamina: getActorStaminaState(nextActor),
  };
}

/**
 * Recovers short-term Stamina during Catch Breath / Rest / Wait without erasing Sleep Debt (Tiredness).
 * Respects the Tiredness ceiling (`tiredCapPct`: 75% when Drowsy, 50% when Collapsing).
 */
export function recoverActorStamina(
  actor: CharacterProfile,
  staminaGain: number
): { actor: CharacterProfile; gained: number; stamina: StaminaState } {
  const gain = Math.max(0, Math.round(staminaGain));
  const before = getActorStaminaState(actor);
  if (gain <= 0) return { actor, gained: 0, stamina: before };

  const minExertionFloor = Math.max(0, 100 - before.tiredCapPct);
  const exertionDrop = (gain / Math.max(1, before.max)) * 100;
  const prevNeeds = actor.needs ?? {
    hunger: 15,
    thirst: 15,
    fatigue: 10,
    exertion: 5,
    boredom: 10,
    stress: 10,
    pain: 0,
    wetness: 0,
    sickness: 0,
  };
  const nextExertion = Math.max(
    minExertionFloor,
    Math.min(100, Math.round(prevNeeds.exertion - exertionDrop))
  );
  const nextActor: CharacterProfile = {
    ...actor,
    needs: { ...prevNeeds, exertion: nextExertion },
    energy: Math.max(0, Math.round(100 - nextExertion)),
  };
  const after = getActorStaminaState(nextActor);
  return {
    actor: nextActor,
    gained: Math.max(0, after.current - before.current),
    stamina: after,
  };
}

export interface PrimitiveModifierNote {
  primitive: PrimitiveId;
  delta: number;
  reason: string;
}

export interface EffectivePrimitivesResult {
  base: CharacterPrimitives;
  effective: CharacterPrimitives;
  notes: PrimitiveModifierNote[];
}

/**
 * Computes live Effective Primitives after anatomical wounds, fatigue/encumbrance,
 * character traits, and startup Greed entry afflictions.
 */
export function computeEffectivePrimitives(
  actor?: Pick<
    CharacterProfile,
    'primitives' | 'stats' | 'body' | 'needs' | 'traits' | 'entryAfflictions' | 'gear'
  > | null
): EffectivePrimitivesResult {
  const base = getActorBasePrimitives(actor);
  const effective: CharacterPrimitives = { ...base };
  const notes: PrimitiveModifierNote[] = [];

  if (!actor) return { base, effective, notes };

  const apply = (primitive: PrimitiveId, delta: number, reason: string) => {
    if (delta === 0) return;
    effective[primitive] = Math.max(0, Math.min(6, effective[primitive] + delta));
    notes.push({ primitive, delta, reason });
  };

  // 1. Entry afflictions (from high-Greed startup bust)
  for (const aff of actor.entryAfflictions ?? []) {
    for (const pid of PRIMITIVE_ORDER) {
      const pen = aff.primitivePenalties?.[pid];
      if (typeof pen === 'number' && pen !== 0) {
        apply(pid, pen, aff.label);
      }
    }
  }

  // 2. Anatomical body wounds -> targeted primitive penalties
  const parts = actor.body?.parts;
  if (parts) {
    let legWounds = 0;
    let headWounds = 0;
    let bleedingCount = 0;
    for (const part of Object.values(parts)) {
      const activeWounds = (part.wounds ?? []).filter((w) => w.hoursToHeal > 0);
      if (activeWounds.length === 0) continue;
      if (/(Leg|Foot|Groin)/.test(part.partId)) legWounds += activeWounds.length;
      if (/(Head|Neck)/.test(part.partId)) headWounds += activeWounds.length;
      for (const w of activeWounds) {
        if (w.bleedingRate > 0 && !w.bandaged) bleedingCount += 1;
      }
    }
    if (legWounds > 0) {
      apply('speed', -Math.min(2, legWounds), 'Leg/Foot Wound');
    }
    if (headWounds > 0) {
      apply('perception', -Math.min(2, headWounds), 'Head Trauma');
    }
    if (bleedingCount > 0) {
      apply('vitality', -1, 'Active Bleeding');
      apply('charisma', -1, 'Bloodied');
    }
  }

  // 3. Physiology: Stamina (short-term exertion) vs Tiredness (sleep debt) & Pain
  if (actor.needs) {
    const exertion = actor.needs.exertion ?? 0;
    if (exertion >= 95) {
      apply('speed', -2, 'Exhausted (0 Stamina)');
    } else if (exertion >= 75) {
      apply('speed', -1, 'Winded (Low Stamina)');
    }
    if ((actor.needs.fatigue ?? 0) >= 75) {
      apply('perception', -1, 'Drowsy (Tired)');
    }
    if ((actor.needs.pain ?? 0) >= 65) {
      apply('perception', -1, 'Severe Pain');
    }
  }

  // 4. Trait bonuses/penalties
  for (const t of actor.traits ?? []) {
    const lower = `${t.name} ${t.description}`.toLowerCase();
    if (t.kind === 'strength') {
      if (/(light foot|quiet foot|nimble|quick|agile|sprinter)/.test(lower)) {
        apply('speed', 1, t.name);
      } else if (/(observant|keen eye|eagle|sharp)/.test(lower)) {
        apply('perception', 1, t.name);
      } else if (/(empathetic|charm|silver tongue|leader)/.test(lower)) {
        apply('charisma', 1, t.name);
      } else if (/(resilient|thick skin|tough|iron)/.test(lower)) {
        apply('vitality', 1, t.name);
      }
    } else if (t.kind === 'flaw') {
      if (/(clumsy|slow|limp)/.test(lower)) {
        apply('speed', -1, t.name);
      } else if (/(poor eyesight|nearsighted|blind)/.test(lower)) {
        apply('perception', -1, t.name);
      }
    }
  }

  return { base, effective, notes };
}

/**
 * Matches a scenario-authored CustomSkillDef from action text or category.
 */
export function matchCustomSkillForAction(
  text: string,
  category: string | undefined,
  schema?: WorldSchema
): CustomSkillDef | null {
  const skills = schema?.skills;
  if (!skills || skills.length === 0) return null;
  const hay = `${text} ${category || ''}`.toLowerCase();

  let best: CustomSkillDef | null = null;
  let bestHits = 0;
  for (const sk of skills) {
    let hits = 0;
    const labelLow = sk.label.toLowerCase();
    if (labelLow.length >= 3 && hay.includes(labelLow)) hits += 3;
    for (const kw of sk.keywords ?? []) {
      const clean = kw.trim().toLowerCase();
      if (clean.length >= 3 && hay.includes(clean)) hits += 2;
    }
    if (hits > bestHits) {
      bestHits = hits;
      best = sk;
    }
  }
  return best;
}

/**
 * Computes combined dice correctiveness modifier from:
 * 1. Core or Scenario-Authored Custom Skill level
 * 2. Linked Universal Primitive synergy (+1 when effective >= 3, -1 when crippled to 0)
 * 3. Cross-skill synergy (`synergyWith` at Lv 2+)
 */
export function resolveSkillAndPrimitiveSynergy(params: {
  actor?: CharacterProfile | null;
  coreSkillId?: SkillId;
  customSkill?: CustomSkillDef | null;
}): { modifiers: RollModifierItem[]; totalMod: number } {
  const { actor, coreSkillId, customSkill } = params;
  if (!actor) return { modifiers: [], totalMod: 0 };

  const modifiers: RollModifierItem[] = [];
  const { effective } = computeEffectivePrimitives(actor);

  if (customSkill) {
    const progress: SkillProgress | undefined = actor.customSkills?.[customSkill.id];
    const lvl = progress?.level ?? 0;
    if (lvl > 0) {
      const bonus = lvl >= 4 ? 2 : 1;
      modifiers.push({ label: `${customSkill.shortLabel || customSkill.label} Lv${lvl}`, value: bonus });
    }

    // Linked Primitive synergy
    const primId = customSkill.linkedPrimitive;
    const primVal = effective[primId];
    const primMeta = PRIMITIVE_CATALOG[primId];
    if (primVal >= 3) {
      modifiers.push({ label: `${primMeta.shortLabel} Synergy`, value: 1 });
    } else if (primVal === 0) {
      modifiers.push({ label: `Low ${primMeta.shortLabel}`, value: -1 });
    }

    // Cross-skill synergy (`synergyWith`)
    for (const synId of customSkill.synergyWith ?? []) {
      const coreLvl = (actor.skills as Record<string, SkillProgress> | undefined)?.[synId]?.level ?? 0;
      const customLvl = actor.customSkills?.[synId]?.level ?? 0;
      if (Math.max(coreLvl, customLvl) >= 2) {
        modifiers.push({ label: 'Cross-Skill Synergy', value: 1 });
        break;
      }
    }
  } else if (coreSkillId) {
    const primId = CORE_SKILL_PRIMITIVE[coreSkillId];
    const primVal = effective[primId];
    const primMeta = PRIMITIVE_CATALOG[primId];
    if (primVal >= 3) {
      modifiers.push({ label: `${primMeta.shortLabel} Synergy`, value: 1 });
    } else if (primVal === 0) {
      modifiers.push({ label: `Low ${primMeta.shortLabel}`, value: -1 });
    }
  }

  const rawSum = modifiers.reduce((acc, m) => acc + m.value, 0);
  const totalMod = Math.max(-2, Math.min(3, rawSum));
  return { modifiers, totalMod };
}

/**
 * Learn-by-doing XP award for a scenario-authored CustomSkill (100 XP per level, max Lv 5).
 */
export function awardCustomSkillXp(
  customSkills: Record<string, SkillProgress> | undefined,
  skillId: string,
  xpGain: number
): { customSkills: Record<string, SkillProgress>; leveledUp: boolean; newLevel: number } {
  const next: Record<string, SkillProgress> = { ...(customSkills ?? {}) };
  const cur = next[skillId] ?? { level: 0, xp: 0 };
  if (cur.level >= 5 || xpGain <= 0) {
    next[skillId] = cur;
    return { customSkills: next, leveledUp: false, newLevel: cur.level };
  }
  let totalXp = cur.xp + Math.round(xpGain);
  let level = cur.level;
  let leveledUp = false;
  while (totalXp >= 100 && level < 5) {
    totalXp -= 100;
    level += 1;
    leveledUp = true;
  }
  next[skillId] = { level, xp: level >= 5 ? 0 : totalXp };
  return { customSkills: next, leveledUp, newLevel: level };
}

// ============================================================================
// Darkest Dungeon Speed-Ordered Initiative & Turn-Order Ribbon Engine
// ============================================================================

export function computePlayerInitiativeSpeed(actor?: CharacterProfile | null): {
  initiative: number;
  baseInitiative: number;
  speedDelta: number;
  speedNotes: string[];
} {
  const { base, effective, notes } = computeEffectivePrimitives(actor);
  const baseInitiative = 4 + base.speed * 2;
  const initiative = Math.max(1, 4 + effective.speed * 2);
  const speedNotes = notes
    .filter((n) => n.primitive === 'speed')
    .map((n) => `${n.delta > 0 ? '+' : ''}${n.delta * 2} ${n.reason}`);
  return {
    initiative,
    baseInitiative,
    speedDelta: initiative - baseInitiative,
    speedNotes,
  };
}

export function computeEnemyInitiativeSpeed(enemy: RoomEnemy): number {
  if (typeof enemy.speed === 'number' && Number.isFinite(enemy.speed)) {
    return Math.max(1, 2 + Math.round(enemy.speed) * 2);
  }
  const low = enemy.name.toLowerCase();
  let bonus = 0;
  if (/(sprinter|runner|hound|stalker|fast|swift|assassin)/.test(low)) bonus += 3;
  if (/(shambler|horde|brute|heavy|golem|slow)/.test(low)) bonus -= 2;
  return Math.max(2, 3 + enemy.threatLevel * 2 + bonus);
}

/**
 * Builds a speed map (`accountId -> initiative`) used to sort `roundState.turnOrder`
 * highest Speed first (Darkest Dungeon style).
 */
export function buildSpeedByAccountMap(
  participants: Record<string, CharacterProfile>,
  onlineAccountIds: string[]
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of onlineAccountIds) {
    out[id] = computePlayerInitiativeSpeed(participants[id]).initiative;
  }
  return out;
}

export function computeNpcInitiativeSpeed(npc: CampaignNpc): number {
  if (typeof npc.speed === 'number' && Number.isFinite(npc.speed)) {
    return Math.max(2, 4 + Math.round(npc.speed) * 2);
  }
  const stealth = npc.skills?.stealth ?? 0;
  const combat = npc.skills?.combat ?? 0;
  return Math.max(4, 6 + Math.min(4, stealth + Math.floor(combat / 2)));
}

export interface TurnOrderSlot {
  id: string;
  kind: 'player' | 'ally' | 'enemy';
  name: string;
  roleHint?: string;
  color: string;
  avatarUrl?: string;
  initiative: number;
  speedDelta: number;
  speedNotes: string[];
  isActive: boolean;
  hasActed: boolean;
  isMe?: boolean;
  hpLabel?: string;
  /** True when this slot is in the same room as the viewing player (false for split-party players elsewhere). */
  inSameRoom?: boolean;
  /** Room title when the player is in a different room from the viewer. */
  roomTitle?: string;
}

/**
 * Produces the sorted Darkest Dungeon Turn-Order Ribbon combining all online players,
 * allied followers in the active room, and active (undefeated) enemies, ordered highest Speed -> lowest.
 * Round-1 combat initiator gets +2 Initiative Speed advantage!
 */
export function buildTurnOrderRibbonSlots(params: {
  participants: Record<string, CharacterProfile>;
  onlineAccountIds: string[];
  myAccountId?: string;
  world?: WorldConfig | null;
  roundState: RoundState;
}): TurnOrderSlot[] {
  const { participants, onlineAccountIds, myAccountId, world, roundState } = params;
  const slots: TurnOrderSlot[] = [];

  const isRound1Combat = Boolean(world?.combat?.active && world.combat.round <= 1);
  const playerInitBonus = isRound1Combat && world?.combat?.initiator === 'player' ? 2 : 0;
  const enemyInitBonus = isRound1Combat && world?.combat?.initiator === 'enemy_ambush' ? 2 : 0;

  const orderIds =
    roundState.turnOrder.length > 0
      ? roundState.turnOrder
      : onlineAccountIds;

  // Determine the viewing player's room so NPCs & enemies are strictly spatially scoped to THEIR room!
  const viewerProfile = myAccountId ? participants[myAccountId] : undefined;
  const viewerNodeId =
    (viewerProfile ? getPlayerNodeId(world?.campaignMap, viewerProfile) : undefined) ||
    world?.campaignMap?.activeNodeId ||
    '';

  for (const acctId of orderIds) {
    const p = participants[acctId];
    if (!p) continue;
    const spd = computePlayerInitiativeSpeed(p);
    const pNodeId = getPlayerNodeId(world?.campaignMap, p);
    const inSameRoom = !viewerNodeId || !pNodeId || pNodeId === viewerNodeId;
    const pNodeTitle =
      !inSameRoom && pNodeId
        ? world?.campaignMap?.nodes.find((n) => n.id === pNodeId)?.title
        : undefined;
    slots.push({
      id: acctId,
      kind: 'player',
      name: p.name,
      color: p.color,
      avatarUrl: p.avatarDataUrl,
      initiative: spd.initiative + playerInitBonus,
      speedDelta: spd.speedDelta + playerInitBonus,
      speedNotes: [
        ...spd.speedNotes,
        ...(playerInitBonus > 0 ? ['+2 First Strike'] : []),
      ],
      isActive: roundState.activeTurnAccountId === acctId,
      hasActed: roundState.actedAccountIds.includes(acctId),
      isMe: acctId === myAccountId,
      hpLabel: `${p.hp}/${p.maxHp}`,
      inSameRoom,
      ...(pNodeTitle ? { roomTitle: pNodeTitle } : {}),
    });
  }

  // Strictly scope allied followers & undefeated enemies to the viewing player's current room
  // so an NPC/enemy in Player 1's room NEVER appears in Player 2's Order ribbon when split up!
  const alliedFollowers = viewerNodeId
    ? (world?.npcs ?? []).filter(
        (n) =>
          n.alive &&
          Boolean(n.followingAccountId) &&
          (n.currentNodeId || n.homeNodeId || '') === viewerNodeId
      )
    : [];
  for (const ally of alliedFollowers) {
    slots.push({
      id: `ally:${ally.id}`,
      kind: 'ally',
      name: ally.name,
      roleHint: ally.relationLabel || ally.role,
      color: '#34d399',
      initiative: computeNpcInitiativeSpeed(ally) + playerInitBonus,
      speedDelta: playerInitBonus,
      speedNotes: playerInitBonus > 0 ? ['+2 First Strike'] : [],
      isActive: false,
      hasActed: false,
      hpLabel: `${ally.health ?? 100}/100 HP`,
      inSameRoom: true,
    });
  }

  const viewerNode = viewerNodeId
    ? world?.campaignMap?.nodes.find((n) => n.id === viewerNodeId)
    : undefined;
  const activeEnemies = (viewerNode?.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);
  for (const enemy of activeEnemies) {
    slots.push({
      id: `enemy:${enemy.id}`,
      kind: 'enemy',
      name: enemy.name,
      roleHint: viewerNode?.title,
      color: '#f43f5e',
      initiative: computeEnemyInitiativeSpeed(enemy) + enemyInitBonus,
      speedDelta: enemyInitBonus,
      speedNotes: enemyInitBonus > 0 ? ['+2 Ambush Surprise'] : [],
      isActive: false,
      hasActed: false,
      hpLabel: `Vit ${enemy.vitality}/${enemy.maxVitality}`,
      inSameRoom: true,
    });
  }

  // Highest initiative first; players -> allies -> enemies on ties; stable tie-break by turnOrder index
  const kindRank = { player: 0, ally: 1, enemy: 2 } as const;
  const orderIdx = new Map(orderIds.map((id, idx) => [id, idx]));
  slots.sort((a, b) => {
    if (b.initiative !== a.initiative) return b.initiative - a.initiative;
    if (a.kind !== b.kind) return kindRank[a.kind] - kindRank[b.kind];
    return (orderIdx.get(a.id) ?? 99) - (orderIdx.get(b.id) ?? 99);
  });

  return slots;
}
