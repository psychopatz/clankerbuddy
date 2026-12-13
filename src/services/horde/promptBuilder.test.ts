import { describe, expect, it } from 'vitest';
import { buildRpgPrompt } from './promptBuilder';
import type { CharacterProfile, StoryEntry, WorldConfig } from '../../types/rpg';

const sampleWorld: WorldConfig = {
  title: 'Neon Debt',
  setting: 'New Manila Sprawl, 2089.',
  openingScene: 'Rain falls on Helix Tower.',
  gmInstructions: 'Be concise and reactive.',
  memoryNotes: '- Target: Courier drive in Sub-level 3.',
  triggerMode: 'both_acted',
};

const participants: CharacterProfile[] = [
  { peerId: 'p1', name: 'Kael', persona: 'Deck runner', role: 'host', color: '#38bdf8' },
  { peerId: 'p2', name: 'Mira', persona: 'Street medic', role: 'guest', color: '#a78bfa' },
];

describe('buildRpgPrompt', () => {
  it('excludes OOC banter and includes in-character turns and player stop sequences', () => {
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
        authorName: 'Kael',
        content: 'brb grabbing water lol',
        timestamp: 2,
      },
      {
        id: '3',
        seq: 3,
        kind: 'action',
        authorPeerId: 'p1',
        authorName: 'Kael',
        content: 'jacks into the junction panel.',
        timestamp: 3,
      },
      {
        id: '4',
        seq: 4,
        kind: 'dialogue',
        authorPeerId: 'p2',
        authorName: 'Mira',
        content: 'Keep it quiet, two guards just walked past.',
        timestamp: 4,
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

    expect(built.prompt).toContain('New Manila Sprawl, 2089.');
    expect(built.prompt).toContain('Target: Courier drive in Sub-level 3.');
    expect(built.prompt).toContain('Kael: jacks into the junction panel.');
    expect(built.prompt).toContain('Mira says: "Keep it quiet, two guards just walked past."');
    expect(built.prompt).not.toContain('brb grabbing water lol');
    expect(built.stopSequences).toContain('\nKael:');
    expect(built.stopSequences).toContain('\nMira:');
    expect(built.includedEntries).toBe(3);
  });

  it('truncates oldest turns when context budget is tight', () => {
    const entries: StoryEntry[] = Array.from({ length: 40 }, (_, i) => ({
      id: `${i}`,
      seq: i + 1,
      kind: 'action',
      authorPeerId: 'p1',
      authorName: 'Kael',
      content: `Turn ${i + 1} ` + 'x'.repeat(180),
      timestamp: i,
    }));

    const built = buildRpgPrompt({
      world: sampleWorld,
      participants,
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
