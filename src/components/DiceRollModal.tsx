import { useCallback, useEffect, useMemo, useState } from 'react';
import { Dices, Hand, Minus, Plus, Sparkles, Target, X } from 'lucide-react';
import { playSoundEffect } from '../services/audio/sfx';
import { createSweetSpot } from '../services/rpg/dicePhysics';
import {
  computeCharacterRollModifiers,
  DICE_PRESETS,
  generateRollSeed,
  getDiceSpec,
} from '../services/rpg/mechanics';
import { resolveWorldRuleset } from '../services/rpg/ruleset';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import type { DicePresetId, DiceSweetSpot, DiceThrowVector } from '../types/rpg';
import { AvatarBadge } from './AvatarBadge';
import { DiceTrayCanvas, type DiceTrayPlaybackSpec } from './DiceTrayCanvas';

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

  const [diceId, setDiceId] = useState<DicePresetId>('2d6');
  const [diceCount, setDiceCount] = useState<number>(2);
  const [calledNumber, setCalledNumber] = useState<number>(7);
  const [aimSweetSpot, setAimSweetSpot] = useState<DiceSweetSpot>(() =>
    createSweetSpot(generateRollSeed())
  );
  const [settledEventId, setSettledEventId] = useState<string | null>(null);

  const isPlayback = Boolean(activeDiceEvent);
  const isThrower = Boolean(pendingLocalRoll && !activeDiceEvent);
  const open = isPlayback || isThrower;

  // Reset tray defaults & spawn a fresh dynamic Sweet-Spot Ring whenever a new throw opens
  useEffect(() => {
    if (!pendingLocalRoll) return;
    const spec = getDiceSpec(pendingLocalRoll.diceId, pendingLocalRoll.diceCount);
    setDiceId(spec.id);
    setDiceCount(spec.count);
    setCalledNumber(Math.round((spec.min + spec.max) / 2));
    setAimSweetSpot(createSweetSpot(generateRollSeed()));
  }, [pendingLocalRoll]);

  // Reset settled banner whenever a new broadcast arrives
  useEffect(() => {
    if (!activeDiceEvent) {
      setSettledEventId(null);
    }
  }, [activeDiceEvent?.rollId]);

  const activeSpec = useMemo(() => {
    if (activeDiceEvent) {
      return getDiceSpec(activeDiceEvent.diceId, activeDiceEvent.diceCount ?? activeDiceEvent.roll.dice.length);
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
      category: pendingLocalRoll.category,
      actionText: pendingLocalRoll.content,
      linkedItem,
      linkedAbility,
    });
  }, [pendingLocalRoll, world, activeAccount?.id, participants]);

  const handleSelectDicePreset = (nextId: DicePresetId) => {
    const spec = getDiceSpec(nextId);
    setDiceId(spec.id);
    setDiceCount(spec.count);
    setCalledNumber(Math.round((spec.min + spec.max) / 2));
  };

  const handleAdjustCount = (delta: number) => {
    const nextCount = Math.max(1, Math.min(6, diceCount + delta));
    setDiceCount(nextCount);
    const spec = getDiceSpec(diceId, nextCount);
    setCalledNumber((prev) =>
      prev < spec.min || prev > spec.max ? Math.round((spec.min + spec.max) / 2) : prev
    );
  };

  const handleFireThrow = useCallback(
    (vector: DiceThrowVector) => {
      if (!pendingLocalRoll) return;
      submitEntry(pendingLocalRoll.kind, pendingLocalRoll.content, {
        forceRoll: pendingLocalRoll.forceRoll,
        diceId,
        diceCount,
        calledNumber,
        sweetSpot: aimSweetSpot,
        throwVector: vector,
        usedItemId: pendingLocalRoll.usedItemId,
        usedAbilityId: pendingLocalRoll.usedAbilityId,
        targetLabel: pendingLocalRoll.targetLabel,
        targetAccountId: pendingLocalRoll.targetAccountId,
      });
      closeRollTray();
    },
    [pendingLocalRoll, submitEntry, diceId, diceCount, calledNumber, aimSweetSpot, closeRollTray]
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
    const spec = getDiceSpec(activeDiceEvent.diceId, activeDiceEvent.diceCount ?? activeDiceEvent.roll.dice.length);
    return {
      id: activeDiceEvent.rollId,
      sides: spec.sides,
      diceCount: spec.count,
      targetFaces: activeDiceEvent.roll.dice,
      seed: activeDiceEvent.seed,
      sweetSpot: activeDiceEvent.sweetSpot ?? createSweetSpot(activeDiceEvent.seed),
      throwVector: activeDiceEvent.throwVector,
      accentColor: activeDiceEvent.actorColor || '#f59e0b',
      highlightCrit: activeDiceEvent.roll.band === 'crit',
    };
  }, [activeDiceEvent]);

  if (!open) return null;

  const settled = Boolean(activeDiceEvent && settledEventId === activeDiceEvent.rollId);
  const numberRange = Array.from(
    { length: activeSpec.max - activeSpec.min + 1 },
    (_, i) => activeSpec.min + i
  );
  const diceNotation = `${activeSpec.count}d${activeSpec.sides}`;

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
      <div className="cb-animate-modal flex max-h-[95vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-zinc-950 shadow-2xl">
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
                  <span className="font-mono text-amber-300">{diceNotation}</span>
                </div>
                <div className="truncate text-[11px] text-zinc-400">
                  {activeDiceEvent.category} · Called{' '}
                  <strong className="text-sky-300">#{activeDiceEvent.calledNumber}</strong>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-200">
                <Dices className="h-4 w-4 text-amber-400" />
                Aim, Call &amp; Throw Your 3D Dice ({diceNotation})
              </h2>
              <p className="text-[11px] text-zinc-400">
                {pendingLocalRoll?.category || 'Risky Check'} — your real throw physics &amp;
                Sweet-Spot aim sync live to all players!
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

          {/* Thrower Controls: Dice Preset + Multi-Dice Count (+/-) + Called Number */}
          {isThrower && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                  <Target className="h-3.5 w-3.5 text-sky-400" />
                  Call Natural Total ({activeSpec.min}–{activeSpec.max})
                </span>

                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Multi-Dice Count Stepper (1–6 dice) */}
                  <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-900 px-1 py-0.5 text-[11px]">
                    <button
                      type="button"
                      disabled={diceCount <= 1}
                      onClick={() => handleAdjustCount(-1)}
                      className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35"
                      title="Remove a die"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="px-2 font-mono font-bold text-amber-300">
                      {diceCount}×d{activeSpec.sides}
                    </span>
                    <button
                      type="button"
                      disabled={diceCount >= 6}
                      onClick={() => handleAdjustCount(1)}
                      className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35"
                      title="Add another die to the tray (up to 6)"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>

                  {/* Quick Presets */}
                  <div className="inline-flex flex-wrap gap-1">
                    {(['2d6', '3d6', '1d20', '2d10', '1d12', '1d6'] as DicePresetId[]).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSelectDicePreset(id)}
                        className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition ${
                          diceId === id && diceCount === DICE_PRESETS[id].count
                            ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {id}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto pr-1">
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

          {/* Unified Bigger 3D Interactive Physics Dice Tray */}
          <DiceTrayCanvas
            mode={isPlayback ? 'playback' : 'aim'}
            sides={activeSpec.sides}
            diceCount={activeSpec.count}
            sweetSpot={activeDiceEvent?.sweetSpot ?? aimSweetSpot}
            accentColor={activeDiceEvent?.actorColor || activeAccount?.color || '#f59e0b'}
            soundEnabled={soundEnabled}
            playback={playbackSpec}
            onThrow={handleFireThrow}
            onSettled={handlePlaybackSettled}
          />

          {/* Thrower Footer */}
          {isThrower && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <p className="text-[11px] text-zinc-400">
                <strong className="text-emerald-300">Sweet Spot</strong> = +1 Precision ·{' '}
                <strong className="text-violet-300">Exact Call</strong> = Critical Call!
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeRollTray}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Cancel
                </button>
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
            <div className="flex justify-end">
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
