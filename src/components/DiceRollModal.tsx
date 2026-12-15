import { useCallback, useEffect, useMemo, useState } from 'react';
import { Dices, Gauge, Hand, Lock, Sparkles, Target, X } from 'lucide-react';
import { playSoundEffect } from '../services/audio/sfx';
import { createSweetSpot } from '../services/rpg/dicePhysics';
import {
  computeCharacterRollModifiers,
  diceIdForCount,
  generateRollSeed,
  getDiceSpec,
} from '../services/rpg/mechanics';
import { resolveWorldRuleset } from '../services/rpg/ruleset';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import type { DicePresetId, DiceSweetSpot, DiceThrowVector } from '../types/rpg';
import { AvatarBadge } from './AvatarBadge';
import { DiceTrayCanvas, type DiceTrayPlaybackSpec } from './DiceTrayCanvas';
import { formatDiceCountLabel } from './UnifiedDiceRoller';

function difficultyBadgeStyle(count: number): string {
  if (count <= 1) return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200';
  if (count === 2) return 'border-amber-500/45 bg-amber-500/15 text-amber-200';
  if (count === 3) return 'border-orange-500/50 bg-orange-500/15 text-orange-200';
  if (count === 4) return 'border-rose-500/55 bg-rose-500/15 text-rose-200';
  return 'border-violet-500/55 bg-violet-500/20 text-violet-200';
}

