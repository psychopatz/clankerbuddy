import { CheckCircle2, Circle, Compass, Crown, Flag, Lock, Target, XCircle } from 'lucide-react';
import { evaluateWorldGoals } from '../../services/sim/goals';
import { useRpgStore } from '../../store/useRpgStore';
import type { WorldGoalDef } from '../../types/rpg';

const KIND_STYLE: Record<string, { label: string; cls: string }> = {
  main: { label: 'Main Quest', cls: 'border-amber-500/45 bg-amber-500/15 text-amber-200' },
  side: { label: 'Side Contract', cls: 'border-sky-500/40 bg-sky-500/15 text-sky-200' },
  personal: { label: 'Personal', cls: 'border-violet-500/40 bg-violet-500/15 text-violet-200' },
  hidden: { label: 'Discovery', cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200' },
};

export function GoalsTab() {
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);

  if (!world) return null;

  const participantList = Object.values(participants);
  const rawGoals: WorldGoalDef[] = world.goals ?? world.schema?.goals ?? [];
  const evaluated =
    rawGoals.length > 0
      ? evaluateWorldGoals({
          goals: rawGoals,
          world,
          participants: participantList,
          clock: world.clock,
        }).goals
      : [];

  const visibleGoals = evaluated.filter((g) => g.kind !== 'hidden' || g.status !== 'locked');
  const activeGoals = visibleGoals.filter((g) => g.status === 'active');
  const completedGoals = visibleGoals.filter((g) => g.status === 'completed');
  const lockedOrFailed = visibleGoals.filter((g) => g.status === 'locked' || g.status === 'failed');

  const map = world.campaignMap;
  const totalNodes = map?.nodes.length ?? 0;
  const visitedNodes = map?.nodes.filter((n) => n.visited).length ?? 0;
  const clearedNodes = map?.nodes.filter((n) => n.cleared).length ?? 0;
  const exploredChunks = Object.keys(world.overworldFog ?? {}).length;

  return (
    <div className="min-w-0 space-y-3 overflow-x-hidden text-xs">
      {/* Campaign Objective & World Progress Card */}
      <div className="space-y-2 rounded-xl border border-amber-500/35 bg-zinc-900/65 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-200">
            <Crown className="h-3.5 w-3.5 text-amber-400" />
            Campaign Objective
          </span>
          <span className="rounded bg-zinc-950 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400">
            Day {world.clock?.day ?? 1}
          </span>
        </div>
        <p className="text-[11px] leading-relaxed text-zinc-200">
          {world.scene?.objectiveLabel || world.sceneThreat || 'Explore the Overworld, survive, and secure key landmarks.'}
        </p>
        {totalNodes > 0 && (
          <div className="grid grid-cols-3 gap-1.5 pt-1 font-mono text-[10px]">
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 px-2 py-1 text-center">
              <div className="text-zinc-500">Visited</div>
              <div className="font-bold text-amber-200">
                {visitedNodes}/{totalNodes}
              </div>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 px-2 py-1 text-center">
              <div className="text-zinc-500">Cleared</div>
              <div className="font-bold text-emerald-300">
                {clearedNodes}/{totalNodes}
              </div>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 px-2 py-1 text-center">
              <div className="text-zinc-500">Chunks</div>
              <div className="font-bold text-sky-300">{exploredChunks}</div>
            </div>
          </div>
        )}
      </div>

      {/* Active Goals */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          <span className="inline-flex items-center gap-1">
            <Target className="h-3 w-3 text-amber-400" />
            Active Goals ({activeGoals.length})
          </span>
        </div>

        {activeGoals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 p-3 text-[11px] text-zinc-400">
            <Compass className="mb-1 h-4 w-4 text-zinc-500" />
            No scenario-specific contracts active yet. Explore landmarks, meet survivors, and clear threats to advance the campaign.
          </div>
        ) : (
          activeGoals.map((g) => {
            const ks = KIND_STYLE[g.kind] ?? KIND_STYLE.side;
            return (
              <div
                key={g.id}
                className="space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-zinc-100">
                    <Circle className="h-3 w-3 shrink-0 text-amber-400" />
                    <span className="truncate">{g.title}</span>
                  </span>
                  <span className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${ks.cls}`}>
                    {ks.label}
                  </span>
                </div>
                {g.description && (
                  <p className="text-[11px] leading-snug text-zinc-400">{g.description}</p>
                )}
                {g.deadlineDay && (
                  <div className="font-mono text-[9px] text-amber-300/80">
                    Deadline: Day {g.deadlineDay}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Completed Goals */}
      {completedGoals.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400/90">
            Completed ({completedGoals.length})
          </div>
          {completedGoals.map((g) => (
            <div
              key={g.id}
              className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-2.5 py-1.5 text-[11px] text-emerald-200"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="min-w-0 flex-1 truncate line-through opacity-85">{g.title}</span>
            </div>
          ))}
        </div>
      )}

      {/* Locked / Failed Goals */}
      {lockedOrFailed.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Other ({lockedOrFailed.length})
          </div>
          {lockedOrFailed.map((g) => (
            <div
              key={g.id}
              className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-2.5 py-1.5 text-[11px] text-zinc-400"
            >
              {g.status === 'failed' ? (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              )}
              <span className="min-w-0 flex-1 truncate">{g.title}</span>
              <span className="shrink-0 font-mono text-[9px] uppercase">{g.status}</span>
            </div>
          ))}
        </div>
      )}

      {/* Active World Flags (Milestones) */}
      {(world.worldFlags ?? []).length > 0 && (
        <div className="space-y-1.5 border-t border-zinc-800/80 pt-2">
          <div className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            <Flag className="h-3 w-3" /> Milestones ({world.worldFlags!.length})
          </div>
          <div className="flex flex-wrap gap-1">
            {world.worldFlags!.map((fl) => (
              <span
                key={fl}
                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300"
              >
                {fl.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
