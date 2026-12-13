import type { OnnxDtype, OnnxLlmWorkerStatus } from '../../types/rpg';
import type { ChatMessage } from './promptBuilder';

type StatusListener = (status: OnnxLlmWorkerStatus) => void;

interface PendingLlmReq {
  resolve: (value: { text?: string; model?: string; backend?: string; dtype?: string }) => void;
  reject: (err: Error) => void;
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
            type: 'RESULT';
            id: string;
            ok: boolean;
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

export async function generateViaOnnxLlm(params: {
  modelId: string;
  dtype: OnnxDtype;
  messages: ChatMessage[];
  maxNewTokens: number;
  temperature: number;
  topP: number;
  repPen: number;
  signal?: AbortSignal;
}): Promise<{ text: string; model: string }> {
  const worker = getOrCreateWorker();
  if (!worker) {
    throw new Error('Web Workers are not available in this browser.');
  }

  reqSeq += 1;
  const id = `onnx-gen-${reqSeq}`;
  const cleanId = params.modelId.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      pendingRequests.delete(id);
      resetWorker('Cancelled');
      emitStatus({ state: 'idle' });
      reject(new DOMException('Cancelled', 'AbortError'));
    };

    if (params.signal?.aborted) {
      onAbort();
      return;
    }
    params.signal?.addEventListener('abort', onAbort, { once: true });

    const timer = window.setTimeout(() => {
      params.signal?.removeEventListener('abort', onAbort);
      pendingRequests.delete(id);
      reject(new Error('Local ONNX LLM generation timed out after 3 minutes.'));
    }, 180_000);

    pendingRequests.set(id, {
      resolve: (val) => {
        window.clearTimeout(timer);
        params.signal?.removeEventListener('abort', onAbort);
        const text = (val.text || '').trim();
        if (!text) {
          reject(new Error('Local ONNX model returned an empty response. Try another model or prompt.'));
          return;
        }
        resolve({
          text,
          model: val.model || cleanId,
        });
      },
      reject: (err) => {
        window.clearTimeout(timer);
        params.signal?.removeEventListener('abort', onAbort);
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
    });
  });
}
