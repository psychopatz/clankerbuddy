import { describe, expect, it } from 'vitest';
import type { CharacterProfile, RoundState, StoryEntry, WorldConfig } from '../../types/rpg';
import { buildRpgPrompt } from './promptBuilder';

const sampleWorld: WorldConfig = {
  title: 'Neon Debt',
  location: 'Helix Tower Loading Bay',
  sceneThreat: 'Two armed guards patrolling; drone sweep in 2 minutes',
  setting: 'New Manila Sprawl, 2089.',
  openingScene: 'Rain falls on Helix Tower.',
  gmInstructions: 'Be concise and reactive.',
  memoryNotes: '- Target: Courier drive in Sub-level 3.',
  gameMode: 'round_robin',
  triggerMode: 'all_acted',
  turnTimerSec: 90,
  maxTurnChars: 350,
  roomLocked: false,
};

const participants: CharacterProfile[] = [
  {
    accountId: 'a1',
    peerId: 'p1',
    handle: 'psychopatz',
    name: 'Kael',
    persona: 'Deck runner',
    role: 'host',
    color: '#38bdf8',
    hp: 6,
    maxHp: 6,
    energy: 4,
    maxEnergy: 4,
    condition: 'Healthy',
    inventory: ['Deck', 'Lockpick'],
    gear: [],
    abilities: [],
  },
  {
    accountId: 'a2',
    peerId: 'p2',
    handle: 'alex',
    name: 'Mira',
    persona: 'Street medic',
    role: 'guest',
    color: '#a78bfa',
    hp: 4,
    maxHp: 6,
    energy: 3,
    maxEnergy: 4,
    condition: 'Bruised',
    inventory: ['Medkit'],
    gear: [],
    abilities: [],
  },
  {
    accountId: 'a3',
    peerId: 'p3',
    handle: 'sam',
    name: 'Kael',
    persona: 'Heavy gunner',
    role: 'guest',
    color: '#34d399',
    hp: 6,
    maxHp: 6,
    energy: 4,
    maxEnergy: 4,
    condition: 'Healthy',
    inventory: [],
    gear: [],
    abilities: [],
  },
];

const roundState: RoundState = {
  roundNumber: 2,
  phase: 'resolving',
  turnOrder: ['a1', 'a2', 'a3'],
  activeTurnAccountId: null,
  actedAccountIds: ['a1', 'a2', 'a3'],
  turnStartedAt: null,
  turnDeadlineAt: null,
};

describe('buildRpgPrompt', () => {
  it('fences player intents, injects 2d6 rolls & party state, disambiguates duplicate names, and excludes OOC', () => {
    const entries: StoryEntry[] = [
      {
        id: '1',
        seq: 1,
        kind: 'gm',
        authorPeerId: 'gm',
        authorName: 'Game Master',
        content: 'The loading bay door slides open.',
        timestamp: 1,
      },
      {
        id: '2',
        seq: 2,
        kind: 'ooc',
        authorPeerId: 'p1',
        authorAccountId: 'a1',
        authorHandle: 'psychopatz',
        authorName: 'Kael',
        content: 'brb grabbing water lol',
        timestamp: 2,
      },
      {
        id: '3',
        seq: 3,
        kind: 'risky_action',
        authorPeerId: 'p1',
        authorAccountId: 'a1',
        authorHandle: 'psychopatz',
        authorName: 'Kael',
        content: 'jacks into the junction panel to kill the cameras.',
        timestamp: 3,
        roll: {
          dice: [2, 3],
          total: 5,
          band: 'miss',
          label: 'Miss — fails or backfires',
        },
      },
      {
        id: '4',
        seq: 4,
        kind: 'dialogue',
        authorPeerId: 'p2',
        authorAccountId: 'a2',
        authorHandle: 'alex',
        authorName: 'Mira',
        content: 'Keep it quiet, two guards just walked past.',
        timestamp: 4,
      },
      {
        id: '5',
        seq: 5,
        kind: 'pass',
        authorPeerId: 'p3',
        authorAccountId: 'a3',
        authorHandle: 'sam',
        authorName: 'Kael',
        content: 'Passed turn',
        timestamp: 5,
      },
    ];

    const built = buildRpgPrompt({
      world: sampleWorld,
      participants,
      entries,
      roundState,
      mode: 'respond',
      maxContextLength: 4096,
      maxLength: 260,
    });

    expect(built.prompt).toContain('Party roster (3 human players):');
    expect(built.prompt).toContain('Location: Helix Tower Loading Bay');
    expect(built.prompt).toContain('HP 4/6 | Charge 3/4 | Bruised | Items: Medkit');
    expect(built.prompt).toContain('2d6 Roll: 5 (2+3) = MISS');
    expect(built.prompt).toContain('Kael (@psychopatz)');
    expect(built.prompt).toContain('[Speech by Mira]: "Keep it quiet, two guards just walked past."');
    expect(built.prompt).toContain('[Kael (@sam) holds position and watches cautiously]');
    expect(built.prompt).toContain('Resolve Round 2 in 2 concise, vivid in-world paragraphs');
    expect(built.prompt).toContain('React to all active players (Kael (@psychopatz), Mira, Kael (@sam))');
    expect(built.prompt).not.toContain('brb grabbing water lol');
    expect(built.includedEntries).toBe(4);

    // Structured messages for OpenAI-compatible /chat/completions
    expect(built.messages[0].role).toBe('system');
    expect(built.messages[1]).toEqual({
      role: 'assistant',
      content: 'The loading bay door slides open.',
    });
    expect(built.messages[2].role).toBe('user');
    expect(built.messages[2].content).toContain('2d6 Roll: 5 (2+3) = MISS');
  });

  it('truncates oldest turns when context budget is tight', () => {
    const entries: StoryEntry[] = Array.from({ length: 40 }, (_, i) => ({
      id: `${i}`,
      seq: i + 1,
      kind: 'action',
      authorPeerId: 'p1',
      authorAccountId: 'a1',
      authorHandle: 'psychopatz',
      authorName: 'Kael',
      content: `Turn ${i + 1} ` + 'x'.repeat(180),
      timestamp: i,
    }));

    const built = buildRpgPrompt({
      world: { ...sampleWorld, gameMode: 'freeform' },
      participants: [participants[0]],
      entries,
      mode: 'continue',
      maxContextLength: 1024,
      maxLength: 200,
    });

    expect(built.includedEntries).toBeLessThan(entries.length);
    expect(built.prompt).toContain('Turn 40');
    expect(built.prompt).not.toContain('Turn 1 ');
  });
});
