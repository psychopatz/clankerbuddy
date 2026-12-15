import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Cpu, Loader2, RefreshCw, Sliders } from 'lucide-react';
import { getActiveModelLabel } from '../services/llm/client';
import {
  listCachedOnnxModels,
  type CachedOnnxModelInfo,
} from '../services/storage/onnxCache';
import { useRpgStore } from '../store/useRpgStore';

interface ModelQuickPickerProps {
  onOpenBackendSettings: () => void;
  compact?: boolean;
}

export function ModelQuickPicker({
  onOpenBackendSettings,
  compact = false,
}: ModelQuickPickerProps) {
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const onnxLlmStatus = useRpgStore((s) => s.onnxLlmStatus);
  const availableModels = useRpgStore((s) => s.availableModels);
  const loadingModels = useRpgStore((s) => s.loadingModels);
  const modelLoadError = useRpgStore((s) => s.modelLoadError);
  const updateLlmSettings = useRpgStore((s) => s.updateLlmSettings);
  const refreshModels = useRpgStore((s) => s.refreshModels);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [cachedModels, setCachedModels] = useState<Record<string, CachedOnnxModelInfo>>({});
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (availableModels.length === 0 && !loadingModels) {
      void refreshModels();
    }
    if (llmSettings.provider === 'onnx') {
      void listCachedOnnxModels().then(setCachedModels);
    }
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, llmSettings.provider]);

  const isHorde = llmSettings.provider === 'horde';
  const isOnnx = llmSettings.provider === 'onnx';
  const isEngineOnly = llmSettings.provider === 'engine-only';
  const activeLabel = getActiveModelLabel(llmSettings);

  const filtered = availableModels.filter(
    (m) =>
      m.id.toLowerCase().includes(search.trim().toLowerCase()) ||
      m.label.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-xs font-medium text-zinc-200 transition hover:border-amber-500/40 hover:text-amber-100 ${
          compact ? 'max-w-[220px] px-2.5 py-1.5' : 'w-full justify-between px-3 py-2'
        }`}
        title="Pick AI model or edit LLM backend"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Cpu
            className={`h-3.5 w-3.5 shrink-0 ${
              isEngineOnly
                ? 'text-emerald-400'
                : isOnnx
                  ? 'text-violet-400'
                  : isHorde
                    ? 'text-amber-400'
                    : 'text-sky-400'
            }`}
          />
          <span className="truncate font-mono text-[11px]">{activeLabel}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-1.5 w-80 max-w-[90vw] rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 shadow-2xl">
          {/* 1-Click Pure Engine (No-LLM) Benchmark Mode Toggle */}
          <button
            type="button"
            onClick={() => {
              updateLlmSettings({ provider: isEngineOnly ? 'horde' : 'engine-only' });
              setOpen(false);
            }}
            className={`mb-2 flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-semibold transition ${
              isEngineOnly
                ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-200'
                : 'border-zinc-800 bg-zinc-900/75 text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-200'
            }`}
          >
            <span>⚙️ Engine Only (No LLM · 0ms)</span>
            <span className="font-mono text-[9px] uppercase">
              {isEngineOnly ? 'ACTIVE · Click for AI' : 'Benchmark'}
            </span>
          </button>

          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
              {isEngineOnly
                ? 'Pure Engine Mode (No LLM)'
                : isOnnx
                  ? 'Local Browser ONNX LLMs'
                  : isHorde
                    ? 'AI Horde Models'
                    : 'OpenAI-Compat Models'}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void refreshModels()}
                disabled={loadingModels}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                title="Refresh models"
              >
                {loadingModels ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenBackendSettings();
                }}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-zinc-800"
              >
                <Sliders className="h-3 w-3" />
                Edit API
              </button>
            </div>
          </div>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter models..."
            className="mb-2 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
          />

          {isHorde && (
            <button
              type="button"
              onClick={() => {
                updateLlmSettings({ hordeModels: [] });
                setOpen(false);
              }}
              className={`mb-1 flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs ${
                llmSettings.hordeModels.length === 0
                  ? 'bg-amber-500/15 text-amber-200'
                  : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              <span>Auto-pick any active worker</span>
              {llmSettings.hordeModels.length === 0 && (
                <Check className="h-3.5 w-3.5 text-amber-400" />
              )}
            </button>
          )}

          {modelLoadError && (
            <div className="mb-2 rounded-md border border-rose-500/30 bg-rose-950/30 p-2 text-[11px] text-rose-300">
              {modelLoadError}
            </div>
          )}

          <div className="max-h-56 space-y-0.5 overflow-y-auto">
            {loadingModels && availableModels.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">Loading models...</div>
            ) : filtered.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">
                No models found. Click &ldquo;Edit API&rdquo; to set a custom model ID.
              </div>
            ) : (
              filtered.slice(0, 50).map((m) => {
                const selected = isOnnx
                  ? llmSettings.onnxModel.trim() === m.id
                  : isHorde
                    ? llmSettings.hordeModels.includes(m.id)
                    : llmSettings.openaiModel.trim() === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (isOnnx) {
                        updateLlmSettings({ onnxModel: m.id });
                      } else if (isHorde) {
                        updateLlmSettings({ hordeModels: [m.id] });
                      } else {
                        updateLlmSettings({ openaiModel: m.id });
                      }
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs ${
                      selected
                        ? isOnnx
                          ? 'bg-violet-500/15 text-violet-200'
                          : 'bg-amber-500/15 text-amber-200'
                        : 'text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    <span className="truncate font-mono text-[11px]">
                      {isOnnx ? m.label : m.id}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[10px] text-zinc-500">
                      {isOnnx &&
                        ((onnxLlmStatus.state === 'ready' && onnxLlmStatus.model === m.id) ? (
                          <span className="rounded bg-emerald-500/20 px-1 py-0.2 font-semibold text-emerald-300">
                            Loaded
                          </span>
                        ) : cachedModels[m.id] ? (
                          <span className="rounded bg-emerald-500/15 px-1 py-0.2 font-semibold text-emerald-300">
                            Downloaded
                          </span>
                        ) : null)}
                      <span>{m.meta || (selected ? 'active' : '')}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
