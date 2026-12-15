import type {
  AuditedWishItem,
  CharacterAbility,
  CharacterPrimitives,
  CharacterStats,
  CharacterTrait,
  DicePresetId,
  DiceRoll,
  DiceThrowVector,
  EntryAffliction,
  GearItem,
  PrimitiveId,
  WishRollMode,
  WishRollOutcome,
  WorldRuleset,
} from '../../types/rpg';
import {
  clampCharacterPrimitives,
  DEFAULT_PRIMITIVES,
  PRIMITIVE_ORDER,
} from '../sim/primitives';
import {
  auditWishItemLocal,
  clampCharacterStats,
  generateRandomBalancedStats,
  sanitizeTraitLocal,
} from './aiAdjudicator';
import { cryptoRandomUnit, generateRollSeed, rollDiceWithCall } from './mechanics';
import { createStarterLoadout } from './ruleset';

export function parseWishList(rawWishText: string): string[] {
  return rawWishText
    .split(/[\n,;]+|\band\b/gi)
    .map((s) => s.replace(/^[-*•\d.)]+\s*/, '').replace(/^["'`]+|["'`]+$/g, '').trim())
    .filter((s) => s.length >= 2)
    .slice(0, 6);
}

export interface GreedStakesPreview {
  itemCount: number;
  diceCount: number;
  critKeep: number;
  hitKeep: number;
  mixedKeep: number;
  missKeep: number;
  critLabel: string;
  hitLabel: string;
  mixedLabel: string;
  missLabel: string;
}

/**
 * Pure deterministic Greed-to-Stakes table shared by both the live UI preview
 * and `resolveWishLoadout` so players always see the exact stakes before rolling.
 */
export function computeGreedStakesPreview(itemCount: number, diceCount: number): GreedStakesPreview {
  const n = Math.max(0, Math.min(6, Math.round(itemCount)));
  const d = Math.max(1, Math.min(6, Math.round(diceCount)));
  if (n === 0) {
    return {
      itemCount: 0,
      diceCount: d,
      critKeep: 0,
      hitKeep: 0,
      mixedKeep: 0,
      missKeep: 0,
      critLabel: 'Baseline kit + Bonus Fate Token',
      hitLabel: 'Full baseline kit',
      mixedLabel: 'Baseline kit',
      missLabel: 'Worn baseline kit',
    };
  }
  const critKeep = n;
  const hitKeep = d >= 5 && n >= 3 ? n - 1 : n;
  const mixedKeep = Math.max(1, Math.ceil(n / 2));
  const missKeep = 0;
  return {
    itemCount: n,
    diceCount: d,
    critKeep,
    hitKeep,
    mixedKeep,
    missKeep,
    critLabel: `All ${critKeep} pristine + 1 Fate Token`,
    hitLabel: hitKeep === n ? `All ${hitKeep} item${hitKeep === 1 ? '' : 's'}` : `${hitKeep}/${n} items`,
    mixedLabel: `${mixedKeep}/${n} worn`,
    missLabel: 'Haul lost (1 worn basic)',
  };
}

function buildItemFromAuditedWish(
  candidate: AuditedWishItem,
  band: DiceRoll['band'],
  idx: number
): GearItem {
  const id = `wish-${idx}-${Date.now().toString(36).slice(-4)}`;

  if (candidate.effect === 'heal' || candidate.kind === 'consumable') {
    const uses = band === 'crit' ? 3 : band === 'hit' ? 2 : 1;
    const name =
      band === 'crit'
        ? candidate.critName
        : band === 'mixed'
          ? candidate.mixedName
          : candidate.hitName;
    return {
      id,
      name: name.slice(0, 32),
      kind: 'consumable',
      effect: candidate.effect === 'heal' ? 'heal' : candidate.effect,
      uses,
      tags: [...candidate.tags],
    };
  }

  const bonus =
    band === 'crit'
      ? Math.min(2, Math.max(2, candidate.bonus || 1))
      : band === 'hit'
        ? Math.min(2, Math.max(1, candidate.bonus || 1))
        : 1;

  const name =
    band === 'crit'
      ? candidate.critName
      : band === 'mixed'
        ? candidate.mixedName
        : candidate.hitName;

  return {
    id,
    name: name.slice(0, 32),
    kind: candidate.kind,
    effect: candidate.effect,
    bonus,
    tags: [...candidate.tags],
  };
}

/**
 * Resolves a player's starting session loadout via either:
 * - `refinement`: uses AI- or locally-fact-checked wished items + called number + 3D dice physics
 * - `random`: pure RNG kit generation with balanced legal stats + traits + starting gear
 */
export function resolveWishLoadout(params: {
  mode: WishRollMode;
  wishText: string;
  ruleset: WorldRuleset;
  persona?: string;
  diceId: DicePresetId;
  calledNumber?: number;
  throwVector?: DiceThrowVector;
  preResolvedRoll?: DiceRoll;
  preResolvedSeed?: number;
  auditedWishes?: AuditedWishItem[];
  suggestedAbilities?: CharacterAbility[];
  allocatedStats?: CharacterStats;
  allocatedPrimitives?: CharacterPrimitives;
  auditedTraits?: CharacterTrait[];
  rng?: () => number;
}): WishRollOutcome {
  const { mode, wishText, ruleset, persona = '', diceId, calledNumber, throwVector } = params;
  const rng = params.rng ?? cryptoRandomUnit;
  const seed = params.preResolvedSeed ?? generateRollSeed();

  const wishes = parseWishList(wishText);
  const candidates: AuditedWishItem[] =
    params.auditedWishes && params.auditedWishes.length > 0
      ? params.auditedWishes
      : wishes.map((w) => auditWishItemLocal(w, ruleset));

  const roll =
    params.preResolvedRoll ??
    rollDiceWithCall({
      diceId,
      category: mode === 'random' ? 'Random RNG Kit' : 'Loadout Wish Roll',
      calledNumber,
      rng,
    });

  // Pure Proximity-to-Call outcome (no legacy 2d6 `total < 10` threshold hacks!)
  const effectiveBand: DiceRoll['band'] = roll.band;

  const starter = createStarterLoadout(ruleset, persona, Math.floor(rng() * 10));
  const grantedGear: GearItem[] = [];
  const grantedAbilities: CharacterAbility[] =
    params.suggestedAbilities && params.suggestedAbilities.length > 0
      ? params.suggestedAbilities.map((a) => ({ ...a, tags: [...a.tags] }))
      : [...starter.abilities];
  const rejectedNotes: string[] = [];

  if (mode === 'random') {
    const rngStats = generateRandomBalancedStats(rng);
    const rngTraits: CharacterTrait[] =
      params.auditedTraits && params.auditedTraits.length >= 2
        ? params.auditedTraits
        : [
            sanitizeTraitLocal('', 'strength', ruleset).trait,
            sanitizeTraitLocal('', 'flaw', ruleset).trait,
          ];

    grantedGear.push(...starter.gear);
    if (effectiveBand === 'crit' || effectiveBand === 'hit') {
      const bonusPool = createStarterLoadout(ruleset, persona, Math.floor(rng() * 10) + 1);
      const extra = bonusPool.gear[1] || bonusPool.gear[0];
      if (extra) {
        grantedGear.push({
          ...extra,
          id: `rng-${Date.now().toString(36).slice(-4)}`,
          name: effectiveBand === 'crit' ? `Lucky ${extra.name}` : extra.name,
          bonus: effectiveBand === 'crit' ? 2 : 1,
        });
      }
    } else if (effectiveBand === 'miss') {
      grantedGear[0] = {
        ...grantedGear[0],
        uses: grantedGear[0].uses ? Math.max(1, grantedGear[0].uses - 1) : undefined,
      };
    }

    return {
      mode,
      wishes: [],
      roll,
      seed,
      throwVector: throwVector ?? {
        startX: 0.22,
        startY: 0.72,
        vx: 1.65,
        vy: -1.15,
        spin: 17,
      },
      grantedStats: rngStats,
      grantedTraits: rngTraits,
      grantedGear,
      grantedAbilities,
      rejectedNotes,
      summary: `Pure RNG Kit (${roll.label}): ${grantedGear.map((g) => g.name).join(', ')}.`,
    };
  }

  // Refinement Mode: evaluate each fact-checked wish against roll outcome
  const validCandidates: AuditedWishItem[] = [];
  for (const c of candidates) {
    if (!c.legal || c.tier === 'impossible') {
      rejectedNotes.push(
        c.note || `"${c.raw}" does not fit this ${ruleset.genre} world — replaced with baseline gear.`
      );
      continue;
    }
    validCandidates.push(c);
  }

  if (validCandidates.length === 0) {
    grantedGear.push(...starter.gear);
  } else {
    const stakes = computeGreedStakesPreview(validCandidates.length, roll.dice.length);
    const maxKept =
      effectiveBand === 'crit'
        ? stakes.critKeep
        : effectiveBand === 'hit'
          ? stakes.hitKeep
          : effectiveBand === 'mixed'
            ? stakes.mixedKeep
            : stakes.missKeep;

    for (let i = 0; i < maxKept; i += 1) {
      const built = buildItemFromAuditedWish(validCandidates[i], effectiveBand, i);
      grantedGear.push(
        effectiveBand === 'mixed'
          ? { ...built, condition: Math.min(built.condition ?? 100, 65) }
          : built
      );
    }

    if (effectiveBand === 'miss') {
      grantedGear.push({
        ...starter.gear[0],
        uses: 1,
        condition: 55,
        name: `Worn ${starter.gear[0].name}`,
      });
      const wornName = `Worn ${starter.gear[0].name}`;
      const article = /s$/i.test(wornName) ? '' : 'a ';
      rejectedNotes.push(
        `Greed backfired (Miss) — wished haul fell through, leaving you with ${article}${wornName}.`
      );
    } else if (maxKept < validCandidates.length) {
      const skipped = validCandidates.slice(maxKept).map((c) => c.raw);
      rejectedNotes.push(
        `Kept ${maxKept}/${validCandidates.length} items (${skipped.join(', ')} left behind).`
      );
    }
  }

  // Startup Greed Stakes tie-in with Universal Primitives & Entry Afflictions:
  // - Exact / Critical Hit: awards +1 bonus primitive point (can exceed starting 6-pt cap to 7!)
  // - High-Greed Bust (Miss with 4+ wished items): inflicts a minor Entry Affliction (-1 Speed / Charisma / Perception)
  const basePrimitives = clampCharacterPrimitives(params.allocatedPrimitives ?? DEFAULT_PRIMITIVES, 16);
  let bonusPrimitive: PrimitiveId | undefined;
  let entryAffliction: EntryAffliction | undefined;
  const grantedPrimitives: CharacterPrimitives = { ...basePrimitives };

  if (effectiveBand === 'crit') {
    bonusPrimitive = PRIMITIVE_ORDER[Math.abs(seed) % PRIMITIVE_ORDER.length];
    grantedPrimitives[bonusPrimitive] = Math.min(5, grantedPrimitives[bonusPrimitive] + 1);
  } else if (effectiveBand === 'miss' && validCandidates.length >= 4) {
    const bustAfflictions: EntryAffliction[] = [
      {
        id: 'aff-twisted-ankle',
        label: 'Twisted Ankle',
        description: 'Sprained rushing for extra gear (-1 Speed until healed/rested).',
        primitivePenalties: { speed: -1 },
      },
      {
        id: 'aff-rattled-nerves',
        label: 'Rattled Nerves',
        description: 'Shaken by a chaotic start (-1 Charisma until calmed).',
        primitivePenalties: { charisma: -1 },
      },
      {
        id: 'aff-ringing-ears',
        label: 'Ringing Ears',
        description: 'Disoriented during the scramble (-1 Perception until rested).',
        primitivePenalties: { perception: -1 },
      },
    ];
    entryAffliction = bustAfflictions[Math.abs(seed) % bustAfflictions.length];
    rejectedNotes.push(
      `High-Greed Bust Affliction: ${entryAffliction.label} (${entryAffliction.description})`
    );
  }

  const summary =
    grantedGear.length > 0
      ? `${roll.label} -> Starting Gear: ${grantedGear
          .map((g) => (g.uses !== undefined ? `${g.name} (×${g.uses})` : g.name))
          .join(', ')}${bonusPrimitive ? ` · +1 ${bonusPrimitive.toUpperCase()} Edge!` : ''}${
          entryAffliction ? ` · Setback: ${entryAffliction.label}` : ''
        }.`
      : `${roll.label} -> Started with minimal gear.`;

  return {
    mode,
    wishes,
    roll,
    seed,
    throwVector: throwVector ?? {
      startX: 0.22,
      startY: 0.72,
      vx: 1.65,
      vy: -1.15,
      spin: 17,
    },
    ...(params.allocatedStats ? { grantedStats: clampCharacterStats(params.allocatedStats) } : {}),
    grantedPrimitives,
    ...(bonusPrimitive ? { bonusPrimitive } : {}),
    ...(entryAffliction ? { entryAffliction } : {}),
    ...(params.auditedTraits ? { grantedTraits: params.auditedTraits } : {}),
    grantedGear,
    grantedAbilities,
    rejectedNotes,
    summary,
  };
}
