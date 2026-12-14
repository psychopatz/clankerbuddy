import type {
  CharacterProfile,
  RagSettings,
  RagWorkerStatus,
  RecalledMemory,
  StoryEntry,
} from '../../types/rpg';
import { getCachedVectors, putCachedVectors } from '../storage/vectorDb';
import {
  buildStoryBeats,
  cosineSimilarity,
  fuseHybridRankings,
  hashText,
  rankBeatsByBm25,
} from './chunker';

export interface RagRetrievalResult {
  memories: RecalledMemory[];
  method: 'onnx+bm25' | 'openai+bm25' | 'bm25';
  model: string;
  poolSize: number;
}

interface PendingWorkerRequest {
  resolve: (value: { vectors?: Float32Array[]; backend?: string }) => void;
  reject: (err: Error) => void;
}

type StatusListener = (status: RagWorkerStatus) => void;

let ragWorker: Worker | null = null;
let workerStatus: RagWorkerStatus = { state: 'idle' };
const pendingRequests = new Map<string, PendingWorkerRequest>();
const statusListeners = new Set<StatusListener>();
let reqSeq = 0;

function emitStatus(next: RagWorkerStatus) {
  workerStatus = next;
  for (const fn of statusListeners) {
    fn(next);
  }
}

export function subscribeRagWorkerStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  listener(workerStatus);
  return () => statusListeners.delete(listener);
}

export function getRagWorkerStatus(): RagWorkerStatus {
  return workerStatus;
}

function getOrCreateWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (ragWorker) return ragWorker;

  try {
    const worker = new Worker(new URL('../../workers/rag.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            type: 'STATUS';
            state: 'loading' | 'ready' | 'error';
            model: string;
            progress?: number;
            backend?: string;
            error?: string;
          }
        | {
            type: 'RESULT';
            id: string;
            ok: boolean;
            vectors?: number[][];
            backend?: string;
            error?: string;
          };

      if (!data) return;

      if (data.type === 'STATUS') {
        emitStatus({
          state: data.state,
          model: data.model,
          progress: data.progress,
          backend: data.backend,
          error: data.error,
        });
        return;
      }

      if (data.type === 'RESULT') {
        const pending = pendingRequests.get(data.id);
        if (!pending) return;
        pendingRequests.delete(data.id);
        if (data.ok) {
          pending.resolve({
            vectors: data.vectors?.map((v) => new Float32Array(v)),
            backend: data.backend,
          });
        } else {
          pending.reject(new Error(data.error || 'ONNX worker failed.'));
        }
      }
    };

    worker.onerror = (err) => {
      const msg = err.message || 'ONNX Web Worker crashed.';
      emitStatus({ state: 'error', error: msg });
      for (const pending of pendingRequests.values()) {
        pending.reject(new Error(msg));
      }
      pendingRequests.clear();
      ragWorker = null;
    };

    ragWorker = worker;
    return worker;
  } catch (err) {
    emitStatus({
      state: 'error',
      error: err instanceof Error ? err.message : 'Unable to start Web Worker.',
    });
    return null;
  }
}

function callWorker(
  payload: { type: 'LOAD'; modelId: string } | { type: 'EMBED'; modelId: string; texts: string[] },
  timeoutMs = 120_000
): Promise<{ vectors?: Float32Array[]; backend?: string }> {
  const worker = getOrCreateWorker();
  if (!worker) {
    return Promise.reject(new Error('Web Workers are not available in this environment.'));
  }

  reqSeq += 1;
  const id = `rag-${reqSeq}`;

  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pendingRequests.delete(id);
      reject(new Error('ONNX worker timed out.'));
    }, timeoutMs);

    pendingRequests.set(id, {
      resolve: (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      reject: (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    });

    worker.postMessage({ ...payload, id });
  });
}

export async function warmupOnnxRagModel(modelId: string): Promise<void> {
  const cleanId = modelId.trim() || 'TaylorAI/bge-micro-v2';
  if (workerStatus.state === 'ready' && workerStatus.model === cleanId) {
    return;
  }
  await callWorker({ type: 'LOAD', modelId: cleanId }, 180_000);
}

async function embedViaOpenAiCompat(
  texts: string[],
  settings: RagSettings
): Promise<Float32Array[]> {
  const base = settings.openaiBaseUrl.trim().replace(/\/+$/, '');
  const model = settings.openaiModel.trim();
  if (!base || !model) {
    throw new Error('OpenAI-compatible Embeddings Base URL or Model ID is missing.');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.openaiApiKey.trim()) {
    headers.Authorization = `Bearer ${settings.openaiApiKey.trim()}`;
  }

  const res = await fetch(`${base}/embeddings`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, input: texts }),
  });

  if (!res.ok) {
    throw new Error(`Embeddings API error (${res.status})`);
  }

  const json = (await res.json()) as {
    data?: { embedding: number[]; index?: number }[];
  };
  if (!Array.isArray(json.data) || json.data.length === 0) {
    throw new Error('Embeddings API returned empty vector list.');
  }

  const ordered = [...json.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return ordered.map((item) => new Float32Array(item.embedding));
}

