import { describe, expect, it } from 'vitest';
import type { WireMessage } from '../../types/protocol';
import { ChunkReassembler, encodeForTransport, isChunkFrame } from './chunker';

describe('transport chunker', () => {
  it('sends small messages inline without chunking', () => {
    const msg: WireMessage = {
      type: 'TYPING',
      accountId: 'a1',
      name: 'Kael',
      isTyping: true,
    };

    const frames = encodeForTransport(msg);
    expect(frames).toHaveLength(1);
    expect(isChunkFrame(frames[0])).toBe(false);

    const reassembler = new ChunkReassembler();
    expect(reassembler.accept('p1', frames[0])).toEqual(msg);
  });

  it('chunks and reassembles large SYNC_SNAPSHOT payloads out of order', () => {
    const largeEntries = Array.from({ length: 80 }, (_, idx) => ({
      id: `id-${idx}`,
      seq: idx + 1,
      kind: 'gm' as const,
      authorPeerId: 'gm',
      authorName: 'Game Master',
      content: `Turn ${idx + 1}: `.repeat(25),
      timestamp: 1_700_000_000_000 + idx,
    }));

    const snapshot: WireMessage = {
      type: 'SYNC_SNAPSHOT',
      hostPeerId: 'host-peer',
      aiRunnerPeerId: 'host-peer',
      world: {
        title: 'Ashen Frontier',
        location: 'Crossroads Tavern',
        sceneThreat: 'Storm incoming',
        setting: 'Ash Wastes',
        openingScene: 'Rain falls.',
        gmInstructions: 'Narrate clearly.',
        memoryNotes: 'Key facts.',
        gameMode: 'round_robin',
        triggerMode: 'all_acted',
        turnTimerSec: 90,
        maxTurnChars: 350,
        roomLocked: false,
      },
      participants: {},
      onlineAccountIds: ['a1'],
      roundState: {
        roundNumber: 1,
        phase: 'collecting',
        turnOrder: ['a1'],
        activeTurnAccountId: 'a1',
        actedAccountIds: [],
        turnStartedAt: 1_700_000_000_000,
        turnDeadlineAt: null,
      },
      entries: largeEntries,
      lastSeq: 80,
      aiStatus: { state: 'idle' },
    };

    const frames = encodeForTransport(snapshot);
    expect(frames.length).toBeGreaterThan(2);
    expect(frames.every((f) => isChunkFrame(f))).toBe(true);

    // Reverse arrival order to confirm order-independent reassembly
    const reassembler = new ChunkReassembler();
    const reversed = [...frames].reverse();
    let result: WireMessage | null = null;
    for (let i = 0; i < reversed.length; i += 1) {
      result = reassembler.accept('host-peer', reversed[i]);
      if (i < reversed.length - 1) {
        expect(result).toBeNull();
      }
    }

    expect(result).toEqual(snapshot);
  });
});
