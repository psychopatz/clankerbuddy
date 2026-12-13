import type { ChunkFrame, WireEnvelope, WireMessage } from '../../types/protocol';

// Keep chunks well below WebRTC DataChannel's conservative 16 KiB limit,
// even when multi-byte UTF-8 characters expand byte size.
export const MAX_INLINE_CHARS = 10_000;
export const CHUNK_SIZE_CHARS = 8_000;
const CHUNK_TTL_MS = 30_000;

export function isChunkFrame(payload: unknown): payload is ChunkFrame {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    (payload as ChunkFrame).__chunk === true &&
    typeof (payload as ChunkFrame).chunkId === 'string' &&
    typeof (payload as ChunkFrame).index === 'number' &&
    typeof (payload as ChunkFrame).total === 'number' &&
    typeof (payload as ChunkFrame).data === 'string'
  );
}

export function encodeForTransport(message: WireMessage): WireEnvelope[] {
  const serialized = JSON.stringify(message);
  if (serialized.length <= MAX_INLINE_CHARS) {
    return [message];
  }

  const chunkId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const total = Math.ceil(serialized.length / CHUNK_SIZE_CHARS);
  const frames: ChunkFrame[] = [];

  for (let index = 0; index < total; index += 1) {
    const start = index * CHUNK_SIZE_CHARS;
    frames.push({
      __chunk: true,
      chunkId,
      index,
      total,
      data: serialized.slice(start, start + CHUNK_SIZE_CHARS),
    });
  }

  return frames;
}

interface PendingTransfer {
  total: number;
  parts: (string | undefined)[];
  received: number;
  updatedAt: number;
}

export class ChunkReassembler {
  private pending = new Map<string, PendingTransfer>();

  accept(peerId: string, envelope: WireEnvelope, now = Date.now()): WireMessage | null {
    this.prune(now);

    if (!isChunkFrame(envelope)) {
      return envelope;
    }

    const { chunkId, index, total, data } = envelope;
    if (total <= 0 || index < 0 || index >= total) {
      return null;
    }

    const key = `${peerId}:${chunkId}`;
    let entry = this.pending.get(key);
    if (!entry || entry.total !== total) {
      entry = {
        total,
        parts: new Array<string | undefined>(total),
        received: 0,
        updatedAt: now,
      };
      this.pending.set(key, entry);
    }

    if (entry.parts[index] === undefined) {
      entry.parts[index] = data;
      entry.received += 1;
    }
    entry.updatedAt = now;

    if (entry.received < entry.total) {
      return null;
    }

    this.pending.delete(key);
    const joined = entry.parts.join('');
    try {
      return JSON.parse(joined) as WireMessage;
    } catch {
      return null;
    }
  }

  clear(): void {
    this.pending.clear();
  }

  private prune(now: number): void {
    for (const [key, value] of this.pending.entries()) {
      if (now - value.updatedAt > CHUNK_TTL_MS) {
        this.pending.delete(key);
      }
    }
  }
}
