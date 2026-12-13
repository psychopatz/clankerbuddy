import type { AiJobStatus, HordeModelInfo, HordeSettings } from '../../types/rpg';

const HORDE_BASE = 'https://aihorde.net/api/v2';
const CLIENT_AGENT = 'ClankerBuddy:0.1.0:web';
const POLL_INTERVAL_MS = 2500;
const MAX_WAIT_MS = 180_000;

interface HordeAsyncResponse {
  id: string;
  message?: string;
}

interface HordeGeneration {
  text: string;
  model: string;
  worker_name?: string;
  state?: string;
}

interface HordeStatusResponse {
  finished: number;
  processing: number;
  restarted: number;
  waiting: number;
  done: boolean;
  faulted: boolean;
  wait_time: number;
  queue_position: number;
  kudos: number;
  is_possible: boolean;
  generations?: HordeGeneration[];
  message?: string;
}

export async function fetchActiveTextModels(): Promise<HordeModelInfo[]> {
  const res = await fetch(`${HORDE_BASE}/status/models?type=text`, {
    headers: {
      'Client-Agent': CLIENT_AGENT,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`AI Horde model list failed (${res.status})`);
  }

  const data = (await res.json()) as HordeModelInfo[];
  return data
    .filter((m) => m.count > 0)
    .sort((a, b) => b.count - a.count || a.eta - b.eta);
}

export async function cancelHordeJob(jobId: string, apiKey: string): Promise<void> {
  try {
    await fetch(`${HORDE_BASE}/generate/text/status/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
      headers: {
        'Client-Agent': CLIENT_AGENT,
        apikey: apiKey.trim() || '0000000000',
      },
    });
  } catch {
    // Ignore best-effort cancellation network errors
  }
}

export interface GenerateTextParams {
  prompt: string;
  stopSequences: string[];
  settings: HordeSettings;
  signal?: AbortSignal;
  onStatus: (status: AiJobStatus) => void;
}

export interface GenerateTextResult {
  text: string;
  model: string;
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

export async function generateTextWithHorde({
  prompt,
  stopSequences,
  settings,
  signal,
  onStatus,
}: GenerateTextParams): Promise<GenerateTextResult> {
  const apiKey = settings.apiKey.trim() || '0000000000';

  onStatus({ state: 'queued', queuePosition: undefined, waitTime: undefined });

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

  if (settings.models.length > 0) {
    body.models = settings.models;
  }

  const submitRes = await fetch(`${HORDE_BASE}/generate/text/async`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Client-Agent': CLIENT_AGENT,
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
      // Keep status message
    }
    throw new Error(detail);
  }

  const submitted = (await submitRes.json()) as HordeAsyncResponse;
  const jobId = submitted.id;

  const startedAt = Date.now();
  onStatus({ state: 'queued', jobId });

  try {
    while (true) {
      if (signal?.aborted) {
        await cancelHordeJob(jobId, apiKey);
        throw new DOMException('Cancelled', 'AbortError');
      }

      if (Date.now() - startedAt > MAX_WAIT_MS) {
        await cancelHordeJob(jobId, apiKey);
        throw new Error('AI Horde request timed out after 3 minutes. Try another model or retry.');
      }

      await sleep(POLL_INTERVAL_MS, signal);

      const pollRes = await fetch(`${HORDE_BASE}/generate/text/status/${encodeURIComponent(jobId)}`, {
        headers: {
          'Client-Agent': CLIENT_AGENT,
          Accept: 'application/json',
        },
        signal,
      });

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
          'No active AI Horde workers can fulfill the selected model/context size right now. Clear model filter or lower context length.'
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
      });
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      await cancelHordeJob(jobId, apiKey);
    }
    throw err;
  }
}
