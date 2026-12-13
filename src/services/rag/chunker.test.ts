import { describe, expect, it } from 'vitest';
import type { CharacterProfile, StoryEntry } from '../../types/rpg';
import {
  buildStoryBeats,
  cosineSimilarity,
  fuseHybridRankings,
  rankBeatsByBm25,
  splitRecentAndArchive,
} from './chunker';

const participants: CharacterProfile[] = [
  {
    accountId: 'a1',
    peerId: 'p1',
    handle: 'patz',
    name: 'Kael',
    persona: 'Scout',
    role: 'host',
    color: '#38bdf8',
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

describe('RAG chunker & hybrid fusion', () => {
  it('splits older entries into archive and keeps recent window verbatim without OOC', () => {
    const entries: StoryEntry[] = Array.from({ length: 14 }, (_, i) => ({
      id: `e-${i + 1}`,
      seq: i + 1,
      kind: i === 2 ? 'ooc' : i % 2 === 0 ? 'action' : 'gm',
      authorPeerId: i % 2 === 0 ? 'p1' : 'gm',
      authorAccountId: i % 2 === 0 ? 'a1' : undefined,
      authorName: i % 2 === 0 ? 'Kael' : 'Game Master',
      content: `Entry ${i + 1}`,
      timestamp: i + 1,
      roundNumber: Math.floor(i / 2) + 1,
    }));

    const { archiveEntries, recentEntries } = splitRecentAndArchive(entries, 6);
    expect(recentEntries).toHaveLength(6);
    expect(archiveEntries).toHaveLength(7); // 14 - 1 OOC - 6 recent
    expect(archiveEntries.some((e) => e.kind === 'ooc')).toBe(false);
  });

  it('groups archived turns into beats and retrieves relevant older lore via hybrid BM25 + dense RRF', () => {
    const archive: StoryEntry[] = [
      {
        id: '1',
        seq: 1,
        kind: 'gm',
        authorPeerId: 'gm',
        authorName: 'Game Master',
        content: 'Old blacksmith Borin hands you a silver skeleton key marked with a raven crest.',
        timestamp: 1,
        roundNumber: 1,
      },
      {
        id: '2',
        seq: 2,
        kind: 'gm',
        authorPeerId: 'gm',
        authorName: 'Game Master',
        content: 'You buy dry rations and fresh bandages at the muddy market square.',
        timestamp: 2,
        roundNumber: 2,
      },
      {
        id: '3',
        seq: 3,
        kind: 'gm',
        authorPeerId: 'gm',
        authorName: 'Game Master',
        content: 'A stray dog barks at a cart wheel rolling down the hill.',
        timestamp: 3,
        roundNumber: 3,
      },
    ];

    const beats = buildStoryBeats(archive, participants);
    expect(beats).toHaveLength(3);

    const bm25 = rankBeatsByBm25('raven crest locked iron door skeleton key', beats);
    expect(bm25[0].beat.roundNumber).toBe(1);

    // Simulate dense vector ranking agreeing with beat 1 and also surfacing beat 2 conceptually
    const dense = [
      { beat: beats[0], score: 0.82 },
      { beat: beats[1], score: 0.41 },
      { beat: beats[2], score: 0.05 },
    ];

    const recalled = fuseHybridRankings({
      beats,
      denseRanking: dense,
      bm25Ranking: bm25,
      topK: 2,
    });

    expect(recalled).toHaveLength(2);
    expect(recalled[0].roundNumber).toBe(1);
    expect(recalled[1].roundNumber).toBe(2);
  });

  it('computes accurate cosine similarity', () => {
    const a = new Float32Array([1, 0, 0]);
    const b = new Float32Array([1, 0, 0]);
    const c = new Float32Array([0, 1, 0]);
    expect(cosineSimilarity(a, b)).toBeCloseTo(1);
    expect(cosineSimilarity(a, c)).toBeCloseTo(0);
  });
});
