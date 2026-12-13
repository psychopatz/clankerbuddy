/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

type GeneratorFn = (
  input: string | ChatMessage[],
  options?: Record<string, unknown>
) => Promise<
  Array<{
    generated_text: string | ChatMessage[];
  }>
>;

type WorkerRequest =
  | { type: 'LOAD'; id: string; modelId: string; dtype: 'q4f16' | 'q4' | 'q8' }
  | {
      type: 'GENERATE';
      id: string;
      modelId: string;
      dtype: 'q4f16' | 'q4' | 'q8';
      messages: ChatMessage[];
      maxNewTokens: number;
      temperature: number;
      topP: number;
      repPen: number;
    };

let loadedKey: string | null = null;
let loadedModelId: string | null = null;
let loadedBackend: string = 'wasm';
let loadedDtype: string = 'q4';
let generatorPromise: Promise<GeneratorFn> | null = null;

function postStatus(payload: {
  type: 'STATUS';
  state: 'loading' | 'ready' | 'generating' | 'error';
  model: string;
  progress?: number;
  backend?: string;
  dtype?: string;
  error?: string;
}) {
  self.postMessage(payload);
}

async function ensureGenerator(
  modelId: string,
  preferredDtype: 'q4f16' | 'q4' | 'q8'
): Promise<GeneratorFn> {
  const rawId = modelId.trim();
  const cleanId =
    rawId === 'onnx-community/SmolLM2-360M-Instruct'
      ? 'HuggingFaceTB/SmolLM2-360M-Instruct'
      : rawId === 'onnx-community/SmolLM2-135M-Instruct'
        ? 'HuggingFaceTB/SmolLM2-135M-Instruct'
        : rawId || 'onnx-community/Qwen2.5-0.5B-Instruct';
  const cacheKey = `${cleanId}::${preferredDtype}`;

  if (generatorPromise && loadedKey === cacheKey) {
    return generatorPromise;
  }

  loadedKey = cacheKey;
  loadedModelId = cleanId;
  postStatus({
    type: 'STATUS',
    state: 'loading',
    model: cleanId,
    progress: 3,
    dtype: preferredDtype,
  });

  generatorPromise = (async () => {
    const hasWebGpu =
      typeof navigator !== 'undefined' &&
      'gpu' in navigator &&
      Boolean((navigator as Navigator & { gpu?: unknown }).gpu);

    const tryLoad = async (
      device: 'webgpu' | 'wasm',
      dtype: 'q4f16' | 'q4' | 'q8'
    ): Promise<GeneratorFn> => {
      const pipe = await pipeline('text-generation', cleanId, {
        device,
        dtype,
        progress_callback: (info: { status?: string; progress?: number }) => {
          if (typeof info.progress === 'number' && Number.isFinite(info.progress)) {
            postStatus({
              type: 'STATUS',
              state: 'loading',
              model: cleanId,
              progress: Math.max(1, Math.min(99, Math.round(info.progress))),
              backend: device,
              dtype,
            });
          }
        },
      });
      loadedBackend = device;
      loadedDtype = dtype;
      return pipe as unknown as GeneratorFn;
    };

    try {
      let pipe: GeneratorFn;
      if (hasWebGpu) {
        pipe = await tryLoad('webgpu', preferredDtype)
          .catch(() => tryLoad('webgpu', 'q4'))
          .catch(() => tryLoad('wasm', preferredDtype === 'q4f16' ? 'q4' : preferredDtype));
      } else {
        const wasmDtype = preferredDtype === 'q4f16' ? 'q4' : preferredDtype;
        pipe = await tryLoad('wasm', wasmDtype).catch(() => tryLoad('wasm', 'q8'));
      }

      postStatus({
        type: 'STATUS',
        state: 'ready',
        model: cleanId,
        progress: 100,
        backend: loadedBackend,
        dtype: loadedDtype,
      });
      return pipe;
    } catch (err) {
      loadedKey = null;
      loadedModelId = null;
      generatorPromise = null;
      const msg = err instanceof Error ? err.message : 'Failed to load local ONNX LLM.';
      postStatus({ type: 'STATUS', state: 'error', model: cleanId, error: msg });
      throw err;
    }
  })();

  return generatorPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'LOAD') {
    try {
      await ensureGenerator(msg.modelId, msg.dtype);
      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: true,
        backend: loadedBackend,
        dtype: loadedDtype,
      });
    } catch (err) {
      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : 'ONNX LLM load failed.',
      });
    }
    return;
  }

  if (msg.type === 'GENERATE') {
    try {
      const pipe = await ensureGenerator(msg.modelId, msg.dtype);
      postStatus({
        type: 'STATUS',
        state: 'generating',
        model: loadedModelId || msg.modelId,
        backend: loadedBackend,
        dtype: loadedDtype,
      });

      const doSample = msg.temperature > 0.05;
      const output = await pipe(msg.messages, {
        max_new_tokens: Math.max(48, Math.min(512, Math.round(msg.maxNewTokens || 240))),
        do_sample: doSample,
        ...(doSample ? { temperature: msg.temperature, top_p: msg.topP } : {}),
        repetition_penalty: Math.max(1.0, Math.min(1.3, msg.repPen || 1.08)),
      });

      const first = output?.[0]?.generated_text;
      let text = '';
      if (Array.isArray(first)) {
        const lastMsg = first[first.length - 1];
        text = typeof lastMsg?.content === 'string' ? lastMsg.content.trim() : '';
      } else if (typeof first === 'string') {
        text = first.trim();
      }

      postStatus({
        type: 'STATUS',
        state: 'ready',
        model: loadedModelId || msg.modelId,
        progress: 100,
        backend: loadedBackend,
        dtype: loadedDtype,
      });

      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: true,
        text,
        model: `${loadedModelId || msg.modelId} (${loadedBackend.toUpperCase()} ${loadedDtype})`,
      });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'ONNX LLM generation failed.';
      postStatus({
        type: 'STATUS',
        state: 'ready',
        model: loadedModelId || msg.modelId,
        backend: loadedBackend,
        dtype: loadedDtype,
      });
      self.postMessage({
        type: 'RESULT',
        id: msg.id,
        ok: false,
        error: errorMsg,
      });
    }
  }
};
