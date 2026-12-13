import { describe, expect, it } from 'vitest';
import type { CharacterProfile, StoryEntry, WorldConfig } from '../../types/rpg';
import { buildRpgPrompt } from './promptBuilder';

const sampleWorld: WorldConfig = {
  title: 'Neon Debt',
  setting: 'New Manila Sprawl, 2089.',
  openingScene: 'Rain falls on Helix Tower.',
  gmInstructions: 'Be concise and reactive.',
  memoryNotes: '- Target: Courier drive in Sub-level 3.',
  triggerMode: 'all_acted',
};

const participants: CharacterProfile[] = [
  {
    peerId: 'p1',
    accountId: 'a1',
    handle: 'psychopatz',
    name: 'Kael',
    persona: 'Deck runner',
    role: 'host',
    color: '#38bdf8',
  },
  {
    peerId: 'p2',
    accountId: 'a2',
    handle: 'alex',
    name: 'Mira',
    persona: 'Street medic',
    role: 'guest',
    color: '#a78bfa',
  },
  {
    peerId: 'p3',
    accountId: 'a3',
    handle: 'sam',
    name: 'Kael',
    persona: 'Heavy gunner',
    role: 'guest',
    color: '#34d399',
  },
];

describe('buildRpgPrompt', () => {
  it('supports 3+ players, disambiguates duplicate names by handle, excludes OOC, and builds OpenAI chat messages', () => {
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
        kind: 'action',
        authorPeerId: 'p1',
        authorAccountId: 'a1',
        authorHandle: 'psychopatz',
        authorName: 'Kael',
        content: 'jacks into the junction panel.',
        timestamp: 3,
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
        kind: 'action',
        authorPeerId: 'p3',
        authorAccountId: 'a3',
        authorHandle: 'sam',
        authorName: 'Kael',
        content: 'covers the rear staircase.',
        timestamp: 5,
      },
    ];

    const built = buildRpgPrompt({
      world: sampleWorld,
      participants,
      entries,
      mode: 'respond',
      maxContextLength: 4096,
      maxLength: 260,
    });

    expect(built.prompt).toContain('PARTY (3 HUMAN PLAYERS)');
    expect(built.prompt).toContain('Kael (@psychopatz): jacks into the junction panel.');
    expect(built.prompt).toContain('Mira says: "Keep it quiet, two guards just walked past."');
    expect(built.prompt).toContain('Kael (@sam): covers the rear staircase.');
    expect(built.prompt).not.toContain('brb grabbing water lol');
    expect(built.includedEntries).toBe(4);

    // Structured messages for OpenAI-compatible /chat/completions
    expect(built.messages[0].role).toBe('system');
    expect(built.messages[1]).toEqual({
      role: 'assistant',
      content: 'The loading bay door slides open.',
    });
    expect(built.messages[2].role).toBe('user');
    expect(built.messages[2].content).toContain('Kael (@psychopatz): jacks into the junction panel.');
    expect(built.messages[2].content).toContain('Kael (@sam): covers the rear staircase.');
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
      world: sampleWorld,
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
