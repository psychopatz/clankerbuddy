import type {
  AbilityEffect,
  AbilityKind,
  AiJobStatus,
  AuditedWishItem,
  CharacterAbility,
  CharacterAuditResult,
  CharacterStats,
  CharacterTrait,
  GearEffect,
  GearKind,
  LlmSettings,
  WorldConfig,
  WorldRuleset,
} from '../../types/rpg';
import { generateGmResponse } from '../llm/client';
import type { ChatMessage } from '../llm/promptBuilder';
import { createStarterLoadout, resolveWorldRuleset, toCoreGenreKey } from './ruleset';
import { trimAtWordBoundary } from './validator';

export const STAT_MIN = -1;
export const STAT_MAX = 3;
export const STAT_BUDGET_SUM = 3;

export const STAT_PRESETS: { id: string; label: string; stats: CharacterStats }[] = [
  { id: 'specialist', label: 'Specialist (+2/+1/0)', stats: { body: 2, mind: 1, craft: 0 } },
  { id: 'balanced', label: 'Balanced (+1/+1/+1)', stats: { body: 1, mind: 1, craft: 1 } },
  { id: 'tactician', label: 'Tactician (0/+2/+1)', stats: { body: 0, mind: 2, craft: 1 } },
  { id: 'risk', label: 'High-Risk (+3/+1/-1)', stats: { body: 3, mind: 1, craft: -1 } },
];

/**
 * Engine Law: clamps every stat to [-1, +3] and enforces total sum <= STAT_BUDGET_SUM (3).
 */
export function clampCharacterStats(raw: Partial<CharacterStats> | undefined): CharacterStats {
  const stats: CharacterStats = {
    body: Math.max(STAT_MIN, Math.min(STAT_MAX, Math.round(raw?.body ?? 1))),
    mind: Math.max(STAT_MIN, Math.min(STAT_MAX, Math.round(raw?.mind ?? 1))),
    craft: Math.max(STAT_MIN, Math.min(STAT_MAX, Math.round(raw?.craft ?? 1))),
  };

  let sum = stats.body + stats.mind + stats.craft;
  const keys: (keyof CharacterStats)[] = ['body', 'mind', 'craft'];
  while (sum > STAT_BUDGET_SUM) {
    // Reduce highest stat first until within budget
    keys.sort((a, b) => stats[b] - stats[a]);
    const highest = keys[0];
    if (stats[highest] <= STAT_MIN) break;
    stats[highest] -= 1;
    sum -= 1;
  }

  return stats;
}

export function deriveCharacterPools(stats: CharacterStats): { maxHp: number; maxEnergy: number } {
  const safe = clampCharacterStats(stats);
  return {
    maxHp: 6 + Math.max(0, safe.body),
    maxEnergy: 4 + Math.max(0, safe.mind),
  };
}

export function generateRandomBalancedStats(rng: () => number = Math.random): CharacterStats {
  const pools: CharacterStats[] = [
    { body: 2, mind: 1, craft: 0 },
    { body: 2, mind: 0, craft: 1 },
    { body: 1, mind: 2, craft: 0 },
    { body: 0, mind: 2, craft: 1 },
    { body: 1, mind: 0, craft: 2 },
    { body: 0, mind: 1, craft: 2 },
    { body: 1, mind: 1, craft: 1 },
    { body: 3, mind: 1, craft: -1 },
    { body: -1, mind: 3, craft: 1 },
    { body: 1, mind: -1, craft: 3 },
  ];
  return { ...pools[Math.floor(rng() * pools.length)] };
}

