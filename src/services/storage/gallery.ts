import type { RoomRecord, StoryEntry } from '../../types/rpg';

export interface AdventureSlide {
  id: string;
  src: string;
  campaignTitle: string;
  caption?: string;
  timestamp: number;
}

/**
 * Collects unique generated scene illustrations across all saved campaigns
 * plus the active room, newest first, for the Ken Burns adventure showcase backdrop.
 */
export function collectAdventureGallery(
  savedRooms: Record<string, RoomRecord>,
  activeEntries: StoryEntry[] = [],
  activeTitle = ''
): AdventureSlide[] {
  const seen = new Set<string>();
  const slides: AdventureSlide[] = [];

  const pushEntry = (entry: StoryEntry, campaignTitle: string) => {
    const src = entry.imageDataUrl;
    if (!src || src.startsWith('idb://') || seen.has(src)) return;
    seen.add(src);
    slides.push({
      id: entry.id,
      src,
      campaignTitle: campaignTitle || 'Adventure',
      caption: entry.imagePrompt?.trim() || undefined,
      timestamp: entry.timestamp || 0,
    });
  };

  // Active room images first (newest first)
  for (let i = activeEntries.length - 1; i >= 0; i -= 1) {
    pushEntry(activeEntries[i], activeTitle);
  }

  // Then all saved rooms sorted by most recently updated
  const rooms = Object.values(savedRooms).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  for (const room of rooms) {
    const title = room.world?.title || room.roomId;
    const list = room.entries || [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      pushEntry(list[i], title);
    }
  }

  return slides.slice(0, 24);
}
