import type {
  CallMatchKind,
  CharacterAbility,
  CharacterProfile,
  DicePresetId,
  DiceRoll,
  DiceSpec,
  GearItem,
  RiskAssessment,
  RollBand,
  RollModifierItem,
  RoundState,
  SubmitEntryKind,
  SuggestedChoice,
  WorldRuleset,
} from '../../types/rpg';
import { isBrokenChoiceText, trimAtWordBoundary } from './validator';

export const DICE_PRESETS: Record<DicePresetId, DiceSpec> = {
  '2d6': { id: '2d6', count: 2, sides: 6, min: 2, max: 12, label: '2d6 (2–12 · Classic PbtA)' },
  '3d6': { id: '3d6', count: 3, sides: 6, min: 3, max: 18, label: '3d6 (3–18 · Bell Curve)' },
  '4d6': { id: '4d6', count: 4, sides: 6, min: 4, max: 24, label: '4d6 (4–24 · Heavy Pool)' },
  '1d20': { id: '1d20', count: 1, sides: 20, min: 1, max: 20, label: '1d20 (1–20 · Tabletop D20)' },
  '2d10': { id: '2d10', count: 2, sides: 10, min: 2, max: 20, label: '2d10 (2–20 · Twin Ten)' },
  '1d12': { id: '1d12', count: 1, sides: 12, min: 1, max: 12, label: '1d12 (1–12 · Gritty)' },
  '1d6': { id: '1d6', count: 1, sides: 6, min: 1, max: 6, label: '1d6 (1–6 · Quick Die)' },
};

export function getDiceSpec(id?: DicePresetId, countOverride?: number): DiceSpec {
  const base = (id && DICE_PRESETS[id]) || DICE_PRESETS['2d6'];
  if (typeof countOverride === 'number' && Number.isFinite(countOverride)) {
    const count = Math.max(1, Math.min(6, Math.round(countOverride)));
    return {
      ...base,
      count,
      min: count,
      max: count * base.sides,
      label: `${count}d${base.sides} (${count}–${count * base.sides})`,
    };
  }
  return base;
}

export function mapCategoryToStatKey(category?: string | null): 'body' | 'mind' | 'craft' {
  const c = (category || '').toLowerCase();
  if (c.includes('combat') || c.includes('athletics')) return 'body';
  if (c.includes('arcane') || c.includes('social') || c.includes('investigat')) return 'mind';
  return 'craft';
}

/**
 * Computes transparent player-skill & character-sheet roll modifiers from
 * Stats, Traits, attached Gear/Ability, and Sweet-Spot Precision Toss.
 */
