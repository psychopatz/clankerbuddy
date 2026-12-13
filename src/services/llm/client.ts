import { ONNX_LLM_MODEL_PRESETS } from '../../data/presets';
import type { AiJobStatus, LlmSettings, ModelOption } from '../../types/rpg';
import { HORDE_API_BASE, HORDE_CLIENT_AGENT, normalizeHordeApiKey } from '../horde/auth';
import { generateViaOnnxLlm } from './onnxClient';
import type { ChatMessage } from './promptBuilder';

const POLL_INTERVAL_MS = 2500;
const MAX_WAIT_MS = 180_000;

interface HordeModelRaw {
  name: string;
  count: number;
  queued: number;
  eta: number;
}

interface HordeAsyncResponse {
  id: string;
  message?: string;
}

interface HordeStatusResponse {
  processing: number;
  done: boolean;
  faulted: boolean;
  wait_time: number;
  queue_position: number;
  is_possible: boolean;
  generations?: { text: string; model: string }[];
}

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

export function getActiveModelLabel(settings: LlmSettings): string {
  if (settings.provider === 'onnx') {
    const model = settings.onnxModel.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';
    const short = model.includes('/') ? model.split('/').pop()! : model;
    return `ONNX · ${short}`;
  }
  if (settings.provider === 'openai-compat') {
    return settings.openaiModel.trim() || 'Unset Model';
  }
  if (settings.hordeModels.length === 0) {
    return 'AI Horde (Auto)';
  }
  if (settings.hordeModels.length === 1) {
    return settings.hordeModels[0];
  }
  return `${settings.hordeModels[0]} (+${settings.hordeModels.length - 1})`;
}

