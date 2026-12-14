import { Dices, Gauge, Lock, Target } from 'lucide-react';
import type { DiceSweetSpot, DiceThrowVector } from '../types/rpg';
import { getDiceSpec } from '../services/rpg/mechanics';
import { DiceTrayCanvas, type DiceTrayPlaybackSpec } from './DiceTrayCanvas';

export function formatDiceCountLabel(count: number): string {
  const n = Math.max(1, Math.min(6, Math.round(count)));
  return n === 1 ? '1 Die' : `${n} Dice`;
}

interface UnifiedDiceRollerProps {
  diceCount: number;
  calledNumber: number | null;
  onSelectCalledNumber: (num: number) => void;
  sweetSpot: DiceSweetSpot;
  accentColor?: string;
  soundEnabled?: boolean;
  playback: DiceTrayPlaybackSpec | null;
  onThrow: (vector: DiceThrowVector) => void;
  onSettled?: () => void;
  locked?: boolean;
  hideControls?: boolean;
  hintText?: string;
}

/**
 * Single unified 3D Dice Roller shared across SessionCharacterModal and DiceRollModal.
 * Strictly enforces choosing a Called Number BEFORE unlocking the 3D dice tray (never auto-defaults!).
 */
export function UnifiedDiceRoller({
  diceCount,
  calledNumber,
  onSelectCalledNumber,
  sweetSpot,
  accentColor = '#f59e0b',
  soundEnabled = true,
  playback,
  onThrow,
  onSettled,
  locked = false,
  hideControls = false,
  hintText = 'Drag & flick the 3D dice toward the glowing ring, or click Roll:',
}: UnifiedDiceRollerProps) {
  const spec = getDiceSpec(undefined, diceCount);
  const diceLabel = formatDiceCountLabel(spec.count);
  const rangeNums = Array.from({ length: spec.max - spec.min + 1 }, (_, i) => spec.min + i);
  const hasValidCall =
    calledNumber !== null && calledNumber >= spec.min && calledNumber <= spec.max;

  const fireQuickToss = () => {
    if (!hasValidCall || locked) return;
    onThrow({
      startX: 0.18 + Math.random() * 0.1,
      startY: 0.62 + Math.random() * 0.14,
      vx: 1.5 + Math.random() * 0.5,
      vy: -0.95 - Math.random() * 0.45,
      spin: (Math.random() > 0.5 ? 1 : -1) * (15 + Math.random() * 7),
    });
  };

  return (
    <div className="space-y-3">
      {!hideControls && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
              <Target className="h-3.5 w-3.5 text-sky-400" />
              {hasValidCall ? (
                <>
                  Called Target: <strong className="text-sky-300">#{calledNumber}</strong>{' '}
                  <span className="text-zinc-500">
                    ({spec.min}–{spec.max})
                  </span>
                </>
              ) : (
                `Pick Your Called Number (${spec.min}–${spec.max}) to Unlock the Dice`
              )}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                spec.count <= 2
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                  : spec.count === 3
                    ? 'border-orange-500/50 bg-orange-500/15 text-orange-200'
                    : 'border-rose-500/55 bg-rose-500/15 text-rose-200'
              }`}
              title="More dice widen the number range, making an Exact Call harder"
            >
              <Gauge className="h-3 w-3" />
              {spec.difficultyLabel} · {diceLabel}
            </span>
          </div>

          <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
            {rangeNums.map((n) => (
              <button
                key={n}
                type="button"
                disabled={locked}
                onClick={() => onSelectCalledNumber(n)}
                className={`h-7 min-w-[28px] rounded border font-mono text-[11px] font-bold transition disabled:opacity-40 ${
                  calledNumber === n
                    ? 'scale-105 border-sky-400 bg-sky-500 text-zinc-950 shadow-sm'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-sky-500/50'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </>
      )}

      {playback || hasValidCall ? (
        <DiceTrayCanvas
          mode={playback ? 'playback' : 'aim'}
          sides={6}
          diceCount={spec.count}
          sweetSpot={sweetSpot}
          accentColor={accentColor}
          soundEnabled={soundEnabled}
          playback={playback}
          onThrow={onThrow}
          onSettled={onSettled}
        />
      ) : (
        <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-sky-500/35 bg-zinc-950/60 p-5 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-sky-500/35 bg-sky-500/10 text-sky-300">
            <Lock className="h-4 w-4" />
          </div>
          <div className="text-xs font-semibold text-zinc-100">
            Choose a Called Number Above to Unlock the 3D Dice
          </div>
          <p className="max-w-md text-[11px] leading-relaxed text-zinc-400">
            Roll closer to your Called Number for a better result ({diceLabel} ·{' '}
            <strong className="text-amber-200">{spec.difficultyLabel}</strong>). Exact Call +
            landing inside the glowing ring scores a <strong className="text-emerald-300">Critical</strong>!
          </p>
        </div>
      )}

      {!hideControls && !playback && hasValidCall && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-zinc-400">{hintText}</span>
          <button
            type="button"
            disabled={locked}
            onClick={fireQuickToss}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
          >
            <Dices className="h-3.5 w-3.5 text-amber-400" />
            Roll {diceLabel} (Call #{calledNumber})
          </button>
        </div>
      )}
    </div>
  );
}
