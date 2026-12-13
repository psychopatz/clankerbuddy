import type {
  CharacterProfile,
  RoomRecord,
  RoundState,
  StoryEntry,
  WorldConfig,
} from '../../types/rpg';
import type { ParsedInvite } from '../../utils/invite';

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export interface TurnTrackerInfo {
  actedAccountIds: string[];
  waitingNames: string[];
  totalPlayers: number;
}

export function computeFreeformTurnTracker(
  entries: StoryEntry[],
  participants: Record<string, CharacterProfile>,
  onlineAccountIds: string[]
): TurnTrackerInfo {
  let lastGmIndex = -1;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].kind === 'gm') {
      lastGmIndex = i;
      break;
    }
  }

  const actedSet = new Set<string>();
  for (let i = lastGmIndex + 1; i < entries.length; i += 1) {
    const e = entries[i];
    if (
      e.kind === 'action' ||
      e.kind === 'risky_action' ||
      e.kind === 'dialogue' ||
      e.kind === 'pass'
    ) {
      const id = e.authorAccountId || e.authorPeerId;
      actedSet.add(id);
    }
  }

  const onlineSet = new Set(onlineAccountIds);
  const activePlayers = Object.values(participants).filter((p) => onlineSet.has(p.accountId));
  const waitingNames = activePlayers
    .filter((p) => !actedSet.has(p.accountId))
    .map((p) => p.name);

  return {
    actedAccountIds: Array.from(actedSet),
    waitingNames,
    totalPlayers: activePlayers.length,
  };
}

/**
 * Strips heavy base64 images & avatars before sending story context to a remote
 * peer AI Runner over WebRTC DataChannels.
 */
export function stripHeavyMedia(
  entries: StoryEntry[],
  participants: Record<string, CharacterProfile>
): {
  lightEntries: StoryEntry[];
  lightParticipants: Record<string, CharacterProfile>;
} {
  const lightEntries = entries.map((e) => {
    if (!e.imageDataUrl) return e;
    const { imageDataUrl: _omit, ...rest } = e;
    return rest;
  });
  const lightParticipants: Record<string, CharacterProfile> = {};
  for (const [key, p] of Object.entries(participants)) {
    if (!p.avatarDataUrl) {
      lightParticipants[key] = p;
    } else {
      const { avatarDataUrl: _omit, ...rest } = p;
      lightParticipants[key] = rest;
    }
  }
  return { lightEntries, lightParticipants };
}

export function makeRoomRecord(params: {
  roomId: string | null;
  passphrase?: string;
  role: 'host' | 'guest' | null;
  world: WorldConfig | null;
  roomCreatedAt: number;
  participants: Record<string, CharacterProfile>;
  entries: StoryEntry[];
  lastSeq: number;
  roundState: RoundState;
}): RoomRecord | null {
  if (!params.roomId || !params.role || !params.world) return null;
  return {
    roomId: params.roomId,
    role: params.role,
    ...(params.passphrase?.trim() ? { passphrase: params.passphrase.trim() } : {}),
    createdAt: params.roomCreatedAt || Date.now(),
    updatedAt: Date.now(),
    world: params.world,
    participants: params.participants,
    entries: params.entries,
    lastSeq: params.lastSeq,
    roundState: params.roundState,
  };
}

/**
 * Checks whether the current URL `#room=...` hash matches a locally saved hosted campaign
 * so a browser refresh seamlessly auto-resumes the session instead of bouncing to the Lobby.
 */
export function findAutoResumeRoomId(
  invite: ParsedInvite | null,
  savedRooms: Record<string, RoomRecord>
): string | null {
  if (!invite) return null;
  const existing = savedRooms[invite.roomId];
  if (existing && existing.role === 'host') {
    return existing.roomId;
  }
  return null;
}

/**
 * Filters out stale URL hash invites when the room ID already belongs to a locally
 * hosted campaign in `savedRooms` (prevents "Invited to room X" bleed after a Host refreshes).
 */
export function sanitizeInitialInvite(
  invite: ParsedInvite | null,
  savedRooms: Record<string, RoomRecord>
): ParsedInvite | null {
  if (!invite) return null;
  const existing = savedRooms[invite.roomId];
  if (existing && existing.role === 'host') {
    return null;
  }
  return invite;
}
