import { DEFAULT_LLM_SETTINGS } from '../../data/presets';
import type { LlmSettings, LocalAccount, RoomRecord } from '../../types/rpg';

const PREFIX = 'clankerbuddy:v1';
const KEYS = {
  accounts: `${PREFIX}:accounts`,
  activeAccountId: `${PREFIX}:activeAccountId`,
  llm: `${PREFIX}:llm`,
  rooms: `${PREFIX}:rooms`,
} as const;

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function loadAccounts(): LocalAccount[] {
  if (!hasLocalStorage()) return [];
  try {
    const raw = window.localStorage.getItem(KEYS.accounts);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalAccount =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as LocalAccount).id === 'string' &&
        typeof (item as LocalAccount).handle === 'string' &&
        typeof (item as LocalAccount).characterName === 'string'
    );
  } catch {
    return [];
  }
}

export function saveAccounts(accounts: LocalAccount[]): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.accounts, JSON.stringify(accounts));
  } catch {
    // Ignore quota errors
  }
}

export function loadActiveAccountId(): string | null {
  if (!hasLocalStorage()) return null;
  try {
    const val = window.localStorage.getItem(KEYS.activeAccountId);
    return val && val.trim() ? val : null;
  } catch {
    return null;
  }
}

export function saveActiveAccountId(accountId: string | null): void {
  if (!hasLocalStorage()) return;
  try {
    if (accountId) {
      window.localStorage.setItem(KEYS.activeAccountId, accountId);
    } else {
      window.localStorage.removeItem(KEYS.activeAccountId);
    }
  } catch {
    // Ignore
  }
}

export function loadLlmSettings(): LlmSettings {
  if (!hasLocalStorage()) return { ...DEFAULT_LLM_SETTINGS };
  try {
    const raw = window.localStorage.getItem(KEYS.llm);
    if (!raw) return { ...DEFAULT_LLM_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<LlmSettings>;
    return {
      ...DEFAULT_LLM_SETTINGS,
      ...parsed,
      provider: parsed.provider === 'openai-compat' ? 'openai-compat' : 'horde',
      hordeModels: Array.isArray(parsed.hordeModels)
        ? parsed.hordeModels
        : DEFAULT_LLM_SETTINGS.hordeModels,
    };
  } catch {
    return { ...DEFAULT_LLM_SETTINGS };
  }
}

export function saveLlmSettings(settings: LlmSettings): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.llm, JSON.stringify(settings));
  } catch {
    // Ignore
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
