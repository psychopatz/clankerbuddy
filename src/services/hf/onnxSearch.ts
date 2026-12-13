import type { OnnxDtype } from '../../types/rpg';

const HF_API_BASE = 'https://huggingface.co/api/models';

export type HfSearchTask = 'text-generation' | 'feature-extraction';
export type HfSearchSort = 'downloads' | 'likes' | 'lastModified';

export interface HfOnnxSearchResult {
  id: string;
  author: string;
  modelName: string;
  downloads: number;
  likes: number;
  lastModified?: string;
  tags: string[];
  recommendedDtype: OnnxDtype;
}

interface RawHfModel {
  id?: string;
  modelId?: string;
  downloads?: number;
  likes?: number;
  lastModified?: string;
  gated?: boolean | string;
  private?: boolean;
  disabled?: boolean;
  tags?: string[];
  siblings?: { rfilename?: string }[];
}

export function inferRecommendedDtype(id: string, tags: string[] = []): OnnxDtype {
  const hay = `${id} ${tags.join(' ')}`.toLowerCase();
  if (hay.includes('q4f16')) return 'q4f16';
  if (hay.includes('int8') || hay.includes('q8')) return 'q8';
  if (hay.includes('135m') || hay.includes('350m') || hay.includes('360m')) return 'q4';
  return 'q4f16';
}

export function formatCompactCount(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(Math.round(num));
}

export function buildHfSearchUrl(params: {
  task: HfSearchTask;
  query: string;
  sort: HfSearchSort;
  limit?: number;
}): string {
  const url = new URL(HF_API_BASE);
  url.searchParams.set('filter', 'transformers.js');
  url.searchParams.set('pipeline_tag', params.task);
  url.searchParams.set('sort', params.sort);
  url.searchParams.set('direction', '-1');
  url.searchParams.set('limit', String(Math.max(5, Math.min(40, params.limit ?? 24))));
  const cleanQuery = params.query.trim();
  if (cleanQuery) {
    url.searchParams.set('search', cleanQuery);
  }
  return url.toString();
}

export function parseHfSearchResults(rawList: unknown): HfOnnxSearchResult[] {
  if (!Array.isArray(rawList)) return [];
  const results: HfOnnxSearchResult[] = [];

  for (const item of rawList as RawHfModel[]) {
    if (!item || typeof item !== 'object') continue;
    const id = (item.id || item.modelId || '').trim();
    if (!id || !id.includes('/')) continue;
    // Skip gated/private/disabled repos so browser downloads never hit 401 Unauthorized
    if (item.gated || item.private || item.disabled) continue;

    const [author, ...rest] = id.split('/');
    const modelName = rest.join('/');
    const tags = Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === 'string') : [];

    results.push({
      id,
      author,
      modelName,
      downloads: typeof item.downloads === 'number' ? item.downloads : 0,
      likes: typeof item.likes === 'number' ? item.likes : 0,
      lastModified: typeof item.lastModified === 'string' ? item.lastModified : undefined,
      tags,
      recommendedDtype: inferRecommendedDtype(id, tags),
    });
  }

  return results;
}

export async function searchHuggingFaceOnnxModels(params: {
  task: HfSearchTask;
  query: string;
  sort?: HfSearchSort;
  limit?: number;
  signal?: AbortSignal;
}): Promise<HfOnnxSearchResult[]> {
  const url = buildHfSearchUrl({
    task: params.task,
    query: params.query,
    sort: params.sort ?? 'downloads',
    limit: params.limit ?? 24,
  });

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: params.signal,
  });

  if (!res.ok) {
    throw new Error(`Hugging Face search failed (${res.status}). Try again in a moment.`);
  }

  const json = (await res.json()) as unknown;
  return parseHfSearchResults(json);
}

export interface InspectedOnnxRepo {
  id: string;
  ok: boolean;
  gated: boolean;
  onnxFiles: string[];
  availableDtypes: OnnxDtype[];
  recommendedDtype: OnnxDtype;
}

/**
 * Inspects a single Hugging Face repo on demand to verify it is public, ungated,
 * and contains browser-compatible ONNX weights, returning supported quantizations.
 */
export async function inspectHuggingFaceOnnxRepo(
  modelId: string,
  signal?: AbortSignal
): Promise<InspectedOnnxRepo> {
  const cleanId = modelId.trim();
  if (!cleanId || !cleanId.includes('/')) {
    throw new Error('Enter a valid Hugging Face repo ID in "owner/model" format.');
  }

  const res = await fetch(`${HF_API_BASE}/${cleanId}`, {
    headers: { Accept: 'application/json' },
    signal,
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error(`Repo "${cleanId}" is private, gated, or does not exist.`);
  }
  if (!res.ok) {
    throw new Error(`Could not inspect "${cleanId}" (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as RawHfModel;
  const gated = Boolean(data.gated);
  const siblings = Array.isArray(data.siblings) ? data.siblings : [];
  const onnxFiles = siblings
    .map((s) => (typeof s.rfilename === 'string' ? s.rfilename : ''))
    .filter((f) => f.toLowerCase().endsWith('.onnx'));

  const dtypes = new Set<OnnxDtype>();
  for (const file of onnxFiles) {
    const lower = file.toLowerCase();
    if (lower.includes('q4f16')) dtypes.add('q4f16');
    if (lower.includes('q4.onnx') || lower.includes('bnb4')) dtypes.add('q4');
    if (lower.includes('q8') || lower.includes('int8') || lower.includes('uint8') || lower.includes('quantized')) {
      dtypes.add('q8');
    }
  }

  const availableDtypes = Array.from(dtypes);
  const recommendedDtype: OnnxDtype = availableDtypes.includes('q4f16')
    ? 'q4f16'
    : availableDtypes.includes('q4')
      ? 'q4'
      : availableDtypes.includes('q8')
        ? 'q8'
        : inferRecommendedDtype(cleanId, data.tags);

  return {
    id: cleanId,
    ok: !gated && onnxFiles.length > 0,
    gated,
    onnxFiles,
    availableDtypes,
    recommendedDtype,
  };
}
