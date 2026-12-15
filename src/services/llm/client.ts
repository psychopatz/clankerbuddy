import { ONNX_LLM_MODEL_PRESETS } from '../../data/presets';
import type { AiJobStatus, LlmSettings, ModelOption } from '../../types/rpg';
import { HORDE_API_BASE, HORDE_CLIENT_AGENT, normalizeHordeApiKey } from '../horde/auth';
import { isOnnxModelCached } from '../storage/onnxCache';
import { synthesizeEngineOnlyNarration } from './engineOnlyNarrator';
import { generateViaOnnxLlm } from './onnxClient';
import type { ChatMessage } from './promptBuilder';
import { extractReasoningAndContent } from './reasoning';

const HORDE_OAI_BASE = 'https://oai.aihorde.net/v1';
let hordeOaiCooldownUntil = 0;
const POLL_INTERVAL_MS = 2500;
const MAX_WAIT_MS = 180_000;
const OPENAI_TIMEOUT_MS = 120_000;

export interface HordeModelRaw {
  name: string;
  count: number;
  queued: number;
  eta: number;
}

const HORDE_TEXT_MODELS_CACHE_MS = 45_000;
let cachedHordeTextModels: { fetchedAt: number; models: HordeModelRaw[] } | null = null;

/**
 * Classifies whether an AI Horde text model is a sub-7B / tiny / debug worker
 * (e.g., 0.5B, 0.6B, 1B, 2B, 3B, 4B, E2B, debug-*) that tends to lose coherence
 * unless Fast Mode is explicitly enabled.
 */
export function isSmallOrDebugHordeModel(modelName: string): boolean {
  const lower = modelName.toLowerCase();
  if (/(?:^|[/_\-\s])(debug|test|tiny|nano|smollm|pythia|gpt2|opt-)/i.test(lower)) {
    return true;
  }
  // Match explicit parameter sizes like 0.5b, 0.6b, 1b, 1.5b, 2b, 3b, 4b, e2b, e4b, 360m, 500m
  const millionMatch = /(?:^|[/_\-\s])(\d{2,4})m(?:[/_\-\s.]|$)/i.exec(lower);
  if (millionMatch) {
    return true;
  }
  const billionMatch = /(?:^|[/_\-\s])e?(\d+(?:\.\d+)?)b(?:[/_\-\s.]|$)/i.exec(lower);
  if (billionMatch) {
    const sizeB = parseFloat(billionMatch[1]);
    if (Number.isFinite(sizeB) && sizeB > 0 && sizeB < 7) {
      return true;
    }
  }
  return false;
}

export function selectHordeAutoModels(params: {
  liveModels: HordeModelRaw[];
  fastMode: boolean;
  preferredModel?: string | null;
  excludedModels?: string[];
}): { models: string[]; usedFastFallback: boolean } {
  const excluded = new Set((params.excludedModels ?? []).map((m) => m.trim().toLowerCase()));
  const online = params.liveModels.filter(
    (m) => m.count > 0 && !excluded.has(m.name.trim().toLowerCase())
  );

  if (online.length === 0) {
    return { models: [], usedFastFallback: false };
  }

  // Rank by fast ETA + worker capacity
  const rank = (list: HordeModelRaw[]) =>
    [...list].sort((a, b) => {
      const scoreA = a.eta - Math.min(30, a.count * 6) + (a.queued || 0) * 4;
      const scoreB = b.eta - Math.min(30, b.count * 6) + (b.queued || 0) * 4;
      return scoreA - scoreB || b.count - a.count;
    });

  const qualityPool = online.filter((m) => !isSmallOrDebugHordeModel(m.name));
  const targetPool = params.fastMode
    ? online
    : qualityPool.length > 0
      ? qualityPool
      : online;

  const usedFastFallback = !params.fastMode && qualityPool.length === 0;
  const ranked = rank(targetPool).map((m) => m.name);

  // Honor session-sticky preferred model first if still online & eligible
  const preferred = params.preferredModel?.trim();
  if (preferred && targetPool.some((m) => m.name === preferred)) {
    const others = ranked.filter((name) => name !== preferred);
    return {
      models: [preferred, ...others.slice(0, 3)],
      usedFastFallback,
    };
  }

  return {
    models: ranked.slice(0, 4),
    usedFastFallback,
  };
}

