const TRANSFORMERS_CACHE_NAME = 'transformers-cache';

export interface CachedOnnxModelInfo {
  modelId: string;
  weightFiles: number;
  totalFiles: number;
  quants: string[];
}

/**
 * Extracts a Hugging Face `<org>/<repo>` model ID from a cached transformers.js request URL.
 */
export function extractModelIdFromCacheUrl(url: string): {
  modelId: string;
  filename: string;
} | null {
  try {
    const parsed = new URL(url);
    const match = /^\/([^/]+\/[^/]+)\/resolve\/[^/]+\/(.+)$/.exec(parsed.pathname);
    if (!match) return null;
    return {
      modelId: decodeURIComponent(match[1]),
      filename: decodeURIComponent(match[2]),
    };
  } catch {
    return null;
  }
}

export function extractQuantFromFilename(filename: string): string | null {
  const lower = filename.toLowerCase();
  if (!lower.endsWith('.onnx')) return null;
  const match = /model_([a-z0-9]+)\.onnx$/i.exec(lower);
  if (match) return match[1];
  if (lower.endsWith('model.onnx')) return 'fp32';
  return 'onnx';
}

/**
 * Inspects the browser Cache API (`transformers-cache`) used by `@huggingface/transformers`
 * to report which ONNX models actually have weight files downloaded locally.
 */
export async function listCachedOnnxModels(): Promise<Record<string, CachedOnnxModelInfo>> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') {
    return {};
  }

  try {
    const hasCache = await caches.has(TRANSFORMERS_CACHE_NAME);
    if (!hasCache) return {};

    const cache = await caches.open(TRANSFORMERS_CACHE_NAME);
    const keys = await cache.keys();

    const map: Record<
      string,
      { modelId: string; weightFiles: number; totalFiles: number; quantSet: Set<string> }
    > = {};

    for (const req of keys) {
      const info = extractModelIdFromCacheUrl(req.url);
      if (!info) continue;

      const entry =
        map[info.modelId] ??
        (map[info.modelId] = {
          modelId: info.modelId,
          weightFiles: 0,
          totalFiles: 0,
          quantSet: new Set<string>(),
        });

      entry.totalFiles += 1;
      const lower = info.filename.toLowerCase();
      if (lower.endsWith('.onnx') || lower.endsWith('.onnx_data')) {
        entry.weightFiles += 1;
        const q = extractQuantFromFilename(info.filename);
        if (q) entry.quantSet.add(q);
      }
    }

    const result: Record<string, CachedOnnxModelInfo> = {};
    for (const [id, entry] of Object.entries(map)) {
      // Only treat as downloaded if at least one ONNX weight file is actually cached
      if (entry.weightFiles > 0) {
        result[id] = {
          modelId: id,
          weightFiles: entry.weightFiles,
          totalFiles: entry.totalFiles,
          quants: Array.from(entry.quantSet).sort(),
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export async function isOnnxModelCached(modelId: string): Promise<boolean> {
  const clean = modelId.trim();
  if (!clean) return false;
  const cached = await listCachedOnnxModels();
  return Boolean(cached[clean]);
}

export async function deleteCachedOnnxModel(modelId: string): Promise<number> {
  const clean = modelId.trim();
  if (!clean || typeof window === 'undefined' || typeof caches === 'undefined') {
    return 0;
  }
  try {
    const hasCache = await caches.has(TRANSFORMERS_CACHE_NAME);
    if (!hasCache) return 0;
    const cache = await caches.open(TRANSFORMERS_CACHE_NAME);
    const keys = await cache.keys();
    let deleted = 0;
    for (const req of keys) {
      const info = extractModelIdFromCacheUrl(req.url);
      if (info && info.modelId === clean) {
        const ok = await cache.delete(req);
        if (ok) deleted += 1;
      }
    }
    return deleted;
  } catch {
    return 0;
  }
}
