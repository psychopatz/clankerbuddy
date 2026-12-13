import type { DebugWireEvent } from '../../types/rpg';

export const DEBUG_KEYS = ['debug', 'clankerbuddy:debug'] as const;
const MAX_WIRE_LOG = 80;

let wireLog: DebugWireEvent[] = [];
let wireSeq = 0;
const wireListeners = new Set<() => void>();

export function isDebugModeEnabled(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return false;
  }
  try {
    for (const key of DEBUG_KEYS) {
      const raw = window.localStorage.getItem(key);
      if (raw && (raw.trim().toLowerCase() === 'true' || raw.trim() === '1')) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function setDebugModeEnabled(enabled: boolean): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    if (enabled) {
      window.localStorage.setItem('debug', 'true');
    } else {
      for (const key of DEBUG_KEYS) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function recordWireEvent(params: {
  direction: 'in' | 'out';
  type: string;
  peerId?: string;
  bytes: number;
}): void {
  // Always keep the tiny bounded ring buffer ready so enabling debug mid-session shows recent packets
  wireSeq += 1;
  const entry: DebugWireEvent = {
    id: `w-${wireSeq}`,
    direction: params.direction,
    type: params.type,
    peerId: params.peerId,
    bytes: params.bytes,
    timestamp: Date.now(),
  };
  wireLog = [...wireLog.slice(-(MAX_WIRE_LOG - 1)), entry];
  for (const fn of wireListeners) {
    fn();
  }
}

export function getWireEvents(): DebugWireEvent[] {
  return wireLog;
}

export function clearWireEvents(): void {
  wireLog = [];
  for (const fn of wireListeners) {
    fn();
  }
}

export function subscribeWireEvents(listener: () => void): () => void {
  wireListeners.add(listener);
  return () => wireListeners.delete(listener);
}
