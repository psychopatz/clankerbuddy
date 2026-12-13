import type { ImageJobStatus, ImageSettings, ModelOption, WorldConfig } from '../../types/rpg';

const HORDE_BASE = 'https://aihorde.net/api/v2';
const CLIENT_AGENT = 'ClankerBuddy:0.3.0:web';
const POLL_INTERVAL_MS = 2500;
const MAX_WAIT_MS = 240_000;

interface HordeImageModelRaw {
  name: string;
  count: number;
  jobs?: number;
  eta: number;
}

interface HordeImageCheck {
  finished: number;
  processing: number;
  waiting: number;
  done: boolean;
  faulted: boolean;
  wait_time: number;
  queue_position: number;
  is_possible: boolean;
}

interface HordeImageStatus extends HordeImageCheck {
  generations?: {
    img: string;
    model: string;
    censored?: boolean;
  }[];
}

export function normalizeImageBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

export function buildAvatarPrompt(
  characterName: string,
  persona: string,
  customDetail?: string
): string {
  const detail = customDetail?.trim();
  if (detail) {
    return `Detailed RPG character portrait avatar, head and shoulders, ${detail}, centered composition, dramatic lighting, crisp painterly digital illustration, no text`;
  }
  const cleanName = characterName.trim() || 'Adventurer';
  const cleanPersona = persona.trim() || 'mysterious tabletop RPG adventurer';
  return `Detailed RPG character portrait avatar of ${cleanName}, ${cleanPersona}, head and shoulders, centered face, dramatic atmospheric lighting, crisp painterly digital illustration, no text`;
}

export function buildSceneImagePrompt(
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat'>,
  sceneExcerpt: string,
  customPrompt?: string
): string {
  if (customPrompt?.trim()) {
    return `${customPrompt.trim()}, atmospheric tabletop RPG scene art, cinematic lighting, highly detailed digital painting, no text`;
  }
  const loc = world.location.trim() ? `Location: ${world.location.trim()}. ` : '';
  const excerpt = sceneExcerpt.trim().replace(/\s+/g, ' ').slice(0, 320);
  const settingTone = world.setting.trim().slice(0, 120);
  return `Atmospheric tabletop RPG illustration. ${loc}${excerpt}. Tone: ${settingTone}. Cinematic wide shot, dramatic lighting, rich painterly digital art, no text or watermark`;
}

