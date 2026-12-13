import type { OnnxDtype, OnnxLlmWorkerStatus } from '../../types/rpg';
import type { ChatMessage } from './promptBuilder';

type StatusListener = (status: OnnxLlmWorkerStatus) => void;

export interface OnnxStreamChunk {
  text: string;
  tokensGenerated: number;
  maxTokens: number;
  tokensPerSec: number;
  backend: string;
  dtype: string;
}

interface PendingLlmReq {
  resolve: (value: { text?: string; model?: string; backend?: string; dtype?: string }) => void;
  reject: (err: Error) => void;
  onToken?: (chunk: OnnxStreamChunk) => void;
}

let llmWorker: Worker | null = null;
let workerStatus: OnnxLlmWorkerStatus = { state: 'idle' };
const pendingRequests = new Map<string, PendingLlmReq>();
const statusListeners = new Set<StatusListener>();
let reqSeq = 0;

function emitStatus(next: OnnxLlmWorkerStatus) {
  workerStatus = next;
  for (const fn of statusListeners) {
    fn(next);
  }
}

export function subscribeOnnxLlmStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  listener(workerStatus);
  return () => statusListeners.delete(listener);
}

export function getOnnxLlmStatus(): OnnxLlmWorkerStatus {
  return workerStatus;
}

function resetWorker(reason: string) {
  if (llmWorker) {
    llmWorker.terminate();
    llmWorker = null;
  }
  for (const pending of pendingRequests.values()) {
    pending.reject(new Error(reason));
  }
  pendingRequests.clear();
}

function getOrCreateWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (llmWorker) return llmWorker;

  try {
    const worker = new Worker(new URL('../../workers/llm.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            type: 'STATUS';
            state: 'loading' | 'ready' | 'generating' | 'error';
            model: string;
            progress?: number;
            backend?: string;
            dtype?: string;
            error?: string;
          }
        | {
            type: 'TOKEN';
            id: string;
            text: string;
            tokensGenerated: number;
            maxTokens: number;
            tokensPerSec: number;
            backend: string;
            dtype: string;
          }
        | {
            type: 'RESULT';
            id: string;
            ok: boolean;
            cancelled?: boolean;
            text?: string;
            model?: string;
            backend?: string;
            dtype?: string;
            error?: string;
          };

      if (!data) return;

      if (data.type === 'STATUS') {
        emitStatus({
          state: data.state,
          model: data.model,
          progress: data.progress,
          backend: data.backend,
          dtype: data.dtype,
          error: data.error,
        });
        return;
      }

      if (data.type === 'TOKEN') {
        const pending = pendingRequests.get(data.id);
        pending?.onToken?.({
          text: data.text,
          tokensGenerated: data.tokensGenerated,
          maxTokens: data.maxTokens,
          tokensPerSec: data.tokensPerSec,
          backend: data.backend,
          dtype: data.dtype,
        });
        return;
      }

      if (data.type === 'RESULT') {
        const pending = pendingRequests.get(data.id);
        if (!pending) return;
        pendingRequests.delete(data.id);
        if (data.ok) {
          pending.resolve({
            text: data.text,
            model: data.model,
            backend: data.backend,
            dtype: data.dtype,
          });
        } else if (data.cancelled) {
          pending.reject(new DOMException('Cancelled', 'AbortError'));
        } else {
          pending.reject(new Error(data.error || 'ONNX LLM worker error.'));
        }
      }
    };

    worker.onerror = (err) => {
      const msg = err.message || 'ONNX LLM Web Worker crashed.';
      emitStatus({ state: 'error', error: msg });
      resetWorker(msg);
    };

    llmWorker = worker;
    return worker;
  } catch (err) {
    emitStatus({
      state: 'error',
      error: err instanceof Error ? err.message : 'Unable to start ONNX LLM Web Worker.',
    });
    return null;
  }
}

export async function warmupOnnxLlmModel(modelId: string, dtype: OnnxDtype): Promise<void> {
  const cleanId = modelId.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';
  if (workerStatus.state === 'ready' && workerStatus.model === cleanId) {
    return;
  }
  const worker = getOrCreateWorker();
  if (!worker) {
    throw new Error('Web Workers are not available in this browser.');
  }

  reqSeq += 1;
  const id = `onnx-load-${reqSeq}`;

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pendingRequests.delete(id);
      reject(new Error('ONNX LLM download/init timed out after 5 minutes.'));
    }, 300_000);

    pendingRequests.set(id, {
      resolve: () => {
        window.clearTimeout(timer);
        resolve();
      },
      reject: (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    });

    worker.postMessage({ type: 'LOAD', id, modelId: cleanId, dtype });
  });
}

const PREFILL_TIMEOUT_MS = 90_000;
const TOKEN_STALL_TIMEOUT_MS = 45_000;
const DOWNLOAD_TIMEOUT_MS = 300_000;
const MAX_TOTAL_GEN_MS = 360_000;

