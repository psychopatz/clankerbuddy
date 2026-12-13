/// <reference lib="webworker" />
import {
  env,
  InterruptableStoppingCriteria,
  pipeline,
  TextStreamer,
} from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface LoadedTextGenPipeline {
  (
    input: string | ChatMessage[],
    options?: Record<string, unknown>
  ): Promise<
    Array<{
      generated_text: string | ChatMessage[];
    }>
  >;
  tokenizer: ConstructorParameters<typeof TextStreamer>[0];
}

type WorkerRequest =
  | { type: 'LOAD'; id: string; modelId: string; dtype: 'q4f16' | 'q4' | 'q8' }
  | { type: 'ABORT'; id: string }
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
      stopSequences?: string[];
    };

let loadedKey: string | null = null;
let loadedModelId: string | null = null;
let loadedBackend: string = 'wasm';
let loadedDtype: string = 'q4';
let generatorPromise: Promise<LoadedTextGenPipeline> | null = null;

let activeJobId: string | null = null;
let activeStoppingCriteria: InterruptableStoppingCriteria | null = null;
let activeAbortedByUser = false;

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

/**
 * Detects runaway small-model repetition loops (e.g., repeating the same 30+ char phrase 3x)
 * so WASM stops early instead of burning all remaining tokens in an infinite loop.
 */
function hasRepetitionLoop(text: string): boolean {
  if (text.length < 120) return false;
  const tail = text.slice(-180);
  for (let len = 24; len <= 56; len += 8) {
    if (tail.length < len * 3) continue;
    const chunk = tail.slice(-len);
    const prev1 = tail.slice(-len * 2, -len);
    const prev2 = tail.slice(-len * 3, -len * 2);
    if (chunk === prev1 && prev1 === prev2 && chunk.trim().length >= 12) {
      return true;
    }
  }
  return false;
}

function trimAtStopSequence(text: string, stopSequences: string[]): { text: string; hit: boolean } {
  for (const seq of stopSequences) {
    if (!seq) continue;
    const idx = text.indexOf(seq);
    if (idx !== -1 && idx > 15) {
      return { text: text.slice(0, idx).trim(), hit: true };
    }
  }
  return { text, hit: false };
}

async function ensureGenerator(
  modelId: string,
  preferredDtype: 'q4f16' | 'q4' | 'q8'
): Promise<LoadedTextGenPipeline> {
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
    ): Promise<LoadedTextGenPipeline> => {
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
      return pipe as unknown as LoadedTextGenPipeline;
    };

    try {
      let pipe: LoadedTextGenPipeline;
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

  if (msg.type === 'ABORT') {
    if (activeJobId === msg.id && activeStoppingCriteria) {
      activeAbortedByUser = true;
      activeStoppingCriteria.interrupt();
    }
    return;
  }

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
    const stoppingCriteria = new InterruptableStoppingCriteria();
    activeJobId = msg.id;
    activeStoppingCriteria = stoppingCriteria;
    activeAbortedByUser = false;

    try {
      const pipe = await ensureGenerator(msg.modelId, msg.dtype);
      const maxNewTokens = Math.max(48, Math.min(512, Math.round(msg.maxNewTokens || 240)));
      const stopSequences = Array.isArray(msg.stopSequences) ? msg.stopSequences : [];

      postStatus({
        type: 'STATUS',
        state: 'generating',
        model: loadedModelId || msg.modelId,
        backend: loadedBackend,
        dtype: loadedDtype,
      });

      let accumulated = '';
      let tokensGenerated = 0;
      let firstTokenAt: number | null = null;
      let lastEmitAt = 0;
      let stoppedByGuard = false;

      const emitTokenUpdate = (force = false) => {
        const now = Date.now();
        if (!force && now - lastEmitAt < 90) return;
        lastEmitAt = now;
        const elapsedSec = firstTokenAt ? Math.max(0.15, (now - firstTokenAt) / 1000) : 0.15;
        const tokensPerSec =
          tokensGenerated > 0 ? Number((tokensGenerated / elapsedSec).toFixed(1)) : 0;
        self.postMessage({
          type: 'TOKEN',
          id: msg.id,
          text: accumulated,
          tokensGenerated,
          maxTokens: maxNewTokens,
          tokensPerSec,
          backend: loadedBackend,
          dtype: loadedDtype,
        });
      };

      const streamer = new TextStreamer(pipe.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        token_callback_function: () => {
          if (firstTokenAt === null) {
            firstTokenAt = Date.now();
          }
          tokensGenerated += 1;
          // Emit periodically even while multi-byte/subword pieces buffer
          if (tokensGenerated === 1 || tokensGenerated % 4 === 0) {
            emitTokenUpdate(false);
          }
        },
        callback_function: (chunk: string) => {
          if (!chunk) return;
          accumulated += chunk;

          if (stopSequences.length > 0) {
            const checked = trimAtStopSequence(accumulated, stopSequences);
            if (checked.hit) {
              accumulated = checked.text;
              stoppedByGuard = true;
              stoppingCriteria.interrupt();
              emitTokenUpdate(true);
              return;
            }
          }

          if (hasRepetitionLoop(accumulated)) {
            stoppedByGuard = true;
            stoppingCriteria.interrupt();
          }

          emitTokenUpdate(false);
        },
      });

      const doSample = msg.temperature > 0.05;
      const output = await pipe(msg.messages, {
        max_new_tokens: maxNewTokens,
        do_sample: doSample,
        ...(doSample ? { temperature: msg.temperature, top_p: msg.topP } : {}),
        repetition_penalty: Math.max(1.0, Math.min(1.3, msg.repPen || 1.08)),
        streamer,
        stopping_criteria: stoppingCriteria,
      });

      // Emit final flushed stream state
      emitTokenUpdate(true);

      if (activeAbortedByUser) {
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
          ok: false,
          cancelled: true,
          error: 'Cancelled',
        });
        return;
      }

      let finalText = accumulated.trim();
      if (!finalText) {
        const first = output?.[0]?.generated_text;
        if (Array.isArray(first)) {
          const lastMsg = first[first.length - 1];
          finalText = typeof lastMsg?.content === 'string' ? lastMsg.content.trim() : '';
        } else if (typeof first === 'string') {
          finalText = first.trim();
        }
      }

      if (stopSequences.length > 0 && !stoppedByGuard) {
        finalText = trimAtStopSequence(finalText, stopSequences).text;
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
        text: finalText,
        model: `${loadedModelId || msg.modelId} (${loadedBackend.toUpperCase()} ${loadedDtype})`,
      });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'ONNX LLM generation failed.';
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
        ok: false,
        error: errorMsg,
      });
    } finally {
      if (activeJobId === msg.id) {
        activeJobId = null;
        activeStoppingCriteria = null;
        activeAbortedByUser = false;
      }
    }
  }
};