const GODMODE_RX =
  /\b(immortal|invincible|invulnerable|omnipotent|omniscient|godmode|god-?like|unkillable|unstoppable|cannot die|can't die|infinite|unlimited|all spells|every spell|every power|one-?shot|instant kill|reality warp|wish for anything|never miss|always win|immune to all|nuke|nuclear warhead)\b/i;

const MAGIC_WISH_RX =
  /\b(spell|fireball|mana|arcane|wand|staff|scroll|enchant|hex|curse|teleport|summon|cantrip|magic|necromanc|levitat)\b/i;

const MODERN_FIREARM_RX =
  /\b(ak-?47|assault rifle|sniper|machine gun|minigun|shotgun|rifle|pistol|revolver|handgun|laser|plasma|railgun|cyberdeck|hacking deck|drone|grenade|c4|rocket launcher)\b/i;

const MEDIEVAL_ONLY_RX =
  /\b(greatsword|longsword|broadblade|halberd|spellbook|grimoire|wand|arcane staff)\b/i;

export function hasGodmodeClaim(text: string): boolean {
  return GODMODE_RX.test(text);
}

function extractTagsFromText(text: string, fallbackTags: string[]): string[] {
  const rawTokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^(the|and|for|with|from|into|that|this|very|always|never|when|has|have|can|are|was)$/i.test(w));

  const merged = Array.from(new Set([...rawTokens.slice(0, 4), ...fallbackTags])).slice(0, 6);
  return merged.length > 0 ? merged : ['action'];
}

export function sanitizeTraitLocal(
  rawInput: string,
  kind: 'strength' | 'flaw',
  ruleset: WorldRuleset
): { trait: CharacterTrait; warning?: string } {
  const cleaned = trimAtWordBoundary(rawInput, 48);
  const core = toCoreGenreKey(ruleset.genre);

  const defaultStrength: Record<string, { name: string; desc: string; tags: string[] }> = {
    fantasy: { name: 'Battle-Hardened Instinct', desc: 'Steady under pressure in melee and ambush.', tags: ['combat', 'dodge', 'parry', 'athletics'] },
    scifi: { name: 'Systems Intuition', desc: 'Reads hardware, terminals, and sensors fast.', tags: ['hack', 'tech', 'breach', 'bypass', 'override'] },
    horror: { name: 'Cold Composure', desc: 'Keeps clear eyes when panic spreads.', tags: ['investigate', 'search', 'clue', 'social', 'stealth'] },
    survival: { name: 'Field Improviser', desc: 'Makes broken tools and salvage work.', tags: ['craft', 'repair', 'scavenge', 'survival', 'fix'] },
  };
  const defaultFlaw: Record<string, { name: string; desc: string; tags: string[] }> = {
    fantasy: { name: 'Reckless Pride', desc: 'Rarely backs down from a challenge or taunt.', tags: ['social', 'persuade', 'stealth', 'hide'] },
    scifi: { name: 'Signal-Burned Nerves', desc: 'Jumps at sudden alarms and loud ambushes.', tags: ['stealth', 'sneak', 'social', 'bluff'] },
    horror: { name: 'Haunted Sleeplessness', desc: 'Exhaustion catches up during strenuous escapes.', tags: ['athletics', 'climb', 'sprint', 'combat'] },
    survival: { name: 'Old Fracture', desc: 'Strains under heavy sprints, climbs, or grapples.', tags: ['athletics', 'climb', 'leap', 'sprint', 'dodge'] },
  };

  const fallback = kind === 'strength' ? defaultStrength[core] : defaultFlaw[core];

  if (!cleaned || cleaned.length < 2) {
    return {
      trait: {
        id: `trait-${kind}`,
        name: fallback.name,
        kind,
        description: fallback.desc,
        tags: [...fallback.tags],
      },
    };
  }

  if (hasGodmodeClaim(cleaned)) {
    return {
      trait: {
        id: `trait-${kind}`,
        name: fallback.name,
        kind,
        description: fallback.desc,
        tags: [...fallback.tags],
      },
      warning: `Rewrote overpowered ${kind} "${cleaned}" into balanced "${fallback.name}".`,
    };
  }

  if (kind === 'strength' && !ruleset.magicAllowed && MAGIC_WISH_RX.test(cleaned)) {
    return {
      trait: {
        id: `trait-${kind}`,
        name: fallback.name,
        kind,
        description: fallback.desc,
        tags: [...fallback.tags],
      },
      warning: `Magic trait "${cleaned}" isn't allowed in ${ruleset.genre} — grounded to "${fallback.name}".`,
    };
  }

  // Enrich tags based on common RPG domains so traits mechanically trigger in combat/stealth/craft/social
  const extraTags: string[] = [];
  const lower = cleaned.toLowerCase();
  if (/(fight|blade|sword|gun|shoot|brawl|strong|tough|guard|soldier|aim|combat|strike)/.test(lower)) {
    extraTags.push('combat', 'attack');
  }
  if (/(sneak|quiet|shadow|agile|nimble|thief|silent|ghost|stealth)/.test(lower)) {
    extraTags.push('stealth', 'sneak', 'dodge');
  }
  if (/(tech|hack|fix|repair|tinker|craft|engineer|solder|build|lock|mechanic|clockwork)/.test(lower)) {
    extraTags.push('craft', 'tech', 'breach', 'repair');
  }
  if (/(talk|charm|lie|bluff|intimidat|silver tongue|diplomat|persuad|leader|social|pride|blunt)/.test(lower)) {
    extraTags.push('social', 'persuade', 'bluff');
  }
  if (/(climb|run|sprint|knee|limp|slow|heavy|acrobat|leap|athlet)/.test(lower)) {
    extraTags.push('athletics', 'climb', 'sprint');
  }
  if (/(magic|arcane|spell|mana|qi|mystic|occult|scholar|lore|deduc|keen|eye)/.test(lower)) {
    extraTags.push('arcane', 'investigate', 'search');
  }

  return {
    trait: {
      id: `trait-${kind}`,
      name: cleaned.slice(0, 34),
      kind,
      description:
        kind === 'strength'
          ? `+1 bonus when "${cleaned}" gives you an edge.`
          : `-1 drawback when "${cleaned}" gets in your way.`,
      tags: extractTagsFromText(cleaned, extraTags.length > 0 ? extraTags : fallback.tags),
    },
  };
}

