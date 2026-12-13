import { describe, expect, it } from 'vitest';
import {
  advanceTurnQueue,
  assessActionRisk,
  createInitialRoundState,
  mergeContinuedProse,
  parseGmResponseWithChoices,
  roll2d6,
  sanitizeGmOutput,
  startNextRound,
  syncRoundQueue,
} from './mechanics';

describe('rpg mechanics', () => {
  it('rolls 2d6 into miss / mixed / hit / crit bands deterministically with category', () => {
    expect(roll2d6('Combat', () => 0.0)).toMatchObject({
      dice: [1, 1],
      total: 2,
      band: 'miss',
      category: 'Combat',
    });
    expect(roll2d6('Stealth', () => 0.5)).toMatchObject({
      dice: [4, 4],
      total: 8,
      band: 'mixed',
      category: 'Stealth',
    });
    expect(roll2d6('Athletics', () => 0.7)).toMatchObject({
      dice: [5, 5],
      total: 10,
      band: 'hit',
      category: 'Athletics',
    });
    expect(roll2d6('Athletics', () => 0.9)).toMatchObject({
      dice: [6, 6],
      total: 12,
      band: 'crit',
      category: 'Athletics',
    });
  });

  it('auto-detects risky actions across categories while keeping routine moves and dialogue roll-free', () => {
    expect(
      assessActionRisk('action', 'I backflip over the guards and snatch the keycard.')
    ).toMatchObject({ requiresRoll: true });

    expect(
      assessActionRisk('action', 'I try to hack the rooftop relay box.')
    ).toMatchObject({ requiresRoll: true, category: 'Breach & Tech' });

    expect(
      assessActionRisk('action', 'I intimidate the innkeeper for answers.')
    ).toMatchObject({ requiresRoll: true, category: 'Social Risk' });

    expect(
      assessActionRisk('action', 'I look around the quiet tavern and sit near the fire.')
    ).toMatchObject({ requiresRoll: false });

    // Dialogue only rolls if explicitly forced
    expect(
      assessActionRisk('dialogue', 'Drop your weapons right now!')
    ).toMatchObject({ requiresRoll: false });
    expect(
      assessActionRisk('dialogue', 'Trust me, I am the inspector.', { forceRoll: true })
    ).toMatchObject({ requiresRoll: true, category: 'Social Roll' });
  });

  it('extracts 2 concrete choices + 3rd open-ended choice and strips CHOICES block from narrative', () => {
    const raw = `The rusted alley gate groans as two hooded scouts step into the lantern light, hands resting on short blades.

CHOICES:
1. Ambush the nearest scout before he can shout an alarm
2. Slip into the drainage tunnel beneath the tavern steps
3. Open-ended: Call out to parley, toss a distraction, or try your own tactic`;

    const parsed = parseGmResponseWithChoices(raw, ['Kael', 'Mira']);
    expect(parsed.content).toBe(
      'The rusted alley gate groans as two hooded scouts step into the lantern light, hands resting on short blades.'
    );
    expect(parsed.choices).toHaveLength(3);
    expect(parsed.choices[0]).toMatchObject({
      text: 'Ambush the nearest scout before he can shout an alarm',
      openEnded: false,
      autoRoll: true,
      rollCategory: 'Combat',
    });
    expect(parsed.choices[1]).toMatchObject({
      text: 'Slip into the drainage tunnel beneath the tavern steps',
      openEnded: false,
    });
    expect(parsed.choices[2]).toMatchObject({
      text: 'Call out to parley, toss a distraction, or try your own tactic',
      openEnded: true,
    });
  });

  it('parses agentic LLM roll tags ([ROLL: 3d6 | Scavenge], [ROLL: Brutal | Combat], [SAFE]) into pure Nd6 difficulty pools', () => {
    const raw = `The vault hatch hisses open, revealing dust-covered crates and a flickering terminal.

CHOICES:
1. [ROLL: 3d6 | Scavenge] Crack open the armored medical supply locker
2. [ROLL: Brutal | Combat] Hold the hallway against the charging brute
3. [SAFE] Open-ended: Trade items with your partner or call out down the hall`;

    const parsed = parseGmResponseWithChoices(raw, ['Patrick']);
    expect(parsed.choices).toHaveLength(3);
    expect(parsed.choices[0]).toMatchObject({
      text: 'Crack open the armored medical supply locker',
      autoRoll: true,
      diceId: '3d6',
      diceCount: 3,
      rollCategory: 'Scavenge',
      llmDirected: true,
    });
    expect(parsed.choices[1]).toMatchObject({
      text: 'Hold the hallway against the charging brute',
      autoRoll: true,
      diceId: '4d6',
      diceCount: 4,
      rollCategory: 'Combat',
      llmDirected: true,
    });
    expect(parsed.choices[2].openEnded).toBe(true);
  });

  it('strips truncated CHOICES headers from prose even when cut off after 1 item', () => {
    const truncated = `The air tastes of ash and old fear while heavy footsteps creak overhead.

CHOICES:
1. Sprint for the rear alley exit immediately before the shamblers turn or the`;
    const parsed = parseGmResponseWithChoices(truncated, ['Patrick'], {
      location: 'Shuttered Pharmacy',
      sceneThreat: 'Three shamblers outside',
    });
    expect(parsed.content).not.toContain('CHOICES');
    expect(parsed.content).toContain('heavy footsteps creak overhead');
    expect(parsed.choices).toHaveLength(3);
  });

  it('falls back cleanly to 3 choices (with 3rd open-ended) when a small model omits CHOICES', () => {
    const parsed = parseGmResponseWithChoices(
      'The emergency door slams shut behind you as red sirens echo down the corridor.',
      ['Kael'],
      { location: 'USV Erebus', sceneThreat: 'Rogue AI lockdown' }
    );
    expect(parsed.content).toContain('emergency door slams shut');
    expect(parsed.choices).toHaveLength(3);
    expect(parsed.choices[0].openEnded).toBe(false);
    expect(parsed.choices[1].openEnded).toBe(false);
    expect(parsed.choices[2].openEnded).toBe(true);
  });

  it('runs a full Round-Robin cycle and rotates starting initiative on next round', () => {
    const r1 = createInitialRoundState(['acct-a', 'acct-b'], 60, 1_000);
    expect(r1.roundNumber).toBe(1);
    expect(r1.activeTurnAccountId).toBe('acct-a');
    expect(r1.turnDeadlineAt).toBe(61_000);

    const step1 = advanceTurnQueue(r1, 'acct-a', ['acct-a', 'acct-b'], 60, 10_000);
    expect(step1.roundComplete).toBe(false);
    expect(step1.roundState.activeTurnAccountId).toBe('acct-b');

    const step2 = advanceTurnQueue(step1.roundState, 'acct-b', ['acct-a', 'acct-b'], 60, 20_000);
    expect(step2.roundComplete).toBe(true);
    expect(step2.roundState.phase).toBe('resolving');

    const r2 = startNextRound(step2.roundState, ['acct-a', 'acct-b'], 60, 30_000);
    expect(r2.roundNumber).toBe(2);
    expect(r2.turnOrder).toEqual(['acct-b', 'acct-a']);
    expect(r2.activeTurnAccountId).toBe('acct-b');
  });

  it('appends late-joining players and resolves cleanly if the remaining player disconnects', () => {
    const r1 = createInitialRoundState(['acct-a', 'acct-b'], 0, 1_000);
    const joined = syncRoundQueue(r1, ['acct-a', 'acct-b', 'acct-c'], 0, 2_000);
    expect(joined.roundState.turnOrder).toEqual(['acct-a', 'acct-b', 'acct-c']);

    const afterA = advanceTurnQueue(joined.roundState, 'acct-a', ['acct-a', 'acct-b', 'acct-c'], 0, 3_000);
    const afterLeave = syncRoundQueue(afterA.roundState, ['acct-a'], 0, 4_000);
    expect(afterLeave.roundReadyToResolve).toBe(true);
  });

  it('pauses the round instead of firing GM when every online player times out AFK', () => {
    const r1 = createInitialRoundState(['acct-a', 'acct-b'], 60, 1_000);
    const t1 = advanceTurnQueue(r1, 'acct-a', ['acct-a', 'acct-b'], 60, 61_000, {
      isTimeout: true,
    });
    expect(t1.roundComplete).toBe(false);
    expect(t1.pausedForAfk).toBe(false);

    const t2 = advanceTurnQueue(t1.roundState, 'acct-b', ['acct-a', 'acct-b'], 60, 121_000, {
      isTimeout: true,
    });
    expect(t2.roundComplete).toBe(false);
    expect(t2.pausedForAfk).toBe(true);
    expect(t2.roundState.phase).toBe('collecting');
    expect(t2.roundState.turnDeadlineAt).toBeNull();
    expect(t2.roundState.pausedReason).toBeTruthy();

    // If at least one player acted before the second timed out, the round STILL resolves normally
    const humanFirst = advanceTurnQueue(r1, 'acct-a', ['acct-a', 'acct-b'], 60, 10_000, {
      isTimeout: false,
    });
    const secondTimeout = advanceTurnQueue(
      humanFirst.roundState,
      'acct-b',
      ['acct-a', 'acct-b'],
      60,
      70_000,
      { isTimeout: true }
    );
    expect(secondTimeout.pausedForAfk).toBe(false);
    expect(secondTimeout.roundComplete).toBe(true);
    expect(secondTimeout.roundState.phase).toBe('resolving');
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

  it('extracts CHOICES before a trailing DIRECTOR block while keeping DIRECTOR intact for stripping', () => {
    const raw = `The lighthouse gallery groans as the void-leech coils around the iron support beams.

CHOICES:
1. [ROLL: 3d6 | Combat] Jam the humming counterweight rod into the creature's maw
2. [ROLL: 2d6 | Stealth] Snatch the keeper's log and slide through the broken door
3. [SAFE] Open-ended: Signal your teammate or use your gear

DIRECTOR:
PHASE: ambush
PROGRESS: +1`;

    const parsed = parseGmResponseWithChoices(raw, ['Patrick']);
    expect(parsed.hasModelChoices).toBe(true);
    expect(parsed.choices).toHaveLength(3);
    expect(parsed.choices[0]).toMatchObject({
      diceId: '3d6',
      rollCategory: 'Combat',
      autoRoll: true,
    });
    expect(parsed.content).toContain('lighthouse gallery groans');
    expect(parsed.content).not.toContain('CHOICES:');
    expect(parsed.content).toContain('DIRECTOR:');
    expect(parsed.content).toContain('PHASE: ambush');
  });

  it('stitches Continue GM fragments in place and strips overlapping repeated phrases', () => {
    const existing =
      'You slide across the wet tiles. The void-leech recoils slightly as your';
    const continuation =
      'The void-leech recoils slightly as your tide-gauge dagger clicks frantically against the glass.';

    const merged = mergeContinuedProse(existing, continuation);
    expect(merged).toBe(
      'You slide across the wet tiles. The void-leech recoils slightly as your tide-gauge dagger clicks frantically against the glass.'
    );

    const paragraphMerged = mergeContinuedProse(
      'The storm shutters slam shut.',
      'A lantern flickers to life at the top of the stairs.'
    );
    expect(paragraphMerged).toBe(
      'The storm shutters slam shut.\n\nA lantern flickers to life at the top of the stairs.'
    );
  });
});
