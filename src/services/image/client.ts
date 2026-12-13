import type { ImageJobStatus, ImageSettings, ModelOption, WorldConfig } from '../../types/rpg';
import {
  HORDE_API_BASE,
  HORDE_CLIENT_AGENT,
  isAnonymousHordeKey,
  normalizeHordeApiKey,
} from '../horde/auth';

const POLL_INTERVAL_MS = 2500;
const MAX_WAIT_MS = 240_000;
const MODEL_CACHE_TTL_MS = 20_000;

export interface HordeImageModelRaw {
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

export interface HordeImageLane {
  id: 'turbo' | 'sd15' | 'sdxl' | 'custom';
  label: string;
  models: string[];
  steps: number;
  cfgScale: number;
  sampler: string;
  karras: boolean;
  width: number;
  height: number;
}

let cachedActiveModels: { fetchedAt: number; models: HordeImageModelRaw[] } | null = null;

export function normalizeImageBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

export function isTurboImageModel(name: string): boolean {
  return /(turbo|schnell|lightning|lcm|hyper)/i.test(name);
}

export function isHeavyXlImageModel(name: string): boolean {
  return /(xl|flux|pony|illustrious|krea|bigasp|z-image|sd3|chroma|auraflow|cascade)/i.test(name);
}

/**
 * Partitions live AI Horde image models into parameter-compatible lanes so we NEVER
 * omit `models` (which silently pins legacy `stable_diffusion`) and NEVER mix
 * Turbo + SDXL + SD1.5 into one request (which trips 403 KudosUpfront for anonymous keys).
 */
export function buildCompatibleImageLanes(
  activeModels: HordeImageModelRaw[],
  options: {
    requestedModel?: string;
    requestedSteps?: number;
    aspect: 'scene' | 'avatar';
    anonymous: boolean;
  }
): HordeImageLane[] {
  const width = 512;
  const height = options.aspect === 'avatar' ? 512 : 384;
  const online = activeModels
    .filter((m) => m.count > 0)
    .sort((a, b) => a.eta - b.eta || b.count - a.count);

  const turboModels = online.filter((m) => isTurboImageModel(m.name)).map((m) => m.name);
  const sd15Models = online
    .filter((m) => !isTurboImageModel(m.name) && !isHeavyXlImageModel(m.name))
    .map((m) => m.name);
  const sdxlModels = online
    .filter((m) => !isTurboImageModel(m.name) && isHeavyXlImageModel(m.name))
    .map((m) => m.name);

  const lanes: HordeImageLane[] = [];
  const requested = options.requestedModel?.trim() || '';

  if (requested) {
    const isTurbo = isTurboImageModel(requested);
    const isHeavy = isHeavyXlImageModel(requested);
    const steps = isTurbo
      ? Math.max(4, Math.min(8, options.requestedSteps || 8))
      : Math.max(10, Math.min(options.anonymous ? 20 : 35, options.requestedSteps || 20));
    lanes.push({
      id: 'custom',
      label: requested,
      models: [requested],
      steps,
      cfgScale: isTurbo ? 2 : isHeavy ? 6.5 : 7,
      sampler: 'k_euler',
      karras: !isTurbo,
      width,
      height,
    });
  }

  // Lane A: Fast Turbo/Flux family (8 steps, cfg 2 — accepted even on anonymous keys!)
  if (turboModels.length > 0 && (!requested || !isTurboImageModel(requested))) {
    lanes.push({
      id: 'turbo',
      label: `Turbo/Flux (${turboModels.length} models)`,
      models: turboModels.slice(0, 6),
      steps: 8,
      cfgScale: 2,
      sampler: 'k_euler',
      karras: false,
      width,
      height,
    });
  }

  // Lane B: Classic SD 1.5 family (20 steps, cfg 7 — 8 kudos free-tier workhorse!)
  if (sd15Models.length > 0 && (!requested || isHeavyXlImageModel(requested) || isTurboImageModel(requested))) {
    lanes.push({
      id: 'sd15',
      label: `SD 1.5 (${sd15Models.length} models)`,
      models: sd15Models.slice(0, 6),
      steps: Math.max(12, Math.min(20, options.requestedSteps || 20)),
      cfgScale: 7,
      sampler: 'k_euler',
      karras: true,
      width,
      height,
    });
  }

  // Lane C: SDXL fallback (only added when neither Turbo nor SD1.5 has online workers, or non-anon)
  if (sdxlModels.length > 0 && (lanes.length === 0 || (!options.anonymous && lanes.length < 2))) {
    lanes.push({
      id: 'sdxl',
      label: `SDXL (${sdxlModels.length} models)`,
      models: sdxlModels.slice(0, 5),
      steps: options.anonymous ? 12 : Math.max(14, Math.min(28, options.requestedSteps || 20)),
      cfgScale: 6.5,
      sampler: 'k_euler',
      karras: true,
      width,
      height,
    });
  }

  // Absolute fallback if status/models returned empty
  if (lanes.length === 0) {
    lanes.push({
      id: 'sd15',
      label: 'AI Horde Default',
      models: ['Dreamshaper', 'AbsoluteReality', 'stable_diffusion'],
      steps: 20,
      cfgScale: 7,
      sampler: 'k_euler',
      karras: true,
      width,
      height,
    });
  }

  // Cap concurrent lanes to 2 so we race fastest-wins without hammering Horde rate limits
  return lanes.slice(0, 2);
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

async function fetchLiveHordeImageModels(forceRefresh = false): Promise<HordeImageModelRaw[]> {
  if (
    !forceRefresh &&
    cachedActiveModels &&
    Date.now() - cachedActiveModels.fetchedAt < MODEL_CACHE_TTL_MS
  ) {
    return cachedActiveModels.models;
  }

  const res = await fetch(`${HORDE_API_BASE}/status/models?type=image`, {
    headers: {
      'Client-Agent': HORDE_CLIENT_AGENT,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`AI Horde image model list failed (${res.status})`);
  }
  const data = (await res.json()) as HordeImageModelRaw[];
  const active = data
    .filter((m) => m.count > 0)
    .sort((a, b) => a.eta - b.eta || b.count - a.count);

  cachedActiveModels = { fetchedAt: Date.now(), models: active };
  return active;
}

export async function fetchAvailableImageModels(
  imageSettings: ImageSettings
): Promise<ModelOption[]> {
  if (imageSettings.provider === 'horde') {
    const active = await fetchLiveHordeImageModels(true);
    return active.map((m) => ({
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
    await fetch(`${HORDE_API_BASE}/generate/status/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
      headers: {
        'Client-Agent': HORDE_CLIENT_AGENT,
        apikey: normalizeHordeApiKey(apiKey),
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

async function runSingleHordeImageLane(params: {
  lane: HordeImageLane;
  prompt: string;
  aspect: 'scene' | 'avatar';
  apiKey: string;
  staggerMs: number;
  signal: AbortSignal;
  onProgress: (info: { processing: boolean; queuePosition: number; waitTime: number; label: string }) => void;
}): Promise<GenerateImageResult> {
  if (params.staggerMs > 0) {
    await sleep(params.staggerMs, params.signal);
  }

  const body: Record<string, unknown> = {
    prompt: params.prompt,
    models: params.lane.models,
    params: {
      sampler_name: params.lane.sampler,
      cfg_scale: params.lane.cfgScale,
      width: params.lane.width,
      height: params.lane.height,
      steps: params.lane.steps,
      n: 1,
      karras: params.lane.karras,
    },
    nsfw: false,
    censor_nsfw: true,
    trusted_workers: false,
    slow_workers: true,
    r2: false,
  };

  const submitRes = await fetch(`${HORDE_API_BASE}/generate/async`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Client-Agent': HORDE_CLIENT_AGENT,
      apikey: params.apiKey,
    },
    body: JSON.stringify(body),
    signal: params.signal,
  });

  if (!submitRes.ok) {
    let detail = `Lane ${params.lane.label} submit failed (${submitRes.status})`;
    try {
      const errJson = (await submitRes.json()) as { message?: string };
      if (errJson.message) detail = `${params.lane.label}: ${errJson.message}`;
    } catch {
      // keep status
    }
    throw new Error(detail);
  }

  const submitted = (await submitRes.json()) as { id: string };
  const jobId = submitted.id;
  const startedAt = Date.now();

  try {
    while (true) {
      if (params.signal.aborted) {
        await cancelHordeImageJob(jobId, params.apiKey);
        throw new DOMException('Cancelled', 'AbortError');
      }

      if (Date.now() - startedAt > MAX_WAIT_MS) {
        await cancelHordeImageJob(jobId, params.apiKey);
        throw new Error(`${params.lane.label} timed out after 4 minutes.`);
      }

      await sleep(POLL_INTERVAL_MS, params.signal);

      const checkRes = await fetch(
        `${HORDE_API_BASE}/generate/check/${encodeURIComponent(jobId)}`,
        {
          headers: { 'Client-Agent': HORDE_CLIENT_AGENT, Accept: 'application/json' },
          signal: params.signal,
        }
      );

      if (!checkRes.ok) {
        throw new Error(`Check failed (${checkRes.status})`);
      }

      const check = (await checkRes.json()) as HordeImageCheck;
      if (check.faulted) {
        throw new Error(`${params.lane.label} worker faulted.`);
      }
      if (check.is_possible === false) {
        await cancelHordeImageJob(jobId, params.apiKey);
        throw new Error(`${params.lane.label} has no available workers right now.`);
      }

      if (check.done) {
        const statusRes = await fetch(
          `${HORDE_API_BASE}/generate/status/${encodeURIComponent(jobId)}`,
          {
            headers: { 'Client-Agent': HORDE_CLIENT_AGENT, Accept: 'application/json' },
            signal: params.signal,
          }
        );
        if (!statusRes.ok) {
          throw new Error(`Image fetch failed (${statusRes.status})`);
        }
        const status = (await statusRes.json()) as HordeImageStatus;
        const gen = status.generations?.[0];
        if (!gen?.img) {
          throw new Error(`${params.lane.label} returned empty image.`);
        }

        const rawDataUrl =
          gen.img.startsWith('http') || gen.img.startsWith('data:')
            ? gen.img
            : `data:image/webp;base64,${gen.img}`;

        const compressed =
          params.aspect === 'avatar'
            ? await compressImageDataUrl(rawDataUrl, 192, 192, { squareCrop: true, quality: 0.82 })
            : await compressImageDataUrl(rawDataUrl, 512, 384, { quality: 0.8 });

        return {
          imageDataUrl: compressed,
          model: gen.model || params.lane.models[0] || 'AI Horde',
        };
      }

      params.onProgress({
        processing: check.processing > 0,
        queuePosition: check.queue_position,
        waitTime: check.wait_time,
        label: params.lane.label,
      });
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      await cancelHordeImageJob(jobId, params.apiKey);
    }
    throw err;
  }
}

async function generateImageViaHorde({
  prompt,
  aspect,
  imageSettings,
  hordeApiKey,
  signal,
  onStatus,
}: GenerateImageParams): Promise<GenerateImageResult> {
  const apiKey = normalizeHordeApiKey(hordeApiKey);
  const anonymous = isAnonymousHordeKey(apiKey);

  onStatus({ state: 'queued', model: 'Scanning active AI Horde workers...' });

  let liveModels: HordeImageModelRaw[] = [];
  try {
    liveModels = await fetchLiveHordeImageModels(false);
  } catch {
    liveModels = [];
  }

  const lanes = buildCompatibleImageLanes(liveModels, {
    requestedModel: imageSettings.hordeModel,
    requestedSteps: imageSettings.hordeSteps,
    aspect,
    anonymous,
  });

  const laneSummary = lanes.map((l) => l.label).join(' + ');
  onStatus({ state: 'queued', model: laneSummary });

  const raceController = new AbortController();
  const onExternalAbort = () => raceController.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  const laneProgress = new Map<
    string,
    { processing: boolean; queuePosition: number; waitTime: number; label: string }
  >();

  const emitBestProgress = () => {
    const snapshots = Array.from(laneProgress.values());
    if (snapshots.length === 0) return;
    snapshots.sort((a, b) => {
      if (a.processing !== b.processing) return a.processing ? -1 : 1;
      return a.waitTime - b.waitTime || a.queuePosition - b.queuePosition;
    });
    const best = snapshots[0];
    onStatus({
      state: best.processing ? 'generating' : 'queued',
      queuePosition: best.queuePosition,
      waitTime: best.waitTime,
      model: best.label,
    });
  };

  try {
    // Race up to 2 compatible lanes concurrently (staggered 650ms to stay well below Horde's 2/s limit).
    // Fastest lane wins and immediately cancels the slower lane!
    const winner = await Promise.any(
      lanes.map((lane, idx) =>
        runSingleHordeImageLane({
          lane,
          prompt,
          aspect,
          apiKey,
          staggerMs: idx * 650,
          signal: raceController.signal,
          onProgress: (info) => {
            laneProgress.set(lane.id, info);
            emitBestProgress();
          },
        })
      )
    );

    // Immediately abort & DELETE the slower losing lane so Horde workers aren't wasted
    raceController.abort();
    return winner;
  } catch (err) {
    if (signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    if (err instanceof AggregateError) {
      const reasons = err.errors
        .map((e) => (e instanceof Error ? e.message : String(e)))
        .filter((m) => m !== 'Cancelled');
      throw new Error(
        reasons[0] ||
          'All active AI Horde image lanes are currently unavailable. Try again in a moment or add a registered Horde API key.'
      );
    }
    throw err;
  } finally {
    signal?.removeEventListener('abort', onExternalAbort);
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
    throw new Error('Image API Base URL is empty. Configure it in AI Backend → Image Gen.');
  }
  const model = imageSettings.openaiModel.trim();
  if (!model) {
    throw new Error('No image model ID configured in AI Backend → Image Gen.');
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

  const rawSource = first.b64_json ? `data:image/png;base64,${first.b64_json}` : first.url!;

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
