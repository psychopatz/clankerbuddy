import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Globe,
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
}

export function LlmDrawer({ open, onClose }: LlmDrawerProps) {
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const availableModels = useRpgStore((s) => s.availableModels);
  const loadingModels = useRpgStore((s) => s.loadingModels);
  const modelLoadError = useRpgStore((s) => s.modelLoadError);
  const updateLlmSettings = useRpgStore((s) => s.updateLlmSettings);
  const refreshModels = useRpgStore((s) => s.refreshModels);

  const [showKey, setShowKey] = useState(false);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (
      open &&
      llmSettings.provider === 'horde' &&
      availableModels.length === 0 &&
      !loadingModels
    ) {
      void refreshModels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, llmSettings.provider]);

  if (!open) return null;

  const isHorde = llmSettings.provider === 'horde';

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
              <Cpu className="h-4 w-4 text-amber-400" />
              LLM Backend & Model Picker (Active AI Runner)
            </h2>
            <p className="text-xs text-zinc-400">
              Whichever player is assigned as AI Runner executes calls locally from their browser—use AI Horde, OpenRouter, or local LM Studio / Ollama without exposing ports.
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

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {/* Provider Switcher */}
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
            <button
              type="button"
              onClick={() => updateLlmSettings({ provider: 'horde' })}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                isHorde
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
                !isHorde
                  ? 'bg-sky-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              OpenAI-Compatible API
            </button>
          </div>

          {isHorde ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-300">
                  AI Horde API Key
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
            </div>
          ) : (
            <div className="space-y-4">
              {/* Quick OpenAI-compat endpoint presets */}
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
                <p className="mt-1 text-[11px] text-zinc-500">
                  Requests go directly to <code>{llmSettings.openaiBaseUrl.trim().replace(/\/+$/, '') || '...'}/chat/completions</code>.
                  Works with OpenRouter, Groq, OpenAI, DeepSeek, Ollama, LM Studio, KoboldCpp, or your own Cloudflare Tunnel URL.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  API Key <span className="text-zinc-500">(optional for local Ollama / LM Studio / KoboldCpp)</span>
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

          {/* Shared Model Picker List */}
          <div className="space-y-2.5 border-t border-zinc-800 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-200">
                  {isHorde
                    ? `AI Horde Model Picker (${
                        llmSettings.hordeModels.length === 0
                          ? 'Auto-pick any active'
                          : `${llmSettings.hordeModels.length} selected`
                      })`
                    : `Fetched Endpoint Models (${availableModels.length})`}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {isHorde
                    ? 'Check one or more models, or leave unchecked to route to any fast worker.'
                    : 'Click Fetch Models to query GET /models from your custom Base URL.'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {isHorde && llmSettings.hordeModels.length > 0 && (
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
              placeholder="Search models (e.g., llama, mistral, qwen, deepseek, claude)..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
            />

            {modelLoadError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-2.5 text-xs text-rose-300">
                {modelLoadError}
              </div>
            )}

            <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/40 p-2">
              {loadingModels && availableModels.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-500">Fetching models...</div>
              ) : filteredModels.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-500">
                  {availableModels.length === 0
                    ? 'Click "Fetch Models" to load available models from this backend.'
                    : 'No models match your search.'}
                </div>
              ) : (
                filteredModels.slice(0, 80).map((m) => {
                  const selected = isHorde
                    ? llmSettings.hordeModels.includes(m.id)
                    : llmSettings.openaiModel.trim() === m.id;

                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (isHorde) {
                          toggleHordeModel(m.id);
                        } else {
                          updateLlmSettings({ openaiModel: m.id });
                        }
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                        selected
                          ? isHorde
                            ? 'bg-amber-500/15 text-amber-100'
                            : 'bg-sky-500/15 text-sky-100'
                          : 'text-zinc-300 hover:bg-zinc-800/70'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <CheckCircle2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            selected
                              ? isHorde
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
                <span className="font-mono text-amber-300">{llmSettings.temperature.toFixed(2)}</span>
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
            Save & Close
          </button>
        </div>
      </div>
    </div>
  );
}
