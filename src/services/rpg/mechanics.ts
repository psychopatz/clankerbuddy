import type { DiceRoll, RollBand, RoundState } from '../../types/rpg';

export function roll2d6(rng: () => number = Math.random): DiceRoll {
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
  };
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

/**
 * Reconciles the Round-Robin turn queue whenever players join, leave, or reconnect.
 * - Keeps existing order for seated players.
 * - Appends newly online players to the back of the current round queue.
 * - Ensures activeTurnAccountId points to the first online player who hasn't acted yet.
 */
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

/**
 * Marks the acting player as done for this round and advances to the next player,
 * or flags `roundComplete: true` once every online player in the queue has acted/passed.
 */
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

/**
 * Begins the next Round-Robin round and rotates the starting player by 1 slot
 * so no single player always acts first.
 */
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

  // Rotate starting player by 1 for fair Round-Robin initiative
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

/**
 * Cleans common small-model hallucinations/artifacts before committing GM narration:
 * - Strips leading `GM:` / `Game Master:` labels
 * - Removes parenthetical meta notes like `(Note: This is a starting point...)`
 * - Cuts off accidental hijacked player dialogue lines (`\nKael:`, `\nMira says:`)
 */
export function sanitizeGmOutput(rawText: string, participantNames: string[]): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  let text = trimmed.replace(/^(?:\*{0,2}(?:GM|Game Master|Narrator)\*{0,2}\s*:\s*)+/i, '');

  // Truncate if the model began writing on behalf of a player character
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

  // Strip obvious OOC/meta paragraphs emitted by small instruct models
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
