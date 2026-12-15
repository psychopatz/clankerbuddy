import type {
  CapabilityCheckStatus,
  CharacterAbility,
  CharacterProfile,
  GearItem,
  WorldConfig,
} from '../../types/rpg';
import { resolveWorldRuleset } from './ruleset';

export interface CapabilityInspection {
  status: CapabilityCheckStatus;
  warning: string | null;
  linkedItem: GearItem | null;
  linkedAbility: CharacterAbility | null;
  rollModifier: number;
  insufficientResource?: boolean;
}

const MAGIC_CLAIM_REGEX =
  /\b(cast|fireball|lightning bolt|teleport|summon|conjure|necromancy|levitate|invisibility|arcane blast|ice shard|spell)\b/i;

const EXPLICIT_GEAR_CLAIMS: { pattern: RegExp; label: string; tags: string[] }[] = [
  {
    pattern: /\b(ak-?4[57]|ak-?74|ar-?15|assault rifle|machine gun|smg|submachine gun|sniper rifle|shotgun|rifle|pistol|revolver|handgun|glock|gun|shoot|fire my)\b/i,
    label: 'firearm',
    tags: ['gun', 'pistol', 'rifle', 'firearm', 'sidearm', 'ak47', 'ak45', 'shotgun', 'ranged'],
  },
  {
    pattern: /\b(grenade|c4|explosive|rocket launcher|dynamite)\b/i,
    label: 'explosive',
    tags: ['grenade', 'explosive', 'bomb', 'emp'],
  },
  {
    pattern: /\b(sword|katana|greatsword|battleaxe|warhammer|machete|crossbow|longbow)\b/i,
    label: 'weapon',
    tags: ['sword', 'blade', 'weapon', 'axe', 'bow', 'melee', 'katana', 'machete'],
  },
  {
    pattern: /\b(crowbar|sledgehammer|chainsaw|bolt cutters|lockpick set)\b/i,
    label: 'heavy tool',
    tags: ['crowbar', 'tool', 'pry', 'hammer', 'axe', 'lockpick', 'wrench'],
  },
  {
    pattern: /\b(medkit|healing potion|stimpack|defibrillator)\b/i,
    label: 'healing item',
    tags: ['heal', 'medkit', 'potion', 'stim', 'bandage', 'medical'],
  },
  {
    pattern: /\b(grappling hook|jetpack|hacking deck|cyberdeck)\b/i,
    label: 'specialized gadget',
    tags: ['grapple', 'jetpack', 'hack', 'deck', 'cyber'],
  },
];

function textMentionsItem(lowerText: string, item: GearItem): boolean {
  const cleanName = item.name.toLowerCase();
  if (lowerText.includes(cleanName)) return true;
  // Match distinctive multi-char words from the item name
  const nameTokens = cleanName.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
  return nameTokens.some((tok) => new RegExp(`\\b${tok}s?\\b`, 'i').test(lowerText));
}

function textMentionsAbility(lowerText: string, ability: CharacterAbility): boolean {
  const cleanName = ability.name.trim().toLowerCase();
  if (cleanName.length < 3) return false;
  // Require the explicit ability name (not generic combat words like "strike") so physical moves never fire phantom spells!
  return lowerText.includes(cleanName);
}

/**
 * Verifies ownership of explicitly selected OR free-text claimed items & abilities.
 * Runs identically in Composer (for instant pre-submit hints) and on the Host (authoritative).
 */
