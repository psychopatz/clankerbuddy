import { describe, expect, it } from 'vitest';
import type { RoomRecord, StoryEntry } from '../../types/rpg';
import { collectAdventureGallery } from './gallery';

describe('collectAdventureGallery', () => {
  it('collects unique generated scene illustrations across active & saved rooms, newest first', () => {
    const activeEntries: StoryEntry[] = [
      {
        id: 'e1',
        seq: 1,
        kind: 'gm',
        authorPeerId: 'gm',
        authorName: 'GM',
        content: 'Scene 1',
        timestamp: 100,
        imageDataUrl: 'data:image/webp;base64,ACTIVE1',
        imagePrompt: 'Storm pier',
      },
    ];

    const savedRooms: Record<string, RoomRecord> = {
      'room-old': {
        roomId: 'room-old',
        role: 'host',
        createdAt: 10,
        updatedAt: 50,
        world: {
          title: 'Ashen Frontier',
          setting: '',
          openingScene: '',
          gmInstructions: '',
          memoryNotes: '',
          gameMode: 'round_robin',
          triggerMode: 'all_acted',
          turnTimerSec: 90,
          maxTurnChars: 350,
          roomLocked: false,
          location: '',
          sceneThreat: '',
        },
        participants: {},
        entries: [
          {
            id: 's1',
            seq: 1,
            kind: 'gm',
            authorPeerId: 'gm',
            authorName: 'GM',
            content: 'Tavern',
            timestamp: 20,
            imageDataUrl: 'data:image/webp;base64,SAVED1',
          },
          {
            id: 's2-dup',
            seq: 2,
            kind: 'gm',
            authorPeerId: 'gm',
            authorName: 'GM',
            content: 'Dup',
            timestamp: 30,
            imageDataUrl: 'data:image/webp;base64,ACTIVE1',
          },
        ],
        lastSeq: 2,
      },
    };

    const slides = collectAdventureGallery(savedRooms, activeEntries, 'Neon Debt');
    expect(slides).toHaveLength(2);
    expect(slides[0]).toMatchObject({
      src: 'data:image/webp;base64,ACTIVE1',
      campaignTitle: 'Neon Debt',
    });
    expect(slides[1]).toMatchObject({
      src: 'data:image/webp;base64,SAVED1',
      campaignTitle: 'Ashen Frontier',
    });
  });
});
