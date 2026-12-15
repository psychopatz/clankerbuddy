import type {
  BodyPartId,
  CallMatchKind,
  CharacterAbility,
  CharacterProfile,
  DicePresetId,
  DiceRoll,
  DiceSpec,
  GearItem,
  PrimitiveId,
  RiskAssessment,
  RollBand,
  RollModifierItem,
  RoundState,
  SkillId,
  SubmitEntryKind,
  SuggestedChoice,
  WorldRuleset,
  WorldSchema,
  WoundArchetype,
} from '../../types/rpg';
import { extractReasoningAndContent } from '../llm/reasoning';
import { isBrokenChoiceText, trimAtWordBoundary } from './validator';

export const DICE_PRESETS: Record<DicePresetId, DiceSpec> = {
  '1d6': {
    id: '1d6',
    count: 1,
    sides: 6,
    min: 1,
    max: 6,
    difficulty: 'easy',
    difficultyLabel: 'Easy',
    label: '1 Die (1–6 · Easy / High Call Odds)',
  },
  '2d6': {
    id: '2d6',
    count: 2,
    sides: 6,
    min: 2,
    max: 12,
    difficulty: 'standard',
    difficultyLabel: 'Standard',
    label: '2 Dice (2–12 · Standard Adventure)',
  },
  '3d6': {
    id: '3d6',
    count: 3,
    sides: 6,
    min: 3,
    max: 18,
    difficulty: 'hard',
    difficultyLabel: 'Hard',
    label: '3 Dice (3–18 · Hard / Diluted Odds)',
  },
  '4d6': {
    id: '4d6',
    count: 4,
    sides: 6,
    min: 4,
    max: 24,
    difficulty: 'brutal',
    difficultyLabel: 'Brutal',
    label: '4 Dice (4–24 · Brutal Challenge)',
  },
  '5d6': {
    id: '5d6',
    count: 5,
    sides: 6,
    min: 5,
    max: 30,
    difficulty: 'extreme',
    difficultyLabel: 'Extreme',
    label: '5 Dice (5–30 · Extreme Challenge)',
  },
  '6d6': {
    id: '6d6',
    count: 6,
    sides: 6,
    min: 6,
    max: 36,
    difficulty: 'nightmare',
    difficultyLabel: 'Nightmare',
    label: '6 Dice (6–36 · Nightmare Odds)',
  },
};

export function diceIdForCount(count: number): DicePresetId {
  const clamped = Math.max(1, Math.min(6, Math.round(count)));
  return `${clamped}d6` as DicePresetId;
}

export function getDiceSpec(id?: DicePresetId, countOverride?: number): DiceSpec {
  if (typeof countOverride === 'number' && Number.isFinite(countOverride)) {
    return DICE_PRESETS[diceIdForCount(countOverride)];
  }
  return (id && DICE_PRESETS[id]) || DICE_PRESETS['2d6'];
}

export function mapCategoryToStatKey(category?: string | null): 'body' | 'mind' | 'craft' {
  const c = (category || '').toLowerCase();
  if (c.includes('combat') || c.includes('athletics')) return 'body';
  if (c.includes('arcane') || c.includes('social') || c.includes('investigat')) return 'mind';
  return 'craft';
}

const PRIMITIVE_SHORT: Record<PrimitiveId, string> = {
  vitality: 'VIT',
  speed: 'SPD',
  charisma: 'CHA',
  perception: 'PER',
};

