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
  onWorkerStatus?: (status: OnnxLlmWorkerStatus) => void;
}): Promise<{ text: string; model: string }> {
  const worker = getOrCreateWorker();
  if (!worker) {
    throw new Error('Web Workers are not available in this browser.');
  }

  reqSeq += 1;
  const id = `onnx-gen-${reqSeq}`;
  const cleanId = params.modelId.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';

  return new Promise((resolve, reject) => {
    let timer: number | null = null;
    let phase: 'loading' | 'generating' = 'loading';

    const armTimer = (ms: number, label: string) => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        cleanup();
        resetWorker(label);
        emitStatus({ state: 'error', model: cleanId, error: label });
        reject(new Error(label));
      }, ms);
    };

    const unsub = subscribeOnnxLlmStatus((st) => {
      params.onWorkerStatus?.(st);
      if (st.state === 'loading' && phase !== 'loading') {
        phase = 'loading';
        armTimer(300_000, 'ONNX model download timed out after 5 minutes.');
      } else if (st.state === 'generating' && phase !== 'generating') {
        phase = 'generating';
        armTimer(
          180_000,
          'Local ONNX generation timed out after 3 minutes. Try a smaller model or enable WebGPU.'
        );
      }
    });

    const cleanup = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      unsub();
      params.signal?.removeEventListener('abort', onAbort);
      pendingRequests.delete(id);
    };

    const onAbort = () => {
      cleanup();
      resetWorker('Cancelled');
      emitStatus({ state: 'idle' });
      reject(new DOMException('Cancelled', 'AbortError'));
    };

    if (params.signal?.aborted) {
      onAbort();
      return;
    }
    params.signal?.addEventListener('abort', onAbort, { once: true });

    // Start with a 5-minute budget if model still needs downloading, or 3 minutes if already loaded
    const alreadyReady = workerStatus.state === 'ready' && workerStatus.model === cleanId;
    phase = alreadyReady ? 'generating' : 'loading';
    armTimer(
      alreadyReady ? 180_000 : 300_000,
      alreadyReady
        ? 'Local ONNX generation timed out after 3 minutes.'
        : 'ONNX model download timed out after 5 minutes.'
    );

    pendingRequests.set(id, {
      resolve: (val) => {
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
    });
  });
}