export function auditWishItemLocal(raw: string, ruleset: WorldRuleset): AuditedWishItem {
  const clean = trimAtWordBoundary(raw, 36) || 'Supplies';
  const lower = clean.toLowerCase();
  const core = toCoreGenreKey(ruleset.genre);

  if (hasGodmodeClaim(lower)) {
    return {
      raw: clean,
      legal: false,
      tier: 'impossible',
      kind: 'tool',
      effect: 'utility',
      bonus: 0,
      critName: 'Salvaged Keepsake',
      hitName: 'Salvaged Keepsake',
      mixedName: 'Cracked Keepsake',
      tags: ['utility'],
      note: `"${clean}" breaks campaign balance — rejected by Engine Gate.`,
    };
  }

  const isMagic = MAGIC_WISH_RX.test(lower);
  if (isMagic && !ruleset.magicAllowed) {
    return {
      raw: clean,
      legal: false,
      tier: 'impossible',
      kind: 'tool',
      effect: 'utility',
      bonus: 0,
      critName: clean,
      hitName: clean,
      mixedName: clean,
      tags: ['utility'],
      note: `"${clean}" requires magic, which doesn't exist in this ${ruleset.genre} world.`,
    };
  }

  if (core === 'fantasy' && MODERN_FIREARM_RX.test(lower)) {
    return {
      raw: clean,
      legal: false,
      tier: 'impossible',
      kind: 'weapon',
      effect: 'boost',
      bonus: 1,
      critName: 'Heavy Crossbow',
      hitName: 'Crossbow',
      mixedName: 'Worn Shortbow',
      tags: ['weapon', 'ranged', 'combat'],
      note: `"${clean}" doesn't fit a ${ruleset.genre} setting.`,
    };
  }

  if ((core === 'scifi' || core === 'survival') && MEDIEVAL_ONLY_RX.test(lower)) {
    return {
      raw: clean,
      legal: false,
      tier: 'impossible',
      kind: 'weapon',
      effect: 'boost',
      bonus: 1,
      critName: clean,
      hitName: clean,
      mixedName: clean,
      tags: ['weapon', 'melee'],
      note: `"${clean}" doesn't fit this ${ruleset.genre} world.`,
    };
  }

  const isHeal = /\b(food|ration|rations|mre|bread|water|canteen|bandage|medkit|potion|elixir|stim|heal|first-?aid|herb|salve|tonic)\b/i.test(
    lower
  );
  const isCalm = /\b(flare|smoke|emp|salt|ward|lantern|torch|flashlight|flashbang|decoy)\b/i.test(
    lower
  );
  const isRare =
    /\b(ak-?47|assault rifle|sniper|machine gun|shotgun|kevlar|armor|exosuit|railgun|plasma|cyberdeck|hacking deck|fireball|grenade|c4)\b/i.test(
      lower
    );
  const isCommon =
    isHeal ||
    /\b(knife|dagger|shiv|rope|tape|duct tape|torch|candle|lantern|flashlight|crowbar|wrench|matches|lighter|club|pipe)\b/i.test(
      lower
    );
  const isWeapon =
    /\b(ak-?47|rifle|pistol|gun|shotgun|revolver|sidearm|sword|blade|dagger|knife|axe|bow|crossbow|crowbar|club|pipe|bat|spear|staff)\b/i.test(
      lower
    );

  const kind: GearKind = isHeal || isCalm ? 'consumable' : isWeapon ? 'weapon' : 'tool';
  const effect: GearEffect = isHeal ? 'heal' : isCalm ? 'calm_threat' : 'boost';
  const tier: AuditedWishItem['tier'] = isRare ? 'rare' : isCommon ? 'common' : 'uncommon';
  const bonus = kind === 'consumable' ? 0 : isRare ? 2 : 1;
  const uses = kind === 'consumable' ? 2 : undefined;

  return {
    raw: clean,
    legal: true,
    tier,
    kind,
    effect,
    bonus,
    uses,
    critName: isHeal ? `Pristine ${clean}` : `Masterwork ${clean}`,
    hitName: clean,
    mixedName: isHeal ? `Rationed ${clean}` : `Worn ${clean}`,
    tags: extractTagsFromText(clean, [kind, effect]),
  };
}

