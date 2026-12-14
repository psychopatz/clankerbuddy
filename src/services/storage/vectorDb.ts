const DB_NAME = 'clankersrealm-rag-vectors';
const STORE_NAME = 'embeddings';
const DB_VERSION = 1;

interface StoredVectorRecord {
  key: string;
  model: string;
  vector: number[];
  updatedAt: number;
}

const memoryFallback = new Map<string, Float32Array>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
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
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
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

export function makeVectorKey(modelId: string, contentHash: string): string {
  return `${modelId.trim()}::${contentHash}`;
}

export async function getCachedVectors(
  modelId: string,
  hashes: string[]
): Promise<Map<string, Float32Array>> {
  const result = new Map<string, Float32Array>();
  if (hashes.length === 0) return result;

  const missing: string[] = [];
  for (const hash of hashes) {
    const k = makeVectorKey(modelId, hash);
    const inMem = memoryFallback.get(k);
    if (inMem) {
      result.set(hash, inMem);
    } else {
      missing.push(hash);
    }
  }

  if (missing.length === 0) return result;

  const db = await openDb();
  if (!db) return result;

  await Promise.all(
    missing.map(
      (hash) =>
        new Promise<void>((resolve) => {
          try {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.get(makeVectorKey(modelId, hash));
            req.onsuccess = () => {
              const rec = req.result as StoredVectorRecord | undefined;
              if (rec && Array.isArray(rec.vector) && rec.vector.length > 0) {
                const vec = new Float32Array(rec.vector);
                memoryFallback.set(rec.key, vec);
                result.set(hash, vec);
              }
              resolve();
            };
            req.onerror = () => resolve();
          } catch {
            resolve();
          }
        })
    )
  );

  return result;
}

export async function putCachedVectors(
  modelId: string,
  items: { hash: string; vector: Float32Array }[]
): Promise<void> {
  if (items.length === 0) return;

  for (const item of items) {
    memoryFallback.set(makeVectorKey(modelId, item.hash), item.vector);
  }

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const now = Date.now();
      for (const item of items) {
        const record: StoredVectorRecord = {
          key: makeVectorKey(modelId, item.hash),
          model: modelId,
          vector: Array.from(item.vector),
          updatedAt: now,
        };
        store.put(record);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearVectorCache(): Promise<void> {
  memoryFallback.clear();
  const db = await openDb();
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
