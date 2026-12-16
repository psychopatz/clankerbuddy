import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  GitFork,
  Globe,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import type { WorldPreset } from '../../data/presets';
import type {
  CommunityHubPrivacySettings,
  CommunityScenarioManifest,
  ScenarioSharingMode,
} from '../../types/rpg';
import { loadCustomPresets, saveCustomPresets } from '../../services/storage/localStore';
import {
  clearCommunityScenarioCache,
  loadCommunityHubPrivacy,
  saveCommunityHubPrivacy,
} from '../../services/storage/scenarioHubCache';
import {
  fetchCommunityScenarioPreset,
  preparePresetAsRemix,
  startScenarioHub,
  tombstonePublishedScenario,
} from '../../services/transport/scenarioHub';

const FAVORITES_KEY = 'clankersrealm:community-favorites:v1';

function loadFavoriteScenarioIds(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

interface CommunityScenariosPanelProps {
  authorHandle: string;
  onPlayPreset: (preset: WorldPreset) => void;
  onSavePresetToMolds: (preset: WorldPreset) => void;
}

const GRADE_BADGE: Record<string, string> = {
  S: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
  A: 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200',
  B: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
  C: 'border-zinc-600 bg-zinc-800 text-zinc-300',
  D: 'border-rose-500/40 bg-rose-950/40 text-rose-300',
};

export function CommunityScenariosPanel({
  authorHandle,
  onPlayPreset,
  onSavePresetToMolds,
}: CommunityScenariosPanelProps) {
  const [privacy, setPrivacy] = useState<CommunityHubPrivacySettings>(() =>
    loadCommunityHubPrivacy()
  );
  const [catalog, setCatalog] = useState<CommunityScenarioManifest[]>([]);
  const [search, setSearch] = useState('');
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [myMolds, setMyMolds] = useState<WorldPreset[]>(() => loadCustomPresets());
  const [favorites, setFavorites] = useState<Set<string>>(() => loadFavoriteScenarioIds());

  const toggleFavorite = (scenarioId: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(scenarioId)) next.delete(scenarioId);
      else next.add(scenarioId);
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (!privacy.enabled) {
      setCatalog([]);
      return;
    }
    const stop = startScenarioHub(authorHandle, (items) => {
      setCatalog(items);
    });
    return stop;
  }, [authorHandle, privacy.enabled, privacy.autoSeedImported, privacy.hideMature, privacy.anonymousPublish]);

  const updatePrivacy = (patch: Partial<CommunityHubPrivacySettings>) => {
    const next = { ...privacy, ...patch };
    setPrivacy(next);
    saveCommunityHubPrivacy(next);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.summary.toLowerCase().includes(q) ||
        m.authorHandle.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [catalog, search]);

  const handleLoadScenario = async (
    manifest: CommunityScenarioManifest,
    action: 'play' | 'save' | 'remix'
  ) => {
    setLoadingId(manifest.scenarioId);
    setStatusNote(null);
    try {
      const preset = await fetchCommunityScenarioPreset(manifest.scenarioId);
      if (!preset) {
        setStatusNote(
          `Could not load "${manifest.title}" — the creator may have gone offline.`
        );
        return;
      }
      if (action === 'play') {
        onPlayPreset(preset);
      } else if (action === 'remix') {
        const remix = preparePresetAsRemix(
          preset,
          {
            scenarioId: manifest.scenarioId,
            title: manifest.title,
            authorHandle: manifest.authorHandle,
          },
          privacy.defaultSharing
        );
        onPlayPreset(remix);
        setStatusNote(`Opened a Remix of "${manifest.title}" — edit and save it as your own!`);
      } else {
        onSavePresetToMolds(preset);
        setMyMolds(loadCustomPresets());
        setStatusNote(`Saved "${preset.world.title}" to your worlds.`);
      }
    } finally {
      setLoadingId(null);
    }
  };

  const handleToggleMyMoldSharing = async (preset: WorldPreset) => {
    const currentMode: ScenarioSharingMode = preset.sharing ?? privacy.defaultSharing;
    const nextMode: ScenarioSharingMode = currentMode === 'private' ? 'public' : 'private';
    const nextList = myMolds.map((m) => (m.id === preset.id ? { ...m, sharing: nextMode } : m));
    saveCustomPresets(nextList);
    setMyMolds(nextList);
    if (nextMode === 'private' && preset.scenarioId) {
      await tombstonePublishedScenario(preset.scenarioId);
      setStatusNote(`Set "${preset.world.title}" to Private — no longer shared.`);
    } else {
      setStatusNote(`Set "${preset.world.title}" to Public — now visible to online players.`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Privacy & Serverless Swarm Control Strip */}
      <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/75 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-emerald-200">
              <Globe className="h-4 w-4 text-emerald-400" />
              Community Scenarios
            </h2>
            <p className="text-[11px] text-zinc-400">
              Browse, play, and share worlds created by other players.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => updatePrivacy({ enabled: !privacy.enabled })}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                privacy.enabled
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-rose-500/45 bg-rose-950/40 text-rose-200'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              {privacy.enabled ? 'Online' : 'Offline (Private)'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearCommunityScenarioCache();
                setStatusNote('Cleared temporary downloaded previews (your saved worlds are untouched).');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-zinc-500"
              title="Clear temporary downloaded previews"
            >
              <Trash2 className="h-3 w-3" />
              Clear Temp
            </button>
          </div>
        </div>

        {/* Granular Privacy Opt-Out Switches */}
        <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-2.5 text-[11px]">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1 text-zinc-300">
            <input
              type="checkbox"
              checked={privacy.autoSeedImported}
              onChange={(e) => updatePrivacy({ autoSeedImported: e.target.checked })}
              className="accent-emerald-500"
            />
            Help share worlds I download
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1 text-zinc-300">
            <input
              type="checkbox"
              checked={privacy.defaultSharing === 'private'}
              onChange={(e) =>
                updatePrivacy({ defaultSharing: e.target.checked ? 'private' : 'public' })
              }
              className="accent-amber-500"
            />
            Keep my new worlds private
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1 text-zinc-300">
            <input
              type="checkbox"
              checked={privacy.anonymousPublish}
              onChange={(e) => updatePrivacy({ anonymousPublish: e.target.checked })}
              className="accent-sky-500"
            />
            Hide my name when sharing
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1 text-zinc-300">
            <input
              type="checkbox"
              checked={privacy.hideMature}
              onChange={(e) => updatePrivacy({ hideMature: e.target.checked })}
              className="accent-rose-500"
            />
            Hide Mature (18+)
          </label>
        </div>

        {statusNote && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-950/25 px-3 py-1.5 text-[11px] text-amber-200">
            {statusNote}
          </div>
        )}
      </section>

      {/* Search & Live Catalog */}
      {privacy.enabled ? (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search community scenarios by title, creator, or tag..."
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pr-3 pl-8 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 font-mono text-[11px] text-zinc-400">
              {filtered.length} online
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/50 p-6 text-center text-xs text-zinc-400 space-y-1.5">
              <RefreshCw className="mx-auto h-5 w-5 text-zinc-500" />
              <div className="font-semibold text-zinc-200">Looking for Community Worlds...</div>
              <p className="max-w-md mx-auto text-[11px] text-zinc-500">
                Public worlds shared by online players will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {filtered.map((m) => {
                const isBusy = loadingId === m.scenarioId;
                const gCls = GRADE_BADGE[m.gradeLetter || 'B'] || GRADE_BADGE.B;
                return (
                  <div
                    key={m.scenarioId}
                    className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/75 p-3.5 space-y-3 hover:border-emerald-500/40 transition"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-zinc-100 leading-tight">{m.title}</h3>
                        {m.gradeLetter && (
                          <span
                            className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold ${gCls}`}
                            title={`Schema Doctor Grade: ${m.gradeScore ?? 0}/100`}
                          >
                            {m.gradeLetter}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                        <span>by {m.authorHandle}</span>
                        <span>· v{m.version}</span>
                        <span>· {m.sizeKb} KB</span>
                        <span className="inline-flex items-center gap-0.5 text-emerald-300">
                          <Users className="h-2.5 w-2.5" />
                          {m.seederCount ?? 1}
                        </span>
                      </div>
                      {m.forkedFrom && (
                        <div className="text-[10px] text-violet-300/90">
                          Remix of &ldquo;{m.forkedFrom.title}&rdquo; by {m.forkedFrom.authorHandle}
                        </div>
                      )}
                      <p className="text-[11px] leading-relaxed text-zinc-300 line-clamp-2">
                        {m.summary}
                      </p>
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {m.tags.slice(0, 4).map((t) => (
                          <span
                            key={t}
                            className="rounded bg-zinc-950 border border-zinc-800 px-1.5 py-0.5 text-[9.5px] text-zinc-400"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleLoadScenario(m, 'play')}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 transition"
                      >
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        Play Now
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleLoadScenario(m, 'remix')}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 hover:border-violet-500/50 hover:text-violet-200 px-2 py-1.5 text-[11px] font-semibold text-zinc-300 transition"
                        title="Create your own Remix of this world"
                      >
                        <GitFork className="h-3.5 w-3.5" />
                        Remix
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleLoadScenario(m, 'save')}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 hover:border-amber-500/50 hover:text-amber-200 px-2 py-1.5 text-[11px] font-semibold text-zinc-200 transition"
                        title="Save a copy to your worlds"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFavorite(m.scenarioId)}
                        className={`inline-flex items-center rounded-lg border px-2 py-1.5 transition ${
                          favorites.has(m.scenarioId)
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                            : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-amber-200'
                        }`}
                        title={favorites.has(m.scenarioId) ? 'Remove bookmark' : 'Bookmark world'}
                      >
                        <Star className={`h-3.5 w-3.5 ${favorites.has(m.scenarioId) ? 'fill-amber-300' : ''}`} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-6 text-center text-xs text-zinc-400">
          Community browsing is paused. Switch back to Online anytime to discover or share worlds.
        </div>
      )}

      {/* Per-Mold Privacy Manager for User's Own Saved Molds */}
      {myMolds.length > 0 && (
        <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            My Worlds — Visibility ({myMolds.length})
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {myMolds.map((mold) => {
              const mode = mold.sharing ?? privacy.defaultSharing;
              const isPrivate = mode === 'private';
              return (
                <div
                  key={mold.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-zinc-100">{mold.world.title}</div>
                    <div className="text-[10px] text-zinc-500">
                      {isPrivate ? 'Only on this device' : 'Shared with online players'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleMyMoldSharing(mold)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[10.5px] font-semibold transition ${
                      isPrivate
                        ? 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-emerald-500/40'
                        : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:border-rose-500/40'
                    }`}
                  >
                    {isPrivate ? <Lock className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                    {isPrivate ? 'Private' : 'Public'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