async function fetchLiveHordeTextModels(signal?: AbortSignal): Promise<HordeModelRaw[]> {
  if (
    cachedHordeTextModels &&
    Date.now() - cachedHordeTextModels.fetchedAt < HORDE_TEXT_MODELS_CACHE_MS
  ) {
    return cachedHordeTextModels.models;
  }

  try {
    const res = await fetch(`${HORDE_API_BASE}/status/models?type=text`, {
      headers: {
        'Client-Agent': HORDE_CLIENT_AGENT,
        Accept: 'application/json',
      },
      signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as HordeModelRaw[];
    cachedHordeTextModels = { fetchedAt: Date.now(), models: data };
    return data;
  } catch {
    return cachedHordeTextModels?.models ?? [];
  }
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
  if (settings.provider === 'engine-only') {
    return 'Engine Only (No LLM)';
  }
  if (settings.provider === 'onnx') {
    const model = settings.onnxModel.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';
    const short = model.includes('/') ? model.split('/').pop()! : model;
    return `ONNX · ${short}`;
  }
  if (settings.provider === 'openai-compat') {
    return settings.openaiModel.trim() || 'Unset Model';
  }
  if (settings.hordeModels.length === 0) {
    return settings.hordeFastMode ? 'AI Horde (Fast <7B)' : 'AI Horde (Auto 7B+)';
  }
  if (settings.hordeModels.length === 1) {
    return settings.hordeModels[0];
  }
  return `${settings.hordeModels[0]} (+${settings.hordeModels.length - 1})`;
}

export async function fetchAvailableModels(settings: LlmSettings): Promise<ModelOption[]> {
  if (settings.provider === 'engine-only') {
    return [
      {
        id: 'engine-only',
        label: 'Engine Only (No LLM · 0ms)',
        provider: 'engine-only',
        meta: '0ms deterministic benchmark narrator',
      },
    ];
  }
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
  preferredModel?: string | null;
  excludedModels?: string[];
  signal?: AbortSignal;
  onStatus: (status: AiJobStatus) => void;
}

export interface GenerateGmResult {
  text: string;
  model: string;
  reasoning?: string;
}

async function pollHordeTextJob(params: {
  jobId: string;
  apiKey: string;
  modelLabel: string;
  startedAt: number;
  resumed?: boolean;
  signal?: AbortSignal;
  onStatus: (status: AiJobStatus) => void;
}): Promise<GenerateGmResult> {
  const { jobId, apiKey, modelLabel, startedAt, resumed, signal, onStatus } = params;

  onStatus({
    state: 'queued',
    jobId,
    model: modelLabel,
    provider: 'horde',
    phaseLabel: resumed
      ? 'Resuming AI Horde job after reload...'
      : 'Queued on AI Horde — waiting for worker...',
    startedAt,
    timeoutMs: MAX_WAIT_MS,
  });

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

      if (!resumed || Date.now() - startedAt > 500) {
        await sleep(POLL_INTERVAL_MS, signal);
      }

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

      if (pollRes.status === 404) {
        throw new Error('Previous AI Horde job expired on the server. Click Retry Fresh.');
      }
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

      const isProcessing = status.processing > 0;
      onStatus({
        state: isProcessing ? 'generating' : 'queued',
        jobId,
        queuePosition: status.queue_position,
        waitTime: status.wait_time,
        model: modelLabel,
        provider: 'horde',
        phaseLabel: isProcessing
          ? 'AI Horde worker is generating tokens...'
          : `In AI Horde queue (#${status.queue_position} · ~${status.wait_time}s ETA)`,
        startedAt,
        timeoutMs: MAX_WAIT_MS,
      });
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      await cancelHordeJob(jobId, apiKey);
    }
    throw err;
  }
}

export async function resumeHordeTextJob(params: {
  jobId: string;
  hordeApiKey: string;
  modelLabel: string;
  signal?: AbortSignal;
  onStatus: (status: AiJobStatus) => void;
}): Promise<GenerateGmResult> {
  return pollHordeTextJob({
    jobId: params.jobId,
    apiKey: normalizeHordeApiKey(params.hordeApiKey),
    modelLabel: params.modelLabel || 'AI Horde',
    startedAt: Date.now(),
    resumed: true,
    signal: params.signal,
    onStatus: params.onStatus,
  });
}