/**
 * Instant, zero-latency local audit (used as default before AI Fact-Check or offline fallback).
 */
export function auditCharacterSetupLocal(params: {
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat' | 'ruleset'>;
  persona: string;
  strengthText: string;
  flawText: string;
  wishes: string[];
}): CharacterAuditResult {
  const ruleset = resolveWorldRuleset(params.world);
  const str = sanitizeTraitLocal(params.strengthText, 'strength', ruleset);
  const flw = sanitizeTraitLocal(params.flawText, 'flaw', ruleset);
  const traitWarnings: string[] = [];
  if (str.warning) traitWarnings.push(str.warning);
  if (flw.warning) traitWarnings.push(flw.warning);

  const auditedWishes = params.wishes.slice(0, 4).map((w) => auditWishItemLocal(w, ruleset));
  const starter = createStarterLoadout(ruleset, `${params.persona} ${str.trait.name}`, 0);

  return {
    source: 'local',
    strength: str.trait,
    flaw: flw.trait,
    traitWarnings,
    auditedWishes,
    suggestedAbilities: starter.abilities,
  };
}

function clampKind(raw: string): GearKind {
  const v = raw.trim().toLowerCase();
  if (v === 'weapon' || v === 'consumable' || v === 'tool' || v === 'key') return v;
  return 'tool';
}

function clampGearEffect(raw: string): GearEffect {
  const v = raw.trim().toLowerCase();
  if (v === 'heal' || v === 'boost' || v === 'calm_threat' || v === 'progress' || v === 'damage' || v === 'utility') {
    return v;
  }
  return 'boost';
}

function clampAbilityKind(raw: string, magicAllowed: boolean): AbilityKind {
  const v = raw.trim().toLowerCase();
  if (v === 'spell') return magicAllowed ? 'spell' : 'skill';
  if (v === 'perk') return 'perk';
  return 'skill';
}

function clampAbilityEffect(raw: string): AbilityEffect {
  const v = raw.trim().toLowerCase();
  if (v === 'heal' || v === 'boost' || v === 'calm_threat' || v === 'progress' || v === 'utility') {
    return v;
  }
  return 'boost';
}

/**
 * Parses line-labeled AI Gatekeeper output with strict Engine Law caps.
 */