export async function fetchAvailableModels(settings: LlmSettings): Promise<ModelOption[]> {
  if (settings.provider === 'onnx') {
    return ONNX_LLM_MODEL_PRESETS.map((m) => ({
      id: m.id,
      label: m.label,
      provider: 'onnx' as const,
      meta: m.sizeLabel,
    }));
  }

  if (settings.provider === 'horde') {
    const res = await fetch(`${HORDE_API_BASE}/status/models?type=text`, {
      headers: {
        'Client-Agent': HORDE_CLIENT_AGENT,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`AI Horde model list failed (${res.status})`);
    }
    const data = (await res.json()) as HordeModelRaw[];
    return data
      .filter((m) => m.count > 0)
      .sort((a, b) => b.count - a.count || a.eta - b.eta)
      .map((m) => ({
        id: m.name,
        label: m.name,
        provider: 'horde' as const,
        meta: `${m.count}w · ${m.queued}q · ~${m.eta}s`,
      }));
  }

  const base = normalizeBaseUrl(settings.openaiBaseUrl);
  if (!base) {
    throw new Error('Enter an OpenAI-compatible Base URL first.');
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (settings.openaiApiKey.trim()) {
    headers.Authorization = `Bearer ${settings.openaiApiKey.trim()}`;
  }

  const res = await fetch(`${base}/models`, { headers });
  if (!res.ok) {
    let detail = `Model list failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { message?: string }; message?: string };
      detail = body.error?.message || body.message || detail;
    } catch {
      // keep status message
    }
    throw new Error(detail);
  }

  const json = (await res.json()) as { data?: { id: string; name?: string }[] } | { id: string }[];
  const list = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : [];

  return list
    .filter((item) => item && typeof item.id === 'string' && item.id.trim().length > 0)
    .map((item) => ({
      id: item.id,
      label: 'name' in item && item.name ? `${item.name} (${item.id})` : item.id,
      provider: 'openai-compat' as const,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function cancelHordeJob(jobId: string, apiKey: string): Promise<void> {
  try {
    await fetch(`${HORDE_API_BASE}/generate/text/status/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
      headers: {
        'Client-Agent': HORDE_CLIENT_AGENT,
        apikey: normalizeHordeApiKey(apiKey),
      },
    });
  } catch {
    // Best-effort cancellation
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Cancelled', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Cancelled', 'AbortError'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface GenerateGmParams {
  prompt: string;
  messages: ChatMessage[];
  stopSequences: string[];
  settings: LlmSettings;
  signal?: AbortSignal;
  onStatus: (status: AiJobStatus) => void;
}

export interface GenerateGmResult {
  text: string;
  model: string;
}

async function generateViaHorde({
  prompt,
  stopSequences,
  settings,
  signal,
  onStatus,
}: GenerateGmParams): Promise<GenerateGmResult> {
  const apiKey = normalizeHordeApiKey(settings.hordeApiKey);
  onStatus({ state: 'queued', model: getActiveModelLabel(settings) });

  const body: Record<string, unknown> = {
    prompt,
    params: {
      max_context_length: settings.maxContextLength,
      max_length: settings.maxLength,
      temperature: settings.temperature,
      rep_pen: settings.repPen,
      top_p: settings.topP,
      stop_sequence: stopSequences,
      n: 1,
    },
    trusted_workers: false,
    slow_workers: true,
    allow_downgrade: true,
  };

  if (settings.hordeModels.length > 0) {
    body.models = settings.hordeModels;
  }

  const submitRes = await fetch(`${HORDE_API_BASE}/generate/text/async`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Client-Agent': HORDE_CLIENT_AGENT,
      apikey: apiKey,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!submitRes.ok) {
    let detail = `AI Horde submit failed (${submitRes.status})`;
    try {
      const errJson = (await submitRes.json()) as { message?: string };
      if (errJson.message) detail = errJson.message;
    } catch {
      // keep status
    }
    throw new Error(detail);
  }

  const submitted = (await submitRes.json()) as HordeAsyncResponse;
  const jobId = submitted.id;
  const startedAt = Date.now();
  onStatus({ state: 'queued', jobId, model: getActiveModelLabel(settings) });

  try {
    while (true) {
      if (signal?.aborted) {
        await cancelHordeJob(jobId, apiKey);
        throw new DOMException('Cancelled', 'AbortError');
      }

      if (Date.now() - startedAt > MAX_WAIT_MS) {
        await cancelHordeJob(jobId, apiKey);
        throw new Error('AI Horde request timed out after 3 minutes. Pick a faster model or retry.');
      }

      await sleep(POLL_INTERVAL_MS, signal);

      const pollRes = await fetch(
        `${HORDE_API_BASE}/generate/text/status/${encodeURIComponent(jobId)}`,
        {
          headers: {
            'Client-Agent': HORDE_CLIENT_AGENT,
            Accept: 'application/json',
          },
          signal,
        }
      );

      if (!pollRes.ok) {
        throw new Error(`AI Horde status poll failed (${pollRes.status})`);
      }

      const status = (await pollRes.json()) as HordeStatusResponse;
      if (status.faulted) {
        throw new Error('AI Horde worker faulted while generating. Please retry.');
      }
      if (status.is_possible === false) {
        await cancelHordeJob(jobId, apiKey);
        throw new Error(
          'No active AI Horde workers can fulfill the selected model/context size right now. Switch model or clear the filter.'
        );
      }

      if (status.done) {
        const first = status.generations?.[0];
        const text = first?.text?.trim() ?? '';
        if (!text) {
          throw new Error('AI Horde returned an empty response. Try regenerating.');
        }
        return {
          text,
          model: first?.model || 'AI Horde',
        };
      }

      onStatus({
        state: status.processing > 0 ? 'generating' : 'queued',
        jobId,
        queuePosition: status.queue_position,
        waitTime: status.wait_time,
        model: getActiveModelLabel(settings),
      });
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      await cancelHordeJob(jobId, apiKey);
    }
    throw err;
  }
}

async function generateViaOpenAiCompat({
  messages,
  stopSequences,
  settings,
  signal,
  onStatus,
}: GenerateGmParams): Promise<GenerateGmResult> {
  const base = normalizeBaseUrl(settings.openaiBaseUrl);
  if (!base) {
    throw new Error('OpenAI-compatible Base URL is empty. Configure it in AI Backend settings.');
  }
  const model = settings.openaiModel.trim();
  if (!model) {
    throw new Error('No model selected. Pick or enter a model ID in AI Backend settings.');
  }

  onStatus({ state: 'generating', model });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.openaiApiKey.trim()) {
    headers.Authorization = `Bearer ${settings.openaiApiKey.trim()}`;
  }
  if (base.includes('openrouter.ai') && typeof window !== 'undefined') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'ClankerBuddy';
  }

  const payload: Record<string, unknown> = {
    model,
    messages,
    max_tokens: settings.maxLength,
    temperature: settings.temperature,
    top_p: settings.topP,
    stream: false,
  };

  if (stopSequences.length > 0) {
    payload.stop = stopSequences.slice(0, 4);
  }

  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      `Could not reach ${base}/chat/completions (network or CORS blocked). Ensure the endpoint allows browser CORS.`
    );
  }

  if (!res.ok) {
    let detail = `LLM API error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string }; message?: string };
      detail = errJson.error?.message || errJson.message || detail;
    } catch {
      // keep status
    }
    throw new Error(detail);
  }

  const data = (await res.json()) as {
    model?: string;
    choices?: { message?: { content?: string }; text?: string }[];
  };

  const text = (data.choices?.[0]?.message?.content ?? data.choices?.[0]?.text ?? '').trim();

  if (!text) {
    throw new Error('The LLM endpoint returned an empty response.');
  }

  return {
    text,
    model: data.model || model,
  };
}

export async function generateGmResponse(params: GenerateGmParams): Promise<GenerateGmResult> {
  if (params.settings.provider === 'onnx') {
    const modelId = params.settings.onnxModel.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';
    params.onStatus({
      state: 'generating',
      model: `ONNX · ${modelId.split('/').pop() || modelId}`,
      provider: 'onnx',
    });
    return generateViaOnnxLlm({
      modelId,
      dtype: params.settings.onnxDtype || 'q4f16',
      messages: params.messages,
      maxNewTokens: params.settings.maxLength,
      temperature: params.settings.temperature,
      topP: params.settings.topP,
      repPen: params.settings.repPen,
      signal: params.signal,
    });
  }
  if (params.settings.provider === 'openai-compat') {
    return generateViaOpenAiCompat(params);
  }
  return generateViaHorde(params);
}
