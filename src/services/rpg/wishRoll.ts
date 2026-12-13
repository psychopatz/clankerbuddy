import type {
  CharacterAbility,
  DicePresetId,
  DiceRoll,
  DiceThrowVector,
  GearItem,
  GearKind,
  WishRollMode,
  WishRollOutcome,
  WorldRuleset,
} from '../../types/rpg';
import { cryptoRandomUnit, generateRollSeed, rollDiceWithCall } from './mechanics';
import { createStarterLoadout } from './ruleset';

interface WishCandidate {
  raw: string;
  tier: 'common' | 'uncommon' | 'rare';
  outOfGenre: boolean;
  isMagic: boolean;
  matchedKind?: GearKind;
  matchedEffect?: GearItem['effect'];
  matchedBonus?: number;
  tags: string[];
}

const RARE_PATTERNS: { rx: RegExp; tags: string[]; bonus: number; kind: GearItem['kind']; effect: GearItem['effect'] }[] = [
  { rx: /\b(ak-?47|assault rifle|sniper|machine gun|minigun|shotgun)\b/i, tags: ['weapon', 'rifle', 'firearm', 'ranged'], bonus: 2, kind: 'weapon', effect: 'boost' },
  { rx: /\b(kevlar|power armor|exosuit|plate armor|aegis)\b/i, tags: ['armor', 'shield', 'defense'], bonus: 1, kind: 'tool', effect: 'boost' },
  { rx: /\b(fireball|meteor|teleport|necromancy|arcane storm|dragon)\b/i, tags: ['magic', 'spell', 'arcane'], bonus: 2, kind: 'tool', effect: 'boost' },
  { rx: /\b(hacking deck|cyberdeck|railgun|plasma cannon)\b/i, tags: ['tech', 'hack', 'weapon'], bonus: 2, kind: 'weapon', effect: 'boost' },
];

const COMMON_PATTERNS: { rx: RegExp; tags: string[]; kind: GearItem['kind']; effect: GearItem['effect']; uses?: number; bonus?: number }[] = [
  { rx: /\b(food|ration|rations|mre|bread|meat|fruit|water|canteen|snack|apple)\b/i, tags: ['heal', 'food', 'ration', 'consumable'], kind: 'consumable', effect: 'heal', uses: 2 },
  { rx: /\b(bandage|bandages|rag|cloth|gauze)\b/i, tags: ['heal', 'bandage', 'medical'], kind: 'consumable', effect: 'heal', uses: 2 },
  { rx: /\b(torch|candle|lantern|flashlight|glowstick|matches|lighter)\b/i, tags: ['light', 'utility', 'search'], kind: 'tool', effect: 'utility' },
  { rx: /\b(knife|dagger|shiv|club|stick|branch|pipe)\b/i, tags: ['weapon', 'melee', 'utility'], kind: 'weapon', effect: 'boost', bonus: 1 },
  { rx: /\b(rope|cord|tape|duct tape|string|sack|pouch|bag)\b/i, tags: ['tool', 'utility', 'craft'], kind: 'tool', effect: 'utility' },
];

const MAGIC_WISH_RX =
  /\b(spell|fireball|mana|arcane|wand|staff|scroll|enchant|hex|curse|teleport|summon|cantrip|potion)\b/i;

const SCI_FI_WISH_RX =
  /\b(ak-?47|rifle|pistol|gun|laser|plasma|cyber|hack|deck|drone|grenade|stimpack|ammo)\b/i;

const FANTASY_ONLY_WISH_RX =
  /\b(sword|greatsword|longsword|broadblade|halberd|crossbow|longbow|spellbook|wand|staff|grimoire)\b/i;

