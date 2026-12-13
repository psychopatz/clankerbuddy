import { describe, expect, it } from 'vitest';
import type { RoomRecord } from '../../types/rpg';
import { normalizeWorldConfig } from './localStore';
import {
  clearAllMediaDb,
  dehydrateRoomMediaForStorage,
  hydrateRoomMediaFromStorage,
  isMediaRef,
} from './mediaDb';
import { exportChronicleToHtml, exportChronicleToMarkdown } from './storyExport';

describe('IndexedDB Media Offloading & Story Book Exports', () => {
  it('dehydrates heavy base64 images into lightweight idb:// refs and hydrates them back cleanly', async () => {
    await clearAllMediaDb();
    const world = normalizeWorldConfig({
      title: 'Ashen Spire',
      location: 'Storm Courtyard',
      sceneThreat: 'Sentinel gargoyles',
    });
    const fakeImg1 = 'data:image/webp;base64,' + 'A'.repeat(240);
    const fakeImg2 = 'data:image/webp;base64,' + 'B'.repeat(240);
    if (world.campaignMap) {
      world.campaignMap.nodes[0].imageDataUrl = fakeImg1;
    }

    const room: RoomRecord = {
      roomId: 'ashen-spire-1111',
      role: 'host',
      createdAt: 1000,
      updatedAt: 2000,
      world,
      participants: {},
      entries: [
        {
          id: 'e1',
          seq: 1,
          kind: 'gm',
          authorPeerId: 'gm',
          authorName: 'Game Master',
          content: 'Thunder splits the spire.',
          timestamp: 1500,
          imageDataUrl: fakeImg2,
        },
      ],
      lastSeq: 1,
    };

    const dehydrated = dehydrateRoomMediaForStorage(room);
    expect(isMediaRef(dehydrated.entries[0].imageDataUrl)).toBe(true);
    expect(isMediaRef(dehydrated.world.campaignMap?.nodes[0].imageDataUrl)).toBe(true);
    expect(JSON.stringify(dehydrated).length).toBeLessThan(JSON.stringify(room).length);

    const hydrated = await hydrateRoomMediaFromStorage(dehydrated);
    expect(hydrated.entries[0].imageDataUrl).toBe(fakeImg2);
    expect(hydrated.world.campaignMap?.nodes[0].imageDataUrl).toBe(fakeImg1);
  });

  it('exports clean Markdown and self-contained illustrated HTML Story Books excluding OOC chat', () => {
    const world = normalizeWorldConfig({
      title: 'The Receding Tide',
      setting: 'Coastal lighthouse under siege.',
      location: 'Blackrock Gallery',
    });
    const entries = [
      {
        id: 'e1',
        seq: 1,
        kind: 'gm' as const,
        authorPeerId: 'gm',
        authorName: 'Game Master',
        content: 'Salt spray lashes the broken lantern glass.',
        timestamp: 1000,
        roundNumber: 1,
        imageDataUrl: 'data:image/webp;base64,ABC',
      },
      {
        id: 'e2',
        seq: 2,
        kind: 'ooc' as const,
        authorPeerId: 'p1',
        authorName: 'Pats',
        content: 'brb grabbing coffee',
        timestamp: 1100,
      },
      {
        id: 'e3',
        seq: 3,
        kind: 'action' as const,
        authorPeerId: 'p1',
        authorName: 'Pats',
        content: 'I brace the bulkhead door with the iron rod.',
        timestamp: 1200,
        roundNumber: 1,
        roll: {
          dice: [5, 6],
          total: 11,
          band: 'hit' as const,
          label: 'Strong Hit',
          diceId: '2d6' as const,
        },
      },
    ];

    const md = exportChronicleToMarkdown({ world, participants: {}, entries });
    expect(md).toContain('# The Receding Tide');
    expect(md).toContain('Strong Hit');
    expect(md).not.toContain('brb grabbing coffee');

    const html = exportChronicleToHtml({ world, participants: {}, entries });
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('data:image/webp;base64,ABC');
    expect(html).toContain('band-hit');
    expect(html).not.toContain('brb grabbing coffee');
  });
});
