import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CloudRain,
  Flame,
  Lock,
  MapPin,
  Moon,
  Sparkles,
  Sun,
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
import { getPlayerNode } from '../services/sim/worldGraph';
import { checkForecastAccess, resolveActiveWeatherDef } from '../services/sim/worldSchema';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import { MoodleStrip } from './MoodleStrip';
import { SchemaIcon } from './SchemaIcon';

export function RoundHud() {
  const uiSettings = useRpgStore((s) => s.uiSettings);
  const timeFormat = uiSettings.timeFormat ?? '12h';
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const activeAccount = useRpgStore(getActiveAccount);
  const aiStatus = useRpgStore((s) => s.aiStatus);

  const submitEntry = useRpgStore((s) => s.submitEntry);
  const spendForecastMeterCostAction = useRpgStore((s) => s.spendForecastMeterCostAction);
  const [clockMenuOpen, setClockMenuOpen] = useState(false);
  const [hudExpanded, setHudExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );
  const [castUnlockedSlot, setCastUnlockedSlot] = useState<number | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 92, left: 16 });
  const clockBtnRef = useRef<HTMLButtonElement | null>(null);

  if (!world) return null;

  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const myAccountId = activeAccount?.id;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const daylight = getDaylightPhase(world.clock);
  const weather = world.weather;
  const customWeatherDef = resolveActiveWeatherDef(weather, world.schema);

  return (
    <div className="shrink-0 border-b border-zinc-800/75 bg-zinc-950/55 px-2.5 py-1.5 backdrop-blur-md sm:px-4">
      <div className="flex w-full flex-col gap-1.5">
        {/* Compact Row 1: Round + World Clock + Weather + Location + Inline Clocks */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto sm:gap-2">
            <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-200">
              Adventure
            </span>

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
      </div>
    </div>
  );
}
