import type {
  CharacterPrimitives,
  CharacterProfile,
  CharacterStats,
  CustomSkillDef,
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
    description: 'Max Health (80 + VIT×10), carry tolerance, and resistance to bleeding & exhaustion.',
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

export const PRIMITIVE_CREATION_BUDGET = 6;
export const DEFAULT_PRIMITIVES: CharacterPrimitives = {
  vitality: 2,
  speed: 2,
  charisma: 1,
  perception: 1,
};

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

  // 3. Physiology fatigue & severe stress/pain
  if (actor.needs) {
    if ((actor.needs.fatigue ?? 0) >= 75) {
      apply('speed', -1, 'Exhausted');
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

export interface TurnOrderSlot {
  id: string;
  kind: 'player' | 'enemy';
  name: string;
  color: string;
  avatarUrl?: string;
  initiative: number;
  speedDelta: number;
  speedNotes: string[];
  isActive: boolean;
  hasActed: boolean;
  isMe?: boolean;
  hpLabel?: string;
}

/**
 * Produces the sorted Darkest Dungeon Turn-Order Ribbon combining all online players
 * and active (undefeated) enemies in the spotlight room, ordered highest Speed -> lowest.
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

  const orderIds =
    roundState.turnOrder.length > 0
      ? roundState.turnOrder
      : onlineAccountIds;

  for (const acctId of orderIds) {
    const p = participants[acctId];
    if (!p) continue;
    const spd = computePlayerInitiativeSpeed(p);
    slots.push({
      id: acctId,
      kind: 'player',
      name: p.name,
      color: p.color,
      avatarUrl: p.avatarDataUrl,
      initiative: spd.initiative,
      speedDelta: spd.speedDelta,
      speedNotes: spd.speedNotes,
      isActive: roundState.activeTurnAccountId === acctId,
      hasActed: roundState.actedAccountIds.includes(acctId),
      isMe: acctId === myAccountId,
      hpLabel: `${p.hp}/${p.maxHp}`,
    });
  }

  // Include undefeated enemies in the active/local player's room so combat turn order feels like Darkest Dungeon!
  const focusPlayer =
    (roundState.activeTurnAccountId && participants[roundState.activeTurnAccountId]) ||
    (myAccountId && participants[myAccountId]) ||
    undefined;
  const focusNodeId = focusPlayer
    ? getPlayerNodeId(world?.campaignMap, focusPlayer)
    : world?.campaignMap?.activeNodeId;
  const focusNode = world?.campaignMap?.nodes.find((n) => n.id === focusNodeId);
  const activeEnemies = (focusNode?.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);

  for (const enemy of activeEnemies) {
    slots.push({
      id: `enemy:${enemy.id}`,
      kind: 'enemy',
      name: enemy.name,
      color: '#f43f5e',
      initiative: computeEnemyInitiativeSpeed(enemy),
      speedDelta: 0,
      speedNotes: [],
      isActive: false,
      hasActed: false,
      hpLabel: `Vit ${enemy.vitality}/${enemy.maxVitality}`,
    });
  }

  // Highest initiative first; players win ties over enemies; stable tie-break by turnOrder index
  const orderIdx = new Map(orderIds.map((id, idx) => [id, idx]));
  slots.sort((a, b) => {
    if (b.initiative !== a.initiative) return b.initiative - a.initiative;
    if (a.kind !== b.kind) return a.kind === 'player' ? -1 : 1;
    return (orderIdx.get(a.id) ?? 99) - (orderIdx.get(b.id) ?? 99);
  });

  return slots;
}
