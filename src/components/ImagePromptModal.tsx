import { useEffect, useState } from 'react';
import { ImagePlus, Sparkles, X } from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';

interface ImagePromptModalProps {
  open: boolean;
  onClose: () => void;
}

export function ImagePromptModal({ open, onClose }: ImagePromptModalProps) {
  const world = useRpgStore((s) => s.world);
  const entries = useRpgStore((s) => s.entries);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const requestSceneImage = useRpgStore((s) => s.requestSceneImage);

  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    if (!open) return;
    // Seed with the latest GM scene excerpt so user can generate in 1 click or edit freely
    const lastGm = [...entries].reverse().find((e) => e.kind === 'gm');
    const loc = world?.location?.trim();
    const seed = lastGm
      ? `${loc ? `${loc} — ` : ''}${lastGm.content.replace(/\s+/g, ' ').slice(0, 220)}`
      : loc || world?.title || '';
    setPrompt(seed);
  }, [open, entries, world]);

  if (!open) return null;

  const busy = imageStatus.state === 'queued' || imageStatus.state === 'generating';

  const handleGenerate = () => {
    if (!prompt.trim() || busy) return;
    void requestSceneImage(prompt.trim());
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <ImagePlus className="h-4 w-4 text-amber-400" />
              Make Scene Image
            </h2>
            <p className="text-xs text-zinc-400">
              Rendered by the active AI Runner (AI Horde Image or OpenAI-Compat) and synced to all
              players.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Image Description / Visual Prompt
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={4}
              placeholder="Describe the scene, character, monster, or item you want to visualize..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
          <p className="text-[11px] text-zinc-500">
            Images are automatically compressed to ~35–55 KB WebP so they sync fast over WebRTC and
            stay light on browser localStorage.
          </p>
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !prompt.trim()}
            onClick={handleGenerate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Generate &amp; Post to Story
          </button>
        </div>
      </div>
    </div>
  );
}