const SKILL_TO_PRIMITIVE: Record<SkillId, PrimitiveId> = {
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

function resolveEffectivePrimitiveValue(
  player: Pick<
    CharacterProfile,
    'primitives' | 'stats' | 'body' | 'needs' | 'entryAfflictions'
  >,
  primitiveId: PrimitiveId
): number {
  let val: number;
  if (player.primitives && typeof player.primitives[primitiveId] === 'number') {
    val = Math.max(0, Math.min(5, Math.round(player.primitives[primitiveId])));
  } else if (player.stats) {
    // Seamless legacy fallback without double-counting
    if (primitiveId === 'vitality') val = Math.max(0, Math.min(5, 1 + Math.round(player.stats.body ?? 0)));
    else if (primitiveId === 'speed') val = Math.max(0, Math.min(5, 1 + Math.round(player.stats.craft ?? 0)));
    else if (primitiveId === 'charisma') val = Math.max(0, Math.min(5, 1 + Math.max(0, Math.round((player.stats.mind ?? 0) * 0.5))));
    else val = Math.max(0, Math.min(5, 1 + Math.round(player.stats.mind ?? 0)));
  } else {
    val = 1;
  }

  for (const aff of player.entryAfflictions ?? []) {
    const pen = aff.primitivePenalties?.[primitiveId];
    if (typeof pen === 'number' && pen !== 0) val += pen;
  }

  const parts = player.body?.parts;
  if (parts) {
    let legWounds = 0;
    let headWounds = 0;
    let bleeding = 0;
    for (const part of Object.values(parts)) {
      const active = (part.wounds ?? []).filter((w) => w.hoursToHeal > 0);
      if (active.length === 0) continue;
      if (/(Leg|Foot|Groin)/.test(part.partId)) legWounds += active.length;
      if (/(Head|Neck)/.test(part.partId)) headWounds += active.length;
      for (const w of active) {
        if (w.bleedingRate > 0 && !w.bandaged) bleeding += 1;
      }
    }
    if (primitiveId === 'speed' && legWounds > 0) val -= Math.min(2, legWounds);
    if (primitiveId === 'perception' && headWounds > 0) val -= Math.min(2, headWounds);
    if ((primitiveId === 'vitality' || primitiveId === 'charisma') && bleeding > 0) val -= 1;
  }

  if (player.needs) {
    if (primitiveId === 'speed') {
      if ((player.needs.exertion ?? 0) >= 95) val -= 2;
      else if ((player.needs.exertion ?? 0) >= 75) val -= 1;
    }
    if (primitiveId === 'perception') {
      if ((player.needs.fatigue ?? 0) >= 75) val -= 1;
      if ((player.needs.pain ?? 0) >= 65) val -= 1;
    }
  }

  return Math.max(0, Math.min(6, val));
}

/**
 * Unified single-source-of-truth roll modifier calculator (used identically by
 * DiceRollModal preview, Host submitEntry, and worldGraph scouting):
 * - Governing Universal Primitive (VIT/SPD/CHA/PER): 0 -> -1, 1–2 -> 0, 3–4 -> +1, 5+ -> +2
 * - Core Skill OR Scenario-Authored Custom Skill + Cross-Skill Synergy
 * - Matching Traits, Attached Gear/Ability, Circle Spot (+1), Assist, Improvised, Condition
 * Zero legacy body/mind/craft double-counting!
 */
export function computeCharacterRollModifiers(params: {
  player?: Pick<
    CharacterProfile,
    | 'primitives'
    | 'stats'
    | 'traits'
    | 'skills'
    | 'customSkills'
    | 'body'
    | 'needs'
    | 'entryAfflictions'
    | 'condition'
    | 'assistFrom'
  > | null;
  ruleset?: WorldRuleset | null;
  schema?: WorldSchema | null;
  category?: string | null;
  actionText?: string;
  linkedItem?: GearItem | null;
  linkedAbility?: CharacterAbility | null;
  precisionBonus?: boolean;
  capabilityPenalty?: number;
}): RollModifierItem[] {
  const mods: RollModifierItem[] = [];
  const { player, schema, category, actionText = '', linkedItem, linkedAbility } = params;
  const hay = `${category || ''} ${actionText}`.toLowerCase();

  // 1. Identify matching Core Skill and optional Scenario-Authored Custom Skill
  const coreSkillKey: SkillId =
    /\b(combat|attack|strike|slash|shoot|fight|parry|kill|stab|punch)\b/.test(hay)
      ? 'combat'
      : /\b(stealth|sneak|hide|lockpick)\b/.test(hay)
        ? 'stealth'
        : /\b(scout|survey|track|recon)\b/.test(hay)
          ? 'scouting'
          : /\b(bandage|heal|treat|stitch|medical|first aid)\b/.test(hay)
            ? 'firstAid'
            : /\b(scavenge|search|loot|forage)\b/.test(hay)
              ? 'scavenging'
              : /\b(repair|craft|hack|breach|barricade|build|tech)\b/.test(hay)
                ? 'mechanics'
                : /\b(social|persuade|negotiate|bluff|intimidate|trade)\b/.test(hay)
                  ? 'persuasion'
                  : /\b(notice|inspect|spot|listen|observe|investigat)\b/.test(hay)
                    ? 'perception'
                    : 'endurance';

  let matchedCustom: NonNullable<WorldSchema['skills']>[number] | null = null;
  if (schema?.skills && schema.skills.length > 0) {
    let bestHits = 0;
    for (const sk of schema.skills) {
      let hits = 0;
      const labelLow = sk.label.toLowerCase();
      if (labelLow.length >= 3 && hay.includes(labelLow)) hits += 3;
      for (const kw of sk.keywords ?? []) {
        const clean = kw.trim().toLowerCase();
        if (clean.length >= 3 && hay.includes(clean)) hits += 2;
      }
      if (hits > bestHits) {
        bestHits = hits;
        matchedCustom = sk;
      }
    }
  }

  // 2. Governing Universal Primitive (single clean contribution — never double-counted with legacy stats!)
  if (player) {
    const governingPrimitive: PrimitiveId =
      matchedCustom?.linkedPrimitive ?? SKILL_TO_PRIMITIVE[coreSkillKey];
    const effPrim = resolveEffectivePrimitiveValue(player, governingPrimitive);
    const primMod = effPrim >= 5 ? 2 : effPrim >= 3 ? 1 : effPrim === 0 ? -1 : 0;
    if (primMod !== 0) {
      const short = PRIMITIVE_SHORT[governingPrimitive];
      mods.push({
        label: primMod < 0 ? `Low ${short}` : `${short} ${effPrim}`,
        value: primMod,
      });
    }
  }

  // 3. Learned Practical Skill (Custom Skill if matched, else Core Skill) + Cross-Skill Synergy
  if (player) {
    if (matchedCustom) {
      const cLvl = player.customSkills?.[matchedCustom.id]?.level ?? 0;
      const cBonus = cLvl >= 4 ? 2 : cLvl >= 1 ? 1 : 0;
      if (cBonus > 0) {
        mods.push({
          label: `${matchedCustom.shortLabel || matchedCustom.label} Lv${cLvl}`,
          value: cBonus,
        });
      }
      for (const synId of matchedCustom.synergyWith ?? []) {
        const coreSyn = (player.skills as Record<string, { level: number }> | undefined)?.[synId]?.level ?? 0;
        const customSyn = player.customSkills?.[synId]?.level ?? 0;
        if (Math.max(coreSyn, customSyn) >= 2) {
          mods.push({ label: 'Cross-Skill Synergy', value: 1 });
          break;
        }
      }
    } else if (player.skills) {
      const lvl = player.skills[coreSkillKey]?.level ?? 0;
      const skillBonus = lvl >= 4 ? 2 : lvl >= 2 ? 1 : 0;
      if (skillBonus > 0) {
        mods.push({
          label: `${coreSkillKey[0].toUpperCase()}${coreSkillKey.slice(1)} Lv${lvl}`,
          value: skillBonus,
        });
      }
    }
  }

  if (player?.traits && player.traits.length > 0) {
    for (const trait of player.traits) {
      const matched =
        trait.tags.some((t) => t.length >= 3 && hay.includes(t.toLowerCase())) ||
        /\b(luck|lucky|precision|focus|steady|clumsy|anxious|unlucky)\b/i.test(trait.name);
      if (matched) {
        mods.push({
          label: trait.name,
          value: trait.kind === 'strength' ? 1 : -1,
        });
      }
    }
  }

  if (linkedItem?.bonus && linkedItem.bonus !== 0) {
    mods.push({ label: linkedItem.name, value: linkedItem.bonus });
  }
  if (linkedAbility?.bonus && linkedAbility.bonus !== 0) {
    mods.push({ label: linkedAbility.name, value: linkedAbility.bonus });
  }
  if (params.precisionBonus) {
    mods.push({ label: 'Circle Spot', value: 1 });
  }
  if (player?.assistFrom) {
    mods.push({ label: `Assist (${player.assistFrom})`, value: 1 });
  }
  if (params.capabilityPenalty && params.capabilityPenalty < 0) {
    mods.push({ label: 'Improvised', value: params.capabilityPenalty });
  }

  // Condition drag when wounded/impaired
  const cond = (player?.condition || '').trim().toLowerCase();
  if (cond && cond !== 'healthy' && cond !== 'downed' && cond !== 'deceased') {
    mods.push({ label: player!.condition, value: -1 });
  }

  return mods;
}

export function cryptoRandomUnit(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

export function generateRollSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return (arr[0] >>> 0) || 1337;
  }
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

interface RiskRule {
  category: string;
  pattern: RegExp;
}

const RISK_RULES: RiskRule[] = [
  {
    category: 'Combat',
    pattern:
      /\b(attacks?|strikes?|slash(?:es|ing)?|stabs?|stabbing|shoots?|shooting|fire at|open fire|aim at|snipe|punch(?:es|ing)?|kicks?|tackle|grapple|wrestle|shove|bash(?:es|ing)?|smash(?:es|ing)?|ambush|swing at|parry|block|dodge|duck under|throw|hurl|blast|knock out|subdue|restrain|disarm|draw (?:my )?(?:blade|sword|gun|weapon|pistol|dagger)|charge at|lunge|counterattack|kills?|killing|execute|suicide|self[- ]?harm|slit(?:s|ting)?|strangle|chok(?:e|es|ing)|bludgeon|bang(?:s|ing)?\s+(?:(?:my|our|his|her|their)\s+)?heads?)\b/i,
  },
  {
    category: 'Stealth',
    pattern:
      /\b(sneak|stealth|creep|tiptoe|hide|conceal|blend in|shadow|stalk|slip past|slip behind|pickpocket|steal|snatch|swipe|pilfer|eavesdrop|muffle|silence|duck out of sight|stay hidden|crawl quietly)\b/i,
  },
  {
    category: 'Breach & Tech',
    pattern:
      /\b(hack|breach|bypass|override|jack in|lockpick|pick the lock|pick lock|pry open|pry|force open|break open|break in|hotwire|rewire|sabotage|jam|decrypt|crack the|defuse|disable|rig|tamper|splice|upload|wipe the tracker)\b/i,
  },
  {
    category: 'Athletics',
    pattern:
      /\b(climb|scale|leap|jump|vault|sprint|dash|run past|flee|escape|swim|dive|balance|swing across|backflip|roll away|ram|kick down|shoulder|push through|pull up|hoist|catch|brace)\b/i,
  },
  {
    category: 'Social Risk',
    pattern:
      /\b(persuade|convince|intimidate|threaten|bluff|lie|deceive|trick|bribe|haggle|interrogate|coerce|distract|provoke|taunt|fast-talk|sweet-talk|charm|demand|blackmail|impersonate|forge)\b/i,
  },
  {
    category: 'Survival & Craft',
    pattern:
      /\b(search for traps|check for traps|disarm trap|treat|patch up|bandage|stabilize|heal|perform|track|hunt|forage|scavenge|repair|fix|barricade|fortify|decipher|translate|brew|ignite|throw a flare|light the fuse)\b/i,
  },
  {
    category: 'Arcane',
    pattern:
      /\b(cast|channel|conjure|summon|enchant|banish|ward|hex|curse|ritual|telekinesis|psychic|invoke)\b/i,
  },
];

export interface DeliberateHarmIntent {
  kind: 'none' | 'self_harm' | 'pvp_harm' | 'mutual_harm';
  severity: 1 | 2 | 3 | 4;
  partId: BodyPartId;
  woundType: WoundArchetype;
  lethalAttempt: boolean;
  reason: string;
}

const SELF_HARM_LETHAL_RX =
  /\b(kills?\s+(?:my\s*self|myself|self|ourselves|us)|commit(?:s|ting)?\s+suicide|attempts?\s+suicide|suicid(?:e|al)|end(?:s|ing)?\s+(?:my|our)\s+li(?:fe|ves)|take(?:s|ing)?\s+(?:my|our)\s+own\s+life|slit(?:s|ting)?\s+(?:my|our)\s+(?:throat|neck|wrists?)|hang(?:s|ing)?\s+(?:my\s*self|myself|self)|shoot(?:s|ing)?\s+(?:my\s*self|myself|self)\s+(?:in\s+the\s+head)?|overdos(?:e|es|ing)?)\b/i;

const SELF_HARM_TRAUMA_RX =
  /\b((?:bang(?:s|ing)?|slam(?:s|ming)?|smash(?:es|ing)?|bash(?:es|ing)?|ram(?:s|ming)?|beat(?:s|ing)?)\s+(?:(?:my|our|his|her|their)\s+)?(?:head|heads|skull|face)(?:\s+(?:into|against|on)\s+[\w\s]+)?|(?:stab(?:s|bing)?|cut(?:s|ting)?|slice(?:s|ing)?|slash(?:es|ing)?|burn(?:s|ing)?|poison(?:s|ing)?|hurt(?:s|ing)?|injur(?:e|es|ing)?|impale(?:s|ing)?|choke(?:s|ing)?)\s+(?:my\s*self|myself|self|ourselves|(?:(?:my|our|his|her|their)\s+)?(?:own\s+)?(?:throat|neck|wrist|wrists|forearm|chest|head|skull|heart|stomach|gut|arm|leg|hand))|(?:jump(?:s|ing)?|leap(?:s|ing)?|throw(?:s|ing)?\s+myself)\s+(?:off|out\s+of)\s+(?:the\s+)?(?:roof|ledge|window|balcony|cliff|bridge))\b/i;

const MUTUAL_HARM_CUE_RX =
  /\b(with\s+\w+|our\s+heads?|killing\s+us|kill\s+us|both\s+of\s+us|ourselves|together)\b/i;

const PVP_VIOLENT_RX =
  /\b(kills?|killing|stabs?|stabbing|shoots?|shooting|slash(?:es|ing)?|slice(?:s|ing)?|punch(?:es|ing)?|kicks?|bash(?:es|ing)?|smash(?:es|ing)?|strikes?|attacks?|chok(?:e|es|ing)|strangl(?:e|es|ing)|bludgeon|beats?|bang(?:s|ing)?\s+(?:our|his|her|their)\s+heads?|slams?\s+(?:his|her|their)\s+head|hurts?|injur(?:e|es|ing)?)\b/i;

/**
 * Deterministic semantic harm classifier for deliberate self-harm, mutual harm, and PvP trauma.
 * Ensures actions like "*kills self*" or "*banging our heads into the concrete*" always
 * inflict real 17-part PZ anatomical wounds instead of leaving HP at 100/100.
 */
export function detectDeliberateHarmIntent(params: {
  text: string;
  targetIsAlly?: boolean;
  semanticHarmHint?: 'none' | 'self' | 'pvp' | 'mutual';
}): DeliberateHarmIntent {
  const clean = params.text.trim();
  if (!clean) {
    return {
      kind: 'none',
      severity: 1,
      partId: 'Torso_Upper',
      woundType: 'blunt',
      lethalAttempt: false,
      reason: '',
    };
  }

  const lower = clean.toLowerCase();
  const isLethalSelf = SELF_HARM_LETHAL_RX.test(clean);
  const isTraumaSelf = SELF_HARM_TRAUMA_RX.test(clean);
  const isSemanticSelf = params.semanticHarmHint === 'self' || params.semanticHarmHint === 'mutual';
  const isSemanticPvp = params.semanticHarmHint === 'pvp';

  const pickPartAndType = (): { partId: BodyPartId; woundType: WoundArchetype } => {
    if (/\b(head|heads|skull|face|temple|brain|concrete|wall|floor)\b/.test(lower)) {
      const wt: WoundArchetype = /\b(shoot|gun|bullet|pistol|rifle)\b/.test(lower)
        ? 'projectile'
        : /\b(bang|slam|smash|bash|ram|concrete|wall|floor|bludgeon)\b/.test(lower)
          ? 'fracture'
          : 'deep_wound';
      return { partId: 'Head', woundType: wt };
    }
    if (/\b(neck|throat|hang|strangle|choke|slit)\b/.test(lower)) {
      return {
        partId: 'Neck',
        woundType: /\b(slit|cut|slice|knife|blade|razor)\b/.test(lower) ? 'deep_wound' : 'blunt',
      };
    }
    if (/\b(wrist|wrists|forearm|arm)\b/.test(lower)) {
      return { partId: 'ForeArm_L', woundType: 'deep_wound' };
    }
    if (/\b(burn|fire|flame|torch|ignite)\b/.test(lower)) {
      return { partId: 'Torso_Upper', woundType: 'burn' };
    }
    if (/\b(shoot|gun|bullet|pistol|rifle)\b/.test(lower)) {
      return { partId: 'Torso_Upper', woundType: 'projectile' };
    }
    if (/\b(jump|leap|fall|roof|ledge|cliff|bridge|window)\b/.test(lower)) {
      return { partId: 'Head', woundType: 'fracture' };
    }
    if (/\b(stab|knife|blade|sword|cut|slice|slash)\b/.test(lower)) {
      return { partId: 'Torso_Upper', woundType: 'deep_wound' };
    }
    return { partId: isLethalSelf ? 'Head' : 'Torso_Upper', woundType: isLethalSelf ? 'deep_wound' : 'blunt' };
  };

  if (isLethalSelf || isTraumaSelf || isSemanticSelf) {
    const { partId, woundType } = pickPartAndType();
    const isMutual =
      params.semanticHarmHint === 'mutual' ||
      (Boolean(params.targetIsAlly) && MUTUAL_HARM_CUE_RX.test(clean));
    const lethalAttempt =
      isLethalSelf || /\b(killing|kill|fatal|death|die|suicide|slit|hang|shoot)\b/.test(lower);
    return {
      kind: isMutual ? 'mutual_harm' : 'self_harm',
      severity: lethalAttempt ? 4 : 3,
      partId,
      woundType,
      lethalAttempt,
      reason: isMutual
        ? 'Deliberate mutual physical harm'
        : lethalAttempt
          ? 'Severe self-inflicted lethal trauma'
          : 'Deliberate self-inflicted injury',
    };
  }

  if ((params.targetIsAlly && PVP_VIOLENT_RX.test(clean)) || isSemanticPvp) {
    const { partId, woundType } = pickPartAndType();
    const lethalAttempt = /\b(kill|kills|killing|execute|stab|shoot|slit|strangle)\b/.test(lower);
    return {
      kind: 'pvp_harm',
      severity: lethalAttempt ? 3 : 2,
      partId,
      woundType,
      lethalAttempt,
      reason: 'Direct physical harm against ally',
    };
  }

  return {
    kind: 'none',
    severity: 1,
    partId: 'Torso_Upper',
    woundType: 'blunt',
    lethalAttempt: false,
    reason: '',
  };
}

const ROUTINE_SAFE_PATTERN =
  /^\s*(i\s+)?(look around|glance around|wait|sit|stand|nod|shrug|listen|watch|observe|breathe|sigh|smile|frown|check (my )?(pocket|bag|backpack|gear|hud|watch)|follow|walk over|step closer|take a seat|drink|sip|gulp|eat|snack|chew|sleep|nap|doze|rest|take (?:my |some )?(?:painkiller|painkillers|pills|antibiotic|antibiotics|medicine))\b/i;

/**
 * Smart deterministic risk detector shared by both the live Composer preview
 * and the Host's authoritative submission handler (zero split logic, zero LLM latency).
 */
export function assessActionRisk(
  kind: SubmitEntryKind,
  content: string,
  options?: { forceRoll?: boolean }
): RiskAssessment {
  const clean = content.trim();
  if (!clean) {
    return { requiresRoll: false, category: null, reason: '' };
  }

  if (kind === 'ooc' || kind === 'pass') {
    return { requiresRoll: false, category: null, reason: '' };
  }

  // Spoken dialogue only rolls if the player explicitly forces a roll (e.g., high-stakes bluff)
  if (kind === 'dialogue') {
    if (options?.forceRoll) {
      return {
        requiresRoll: true,
        category: 'Social Roll',
        reason: 'Manual 2d6 roll requested',
      };
    }
    return { requiresRoll: false, category: null, reason: 'In-character speech (no roll)' };
  }

  // Check explicit risky/contested action patterns first (cannot be bypassed)
  for (const rule of RISK_RULES) {
    if (rule.pattern.test(clean)) {
      return {
        requiresRoll: true,
        category: rule.category,
        reason: `Auto 2d6 · ${rule.category}`,
      };
    }
  }

  // Explicitly forced by the player on an ambiguous action
  if (options?.forceRoll) {
    return {
      requiresRoll: true,
      category: 'Stunt',
      reason: 'Manual 2d6 roll requested',
    };
  }

  // Explicitly routine flavor/observation moves skip dice
  if (ROUTINE_SAFE_PATTERN.test(clean)) {
    return {
      requiresRoll: false,
      category: null,
      reason: 'Routine move (no roll)',
    };
  }

  return {
    requiresRoll: false,
    category: null,
    reason: 'Safe action (no roll)',
  };
}

/**
 * Unified outcome evaluator for BOTH physics-resolved natural faces AND direct RNG rolls.
 * Incorporates Character Stats, Traits, Gear/Ability bonuses, Sweet-Spot Precision Toss,
 * and Called-Number risk/reward fairly across any dice count & sides.
 */
export function evaluateDiceOutcome(params: {
  dice: number[];
  diceId?: DicePresetId;
  sides?: number;
  category?: string | null;
  calledNumber?: number;
  modifiers?: RollModifierItem[];
  precisionBonus?: boolean;
}): DiceRoll {
  const count = Math.max(1, Math.min(6, params.dice.length));
  const spec = getDiceSpec(params.diceId, count);
  const sides = 6;
  const minRaw = count;
  const maxRaw = count * 6;
  const rawTotal = params.dice.reduce((sum, v) => sum + v, 0);
  const modifiers = [...(params.modifiers ?? [])];

  // Ensure Circle Spot (+1 correctiveness) is represented once if precisionBonus is true
  const hasCircleMod = modifiers.some(
    (m) => m.label === 'Circle Spot' || m.label === 'Precision Toss'
  );
  if (params.precisionBonus && !hasCircleMod) {
    modifiers.push({ label: 'Circle Spot', value: 1 });
  }

  const modifierTotal = modifiers.reduce((sum, m) => sum + m.value, 0);
  const inCircle = Boolean(params.precisionBonus || hasCircleMod);

  let cleanCalled: number | undefined;
  let callMatch: CallMatchKind | undefined;
  let total = rawTotal + modifierTotal;
  let proximityDistance: number | undefined;
  let band: RollBand;

  if (typeof params.calledNumber === 'number' && Number.isFinite(params.calledNumber)) {
    cleanCalled = Math.max(minRaw, Math.min(maxRaw, Math.round(params.calledNumber)));
    const rawDiff = Math.abs(rawTotal - cleanCalled);

    // Proximity Correctiveness:
    // Positive modifiers (Circle ±1 + Skills + Stats + Traits + Gear) pull rawTotal TOWARD cleanCalled (never overshooting).
    // Negative modifiers (Wounds, Flaws, Improvised penalties) push rawTotal AWAY from cleanCalled.
    if (modifierTotal > 0) {
      if (rawTotal > cleanCalled) {
        total = Math.max(cleanCalled, rawTotal - modifierTotal);
      } else if (rawTotal < cleanCalled) {
        total = Math.min(cleanCalled, rawTotal + modifierTotal);
      } else {
        total = cleanCalled;
      }
    } else if (modifierTotal < 0) {
      const drift = Math.abs(modifierTotal);
      if (rawTotal >= cleanCalled) {
        total = rawTotal + drift;
      } else {
        total = rawTotal - drift;
      }
    } else {
      total = rawTotal;
    }

    proximityDistance = Math.abs(total - cleanCalled);
    const mixedMaxDist = count === 1 ? 1 : count === 2 ? 2 : count === 3 ? 3 : Math.min(5, count);

    if (rawDiff === 0 && inCircle) {
      // Legit Critical: natural roll matched your called number AND landed inside the target circle!
      band = 'crit';
      callMatch = 'exact';
    } else if (proximityDistance === 0) {
      band = 'hit';
      callMatch = rawDiff === 0 ? 'exact' : 'close';
    } else if (proximityDistance <= mixedMaxDist) {
      band = 'mixed';
      callMatch = proximityDistance === 1 ? 'close' : 'none';
    } else {
      band = 'miss';
      callMatch = 'none';
    }
  } else {
    // Fallback for legacy uncalled rolls
    if (count === 1) {
      band = total >= 6 ? 'crit' : total <= 2 ? 'miss' : total <= 4 ? 'mixed' : 'hit';
    } else if (count === 2) {
      band = rawTotal === 2 ? 'miss' : total >= 12 ? 'crit' : total <= 6 ? 'miss' : total <= 9 ? 'mixed' : 'hit';
    } else {
      const pct = (total - minRaw) / Math.max(1, maxRaw - minRaw);
      band = rawTotal === minRaw ? 'miss' : pct >= 0.92 ? 'crit' : pct < 0.48 ? 'miss' : pct < 0.74 ? 'mixed' : 'hit';
    }
  }

  const modSummary =
    modifiers.length > 0
      ? ` (${modifiers.map((m) => `${m.value > 0 ? '+' : ''}${m.value} ${m.label}`).join(', ')})`
      : '';

  let label: string;
  const shiftNote =
    cleanCalled !== undefined && total !== rawTotal
      ? Math.abs(total - cleanCalled) > Math.abs(rawTotal - cleanCalled)
        ? `Rolled ${rawTotal} → ${total}, pushed further from #${cleanCalled}`
        : `Rolled ${rawTotal} → ${total}, nudged toward #${cleanCalled}`
      : `Rolled ${rawTotal}`;

  let explanation: string;
  if (band === 'crit') {
    label = 'Critical Bullseye!';
    explanation =
      cleanCalled !== undefined
        ? `Exact Call #${cleanCalled} inside the Circle Spot! Pure mastery with maximum impact.`
        : `Extraordinary critical success${modSummary} with maximum impact and advantage.`;
  } else if (band === 'hit') {
    label = 'Strong Hit';
    explanation =
      cleanCalled !== undefined
        ? rawTotal === cleanCalled
          ? `Exact Call #${cleanCalled} (outside circle) — clean Strong Hit with momentum.`
          : `Rolled ${rawTotal} → corrected to #${cleanCalled}${modSummary} — clean Strong Hit!`
        : `Clean success${modSummary} — you pull it off cleanly with momentum.`;
  } else if (band === 'mixed') {
    label = 'Mixed Success';
    explanation =
      cleanCalled !== undefined
        ? `Off by ${proximityDistance} from Call #${cleanCalled} (${shiftNote})${modSummary} — succeeds with a cost or complication.`
        : `Partial success${modSummary} — you succeed, but with a cost, noise, or new complication.`;
  } else {
    label = 'Miss';
    explanation =
      cleanCalled !== undefined
        ? `Far off by ${proximityDistance} from Call #${cleanCalled} (${shiftNote})${modSummary} — fails or backfires!`
        : `Fails or backfires${modSummary} — the Game Master introduces concrete danger or setback.`;
  }

  return {
    diceId: params.diceId ?? spec.id,
    sides,
    diceCount: count,
    dice: [...params.dice],
    rawTotal,
    modifierTotal,
    ...(modifiers.length > 0 ? { modifiers } : {}),
    ...(inCircle ? { precisionBonus: true } : {}),
    total,
    ...(proximityDistance !== undefined ? { proximityDistance } : {}),
    band,
    label,
    explanation,
    ...(params.category ? { category: params.category } : {}),
    ...(cleanCalled !== undefined ? { calledNumber: cleanCalled, callMatch } : {}),
  };
}

export function rollDiceWithCall(params?: {
  diceId?: DicePresetId;
  diceCount?: number;
  category?: string | null;
  calledNumber?: number;
  modifiers?: RollModifierItem[];
  precisionBonus?: boolean;
  rng?: () => number;
}): DiceRoll {
  const spec = getDiceSpec(params?.diceId, params?.diceCount);
  const rng = params?.rng ?? cryptoRandomUnit;
  const dice: number[] = [];
  for (let i = 0; i < spec.count; i += 1) {
    dice.push(Math.floor(rng() * spec.sides) + 1);
  }
  return evaluateDiceOutcome({
    dice,
    diceId: spec.id,
    sides: spec.sides,
    category: params?.category,
    calledNumber: params?.calledNumber,
    modifiers: params?.modifiers,
    precisionBonus: params?.precisionBonus,
  });
}

export function roll2d6(category?: string | null, rng: () => number = Math.random): DiceRoll {
  return rollDiceWithCall({ diceId: '2d6', category, rng });
}

const DIFFICULTY_WORD_TO_COUNT: Record<string, number> = {
  easy: 1,
  simple: 1,
  routine: 1,
  standard: 2,
  normal: 2,
  medium: 2,
  hard: 3,
  difficult: 3,
  tough: 3,
  brutal: 4,
  veryhard: 4,
  extreme: 5,
  deadly: 5,
  nightmare: 6,
  impossible: 6,
};

/**
 * Normalizes any LLM-emitted dice or difficulty token into the unified pure-Nd6 difficulty gauge
 * (1d6 Easy .. 6d6 Nightmare). Zero split polyhedron types.
 */
function parseDiceTagToken(rawToken: string): { diceId?: DicePresetId; diceCount?: number } {
  const cleanWord = rawToken.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (DIFFICULTY_WORD_TO_COUNT[cleanWord] !== undefined) {
    const c = DIFFICULTY_WORD_TO_COUNT[cleanWord];
    return { diceId: diceIdForCount(c), diceCount: c };
  }

  const m = /(\d)\s*d\s*(\d+)/i.exec(rawToken);
  if (!m) return {};
  const rawCount = Number(m[1]);
  const rawSides = Number(m[2]);

  // Pure Nd6 maps 1-to-1; if an LLM accidentally emits 1d20/1d12/2d10, translate cleanly by range into Nd6 difficulty
  let count: number;
  if (rawSides === 6) {
    count = Math.max(1, Math.min(6, rawCount));
  } else {
    const approxMax = rawCount * rawSides;
    count = approxMax >= 24 ? 5 : approxMax >= 18 ? 4 : approxMax >= 12 ? 3 : 2;
  }
  return { diceId: diceIdForCount(count), diceCount: count };
}

/**
 * Parses an optional LLM agentic prefix tag on a choice line:
 *   `[ROLL: 3d6 | Scavenge] Pry open the safe`
 *   `[ROLL: Hard | Combat] Charge the brute`
 *   `[ROLL: 4d6 | Brutal | Breach] Override the turret core`
 *   `[SAFE] Catch your breath and inspect the ledger`
 */
function parseAgenticChoiceLine(rawLine: string): {
  text: string;
  explicitRoll?: boolean;
  diceId?: DicePresetId;
  diceCount?: number;
  category?: string | null;
} {
  let clean = rawLine
    .trim()
    .replace(/^[-*•]\s*/, '')
    .replace(/^\d+[.)]\s*/, '')
    .trim();

  // [SAFE] tag
  const safeRx = /^\[(?:SAFE|NO[- ]?ROLL|FREE)\]\s*/i;
  if (safeRx.test(clean)) {
    clean = clean.replace(safeRx, '').trim();
    return { text: clean, explicitRoll: false };
  }

  // [ROLL: 3d6 | Scavenge] or [ROLL: Stealth] or [ROLL]
  const rollRx = /^\[ROLL(?:\s*[:|-]\s*([^\]]+))?\]\s*/i;
  const rm = rollRx.exec(clean);
  if (rm) {
    clean = clean.slice(rm[0].length).trim();
    const meta = (rm[1] || '').trim();
    let diceId: DicePresetId | undefined;
    let diceCount: number | undefined;
    let category: string | null = null;

    if (meta) {
      const parts = meta
        .split(/[|/,]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      for (const p of parts) {
        const parsedDice = parseDiceTagToken(p);
        if (parsedDice.diceId) {
          diceId = parsedDice.diceId;
          diceCount = parsedDice.diceCount;
        } else if (!category && p.length >= 2) {
          category = p.slice(0, 24);
        }
      }
    }

    return {
      text: clean,
      explicitRoll: true,
      diceId,
      diceCount,
      category,
    };
  }

  return { text: clean };
}