export function computeCharacterRollModifiers(params: {
  player?: Pick<CharacterProfile, 'stats' | 'traits' | 'condition'> | null;
  ruleset?: WorldRuleset | null;
  category?: string | null;
  actionText?: string;
  linkedItem?: GearItem | null;
  linkedAbility?: CharacterAbility | null;
  precisionBonus?: boolean;
  capabilityPenalty?: number;
}): RollModifierItem[] {
  const mods: RollModifierItem[] = [];
  const { player, ruleset, category, actionText = '', linkedItem, linkedAbility } = params;

  if (player?.stats) {
    const statKey = mapCategoryToStatKey(category);
    const statVal = player.stats[statKey] ?? 0;
    if (statVal !== 0) {
      const statLabel = ruleset?.statLabels?.[statKey] || statKey.toUpperCase();
      mods.push({ label: statLabel, value: statVal });
    }
  }

  if (player?.traits && player.traits.length > 0) {
    const hay = `${category || ''} ${actionText}`.toLowerCase();
    for (const trait of player.traits) {
      const matched = trait.tags.some((t) => t.length >= 3 && hay.includes(t.toLowerCase()));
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
    mods.push({ label: 'Precision Toss', value: 1 });
  }
  if (params.capabilityPenalty && params.capabilityPenalty < 0) {
    mods.push({ label: 'Improvised', value: params.capabilityPenalty });
  }

  // Condition drag when wounded/impaired
  const cond = (player?.condition || '').trim().toLowerCase();
  if (cond && cond !== 'healthy' && cond !== 'downed') {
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
      /\b(attack|strike|slash|stab|shoot|fire at|open fire|aim at|snipe|punch|kick|tackle|grapple|wrestle|shove|bash|smash|ambush|swing at|parry|block|dodge|duck under|throw|hurl|blast|knock out|subdue|restrain|disarm|draw (?:my )?(?:blade|sword|gun|weapon|pistol|dagger)|charge at|lunge|counterattack|kill|execute)\b/i,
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

const ROUTINE_SAFE_PATTERN =
  /^\s*(i\s+)?(look around|glance around|wait|sit|stand|nod|shrug|listen|watch|observe|breathe|sigh|smile|frown|check (my )?(pocket|bag|backpack|gear|hud|watch)|follow|walk over|step closer|take a seat|drink|eat)\b/i;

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
  const count = Math.max(1, params.dice.length);
  const spec = getDiceSpec(params.diceId, count);
  const sides = params.sides ?? spec.sides;
  const minRaw = count;
  const maxRaw = count * sides;
  const rawTotal = params.dice.reduce((sum, v) => sum + v, 0);
  const modifiers = params.modifiers ?? [];
  const modifierTotal = modifiers.reduce((sum, m) => sum + m.value, 0);
  const total = rawTotal + modifierTotal;

  // Determine base outcome band using effective total scaled to the dice range
  let band: RollBand;
  if (count === 2 && sides === 6) {
    band = total >= 12 ? 'crit' : total <= 6 ? 'miss' : total <= 9 ? 'mixed' : 'hit';
  } else if (count === 1 && sides === 20) {
    band = rawTotal === 20 || total >= 20 ? 'crit' : total <= 7 ? 'miss' : total <= 14 ? 'mixed' : 'hit';
  } else if (count === 1 && sides === 6) {
    band = total <= 2 ? 'miss' : total <= 4 ? 'mixed' : 'hit';
  } else {
    const pct = (total - minRaw) / Math.max(1, maxRaw - minRaw);
    band = pct >= 0.94 ? 'crit' : pct < 0.42 ? 'miss' : pct < 0.74 ? 'mixed' : 'hit';
  }

  // Called Number compares against the raw natural dice total (so players call the physical roll!)
  let cleanCalled: number | undefined;
  let callMatch: CallMatchKind | undefined;
  if (typeof params.calledNumber === 'number' && Number.isFinite(params.calledNumber)) {
    cleanCalled = Math.max(minRaw, Math.min(maxRaw, Math.round(params.calledNumber)));
    const diff = Math.abs(rawTotal - cleanCalled);
    if (diff === 0) {
      callMatch = 'exact';
      band = 'crit';
    } else if (diff === 1) {
      callMatch = 'close';
      if (band === 'miss') {
        band = 'mixed';
      }
    } else {
      callMatch = 'none';
    }
  }

  const modSummary =
    modifiers.length > 0
      ? ` (${modifiers.map((m) => `${m.value > 0 ? '+' : ''}${m.value} ${m.label}`).join(', ')})`
      : '';

  let label: string;
  let explanation: string;
  if (band === 'crit') {
    label = callMatch === 'exact' ? 'Critical Call!' : 'Critical Hit!';
    explanation =
      callMatch === 'exact'
        ? `Exact match on your called ${cleanCalled}${modSummary}! Extraordinary stroke of luck & bonus momentum.`
        : `Extraordinary critical success${modSummary} with maximum impact and advantage.`;
  } else if (band === 'hit') {
    label = 'Strong Hit';
    explanation =
      callMatch === 'close'
        ? `Clean success with a Lucky Edge (called ${cleanCalled}, off by 1)${modSummary}.`
        : `Clean success${modSummary} — you pull it off cleanly with momentum.`;
  } else if (band === 'mixed') {
    label = 'Mixed Success';
    explanation =
      callMatch === 'close'
        ? `Saved from failure by a Close Call (called ${cleanCalled})${modSummary} — succeeds with a tradeoff.`
        : `Partial success${modSummary} — you succeed, but with a cost, noise, or new complication.`;
  } else {
    label = 'Miss';
    explanation = `Fails or backfires${modSummary} — the Game Master introduces concrete danger or setback.`;
  }

  return {
    diceId: params.diceId ?? spec.id,
    sides,
    diceCount: count,
    dice: [...params.dice],
    rawTotal,
    modifierTotal,
    ...(modifiers.length > 0 ? { modifiers } : {}),
    ...(params.precisionBonus ? { precisionBonus: true } : {}),
    total,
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

const VALID_DICE_IDS = new Set<DicePresetId>([
  '2d6',
  '3d6',
  '4d6',
  '1d20',
  '2d10',
  '1d12',
  '1d6',
]);

function parseDiceTagToken(rawToken: string): { diceId?: DicePresetId; diceCount?: number } {
  const m = /(\d)\s*d\s*(6|10|12|20)/i.exec(rawToken);
  if (!m) return {};
  const count = Math.max(1, Math.min(6, Number(m[1])));
  const sides = Number(m[2]);
  const exact = `${count}d${sides}` as DicePresetId;
  if (VALID_DICE_IDS.has(exact)) {
    return { diceId: exact, diceCount: count };
  }
  const baseId: DicePresetId =
    sides === 20 ? '1d20' : sides === 12 ? '1d12' : sides === 10 ? '2d10' : '2d6';
  return { diceId: baseId, diceCount: count };
}

/**
 * Parses an optional LLM agentic prefix tag on a choice line:
 *   `[ROLL: 3d6 | Scavenge] Pry open the safe`
 *   `[ROLL: 1d20 | Combat] Charge the brute`
 *   `[ROLL] Leap across the gap`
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
  now = Date.now()
): RoundState {
  const uniqueOrder = Array.from(new Set(onlineAccountIds));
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
  now = Date.now()
): RoundState {
  const onlineSet = new Set(onlineAccountIds);
  const baseOrder = [
    ...current.turnOrder.filter((id) => onlineSet.has(id)),
    ...onlineAccountIds.filter((id) => !current.turnOrder.includes(id)),
  ];

  const rotated =
    baseOrder.length > 1 ? [...baseOrder.slice(1), baseOrder[0]] : baseOrder;

  const active = rotated[0] ?? null;

  return {
    roundNumber: current.roundNumber + 1,
    phase: 'collecting',
    turnOrder: rotated,
    activeTurnAccountId: active,
    actedAccountIds: [],
    hasHumanAction: false,
    pausedReason: null,
    turnStartedAt: active ? now : null,
    turnDeadlineAt: active && turnTimerSec > 0 ? now + turnTimerSec * 1000 : null,
  };
}

export function sanitizeGmOutput(rawText: string, participantNames: string[]): string {
  const trimmed = rawText.trim();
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
}

/**
 * Extracts the trailing 3-choice block (2 concrete actions + 3rd open-ended prompt)
 * from GM output, strips it from the narrative body, and falls back gracefully
 * if a smaller model omits the block.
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
    };
  }

  // Look for an explicit CHOICES / OPTIONS / WHAT DO YOU DO header near the end
  const headerRegex =
    /(?:^|\n)(?:\*{0,2}|#{1,3}\s*)(?:CHOICES|OPTIONS|SUGGESTED\s+ACTIONS|WHAT\s+DO\s+YOU\s+DO\??)(?:\*{0,2})\s*:?\s*\n([\s\S]+)$/i;

  let narrative = sanitized;
  let choiceBlock: string | null = null;

  const headerMatch = headerRegex.exec(sanitized);
  if (headerMatch && headerMatch.index > 20) {
    narrative = sanitized.slice(0, headerMatch.index).trim();
    choiceBlock = headerMatch[1].trim();
  } else {
    // Also detect an unlabeled trailing 1. / 2. / 3. list at the very end of the narration
    const trailingListRegex = /\n\s*1[.)]\s+[^\n]+\n\s*2[.)]\s+[^\n]+(?:\n\s*3[.)]\s+[^\n]+)?\s*$/;
    const listMatch = trailingListRegex.exec(sanitized);
    if (listMatch && listMatch.index > 40) {
      narrative = sanitized.slice(0, listMatch.index).trim();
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
      // Only accept parsed choices if both concrete moves survived placeholder/meta filtering
      if (built.filter((c) => !c.openEnded).length >= 2) {
        return {
          content: narrative || sanitized,
          choices: built,
        };
      }
    }

    // Even if maxLength clipped the CHOICES block after 0-1 items, ALWAYS strip the partial
    // CHOICES header from the story prose so raw "CHOICES:\n1. ..." never leaks into story cards!
    return {
      content: narrative || sanitized,
      choices: buildFallbackChoices(fallbackContext?.location, fallbackContext?.sceneThreat),
    };
  }

  return {
    content: sanitized,
    choices: buildFallbackChoices(fallbackContext?.location, fallbackContext?.sceneThreat),
  };
}
