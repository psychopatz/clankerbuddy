import { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ONNX_LLM_MODEL_PRESETS, OPENAI_ENDPOINT_PRESETS } from '../../data/presets';
import { detectLocalHardware } from '../../services/compute/hardware';
import { isDebugModeEnabled } from '../../services/debug/debugMode';
import type { CachedOnnxModelInfo } from '../../services/storage/onnxCache';
import { confirmAction } from '../../store/useConfirmStore';
import { useRpgStore } from '../../store/useRpgStore';
import type { LlmProviderKind, OnnxDtype } from '../../types/rpg';
import { OnnxHubSearchBox } from '../OnnxHubSearchBox';
import { HordeKeyCard } from './HordeKeyCard';

interface TextLlmTabProps {
  cachedModels: Record<string, CachedOnnxModelInfo>;
  onDeleteCachedModel: (modelId: string) => Promise<void>;
}

export function TextLlmTab({ cachedModels, onDeleteCachedModel }: TextLlmTabProps) {
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const availableModels = useRpgStore((s) => s.availableModels);
  const loadingModels = useRpgStore((s) => s.loadingModels);
  const modelLoadError = useRpgStore((s) => s.modelLoadError);
  const onnxLlmStatus = useRpgStore((s) => s.onnxLlmStatus);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const updateLlmSettings = useRpgStore((s) => s.updateLlmSettings);
  const refreshModels = useRpgStore((s) => s.refreshModels);
  const warmupOnnxLlm = useRpgStore((s) => s.warmupOnnxLlm);

  const [showOpenAiKey, setShowOpenAiKey] = useState(false);
  const [filter, setFilter] = useState('');
  const [onnxLlmBrowserTab, setOnnxLlmBrowserTab] = useState<'presets' | 'hub'>('presets');
  const [onnxLlmTierFilter, setOnnxLlmTierFilter] = useState<
    'All' | 'Tiny' | 'Small' | 'Medium' | 'Large'
  >('All');

  const hw = detectLocalHardware();
  const isHordeText = llmSettings.provider === 'horde';
  const isOnnxText = llmSettings.provider === 'onnx';
  const isOpenAiText = llmSettings.provider === 'openai-compat';
  const isEngineOnlyText = llmSettings.provider === 'engine-only';
  const isAiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';

  const handleSwitchLlmProvider = async (nextProvider: LlmProviderKind) => {
    if (nextProvider === llmSettings.provider) return;
    if (isAiBusy || onnxLlmStatus.state === 'loading' || onnxLlmStatus.state === 'generating') {
      const ok = await confirmAction({
        title: 'Switch AI Backend While Busy?',
        message:
          'A generation or ONNX model load is currently running. Switching backends now will take effect on the next turn (and may leave the current load in progress). Switch backend anyway?',
        confirmLabel: 'Switch Backend',
        cancelLabel: 'Keep Current',
        tone: 'warning',
      });
      if (!ok) return;
    }
    updateLlmSettings({ provider: nextProvider });
  };

  const handleSelectOnnxLlm = async (modelId: string, dtype: OnnxDtype) => {
    if (
      modelId !== llmSettings.onnxModel.trim() &&
      (onnxLlmStatus.state === 'loading' || onnxLlmStatus.state === 'generating')
    ) {
      const ok = await confirmAction({
        title: 'Change ONNX Model While Active?',
        message:
          'The current ONNX model is still loading or generating. Switching models now will require loading the new weights before the next turn. Continue?',
        confirmLabel: 'Switch Model',
        cancelLabel: 'Keep Current',
        tone: 'warning',
      });
      if (!ok) return;
    }
    updateLlmSettings({ onnxModel: modelId, onnxDtype: dtype });
  };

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

  const visibleOnnxLlmPresets =
    onnxLlmTierFilter === 'All'
      ? ONNX_LLM_MODEL_PRESETS
      : ONNX_LLM_MODEL_PRESETS.filter((p) => p.tier === onnxLlmTierFilter);

  const selectedOnnxLlmId = llmSettings.onnxModel.trim();
  const selectedOnnxLlmCached = Boolean(cachedModels[selectedOnnxLlmId]);
  const selectedOnnxLlmLoaded =
    (onnxLlmStatus.state === 'ready' || onnxLlmStatus.state === 'generating') &&
    onnxLlmStatus.model === selectedOnnxLlmId;

  return (
    <>
      {/* Text Provider Switcher (Engine Only is strictly gated behind Debug Mode!) */}
      <div
        className={`grid grid-cols-2 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1 ${
          isDebugModeEnabled() ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
        }`}
      >
        <button
          type="button"
          onClick={() => void handleSwitchLlmProvider('horde')}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
            isHordeText ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          AI Horde
        </button>
        <button
          type="button"
          onClick={() => void handleSwitchLlmProvider('openai-compat')}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
            isOpenAiText ? 'bg-sky-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Globe className="h-3.5 w-3.5" />
          OpenAI-Compat
        </button>
        <button
          type="button"
          onClick={() => void handleSwitchLlmProvider('onnx')}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
            isOnnxText ? 'bg-violet-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Server className="h-3.5 w-3.5" />
          Local ONNX
        </button>
        {isDebugModeEnabled() && (
          <button
            type="button"
            onClick={() => void handleSwitchLlmProvider('engine-only')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
              isEngineOnlyText ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Engine Only (Debug)
          </button>
        )}
      </div>

      {/* Pure Engine (No-LLM) Benchmark Mode Info */}
      {isEngineOnlyText && (
        <div className="space-y-1.5 rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3.5 text-xs text-emerald-100">
          <div className="font-semibold text-emerald-200">
            ⚙️ Pure Engine / No-LLM Benchmark Mode Active (0ms · 0 tokens)
          </div>
          <p className="text-[11px] leading-relaxed text-emerald-200/80">
            Runs the exact production pipeline (intent compiler, 3D dice, PZ wounds, stomach &amp;
            nutrients, combat, weather, NPC feelings, and prompt builder) without calling any
            external or local LLM. Every turn outputs the exact settled state &amp; prompt token
            count so you can stress-test mechanics instantly.
          </p>
        </div>
      )}

      {/* AI Horde Key + Fast Mode (Strictly contained in AI Horde provider) */}
      {isHordeText && <HordeKeyCard accent="amber" showFastModeToggle />}

      {/* Local ONNX Text LLM Panel */}
      {isOnnxText && (
        <div className="space-y-3 rounded-xl border border-violet-500/30 bg-violet-950/15 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-violet-200">
              Run Local ONNX Text LLM in Browser (WebGPU / WASM)
            </div>
            <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
              {hw.hasWebGpu ? 'WebGPU Detected' : 'WASM CPU Mode'} · {hw.cpuCores} cores
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-300">
            Turns this browser tab into a self-contained local LLM server for the entire party over
            WebRTC — zero external APIs or Horde queues. Best on desktop GPUs with WebGPU; models
            cache in your browser after the first download.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setOnnxLlmBrowserTab('presets')}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  onnxLlmBrowserTab === 'presets'
                    ? 'bg-violet-500/25 text-violet-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Curated ({ONNX_LLM_MODEL_PRESETS.length})
              </button>
              <button
                type="button"
                onClick={() => setOnnxLlmBrowserTab('hub')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                  onnxLlmBrowserTab === 'hub'
                    ? 'bg-violet-500/25 text-violet-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Search className="h-3 w-3" />
                Search Hugging Face
              </button>
            </div>

            {onnxLlmBrowserTab === 'presets' && (
              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                {(['All', 'Tiny', 'Small', 'Medium', 'Large'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setOnnxLlmTierFilter(tier)}
                    className={`rounded-md border px-2 py-0.5 font-medium transition ${
                      onnxLlmTierFilter === tier
                        ? 'border-violet-400/70 bg-violet-500/20 text-violet-100'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tier === 'Large' ? 'Large (3B–4B)' : tier}
                  </button>
                ))}
              </div>
            )}
          </div>

          {onnxLlmBrowserTab === 'presets' ? (
            <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {visibleOnnxLlmPresets.map((preset) => {
                const active = selectedOnnxLlmId === preset.id;
                const isCached = Boolean(cachedModels[preset.id]);
                const isLoaded =
                  (onnxLlmStatus.state === 'ready' || onnxLlmStatus.state === 'generating') &&
                  onnxLlmStatus.model === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => void handleSelectOnnxLlm(preset.id, preset.recommendedDtype)}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      active
                        ? 'border-violet-400/75 bg-violet-500/20'
                        : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-semibold text-zinc-100">
                        {preset.label}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {isLoaded ? (
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            Loaded
                          </span>
                        ) : isCached ? (
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            Downloaded
                          </span>
                        ) : null}
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                            preset.tier === 'Large'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-zinc-800 text-violet-300'
                          }`}
                        >
                          {preset.sizeLabel}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-zinc-400">{preset.note}</p>
                  </button>
                );
              })}
            </div>
          ) : (
            <OnnxHubSearchBox
              task="text-generation"
              selectedModelId={selectedOnnxLlmId}
              loadedModelId={
                onnxLlmStatus.state === 'ready' || onnxLlmStatus.state === 'generating'
                  ? onnxLlmStatus.model
                  : undefined
              }
              cachedModels={cachedModels}
              onSelectModel={(modelId, dtype) => void handleSelectOnnxLlm(modelId, dtype)}
            />
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <div className="sm:col-span-7">
              <label className="mb-1 block text-[11px] font-medium text-zinc-300">
                HuggingFace ONNX Model ID (editable)
              </label>
              <input
                type="text"
                value={llmSettings.onnxModel}
                onChange={(e) => updateLlmSettings({ onnxModel: e.target.value })}
                placeholder="onnx-community/Qwen2.5-0.5B-Instruct"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-zinc-300">Quant</label>
              <select
                value={llmSettings.onnxDtype}
                onChange={(e) => updateLlmSettings({ onnxDtype: e.target.value as OnnxDtype })}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-2 font-mono text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
              >
                <option value="q4f16">q4f16</option>
                <option value="q4">q4</option>
                <option value="q8">q8</option>
              </select>
            </div>
            <div className="flex items-end sm:col-span-3">
              <button
                type="button"
                disabled={onnxLlmStatus.state === 'loading' || onnxLlmStatus.state === 'generating'}
                onClick={() => void warmupOnnxLlm()}
                className="inline-flex h-[34px] w-full items-center justify-center gap-1.5 rounded-lg bg-violet-500 px-3 text-xs font-semibold text-zinc-950 hover:bg-violet-400 disabled:opacity-50"
              >
                {onnxLlmStatus.state === 'loading' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : selectedOnnxLlmLoaded ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {selectedOnnxLlmLoaded
                  ? 'Loaded'
                  : selectedOnnxLlmCached
                    ? 'Load Cache'
                    : 'Download'}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-zinc-300">
                ONNX LLM Status:{' '}
                <strong
                  className={
                    selectedOnnxLlmLoaded
                      ? 'text-emerald-400'
                      : onnxLlmStatus.state === 'error'
                        ? 'text-rose-400'
                        : selectedOnnxLlmCached
                          ? 'text-emerald-300'
                          : 'text-violet-300'
                  }
                >
                  {selectedOnnxLlmLoaded
                    ? `Downloaded & Loaded in RAM (${onnxLlmStatus.backend?.toUpperCase() || 'WASM'} ${onnxLlmStatus.dtype || ''})`
                    : onnxLlmStatus.state === 'generating'
                      ? 'Generating narration...'
                      : onnxLlmStatus.state === 'loading'
                        ? `${selectedOnnxLlmCached ? 'Loading from cache' : 'Downloading'} (${onnxLlmStatus.progress ?? 0}%)`
                        : onnxLlmStatus.state === 'error'
                          ? 'Error'
                          : selectedOnnxLlmCached
                            ? 'Downloaded (cached on disk — ready to load into RAM)'
                            : 'Not downloaded yet (click Download to cache locally)'}
                </strong>
              </span>
              {selectedOnnxLlmCached && onnxLlmStatus.state !== 'loading' && (
                <button
                  type="button"
                  onClick={() => void onDeleteCachedModel(selectedOnnxLlmId)}
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-rose-300"
                  title="Delete downloaded ONNX weights from browser cache"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete Cache
                </button>
              )}
            </div>
            {onnxLlmStatus.state === 'loading' && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-violet-400 transition-all"
                  style={{ width: `${onnxLlmStatus.progress ?? 8}%` }}
                />
              </div>
            )}
            {onnxLlmStatus.state === 'error' && onnxLlmStatus.error && (
              <p className="mt-1 text-[11px] text-rose-300">{onnxLlmStatus.error}</p>
            )}
          </div>
        </div>
      )}

      {/* OpenAI-Compatible Endpoint Panel */}
      {isOpenAiText && (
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
                type={showOpenAiKey ? 'text' : 'password'}
                value={llmSettings.openaiApiKey}
                onChange={(e) => updateLlmSettings({ openaiApiKey: e.target.value })}
                placeholder="sk-... (leave blank if endpoint needs no auth)"
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowOpenAiKey((v) => !v)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-zinc-400 hover:text-zinc-100"
                title={showOpenAiKey ? 'Hide key' : 'Show key'}
              >
                {showOpenAiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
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

      {/* Text Model Picker List (AI Horde & OpenAI-Compat) */}
      {!isOnnxText && (
        <div className="space-y-2.5 border-t border-zinc-800 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-zinc-200">
              {isHordeText
                ? `AI Horde Model Picker (${
                    llmSettings.hordeModels.length === 0
                      ? 'Auto-pick any active'
                      : `${llmSettings.hordeModels.length} selected`
                  })`
                : `Fetched Endpoint Models (${availableModels.length})`}
            </h3>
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

          <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/40 p-2">
            {loadingModels && availableModels.length === 0 ? (
              <div className="py-5 text-center text-xs text-zinc-500">Fetching models...</div>
            ) : filteredModels.length === 0 ? (
              <div className="py-5 text-center text-xs text-zinc-500">
                Click &ldquo;Fetch Models&rdquo; to browse available models.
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
                    {m.meta && <span className="shrink-0 text-[10px] text-zinc-400">{m.meta}</span>}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Sampling Sliders (Token budgets are managed dynamically for full unclipped responses) */}
      <div className="grid grid-cols-1 gap-4 border-t border-zinc-800 pt-4 sm:grid-cols-2">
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
    </>
  );
}