export async function generateViaOnnxLlm(params: {
  modelId: string;
  dtype: OnnxDtype;
  messages: ChatMessage[];
  maxNewTokens: number;
  temperature: number;
  topP: number;
  repPen: number;
  stopSequences?: string[];
  signal?: AbortSignal;
  onWorkerStatus?: (status: OnnxLlmWorkerStatus) => void;
  onStreamToken?: (chunk: OnnxStreamChunk) => void;
}): Promise<{ text: string; model: string }> {
  const worker = getOrCreateWorker();
  if (!worker) {
    throw new Error('Web Workers are not available in this browser.');
  }

  reqSeq += 1;
  const id = `onnx-gen-${reqSeq}`;
  const cleanId = params.modelId.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';

  return new Promise((resolve, reject) => {
    let stallTimer: number | null = null;
    let totalTimer: number | null = null;
    let abortFallbackTimer: number | null = null;
    let settled = false;
    let phase: 'loading' | 'prefill' | 'streaming' = 'loading';

    const clearTimers = () => {
      if (stallTimer !== null) {
        window.clearTimeout(stallTimer);
        stallTimer = null;
      }
      if (totalTimer !== null) {
        window.clearTimeout(totalTimer);
        totalTimer = null;
      }
      if (abortFallbackTimer !== null) {
        window.clearTimeout(abortFallbackTimer);
        abortFallbackTimer = null;
      }
    };

    const failWithTimeout = (label: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resetWorker(label);
      emitStatus({ state: 'error', model: cleanId, error: label });
      reject(new Error(label));
    };

    const armStallTimer = (ms: number, label: string) => {
      if (stallTimer !== null) {
        window.clearTimeout(stallTimer);
      }
      stallTimer = window.setTimeout(() => failWithTimeout(label), ms);
    };

    const unsub = subscribeOnnxLlmStatus((st) => {
      params.onWorkerStatus?.(st);
      if (st.state === 'loading' && phase !== 'loading') {
        phase = 'loading';
        armStallTimer(DOWNLOAD_TIMEOUT_MS, 'ONNX model download timed out after 5 minutes.');
      } else if (st.state === 'generating' && phase === 'loading') {
        phase = 'prefill';
        armStallTimer(
          PREFILL_TIMEOUT_MS,
          'Local ONNX prompt prefill stalled for 90s. Try a smaller model, shorter prompt, or enable WebGPU.'
        );
        if (totalTimer === null) {
          totalTimer = window.setTimeout(
            () => failWithTimeout('Local ONNX generation exceeded the 6-minute overall cap.'),
            MAX_TOTAL_GEN_MS
          );
        }
      }
    });

    const cleanup = () => {
      clearTimers();
      unsub();
      params.signal?.removeEventListener('abort', onAbort);
      pendingRequests.delete(id);
    };

    const onAbort = () => {
      if (settled) return;
      // Try graceful interrupt first so the downloaded model stays loaded in RAM!
      try {
        worker.postMessage({ type: 'ABORT', id });
      } catch {
        // ignore
      }
      // If the worker is mid-prefill/hung and doesn't respond within 2.5s, hard-reset it
      abortFallbackTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resetWorker('Cancelled');
          emitStatus({ state: 'idle' });
          reject(new DOMException('Cancelled', 'AbortError'));
        }
      }, 2500);
    };

    if (params.signal?.aborted) {
      settled = true;
      cleanup();
      reject(new DOMException('Cancelled', 'AbortError'));
      return;
    }
    params.signal?.addEventListener('abort', onAbort, { once: true });

    const alreadyReady = workerStatus.state === 'ready' && workerStatus.model === cleanId;
    phase = alreadyReady ? 'prefill' : 'loading';
    armStallTimer(
      alreadyReady ? PREFILL_TIMEOUT_MS : DOWNLOAD_TIMEOUT_MS,
      alreadyReady
        ? 'Local ONNX prompt prefill stalled for 90s.'
        : 'ONNX model download timed out after 5 minutes.'
    );

    pendingRequests.set(id, {
      onToken: (chunk) => {
        phase = 'streaming';
        // Reset the per-token stall watchdog on every emitted token!
        armStallTimer(
          TOKEN_STALL_TIMEOUT_MS,
          'Local ONNX generation halted (no new token for 45s).'
        );
        params.onStreamToken?.(chunk);
      },
      resolve: (val) => {
        if (settled) return;
        settled = true;
        cleanup();
        const text = (val.text || '').trim();
        if (!text) {
          reject(
            new Error('Local ONNX model returned an empty response. Try another model or prompt.')
          );
          return;
        }
        resolve({
          text,
          model: val.model || cleanId,
        });
      },
      reject: (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      },
    });

    worker.postMessage({
      type: 'GENERATE',
      id,
      modelId: cleanId,
      dtype: params.dtype,
      messages: params.messages,
      maxNewTokens: params.maxNewTokens,
      temperature: params.temperature,
      topP: params.topP,
      repPen: params.repPen,
      stopSequences: params.stopSequences,
    });
  });
}