export function parseCharacterAuditOutput(
  rawText: string,
  fallback: CharacterAuditResult,
  ruleset: WorldRuleset,
  model: string
): CharacterAuditResult {
  const lines = rawText
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```$/i, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const fieldMap = new Map<string, string>();
  for (const line of lines) {
    const m = /^(?:\*{0,2})([A-Z0-9_]+)(?:\*{0,2})\s*:\s*(.+)$/.exec(line);
    if (m) {
      fieldMap.set(m[1].toUpperCase(), m[2].trim());
    }
  }

  const traitWarnings = [...fallback.traitWarnings];

  // Strength Trait
  const aiStrName = fieldMap.get('STRENGTH_NAME');
  const aiStrDesc = fieldMap.get('STRENGTH_DESC');
  const aiStrTags = fieldMap.get('STRENGTH_TAGS');
  const aiStrNote = fieldMap.get('STRENGTH_NOTE');

  let strength = fallback.strength;
  if (aiStrName && !hasGodmodeClaim(aiStrName) && !(!ruleset.magicAllowed && MAGIC_WISH_RX.test(aiStrName))) {
    const cleanName = trimAtWordBoundary(aiStrName, 34);
    const parsedTags = aiStrTags
      ? aiStrTags
          .split(/[,;]+/)
          .map((t) => t.trim().toLowerCase())
          .filter((t) => t.length >= 2)
          .slice(0, 6)
      : fallback.strength.tags;
    strength = {
      id: 'trait-strength',
      name: cleanName || fallback.strength.name,
      kind: 'strength',
      description: trimAtWordBoundary(aiStrDesc || fallback.strength.description, 110),
      tags: parsedTags.length > 0 ? parsedTags : fallback.strength.tags,
    };
  }
  if (aiStrNote && aiStrNote.toUpperCase() !== 'OK' && aiStrNote.length > 4) {
    traitWarnings.push(trimAtWordBoundary(aiStrNote, 120));
  }

  // Flaw Trait
  const aiFlwName = fieldMap.get('FLAW_NAME');
  const aiFlwDesc = fieldMap.get('FLAW_DESC');
  const aiFlwTags = fieldMap.get('FLAW_TAGS');

  let flaw = fallback.flaw;
  if (aiFlwName && !hasGodmodeClaim(aiFlwName)) {
    const cleanName = trimAtWordBoundary(aiFlwName, 34);
    const parsedTags = aiFlwTags
      ? aiFlwTags
          .split(/[,;]+/)
          .map((t) => t.trim().toLowerCase())
          .filter((t) => t.length >= 2)
          .slice(0, 6)
      : fallback.flaw.tags;
    flaw = {
      id: 'trait-flaw',
      name: cleanName || fallback.flaw.name,
      kind: 'flaw',
      description: trimAtWordBoundary(aiFlwDesc || fallback.flaw.description, 110),
      tags: parsedTags.length > 0 ? parsedTags : fallback.flaw.tags,
    };
  }

  // Procedural Abilities (capped to Engine Law: cost 1, bonus 1..2, magic gated)
  const parsedAbilities: CharacterAbility[] = [];
  for (let i = 1; i <= 2; i += 1) {
    const rawAb = fieldMap.get(`ABILITY${i}`);
    if (!rawAb) continue;
    const parts = rawAb.split('|').map((p) => p.trim());
    if (parts.length >= 4 && parts[0].length >= 2 && !hasGodmodeClaim(parts[0])) {
      const kind = clampAbilityKind(parts[1], ruleset.magicAllowed);
      const effect = clampAbilityEffect(parts[3]);
      const tags = parts[4]
        ? parts[4]
            .split(/[,;]+/)
            .map((t) => t.trim().toLowerCase())
            .filter((t) => t.length >= 2)
            .slice(0, 5)
        : extractTagsFromText(parts[0], [parts[2].toLowerCase()]);
      parsedAbilities.push({
        id: `ab-ai-${i}-${Date.now().toString(36).slice(-3)}`,
        name: trimAtWordBoundary(parts[0], 28),
        kind,
        cost: 1,
        category: trimAtWordBoundary(parts[2] || 'Check', 22),
        bonus: effect === 'heal' || effect === 'calm_threat' ? 1 : 2,
        effect,
        tags,
      });
    }
  }

  // Audited Wishes (capped to Engine Law: bonus <= 2, uses 1..3, godmode/no-magic strictly enforced)
  const auditedWishes = fallback.auditedWishes.map((fb, idx): AuditedWishItem => {
    const rawWish = fieldMap.get(`WISH${idx + 1}`);
    if (!rawWish) return fb;
    const parts = rawWish.split('|').map((p) => p.trim());
    if (parts.length < 4) return fb;

    const verdict = parts[0].toUpperCase();
    const rawTier = parts[1].toLowerCase();
    const tier: AuditedWishItem['tier'] =
      rawTier === 'common' || rawTier === 'uncommon' || rawTier === 'rare' || rawTier === 'impossible'
        ? rawTier
        : fb.tier;
    const legal =
      verdict.startsWith('OK') &&
      tier !== 'impossible' &&
      !hasGodmodeClaim(fb.raw) &&
      !(MAGIC_WISH_RX.test(fb.raw) && !ruleset.magicAllowed);
    const kind = clampKind(parts[2]);
    const effect = clampGearEffect(parts[3]);
    const critName = trimAtWordBoundary(parts[4] || fb.critName, 32) || fb.critName;
    const hitName = trimAtWordBoundary(parts[5] || fb.hitName, 32) || fb.hitName;
    const mixedName = trimAtWordBoundary(parts[6] || fb.mixedName, 32) || fb.mixedName;
    const note = parts[7] && parts[7].toUpperCase() !== 'OK' ? trimAtWordBoundary(parts[7], 110) : fb.note;

    return {
      raw: fb.raw,
      legal,
      tier,
      kind,
      effect,
      bonus: kind === 'consumable' ? 0 : tier === 'rare' ? 2 : 1,
      uses: kind === 'consumable' ? 2 : undefined,
      critName,
      hitName,
      mixedName,
      tags: extractTagsFromText(`${fb.raw} ${hitName}`, [kind, effect]),
      ...(note ? { note } : {}),
    };
  });

  return {
    source: 'ai',
    model,
    strength,
    flaw,
    traitWarnings: Array.from(new Set(traitWarnings)),
    auditedWishes,
    suggestedAbilities: parsedAbilities.length >= 2 ? parsedAbilities : fallback.suggestedAbilities,
  };
}

/**
 * Fact-checks a player's proposed Strength, Flaw, Concept, and Wished Items against the
 * live campaign setting using the active AI backend, bounded strictly by Engine Law caps.
 */
export async function auditCharacterSetupWithAi(params: {
  world: WorldConfig;
  characterName: string;
  persona: string;
  strengthText: string;
  flawText: string;
  wishes: string[];
  settings: LlmSettings;
  signal?: AbortSignal;
  onStatus?: (status: AiJobStatus) => void;
}): Promise<CharacterAuditResult> {
  const ruleset = resolveWorldRuleset(params.world);
  const fallback = auditCharacterSetupLocal({
    world: params.world,
    persona: params.persona,
    strengthText: params.strengthText,
    flawText: params.flawText,
    wishes: params.wishes,
  });

  const wishPromptLines =
    params.wishes.length > 0
      ? params.wishes.map((w, i) => `Wish ${i + 1}: ${w}`).join('\n')
      : 'No wished items.';

  const system = `You are a fair tabletop RPG rules referee. Audit a new player character's traits and wished starting gear against the campaign setting.
Reject or tone down any godmode, immortal, overpowered, or out-of-setting claims.
Output ONLY these exact labeled lines in plain text (no intro, no markdown fences):
STRENGTH_NAME: concise grounded strength (2-4 words)
STRENGTH_DESC: one short sentence explaining when it helps
STRENGTH_TAGS: 3-5 lowercase action keywords separated by commas
STRENGTH_NOTE: OK (or brief note if rewritten for fairness/setting fit)
FLAW_NAME: concise meaningful weakness or drawback (2-4 words)
FLAW_DESC: one short sentence explaining when it hurts
FLAW_TAGS: 3-5 lowercase trigger keywords separated by commas
ABILITY1: Name | ${ruleset.magicAllowed ? 'skill or spell' : 'skill'} | Category | boost/heal/calm_threat/progress | tag1,tag2,tag3
ABILITY2: Name | ${ruleset.magicAllowed ? 'skill or spell' : 'skill'} | Category | boost/heal/calm_threat/progress | tag1,tag2,tag3
${params.wishes
  .map(
    (_, i) =>
      `WISH${i + 1}: OK or REJECT | common/uncommon/rare/impossible | weapon/tool/consumable | boost/heal/calm_threat/utility | Crit Variant Name | Hit Variant Name | Mixed/Worn Variant Name | brief note`
  )
  .join('\n')}`;

  const user = `Campaign: ${params.world.title} (${ruleset.genre}, magic ${
    ruleset.magicAllowed ? 'ALLOWED' : 'FORBIDDEN'
  }, resource: ${ruleset.resourceLabel})
Setting: ${params.world.setting}
Character: ${params.characterName || 'Adventurer'} — ${params.persona || 'New arrival'}
Proposed Strength: ${params.strengthText || '(invent a fitting grounded strength)'}
Proposed Flaw: ${params.flawText || '(invent a fitting grounded flaw)'}
${wishPromptLines}`;

  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const prompt = `${system}\n\n${user}\n\nSTRENGTH_NAME:`;

  try {
    const adjustedSettings: LlmSettings = {
      ...params.settings,
      maxLength: params.settings.provider === 'onnx' ? 240 : 380,
      temperature: 0.45,
    };

    const res = await generateGmResponse({
      prompt,
      messages,
      stopSequences: ['\n###', '\nUser:', '\nCampaign:'],
      settings: adjustedSettings,
      signal: params.signal,
      onStatus: params.onStatus ?? (() => {}),
    });

    const normalized = /^\s*STRENGTH_NAME\s*:/i.test(res.text)
      ? res.text
      : `STRENGTH_NAME: ${res.text}`;

    return parseCharacterAuditOutput(normalized, fallback, ruleset, res.model);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return fallback;
  }
}

/**
 * Parses an optional `RULESET:` line from AI Scenario Builder output so custom worlds
 * (steampunk, wuxia, noir, space opera, etc.) get bespoke resource & stat labels with zero extra calls.
 * Format: `RULESET: <genre> | <resourceLabel> | <yes/no> | <bodyStat>, <mindStat>, <craftStat>`
 */
export function parseProceduralRulesetLine(
  line: string | undefined,
  fallback: WorldRuleset
): WorldRuleset {
  if (!line || !line.includes('|')) return fallback;
  const parts = line.split('|').map((p) => p.trim());
  if (parts.length < 4) return fallback;

  const genre = trimAtWordBoundary(parts[0].toLowerCase().replace(/[^a-z0-9-\s]/g, ''), 20) || fallback.genre;
  const resourceLabel = trimAtWordBoundary(parts[1].replace(/[^a-zA-Z0-9\s-]/g, ''), 16) || fallback.resourceLabel;
  const magicWord = parts[2].toLowerCase();
  const magicAllowed =
    magicWord.includes('yes') || magicWord.includes('true') || magicWord.includes('allow')
      ? true
      : magicWord.includes('no') || magicWord.includes('false') || magicWord.includes('forbid')
        ? false
        : fallback.magicAllowed;

  const statParts = parts[3]
    .split(/[,/]+/)
    .map((s) => trimAtWordBoundary(s.replace(/[^a-zA-Z0-9\s-]/g, ''), 14))
    .filter((s) => s.length >= 2);

  if (statParts.length < 3) {
    return {
      genre,
      resourceLabel,
      magicAllowed,
      statLabels: { ...fallback.statLabels },
    };
  }

  return {
    genre,
    resourceLabel,
    magicAllowed,
    statLabels: {
      body: statParts[0],
      mind: statParts[1],
      craft: statParts[2],
    },
  };
}
