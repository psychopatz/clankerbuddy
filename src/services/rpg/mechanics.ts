import type {
  DiceRoll,
  RiskAssessment,
  RollBand,
  RoundState,
  SubmitEntryKind,
  SuggestedChoice,
} from '../../types/rpg';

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

export function roll2d6(category?: string | null, rng: () => number = Math.random): DiceRoll {
  const d1 = Math.floor(rng() * 6) + 1;
  const d2 = Math.floor(rng() * 6) + 1;
  const total = d1 + d2;

  let band: RollBand;
  let label: string;
  if (total <= 6) {
    band = 'miss';
    label = 'Miss — fails or backfires';
  } else if (total <= 9) {
    band = 'mixed';
    label = 'Mixed — succeeds with a cost';
  } else {
    band = 'hit';
    label = 'Strong Hit — clean success';
  }

  return {
    dice: [d1, d2],
    total,
    band,
    label,
    ...(category ? { category } : {}),
  };
}

export function buildSuggestedChoices(
  concreteTexts: string[],
  openEndedHint?: string
): SuggestedChoice[] {
  const cleanedConcrete = concreteTexts
    .map((t) =>
      t
        .trim()
        .replace(/^[-*•]\s*/, '')
        .replace(/^\d+[.)]\s*/, '')
        .replace(/^\*{1,2}([^*]+)\*{1,2}:\s*/, '$1 — ')
        .replace(/^["']|["']$/g, '')
        .trim()
    )
    .filter((t) => t.length >= 4)
    .slice(0, 2);

  const choices: SuggestedChoice[] = cleanedConcrete.map((text, idx) => {
    const risk = assessActionRisk('action', text);
    return {
      id: `choice-${idx + 1}`,
      text,
      openEnded: false,
      autoRoll: risk.requiresRoll,
      rollCategory: risk.category,
    };
  });

  const cleanOpenHint = (openEndedHint || '')
    .trim()
    .replace(/^\d+[.)]\s*/, '')
    .replace(/^(?:\*{0,2})?(?:open[- ]ended|custom|other|your own move)(?:\*{0,2})?\s*[:—-]\s*/i, '')
    .replace(/^["']|["']$/g, '')
    .trim();

  choices.push({
    id: 'choice-3-open',
    text:
      cleanOpenHint.length >= 6
        ? cleanOpenHint
        : 'Do something else — describe your own custom action or plan',
    openEnded: true,
    autoRoll: false,
    rollCategory: null,
  });

  return choices;
}

export function buildFallbackChoices(location?: string, sceneThreat?: string): SuggestedChoice[] {
  const threat = sceneThreat?.trim();
  const loc = location?.trim();
  const c1 = threat
    ? `Assess and confront the immediate danger (${threat.slice(0, 55)})`
    : 'Press forward cautiously and investigate the nearest lead';
  const c2 = loc
    ? `Look for leverage, cover, or a quieter route around ${loc.slice(0, 45)}`
    : 'Hang back, scan the surroundings, and coordinate a safer angle';
  return buildSuggestedChoices(
    [c1, c2],
    'Improvise your own move, speak in character, or use an item'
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
  now = Date.now()
): { roundState: RoundState; roundComplete: boolean } {
  const actedAccountIds = current.actedAccountIds.includes(actingAccountId)
    ? current.actedAccountIds
    : [...current.actedAccountIds, actingAccountId];

  const { roundState, roundReadyToResolve } = syncRoundQueue(
    {
      ...current,
      actedAccountIds,
    },
    onlineAccountIds,
    turnTimerSec,
    now
  );

  if (roundReadyToResolve) {
    return {
      roundState: {
        ...roundState,
        phase: 'resolving',
        activeTurnAccountId: null,
        turnStartedAt: null,
        turnDeadlineAt: null,
      },
      roundComplete: true,
    };
  }

  return {
    roundState,
    roundComplete: false,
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
      return {
        content: narrative || sanitized,
        choices: buildSuggestedChoices(concrete, openHint),
      };
    }
  }

  return {
    content: sanitized,
    choices: buildFallbackChoices(fallbackContext?.location, fallbackContext?.sceneThreat),
  };
}
