import type { DebugDecisionExchange, DebugLlmExchange, DebugWireEvent } from '../../types/rpg';

export const DEBUG_KEYS = ['debug', 'clankersrealm:debug', 'clankerbuddy:debug'] as const;
const MAX_WIRE_LOG = 80;
const MAX_LLM_EXCHANGES = 12;
const MAX_DECISION_EXCHANGES = 16;

let wireLog: DebugWireEvent[] = [];
let wireSeq = 0;
const wireListeners = new Set<() => void>();

let llmExchanges: DebugLlmExchange[] = [];
const llmListeners = new Set<() => void>();

let decisionExchanges: DebugDecisionExchange[] = [];
const decisionListeners = new Set<() => void>();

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

/**
 * Debug-gated structured console logger (zero overhead when debug mode is disabled).
 * Enable via Settings -> Debug or `localStorage.setItem('debug', 'true')`.
 */
export function debugLog(scope: string, message: string, data?: unknown): void {
  if (!isDebugModeEnabled()) return;
  try {
    const ts = new Date().toISOString().slice(11, 23);
    if (data !== undefined) {
      console.log(`[ClankersRealm:${scope} ${ts}] ${message}`, data);
    } else {
      console.log(`[ClankersRealm:${scope} ${ts}] ${message}`);
    }
  } catch {
    // Ignore console restrictions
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

/**
 * Records or updates an outgoing LLM prompt payload + raw response + parsed schema
 * in memory (zero API keys stored) so the Debug Inspector shows the exact round-trip.
 */
export function upsertLlmExchange(exchange: DebugLlmExchange): void {
  const idx = llmExchanges.findIndex((e) => e.id === exchange.id);
  if (idx >= 0) {
    const next = [...llmExchanges];
    next[idx] = { ...next[idx], ...exchange };
    llmExchanges = next;
  } else {
    llmExchanges = [...llmExchanges.slice(-(MAX_LLM_EXCHANGES - 1)), exchange];
  }
  for (const fn of llmListeners) {
    fn();
  }
}

export function patchLlmExchange(
  id: string,
  patch: Partial<Omit<DebugLlmExchange, 'id'>>
): void {
  const idx = llmExchanges.findIndex((e) => e.id === id);
  if (idx < 0) return;
  const next = [...llmExchanges];
  next[idx] = { ...next[idx], ...patch };
  llmExchanges = next;
  for (const fn of llmListeners) {
    fn();
  }
}

export function getLlmExchanges(): DebugLlmExchange[] {
  return llmExchanges;
}

export function clearLlmExchanges(): void {
  llmExchanges = [];
  for (const fn of llmListeners) {
    fn();
  }
}

export function subscribeLlmExchanges(listener: () => void): () => void {
  llmListeners.add(listener);
  return () => llmListeners.delete(listener);
}

/**
 * Records a Decision Engine pass (ONNX NLI, Jev/Kev System One API, or Heuristic)
 * with full questions, answers, probabilities, and latency for DebugPanel inspection.
 */
export function recordDecisionExchange(exchange: DebugDecisionExchange): void {
  decisionExchanges = [...decisionExchanges.slice(-(MAX_DECISION_EXCHANGES - 1)), exchange];
  for (const fn of decisionListeners) {
    fn();
  }
}

export function getDecisionExchanges(): DebugDecisionExchange[] {
  return decisionExchanges;
}

export function clearDecisionExchanges(): void {
  decisionExchanges = [];
  for (const fn of decisionListeners) {
    fn();
  }
}

export function subscribeDecisionExchanges(listener: () => void): () => void {
  decisionListeners.add(listener);
  return () => decisionListeners.delete(listener);
}