async function generateViaHordeOaiStream(params: {
  messages: ChatMessage[];
  stopSequences: string[];
  settings: LlmSettings;
  apiKey: string;
  targetModels: string[];
  allowDowngrade: boolean;
  modelLabel: string;
  startedAt: number;
  signal?: AbortSignal;
  onStatus: (status: AiJobStatus) => void;
}): Promise<GenerateGmResult> {
  const {
    messages,
    stopSequences,
    settings,
    apiKey,
    targetModels,
    allowDowngrade,
    modelLabel,
    startedAt,
    signal,
    onStatus,
  } = params;

  const payload: Record<string, unknown> = {
    model: targetModels[0] || 'auto',
    messages,
    max_tokens: settings.maxLength,
    temperature: settings.temperature,
    top_p: settings.topP,
    stream: true,
    horde: {
      include_reasoning: true,
      allow_downgrade: allowDowngrade,
      trusted_workers: false,
      slow_workers: true,
      ...(targetModels.length > 0 ? { models: targetModels.slice(0, 5) } : {}),
    },
  };
  if (stopSequences.length > 0) {
    payload.stop = stopSequences.slice(0, 4);
  }

  const timeoutCtrl = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => timeoutCtrl.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutCtrl.abort();
  }, MAX_WAIT_MS);

  let res: Response;
  try {
    res = await fetch(`${HORDE_OAI_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'Client-Agent': HORDE_CLIENT_AGENT,
      },
      body: JSON.stringify(payload),
      signal: timeoutCtrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
    if (signal?.aborted || (!timedOut && err instanceof DOMException && err.name === 'AbortError')) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    throw err;
  }

  if (!res.ok) {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
    throw new Error(`Horde OAI HTTP ${res.status}`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/event-stream') && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';
    let accumulated = '';
    let accumulatedReasoning = '';
    let resolvedModel = targetModels[0] || modelLabel || 'AI Horde';
    let chunkCount = 0;
    let firstTokenAt: number | null = null;
    let lastEmitAt = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr || payloadStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payloadStr) as {
              model?: string;
              choices?: {
                delta?: { content?: string; reasoning_content?: string; reasoning?: string };
                text?: string;
              }[];
            };
            if (parsed.model) resolvedModel = parsed.model;
            const deltaContent =
              parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.text ?? '';
            const deltaReasoning =
              parsed.choices?.[0]?.delta?.reasoning_content ??
              parsed.choices?.[0]?.delta?.reasoning ??
              '';
            if (deltaContent || deltaReasoning) {
              if (firstTokenAt === null) firstTokenAt = Date.now();
              if (deltaContent) accumulated += deltaContent;
              if (deltaReasoning) accumulatedReasoning += deltaReasoning;
              chunkCount += 1;
              const now = Date.now();
              if (now - lastEmitAt >= 90) {
                lastEmitAt = now;
                const elapsedSec = Math.max(0.15, (now - firstTokenAt) / 1000);
                const approxTokens = Math.max(
                  chunkCount,
                  Math.ceil((accumulated.length + accumulatedReasoning.length) / 3.8)
                );
                const split = extractReasoningAndContent(accumulated, accumulatedReasoning);
                const activelyThinking =
                  split.isThinkingOpen || (!split.content && split.reasoning.length > 0);
                onStatus({
                  state: 'generating',
                  model: resolvedModel,
                  provider: 'horde',
                  phaseLabel: activelyThinking
                    ? `Game Master is thinking (${resolvedModel})...`
                    : `Streaming from AI Horde (${resolvedModel})...`,
                  partialText: split.content,
                  tokensGenerated: approxTokens,
                  maxTokens: settings.maxLength,
                  tokensPerSec: Number((approxTokens / elapsedSec).toFixed(1)),
                  progress: Math.min(
                    96,
                    Math.round((approxTokens / Math.max(1, settings.maxLength)) * 100)
                  ),
                  startedAt,
                  timeoutMs: MAX_WAIT_MS,
                });
              }
            }
          } catch {
            // Ignore SSE keep-alives / partial frames
          }
        }
      }
    } catch (err) {
      if (signal?.aborted || (!timedOut && err instanceof DOMException && err.name === 'AbortError')) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    }

    const split = extractReasoningAndContent(accumulated, accumulatedReasoning);
    if (!split.content) {
      throw new Error(
        split.reasoning
          ? 'AI Horde worker used all tokens thinking without finishing story prose.'
          : 'AI Horde streaming returned an empty response.'
      );
    }
    return {
      text: split.content,
      model: resolvedModel,
      ...(split.reasoning ? { reasoning: split.reasoning } : {}),
    };
  }

  clearTimeout(timer);
  signal?.removeEventListener('abort', onExternalAbort);
  const data = (await res.json()) as {
    model?: string;
    choices?: {
      message?: { content?: string; reasoning_content?: string; reasoning?: string };
      text?: string;
    }[];
  };
  const rawMsg = data.choices?.[0]?.message?.content ?? data.choices?.[0]?.text ?? '';
  const rawReason =
    data.choices?.[0]?.message?.reasoning_content ?? data.choices?.[0]?.message?.reasoning ?? '';
  const split = extractReasoningAndContent(rawMsg, rawReason);
  if (!split.content) {
    throw new Error('AI Horde OAI returned an empty response.');
  }
  return {
    text: split.content,
    model: data.model || targetModels[0] || 'AI Horde',
    ...(split.reasoning ? { reasoning: split.reasoning } : {}),
  };
}

async function generateViaHorde({
  prompt,
  messages,
  stopSequences,
  settings,
  preferredModel,
  excludedModels,
  signal,
  onStatus,
}: GenerateGmParams): Promise<GenerateGmResult> {
  const apiKey = normalizeHordeApiKey(settings.hordeApiKey);
  const startedAt = Date.now();

  let targetModels: string[] = [];
  let allowDowngrade = Boolean(settings.hordeFastMode);
  let phaseLabel = 'Connecting to AI Horde stream...';
  let modelLabel = getActiveModelLabel(settings);

  if (settings.hordeModels.length > 0) {
    const excluded = new Set((excludedModels ?? []).map((m) => m.trim().toLowerCase()));
    const remaining = settings.hordeModels.filter((m) => !excluded.has(m.trim().toLowerCase()));
    targetModels = remaining.length > 0 ? remaining : settings.hordeModels;
    allowDowngrade = Boolean(settings.hordeFastMode);
  } else {
    const live = await fetchLiveHordeTextModels(signal);
    const picked = selectHordeAutoModels({
      liveModels: live,
      fastMode: Boolean(settings.hordeFastMode),
      preferredModel,
      excludedModels,
    });
    targetModels = picked.models;
    if (targetModels.length > 0) {
      modelLabel = `${targetModels[0]}${targetModels.length > 1 ? ` (+${targetModels.length - 1})` : ''}`;
      if (picked.usedFastFallback) {
        phaseLabel = 'No 7B+ Horde workers online — falling back to available worker...';
        allowDowngrade = true;
      } else if (preferredModel && targetModels[0] === preferredModel) {
        phaseLabel = `Streaming sticky session model (${preferredModel})...`;
      }
    }
  }

  onStatus({
    state: 'queued',
    model: modelLabel,
    provider: 'horde',
    phaseLabel,
    startedAt,
    timeoutMs: MAX_WAIT_MS,
  });

  // Primary AI Horde path: official OpenAI-compatible SSE streaming endpoint (skip for 10m if it recently rejected with 4xx)
  if (messages && messages.length > 0 && Date.now() >= hordeOaiCooldownUntil) {
    try {
      return await generateViaHordeOaiStream({
        messages,
        stopSequences,
        settings,
        apiKey,
        targetModels,
        allowDowngrade,
        modelLabel,
        startedAt,
        signal,
        onStatus,
      });
    } catch (err) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      // Back off from oai.aihorde.net for 10 minutes after a rejection so we don't spam HTTP 400s on every call
      hordeOaiCooldownUntil = Date.now() + 10 * 60 * 1000;
      // Transparent fallback to legacy v2 async polling if oai.aihorde.net is unreachable or rejects
      onStatus({
        state: 'queued',
        model: modelLabel,
        provider: 'horde',
        phaseLabel: 'Switching to AI Horde async queue...',
        startedAt,
        timeoutMs: MAX_WAIT_MS,
      });
    }
  }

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
    allow_downgrade: allowDowngrade,
  };

  if (targetModels.length > 0) {
    body.models = targetModels;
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
  return pollHordeTextJob({
    jobId: submitted.id,
    apiKey,
    modelLabel,
    startedAt,
    signal,
    onStatus,
  });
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

  const startedAt = Date.now();
  const hostLabel = base.replace(/^https?:\/\//, '').split('/')[0] || base;
  onStatus({
    state: 'generating',
    model,
    provider: 'openai-compat',
    phaseLabel: `Waiting on ${hostLabel}...`,
    startedAt,
    timeoutMs: OPENAI_TIMEOUT_MS,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.openaiApiKey.trim()) {
    headers.Authorization = `Bearer ${settings.openaiApiKey.trim()}`;
  }
  if (base.includes('openrouter.ai') && typeof window !== 'undefined') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'ClankersRealm';
  }

  const payload: Record<string, unknown> = {
    model,
    messages,
    max_tokens: settings.maxLength,
    temperature: settings.temperature,
    top_p: settings.topP,
    stream: true,
  };

  if (stopSequences.length > 0) {
    payload.stop = stopSequences.slice(0, 4);
  }

  const timeoutCtrl = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => timeoutCtrl.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutCtrl.abort();
  }, OPENAI_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: timeoutCtrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
    if (timedOut) {
      throw new Error(
        `Endpoint ${hostLabel} timed out after ${Math.round(OPENAI_TIMEOUT_MS / 1000)}s without responding.`
      );
    }
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    throw new Error(
      `Could not reach ${base}/chat/completions (network or CORS blocked). Ensure the endpoint allows browser CORS.`
    );
  }

  if (!res.ok) {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
    let detail = `LLM API error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string }; message?: string };
      detail = errJson.error?.message || errJson.message || detail;
    } catch {
      // keep status
    }
    throw new Error(detail);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  // Streaming SSE path (supports both standard content & <think>/reasoning_content models)
  if (contentType.includes('text/event-stream') && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';
    let accumulated = '';
    let accumulatedReasoning = '';
    let resolvedModel = model;
    let chunkCount = 0;
    let firstTokenAt: number | null = null;
    let lastEmitAt = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr || payloadStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payloadStr) as {
              model?: string;
              choices?: {
                delta?: { content?: string; reasoning_content?: string; reasoning?: string };
                text?: string;
              }[];
            };
            if (parsed.model) resolvedModel = parsed.model;
            const deltaContent =
              parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.text ?? '';
            const deltaReasoning =
              parsed.choices?.[0]?.delta?.reasoning_content ??
              parsed.choices?.[0]?.delta?.reasoning ??
              '';
            if (deltaContent || deltaReasoning) {
              if (firstTokenAt === null) firstTokenAt = Date.now();
              if (deltaContent) accumulated += deltaContent;
              if (deltaReasoning) accumulatedReasoning += deltaReasoning;
              chunkCount += 1;
              const now = Date.now();
              if (now - lastEmitAt >= 90) {
                lastEmitAt = now;
                const elapsedSec = Math.max(0.15, (now - firstTokenAt) / 1000);
                const approxTokens = Math.max(
                  chunkCount,
                  Math.ceil((accumulated.length + accumulatedReasoning.length) / 3.8)
                );
                const split = extractReasoningAndContent(accumulated, accumulatedReasoning);
                const activelyThinking =
                  split.isThinkingOpen || (!split.content && split.reasoning.length > 0);
                onStatus({
                  state: 'generating',
                  model: resolvedModel,
                  provider: 'openai-compat',
                  phaseLabel: activelyThinking
                    ? `Game Master is thinking (${hostLabel})...`
                    : `Streaming from ${hostLabel}...`,
                  partialText: split.content,
                  tokensGenerated: approxTokens,
                  maxTokens: settings.maxLength,
                  tokensPerSec: Number((approxTokens / elapsedSec).toFixed(1)),
                  progress: Math.min(96, Math.round((approxTokens / Math.max(1, settings.maxLength)) * 100)),
                  startedAt,
                  timeoutMs: OPENAI_TIMEOUT_MS,
                });
              }
            }
          } catch {
            // Ignore keep-alive comments or partial non-JSON SSE frames
          }
        }
      }
    } catch (err) {
      if (timedOut) {
        throw new Error(
          `Endpoint ${hostLabel} timed out after ${Math.round(OPENAI_TIMEOUT_MS / 1000)}s.`
        );
      }
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    }

    const split = extractReasoningAndContent(accumulated, accumulatedReasoning);
    if (!split.content) {
      throw new Error(
        split.reasoning
          ? 'The reasoning model used all tokens thinking without producing story prose.'
          : 'The streaming LLM endpoint returned an empty response.'
      );
    }
    return {
      text: split.content,
      model: resolvedModel,
      ...(split.reasoning ? { reasoning: split.reasoning } : {}),
    };
  }

  // Fallback non-streaming JSON path (for proxies that ignore stream: true)
  clearTimeout(timer);
  signal?.removeEventListener('abort', onExternalAbort);

  const data = (await res.json()) as {
    model?: string;
    choices?: {
      message?: { content?: string; reasoning_content?: string; reasoning?: string };
      text?: string;
    }[];
  };

  const rawText = data.choices?.[0]?.message?.content ?? data.choices?.[0]?.text ?? '';
  const rawReason =
    data.choices?.[0]?.message?.reasoning_content ?? data.choices?.[0]?.message?.reasoning ?? '';
  const split = extractReasoningAndContent(rawText, rawReason);

  if (!split.content) {
    throw new Error('The LLM endpoint returned an empty response.');
  }

  return {
    text: split.content,
    model: data.model || model,
    ...(split.reasoning ? { reasoning: split.reasoning } : {}),
  };
}