export function buildSuggestedChoices(
  concreteTexts: string[],
  openEndedHint?: string
): SuggestedChoice[] {
  const parsedItems = concreteTexts
    .map((raw) => {
      const parsed = parseAgenticChoiceLine(raw);
      const cleanedText = parsed.text
        .replace(/^\*{1,2}([^*]+)\*{1,2}:\s*/, '$1 — ')
        .replace(/^["'`“”]+|["'`“”]+$/g, '')
        .trim();
      return { ...parsed, text: cleanedText };
    })
    .filter((item) => !isBrokenChoiceText(item.text))
    .slice(0, 2);

  const choices: SuggestedChoice[] = parsedItems.map((item, idx) => {
    const risk = assessActionRisk('action', item.text);
    const hasDirective = item.explicitRoll !== undefined;
    const autoRoll = hasDirective ? Boolean(item.explicitRoll) : risk.requiresRoll;
    return {
      id: `choice-${idx + 1}`,
      text: item.text,
      openEnded: false,
      autoRoll,
      rollCategory: autoRoll ? item.category || risk.category || 'Check' : null,
      ...(autoRoll && item.diceId ? { diceId: item.diceId } : {}),
      ...(autoRoll && item.diceCount ? { diceCount: item.diceCount } : {}),
      ...(hasDirective ? { llmDirected: true } : {}),
    };
  });

  const parsedOpen = parseAgenticChoiceLine(openEndedHint || '');
  const cleanOpenHint = parsedOpen.text
    .replace(/^(?:\*{0,2})?(?:open[- ]ended|custom|other|your own move)(?:\*{0,2})?\s*[:—-]\s*/i, '')
    .replace(/^["'`“”]+|["'`“”]+$/g, '')
    .trim();

  choices.push({
    id: 'choice-3-open',
    text:
      cleanOpenHint.length >= 6 && !isBrokenChoiceText(cleanOpenHint)
        ? cleanOpenHint
        : 'Do something else — describe your own custom action or plan',
    openEnded: true,
    autoRoll: Boolean(parsedOpen.explicitRoll),
    rollCategory: parsedOpen.explicitRoll ? parsedOpen.category || 'Check' : null,
    ...(parsedOpen.explicitRoll && parsedOpen.diceId ? { diceId: parsedOpen.diceId } : {}),
    ...(parsedOpen.explicitRoll && parsedOpen.diceCount ? { diceCount: parsedOpen.diceCount } : {}),
  });

  return choices;
}

export function buildFallbackChoices(location?: string, sceneThreat?: string): SuggestedChoice[] {
  const threat = sceneThreat ? trimAtWordBoundary(sceneThreat, 56) : '';
  const loc = location ? trimAtWordBoundary(location, 42) : '';
  const c1 = threat
    ? `Confront the immediate threat: ${threat}`
    : 'Press forward and confront the immediate threat head-on';
  const c2 = loc
    ? `Search for cover, tools, or a safer route around ${loc}`
    : 'Hang back, scan the surroundings, and look for leverage or cover';
  return buildSuggestedChoices(
    [c1, c2],
    'Improvise your own move, speak in character, or coordinate with the party'
  );
}

export function createInitialRoundState(
  onlineAccountIds: string[],
  turnTimerSec: number,
  now = Date.now(),
  speedByAccount?: Record<string, number>
): RoundState {
  const uniqueOrder = Array.from(new Set(onlineAccountIds));
  if (speedByAccount) {
    uniqueOrder.sort((a, b) => (speedByAccount[b] ?? 6) - (speedByAccount[a] ?? 6));
  }
  const active = uniqueOrder[0] ?? null;
  const deadline = active && turnTimerSec > 0 ? now + turnTimerSec * 1000 : null;

  return {
    roundNumber: 1,
    phase: 'collecting',
    turnOrder: uniqueOrder,
    activeTurnAccountId: active,
    actedAccountIds: [],
    hasHumanAction: false,
    pausedReason: null,
    turnStartedAt: active ? now : null,
    turnDeadlineAt: deadline,
  };
}

export function syncRoundQueue(
  current: RoundState,
  onlineAccountIds: string[],
  turnTimerSec: number,
  now = Date.now()
): { roundState: RoundState; roundReadyToResolve: boolean } {
  const onlineSet = new Set(onlineAccountIds);
  const kept = current.turnOrder.filter((id) => onlineSet.has(id));
  const extras = onlineAccountIds.filter((id) => !kept.includes(id));
  const turnOrder = [...kept, ...extras];

  if (current.phase === 'resolving') {
    return {
      roundState: {
        ...current,
        turnOrder,
        activeTurnAccountId: null,
        turnStartedAt: null,
        turnDeadlineAt: null,
      },
      roundReadyToResolve: false,
    };
  }

  const actedSet = new Set(current.actedAccountIds);
  const nextActive = turnOrder.find((id) => !actedSet.has(id)) ?? null;
  const activeChanged = nextActive !== current.activeTurnAccountId;

  const roundReadyToResolve =
    turnOrder.length > 0 && nextActive === null && actedSet.size > 0;

  let turnStartedAt = current.turnStartedAt;
  let turnDeadlineAt = current.turnDeadlineAt;

  if (!nextActive) {
    turnStartedAt = null;
    turnDeadlineAt = null;
  } else if (activeChanged || turnStartedAt === null) {
    turnStartedAt = now;
    turnDeadlineAt = turnTimerSec > 0 ? now + turnTimerSec * 1000 : null;
  } else if (turnTimerSec <= 0) {
    turnDeadlineAt = null;
  } else if (turnDeadlineAt === null) {
    turnDeadlineAt = now + turnTimerSec * 1000;
  }

  return {
    roundState: {
      ...current,
      turnOrder,
      activeTurnAccountId: nextActive,
      turnStartedAt,
      turnDeadlineAt,
    },
    roundReadyToResolve,
  };
}

export function advanceTurnQueue(
  current: RoundState,
  actingAccountId: string,
  onlineAccountIds: string[],
  turnTimerSec: number,
  now = Date.now(),
  options?: { isTimeout?: boolean }
): { roundState: RoundState; roundComplete: boolean; pausedForAfk?: boolean } {
  const isTimeout = Boolean(options?.isTimeout);
  const hasHumanAction = Boolean(current.hasHumanAction) || !isTimeout;
  const actedAccountIds = current.actedAccountIds.includes(actingAccountId)
    ? current.actedAccountIds
    : [...current.actedAccountIds, actingAccountId];

  const { roundState, roundReadyToResolve } = syncRoundQueue(
    {
      ...current,
      actedAccountIds,
      hasHumanAction,
      pausedReason: isTimeout ? current.pausedReason ?? null : null,
    },
    onlineAccountIds,
    turnTimerSec,
    now
  );

  if (roundReadyToResolve) {
    // If every online player timed out with zero real actions, pause the round instead of firing the GM in an AFK loop
    if (!hasHumanAction) {
      const firstActive = roundState.turnOrder[0] ?? null;
      return {
        roundState: {
          ...roundState,
          phase: 'collecting',
          actedAccountIds: [],
          activeTurnAccountId: firstActive,
          hasHumanAction: false,
          pausedReason: 'Turn timer paused after everyone timed out — act to resume.',
          turnStartedAt: null,
          turnDeadlineAt: null,
        },
        roundComplete: false,
        pausedForAfk: true,
      };
    }

    return {
      roundState: {
        ...roundState,
        phase: 'resolving',
        activeTurnAccountId: null,
        hasHumanAction,
        pausedReason: null,
        turnStartedAt: null,
        turnDeadlineAt: null,
      },
      roundComplete: true,
      pausedForAfk: false,
    };
  }

  return {
    roundState: {
      ...roundState,
      hasHumanAction,
      pausedReason: isTimeout ? current.pausedReason ?? null : null,
    },
    roundComplete: false,
    pausedForAfk: false,
  };
}

export function startNextRound(
  current: RoundState,
  onlineAccountIds: string[],
  turnTimerSec: number,
  now = Date.now(),
  speedByAccount?: Record<string, number>
): RoundState {
  const onlineSet = new Set(onlineAccountIds);
  const baseOrder = [
    ...current.turnOrder.filter((id) => onlineSet.has(id)),
    ...onlineAccountIds.filter((id) => !current.turnOrder.includes(id)),
  ];

  // When speed scores are provided, re-rank turn order dynamically by Effective Speed (Darkest Dungeon initiative!)
  const nextOrder = speedByAccount
    ? [...baseOrder].sort((a, b) => (speedByAccount[b] ?? 6) - (speedByAccount[a] ?? 6))
    : baseOrder.length > 1
      ? [...baseOrder.slice(1), baseOrder[0]]
      : baseOrder;

  const active = nextOrder[0] ?? null;

  return {
    roundNumber: current.roundNumber + 1,
    phase: 'collecting',
    turnOrder: nextOrder,
    activeTurnAccountId: active,
    actedAccountIds: [],
    hasHumanAction: false,
    pausedReason: null,
    turnStartedAt: active ? now : null,
    turnDeadlineAt: active && turnTimerSec > 0 ? now + turnTimerSec * 1000 : null,
  };
}

export function sanitizeGmOutput(rawText: string, participantNames: string[]): string {
  const { content: strippedThinking } = extractReasoningAndContent(rawText);
  const trimmed = strippedThinking.trim();
  if (!trimmed) return '';

  let text = trimmed.replace(/^(?:\*{0,2}(?:GM|Game Master|Narrator)\*{0,2}\s*:\s*)+/i, '');

  const cleanNames = participantNames
    .map((n) => n.trim())
    .filter((n) => n.length >= 2)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  if (cleanNames.length > 0) {
    const hijackPattern = new RegExp(
      `\\n+(?:\\*{0,2}(?:${cleanNames.join('|')})(?:\\s*\\(@[^)]+\\))?\\*{0,2})(?:\\s+says)?\\s*:`,
      'i'
    );
    const match = hijackPattern.exec(text);
    if (match && match.index > 30) {
      text = text.slice(0, match.index).trim();
    }
  }

  const metaLinePatterns = [
    /^\(\s*Note\s*:.*\)\s*$/i,
    /^Note\s*:\s*(?:This is a starting point|As the Game Master|I'll be the Game Master).*/i,
    /^(?:Let's begin this interactive story|Once again, let's start fresh|Now that we have our foundation).*/i,
    /^(?:\*{0,2}(?:World|Player Characters|Story Memory & Key Facts)\*{0,2}\s*:).*/i,
  ];

  const paragraphs = text.split(/\n{2,}/);
  const kept = paragraphs.filter((p) => {
    const line = p.trim();
    if (!line) return false;
    return !metaLinePatterns.some((rx) => rx.test(line));
  });

  const cleaned = kept.join('\n\n').trim();
  return cleaned.length > 0 ? cleaned : trimmed;
}

export interface ParsedGmResponse {
  content: string;
  choices: SuggestedChoice[];
  /** True when the LLM itself emitted >= 2 valid concrete choices (false when using fallback). */
  hasModelChoices?: boolean;
}

/**
 * Extracts the 3-choice block (2 concrete actions + 3rd open-ended prompt)
 * from GM output regardless of whether `DIRECTOR:` appears before or after `CHOICES:`,
 * strips `CHOICES:` from the narrative body (preserving any `DIRECTOR:` block for
 * `extractGmSceneUpdate` to parse & strip cleanly), and falls back gracefully if omitted.
 */
export function parseGmResponseWithChoices(
  rawText: string,
  participantNames: string[],
  fallbackContext?: { location?: string; sceneThreat?: string }
): ParsedGmResponse {
  const sanitized = sanitizeGmOutput(rawText, participantNames);
  if (!sanitized) {
    return {
      content: '',
      choices: buildFallbackChoices(fallbackContext?.location, fallbackContext?.sceneThreat),
      hasModelChoices: false,
    };
  }

  // Match CHOICES block (newline-delimited OR inline `CHOICES: 1. ...`) stopping before any trailing DIRECTOR/SCENE_UPDATE/PHASE block
  const headerRegex =
    /(?:^|\n|\s+)(?:\*{0,2}|#{1,3}\s*)(?:CHOICES|OPTIONS|SUGGESTED\s+ACTIONS|WHAT\s+DO\s+YOU\s+DO\??)(?:\*{0,2})\s*:\s*([\s\S]*?)(?=(?:(?:\n|\s+)(?:\*{0,2}|#{1,3}\s*)(?:DIRECTOR|SCENE_UPDATE|PHASE)\b(?:\*{0,2})\s*:)|$)/i;

  let narrative = sanitized;
  let choiceBlock: string | null = null;

  const headerMatch = headerRegex.exec(sanitized);
  if (headerMatch && headerMatch.index > 20) {
    const before = sanitized.slice(0, headerMatch.index).trimEnd();
    const after = sanitized.slice(headerMatch.index + headerMatch[0].length).trimStart();
    narrative = after ? `${before}\n\n${after}`.trim() : before.trim();
    choiceBlock = headerMatch[1].trim();
  } else {
    // Also detect an unlabeled trailing 1. / 2. / 3. list (optionally followed by DIRECTOR:)
    const trailingListRegex =
      /\n\s*1[.)]\s+[^\n]+\n\s*2[.)]\s+[^\n]+(?:\n\s*3[.)]\s+[^\n]+)?(?=(?:\n+\s*(?:\*{0,2}|#{1,3}\s*)(?:DIRECTOR|SCENE_UPDATE|PHASE)\b)|$)/i;
    const listMatch = trailingListRegex.exec(sanitized);
    if (listMatch && listMatch.index > 40) {
      const before = sanitized.slice(0, listMatch.index).trimEnd();
      const after = sanitized.slice(listMatch.index + listMatch[0].length).trimStart();
      narrative = after ? `${before}\n\n${after}`.trim() : before.trim();
      choiceBlock = listMatch[0].trim();
    }
  }

  if (choiceBlock) {
    const numberedLines = choiceBlock
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^\d+[.)]\s+/.test(line) || /^[-*•]\s+/.test(line));

    if (numberedLines.length >= 2) {
      const concrete = numberedLines.slice(0, 2);
      const openHint = numberedLines[2];
      const built = buildSuggestedChoices(concrete, openHint);
      if (built.filter((c) => !c.openEnded).length >= 2) {
        return {
          content: narrative || sanitized,
          choices: built,
          hasModelChoices: true,
        };
      }
    }

    // Even if cut off mid-list, ALWAYS strip the partial CHOICES block from visible story prose!
    return {
      content: narrative || sanitized,
      choices: buildFallbackChoices(fallbackContext?.location, fallbackContext?.sceneThreat),
      hasModelChoices: false,
    };
  }

  return {
    content: sanitized,
    choices: buildFallbackChoices(fallbackContext?.location, fallbackContext?.sceneThreat),
    hasModelChoices: false,
  };
}

/**
 * Stitches a `Continue GM` fragment cleanly onto an existing cut-off GM entry in place:
 * strips any overlapping repeated tail phrase from the start of `continuation`, joins with
 * a single space if the previous text stopped mid-sentence or a paragraph break if it ended
 * cleanly on punctuation.
 */
export function mergeContinuedProse(existing: string, continuation: string): string {
  const prev = existing.trimEnd();
  let next = continuation.trimStart().replace(/^\.{3}\s*/, '');
  if (!prev) return next;
  if (!next) return prev;

  // Detect and strip repeated overlapping tail phrase (e.g. "The void-leech recoils slightly as your")
  const prevLower = prev.toLowerCase();
  const nextLower = next.toLowerCase();
  const maxCheck = Math.min(180, prev.length, next.length);
  for (let len = maxCheck; len >= 14; len -= 1) {
    const suffix = prevLower.slice(-len);
    if (nextLower.startsWith(suffix)) {
      next = next.slice(len).trimStart();
      break;
    }
  }

  if (!next) return prev;
  const endedSentence = /[.!?…"'”’*]$/.test(prev);
  const startsLower = /^[a-z,;:]/.test(next);
  if (!endedSentence || startsLower) {
    return `${prev} ${next}`;
  }
  return `${prev}\n\n${next}`;
}
