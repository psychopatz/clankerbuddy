import { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Gauge,
  Globe,
  Loader2,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { ONNX_DECISION_MODEL_PRESETS, SYSTEMONE_DECISION_PRESETS } from '../../data/presets';
import { detectLocalHardware } from '../../services/compute/hardware';
import type { CachedOnnxModelInfo } from '../../services/storage/onnxCache';
import { useRpgStore } from '../../store/useRpgStore';

interface DecisionTabProps {
  cachedModels: Record<string, CachedOnnxModelInfo>;
  onDeleteCachedModel: (modelId: string) => Promise<void>;
}

export function DecisionTab({ cachedModels, onDeleteCachedModel }: DecisionTabProps) {
  const decisionSettings = useRpgStore((s) => s.decisionSettings);
  const decisionWorkerStatus = useRpgStore((s) => s.decisionWorkerStatus);
  const updateDecisionSettings = useRpgStore((s) => s.updateDecisionSettings);
  const warmupDecisionModel = useRpgStore((s) => s.warmupDecisionModel);

  const [showApiKey, setShowApiKey] = useState(false);

  const hw = detectLocalHardware();
  const selectedOnnxId = decisionSettings.onnxModel.trim();
  const isCached = Boolean(cachedModels[selectedOnnxId]);
  const isLoaded =
    decisionWorkerStatus.state === 'ready' && decisionWorkerStatus.model === selectedOnnxId;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-500/25 bg-amber-950/15 p-3.5 text-xs text-zinc-300">
        <div className="flex items-center gap-1.5 font-semibold text-amber-200">
          <Gauge className="h-3.5 w-3.5 text-amber-400" />
          Decision Engine (Pre-Roll Referee &amp; Post-Narration Drift Gate)
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
          Runs fast classification before your 3D dice roll (choosing <code className="text-amber-300">1–6 Dice</code>{' '}
          difficulty &amp; D&amp;D miss consequences so failed stealth/social moves don&apos;t blindly
          subtract HP) and checks GM prose for contradictions.
        </p>
      </div>

      {/* 3-Way Provider Switcher */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
        <button
          type="button"
          onClick={() => updateDecisionSettings({ provider: 'onnx' })}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
            decisionSettings.provider === 'onnx'
              ? 'bg-emerald-500 text-zinc-950'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Cpu className="h-3.5 w-3.5" />
          Browser ONNX
        </button>
        <button
          type="button"
          onClick={() => updateDecisionSettings({ provider: 'systemone-api' })}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
            decisionSettings.provider === 'systemone-api'
              ? 'bg-sky-500 text-zinc-950'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Globe className="h-3.5 w-3.5" />
          Jev / Kev API
        </button>
        <button
          type="button"
          onClick={() => updateDecisionSettings({ provider: 'heuristic' })}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
            decisionSettings.provider === 'heuristic'
              ? 'bg-amber-500 text-zinc-950'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Zap className="h-3.5 w-3.5" />
          Heuristic (0 MB)
        </button>
      </div>

      {decisionSettings.provider === 'onnx' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Zero-Shot ONNX NLI Models (Runs in Background Web Worker)</span>
            <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
              {hw.hasWebGpu ? 'WebGPU' : 'WASM'} · {hw.cpuCores}c
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {ONNX_DECISION_MODEL_PRESETS.map((preset) => {
              const active = selectedOnnxId === preset.id;
              const cached = Boolean(cachedModels[preset.id]);
              const loaded =
                decisionWorkerStatus.state === 'ready' && decisionWorkerStatus.model === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updateDecisionSettings({ onnxModel: preset.id })}
                  className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                    active
                      ? 'border-emerald-400/75 bg-emerald-500/15'
                      : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-semibold text-zinc-100">
                        {preset.label.split(' (')[0]}
                      </span>
                      <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                        {preset.sizeLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] leading-snug text-zinc-400">{preset.note}</p>
                  </div>
                  <div className="mt-2 flex items-center gap-1">
                    {loaded ? (
                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        Loaded
                      </span>
                    ) : cached ? (
                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        Cached
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              ONNX Decision Model ID (editable HuggingFace NLI ONNX repo)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={decisionSettings.onnxModel}
                onChange={(e) => updateDecisionSettings({ onnxModel: e.target.value })}
                placeholder="Xenova/mobilebert-uncased-mnli"
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={decisionWorkerStatus.state === 'loading'}
                onClick={() => void warmupDecisionModel()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {decisionWorkerStatus.state === 'loading' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isLoaded ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {isLoaded ? 'Loaded' : isCached ? 'Load Cache' : 'Download'}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-zinc-300">
                Worker Status:{' '}
                <span
                  className={
                    isLoaded
                      ? 'text-emerald-400'
                      : decisionWorkerStatus.state === 'error'
                        ? 'text-rose-400'
                        : isCached
                          ? 'text-emerald-300'
                          : 'text-amber-300'
                  }
                >
                  {isLoaded
                    ? `Active (${decisionWorkerStatus.backend?.toUpperCase() || 'WASM'})`
                    : decisionWorkerStatus.state === 'loading'
                      ? `${isCached ? 'Loading from cache' : 'Downloading'} (${decisionWorkerStatus.progress ?? 0}%)`
                      : decisionWorkerStatus.state === 'error'
                        ? 'Error (using Heuristic fallback)'
                        : isCached
                          ? 'Cached on disk — auto-loads on first action or click Load Cache'
                          : 'Not downloaded yet (auto-warms in background on first turn, or click Download)'}
                </span>
              </span>
              {isCached && decisionWorkerStatus.state !== 'loading' && (
                <button
                  type="button"
                  onClick={() => void onDeleteCachedModel(selectedOnnxId)}
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete Cache
                </button>
              )}
            </div>

            {decisionWorkerStatus.state === 'loading' && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-emerald-400 transition-all"
                  style={{ width: `${decisionWorkerStatus.progress ?? 10}%` }}
                />
              </div>
            )}

            {decisionWorkerStatus.state === 'error' && decisionWorkerStatus.error && (
              <p className="mt-1.5 text-[11px] text-rose-300">{decisionWorkerStatus.error}</p>
            )}
          </div>
        </div>
      )}

      {decisionSettings.provider === 'systemone-api' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {SYSTEMONE_DECISION_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() =>
                  updateDecisionSettings({
                    apiBaseUrl: p.baseUrl,
                    apiModel: p.model,
                  })
                }
                title={p.note}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                  decisionSettings.apiBaseUrl.trim() === p.baseUrl &&
                  decisionSettings.apiModel.trim() === p.model
                    ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              System One / OpenRouter Decisions Endpoint
            </label>
            <input
              type="url"
              value={decisionSettings.apiBaseUrl}
              onChange={(e) => updateDecisionSettings({ apiBaseUrl: e.target.value })}
              placeholder="https://openrouter.ai/api/alpha/decisions"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">Decision Model ID</label>
              <input
                type="text"
                value={decisionSettings.apiModel}
                onChange={(e) => updateDecisionSettings({ apiModel: e.target.value })}
                placeholder="jaredpalmer/kev-4b"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                API Key <span className="text-zinc-500">(optional for local Kev)</span>
              </label>
              <div className="flex gap-1.5">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={decisionSettings.apiKey}
                  onChange={(e) => updateDecisionSettings({ apiKey: e.target.value })}
                  placeholder="sk-or-..."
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

      {decisionSettings.provider === 'heuristic' && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-3 text-xs text-amber-200">
          Zero-download instant tabletop rules heuristics (&lt;1 ms). Still enforces D&amp;D
          context-aware miss consequences and Dice difficulty scaling with zero network or RAM overhead.
        </div>
      )}

      {/* Post-Narration Drift Gatekeeper Toggle */}
      <div className="flex items-start justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Post-Narration Drift Gatekeeper
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-400">
            Audits GM replies against the resolved dice ledger before committing—auto-retries once if
            a worker contradicts a Miss or teleports out of the current scene, and infers special
            round beats when omitted.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            updateDecisionSettings({ driftGateEnabled: !decisionSettings.driftGateEnabled })
          }
          className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
            decisionSettings.driftGateEnabled
              ? 'border-emerald-400/60 bg-emerald-500 text-zinc-950'
              : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
          }`}
        >
          {decisionSettings.driftGateEnabled ? 'Gate ON' : 'Gate OFF'}
        </button>
      </div>
    </div>
  );
}
