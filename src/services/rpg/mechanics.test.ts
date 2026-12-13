import { describe, expect, it } from 'vitest';
import {
  advanceTurnQueue,
  createInitialRoundState,
  roll2d6,
  sanitizeGmOutput,
  startNextRound,
  syncRoundQueue,
} from './mechanics';

describe('rpg mechanics', () => {
  it('rolls 2d6 into miss / mixed / hit bands deterministically', () => {
    // 0.0 -> 1+1 = 2 (miss)
    expect(roll2d6(() => 0.0)).toMatchObject({ dice: [1, 1], total: 2, band: 'miss' });
    // 0.5 -> 4+4 = 8 (mixed)
    expect(roll2d6(() => 0.5)).toMatchObject({ dice: [4, 4], total: 8, band: 'mixed' });
    // 0.9 -> 6+6 = 12 (hit)
    expect(roll2d6(() => 0.9)).toMatchObject({ dice: [6, 6], total: 12, band: 'hit' });
  });

  it('runs a full Round-Robin cycle and rotates starting initiative on next round', () => {
    const r1 = createInitialRoundState(['acct-a', 'acct-b'], 60, 1_000);
    expect(r1.roundNumber).toBe(1);
    expect(r1.activeTurnAccountId).toBe('acct-a');
    expect(r1.turnDeadlineAt).toBe(61_000);

    // Player A submits -> Player B becomes active
    const step1 = advanceTurnQueue(r1, 'acct-a', ['acct-a', 'acct-b'], 60, 10_000);
    expect(step1.roundComplete).toBe(false);
    expect(step1.roundState.activeTurnAccountId).toBe('acct-b');
    expect(step1.roundState.actedAccountIds).toEqual(['acct-a']);
    expect(step1.roundState.turnDeadlineAt).toBe(70_000);

    // Player B submits -> round completes and enters resolving phase
    const step2 = advanceTurnQueue(step1.roundState, 'acct-b', ['acct-a', 'acct-b'], 60, 20_000);
    expect(step2.roundComplete).toBe(true);
    expect(step2.roundState.phase).toBe('resolving');
    expect(step2.roundState.activeTurnAccountId).toBeNull();

    // Next round rotates initiative so Player B goes first in Round 2
    const r2 = startNextRound(step2.roundState, ['acct-a', 'acct-b'], 60, 30_000);
    expect(r2.roundNumber).toBe(2);
    expect(r2.phase).toBe('collecting');
    expect(r2.turnOrder).toEqual(['acct-b', 'acct-a']);
    expect(r2.activeTurnAccountId).toBe('acct-b');
  });

  it('appends late-joining players and resolves cleanly if the remaining player disconnects', () => {
    const r1 = createInitialRoundState(['acct-a', 'acct-b'], 0, 1_000);
    const joined = syncRoundQueue(r1, ['acct-a', 'acct-b', 'acct-c'], 0, 2_000);
    expect(joined.roundState.turnOrder).toEqual(['acct-a', 'acct-b', 'acct-c']);
    expect(joined.roundState.activeTurnAccountId).toBe('acct-a');

    // A acts, then B & C disconnect -> round is ready to resolve
    const afterA = advanceTurnQueue(joined.roundState, 'acct-a', ['acct-a', 'acct-b', 'acct-c'], 0, 3_000);
    const afterLeave = syncRoundQueue(afterA.roundState, ['acct-a'], 0, 4_000);
    expect(afterLeave.roundReadyToResolve).toBe(true);
  });

  it('sanitizes GM prefixes, small-model meta notes, and hijacked player dialogue', () => {
    const raw = `GM: (Note: This is a starting point for our game.)

Let's begin this interactive story. I'll be the Game Master.

Rain drums against the tavern shutters as the innkeeper slides a brass key across the bar.

Kael: I grab the key and kick the door open.`;

    const cleaned = sanitizeGmOutput(raw, ['Kael', 'Mira']);
    expect(cleaned).toBe(
      'Rain drums against the tavern shutters as the innkeeper slides a brass key across the bar.'
    );
  });
});