/**
 * Executes hybrid semantic retrieval over archived chronicle entries:
 * - Uses ONNX Web Worker (`onnx+bm25`) or OpenAI-compat `/v1/embeddings` (`openai+bm25`)
 *   with persistent IndexedDB vector caching.
 * - Falls back seamlessly to instant zero-download BM25 if ONNX isn't ready yet or errors,
 *   ensuring RPG turns NEVER block or hang waiting on a cold model download.
 */
export async function retrieveRelevantMemories(params: {
  queryText: string;
  archiveEntries: StoryEntry[];
  participants: CharacterProfile[];
  settings: RagSettings;
  topK?: number;
  boostTerms?: string[];
}): Promise<RagRetrievalResult> {
  const { queryText, archiveEntries, participants, settings, boostTerms } = params;
  const topK = params.topK ?? settings.topK ?? 3;
  const beats = buildStoryBeats(archiveEntries, participants);

  if (beats.length === 0 || !queryText.trim()) {
    return {
      memories: [],
      method: 'bm25',
      model: settings.provider === 'onnx' ? settings.onnxModel : 'BM25',
      poolSize: beats.length,
    };
  }

  const bm25Ranking = rankBeatsByBm25(queryText, beats);

  // Pure BM25 mode
  if (settings.provider === 'bm25') {
    return {
      memories: fuseHybridRankings({ beats, denseRanking: [], bm25Ranking, topK, boostTerms }),
      method: 'bm25',
      model: 'BM25 Keyword',
      poolSize: beats.length,
    };
  }

  const modelId =
    settings.provider === 'onnx'
      ? settings.onnxModel.trim() || 'TaylorAI/bge-micro-v2'
      : settings.openaiModel.trim();

  // If ONNX is selected but not loaded yet, trigger background warmup and serve BM25 immediately
  // so the first GM turn doesn't stall for a 20MB download.
  if (settings.provider === 'onnx') {
    const isReadyForModel = workerStatus.state === 'ready' && workerStatus.model === modelId;
    if (!isReadyForModel) {
      if (workerStatus.state !== 'loading') {
        void warmupOnnxRagModel(modelId).catch(() => {
          // Status already updated via worker event
        });
      }
      return {
        memories: fuseHybridRankings({ beats, denseRanking: [], bm25Ranking, topK, boostTerms }),
        method: 'bm25',
        model: `${modelId} (warming up)`,
        poolSize: beats.length,
      };
    }
  }

  try {
    const queryHash = hashText(`q::${queryText}`);
    // Only look up & persist story beat vectors in IndexedDB (ephemeral per-turn queries stay in memory!)
    const beatHashes = beats.map((b) => b.contentHash);
    const cached = await getCachedVectors(modelId, beatHashes);

    // Prioritize top-20 BM25 candidates + 6 most recent beats so cold 100-beat archives never time out
    const priorityBeatIds = new Set<string>();
    for (const item of bm25Ranking.slice(0, 20)) priorityBeatIds.add(item.beat.beatId);
    for (const recentBeat of beats.slice(-6)) priorityBeatIds.add(recentBeat.beatId);

    const missingInputs: { hash: string; text: string; persist: boolean }[] = [
      { hash: queryHash, text: queryText, persist: false },
    ];
    for (const beat of beats) {
      if (!cached.has(beat.contentHash) && priorityBeatIds.has(beat.beatId)) {
        missingInputs.push({ hash: beat.contentHash, text: beat.text, persist: true });
      }
    }

    if (missingInputs.length > 0) {
      const embedded =
        settings.provider === 'onnx'
          ? (
              await callWorker(
                {
                  type: 'EMBED',
                  modelId,
                  texts: missingInputs.map((m) => m.text),
                },
                30_000
              )
            ).vectors ?? []
          : await embedViaOpenAiCompat(
              missingInputs.map((m) => m.text),
              settings
            );

      const toStore: { hash: string; vector: Float32Array }[] = [];
      for (let i = 0; i < missingInputs.length && i < embedded.length; i += 1) {
        cached.set(missingInputs[i].hash, embedded[i]);
        if (missingInputs[i].persist) {
          toStore.push({ hash: missingInputs[i].hash, vector: embedded[i] });
        }
      }
      if (toStore.length > 0) {
        await putCachedVectors(modelId, toStore);
      }
    }

    const queryVec = cached.get(queryHash);
    if (!queryVec) {
      return {
        memories: fuseHybridRankings({ beats, denseRanking: [], bm25Ranking, topK, boostTerms }),
        method: 'bm25',
        model: 'BM25 Fallback',
        poolSize: beats.length,
      };
    }

    const denseRanking = beats
      .map((beat) => {
        const vec = cached.get(beat.contentHash);
        return {
          beat,
          score: vec ? cosineSimilarity(queryVec, vec) : 0,
        };
      })
      .sort((a, b) => b.score - a.score);

    return {
      memories: fuseHybridRankings({ beats, denseRanking, bm25Ranking, topK, boostTerms }),
      method: settings.provider === 'onnx' ? 'onnx+bm25' : 'openai+bm25',
      model: modelId,
      poolSize: beats.length,
    };
  } catch {
    // Graceful degradation to BM25 if embeddings endpoint/worker throws
    return {
      memories: fuseHybridRankings({ beats, denseRanking: [], bm25Ranking, topK, boostTerms }),
      method: 'bm25',
      model: 'BM25 Fallback',
      poolSize: beats.length,
    };
  }
}
