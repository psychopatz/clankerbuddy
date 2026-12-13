import { DEFAULT_HORDE_SETTINGS, PLAYER_COLORS } from '../../data/presets';
import type { HordeSettings, LocalUserProfile, RoomRecord } from '../../types/rpg';

const PREFIX = 'clankerbuddy:v1';
const KEYS = {
  profile: `${PREFIX}:profile`,
  horde: `${PREFIX}:horde`,
  rooms: `${PREFIX}:rooms`,
} as const;

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function loadLocalProfile(): LocalUserProfile {
  const fallback: LocalUserProfile = {
    name: 'Wanderer',
    persona: 'Resourceful traveler carrying more questions than answers.',
    color: PLAYER_COLORS[0],
  };

  if (!hasLocalStorage()) return fallback;
  try {
    const raw = window.localStorage.getItem(KEYS.profile);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LocalUserProfile>;
    return {
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : fallback.name,
      persona: typeof parsed.persona === 'string' ? parsed.persona : fallback.persona,
      color: typeof parsed.color === 'string' && parsed.color ? parsed.color : fallback.color,
    };
  } catch {
    return fallback;
  }
}

export function saveLocalProfile(profile: LocalUserProfile): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.profile, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadHordeSettings(): HordeSettings {
  if (!hasLocalStorage()) return { ...DEFAULT_HORDE_SETTINGS };
  try {
    const raw = window.localStorage.getItem(KEYS.horde);
    if (!raw) return { ...DEFAULT_HORDE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<HordeSettings>;
    return {
      ...DEFAULT_HORDE_SETTINGS,
      ...parsed,
      models: Array.isArray(parsed.models) ? parsed.models : DEFAULT_HORDE_SETTINGS.models,
    };
  } catch {
    return { ...DEFAULT_HORDE_SETTINGS };
  }
}

export function saveHordeSettings(settings: HordeSettings): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.horde, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadRoomsMap(): Record<string, RoomRecord> {
  if (!hasLocalStorage()) return {};
  try {
    const raw = window.localStorage.getItem(KEYS.rooms);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, RoomRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveRoomRecord(record: RoomRecord): boolean {
  if (!hasLocalStorage()) return false;
  try {
    const rooms = loadRoomsMap();
    rooms[record.roomId] = record;
    window.localStorage.setItem(KEYS.rooms, JSON.stringify(rooms));
    return true;
  } catch {
    return false;
  }
}

export function deleteRoomRecord(roomId: string): void {
  if (!hasLocalStorage()) return;
  try {
    const rooms = loadRoomsMap();
    delete rooms[roomId];
    window.localStorage.setItem(KEYS.rooms, JSON.stringify(rooms));
  } catch {
    // Ignore
  }
}

export function getStorageUsageBytes(): number {
  if (!hasLocalStorage()) return 0;
  let total = 0;
  for (const key of Object.values(KEYS)) {
    const value = window.localStorage.getItem(key);
    if (value) {
      total += (key.length + value.length) * 2;
    }
  }
  return total;
}

export function exportRoomToJson(room: RoomRecord): string {
  return JSON.stringify(
    {
      schema: 'clankerbuddy-room-v1',
      exportedAt: new Date().toISOString(),
      room,
    },
    null,
    2
  );
}

export function parseImportedRoomJson(raw: string): RoomRecord {
  const parsed = JSON.parse(raw) as { schema?: string; room?: RoomRecord } | RoomRecord;
  const candidate = 'room' in parsed && parsed.room ? parsed.room : (parsed as RoomRecord);

  if (
    !candidate ||
    typeof candidate.roomId !== 'string' ||
    !candidate.world ||
    !Array.isArray(candidate.entries)
  ) {
    throw new Error('Invalid ClankerBuddy save file.');
  }

  return {
    ...candidate,
    role: 'host',
    updatedAt: Date.now(),
    lastSeq: candidate.entries.reduce((max, item) => Math.max(max, item.seq || 0), 0),
  };
}