export async function generateGmResponse(params: GenerateGmParams): Promise<GenerateGmResult> {
  if (params.settings.provider === 'engine-only') {
    const startedAt = Date.now();
    const res = synthesizeEngineOnlyNarration(params.messages);
    params.onStatus({
      state: 'generating',
      model: res.model,
      provider: 'engine-only',
      phaseLabel: `Pure Engine Beat (~${res.estimatedPromptTokens} tok · 0ms)`,
      progress: 100,
      startedAt,
      timeoutMs: 5_000,
    });
    return {
      text: res.text,
      model: res.model,
    };
  }
  if (params.settings.provider === 'onnx') {
    const modelId = params.settings.onnxModel.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';
    const shortName = modelId.split('/').pop() || modelId;
    const startedAt = Date.now();
    let genStartedAt = startedAt;
    const cachedLocally = await isOnnxModelCached(modelId);

    params.onStatus({
      state: 'queued',
      model: `ONNX · ${shortName}`,
      provider: 'onnx',
      phaseLabel: cachedLocally
        ? 'Loading downloaded ONNX model from cache into RAM...'
        : 'Initializing local ONNX worker...',
      startedAt,
      timeoutMs: 300_000,
    });

    return generateViaOnnxLlm({
      modelId,
      dtype: params.settings.onnxDtype || 'q4f16',
      messages: params.messages,
      maxNewTokens: params.settings.maxLength,
      temperature: params.settings.temperature,
      topP: params.settings.topP,
      repPen: params.settings.repPen,
      stopSequences: params.stopSequences,
      signal: params.signal,
      onWorkerStatus: (ws) => {
        if (ws.state === 'loading') {
          params.onStatus({
            state: 'queued',
            model: `ONNX · ${shortName}`,
            provider: 'onnx',
            progress: ws.progress ?? 5,
            phaseLabel: cachedLocally
              ? `Loading cached ONNX model into RAM (${ws.backend?.toUpperCase() || 'WASM'})...`
              : `Downloading ONNX weights (${ws.backend?.toUpperCase() || 'WASM'})...`,
            startedAt,
            timeoutMs: 300_000,
          });
        } else if (ws.state === 'generating') {
          genStartedAt = Date.now();
          params.onStatus({
            state: 'generating',
            model: `ONNX · ${shortName} (${ws.backend?.toUpperCase() || 'WASM'} ${ws.dtype || ''})`,
            provider: 'onnx',
            phaseLabel: `Reading prompt (prefill) on ${ws.backend?.toUpperCase() || 'WASM'}...`,
            maxTokens: params.settings.maxLength,
            tokensGenerated: 0,
            startedAt: genStartedAt,
            timeoutMs: 360_000,
          });
        }
      },
      onStreamToken: (chunk) => {
        const pct = Math.min(
          98,
          Math.max(2, Math.round((chunk.tokensGenerated / Math.max(1, chunk.maxTokens)) * 100))
        );
        const split = extractReasoningAndContent(chunk.text);
        const activelyThinking =
          split.isThinkingOpen || (!split.content && split.reasoning.length > 0);
        params.onStatus({
          state: 'generating',
          model: `ONNX · ${shortName} (${chunk.backend.toUpperCase()} ${chunk.dtype})`,
          provider: 'onnx',
          phaseLabel: activelyThinking
            ? `Thinking locally on ${chunk.backend.toUpperCase()}...`
            : `Streaming locally on ${chunk.backend.toUpperCase()}...`,
          partialText: split.content,
          tokensGenerated: chunk.tokensGenerated,
          maxTokens: chunk.maxTokens,
          tokensPerSec: chunk.tokensPerSec,
          progress: pct,
          startedAt: genStartedAt,
          timeoutMs: 360_000,
        });
      },
    }).then((res) => {
      const split = extractReasoningAndContent(res.text);
      return {
        text: split.content || res.text,
        model: res.model,
        ...(split.reasoning ? { reasoning: split.reasoning } : {}),
      };
    });
  }
  if (params.settings.provider === 'openai-compat') {
    return generateViaOpenAiCompat(params);
  }
  return generateViaHorde(params);
}
