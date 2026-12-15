import { describe, expect, it } from 'vitest';
import type { RoundState, WorldConfig } from '../types/rpg';
import { buildDynamicDocumentTitle } from './pageTitle';

const sampleWorld: WorldConfig = {
  title: 'Globe of Dust',
  location: 'Sunken Reactor — Abandoned Metropolis',
  sceneThreat: 'Storm incoming',
  setting: 'Wasteland',
  openingScene: 'Dust swirls.',
  gmInstructions: 'Narrate.',
  memoryNotes: '',
  gameMode: 'adventure',
  triggerMode: 'all_acted',
  turnTimerSec: 90,
  maxTurnChars: 350,
  roomLocked: false,
  dicePreset: '2d6',
};

const sampleRound: RoundState = {
  roundNumber: 4,
  phase: 'collecting',
  turnOrder: ['a1', 'a2'],
  activeTurnAccountId: 'a1',
  actedAccountIds: [],
  turnStartedAt: 1,
  turnDeadlineAt: null,
};

describe('buildDynamicDocumentTitle', () => {
  it('shows profile prompt, lobby default, active GM status, turn alert, and scene location', () => {
    expect(
      buildDynamicDocumentTitle({
        hasAccount: false,
        roomId: null,
        world: null,
        roundState: sampleRound,
        activeAccountId: null,
        aiStatus: { state: 'idle' },
        imageStatus: { state: 'idle' },
      })
    ).toBe('Choose Profile — ClankersRealm');

    expect(
      buildDynamicDocumentTitle({
        hasAccount: true,
        roomId: 'room-1',
        world: sampleWorld,
        roundState: sampleRound,
        activeAccountId: 'a1',
        aiStatus: { state: 'generating' },
        imageStatus: { state: 'idle' },
      })
    ).toContain('GM Writing');

    expect(
      buildDynamicDocumentTitle({
        hasAccount: true,
        roomId: 'room-1',
        world: sampleWorld,
        roundState: sampleRound,
        activeAccountId: 'a1',
        aiStatus: { state: 'idle' },
        imageStatus: { state: 'idle' },
      })
    ).toContain('Sunken Reactor');

    expect(
      buildDynamicDocumentTitle({
        hasAccount: true,
        roomId: 'room-1',
        world: sampleWorld,
        roundState: sampleRound,
        activeAccountId: 'a2',
        aiStatus: { state: 'idle' },
        imageStatus: { state: 'idle' },
      })
    ).toContain('Globe of Dust — ClankersRealm');
  });
});
