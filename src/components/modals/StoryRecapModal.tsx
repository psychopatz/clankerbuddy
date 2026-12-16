import { BookOpen, Compass, Target, X } from 'lucide-react';
import type { StoryEntry, WorldConfig } from '../../types/rpg';

interface StoryRecapModalProps {
  open: boolean;
  world: WorldConfig;
  entries: StoryEntry[];
  onClose: () => void;
}

export function StoryRecapModal({ open, world, entries, onClose }: StoryRecapModalProps) {
  if (!open) return null;

  const day = world.clock?.day ?? 1;
  const activeGoals = (world.goals ?? world.schema?.goals ?? [])
    .filter((g) => g.status !== 'completed' && g.status !== 'failed')
    .slice(0, 3);
  const recentFacts = (world.worldFacts ?? []).slice(-4).reverse();

  // Pull up to 2 recent meaningful story snippets if worldFacts is sparse
  const recentEntries = entries
    .filter((e) => (e.kind === 'gm' || e.kind === 'action') && e.content?.trim().length > 18)
    .slice(-2)
    .reverse();

  const weatherLabel =
    typeof world.weather === 'string'
      ? world.weather
      : world.weather?.customLabel || world.weather?.kind || 'Clear';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-amber-500/35 bg-zinc-950 p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              <BookOpen className="h-3.5 w-3.5" />
              Previously On...
            </div>
            <h2 className="mt-0.5 text-base font-bold text-zinc-100">
              {world.title && world.title !== 'Untitled World' ? world.title : world.location}
            </h2>
            <p className="text-xs text-zinc-400">
              Day {day} · {world.location} · {weatherLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close recap"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {recentFacts.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
              Key World Events
            </div>
            <ul className="space-y-1.5 text-xs text-zinc-200">
              {recentFacts.map((fact, idx) => (
                <li
                  key={idx}
                  className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-1.5 leading-relaxed"
                >
                  {fact}
                </li>
              ))}
            </ul>
          </div>
        )}

        {recentFacts.length === 0 && recentEntries.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
              Where You Left Off
            </div>
            <div className="space-y-1.5 text-xs text-zinc-300">
              {recentEntries.map((entry) => (
                <p
                  key={entry.id}
                  className="line-clamp-3 rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2 leading-relaxed"
                >
                  {entry.content}
                </p>
              ))}
            </div>
          </div>
        )}

        {activeGoals.length > 0 && (
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
              <Target className="h-3.5 w-3.5" />
              Active Objectives
            </div>
            <div className="space-y-1">
              {activeGoals.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between rounded-lg border border-emerald-500/20 bg-emerald-950/20 px-3 py-1.5 text-xs text-emerald-100"
                >
                  <span className="truncate font-medium">{g.title}</span>
                  {g.description && (
                    <span className="ml-2 max-w-[180px] truncate text-[10px] text-emerald-300/80">
                      {g.description}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400 transition"
          >
            <Compass className="h-3.5 w-3.5" />
            Continue Adventure
          </button>
        </div>
      </div>
    </div>
  );
}
