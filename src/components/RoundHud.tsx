import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Compass,
  Flame,
  MapPin,
  MessageCircle,
  PauseCircle,
  PenLine,
  Play,
  SkipForward,
  Sparkles,
  Swords,
  Target,
} from 'lucide-react';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import { AvatarBadge } from './AvatarBadge';

interface RoundHudProps {
  oocOpen: boolean;
  oocCount: number;
  onToggleOoc: () => void;
}

function formatCountdown(deadlineAt: number | null, now: number): string | null {
  if (!deadlineAt) return null;
  const remainingSec = Math.max(0, Math.ceil((deadlineAt - now) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function RoundHud({ oocOpen, oocCount, onToggleOoc }: RoundHudProps) {
  const world = useRpgStore((s) => s.world);
  const role = useRpgStore((s) => s.role);
  const roundState = useRpgStore((s) => s.roundState);
  const participants = useRpgStore((s) => s.participants);
  const typingPeers = useRpgStore((s) => s.typingPeers);
  const activeAccount = useRpgStore(getActiveAccount);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const skipActiveTurn = useRpgStore((s) => s.skipActiveTurn);
  const resumePausedRound = useRpgStore((s) => s.resumePausedRound);
  const forceResolveRound = useRpgStore((s) => s.forceResolveRound);

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (
      !world ||
      world.gameMode !== 'round_robin' ||
      roundState.phase !== 'collecting' ||
      !roundState.turnDeadlineAt
    ) {
      return;
    }
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [world, roundState.phase, roundState.turnDeadlineAt]);

  if (!world) return null;

  const isRoundRobin = world.gameMode === 'round_robin';
  const isHost = role === 'host';
  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const countdown =
    isRoundRobin && roundState.phase === 'collecting'
      ? formatCountdown(roundState.turnDeadlineAt, now)
      : null;

  const myAccountId = activeAccount?.id;
  const isMyTurn =
    isRoundRobin &&
    roundState.phase === 'collecting' &&
    roundState.activeTurnAccountId === myAccountId;

  return (
    <div className="shrink-0 border-b border-zinc-800/90 bg-zinc-900/75 px-4 py-2.5 backdrop-blur-sm">
      <div className="mx-auto flex max-w-4xl flex-col gap-2">
        {/* Top row: Mode / Round + Location + Full readable Stakes + OOC Toggle */}
        <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {isRoundRobin ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-200">
                <Swords className="h-3 w-3" />
                Round {roundState.roundNumber}
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/10 px-2.5 py-0.5 font-medium text-sky-300">
                Freeform Classic
              </span>
            )}

            {world.location.trim() && (
              <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
                <span>{world.location}</span>
              </span>
            )}

            {world.sceneThreat.trim() && (
              <span className="inline-flex items-start gap-1.5 rounded-lg border border-rose-500/25 bg-rose-950/30 px-2.5 py-0.5 text-xs leading-snug text-rose-200">
                <Flame className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{world.sceneThreat}</span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleOoc}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              oocOpen
                ? 'border-sky-500/50 bg-sky-500/20 text-sky-100'
                : 'border-zinc-700/80 bg-zinc-950 text-zinc-200 hover:border-sky-500/40 hover:text-sky-200'
            }`}
            title="Open Out-Of-Character party chat (hidden from the AI Game Master)"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            OOC Chat
            {oocCount > 0 && (
              <span className="rounded-full bg-sky-500/25 px-1.5 py-0.2 text-[10px] font-semibold text-sky-200">
                {oocCount}
              </span>
            )}
          </button>
        </div>

        {/* Scene Director Clocks & Pinned Scene Entities */}
        {world.scene && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-zinc-800/70 pt-2 text-[11px]">
            {/* Objective Clock */}
            <div className="flex min-w-[160px] flex-1 items-center gap-2">
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-300">
                <Target className="h-3 w-3" />
                Scene {world.scene.sceneNumber} Obj
              </span>
              <div className="flex items-center gap-0.5" title={world.scene.objectiveLabel}>
                {Array.from({ length: world.scene.objectiveMax }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-2 w-4 rounded-xs transition-colors ${
                      i < world.scene!.objectiveProgress
                        ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.45)]'
                        : 'bg-zinc-800'
                    }`}
                  />
                ))}
              </div>
              <span className="truncate text-zinc-400" title={world.scene.objectiveLabel}>
                {world.scene.objectiveProgress}/{world.scene.objectiveMax} ·{' '}
                {world.scene.objectiveLabel}
              </span>
            </div>

            {/* Threat Clock */}
            <div className="flex min-w-[160px] flex-1 items-center gap-2">
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-rose-300">
                <Flame className="h-3 w-3" />
                Threat
              </span>
              <div className="flex items-center gap-0.5" title={world.scene.threatLabel}>
                {Array.from({ length: world.scene.threatMax }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-2 w-3 rounded-xs transition-colors ${
                      i < world.scene!.threatProgress
                        ? world.scene!.threatProgress >= 4
                          ? 'bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.55)]'
                          : 'bg-amber-400'
                        : 'bg-zinc-800'
                    }`}
                  />
                ))}
              </div>
              <span className="font-mono text-zinc-400">
                {world.scene.threatProgress}/{world.scene.threatMax}
              </span>
            </div>

            {/* Pinned Scene Entities */}
            {world.scene.entities.length > 0 && (
              <div className="hidden items-center gap-1 lg:flex">
                <Compass className="h-3 w-3 text-zinc-500" />
                {world.scene.entities.slice(0, 3).map((ent) => (
                  <span
                    key={ent.id}
                    className={`max-w-[140px] truncate rounded border px-1.5 py-0.5 text-[10px] ${
                      ent.kind === 'hazard'
                        ? 'border-rose-500/30 bg-rose-950/35 text-rose-200'
                        : ent.kind === 'objective'
                          ? 'border-emerald-500/30 bg-emerald-950/35 text-emerald-200'
                          : 'border-zinc-700/80 bg-zinc-950/70 text-zinc-300'
                    }`}
                    title={`${ent.kind}: ${ent.name}`}
                  >
                    {ent.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Bottom row (Round-Robin only): Turn Order Queue + Timer + Host Pacing Controls */}
        {isRoundRobin && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[11px] font-medium text-zinc-400">Turn Order:</span>
              {roundState.turnOrder.map((acctId) => {
                const p = participants[acctId];
                const name = p?.name || 'Player';
                const color = p?.color || '#38bdf8';
                const acted = roundState.actedAccountIds.includes(acctId);
                const isActive =
                  roundState.phase === 'collecting' &&
                  roundState.activeTurnAccountId === acctId;
                const isWriting = Boolean(typingPeers[acctId]);

                return (
                  <span
                    key={acctId}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition ${
                      isActive
                        ? 'cb-turn-active border-amber-400/75 bg-amber-500/20 font-semibold text-amber-100 shadow-xs'
                        : acted
                          ? 'border-emerald-500/35 bg-emerald-950/35 text-emerald-300'
                          : 'border-zinc-800 bg-zinc-950/80 text-zinc-400'
                    }`}
                  >
                    <AvatarBadge
                      name={name}
                      color={color}
                      avatarDataUrl={p?.avatarDataUrl}
                      size="xs"
                    />
                    <span>{name}</span>
                    {acted && <Check className="h-3 w-3 text-emerald-400" />}
                    {isWriting && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-medium text-amber-200">
                        <PenLine className="h-2.5 w-2.5 animate-pulse" />
                        writing...
                      </span>
                    )}
                    {isActive && countdown && (
                      <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-amber-300">
                        <Clock className="h-3 w-3" />
                        {countdown}
                      </span>
                    )}
                    {isActive && !countdown && !isWriting && (
                      <span className="text-[10px] uppercase tracking-wide text-amber-300">
                        Acting
                      </span>
                    )}
                  </span>
                );
              })}

              <span className="text-zinc-600">&rarr;</span>

              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs ${
                  roundState.phase === 'resolving' || aiBusy
                    ? 'animate-pulse border-amber-400/60 bg-amber-500/20 font-semibold text-amber-200'
                    : 'border-zinc-800 bg-zinc-950/80 text-zinc-400'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                GM Resolution
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {roundState.pausedReason && (
                <span
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-950/50 px-2 py-0.5 text-[11px] font-semibold text-amber-200"
                  title={roundState.pausedReason}
                >
                  <PauseCircle className="h-3 w-3 text-amber-400" />
                  Paused (AFK)
                </span>
              )}
              {isHost && roundState.pausedReason && !aiBusy && (
                <button
                  type="button"
                  onClick={resumePausedRound}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                  title="Restart the turn timer for this round"
                >
                  <Play className="h-3 w-3" />
                  Resume Timer
                </button>
              )}
              {isMyTurn && !roundState.pausedReason && (
                <span className="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                  Your Turn
                </span>
              )}
              {isHost && roundState.phase === 'collecting' && !aiBusy && (
                <>
                  {roundState.activeTurnAccountId && (
                    <button
                      type="button"
                      onClick={() => skipActiveTurn('Turn skipped by Host.')}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:border-amber-500/40 hover:text-amber-200"
                      title="Skip the active player's turn"
                    >
                      <SkipForward className="h-3 w-3" />
                      Skip
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={forceResolveRound}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    title="Resolve the round with the Game Master right now"
                  >
                    <Sparkles className="h-3 w-3" />
                    Resolve Now
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