export function parseWishList(rawWishText: string): string[] {
  return rawWishText
    .split(/[\n,;]+|\band\b/gi)
    .map((s) => s.replace(/^[-*•\d.)]+\s*/, '').replace(/^["'`]+|["'`]+$/g, '').trim())
    .filter((s) => s.length >= 2)
    .slice(0, 4);
}

function classifyWishItem(raw: string, ruleset: WorldRuleset): WishCandidate {
  const lower = raw.toLowerCase();
  const isMagic = MAGIC_WISH_RX.test(lower);

  let outOfGenre = false;
  if (isMagic && !ruleset.magicAllowed) {
    outOfGenre = true;
  } else if (ruleset.genre === 'fantasy' && SCI_FI_WISH_RX.test(lower)) {
    outOfGenre = true;
  } else if (
    (ruleset.genre === 'scifi' || ruleset.genre === 'survival') &&
    FANTASY_ONLY_WISH_RX.test(lower)
  ) {
    outOfGenre = true;
  }

  for (const r of RARE_PATTERNS) {
    if (r.rx.test(lower)) {
      return {
        raw,
        tier: 'rare',
        outOfGenre,
        isMagic: isMagic || r.tags.includes('magic'),
        matchedKind: r.kind,
        matchedEffect: r.effect,
        matchedBonus: r.bonus,
        tags: r.tags,
      };
    }
  }

  for (const c of COMMON_PATTERNS) {
    if (c.rx.test(lower)) {
      return {
        raw,
        tier: 'common',
        outOfGenre,
        isMagic,
        matchedKind: c.kind,
        matchedEffect: c.effect,
        matchedBonus: c.bonus,
        tags: c.tags,
      };
    }
  }

  const isHealWish = /\b(heal|healing|potion|elixir|medkit|herb|salve|stim|tonic|first-?aid)\b/i.test(
    lower
  );

  return {
    raw,
    tier: 'uncommon',
    outOfGenre,
    isMagic,
    matchedKind: isHealWish ? 'consumable' : 'tool',
    matchedEffect: isHealWish ? 'heal' : 'boost',
    matchedBonus: 1,
    tags: lower.split(/[^a-z0-9]+/).filter((t) => t.length >= 2).slice(0, 5),
  };
}

function buildItemFromWish(
  candidate: WishCandidate,
  band: DiceRoll['band'],
  idx: number
): GearItem {
  const baseName = candidate.raw.slice(0, 28);
  const id = `wish-${idx}-${Date.now().toString(36).slice(-4)}`;

  if (candidate.matchedEffect === 'heal') {
    const uses = band === 'crit' ? 3 : band === 'hit' ? 2 : 1;
    const prefix = band === 'crit' ? 'Pristine' : band === 'mixed' ? 'Field' : '';
    return {
      id,
      name: prefix ? `${prefix} ${baseName}` : baseName,
      kind: 'consumable',
      effect: 'heal',
      uses,
      tags: [...candidate.tags, 'heal'],
    };
  }

  const bonus =
    band === 'crit'
      ? Math.max(2, candidate.matchedBonus ?? 1)
      : band === 'hit'
        ? Math.max(1, candidate.matchedBonus ?? 1)
        : 1;

  const prefix =
    band === 'crit'
      ? 'Masterwork'
      : band === 'mixed'
        ? 'Worn'
        : '';

  return {
    id,
    name: prefix ? `${prefix} ${baseName}` : baseName,
    kind: candidate.matchedKind || 'tool',
    effect: candidate.matchedEffect || 'boost',
    ...(candidate.matchedKind === 'consumable'
      ? { uses: band === 'crit' ? 3 : band === 'hit' ? 2 : 1 }
      : {}),
    bonus,
    tags: [...candidate.tags],
  };
}

/**
 * Resolves a player's starting session loadout via either:
 * - `refinement`: uses the player's wished items + called number roll + genre/tier rules
 * - `random`: pure RNG kit generation using the thrown dice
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
  rng?: () => number;
}): WishRollOutcome {
  const { mode, wishText, ruleset, persona = '', diceId, calledNumber, throwVector } = params;
  const rng = params.rng ?? cryptoRandomUnit;
  const seed = params.preResolvedSeed ?? generateRollSeed();

  // Compute tier penalty in refinement mode for rare items
  const wishes = parseWishList(wishText);
  const candidates = wishes.map((w) => classifyWishItem(w, ruleset));
  const rareCount = candidates.filter((c) => c.tier === 'rare').length;

  const roll =
    params.preResolvedRoll ??
    rollDiceWithCall({
      diceId,
      category: mode === 'random' ? 'Random RNG Kit' : 'Loadout Wish Roll',
      calledNumber,
      rng,
    });

  // Apply rare-item tension in refinement mode: a Miss or Mixed on a heavy wish can downgrade/complicate it
  const effectiveBand: DiceRoll['band'] =
    mode === 'refinement' && rareCount > 0 && roll.band === 'hit' && roll.total < 10
      ? 'mixed'
      : roll.band;

  const starter = createStarterLoadout(ruleset, persona, Math.floor(rng() * 10));
  const grantedGear: GearItem[] = [];
  const grantedAbilities: CharacterAbility[] = [...starter.abilities];
  const rejectedNotes: string[] = [];

  if (mode === 'random') {
    // Pure RNG: random mix of starter gear + extra scavenged/arcane item on Hit/Crit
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
      // Miss in pure RNG trims charges slightly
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
      grantedGear,
      grantedAbilities,
      rejectedNotes,
      summary: `Pure RNG Kit (${roll.label}): ${grantedGear.map((g) => g.name).join(', ')}.`,
    };
  }

  // Refinement Mode: evaluate each wished item against genre & roll outcome
  const validCandidates: WishCandidate[] = [];
  for (const c of candidates) {
    if (c.outOfGenre) {
      rejectedNotes.push(
        `"${c.raw}" does not fit this ${ruleset.genre} world — substituted with ${ruleset.genre} gear.`
      );
      continue;
    }
    validCandidates.push(c);
  }

  if (validCandidates.length === 0) {
    grantedGear.push(...starter.gear);
  } else {
    // Always guarantee at least 1 basic item so a player isn't empty-handed, then award wishes by roll band
    const maxKept =
      effectiveBand === 'crit'
        ? validCandidates.length
        : effectiveBand === 'hit'
          ? Math.max(1, Math.min(validCandidates.length, 2))
          : effectiveBand === 'mixed'
            ? 1
            : 0;

    for (let i = 0; i < maxKept; i += 1) {
      grantedGear.push(buildItemFromWish(validCandidates[i], effectiveBand, i));
    }

    if (effectiveBand === 'miss') {
      // Downgraded fallback: give 1 worn/basic starter item so the player can still play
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
    grantedGear,
    grantedAbilities,
    rejectedNotes,
    summary,
  };
}
