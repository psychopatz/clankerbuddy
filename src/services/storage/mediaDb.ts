import type { RoomRecord } from '../../types/rpg';

const DB_NAME = 'clankersrealm-media';
const STORE_NAME = 'images';
const DB_VERSION = 1;
export const IDB_MEDIA_PREFIX = 'idb://';

interface StoredMediaRecord {
  id: string;
  dataUrl: string;
  bytes: number;
  updatedAt: number;
}

const memoryCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export function isMediaRef(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.startsWith(IDB_MEDIA_PREFIX);
}

export function extractMediaId(ref: string): string {
  return ref.slice(IDB_MEDIA_PREFIX.length);
}

/** Fast deterministic FNV-1a 64-bit-ish hex hash for deduplicating identical base64 images. */
export function hashMediaDataUrl(dataUrl: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  const len = dataUrl.length;
  const step = Math.max(1, Math.floor(len / 512));
  for (let i = 0; i < len; i += step) {
    const c = dataUrl.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `img-${len.toString(36)}-${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

export function putMediaDataUrl(dataUrl: string): string {
  if (!dataUrl || isMediaRef(dataUrl)) return dataUrl;
  const id = hashMediaDataUrl(dataUrl);
  const ref = `${IDB_MEDIA_PREFIX}${id}`;
  memoryCache.set(id, dataUrl);

  void openMediaDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: StoredMediaRecord = {
        id,
        dataUrl,
        bytes: dataUrl.length * 2,
        updatedAt: Date.now(),
      };
      store.put(record);
    } catch {
      // Non-fatal: memoryCache still holds the image for this session
    }
  });

  return ref;
}

export async function getMediaDataUrl(refOrUrl: string): Promise<string | undefined> {
  if (!refOrUrl) return undefined;
  if (!isMediaRef(refOrUrl)) return refOrUrl;
  const id = extractMediaId(refOrUrl);
  const cached = memoryCache.get(id);
  if (cached) return cached;

  const db = await openMediaDb();
  if (!db) return undefined;

  return new Promise<string | undefined>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const rec = req.result as StoredMediaRecord | undefined;
        if (rec?.dataUrl) {
          memoryCache.set(id, rec.dataUrl);
          resolve(rec.dataUrl);
        } else {
          resolve(undefined);
        }
      };
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export async function deleteMediaIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  for (const id of ids) {
    memoryCache.delete(id);
  }
  const db = await openMediaDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const id of ids) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllMediaDb(): Promise<void> {
  memoryCache.clear();
  const db = await openMediaDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getMediaDbStats(): Promise<{ count: number; bytes: number }> {
  const db = await openMediaDb();
  if (!db) {
    let bytes = 0;
    for (const v of memoryCache.values()) bytes += v.length * 2;
    return { count: memoryCache.size, bytes };
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredMediaRecord[]) || [];
        let bytes = 0;
        for (const r of rows) {
          bytes += r.bytes || (r.dataUrl ? r.dataUrl.length * 2 : 0);
        }
        resolve({ count: rows.length, bytes });
      };
      req.onerror = () => resolve({ count: memoryCache.size, bytes: 0 });
    } catch {
      resolve({ count: memoryCache.size, bytes: 0 });
    }
  });
}

/**
 * Replaces heavy base64 `data:image/...` strings in a RoomRecord with lightweight `idb://img-...`
 * pointers while persisting the actual image payloads asynchronously into IndexedDB.
 * Keeps `localStorage` under ~50 KB even with dozens of illustrated rooms!
 */
export function dehydrateRoomMediaForStorage(record: RoomRecord): RoomRecord {
  const entries = record.entries.map((e) => {
    if (!e.imageDataUrl || isMediaRef(e.imageDataUrl)) return e;
    if (!e.imageDataUrl.startsWith('data:image/')) return e;
    return {
      ...e,
      imageDataUrl: putMediaDataUrl(e.imageDataUrl),
    };
  });

  const campaignMap = record.world.campaignMap
    ? {
        ...record.world.campaignMap,
        nodes: record.world.campaignMap.nodes.map((n) => {
          if (!n.imageDataUrl || isMediaRef(n.imageDataUrl)) return n;
          if (!n.imageDataUrl.startsWith('data:image/')) return n;
          return {
            ...n,
            imageDataUrl: putMediaDataUrl(n.imageDataUrl),
          };
        }),
      }
    : undefined;

  const previewThumb =
    record.previewThumb &&
    !isMediaRef(record.previewThumb) &&
    record.previewThumb.startsWith('data:image/')
      ? putMediaDataUrl(record.previewThumb)
      : record.previewThumb;

  return {
    ...record,
    ...(previewThumb ? { previewThumb } : {}),
    world: {
      ...record.world,
      ...(campaignMap ? { campaignMap } : {}),
    },
    entries,
  };
}

/**
 * Resolves any `idb://img-...` pointers in a RoomRecord back into live `data:image/...` strings.
 */
export async function hydrateRoomMediaFromStorage(record: RoomRecord): Promise<RoomRecord> {
  const entries = await Promise.all(
    record.entries.map(async (e) => {
      const ref = e.imageDataUrl;
      if (!ref || !isMediaRef(ref)) return e;
      const resolved = await getMediaDataUrl(ref);
      if (!resolved) {
        const { imageDataUrl: _omit, ...rest } = e;
        void _omit;
        return rest;
      }
      return { ...e, imageDataUrl: resolved };
    })
  );

  const campaignMap = record.world.campaignMap
    ? {
        ...record.world.campaignMap,
        nodes: await Promise.all(
          record.world.campaignMap.nodes.map(async (n) => {
            const ref = n.imageDataUrl;
            if (!ref || !isMediaRef(ref)) return n;
            const resolved = await getMediaDataUrl(ref);
            if (!resolved) {
              const { imageDataUrl: _omit, ...rest } = n;
              void _omit;
              return rest;
            }
            return { ...n, imageDataUrl: resolved };
          })
        ),
      }
    : undefined;

  const previewThumb =
    record.previewThumb &&
    !isMediaRef(record.previewThumb) &&
    record.previewThumb.startsWith('data:image/')
      ? putMediaDataUrl(record.previewThumb)
      : record.previewThumb;

  return {
    ...record,
    ...(previewThumb ? { previewThumb } : {}),
    world: {
      ...record.world,
      ...(campaignMap ? { campaignMap } : {}),
    },
    entries,
  };
}

/** Collects all `idb://` media IDs referenced by a RoomRecord (used when purging images). */
export function collectRoomMediaIds(record: RoomRecord): string[] {
  const ids = new Set<string>();
  for (const e of record.entries) {
    const img = e.imageDataUrl;
    if (!img) continue;
    if (isMediaRef(img)) ids.add(extractMediaId(img));
    else if (img.startsWith('data:image/')) ids.add(hashMediaDataUrl(img));
  }
  for (const n of record.world.campaignMap?.nodes ?? []) {
    const img = n.imageDataUrl;
    if (!img) continue;
    if (isMediaRef(img)) ids.add(extractMediaId(img));
    else if (img.startsWith('data:image/')) ids.add(hashMediaDataUrl(img));
  }
  if (record.previewThumb) {
    if (isMediaRef(record.previewThumb)) ids.add(extractMediaId(record.previewThumb));
    else if (record.previewThumb.startsWith('data:image/'))
      ids.add(hashMediaDataUrl(record.previewThumb));
  }
  return Array.from(ids);
}
