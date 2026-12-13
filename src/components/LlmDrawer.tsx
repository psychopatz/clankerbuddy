import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { OPENAI_ENDPOINT_PRESETS } from '../data/presets';
import { useRpgStore } from '../store/useRpgStore';

interface LlmDrawerProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'text' | 'image';
}

export function LlmDrawer({ open, onClose, initialTab = 'text' }: LlmDrawerProps) {
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const availableModels = useRpgStore((s) => s.availableModels);
  const loadingModels = useRpgStore((s) => s.loadingModels);
  const modelLoadError = useRpgStore((s) => s.modelLoadError);
  const updateLlmSettings = useRpgStore((s) => s.updateLlmSettings);
  const refreshModels = useRpgStore((s) => s.refreshModels);

  const imageSettings = useRpgStore((s) => s.imageSettings);
  const availableImageModels = useRpgStore((s) => s.availableImageModels);
  const loadingImageModels = useRpgStore((s) => s.loadingImageModels);
  const imageModelLoadError = useRpgStore((s) => s.imageModelLoadError);
  const updateImageSettings = useRpgStore((s) => s.updateImageSettings);
  const refreshImageModels = useRpgStore((s) => s.refreshImageModels);

  const [section, setSection] = useState<'text' | 'image'>(initialTab);
  const [showKey, setShowKey] = useState(false);
  const [filter, setFilter] = useState('');
  const [imageFilter, setImageFilter] = useState('');

  useEffect(() => {
    if (open) {
      setSection(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (
      open &&
      section === 'text' &&
      llmSettings.provider === 'horde' &&
      availableModels.length === 0 &&
      !loadingModels
    ) {
      void refreshModels();
    }
    if (
      open &&
      section === 'image' &&
      imageSettings.provider === 'horde' &&
      availableImageModels.length === 0 &&
      !loadingImageModels
    ) {
      void refreshImageModels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, section, llmSettings.provider, imageSettings.provider]);

  if (!open) return null;

  const isHordeText = llmSettings.provider === 'horde';
  const isHordeImage = imageSettings.provider === 'horde';

  const toggleHordeModel = (modelId: string) => {
    const current = llmSettings.hordeModels;
    const exists = current.includes(modelId);
    const next = exists ? current.filter((m) => m !== modelId) : [...current, modelId];
    updateLlmSettings({ hordeModels: next });
  };

  const filteredModels = availableModels.filter(
    (m) =>
      m.id.toLowerCase().includes(filter.trim().toLowerCase()) ||
      m.label.toLowerCase().includes(filter.trim().toLowerCase())
  );

  const filteredImageModels = availableImageModels.filter(
    (m) =>
      m.id.toLowerCase().includes(imageFilter.trim().toLowerCase()) ||
      m.label.toLowerCase().includes(imageFilter.trim().toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
              <Cpu className="h-4 w-4 text-amber-400" />
              AI Backend &amp; Model Picker
            </h2>
            <p className="text-xs text-zinc-400">
              Configure Text LLM (GM narration) and Image Gen (scene art &amp; profile avatars)
              locally in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Top-level Text vs Image Tabs */}
        <div className="flex gap-2 border-b border-zinc-800 bg-zinc-900/40 px-5 py-2.5">
          <button
            type="button"
            onClick={() => setSection('text')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'text'
                ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Text LLM Backend
          </button>
          <button
            type="button"
            onClick={() => setSection('image')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'image'
                ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            Image Gen Backend
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {section === 'text' ? (
            <>
              {/* Text Provider Switcher */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
                <button
                  type="button"
                  onClick={() => updateLlmSettings({ provider: 'horde' })}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    isHordeText
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Horde (Free Distributed)
                </button>
                <button
                  type="button"
                  onClick={() => updateLlmSettings({ provider: 'openai-compat' })}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    !isHordeText
                      ? 'bg-sky-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  OpenAI-Compatible API
                </button>
              </div>

              {isHordeText ? (
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-zinc-300">
                    AI Horde API Key (shared with AI Horde Image Gen)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={llmSettings.hordeApiKey}
                      onChange={(e) => updateLlmSettings({ hordeApiKey: e.target.value })}
                      placeholder="0000000000 (anonymous)"
                      className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-zinc-400 hover:text-zinc-100"
                    >
                      {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    Use <code>0000000000</code> for anonymous free play, or register a free key at{' '}
                    <code>aihorde.net/register</code> for faster queue priority.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <div className="mb-1.5 text-xs font-medium text-zinc-400">
                      Quick Endpoint Presets (editable below)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {OPENAI_ENDPOINT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            updateLlmSettings({
                              openaiBaseUrl: preset.baseUrl,
                              ...(preset.defaultModel ? { openaiModel: preset.defaultModel } : {}),
                            })
                          }
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                            llmSettings.openaiBaseUrl.trim().replace(/\/+$/, '') === preset.baseUrl
                              ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                          }`}
                          title={preset.note}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">
                      API Base URL (must end with <code>/v1</code> or provider root)
                    </label>
                    <input
                      type="url"
                      value={llmSettings.openaiBaseUrl}
                      onChange={(e) => updateLlmSettings({ openaiBaseUrl: e.target.value })}
                      placeholder="https://openrouter.ai/api/v1"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">
                      API Key{' '}
                      <span className="text-zinc-500">
                        (optional for local Ollama / LM Studio / KoboldCpp)
                      </span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={llmSettings.openaiApiKey}
                        onChange={(e) => updateLlmSettings({ openaiApiKey: e.target.value })}
                        placeholder="sk-... (leave blank if endpoint needs no auth)"
                        className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-zinc-400 hover:text-zinc-100"
                      >
                        {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">
                      Model ID (type manually or select from fetched list below)
                    </label>
                    <input
                      type="text"
                      value={llmSettings.openaiModel}
                      onChange={(e) => updateLlmSettings({ openaiModel: e.target.value })}
                      placeholder="e.g., meta-llama/llama-3.3-70b-instruct:free or gpt-4o-mini"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Text Model Picker List */}
              <div className="space-y-2.5 border-t border-zinc-800 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-zinc-200">
                      {isHordeText
                        ? `AI Horde Model Picker (${
                            llmSettings.hordeModels.length === 0
                              ? 'Auto-pick any active'
                              : `${llmSettings.hordeModels.length} selected`
                          })`
                        : `Fetched Endpoint Models (${availableModels.length})`}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isHordeText && llmSettings.hordeModels.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateLlmSettings({ hordeModels: [] })}
                        className="rounded-md border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                      >
                        Auto (Clear)
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={loadingModels}
                      onClick={() => void refreshModels()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      {loadingModels ? (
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
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Search models (e.g., llama, mistral, qwen, deepseek)..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                />

                {modelLoadError && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-2.5 text-xs text-rose-300">
                    {modelLoadError}
                  </div>
                )}

                <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/40 p-2">
                  {loadingModels && availableModels.length === 0 ? (
                    <div className="py-6 text-center text-xs text-zinc-500">Fetching models...</div>
                  ) : filteredModels.length === 0 ? (
                    <div className="py-6 text-center text-xs text-zinc-500">
                      {availableModels.length === 0
                        ? 'Click "Fetch Models" to load available models.'
                        : 'No models match your search.'}
                    </div>
                  ) : (
                    filteredModels.slice(0, 80).map((m) => {
                      const selected = isHordeText
                        ? llmSettings.hordeModels.includes(m.id)
                        : llmSettings.openaiModel.trim() === m.id;

                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            if (isHordeText) {
                              toggleHordeModel(m.id);
                            } else {
                              updateLlmSettings({ openaiModel: m.id });
                            }
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                            selected
                              ? isHordeText
                                ? 'bg-amber-500/15 text-amber-100'
                                : 'bg-sky-500/15 text-sky-100'
                              : 'text-zinc-300 hover:bg-zinc-800/70'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <CheckCircle2
                              className={`h-3.5 w-3.5 shrink-0 ${
                                selected
                                  ? isHordeText
                                    ? 'text-amber-400'
                                    : 'text-sky-400'
                                  : 'text-zinc-700'
                              }`}
                            />
                            <span className="truncate font-mono text-[11px]">{m.id}</span>
                          </span>
                          {m.meta && (
                            <span className="shrink-0 text-[10px] text-zinc-400">{m.meta}</span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Generation Sliders */}
              <div className="grid grid-cols-1 gap-4 border-t border-zinc-800 pt-4 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex justify-between text-xs text-zinc-300">
                    <span>Max Response Tokens</span>
                    <span className="font-mono text-amber-300">{llmSettings.maxLength}</span>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={1024}
                    step={16}
                    value={llmSettings.maxLength}
                    onChange={(e) => updateLlmSettings({ maxLength: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs text-zinc-300">
                    <span>Context Budget (Tokens)</span>
                    <span className="font-mono text-amber-300">{llmSettings.maxContextLength}</span>
                  </div>
                  <input
                    type="range"
                    min={1024}
                    max={16384}
                    step={512}
                    value={llmSettings.maxContextLength}
                    onChange={(e) => updateLlmSettings({ maxContextLength: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs text-zinc-300">
                    <span>Temperature</span>
                    <span className="font-mono text-amber-300">
                      {llmSettings.temperature.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1.4}
                    step={0.05}
                    value={llmSettings.temperature}
                    onChange={(e) => updateLlmSettings({ temperature: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs text-zinc-300">
                    <span>Repetition Penalty (Horde)</span>
                    <span className="font-mono text-amber-300">{llmSettings.repPen.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={1.3}
                    step={0.01}
                    value={llmSettings.repPen}
                    onChange={(e) => updateLlmSettings({ repPen: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </div>
              </div>
            </>
          ) : (
            /* IMAGE GEN BACKEND TAB */
            <>
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
                <button
                  type="button"
                  onClick={() => updateImageSettings({ provider: 'horde' })}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    isHordeImage
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Horde Image (Free)
                </button>
                <button
                  type="button"
                  onClick={() => updateImageSettings({ provider: 'openai-compat' })}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    !isHordeImage
                      ? 'bg-sky-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  OpenAI-Compatible Images
                </button>
              </div>

              {isHordeImage ? (
                <div className="space-y-4">
                  <p className="text-xs text-zinc-400">
                    Uses your AI Horde key (<code>{llmSettings.hordeApiKey || '0000000000'}</code>)
                    at 512&times;512 (avatars) / 512&times;384 (scenes) so even anonymous free play
                    needs zero kudos.
                  </p>

                  <div>
                    <div className="mb-1 flex justify-between text-xs text-zinc-300">
                      <span>Diffusion Steps (&le; 25 is free anonymous)</span>
                      <span className="font-mono text-emerald-300">{imageSettings.hordeSteps}</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={35}
                      step={1}
                      value={imageSettings.hordeSteps}
                      onChange={(e) =>
                        updateImageSettings({ hordeSteps: Number(e.target.value) })
                      }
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
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Calls <code>{imageSettings.openaiBaseUrl.trim().replace(/\/+$/, '') || '...'}/images/generations</code>.
                    </p>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">
                      Image API Key <span className="text-zinc-500">(optional for local bridges)</span>
                    </label>
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={imageSettings.openaiApiKey}
                      onChange={(e) => updateImageSettings({ openaiApiKey: e.target.value })}
                      placeholder="sk-..."
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">
                      Image Model ID
                    </label>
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
                  <div>
                    <h3 className="text-xs font-semibold text-zinc-200">
                      {isHordeImage
                        ? `AI Horde Image Model (${imageSettings.hordeModel || 'Auto fastest worker'})`
                        : `Fetched Image Models (${availableImageModels.length})`}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isHordeImage && imageSettings.hordeModel && (
                      <button
                        type="button"
                        onClick={() => updateImageSettings({ hordeModel: '' })}
                        className="rounded-md border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                      >
                        Auto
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
                      Fetch Image Models
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={imageFilter}
                  onChange={(e) => setImageFilter(e.target.value)}
                  placeholder="Search image models (e.g., albedo, flux, dreamshaper, anima)..."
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
                      Click &ldquo;Fetch Image Models&rdquo; to browse available generators.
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
                          {m.meta && (
                            <span className="shrink-0 text-[10px] text-zinc-400">{m.meta}</span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}

          <p className="flex items-center gap-1.5 text-[11px] text-emerald-400/90">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            All API keys and endpoint URLs stay strictly in your browser&apos;s localStorage and are
            never sent to other players over WebRTC.
          </p>
        </div>

        <div className="flex justify-end border-t border-zinc-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Save &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
}
