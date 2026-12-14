import { joinRoom, type Room } from 'trystero/nostr';
import type { PublicRoomBeacon } from '../../types/rpg';

const LOBBY_APP_ID = 'clankersrealm-public-lobby-v1';
const LOBBY_ROOM_ID = 'global-directory';
const NOSTR_RELAYS = [
  'wss://nos.lol',
  'wss://relay.snort.social',
  'wss://nostr.sathoarder.com',
  'wss://relay.mostro.network',
  'wss://yabu.me/v2',
  'wss://relay.primal.net',
  'wss://nostr.data.haus',
];

const BEACON_INTERVAL_MS = 8000;
const BEACON_TTL_MS = 24000;

let hostLobbyRoom: Room | null = null;
let hostBeaconTimer: ReturnType<typeof setInterval> | null = null;
let latestHostBeacon: PublicRoomBeacon | null = null;
let sendHostBeacon: ((payload: string, peerId?: string) => void) | null = null;

function sanitizeBeacon(raw: unknown): PublicRoomBeacon | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const roomId = typeof r.roomId === 'string' ? r.roomId.trim().toLowerCase().slice(0, 48) : '';
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, 64) : '';
  const hostHandle = typeof r.hostHandle === 'string' ? r.hostHandle.trim().slice(0, 28) : 'Host';
  if (!roomId || !title) return null;
  return {
    roomId,
    title,
    hostHandle,
    playerCount: Math.max(1, Math.min(16, Math.round(Number(r.playerCount) || 1))),
    maxPlayers: Math.max(1, Math.min(16, Math.round(Number(r.maxPlayers) || 6))),
    ...(r.contentTone === 'grounded' ||
    r.contentTone === 'gritty' ||
    r.contentTone === 'cozy' ||
    r.contentTone === 'mature_18'
      ? { contentTone: r.contentTone }
      : {}),
    ...(r.mapMode === 'expedition' || r.mapMode === 'sandbox' ? { mapMode: r.mapMode } : {}),
    hasPassphrase: Boolean(r.hasPassphrase),
    updatedAt: Date.now(),
  };
}

/**
 * Publishes this host's room to the serverless Nostr public directory.
 * NEVER includes passphrases — only safe public metadata.
 */
export function publishPublicRoomBeacon(beacon: Omit<PublicRoomBeacon, 'updatedAt'>): void {
  latestHostBeacon = { ...beacon, updatedAt: Date.now() };
  try {
    if (!hostLobbyRoom) {
      hostLobbyRoom = joinRoom({ appId: LOBBY_APP_ID, relayUrls: NOSTR_RELAYS }, LOBBY_ROOM_ID);
      const [send, onBeacon] = hostLobbyRoom.makeAction<string>('beacon');
      sendHostBeacon = send;
      // Ignore incoming beacons on publisher socket
      onBeacon(() => {});
      hostLobbyRoom.onPeerJoin((peerId) => {
        if (latestHostBeacon && sendHostBeacon) {
          try {
            sendHostBeacon(JSON.stringify({ ...latestHostBeacon, updatedAt: Date.now() }), peerId);
          } catch {
            // ignore transient peer send errors
          }
        }
      });
    }
    if (sendHostBeacon && latestHostBeacon) {
      sendHostBeacon(JSON.stringify(latestHostBeacon));
    }
    if (!hostBeaconTimer) {
      hostBeaconTimer = setInterval(() => {
        if (latestHostBeacon && sendHostBeacon) {
          try {
            sendHostBeacon(JSON.stringify({ ...latestHostBeacon, updatedAt: Date.now() }));
          } catch {
            // ignore transient relay errors
          }
        }
      }, BEACON_INTERVAL_MS);
    }
  } catch {
    // Graceful no-op in offline / SSR / test environments
  }
}

export function stopPublicRoomBeacon(): void {
  latestHostBeacon = null;
  if (hostBeaconTimer) {
    clearInterval(hostBeaconTimer);
    hostBeaconTimer = null;
  }
  if (hostLobbyRoom) {
    try {
      hostLobbyRoom.leave();
    } catch {
      // ignore
    }
    hostLobbyRoom = null;
  }
  sendHostBeacon = null;
}

/**
 * Subscribes to live public rooms advertised over serverless Nostr relays.
 * Automatically prunes stale rooms after 24s without a heartbeat.
 */
export function subscribePublicRooms(onUpdate: (rooms: PublicRoomBeacon[]) => void): () => void {
  const byRoomId = new Map<string, PublicRoomBeacon>();
  let room: Room | null = null;
  let pruneTimer: ReturnType<typeof setInterval> | null = null;

  const emit = () => {
    const now = Date.now();
    for (const [id, b] of byRoomId.entries()) {
      if (now - b.updatedAt > BEACON_TTL_MS) {
        byRoomId.delete(id);
      }
    }
    const sorted = Array.from(byRoomId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    onUpdate(sorted);
  };

  try {
    room = joinRoom({ appId: LOBBY_APP_ID, relayUrls: NOSTR_RELAYS }, LOBBY_ROOM_ID);
    const [, onBeacon] = room.makeAction<string>('beacon');
    onBeacon((rawStr) => {
      try {
        const parsed = sanitizeBeacon(JSON.parse(rawStr));
        if (parsed) {
          byRoomId.set(parsed.roomId, parsed);
          emit();
        }
      } catch {
        // ignore malformed packets
      }
    });
    pruneTimer = setInterval(emit, 5000);
  } catch {
    // Graceful no-op in offline / test environments
  }

  return () => {
    if (pruneTimer) clearInterval(pruneTimer);
    if (room) {
      try {
        room.leave();
      } catch {
        // ignore
      }
    }
    byRoomId.clear();
  };
}

/**
 * Runs a bounded one-shot Nostr scan for public rooms (default 5.5s) and closes the socket
 * cleanly when finished — replaces perpetual background polling with explicit game-style Refresh.
 */
export function scanPublicRoomsOnce(
  onUpdate: (rooms: PublicRoomBeacon[]) => void,
  onDone?: () => void,
  durationMs = 5500
): () => void {
  const stop = subscribePublicRooms(onUpdate);
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    stop();
    onDone?.();
  };
  const timer = setTimeout(finish, durationMs);
  return () => {
    clearTimeout(timer);
    if (!finished) {
      finished = true;
      stop();
    }
  };
}
