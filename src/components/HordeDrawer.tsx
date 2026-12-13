import { useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { fetchActiveTextModels } from '../services/horde/client';
import { useRpgStore } from '../store/useRpgStore';
import type { HordeModelInfo } from '../types/rpg';

interface HordeDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function HordeDrawer({ open, onClose }: HordeDrawerProps) {
  const hordeSettings = useRpgStore((s) => s.hordeSettings);
  const updateHordeSettings = useRpgStore((s) => s.updateHordeSettings);

  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<HordeModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const loadModels = async () => {
    setLoadingModels(true);
    setModelError(null);
    try {
      const list = await fetchActiveTextModels();
      setModels(list);
    } catch (err) {
      setModelError(err instanceof Error ? err.message : 'Failed to load AI Horde models.');
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    if (open && models.length === 0 && !loadingModels) {
      void loadModels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const toggleModel = (name: string) => {
    const current = hordeSettings.models;
    const exists = current.includes(name);
    const next = exists ? current.filter((m) => m !== name) : [...current, name];
    updateHordeSettings({ models: next });
  };

  const filteredModels = models.filter((m) =>
    m.name.toLowerCase().includes(filter.trim().toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">AI Horde Configuration (Host)</h2>
            <p className="text-xs text-zinc-400">
              Calls <code className="text-amber-300">aihorde.net/api/v2</code> directly from your browser.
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
          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">AI Horde API Key</label>
            <div className="flex gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                value={hordeSettings.apiKey}
                onChange={(e) => updateHordeSettings({ apiKey: e.target.value })}
                placeholder="0000000000 (anonymous)"
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-zinc-400 hover:text-zinc-100"
                title={showKey ? 'Hide key' : 'Show key'}
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="flex items-center gap-1.5 text-[11px] text-emerald-400/90">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              Stored strictly in your browser&apos;s localStorage. Never transmitted to guests or any backend.
            </p>
            <p className="text-[11px] text-zinc-500">
              Leave as <code>0000000000</code> for free anonymous play (lower queue priority), or register a
              free key at <code>aihorde.net/register</code>.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex justify-between text-xs text-zinc-300">
                <span>Max Response Tokens</span>
                <span className="font-mono text-amber-300">{hordeSettings.maxLength}</span>
              </div>
              <input
                type="range"
                min={80}
                max={512}
                step={16}
                value={hordeSettings.maxLength}
                onChange={(e) => updateHordeSettings({ maxLength: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs text-zinc-300">
                <span>Context Window</span>
                <span className="font-mono text-amber-300">{hordeSettings.maxContextLength}</span>
              </div>
              <input
                type="range"
                min={1024}
                max={8192}
                step={512}
                value={hordeSettings.maxContextLength}
                onChange={(e) => updateHordeSettings({ maxContextLength: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs text-zinc-300">
                <span>Temperature</span>
                <span className="font-mono text-amber-300">{hordeSettings.temperature.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.3}
                step={0.05}
                value={hordeSettings.temperature}
                onChange={(e) => updateHordeSettings({ temperature: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs text-zinc-300">
                <span>Repetition Penalty</span>
                <span className="font-mono text-amber-300">{hordeSettings.repPen.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={1.0}
                max={1.3}
                step={0.01}
                value={hordeSettings.repPen}
                onChange={(e) => updateHordeSettings({ repPen: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>
          </div>

          <div className="space-y-2.5 border-t border-zinc-800 pt-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-200">
                  Preferred Models ({hordeSettings.models.length === 0 ? 'Auto-pick any active' : `${hordeSettings.models.length} selected`})
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Leave empty to automatically route to any fast available worker.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {hordeSettings.models.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateHordeSettings({ models: [] })}
                    className="rounded-md border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  disabled={loadingModels}
                  onClick={() => void loadModels()}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  {loadingModels ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Refresh
                </button>
              </div>
            </div>

            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter active models (e.g., mistral, llama, qwen)..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
            />

            {modelError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-2.5 text-xs text-rose-300">
                {modelError}
              </div>
            )}

            <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/40 p-2">
              {loadingModels && models.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-500">Loading active Horde workers...</div>
              ) : filteredModels.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-500">No matching active models found.</div>
              ) : (
                filteredModels.slice(0, 60).map((m) => {
                  const selected = hordeSettings.models.includes(m.name);
                  return (
                    <label
                      key={m.name}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs transition ${
                        selected ? 'bg-amber-500/15 text-amber-100' : 'text-zinc-300 hover:bg-zinc-800/70'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleModel(m.name)}
                          className="accent-amber-500"
                        />
                        <span className="truncate font-mono text-[11px]">{m.name}</span>
                      </span>
                      <span className="shrink-0 text-[10px] text-zinc-400">
                        {m.count}w · {m.queued}q · ~{m.eta}s
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-zinc-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
