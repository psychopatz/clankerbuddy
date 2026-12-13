import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Search,
  Server,
  Share2,
  Trash2,
} from 'lucide-react';
import { ONNX_RAG_MODEL_PRESETS } from '../../data/presets';
import { detectLocalHardware } from '../../services/compute/hardware';
import type { CachedOnnxModelInfo } from '../../services/storage/onnxCache';
import { clearVectorCache } from '../../services/storage/vectorDb';
import { confirmAction } from '../../store/useConfirmStore';
import { useRpgStore } from '../../store/useRpgStore';
import { OnnxHubSearchBox } from '../OnnxHubSearchBox';

interface RagSharingTabProps {
  cachedModels: Record<string, CachedOnnxModelInfo>;
  onDeleteCachedModel: (modelId: string) => Promise<void>;
}

export function RagSharingTab({ cachedModels, onDeleteCachedModel }: RagSharingTabProps) {
  const ragSettings = useRpgStore((s) => s.ragSettings);
  const ragWorkerStatus = useRpgStore((s) => s.ragWorkerStatus);
  const updateRagSettings = useRpgStore((s) => s.updateRagSettings);
  const warmupRagModel = useRpgStore((s) => s.warmupRagModel);
  const pushToast = useRpgStore((s) => s.pushToast);

  const [onnxRagBrowserTab, setOnnxRagBrowserTab] = useState<'presets' | 'hub'>('presets');
  const [showApiKey, setShowApiKey] = useState(false);

  const hw = detectLocalHardware();
  const selectedOnnxRagId = ragSettings.onnxModel.trim();
  const selectedOnnxRagCached = Boolean(cachedModels[selectedOnnxRagId]);
  const selectedOnnxRagLoaded =
    ragWorkerStatus.state === 'ready' && ragWorkerStatus.model === selectedOnnxRagId;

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

  return (
    <>
      {/* Volunteer as Dedicated Server Manager */}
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
            Enable this if you have a powerful PC (local GPU, LM Studio/Ollama, Browser ONNX, or
            high-kudos Horde key). The room&apos;s Auto-Balancer will prioritize your machine as the
            primary compute server for Text, Image, and ONNX RAG.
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
            When enabled, the Host&apos;s Auto-Balancer can route Text, Image, or ONNX RAG jobs
            through your browser to spread Horde rate limits or leverage a stronger PC. Your API
            keys never leave your device.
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
                    <p className="mt-1 text-[11px] leading-snug text-zinc-400">{preset.note}</p>
                  </button>
                );
              })}
            </div>
          ) : (
            <OnnxHubSearchBox
              task="feature-extraction"
              selectedModelId={selectedOnnxRagId}
              loadedModelId={ragWorkerStatus.state === 'ready' ? ragWorkerStatus.model : undefined}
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
                    onClick={() => void onDeleteCachedModel(selectedOnnxRagId)}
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
              <div className="flex gap-1.5">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={ragSettings.openaiApiKey}
                  onChange={(e) => updateRagSettings({ openaiApiKey: e.target.value })}
                  placeholder="Leave blank for local"
                  className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-zinc-400 hover:text-zinc-100"
                >
                  {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {ragSettings.provider === 'bm25' && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-3 text-xs text-amber-200">
          Zero-download pure JavaScript BM25 retrieval (&lt;2 ms per turn). Ideal for weak devices or
          phones — if another player in your room runs ONNX, Auto-Balance will automatically use
          their ONNX worker instead!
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
            <span className="font-mono text-violet-300">{ragSettings.recentWindowEntries}</span>
          </div>
          <input
            type="range"
            min={4}
            max={20}
            step={2}
            value={ragSettings.recentWindowEntries}
            onChange={(e) => updateRagSettings({ recentWindowEntries: Number(e.target.value) })}
            className="w-full accent-violet-500"
          />
          <p className="mt-1 text-[10px] text-zinc-500">
            Newest entries sent verbatim; older turns move to the RAG pool to keep prompts fast.
          </p>
        </div>
      </div>
    </>
  );
}
