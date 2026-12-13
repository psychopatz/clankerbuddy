import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Server,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  ONNX_LLM_MODEL_PRESETS,
  ONNX_RAG_MODEL_PRESETS,
  OPENAI_ENDPOINT_PRESETS,
} from '../data/presets';
import { detectLocalHardware } from '../services/compute/hardware';
import { isAnonymousHordeKey } from '../services/horde/auth';
import {
  deleteCachedOnnxModel,
  listCachedOnnxModels,
  type CachedOnnxModelInfo,
} from '../services/storage/onnxCache';
import { clearVectorCache } from '../services/storage/vectorDb';
import { confirmAction } from '../store/useConfirmStore';
import { useRpgStore } from '../store/useRpgStore';
import type { LlmProviderKind, OnnxDtype } from '../types/rpg';
import { OnnxHubSearchBox } from './OnnxHubSearchBox';

interface LlmDrawerProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'text' | 'image' | 'rag';
}

export function LlmDrawer({ open, onClose, initialTab = 'text' }: LlmDrawerProps) {
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const availableModels = useRpgStore((s) => s.availableModels);
  const loadingModels = useRpgStore((s) => s.loadingModels);
  const modelLoadError = useRpgStore((s) => s.modelLoadError);
  const hordeAccountStatus = useRpgStore((s) => s.hordeAccountStatus);
  const checkingHordeAccount = useRpgStore((s) => s.checkingHordeAccount);
  const updateLlmSettings = useRpgStore((s) => s.updateLlmSettings);
  const refreshModels = useRpgStore((s) => s.refreshModels);
  const checkHordeAccount = useRpgStore((s) => s.checkHordeAccount);

  const imageSettings = useRpgStore((s) => s.imageSettings);
  const availableImageModels = useRpgStore((s) => s.availableImageModels);
  const loadingImageModels = useRpgStore((s) => s.loadingImageModels);
  const imageModelLoadError = useRpgStore((s) => s.imageModelLoadError);
  const updateImageSettings = useRpgStore((s) => s.updateImageSettings);
  const refreshImageModels = useRpgStore((s) => s.refreshImageModels);

  const ragSettings = useRpgStore((s) => s.ragSettings);
  const ragWorkerStatus = useRpgStore((s) => s.ragWorkerStatus);
  const onnxLlmStatus = useRpgStore((s) => s.onnxLlmStatus);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const updateRagSettings = useRpgStore((s) => s.updateRagSettings);
  const warmupRagModel = useRpgStore((s) => s.warmupRagModel);
  const warmupOnnxLlm = useRpgStore((s) => s.warmupOnnxLlm);
  const pushToast = useRpgStore((s) => s.pushToast);

  const hw = detectLocalHardware();

  const [section, setSection] = useState<'text' | 'image' | 'rag'>(initialTab);
  const [showKey, setShowKey] = useState(false);
  const [filter, setFilter] = useState('');
  const [imageFilter, setImageFilter] = useState('');
  const [onnxLlmBrowserTab, setOnnxLlmBrowserTab] = useState<'presets' | 'hub'>('presets');
  const [onnxLlmTierFilter, setOnnxLlmTierFilter] = useState<'All' | 'Tiny' | 'Small' | 'Medium' | 'Large'>('All');
  const [onnxRagBrowserTab, setOnnxRagBrowserTab] = useState<'presets' | 'hub'>('presets');
  const [cachedModels, setCachedModels] = useState<Record<string, CachedOnnxModelInfo>>({});

  const refreshCachedModels = () => {
    void listCachedOnnxModels().then(setCachedModels);
  };

  useEffect(() => {
    if (open) {
      setSection(initialTab);
      refreshCachedModels();
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (open && (onnxLlmStatus.state === 'ready' || ragWorkerStatus.state === 'ready')) {
      refreshCachedModels();
    }
  }, [open, onnxLlmStatus.state, ragWorkerStatus.state]);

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
  const isOnnxText = llmSettings.provider === 'onnx';
  const isOpenAiText = llmSettings.provider === 'openai-compat';
  const isHordeImage = imageSettings.provider === 'horde';
  const isAnonKey = isAnonymousHordeKey(llmSettings.hordeApiKey);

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

  const isAnyOnnxDownloading =
    onnxLlmStatus.state === 'loading' || ragWorkerStatus.state === 'loading';
  const isAiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';

  const handleRequestClose = async () => {
    if (isAnyOnnxDownloading) {
      const ok = await confirmAction({
        title: 'ONNX Download in Progress',
        message:
          'An ONNX model is currently downloading/compiling.\n\nClosing this studio hides the progress bar, though the Web Worker will keep finishing in the background. Close anyway?',
        confirmLabel: 'Close Studio',
        cancelLabel: 'Stay & Monitor',
        tone: 'warning',
      });
      if (!ok) return;
    }
    onClose();
  };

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

  const handleClearVectors = async () => {
    const ok = await confirmAction({
      title: 'Clear Cached RAG Vectors?',
      message:
        'This deletes all stored semantic embeddings from IndexedDB. Archived story turns will need to be re-embedded on the next round.',
      confirmLabel: 'Clear Vectors',
      cancelLabel: 'Cancel',
      tone: 'danger',
    });
    if (!ok) return;
    await clearVectorCache();
    pushToast({
      variant: 'info',
      title: 'Vector cache cleared',
      description: 'Archived story beats will re-embed automatically on the next turn.',
    });
  };

  const handleDeleteCachedModel = async (modelId: string) => {
    const ok = await confirmAction({
      title: 'Delete Downloaded ONNX Model?',
      message: `Remove cached weights for "${modelId}" from browser storage? You will need to download it again before running it offline.`,
      confirmLabel: 'Delete Cache',
      cancelLabel: 'Keep Model',
      tone: 'danger',
    });
    if (!ok) return;
    const removed = await deleteCachedOnnxModel(modelId);
    refreshCachedModels();
    if (removed > 0) {
      pushToast({
        variant: 'info',
        title: 'Cached ONNX weights removed',
        description: `Freed ${removed} cached file(s) for ${modelId}.`,
      });
    }
  };

  const visibleOnnxLlmPresets =
    onnxLlmTierFilter === 'All'
      ? ONNX_LLM_MODEL_PRESETS
      : ONNX_LLM_MODEL_PRESETS.filter((p) => p.tier === onnxLlmTierFilter);

  const selectedOnnxLlmId = llmSettings.onnxModel.trim();
  const selectedOnnxLlmCached = Boolean(cachedModels[selectedOnnxLlmId]);
  const selectedOnnxLlmLoaded =
    (onnxLlmStatus.state === 'ready' || onnxLlmStatus.state === 'generating') &&
    onnxLlmStatus.model === selectedOnnxLlmId;

  const selectedOnnxRagId = ragSettings.onnxModel.trim();
  const selectedOnnxRagCached = Boolean(cachedModels[selectedOnnxRagId]);
  const selectedOnnxRagLoaded =
    ragWorkerStatus.state === 'ready' && ragWorkerStatus.model === selectedOnnxRagId;

  return (
    <div
      onClick={() => void handleRequestClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
        <div
        onClick={(e) => e.stopPropagation()}
        className="cb-animate-modal flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
              <Cpu className="h-4 w-4 text-amber-400" />
              AI, Image &amp; Semantic RAG Studio
            </h2>
            <p className="text-xs text-zinc-400">
              Every player can configure their own AI Horde key, local GPU endpoint, or ONNX RAG
              model to share and balance party usage.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRequestClose()}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 3 Top-Level Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-zinc-800 bg-zinc-900/40 px-5 py-2.5">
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
            Text LLM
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
            Image Gen
          </button>
          <button
            type="button"
            onClick={() => setSection('rag')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'rag'
                ? 'bg-violet-500/20 text-violet-200 ring-1 ring-violet-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            Semantic RAG &amp; Sharing
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {section === 'text' ? (
            <>
              {/* 3-Way Text Provider Switcher */}
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
                <button
                  type="button"
                  onClick={() => void handleSwitchLlmProvider('horde')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                    isHordeText
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Horde
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchLlmProvider('openai-compat')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                    isOpenAiText
                      ? 'bg-sky-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  OpenAI-Compat
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchLlmProvider('onnx')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                    isOnnxText
                      ? 'bg-violet-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Server className="h-3.5 w-3.5" />
                  Local ONNX
                </button>
              </div>

              {/* AI Horde API Key — strictly contained inside AI Horde provider */}
              {isHordeText && (
              <div className="space-y-2 rounded-xl border border-amber-500/25 bg-zinc-900/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-zinc-200">
                    AI Horde API Key{' '}
                    <span className="font-normal text-zinc-400">
                      (default: <code>00000</code> anonymous)
                    </span>
                  </label>
                  {hordeAccountStatus && (
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        hordeAccountStatus.anonymous
                          ? 'bg-zinc-800 text-zinc-300'
                          : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {hordeAccountStatus.username} ·{' '}
                      {hordeAccountStatus.anonymous
                        ? 'Anon tier'
                        : `${hordeAccountStatus.kudos.toLocaleString()} kudos`}
                    </span>
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={llmSettings.hordeApiKey}
                    onChange={(e) => updateLlmSettings({ hordeApiKey: e.target.value })}
                    placeholder="00000 (anonymous free play)"
                    className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-zinc-400 hover:text-zinc-100"
                    title={showKey ? 'Hide key' : 'Show key'}
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    disabled={checkingHordeAccount}
                    onClick={() => void checkHordeAccount()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                    title="Verify key and check kudos balance (used by party Auto-Balancer)"
                  >
                    {checkingHordeAccount ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    Check Key
                  </button>
                </div>

                <p className="text-[11px] text-zinc-500">
                  {isAnonKey
                    ? 'Leave as 00000 for free anonymous play (normalized automatically to 0000000000). Register a free key at aihorde.net/register for higher priority.'
                    : 'Registered Horde key detected — Auto-Balance will weight your kudos fairly across the party without ever sharing your key.'}
                </p>

                {/* Fast Mode (<7B Models) Toggle with Explicit Warning */}
                <div className="mt-2 rounded-xl border border-amber-500/30 bg-zinc-950/75 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                      <Zap
                        className={`h-3.5 w-3.5 ${
                          llmSettings.hordeFastMode ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      />
                      Fast Mode (Allow &lt;7B / Small Models)
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateLlmSettings({ hordeFastMode: !llmSettings.hordeFastMode })
                      }
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                        llmSettings.hordeFastMode
                          ? 'border-amber-400/70 bg-amber-500 text-zinc-950 hover:bg-amber-400'
                          : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                      }`}
                    >
                      {llmSettings.hordeFastMode ? 'Fast Mode ON' : 'Quality 7B+ Only'}
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                    {llmSettings.hordeFastMode ? (
                      <span className="inline-flex items-start gap-1.5 text-amber-200/90">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span>
                          <strong>Warning:</strong> Unlocks fast 0.6B–4B workers when larger AI
                          Horde models are congested and uses a compact prompt. Replies are much
                          faster, but story memory and prose coherence are noticeably lower.
                        </span>
                      </span>
                    ) : (
                      'Default quality guard: filters out sub-7B & debug Horde workers and keeps a sticky session model for coherent scenes.'
                    )}
                  </p>
                </div>
              </div>
              )}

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
                    Turns this browser tab into a self-contained local LLM server for the entire
                    party over WebRTC — zero external APIs or Horde queues. Best on desktop GPUs
                    with WebGPU; models cache in your browser after the first download.
                  </p>

                  {/* Curated Presets vs Live Hugging Face ONNX Search Switcher */}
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
                            onClick={() =>
                              void handleSelectOnnxLlm(preset.id, preset.recommendedDtype)
                            }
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
                            <p className="mt-1 text-[11px] leading-snug text-zinc-400">
                              {preset.note}
                            </p>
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
                      <label className="mb-1 block text-[11px] font-medium text-zinc-300">
                        Quant
                      </label>
                      <select
                        value={llmSettings.onnxDtype}
                        onChange={(e) =>
                          updateLlmSettings({ onnxDtype: e.target.value as OnnxDtype })
                        }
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
                        disabled={
                          onnxLlmStatus.state === 'loading' || onnxLlmStatus.state === 'generating'
                        }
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

                  {/* Live ONNX LLM Worker & Cache Status */}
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
                          onClick={() => void handleDeleteCachedModel(selectedOnnxLlmId)}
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
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={llmSettings.openaiApiKey}
                      onChange={(e) => updateLlmSettings({ openaiApiKey: e.target.value })}
                      placeholder="sk-... (leave blank if endpoint needs no auth)"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                    />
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

              {/* Text Model Picker List (for AI Horde & OpenAI-Compat) */}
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
                          {m.meta && (
                            <span className="shrink-0 text-[10px] text-zinc-400">{m.meta}</span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
              )}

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
                    <span>Context Ceiling (Tokens)</span>
                    <span className="font-mono text-amber-300">{llmSettings.maxContextLength}</span>
                  </div>
                  <input
                    type="range"
                    min={1024}
                    max={16384}
                    step={512}
                    value={llmSettings.maxContextLength}
                    onChange={(e) =>
                      updateLlmSettings({ maxContextLength: Number(e.target.value) })
                    }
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
          ) : section === 'image' ? (
            /* IMAGE GEN TAB */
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
                  AI Horde Multi-Lane (Free)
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
                  <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-zinc-900/50 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-zinc-200">
                        AI Horde API Key{' '}
                        <span className="font-normal text-zinc-400">
                          (default: <code>00000</code> anonymous)
                        </span>
                      </label>
                      {hordeAccountStatus && (
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            hordeAccountStatus.anonymous
                              ? 'bg-zinc-800 text-zinc-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {hordeAccountStatus.username} ·{' '}
                          {hordeAccountStatus.anonymous
                            ? 'Anon tier'
                            : `${hordeAccountStatus.kudos.toLocaleString()} kudos`}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={llmSettings.hordeApiKey}
                        onChange={(e) => updateLlmSettings({ hordeApiKey: e.target.value })}
                        placeholder="00000 (anonymous free play)"
                        className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-zinc-400 hover:text-zinc-100"
                        title={showKey ? 'Hide key' : 'Show key'}
                      >
                        {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        disabled={checkingHordeAccount}
                        onClick={() => void checkHordeAccount()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                      >
                        {checkingHordeAccount ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Zap className="h-3.5 w-3.5" />
                        )}
                        Check Key
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-3 text-xs text-emerald-200">
                    <strong>Parallel Multi-Lane Auto Mode:</strong> When no single model is forced,
                    ClankerBuddy races the 2 fastest compatible Horde lanes concurrently — fastest
                    image wins and immediately cancels the slower lane!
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
          ) : (
            /* SEMANTIC RAG & PARTY SHARING TAB */
            <>
              {/* Volunteer as Dedicated Server Manager (for powerful PCs) */}
              <div className="flex items-start justify-between gap-4 rounded-xl border border-violet-500/35 bg-violet-950/20 p-3.5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-violet-200">
                    <Server className="h-3.5 w-3.5" />
                    Volunteer as Party Server Manager
                    <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] font-normal text-emerald-300">
                      {hw.hasWebGpu ? 'WebGPU' : 'WASM'} · {hw.cpuCores}c
                      {hw.deviceMemoryGb ? ` · ${hw.deviceMemoryGb}GB` : ''}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-zinc-300">
                    Enable this if you have a powerful PC (local GPU, LM Studio/Ollama, Browser
                    ONNX, or high-kudos Horde key). The room&apos;s Auto-Balancer will prioritize
                    your machine as the primary compute server for Text, Image, and ONNX RAG.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !ragSettings.volunteerServerManager;
                    updateRagSettings({
                      volunteerServerManager: next,
                      ...(next ? { shareCompute: true } : {}),
                    });
                  }}
                  className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    ragSettings.volunteerServerManager
                      ? 'border-violet-400/70 bg-violet-500 text-zinc-950'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {ragSettings.volunteerServerManager ? 'Server Mgr ON' : 'Volunteer'}
                </button>
              </div>

              {/* Share Compute Opt-In Toggle */}
              <div className="flex items-start justify-between gap-4 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
                    <Share2 className="h-3.5 w-3.5" />
                    Share My AI, Image &amp; RAG Compute With Party
                  </div>
                  <p className="text-[11px] leading-relaxed text-zinc-300">
                    When enabled, the Host&apos;s Auto-Balancer can route Text, Image, or ONNX RAG
                    jobs through your browser to spread Horde rate limits or leverage a stronger PC.
                    Your API keys never leave your device.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => updateRagSettings({ shareCompute: !ragSettings.shareCompute })}
                  className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    ragSettings.shareCompute
                      ? 'border-emerald-400/60 bg-emerald-500 text-zinc-950'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {ragSettings.shareCompute ? 'Sharing ON' : 'Sharing OFF'}
                </button>
              </div>

              {/* RAG Provider Switcher */}
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
                <button
                  type="button"
                  onClick={() => updateRagSettings({ provider: 'onnx' })}
                  className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                    ragSettings.provider === 'onnx'
                      ? 'bg-violet-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  Browser ONNX
                </button>
                <button
                  type="button"
                  onClick={() => updateRagSettings({ provider: 'openai-compat' })}
                  className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                    ragSettings.provider === 'openai-compat'
                      ? 'bg-sky-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  Embeddings API
                </button>
                <button
                  type="button"
                  onClick={() => updateRagSettings({ provider: 'bm25' })}
                  className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                    ragSettings.provider === 'bm25'
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  BM25 Only (0 MB)
                </button>
              </div>

              {ragSettings.provider === 'onnx' && (
                <div className="space-y-3">
                  <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setOnnxRagBrowserTab('presets')}
                      className={`rounded-md px-2.5 py-1 font-semibold transition ${
                        onnxRagBrowserTab === 'presets'
                          ? 'bg-violet-500/25 text-violet-100'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Curated ({ONNX_RAG_MODEL_PRESETS.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnnxRagBrowserTab('hub')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                        onnxRagBrowserTab === 'hub'
                          ? 'bg-violet-500/25 text-violet-100'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Search className="h-3 w-3" />
                      Search Hugging Face
                    </button>
                  </div>

                  {onnxRagBrowserTab === 'presets' ? (
                    <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                      {ONNX_RAG_MODEL_PRESETS.map((preset) => {
                        const active = selectedOnnxRagId === preset.id;
                        const isCached = Boolean(cachedModels[preset.id]);
                        const isLoaded =
                          ragWorkerStatus.state === 'ready' && ragWorkerStatus.model === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => updateRagSettings({ onnxModel: preset.id })}
                            className={`rounded-xl border p-2.5 text-left transition ${
                              active
                                ? 'border-violet-400/70 bg-violet-500/15'
                                : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-xs font-semibold text-zinc-100">
                                {preset.label.split(' (')[0]}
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
                                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                                  {preset.sizeLabel}
                                </span>
                              </div>
                            </div>
                            <p className="mt-1 text-[11px] leading-snug text-zinc-400">
                              {preset.note}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <OnnxHubSearchBox
                      task="feature-extraction"
                      selectedModelId={selectedOnnxRagId}
                      loadedModelId={
                        ragWorkerStatus.state === 'ready' ? ragWorkerStatus.model : undefined
                      }
                      cachedModels={cachedModels}
                      onSelectModel={(modelId) => updateRagSettings({ onnxModel: modelId })}
                    />
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">
                      ONNX Model ID (editable HuggingFace ONNX repo)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={ragSettings.onnxModel}
                        onChange={(e) => updateRagSettings({ onnxModel: e.target.value })}
                        placeholder="TaylorAI/bge-micro-v2"
                        className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={ragWorkerStatus.state === 'loading'}
                        onClick={() => void warmupRagModel()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-violet-400 disabled:opacity-50"
                      >
                        {ragWorkerStatus.state === 'loading' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : selectedOnnxRagLoaded ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        {selectedOnnxRagLoaded
                          ? 'Loaded'
                          : selectedOnnxRagCached
                            ? 'Load Cache'
                            : 'Download'}
                      </button>
                    </div>
                  </div>

                  {/* Live ONNX Web Worker & Cache Status */}
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-zinc-300">
                        RAG Status:{' '}
                        <span
                          className={
                            selectedOnnxRagLoaded
                              ? 'text-emerald-400'
                              : ragWorkerStatus.state === 'error'
                                ? 'text-rose-400'
                                : selectedOnnxRagCached
                                  ? 'text-emerald-300'
                                  : 'text-violet-300'
                          }
                        >
                          {selectedOnnxRagLoaded
                            ? `Downloaded & Loaded (${ragWorkerStatus.backend?.toUpperCase() || 'WASM'})`
                            : ragWorkerStatus.state === 'loading'
                              ? `${selectedOnnxRagCached ? 'Loading from cache' : 'Downloading'} (${ragWorkerStatus.progress ?? 0}%)`
                              : ragWorkerStatus.state === 'error'
                                ? 'Error (using BM25 fallback)'
                                : selectedOnnxRagCached
                                  ? 'Downloaded (cached on disk — auto-loads on long turns)'
                                  : 'Not downloaded yet (auto-loads on first long turn, or click Download)'}
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        {selectedOnnxRagCached && ragWorkerStatus.state !== 'loading' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteCachedModel(selectedOnnxRagId)}
                            className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-rose-300"
                            title="Delete downloaded RAG ONNX model from browser cache"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete Model
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleClearVectors()}
                          className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-rose-300"
                          title="Clear cached IndexedDB vectors"
                        >
                          <Trash2 className="h-3 w-3" />
                          Clear Vectors
                        </button>
                      </div>
                    </div>

                    {ragWorkerStatus.state === 'loading' && (
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full bg-violet-400 transition-all"
                          style={{ width: `${ragWorkerStatus.progress ?? 10}%` }}
                        />
                      </div>
                    )}

                    {ragWorkerStatus.state === 'error' && ragWorkerStatus.error && (
                      <p className="mt-1.5 text-[11px] text-rose-300">{ragWorkerStatus.error}</p>
                    )}
                  </div>
                </div>
              )}

              {ragSettings.provider === 'openai-compat' && (
                <div className="space-y-3">
                  <p className="text-xs text-zinc-400">
                    Offload embeddings to your local LM Studio, Ollama, or OpenAI-compatible{' '}
                    <code>/v1/embeddings</code> endpoint — zero browser download!
                  </p>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">
                      Embeddings API Base URL
                    </label>
                    <input
                      type="url"
                      value={ragSettings.openaiBaseUrl}
                      onChange={(e) => updateRagSettings({ openaiBaseUrl: e.target.value })}
                      placeholder="http://localhost:1234/v1"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-300">
                        Embedding Model ID
                      </label>
                      <input
                        type="text"
                        value={ragSettings.openaiModel}
                        onChange={(e) => updateRagSettings({ openaiModel: e.target.value })}
                        placeholder="text-embedding-nomic-embed-text-v1.5"
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-300">
                        API Key (optional)
                      </label>
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={ragSettings.openaiApiKey}
                        onChange={(e) => updateRagSettings({ openaiApiKey: e.target.value })}
                        placeholder="Leave blank for local"
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {ragSettings.provider === 'bm25' && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-3 text-xs text-amber-200">
                  Zero-download pure JavaScript BM25 retrieval (&lt;2 ms per turn). Ideal for weak
                  devices or phones — if another player in your room runs ONNX, Auto-Balance will
                  automatically use their ONNX worker instead!
                </div>
              )}

              {/* Context Window & Recall Budget Sliders */}
              <div className="grid grid-cols-1 gap-4 border-t border-zinc-800 pt-4 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex justify-between text-xs text-zinc-300">
                    <span>Recalled Past Memories (Top-K)</span>
                    <span className="font-mono text-violet-300">{ragSettings.topK}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    step={1}
                    value={ragSettings.topK}
                    onChange={(e) => updateRagSettings({ topK: Number(e.target.value) })}
                    className="w-full accent-violet-500"
                  />
                  <p className="mt-1 text-[10px] text-zinc-500">
                    Older scene beats retrieved via semantic + keyword fusion.
                  </p>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs text-zinc-300">
                    <span>Verbatim Recent Window (Entries)</span>
                    <span className="font-mono text-violet-300">
                      {ragSettings.recentWindowEntries}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={20}
                    step={2}
                    value={ragSettings.recentWindowEntries}
                    onChange={(e) =>
                      updateRagSettings({ recentWindowEntries: Number(e.target.value) })
                    }
                    className="w-full accent-violet-500"
                  />
                  <p className="mt-1 text-[10px] text-zinc-500">
                    Newest entries sent verbatim; older turns move to the RAG pool to keep prompts
                    fast.
                  </p>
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
            onClick={() => void handleRequestClose()}
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Save &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
}