export function DiceRollModal() {
  const pendingLocalRoll = useRpgStore((s) => s.pendingLocalRoll);
  const activeDiceEvent = useRpgStore((s) => s.activeDiceEvent);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const activeAccount = useRpgStore(getActiveAccount);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const closeRollTray = useRpgStore((s) => s.closeRollTray);
  const clearActiveDiceEvent = useRpgStore((s) => s.clearActiveDiceEvent);
  const spendFateToken = useRpgStore((s) => s.spendFateToken);
  const openRollTray = useRpgStore((s) => s.openRollTray);

  const [diceId, setDiceId] = useState<DicePresetId>('2d6');
  const [diceCount, setDiceCount] = useState<number>(2);
  // Mandatory player choice: NO auto-selection; 3D dice tray stays hidden until player picks a number!
  const [calledNumber, setCalledNumber] = useState<number | null>(null);
  const [aimSweetSpot, setAimSweetSpot] = useState<DiceSweetSpot>(() =>
    createSweetSpot(generateRollSeed())
  );
  const [settledEventId, setSettledEventId] = useState<string | null>(null);

  const isPlayback = Boolean(activeDiceEvent);
  const isThrower = Boolean(pendingLocalRoll && !activeDiceEvent);
  const open = isPlayback || isThrower;

  // Mandatory player choice: NEVER auto-select 7! Player must pick their target number before 3D dice appear.
  useEffect(() => {
    if (!pendingLocalRoll) return;
    const spec = getDiceSpec(pendingLocalRoll.diceId, pendingLocalRoll.diceCount);
    setDiceId(spec.id);
    setDiceCount(spec.count);
    setCalledNumber(null);
    setAimSweetSpot(createSweetSpot(generateRollSeed()));
  }, [pendingLocalRoll]);

  useEffect(() => {
    if (!activeDiceEvent) {
      setSettledEventId(null);
    }
  }, [activeDiceEvent?.rollId]);

  const activeSpec = useMemo(() => {
    if (activeDiceEvent) {
      return getDiceSpec(
        activeDiceEvent.diceId,
        activeDiceEvent.diceCount ?? activeDiceEvent.roll.dice.length
      );
    }
    return getDiceSpec(diceId, diceCount);
  }, [activeDiceEvent, diceId, diceCount]);

  // Preview character's active modifiers (Stat + Trait + Gear + Ability) before throwing
  const previewModifiers = useMemo(() => {
    if (!pendingLocalRoll || !world) return [];
    const acctId = activeAccount?.id;
    const player = acctId ? participants[acctId] : undefined;
    if (!player) return [];
    const ruleset = resolveWorldRuleset(world);
    const linkedItem = pendingLocalRoll.usedItemId
      ? player.gear.find((g) => g.id === pendingLocalRoll.usedItemId) ?? null
      : null;
    const linkedAbility = pendingLocalRoll.usedAbilityId
      ? player.abilities.find((a) => a.id === pendingLocalRoll.usedAbilityId) ?? null
      : null;
    return computeCharacterRollModifiers({
      player,
      ruleset,
      schema: world.schema,
      category: pendingLocalRoll.category,
      actionText: pendingLocalRoll.content,
      linkedItem,
      linkedAbility,
    });
  }, [pendingLocalRoll, world, activeAccount?.id, participants]);

  const handleFireThrow = useCallback(
    (vector: DiceThrowVector) => {
      if (!pendingLocalRoll || calledNumber === null) return;
      const lockedId = diceIdForCount(diceCount);
      submitEntry(pendingLocalRoll.kind, pendingLocalRoll.content, {
        forceRoll: pendingLocalRoll.forceRoll,
        diceId: lockedId,
        diceCount,
        calledNumber,
        sweetSpot: aimSweetSpot,
        throwVector: vector,
        missConsequence: pendingLocalRoll.missConsequence,
        semanticHarmHint: pendingLocalRoll.semanticHarmHint,
        semanticActionIntent: pendingLocalRoll.semanticActionIntent,
        usedItemId: pendingLocalRoll.usedItemId,
        usedAbilityId: pendingLocalRoll.usedAbilityId,
        targetLabel: pendingLocalRoll.targetLabel,
        targetAccountId: pendingLocalRoll.targetAccountId,
      });
      closeRollTray();
    },
    [pendingLocalRoll, calledNumber, submitEntry, diceCount, aimSweetSpot, closeRollTray]
  );

  const handlePlaybackSettled = useCallback(() => {
    if (!activeDiceEvent) return;
    setSettledEventId(activeDiceEvent.rollId);
    const band = activeDiceEvent.roll.band;
    playSoundEffect(
      band === 'crit' ? 'dice_crit' : band === 'miss' ? 'dice_miss' : 'dice_hit',
      soundEnabled
    );
    window.setTimeout(() => {
      const latest = useRpgStore.getState().activeDiceEvent;
      if (latest?.rollId === activeDiceEvent.rollId) {
        clearActiveDiceEvent();
      }
    }, 3400);
  }, [activeDiceEvent, soundEnabled, clearActiveDiceEvent]);

  const playbackSpec = useMemo<DiceTrayPlaybackSpec | null>(() => {
    if (!activeDiceEvent) return null;
    const spec = getDiceSpec(
      activeDiceEvent.diceId,
      activeDiceEvent.diceCount ?? activeDiceEvent.roll.dice.length
    );
    return {
      id: activeDiceEvent.rollId,
      sides: 6,
      diceCount: spec.count,
      targetFaces: activeDiceEvent.roll.dice,
      seed: activeDiceEvent.seed,
      sweetSpot: activeDiceEvent.sweetSpot ?? createSweetSpot(activeDiceEvent.seed),
      throwVector: activeDiceEvent.throwVector,
      accentColor: activeDiceEvent.actorColor || '#f59e0b',
      highlightCrit: activeDiceEvent.roll.band === 'crit',
    };
  }, [activeDiceEvent]);

  // Spacebar / Enter shortcut: quick-roll in aim mode, or instant dismiss once dice settle
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      if (isPlayback && settledEventId === activeDiceEvent?.rollId) {
        clearActiveDiceEvent();
      } else if (isThrower && calledNumber !== null) {
        handleFireThrow({
          startX: 0.2,
          startY: 0.62,
          vx: (aimSweetSpot.x - 0.2) * 3.1 + (Math.random() - 0.5) * 0.35,
          vy: (aimSweetSpot.y - 0.62) * 3.1 + (Math.random() - 0.5) * 0.35,
          spin: (Math.random() > 0.5 ? 1 : -1) * (15 + Math.random() * 6),
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isPlayback, isThrower, settledEventId, activeDiceEvent?.rollId, calledNumber, aimSweetSpot, handleFireThrow, clearActiveDiceEvent]);

  if (!open) return null;

  const settled = Boolean(activeDiceEvent && settledEventId === activeDiceEvent.rollId);
  const numberRange = Array.from(
    { length: activeSpec.max - activeSpec.min + 1 },
    (_, i) => activeSpec.min + i
  );
  const diceNotation = formatDiceCountLabel(activeSpec.count);
  const hasCalledNumber = calledNumber !== null;

  const roll = activeDiceEvent?.roll;
  const bandPalette =
    roll?.band === 'crit'
      ? 'border-violet-400/70 bg-violet-950/60 text-violet-100'
      : roll?.band === 'hit'
        ? 'border-emerald-400/60 bg-emerald-950/60 text-emerald-100'
        : roll?.band === 'mixed'
          ? 'border-amber-400/60 bg-amber-950/60 text-amber-100'
          : 'border-rose-400/60 bg-rose-950/60 text-rose-100';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/78 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
    >
      <div className="cb-animate-modal flex max-h-[95vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-zinc-950/95 shadow-2xl backdrop-blur-md">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/70 px-5 py-3">
          {isPlayback && activeDiceEvent ? (
            <div className="flex min-w-0 items-center gap-2.5">
              <AvatarBadge
                name={activeDiceEvent.actorName}
                color={activeDiceEvent.actorColor}
                avatarDataUrl={activeDiceEvent.actorAvatarUrl}
                size="sm"
              />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-zinc-100">
                  {activeDiceEvent.actorName} threw{' '}
                  <span className="font-mono text-amber-300">{diceNotation}</span>{' '}
                  <span className="text-xs font-normal text-zinc-400">
                    ({activeSpec.difficultyLabel})
                  </span>
                </div>
                <div className="truncate text-[11px] text-zinc-400">
                  {activeDiceEvent.category} · Called{' '}
                  <strong className="text-sky-300">#{activeDiceEvent.calledNumber}</strong>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-amber-200">
                <Dices className="h-4 w-4 text-amber-400" />
                <span>Call Your Number &amp; Throw ({diceNotation})</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${difficultyBadgeStyle(activeSpec.count)}`}
                  title="Difficulty gauge: more dice widen the sum range and dilute your Called Number odds"
                >
                  <Gauge className="h-3 w-3" />
                  {activeSpec.difficultyLabel} · {diceNotation}
                </span>
              </h2>
              <p className="text-[11px] text-zinc-400">
                {pendingLocalRoll?.category || 'Risky Check'} — more dice = harder challenge (wider{' '}
                {activeSpec.min}–{activeSpec.max} spread).
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => (isPlayback ? clearActiveDiceEvent() : closeRollTray())}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          {/* Action being attempted + Active Character Skill/Gear Modifiers */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/90 bg-zinc-900/60 px-3.5 py-2">
            <span className="text-xs italic text-zinc-200">
              &ldquo;{isPlayback ? activeDiceEvent?.actionContent : pendingLocalRoll?.content}&rdquo;
            </span>
            {isThrower && previewModifiers.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {previewModifiers.map((m, i) => (
                  <span
                    key={i}
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      m.value > 0
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {m.value > 0 ? `+${m.value}` : m.value} {m.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Mandatory Called Number Picker (NO auto-selection!) */}
          {isThrower && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Target className="h-3.5 w-3.5 text-sky-400" />
                  {calledNumber !== null ? (
                    <>
                      Called Target: <strong className="text-sky-300">#{calledNumber}</strong>{' '}
                      <span className="font-normal text-zinc-400">(closer = better)</span>
                    </>
                  ) : (
                    <span className="text-amber-200">Pick your target number first to unlock the 3D tray</span>
                  )}
                </span>
                <span className="font-mono text-[10px] text-zinc-400">
                  Exact + Circle = Crit · Exact/Corrected = Hit · ±{activeSpec.count === 1 ? 1 : activeSpec.count === 2 ? 2 : Math.min(5, activeSpec.count)} = Mixed
                </span>
              </div>

              <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto pr-1">
                {numberRange.map((num) => {
                  const picked = calledNumber === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setCalledNumber(num)}
                      className={`flex h-7 min-w-[30px] items-center justify-center rounded-lg border font-mono text-xs font-bold transition ${
                        picked
                          ? 'scale-105 border-sky-400 bg-sky-500 text-zinc-950 shadow-sm'
                          : 'border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-sky-500/50 hover:text-sky-200'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3D Dice Tray — strictly hidden in aim mode until player picks their Called Number! */}
          {isPlayback || hasCalledNumber ? (
            <DiceTrayCanvas
              mode={isPlayback ? 'playback' : 'aim'}
              sides={6}
              diceCount={activeSpec.count}
              sweetSpot={activeDiceEvent?.sweetSpot ?? aimSweetSpot}
              accentColor={activeDiceEvent?.actorColor || activeAccount?.color || '#f59e0b'}
              soundEnabled={soundEnabled}
              playback={playbackSpec}
              onThrow={handleFireThrow}
              onSettled={handlePlaybackSettled}
            />
          ) : (
            <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-sky-500/35 bg-zinc-900/45 p-6 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-sky-500/35 bg-sky-500/10 text-sky-300">
                <Lock className="h-5 w-5" />
              </div>
              <div className="text-sm font-semibold text-zinc-100">
                Pick Your Called Number ({activeSpec.min}–{activeSpec.max}) to Reveal the 3D Dice
              </div>
              <p className="max-w-md text-xs leading-relaxed text-zinc-400">
                Exact Call triggers a <strong className="text-violet-300">Critical Call!</strong>{' '}
                and Close Call (±1) grants a <strong className="text-sky-300">Lucky Edge</strong>.
                Difficulty is <strong className="text-amber-200">{activeSpec.difficultyLabel}</strong>{' '}
                ({diceNotation}) — more dice dilutes your jackpot odds.
              </p>
            </div>
          )}

          {/* Thrower Footer */}
          {isThrower && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <p className="text-[11px] text-zinc-400">
                <strong className="text-violet-300">Exact Call</strong> = +2 Bonus ·{' '}
                <strong className="text-sky-300">Close (±1)</strong> = +1 ·{' '}
                <strong className="text-emerald-300">Sweet Spot</strong> = +1 Precision
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeRollTray}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Cancel
                </button>
                {hasCalledNumber && (
                  <button
                    type="button"
                    onClick={() =>
                      handleFireThrow({
                        startX: 0.16 + Math.random() * 0.1,
                        startY: 0.62 + Math.random() * 0.16,
                        vx: 1.45 + Math.random() * 0.55,
                        vy: -0.9 - Math.random() * 0.5,
                        spin: (Math.random() > 0.5 ? 1 : -1) * (15 + Math.random() * 8),
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow-sm transition hover:bg-amber-400"
                  >
                    <Hand className="h-3.5 w-3.5" />
                    Quick Toss {diceNotation} (Call #{calledNumber})
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Playback Outcome Reveal Banner (Full Modifier & Precision Breakdown!) */}
          {isPlayback && roll && (
            <div
              className={`rounded-xl border px-4 py-3 transition-all duration-300 ${
                settled
                  ? `${bandPalette} cb-animate-card`
                  : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'
              }`}
            >
              {settled ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-base font-extrabold tracking-tight">
                        {roll.band === 'crit' && <Sparkles className="h-4 w-4 text-violet-300" />}
                        {roll.label.toUpperCase()}
                      </span>
                      <span className="rounded-md bg-black/35 px-2 py-0.5 font-mono text-sm font-bold">
                        [{roll.dice.join(' + ')}]
                        {roll.modifierTotal
                          ? ` ${roll.modifierTotal > 0 ? '+' : ''}${roll.modifierTotal} = ${roll.total}`
                          : ` = ${roll.total}`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {roll.precisionBonus && (
                        <span className="rounded-full bg-emerald-400 px-2 py-0.5 font-mono text-[10px] font-bold text-zinc-950">
                          +1 PRECISION TOSS
                        </span>
                      )}
                      {roll.calledNumber !== undefined && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                            roll.callMatch === 'exact'
                              ? 'bg-violet-400 text-zinc-950'
                              : roll.callMatch === 'close'
                                ? 'bg-sky-400 text-zinc-950'
                                : 'bg-black/35 text-zinc-300'
                          }`}
                        >
                          {roll.callMatch === 'exact'
                            ? `EXACT CALL #${roll.calledNumber}!`
                            : roll.callMatch === 'close'
                              ? `CLOSE CALL (#${roll.calledNumber})`
                              : `Called #${roll.calledNumber}`}
                        </span>
                      )}
                    </div>
                  </div>

                  {roll.modifiers && roll.modifiers.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {roll.modifiers.map((m, i) => (
                        <span
                          key={i}
                          className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                        >
                          {m.value > 0 ? `+${m.value}` : m.value} {m.label}
                        </span>
                      ))}
                    </div>
                  )}

                  <p className="text-xs leading-relaxed opacity-90">{roll.explanation}</p>
                </div>
              ) : (
                <div className="flex items-center justify-between text-xs">
                  <span>3D dice tumbling across the felt...</span>
                  <span className="font-mono text-zinc-500">
                    Called #{activeDiceEvent?.calledNumber}
                  </span>
                </div>
              )}
            </div>
          )}

          {isPlayback && settled && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {(() => {
                const selfProfile = activeAccount ? participants[activeAccount.id] : undefined;
                const tokensLeft =
                  selfProfile?.fateTokens ?? world?.schema?.fateToken?.startingCount ?? 3;
                const tokenName = world?.schema?.fateToken?.name || 'Fate Token';
                const canReroll =
                  Boolean(activeDiceEvent) &&
                  activeDiceEvent?.actorAccountId === activeAccount?.id &&
                  (roll?.band === 'miss' || roll?.band === 'mixed') &&
                  tokensLeft > 0;
                if (!canReroll) return null;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (!spendFateToken()) return;
                      const cat = activeDiceEvent?.roll.category;
                      const cnt = activeDiceEvent?.roll.dice.length;
                      clearActiveDiceEvent();
                      openRollTray({
                        kind: 'action',
                        content: `Reroll (${cat || 'Action'})`,
                        diceId: activeDiceEvent?.diceId || '2d6',
                        category: cat || 'Action',
                        diceCount: cnt,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/30"
                    title={`Spend 1 ${tokenName} to reroll this outcome`}
                  >
                    🍀 Spend 1 {tokenName} ({tokensLeft} left) — Reroll
                  </button>
                );
              })()}
              <button
                type="button"
                onClick={clearActiveDiceEvent}
                className="rounded-lg bg-zinc-800 px-3.5 py-1.5 text-xs font-semibold text-zinc-100 hover:bg-zinc-700"
              >
                Continue
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
