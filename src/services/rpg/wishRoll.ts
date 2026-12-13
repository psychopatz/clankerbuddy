import type {
  AuditedWishItem,
  CharacterAbility,
  CharacterStats,
  CharacterTrait,
  DicePresetId,
  DiceRoll,
  DiceThrowVector,
  GearItem,
  WishRollMode,
  WishRollOutcome,
  WorldRuleset,
} from '../../types/rpg';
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
    .slice(0, 4);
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

  const rareCount = candidates.filter((c) => c.legal && c.tier === 'rare').length;

  const roll =
    params.preResolvedRoll ??
    rollDiceWithCall({
      diceId,
      category: mode === 'random' ? 'Random RNG Kit' : 'Loadout Wish Roll',
      calledNumber,
      rng,
    });

  // Apply rare-item tension in refinement mode: heavy/rare wishes require a stronger roll to land pristine
  const effectiveBand: DiceRoll['band'] =
    mode === 'refinement' && rareCount > 0 && roll.band === 'hit' && roll.total < 10
      ? 'mixed'
      : roll.band;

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
    const maxKept =
      effectiveBand === 'crit'
        ? validCandidates.length
        : effectiveBand === 'hit'
          ? Math.max(1, Math.min(validCandidates.length, 2))
          : effectiveBand === 'mixed'
            ? 1
            : 0;

    for (let i = 0; i < maxKept; i += 1) {
      grantedGear.push(buildItemFromAuditedWish(validCandidates[i], effectiveBand, i));
    }

    if (effectiveBand === 'miss') {
      grantedGear.push({
        ...starter.gear[0],
        uses: 1,
        name: `Worn ${starter.gear[0].name}`,
      });
      rejectedNotes.push(
        `Roll missed — wished gear fell through, leaving you with a Worn ${starter.gear[0].name}.`
      );
    } else if (maxKept < validCandidates.length) {
      const skipped = validCandidates.slice(maxKept).map((c) => c.raw);
      rejectedNotes.push(`Only ${maxKept} wish landed (${skipped.join(', ')} left behind).`);
      grantedGear.push({ ...starter.gear[0], uses: 1 });
    }
  }

  const summary =
    grantedGear.length > 0
      ? `${roll.label} -> Starting Gear: ${grantedGear
          .map((g) => (g.uses !== undefined ? `${g.name} (×${g.uses})` : g.name))
          .join(', ')}.`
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
    ...(params.auditedTraits ? { grantedTraits: params.auditedTraits } : {}),
    grantedGear,
    grantedAbilities,
    rejectedNotes,
    summary,
  };
}
