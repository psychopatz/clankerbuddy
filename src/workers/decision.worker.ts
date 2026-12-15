/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads =
    typeof self !== 'undefined' && self.crossOriginIsolated ? 2 : 1;
}

async function hasUsableWebGpuAdapter(): Promise<boolean> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
    if (!gpu || typeof gpu.requestAdapter !== 'function') return false;
    const adapter = await gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

interface ZeroShotOutput {
  sequence: string;
  labels: string[];
  scores: number[];
}

type ZeroShotClassifierFn = (
  text: string,
  candidateLabels: string[],
  options?: { multi_label?: boolean; hypothesis_template?: string; truncation?: boolean }
) => Promise<ZeroShotOutput>;

export interface WorkerClassifyTask {
  key: string;
  premise: string;
  labels: string[];
  multiLabel?: boolean;
  hypothesisTemplate?: string;
}

type WorkerRequest =
  | { type: 'LOAD'; id: string; modelId: string }
  | { type: 'CLASSIFY'; id: string; modelId: string; tasks: WorkerClassifyTask[] };

let loadedModelId: string | null = null;
let loadedBackend: string = 'wasm';
let classifierPromise: Promise<ZeroShotClassifierFn> | null = null;

function postStatus(payload: {
  type: 'STATUS';
  state: 'loading' | 'ready' | 'error';
  model: string;
  progress?: number;
  backend?: string;
  error?: string;
}) {
  self.postMessage(payload);
}

async function ensureClassifier(modelId: string): Promise<ZeroShotClassifierFn> {
  const cleanId = modelId.trim() || 'Xenova/mobilebert-uncased-mnli';

  if (classifierPromise && loadedModelId === cleanId) {
    return classifierPromise;
  }

  loadedModelId = cleanId;
  postStatus({ type: 'STATUS', state: 'loading', model: cleanId, progress: 5 });

  classifierPromise = (async () => {
    const hasWebGpu = await hasUsableWebGpuAdapter();

    const tryLoad = async (device: 'webgpu' | 'wasm'): Promise<ZeroShotClassifierFn> => {
      const pipe = await pipeline('zero-shot-classification', cleanId, {
        device,
        dtype: 'q8',
        progress_callback: (info: { status?: string; progress?: number }) => {
          if (typeof info.progress === 'number' && Number.isFinite(info.progress)) {
            postStatus({
              type: 'STATUS',
              state: 'loading',
              model: cleanId,
              progress: Math.max(1, Math.min(99, Math.round(info.progress))),
              backend: device,
            });
          }
        },
      });
      loadedBackend = device;
      return pipe as unknown as ZeroShotClassifierFn;
    };

    try {
      const pipe = hasWebGpu
        ? await tryLoad('webgpu').catch(() => tryLoad('wasm'))
        : await tryLoad('wasm');
      postStatus({
        type: 'STATUS',
        state: 'ready',
        model: cleanId,
        progress: 100,
        backend: loadedBackend,
      });
      return pipe;
    } catch (err) {
      loadedModelId = null;
      classifierPromise = null;
      const msg = err instanceof Error ? err.message : 'Failed to load ONNX decision model.';
      postStatus({ type: 'STATUS', state: 'error', model: cleanId, error: msg });
      throw err;
    }
  })();

  return classifierPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'LOAD') {
    try {
      await ensureClassifier(msg.modelId);
      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: true,
        backend: loadedBackend,
      });
    } catch (err) {
      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : 'ONNX decision model load failed.',
      });
    }
    return;
  }

  if (msg.type === 'CLASSIFY') {
    try {
      const pipe = await ensureClassifier(msg.modelId);
      const results: Record<string, { labels: string[]; scores: number[] }> = {};

      for (const task of msg.tasks) {
        // Clamp premise well below the 512-token BERT/DeBERTa positional limit so
        // premise + hypothesis never triggers OrtRun BroadcastIterator 512-by-N errors.
        const safePremise =
          task.premise.length > 1000 ? `${task.premise.slice(0, 1000).trimEnd()}...` : task.premise;
        const out = await pipe(safePremise, task.labels, {
          multi_label: Boolean(task.multiLabel),
          truncation: true,
          ...(task.hypothesisTemplate ? { hypothesis_template: task.hypothesisTemplate } : {}),
        });
        results[task.key] = {
          labels: Array.isArray(out.labels) ? out.labels : [],
          scores: Array.isArray(out.scores) ? out.scores : [],
        };
      }

      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: true,
        results,
        backend: loadedBackend,
      });
    } catch (err) {
      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : 'ONNX classification failed.',
      });
    }
  }
};