export function inspectActionCapabilities(params: {
  content: string;
  player: Pick<CharacterProfile, 'gear' | 'abilities' | 'energy' | 'maxEnergy'>;
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat' | 'ruleset' | 'scene'>;
  usedItemId?: string;
  usedAbilityId?: string;
}): CapabilityInspection {
  const { content, player, world, usedItemId, usedAbilityId } = params;
  const ruleset = resolveWorldRuleset(world);
  const lower = content.toLowerCase();

  let linkedItem: GearItem | null = null;
  let linkedAbility: CharacterAbility | null = null;
  let status: CapabilityCheckStatus = 'ok';
  let warning: string | null = null;
  let rollModifier = 0;

  // 1. Validate explicit item click
  if (usedItemId) {
    const found = player.gear.find((g) => g.id === usedItemId);
    if (!found || (found.uses !== undefined && found.uses <= 0)) {
      return {
        status: 'unowned_improvised',
        warning: 'That item is no longer in your inventory or has 0 uses left.',
        linkedItem: null,
        linkedAbility: null,
        rollModifier: -1,
      };
    }
    linkedItem = found;
    if (found.bonus) rollModifier += found.bonus;
  }

  // 2. Validate explicit ability click
  if (usedAbilityId) {
    const found = player.abilities.find((a) => a.id === usedAbilityId);
    if (!found) {
      return {
        status: 'unowned_improvised',
        warning: 'You do not have that skill or spell.',
        linkedItem,
        linkedAbility: null,
        rollModifier: -1,
      };
    }
    if (found.cost > player.energy) {
      return {
        status: 'unowned_improvised',
        warning: `Not enough ${ruleset.resourceLabel} for ${found.name} (needs ${found.cost}, you have ${player.energy}).`,
        linkedItem,
        linkedAbility: null,
        rollModifier: 0,
        insufficientResource: true,
      };
    }
    linkedAbility = found;
    rollModifier += found.bonus;
  }

  // 3. Auto-link owned gear/abilities mentioned in free text if not explicitly clicked
  if (!linkedItem) {
    const matched = player.gear.find(
      (g) => (g.uses === undefined || g.uses > 0) && textMentionsItem(lower, g)
    );
    if (matched) {
      linkedItem = matched;
      if (matched.bonus) rollModifier += matched.bonus;
      status = 'auto_linked';
    }
  }

  if (!linkedAbility) {
    const matched = player.abilities.find(
      (a) => a.cost <= player.energy && textMentionsAbility(lower, a)
    );
    if (matched) {
      linkedAbility = matched;
      rollModifier += matched.bonus;
      status = 'auto_linked';
    }
  }

  // 4. Free-text Phantom Claim Guard: check for unowned magic or unowned weapons/gadgets
  const magicMatch = MAGIC_CLAIM_REGEX.exec(content);
  if (magicMatch) {
    if (!ruleset.magicAllowed) {
      return {
        status: 'no_magic',
        warning: `Magic ("${magicMatch[0]}") does not exist in this ${ruleset.genre} setting.`,
        linkedItem,
        linkedAbility: null,
        rollModifier: -2,
      };
    }
    const ownsSpell =
      linkedAbility?.kind === 'spell' ||
      player.abilities.some((a) => a.kind === 'spell' && a.cost <= player.energy);
    if (!ownsSpell) {
      return {
        status: 'unowned_improvised',
        warning: `You don't have a ready spell for "${magicMatch[0]}" (check your ${ruleset.resourceLabel} or Abilities).`,
        linkedItem,
        linkedAbility: null,
        rollModifier: -1,
      };
    }
  }

  // Check explicit claimed item handoffs / offerings ("here is a golden apple, eat it", "take my shotgun")
  const offeredClaimRx =
    /\b(?:here(?:'s| is)|take (?:this|my|a|an)|have (?:this|my|a|an)|eat (?:this|my|a|an)|drink (?:this|my|a|an)|hands? (?:you|him|her|them) (?:a|an|my|this)|gives? (?:you|him|her|them) (?:a|an|my|this))\s+(?:a\s+|an\s+|the\s+|my\s+|this\s+|some\s+)?([a-z][a-z0-9\s'-]{2,28}?)(?:[,.;!?]|\s+(?:and|to|for|eat|drink|now|please|from|right)\b|$)/i;
  const offerMatch = offeredClaimRx.exec(content);
  if (offerMatch && offerMatch[1]) {
    const claimed = offerMatch[1].trim();
    const claimedLow = claimed.toLowerCase();
    const ignoreAbstract = /^(break|look|step|seat|breath|moment|second|minute|chance|risk|hint|deal|word|story|idea|plan|hand|help|care|rest|nap|walk|look around|closer look)$/.test(
      claimedLow
    );
    if (!ignoreAbstract) {
      const hasClaimed =
        player.gear.some(
          (g) =>
            (g.uses === undefined || g.uses > 0) &&
            (g.name.toLowerCase().includes(claimedLow) ||
              claimedLow.includes(g.name.toLowerCase()) ||
              g.tags.some((t) => claimedLow.includes(t.toLowerCase())))
        ) ||
        (world.scene?.entities ?? []).some((e) => e.name.toLowerCase().includes(claimedLow));
      if (!hasClaimed) {
        return {
          status: 'unowned_improvised',
          warning: `You do not possess "${claimed}" in your pack.`,
          linkedItem,
          linkedAbility,
          rollModifier: -1,
        };
      }
    }
  }

  // Check explicit weapon/gadget claims against owned gear + visible scene entities
  const ownedTags = new Set<string>();
  for (const g of player.gear) {
    if (g.uses !== undefined && g.uses <= 0) continue;
    g.tags.forEach((t) => ownedTags.add(t.toLowerCase()));
    g.name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .forEach((t) => ownedTags.add(t));
  }
  const sceneText = (world.scene?.entities ?? [])
    .map((e) => e.name.toLowerCase())
    .join(' ');

  for (const claim of EXPLICIT_GEAR_CLAIMS) {
    const m = claim.pattern.exec(content);
    if (!m) continue;
    const matchedWord = m[0].toLowerCase();
    const hasOwnedMatch =
      claim.tags.some((t) => ownedTags.has(t)) || ownedTags.has(matchedWord);
    const inScene = sceneText.includes(matchedWord);
    if (!hasOwnedMatch && !inScene) {
      const ownedSummary =
        player.gear.length > 0 ? player.gear.map((g) => g.name).join(', ') : 'nothing';
      warning = `You don't own a ${claim.label} ("${m[0]}"). Owned gear: ${ownedSummary}.`;
      status = 'unowned_improvised';
      rollModifier = Math.min(rollModifier, -1);
      break;
    }
  }

  return {
    status,
    warning,
    linkedItem,
    linkedAbility,
    rollModifier,
  };
}
