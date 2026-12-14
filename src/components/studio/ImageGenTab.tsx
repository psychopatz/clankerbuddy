import { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Globe, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useRpgStore } from '../../store/useRpgStore';
import { HordeKeyCard } from './HordeKeyCard';

export function ImageGenTab() {
  const imageSettings = useRpgStore((s) => s.imageSettings);
  const availableImageModels = useRpgStore((s) => s.availableImageModels);
  const loadingImageModels = useRpgStore((s) => s.loadingImageModels);
  const imageModelLoadError = useRpgStore((s) => s.imageModelLoadError);
  const updateImageSettings = useRpgStore((s) => s.updateImageSettings);
  const refreshImageModels = useRpgStore((s) => s.refreshImageModels);

  const [imageFilter, setImageFilter] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);

  const isHordeImage = imageSettings.provider === 'horde';
  const filteredImageModels = availableImageModels.filter(
    (m) =>
      m.id.toLowerCase().includes(imageFilter.trim().toLowerCase()) ||
      m.label.toLowerCase().includes(imageFilter.trim().toLowerCase())
  );

  return (
    <>
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
        <button
          type="button"
          onClick={() => updateImageSettings({ provider: 'horde' })}
          className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
            isHordeImage ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          AI Horde Multi-Lane (Free)
        </button>
        <button
          type="button"
          onClick={() => updateImageSettings({ provider: 'openai-compat' })}
          className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
            !isHordeImage ? 'bg-sky-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Globe className="h-3.5 w-3.5" />
          OpenAI-Compatible Images
        </button>
      </div>

      {isHordeImage ? (
        <div className="space-y-4">
          <HordeKeyCard accent="emerald" />

          <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-3 text-xs text-emerald-200">
            <strong>Parallel Multi-Lane Auto Mode:</strong> When no single model is forced,
            ClankersRealm races the 2 fastest compatible Horde lanes concurrently — fastest image
            wins and immediately cancels the slower lane!
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs text-zinc-300">
              <span>SD 1.5 / Custom Steps (&le; 20 is free anonymous)</span>
              <span className="font-mono text-emerald-300">{imageSettings.hordeSteps}</span>
            </div>
            <input
              type="range"
              min={10}
              max={35}
              step={1}
              value={imageSettings.hordeSteps}
              onChange={(e) => updateImageSettings({ hordeSteps: Number(e.target.value) })}
              className="w-full accent-emerald-500"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              Image API Base URL
            </label>
            <input
              type="url"
              value={imageSettings.openaiBaseUrl}
              onChange={(e) => updateImageSettings({ openaiBaseUrl: e.target.value })}
              placeholder="https://api.openai.com/v1"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              Image API Key <span className="text-zinc-500">(optional for local bridges)</span>
            </label>
            <div className="flex gap-2">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={imageSettings.openaiApiKey}
                onChange={(e) => updateImageSettings({ openaiApiKey: e.target.value })}
                placeholder="sk-..."
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-zinc-400 hover:text-zinc-100"
              >
                {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Image Model ID</label>
            <input
              type="text"
              value={imageSettings.openaiModel}
              onChange={(e) => updateImageSettings({ openaiModel: e.target.value })}
              placeholder="gpt-image-1 or dall-e-3"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Image Model Picker */}
      <div className="space-y-2.5 border-t border-zinc-800 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-zinc-200">
            {isHordeImage
              ? `AI Horde Image Model (${imageSettings.hordeModel || 'Multi-Lane Auto (Recommended)'})`
              : `Fetched Image Models (${availableImageModels.length})`}
          </h3>
          <div className="flex items-center gap-1.5">
            {isHordeImage && imageSettings.hordeModel && (
              <button
                type="button"
                onClick={() => updateImageSettings({ hordeModel: '' })}
                className="rounded-md border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
              >
                Multi-Lane Auto
              </button>
            )}
            <button
              type="button"
              disabled={loadingImageModels}
              onClick={() => void refreshImageModels()}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              {loadingImageModels ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Fetch Models
            </button>
          </div>
        </div>

        <input
          type="text"
          value={imageFilter}
          onChange={(e) => setImageFilter(e.target.value)}
          placeholder="Search image models (e.g., dreamshaper, anima, flux, albedo)..."
          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
        />

        {imageModelLoadError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-2.5 text-xs text-rose-300">
            {imageModelLoadError}
          </div>
        )}

        <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/40 p-2">
          {loadingImageModels && availableImageModels.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">
              Fetching active image workers...
            </div>
          ) : filteredImageModels.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">
              Click &ldquo;Fetch Models&rdquo; to browse live generators.
            </div>
          ) : (
            filteredImageModels.slice(0, 80).map((m) => {
              const selected = isHordeImage
                ? imageSettings.hordeModel === m.id
                : imageSettings.openaiModel.trim() === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    if (isHordeImage) {
                      updateImageSettings({ hordeModel: m.id });
                    } else {
                      updateImageSettings({ openaiModel: m.id });
                    }
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                    selected
                      ? 'bg-emerald-500/15 text-emerald-100'
                      : 'text-zinc-300 hover:bg-zinc-800/70'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 shrink-0 ${
                        selected ? 'text-emerald-400' : 'text-zinc-700'
                      }`}
                    />
                    <span className="truncate font-mono text-[11px]">{m.id}</span>
                  </span>
                  {m.meta && <span className="shrink-0 text-[10px] text-zinc-400">{m.meta}</span>}
                </button>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}
