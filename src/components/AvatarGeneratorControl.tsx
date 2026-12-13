import { useRef, useState } from 'react';
import { Dices, Loader2, Sparkles, Trash2, Upload, X } from 'lucide-react';
import {
  buildAvatarPrompt,
  compressUploadedAvatarFile,
  generateImage,
  generateInstantProceduralAvatar,
} from '../services/image/client';
import { playSoundEffect } from '../services/audio/sfx';
import { useRpgStore } from '../store/useRpgStore';
import type { ImageJobStatus } from '../types/rpg';
import { AvatarBadge } from './AvatarBadge';

interface AvatarGeneratorControlProps {
  name: string;
  persona: string;
  color: string;
  avatarDataUrl?: string;
  onChange: (avatarDataUrl: string | undefined) => void;
  compact?: boolean;
}

export function AvatarGeneratorControl({
  name,
  persona,
  color,
  avatarDataUrl,
  onChange,
  compact = false,
}: AvatarGeneratorControlProps) {
  const imageSettings = useRpgStore((s) => s.imageSettings);
  const hordeApiKey = useRpgStore((s) => s.llmSettings.hordeApiKey);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);
  const pushToast = useRpgStore((s) => s.pushToast);

  const [promptInput, setPromptInput] = useState('');
  const [status, setStatus] = useState<ImageJobStatus>({ state: 'idle' });
  const [crestSeed, setCrestSeed] = useState(1);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const busy = status.state === 'queued' || status.state === 'generating';

  const handleInstantCrest = () => {
    const nextSeed = crestSeed + 1;
    setCrestSeed(nextSeed);
    const dataUrl = generateInstantProceduralAvatar(
      `${name || 'Adventurer'}#${nextSeed}-${Date.now()}`,
      color
    );
    if (dataUrl) {
      onChange(dataUrl);
      pushToast({
        variant: 'success',
        title: 'Instant RPG crest created',
        durationMs: 2000,
      });
    }
  };

  const handleGenerate = async () => {
    if (busy) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const fullPrompt = buildAvatarPrompt(name, persona, promptInput);
    try {
      const result = await generateImage({
        prompt: fullPrompt,
        aspect: 'avatar',
        imageSettings,
        hordeApiKey,
        signal: ctrl.signal,
        onStatus: setStatus,
      });
      onChange(result.imageDataUrl);
      setStatus({ state: 'idle' });
      playSoundEffect('image_ready', soundEnabled);
      pushToast({
        variant: 'success',
        title: 'Profile avatar generated',
        description: `Rendered with ${result.model} and saved locally.`,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatus({ state: 'idle' });
      } else {
        const msg = err instanceof Error ? err.message : 'Avatar generation failed.';
        setStatus({ state: 'error', error: msg });
        pushToast({ variant: 'error', title: 'Avatar generation failed', description: msg });
      }
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
      }
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus({ state: 'idle' });
  };

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressUploadedAvatarFile(file);
      onChange(compressed);
      pushToast({ variant: 'success', title: 'Profile avatar updated' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Could not read image',
        description: err instanceof Error ? err.message : 'Try a PNG, JPG, or WebP file.',
      });
    }
  };

  const statusText =
    status.state === 'generating'
      ? 'Rendering portrait...'
      : status.state === 'queued'
        ? status.queuePosition !== undefined
          ? `Queue #${status.queuePosition}${status.waitTime !== undefined ? ` (~${status.waitTime}s)` : ''}`
          : 'Submitting portrait...'
        : null;

  return (
    <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/75 p-3">
      <div className="flex items-center gap-3">
        <AvatarBadge
          name={name || 'Adventurer'}
          color={color}
          avatarDataUrl={avatarDataUrl}
          size={compact ? 'md' : 'lg'}
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {busy ? (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
              >
                <Loader2 className="h-3 w-3 animate-spin" />
                {statusText || 'Generating...'}
                <X className="ml-0.5 h-3 w-3" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                title="Generate a character portrait using AI Horde or your custom Image API"
              >
                <Sparkles className="h-3 w-3" />
                Generate Avatar
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={handleInstantCrest}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:border-sky-500/40 hover:text-sky-200 disabled:opacity-40"
              title="Generate an instant offline RPG sigil crest (0s wait)"
            >
              <Dices className="h-3 w-3" />
              Instant Crest
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
              title="Upload an avatar image from your device"
            >
              <Upload className="h-3 w-3" />
              Upload
            </button>

            {avatarDataUrl && !busy && (
              <button
                type="button"
                onClick={() => onChange(undefined)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 p-1 text-zinc-500 hover:border-rose-500/40 hover:text-rose-300"
                title="Remove avatar"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          <input
            type="text"
            value={promptInput}
            disabled={busy}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Optional portrait look (blank = auto from Name & Bio)"
            className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none disabled:opacity-50"
          />
        </div>
      </div>

      {busy && (status.waitTime ?? 0) > 150 && (
        <p className="text-[10px] leading-snug text-amber-300/85">
          AI Horde anonymous queue is heavy right now. For instant portraits, click{' '}
          <strong>Instant Crest</strong>, add a free registered Horde key in{' '}
          <strong>AI &amp; RAG</strong>, or use a local GPU/OpenAI-Compat image endpoint.
        </p>
      )}

      {status.state === 'error' && status.error && (
        <p className="text-[11px] text-rose-300">{status.error}</p>
      )}
    </div>
  );
}
