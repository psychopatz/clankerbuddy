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

type EmbedderFn = (
  texts: string | string[],
  options?: { pooling?: 'mean' | 'cls' | 'none'; normalize?: boolean; truncation?: boolean }
) => Promise<{ data: Float32Array | number[]; dims: number[] }>;

type WorkerRequest =
  | { type: 'LOAD'; id: string; modelId: string }
  | { type: 'EMBED'; id: string; modelId: string; texts: string[] };

let loadedModelId: string | null = null;
let loadedBackend: string = 'wasm';
let embedderPromise: Promise<EmbedderFn> | null = null;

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

async function ensurePipeline(modelId: string): Promise<EmbedderFn> {
  const cleanId =
    modelId.trim() === 'Xenova/bge-micro-v2'
      ? 'TaylorAI/bge-micro-v2'
      : modelId.trim() || 'TaylorAI/bge-micro-v2';

  if (embedderPromise && loadedModelId === cleanId) {
    return embedderPromise;
  }

  loadedModelId = cleanId;
  postStatus({ type: 'STATUS', state: 'loading', model: cleanId, progress: 5 });

  embedderPromise = (async () => {
    const hasWebGpu = await hasUsableWebGpuAdapter();

    const tryLoad = async (device: 'webgpu' | 'wasm'): Promise<EmbedderFn> => {
      const pipe = await pipeline('feature-extraction', cleanId, {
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
      return pipe as unknown as EmbedderFn;
    };

    try {
      const pipe = hasWebGpu ? await tryLoad('webgpu').catch(() => tryLoad('wasm')) : await tryLoad('wasm');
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
      embedderPromise = null;
      const msg = err instanceof Error ? err.message : 'Failed to load ONNX embedding model.';
      postStatus({ type: 'STATUS', state: 'error', model: cleanId, error: msg });
      throw err;
    }
  })();

  return embedderPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'LOAD') {
    try {
      await ensurePipeline(msg.modelId);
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
        error: err instanceof Error ? err.message : 'ONNX load failed.',
      });
    }
    return;
  }

  if (msg.type === 'EMBED') {
    try {
      const pipe = await ensurePipeline(msg.modelId);
      const vectors: number[][] = [];

      // Embed in small batches inside the worker to keep peak RAM low
      const batchSize = 8;
      for (let i = 0; i < msg.texts.length; i += batchSize) {
        const slice = msg.texts
          .slice(i, i + batchSize)
          .map((t) => (t.length > 1400 ? t.slice(0, 1400) : t));
        const output = await pipe(slice, { pooling: 'mean', normalize: true, truncation: true });
        const dims = output.dims;
        const dimSize = dims[dims.length - 1] || 384;
        const raw = output.data;
        for (let row = 0; row < slice.length; row += 1) {
          const start = row * dimSize;
          vectors.push(Array.from(raw.slice(start, start + dimSize)));
        }
      }

      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: true,
        vectors,
        backend: loadedBackend,
      });
    } catch (err) {
      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : 'ONNX embedding failed.',
      });
    }
  }
};