export async function fetchAvailableImageModels(
  imageSettings: ImageSettings
): Promise<ModelOption[]> {
  if (imageSettings.provider === 'horde') {
    const res = await fetch(`${HORDE_BASE}/status/models?type=image`, {
      headers: {
        'Client-Agent': CLIENT_AGENT,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`AI Horde image model list failed (${res.status})`);
    }
    const data = (await res.json()) as HordeImageModelRaw[];
    return data
      .filter((m) => m.count > 0)
      .sort((a, b) => a.eta - b.eta || b.count - a.count)
      .map((m) => ({
        id: m.name,
        label: m.name,
        provider: 'horde' as const,
        meta: `${m.count}w · ${m.jobs ?? 0}q · ~${m.eta}s`,
      }));
  }

  const base = normalizeImageBaseUrl(imageSettings.openaiBaseUrl);
  if (!base) {
    throw new Error('Enter an OpenAI-compatible Image API Base URL first.');
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (imageSettings.openaiApiKey.trim()) {
    headers.Authorization = `Bearer ${imageSettings.openaiApiKey.trim()}`;
  }

  const res = await fetch(`${base}/models`, { headers });
  if (!res.ok) {
    throw new Error(`Image model list failed (${res.status})`);
  }

  const json = (await res.json()) as { data?: { id: string }[] } | { id: string }[];
  const list = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : [];

  return list
    .filter((item) => item && typeof item.id === 'string' && item.id.trim().length > 0)
    .map((item) => ({
      id: item.id,
      label: item.id,
      provider: 'openai-compat' as const,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Downscales and compresses an image data URL via browser canvas so generated avatars
 * (~10-16 KB) and scene illustrations (~35-55 KB) fit comfortably in localStorage
 * and transfer rapidly over WebRTC DataChannels.
 */
export async function compressImageDataUrl(
  sourceDataUrl: string,
  maxWidth: number,
  maxHeight: number,
  options?: { squareCrop?: boolean; quality?: number }
): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return sourceDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const quality = options?.quality ?? 0.82;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(sourceDataUrl);
          return;
        }

        if (options?.squareCrop) {
          const size = Math.min(maxWidth, maxHeight);
          canvas.width = size;
          canvas.height = size;
          const srcSide = Math.min(img.width, img.height);
          const sx = Math.floor((img.width - srcSide) / 2);
          const sy = Math.floor((img.height - srcSide) / 2);
          ctx.drawImage(img, sx, sy, srcSide, srcSide, 0, 0, size, size);
        } else {
          const scale = Math.min(1, maxWidth / img.width, maxHeight / img.height);
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }

        const webp = canvas.toDataURL('image/webp', quality);
        if (webp.startsWith('data:image/webp')) {
          resolve(webp);
          return;
        }
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(sourceDataUrl);
      }
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}

export async function compressUploadedAvatarFile(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
  return compressImageDataUrl(rawUrl, 192, 192, { squareCrop: true, quality: 0.82 });
}

async function cancelHordeImageJob(jobId: string, apiKey: string): Promise<void> {
  try {
    await fetch(`${HORDE_BASE}/generate/status/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
      headers: {
        'Client-Agent': CLIENT_AGENT,
        apikey: apiKey.trim() || '0000000000',
      },
    });
  } catch {
    // Best-effort cancel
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

export interface GenerateImageParams {
  prompt: string;
  aspect: 'scene' | 'avatar';
  imageSettings: ImageSettings;
  hordeApiKey: string;
  signal?: AbortSignal;
  onStatus: (status: ImageJobStatus) => void;
}

export interface GenerateImageResult {
  imageDataUrl: string;
  model: string;
}

async function generateImageViaHorde({
  prompt,
  aspect,
  imageSettings,
  hordeApiKey,
  signal,
  onStatus,
}: GenerateImageParams): Promise<GenerateImageResult> {
  const apiKey = hordeApiKey.trim() || '0000000000';
  const modelName = imageSettings.hordeModel.trim();
  const isAnon = apiKey === '0000000000';
  // Keep <= 512x512 and <= 25 steps for anonymous 0-kudos free compatibility
  const steps = Math.max(8, Math.min(isAnon ? 25 : 40, imageSettings.hordeSteps || 20));
  const width = 512;
  const height = aspect === 'avatar' ? 512 : 384;

  onStatus({ state: 'queued', model: modelName || 'AI Horde Image' });

  const body: Record<string, unknown> = {
    prompt,
    params: {
      sampler_name: 'k_euler_a',
      cfg_scale: 7,
      width,
      height,
      steps,
      n: 1,
      karras: true,
    },
    nsfw: false,
    censor_nsfw: true,
    trusted_workers: false,
    slow_workers: true,
    r2: false,
  };

  if (modelName) {
    body.models = [modelName];
  }

  const submitRes = await fetch(`${HORDE_BASE}/generate/async`, {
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
    let detail = `AI Horde image submit failed (${submitRes.status})`;
    try {
      const errJson = (await submitRes.json()) as { message?: string };
      if (errJson.message) detail = errJson.message;
    } catch {
      // keep status
    }
    throw new Error(detail);
  }

  const submitted = (await submitRes.json()) as { id: string };
  const jobId = submitted.id;
  const startedAt = Date.now();
  onStatus({ state: 'queued', jobId, model: modelName || 'AI Horde Image' });

  try {
    while (true) {
      if (signal?.aborted) {
        await cancelHordeImageJob(jobId, apiKey);
        throw new DOMException('Cancelled', 'AbortError');
      }

      if (Date.now() - startedAt > MAX_WAIT_MS) {
        await cancelHordeImageJob(jobId, apiKey);
        throw new Error('Image generation timed out after 4 minutes. Try a faster model.');
      }

      await sleep(POLL_INTERVAL_MS, signal);

      const checkRes = await fetch(`${HORDE_BASE}/generate/check/${encodeURIComponent(jobId)}`, {
        headers: { 'Client-Agent': CLIENT_AGENT, Accept: 'application/json' },
        signal,
      });

      if (!checkRes.ok) {
        throw new Error(`AI Horde image check failed (${checkRes.status})`);
      }

      const check = (await checkRes.json()) as HordeImageCheck;
      if (check.faulted) {
        throw new Error('AI Horde image worker faulted. Please retry.');
      }
      if (check.is_possible === false) {
        await cancelHordeImageJob(jobId, apiKey);
        throw new Error(
          'No active AI Horde workers can render that image model right now. Clear model filter or pick another model.'
        );
      }

      if (check.done) {
        const statusRes = await fetch(`${HORDE_BASE}/generate/status/${encodeURIComponent(jobId)}`, {
          headers: { 'Client-Agent': CLIENT_AGENT, Accept: 'application/json' },
          signal,
        });
        if (!statusRes.ok) {
          throw new Error(`AI Horde image fetch failed (${statusRes.status})`);
        }
        const status = (await statusRes.json()) as HordeImageStatus;
        const gen = status.generations?.[0];
        if (!gen?.img) {
          throw new Error('AI Horde returned no image.');
        }

        const rawDataUrl = gen.img.startsWith('http') || gen.img.startsWith('data:')
          ? gen.img
          : `data:image/webp;base64,${gen.img}`;

        const compressed =
          aspect === 'avatar'
            ? await compressImageDataUrl(rawDataUrl, 192, 192, { squareCrop: true, quality: 0.82 })
            : await compressImageDataUrl(rawDataUrl, 512, 384, { quality: 0.8 });

        return {
          imageDataUrl: compressed,
          model: gen.model || modelName || 'AI Horde',
        };
      }

      onStatus({
        state: check.processing > 0 ? 'generating' : 'queued',
        jobId,
        queuePosition: check.queue_position,
        waitTime: check.wait_time,
        model: modelName || 'AI Horde Image',
      });
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      await cancelHordeImageJob(jobId, apiKey);
    }
    throw err;
  }
}

async function generateImageViaOpenAiCompat({
  prompt,
  aspect,
  imageSettings,
  signal,
  onStatus,
}: GenerateImageParams): Promise<GenerateImageResult> {
  const base = normalizeImageBaseUrl(imageSettings.openaiBaseUrl);
  if (!base) {
    throw new Error('Image API Base URL is empty. Configure it in Backend Settings → Image Gen.');
  }
  const model = imageSettings.openaiModel.trim();
  if (!model) {
    throw new Error('No image model ID configured in Backend Settings → Image Gen.');
  }

  onStatus({ state: 'generating', model });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (imageSettings.openaiApiKey.trim()) {
    headers.Authorization = `Bearer ${imageSettings.openaiApiKey.trim()}`;
  }

  const payload = {
    model,
    prompt,
    n: 1,
    size: '1024x1024',
    response_format: 'b64_json',
  };

  let res: Response;
  try {
    res = await fetch(`${base}/images/generations`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new Error(
      `Could not reach ${base}/images/generations (network or CORS blocked). Ensure the endpoint allows browser CORS.`
    );
  }

  if (!res.ok) {
    let detail = `Image API error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string }; message?: string };
      detail = errJson.error?.message || errJson.message || detail;
    } catch {
      // keep status
    }
    throw new Error(detail);
  }

  const json = (await res.json()) as {
    data?: { b64_json?: string; url?: string }[];
  };
  const first = json.data?.[0];
  if (!first?.b64_json && !first?.url) {
    throw new Error('The Image API returned no image data.');
  }

  const rawSource = first.b64_json
    ? `data:image/png;base64,${first.b64_json}`
    : first.url!;

  const compressed =
    aspect === 'avatar'
      ? await compressImageDataUrl(rawSource, 192, 192, { squareCrop: true, quality: 0.82 })
      : await compressImageDataUrl(rawSource, 512, 384, { quality: 0.8 });

  return {
    imageDataUrl: compressed,
    model,
  };
}

export async function generateImage(params: GenerateImageParams): Promise<GenerateImageResult> {
  if (params.imageSettings.provider === 'openai-compat') {
    return generateImageViaOpenAiCompat(params);
  }
  return generateImageViaHorde(params);
}
