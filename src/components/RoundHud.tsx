import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Clock,
  CloudRain,
  Flame,
  Lock,
  MapPin,
  Moon,
  PauseCircle,
  PenLine,
  Play,
  SkipForward,
  Sparkles,
  Sun,
  Swords,
  Target,
  Thermometer,
} from 'lucide-react';
import {
  buildWeatherForecast,
  deriveWeatherSeed,
  formatWorldClock,
  getDaylightPhase,
} from '../services/sim/clock';
import { cleanRoomTitleForDisplay } from '../services/rpg/storybook';
import { buildTurnOrderRibbonSlots } from '../services/sim/primitives';
import { getPlayerNode } from '../services/sim/worldGraph';
import { checkForecastAccess, resolveActiveWeatherDef } from '../services/sim/worldSchema';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import { AvatarBadge } from './AvatarBadge';
import { MoodleStrip } from './MoodleStrip';
import { SchemaIcon } from './SchemaIcon';

function formatCountdown(deadlineAt: number | null, now: number): string | null {
  if (!deadlineAt) return null;
  const remainingSec = Math.max(0, Math.ceil((deadlineAt - now) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function RoundHud() {
  const uiSettings = useRpgStore((s) => s.uiSettings);
  const timeFormat = uiSettings.timeFormat ?? '12h';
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

  const submitEntry = useRpgStore((s) => s.submitEntry);
  const spendForecastMeterCostAction = useRpgStore((s) => s.spendForecastMeterCostAction);
  const [now, setNow] = useState(() => Date.now());
  const [clockMenuOpen, setClockMenuOpen] = useState(false);
  const [hudExpanded, setHudExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );
  const [castUnlockedSlot, setCastUnlockedSlot] = useState<number | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 92, left: 16 });
  const clockBtnRef = useRef<HTMLButtonElement | null>(null);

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
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const isMyTurn =
    isRoundRobin &&
    roundState.phase === 'collecting' &&
    roundState.activeTurnAccountId === myAccountId;
  const daylight = getDaylightPhase(world.clock);
  const weather = world.weather;
  const customWeatherDef = resolveActiveWeatherDef(weather, world.schema);

  return (
    <div className="shrink-0 border-b border-zinc-800/75 bg-zinc-950/55 px-2.5 py-1.5 backdrop-blur-md sm:px-4">
      <div className="flex w-full flex-col gap-1.5">
        {/* Compact Row 1: Round + World Clock + Weather + Location + Inline Clocks */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto sm:gap-2">
            {isRoundRobin ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200">
                <Swords className="h-3 w-3" />
                R{roundState.roundNumber}
              </span>
            ) : world.gameMode === 'adventure' ? (
              <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-200">
                Adventure
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center rounded-full border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 font-medium text-sky-300">
                Freeform
              </span>
            )}

            {/* Activity-Based World Clock & Seeded Weather Forecast Popover */}
            <div className="relative shrink-0">
              <button
                ref={clockBtnRef}
                type="button"
                onClick={() => {
                  if (!clockMenuOpen && clockBtnRef.current) {
                    const rect = clockBtnRef.current.getBoundingClientRect();
                    setPopoverPos({
                      top: Math.min(window.innerHeight - 260, rect.bottom + 8),
                      left: Math.max(12, Math.min(window.innerWidth - 340, rect.left)),
                    });
                  }
                  setClockMenuOpen((v) => !v);
                }}
                style={
                  customWeatherDef?.accentHex
                    ? {
                        borderColor: `${customWeatherDef.accentHex}70`,
                        backgroundColor: `${customWeatherDef.accentHex}18`,
                      }
                    : undefined
                }
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 font-mono text-[10px] text-zinc-200 transition hover:border-amber-500/50"
                title="Click for Weather Forecast & Pass-Time Controls"
              >
                {customWeatherDef?.icon ? (
                  <SchemaIcon icon={customWeatherDef.icon} alt={customWeatherDef.label} sizePx={13} />
                ) : daylight === 'night' ? (
                  <Moon className="h-3 w-3 text-indigo-300" />
                ) : weather?.kind === 'rain' || weather?.kind === 'storm' ? (
                  <CloudRain className="h-3 w-3 text-sky-300" />
                ) : (
                  <Sun className="h-3 w-3 text-amber-300" />
                )}
                {formatWorldClock(world.clock, timeFormat)}
                {customWeatherDef && (
                  <span
                    className="ml-0.5 font-sans font-semibold"
                    style={{ color: customWeatherDef.accentHex }}
                  >
                    {customWeatherDef.label}
                  </span>
                )}
                {weather && (world.schema?.coreNeeds?.temperature ?? true) && (
                  <span className="ml-0.5 inline-flex items-center text-sky-300">
                    <Thermometer className="h-2.5 w-2.5" />
                    {Math.round(weather.ambientTempC)}°C
                  </span>
                )}
              </button>

              {clockMenuOpen &&
                createPortal(
                  (() => {
                    const seed = deriveWeatherSeed(world);
                    const activeNode = getPlayerNode(world.campaignMap, myProfile);
                    const access = checkForecastAccess(world, myProfile, activeNode);
                    const currentSlotKey = Math.floor((world.clock?.totalMinutes ?? 600) / 360);
                    const horizonSlots = Math.max(
                      2,
                      Math.min(8, Math.ceil(access.config.horizonHours / 6) + 1)
                    );
                    const forecast = buildWeatherForecast({
                      weatherSeed: seed,
                      clock: world.clock,
                      baseWeather: world.weather,
                      schema: world.schema,
                      slots: horizonSlots,
                    });
                    const futureVisible =
                      access.unlocked &&
                      (!access.requiresCastCost || castUnlockedSlot === currentSlotKey);
                    const inCombat = Boolean(world.combat?.active);
                    const quickPass = (text: string) => {
                      setClockMenuOpen(false);
                      submitEntry('action', text);
                    };
                    return (
                      <>
                        <div
                          className="fixed inset-0 z-[110]"
                          onClick={() => setClockMenuOpen(false)}
                        />
                        <div
                          style={{ top: popoverPos.top, left: popoverPos.left }}
                          className="fixed z-[120] w-80 max-w-[92vw] space-y-2.5 rounded-xl border border-zinc-700/90 bg-zinc-950/96 p-3 text-xs shadow-2xl backdrop-blur-xl"
                        >
                          <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                            <span className="font-bold text-amber-200">
                              ⛅ {access.config.label} ({access.config.horizonHours}h)
                            </span>
                            <span className="font-mono text-[9px] text-zinc-500">
                              Seed #{seed.toString(16).slice(0, 6)}
                            </span>
                          </div>
                          {futureVisible ? (
                            <>
                              {access.unlockedVia && (
                                <div className="text-[10px] text-emerald-300/90">
                                  ✓ Active via {access.unlockedVia}
                                </div>
                              )}
                              <div className="grid grid-cols-3 gap-1.5">
                                {forecast.map((slot, idx) => (
                                  <div
                                    key={slot.slotIndex}
                                    className={`rounded-lg border px-2 py-1.5 text-[10px] ${
                                      idx === 0
                                        ? 'border-amber-500/45 bg-amber-950/25'
                                        : slot.hazardous
                                          ? 'border-rose-500/35 bg-rose-950/20'
                                          : 'border-zinc-800 bg-zinc-900/70'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between text-[9px] text-zinc-400">
                                      <span>
                                        {idx === 0
                                          ? 'Now'
                                          : `D${slot.day} ${slot.periodLabel.slice(0, 3)}`}
                                      </span>
                                      <span>{slot.emoji}</span>
                                    </div>
                                    <div className="truncate font-semibold text-zinc-100">
                                      {slot.label}
                                    </div>
                                    <div className="font-mono text-[9px] text-sky-300">
                                      {Math.round(slot.ambientTempC)}°C · {slot.wind}km/h
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </>
                          ) : (
                            <div className="space-y-2">
                              {forecast[0] && (
                                <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 px-2.5 py-1.5 text-[10px]">
                                  <div className="flex items-center justify-between text-[9px] text-zinc-400">
                                    <span>Current Sky (Observed)</span>
                                    <span>{forecast[0].emoji}</span>
                                  </div>
                                  <div className="font-semibold text-zinc-100">
                                    {forecast[0].label} · {Math.round(forecast[0].ambientTempC)}°C ·{' '}
                                    {forecast[0].wind}km/h
                                  </div>
                                </div>
                              )}
                              <div className="rounded-lg border border-zinc-800 bg-zinc-900/80 p-2.5 text-[11px] text-zinc-300">
                                <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber-300">
                                  <Lock className="h-3.5 w-3.5" />
                                  Future Forecast Gated ({access.config.horizonHours}h)
                                </div>
                                <p className="text-[10px] leading-relaxed text-zinc-400">
                                  {access.lockedReason}
                                </p>
                                {access.unlocked &&
                                  access.requiresCastCost &&
                                  access.config.meterCost && (
                                    <button
                                      type="button"
                                      disabled={!access.canAffordCost}
                                      onClick={() => {
                                        if (spendForecastMeterCostAction()) {
                                          setCastUnlockedSlot(currentSlotKey);
                                        }
                                      }}
                                      className="mt-2 w-full rounded-lg border border-violet-500/50 bg-violet-500/15 px-2.5 py-1.5 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
                                    >
                                      ✨ Read Forecast (-{access.config.meterCost.cost}{' '}
                                      {access.costMeterLabel || access.config.meterCost.meterId})
                                    </button>
                                  )}
                              </div>
                            </div>
                          )}
                          {!inCombat && (
                            <div className="space-y-1.5 border-t border-zinc-800 pt-2">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                                Pass Time (Ticks Needs &amp; Weather)
                              </div>
                              <div className="grid grid-cols-3 gap-1.5">
                                <button
                                  type="button"
                                  disabled={aiBusy}
                                  onClick={() =>
                                    quickPass('Wait quietly and keep watch for 30 minutes.')
                                  }
                                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-semibold text-zinc-200 hover:border-amber-500/50 disabled:opacity-40"
                                >
                                  ⏳ Wait 30m
                                </button>
                                <button
                                  type="button"
                                  disabled={aiBusy}
                                  onClick={() =>
                                    quickPass('Rest and catch my breath for 2 hours.')
                                  }
                                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-semibold text-zinc-200 hover:border-amber-500/50 disabled:opacity-40"
                                >
                                  ☕ Rest 2h
                                </button>
                                <button
                                  type="button"
                                  disabled={aiBusy}
                                  onClick={() => quickPass('Sleep in shelter until dawn.')}
                                  className="rounded-lg border border-indigo-500/40 bg-indigo-950/40 px-2 py-1 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-900/50 disabled:opacity-40"
                                >
                                  🌙 Until Dawn
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })(),
                  document.body
                )}
            </div>

            {world.location.trim() && (
              <span
                className="inline-flex min-w-0 items-center gap-1 truncate font-medium text-zinc-200"
                title={cleanRoomTitleForDisplay(world.location)}
              >
                <MapPin className="h-3 w-3 shrink-0 text-amber-400/80" />
                <span className="truncate">{cleanRoomTitleForDisplay(world.location)}</span>
              </span>
            )}

            {world.scene?.phase && world.scene.phase !== 'standard' && (
              <span
                title={world.scene.phaseNote || `Special round beat: ${world.scene.phase}`}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide ${
                  world.scene.phase === 'loot_round'
                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                    : world.scene.phase === 'bonus_round'
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : world.scene.phase === 'breather'
                        ? 'border-sky-400/55 bg-sky-500/20 text-sky-200'
                        : world.scene.phase === 'climax'
                          ? 'border-violet-400/65 bg-violet-500/20 text-violet-200'
                          : 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                }`}
              >
                <Sparkles className="h-2.5 w-2.5" />
                {world.scene.phase.replace('_', ' ')}
              </span>
            )}
          </div>

          {/* Inline Objective & Threat Clocks (Hover for full text; full codex in World tab) */}
          {world.scene && (
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <div
                className="inline-flex items-center gap-1.5"
                title={`Scene ${world.scene.sceneNumber} Objective: ${world.scene.objectiveLabel}`}
              >
                <Target className="h-3 w-3 text-emerald-400" />
                <div className="flex items-center gap-0.5">
                  {Array.from({ length: world.scene.objectiveMax }).map((_, i) => (
                    <span
                      key={i}
                      className={`h-1.5 w-3 rounded-xs ${
                        i < world.scene!.objectiveProgress ? 'bg-emerald-400' : 'bg-zinc-800'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-mono text-[10px] text-emerald-300">
                  {world.scene.objectiveProgress}/{world.scene.objectiveMax}
                </span>
              </div>

              <div
                className="inline-flex items-center gap-1.5"
                title={`Threat: ${world.scene.threatLabel || world.sceneThreat}`}
              >
                <Flame className="h-3 w-3 text-rose-400" />
                <div className="flex items-center gap-0.5">
                  {Array.from({ length: world.scene.threatMax }).map((_, i) => (
                    <span
                      key={i}
                      className={`h-1.5 w-2.5 rounded-xs ${
                        i < world.scene!.threatProgress
                          ? world.scene!.threatProgress >= 4
                            ? 'bg-rose-500'
                            : 'bg-amber-400'
                          : 'bg-zinc-800'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-mono text-[10px] text-rose-300">
                  {world.scene.threatProgress}/{world.scene.threatMax}
                </span>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setHudExpanded((v) => !v)}
            className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
            title={hudExpanded ? 'Collapse Turn Order & Moodles' : 'Expand Turn Order & Moodles'}
          >
            {hudExpanded ? '▲' : '▼'}
          </button>
        </div>

        {/* Live PZ Moodles & Custom Meter Thresholds Row */}
        {hudExpanded && <MoodleStrip profile={myProfile} schema={world.schema} compact />}

        {/* Compact Row 2 (Round-Robin): Darkest Dungeon Speed Turn-Order Ribbon + Host Pacing Controls */}
        {hudExpanded && isRoundRobin && (() => {
          const ribbonSlots = buildTurnOrderRibbonSlots({
            participants,
            onlineAccountIds: roundState.turnOrder,
            myAccountId: activeAccount?.id,
            world,
            roundState,
          });
          return (
          <div className="flex items-center justify-between gap-2 border-t border-zinc-800/70 pt-1.5">
            <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
              <span
                className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500"
                title="Darkest Dungeon Initiative Ribbon — ordered highest Effective Speed first (wounds & fatigue shift placement)"
              >
                ⚡ Order
              </span>
              {ribbonSlots.map((slot, idx) => {
                const isWriting = slot.kind === 'player' && Boolean(typingPeers[slot.id]);
                const speedTitle =
                  slot.speedNotes.length > 0
                    ? `Effective Speed ${slot.initiative} (${slot.speedNotes.join(', ')})`
                    : `Effective Speed ${slot.initiative}`;

                return (
                  <span key={slot.id} className="inline-flex shrink-0 items-center gap-1.5">
                    {idx > 0 && <span className="text-[10px] text-zinc-600" aria-hidden="true">&rarr;</span>}
                    <span
                      title={`${slot.name}${slot.roleHint ? ` (${slot.roleHint})` : ''}${slot.inSameRoom === false && slot.roomTitle ? ` · Elsewhere: ${slot.roomTitle}` : ''} · ${speedTitle}${slot.hpLabel ? ` · ${slot.hpLabel}` : ''}`}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 transition ${
                        slot.kind === 'enemy'
                          ? 'border-rose-500/45 bg-rose-950/45 text-rose-200'
                          : slot.kind === 'ally'
                            ? 'border-emerald-500/45 bg-emerald-950/40 text-emerald-200'
                            : slot.isActive
                              ? 'cb-turn-active border-amber-400/75 bg-amber-500/20 font-semibold text-amber-100'
                              : slot.hasActed
                                ? 'border-emerald-500/35 bg-emerald-950/35 text-emerald-300 opacity-75'
                                : slot.inSameRoom === false
                                  ? 'border-dashed border-zinc-700 bg-zinc-950/60 text-zinc-400 opacity-70'
                                  : 'border-zinc-800 bg-zinc-950/80 text-zinc-300'
                      }`}
                    >
                      <span className="font-mono text-[9px] text-zinc-500">{idx + 1}.</span>
                      {slot.kind === 'enemy' ? (
                        <Swords className="h-3 w-3 text-rose-400" />
                      ) : slot.kind === 'ally' ? (
                        <span className="text-[10px]" title={slot.roleHint || 'Allied Follower'}>🛡️</span>
                      ) : (
                        <AvatarBadge
                          name={slot.name}
                          color={slot.color}
                          avatarDataUrl={slot.avatarUrl}
                          size="xs"
                        />
                      )}
                      <span className="max-w-[96px] truncate">{slot.name}</span>
                      {slot.kind === 'player' && slot.inSameRoom === false && (
                        <span className="rounded bg-zinc-800/90 px-1 font-mono text-[8px] uppercase text-zinc-400">
                          away
                        </span>
                      )}
                      <span
                        className={`font-mono text-[9px] font-semibold ${
                          slot.speedDelta < 0
                            ? 'text-rose-400'
                            : slot.speedDelta > 0
                              ? 'text-emerald-300'
                              : 'text-amber-300/80'
                        }`}
                      >
                        ⚡{slot.initiative}
                      </span>
                      {slot.hasActed && <Check className="h-2.5 w-2.5 text-emerald-400" />}
                      {isWriting && (
                        <PenLine className="h-2.5 w-2.5 animate-pulse text-amber-300" />
                      )}
                      {slot.isActive && countdown && (
                        <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-amber-300">
                          <Clock className="h-2.5 w-2.5" />
                          {countdown}
                        </span>
                      )}
                    </span>
                  </span>
                );
              })}

              <span className="text-zinc-600">&rarr;</span>

              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${
                  roundState.phase === 'resolving' || aiBusy
                    ? 'animate-pulse border-amber-400/60 bg-amber-500/20 font-semibold text-amber-200'
                    : 'border-zinc-800 bg-zinc-950/80 text-zinc-400'
                }`}
              >
                <Sparkles className="h-2.5 w-2.5" />
                GM
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {roundState.pausedReason && (
                <span
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-950/50 px-2 py-0.5 text-[10px] font-semibold text-amber-200"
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
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                >
                  <Play className="h-2.5 w-2.5" />
                  Resume
                </button>
              )}
              {isMyTurn && !roundState.pausedReason && (
                <span className="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Your Turn
                </span>
              )}
              {isHost && roundState.phase === 'collecting' && !aiBusy && (
                <>
                  {roundState.activeTurnAccountId && (
                    <button
                      type="button"
                      onClick={() => skipActiveTurn('Turn skipped by Host.')}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-300 hover:border-amber-500/40 hover:text-amber-200"
                      title="Skip the active player's turn"
                    >
                      <SkipForward className="h-2.5 w-2.5" />
                      Skip
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={forceResolveRound}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    title="Resolve the round with the Game Master right now"
                  >
                    <Sparkles className="h-2.5 w-2.5" />
                    Resolve
                  </button>
                </>
              )}
            </div>
          </div>
          );
        })()}
      </div>
    </div>
  );
}
