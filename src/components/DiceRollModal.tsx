import { useEffect, useRef, useState } from 'react';
import { Dices, Hand, Sparkles, Target, X } from 'lucide-react';
import { playDiceBounceSound, playSoundEffect } from '../services/audio/sfx';
import {
  createDiceSimulation,
  stepDiceSimulation,
  type DieBody,
  type DiceSimState,
} from '../services/rpg/dicePhysics';
import { DICE_PRESETS, getDiceSpec } from '../services/rpg/mechanics';
import { useRpgStore } from '../store/useRpgStore';
import type { DicePresetId, DiceThrowVector } from '../types/rpg';
import { AvatarBadge } from './AvatarBadge';

const TRAY_W = 540;
const TRAY_H = 290;

const PIP_LAYOUTS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-0.5, -0.5],
    [0.5, 0.5],
  ],
  3: [
    [-0.52, -0.52],
    [0, 0],
    [0.52, 0.52],
  ],
  4: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
  ],
  5: [
    [-0.52, -0.52],
    [0.52, -0.52],
    [0, 0],
    [-0.52, 0.52],
    [0.52, 0.52],
  ],
  6: [
    [-0.5, -0.56],
    [0.5, -0.56],
    [-0.5, 0],
    [0.5, 0],
    [-0.5, 0.56],
    [0.5, 0.56],
  ],
};

function drawFeltTable(ctx: CanvasRenderingContext2D, w: number, h: number) {
  // Outer dark walnut rim
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, w, h);

  // Inner felt gradient
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, w * 0.65);
  grad.addColorStop(0, '#13312a');
  grad.addColorStop(0.7, '#0d221e');
  grad.addColorStop(1, '#081513');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(10, 10, w - 20, h - 20, 14);
  ctx.fill();

  // Inner brass rail trim
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.32)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(12, 12, w - 24, h - 24, 12);
  ctx.stroke();

  // Subtle center compass ring
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.08)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 56, 0, Math.PI * 2);
  ctx.stroke();
}

function drawPolygonPath(
  ctx: CanvasRenderingContext2D,
  sides: number,
  radius: number
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const a = (i * Math.PI * 2) / sides - Math.PI / 2;
    const px = Math.cos(a) * radius;
    const py = Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawDieBody(
  ctx: CanvasRenderingContext2D,
  die: DieBody,
  accentColor: string,
  highlightCrit: boolean
) {
  const liftScale = 1 + Math.min(0.32, die.z / 210);
  const r = die.radius * liftScale;
  const shadowOffsetX = 6 + die.z * 0.28;
  const shadowOffsetY = 9 + die.z * 0.34;

  // Cast shadow on felt
  ctx.save();
  ctx.translate(die.x + shadowOffsetX, die.y + shadowOffsetY);
  ctx.rotate(die.angle);
  ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.18, 0.48 - die.z / 320)})`;
  if (die.sides === 6) {
    ctx.beginPath();
    ctx.roundRect(-r * 0.94, -r * 0.94, r * 1.88, r * 1.88, r * 0.28);
    ctx.fill();
  } else {
    drawPolygonPath(ctx, die.sides === 20 ? 6 : die.sides === 12 ? 5 : 4, r * 1.04);
    ctx.fill();
  }
  ctx.restore();

  // Die body
  ctx.save();
  ctx.translate(die.x, die.y - die.z * 0.38);
  ctx.rotate(die.angle);

  const faceGrad = ctx.createLinearGradient(-r, -r, r, r);
  if (highlightCrit && die.settled) {
    faceGrad.addColorStop(0, '#fef3c7');
    faceGrad.addColorStop(0.55, '#fbbf24');
    faceGrad.addColorStop(1, '#d97706');
  } else {
    faceGrad.addColorStop(0, '#fafafa');
    faceGrad.addColorStop(0.65, '#e4e4e7');
    faceGrad.addColorStop(1, '#a1a1aa');
  }

  if (die.sides === 6) {
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.roundRect(-r, -r, r * 2, r * 2, r * 0.28);
    ctx.fill();

    ctx.strokeStyle = highlightCrit && die.settled ? '#fde68a' : accentColor;
    ctx.lineWidth = die.settled ? 2.5 : 1.6;
    ctx.stroke();

    // Inner bevel shine
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-r * 0.84, -r * 0.84, r * 1.68, r * 1.68, r * 0.2);
    ctx.stroke();

    // Crisp pips
    const pips = PIP_LAYOUTS[die.displayFace] || PIP_LAYOUTS[1];
    ctx.fillStyle = '#09090b';
    const pipR = r * 0.16;
    for (const [px, py] of pips) {
      ctx.beginPath();
      ctx.arc(px * r, py * r, pipR, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Polyhedral die (d10 diamond / d12 pentagon / d20 faceted hexagon)
    const polySides = die.sides === 20 ? 6 : die.sides === 12 ? 5 : 4;
    ctx.fillStyle = faceGrad;
    drawPolygonPath(ctx, polySides, r * 1.12);
    ctx.fill();

    ctx.strokeStyle = highlightCrit && die.settled ? '#fde68a' : accentColor;
    ctx.lineWidth = die.settled ? 2.6 : 1.8;
    ctx.stroke();

    // Inner facet lines for tabletop d20/d12/d10 depth
    ctx.strokeStyle = 'rgba(24, 24, 27, 0.22)';
    ctx.lineWidth = 1.2;
    drawPolygonPath(ctx, polySides, r * 0.72);
    ctx.stroke();

    // Crisp upright number inside die
    ctx.fillStyle = '#09090b';
    ctx.font = `800 ${Math.round(r * 0.82)}px ui-monospace, SFMono-Regular, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(die.displayFace), 0, 1);
  }

  ctx.restore();
}

export function DiceRollModal() {
  const pendingLocalRoll = useRpgStore((s) => s.pendingLocalRoll);
  const activeDiceEvent = useRpgStore((s) => s.activeDiceEvent);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const closeRollTray = useRpgStore((s) => s.closeRollTray);
  const clearActiveDiceEvent = useRpgStore((s) => s.clearActiveDiceEvent);

  const [selectedDiceId, setSelectedDiceId] = useState<DicePresetId>('2d6');
  const [calledNumber, setCalledNumber] = useState<number>(7);
  const [settledEventId, setSettledEventId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    startedAt: number;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync defaults whenever the thrower opens the tray
  useEffect(() => {
    if (!pendingLocalRoll) return;
    const spec = getDiceSpec(pendingLocalRoll.diceId);
    setSelectedDiceId(spec.id);
    setCalledNumber(Math.round((spec.min + spec.max) / 2));
    setDragState(null);
  }, [pendingLocalRoll]);

  // Clamp calledNumber if user changes dice type inside the tray
  useEffect(() => {
    const spec = getDiceSpec(selectedDiceId);
    setCalledNumber((prev) =>
      prev < spec.min || prev > spec.max ? Math.round((spec.min + spec.max) / 2) : prev
    );
  }, [selectedDiceId]);

  // Draw idle interactive throw tray (with live drag/flick aim vector)
  useEffect(() => {
    if (!pendingLocalRoll || activeDiceEvent) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const spec = getDiceSpec(selectedDiceId);
    drawFeltTable(ctx, TRAY_W, TRAY_H);

    // Draw resting preview dice ready to be picked up & thrown
    const previewOriginX = dragState ? dragState.curX : TRAY_W * 0.5;
    const previewOriginY = dragState ? dragState.curY : TRAY_H * 0.62;
    const r = spec.count === 1 ? 36 : 31;

    for (let i = 0; i < spec.count; i += 1) {
      const offsetX = spec.count > 1 ? (i === 0 ? -r * 1.25 : r * 1.25) : 0;
      const mockDie: DieBody = {
        id: i,
        x: Math.max(r + 18, Math.min(TRAY_W - r - 18, previewOriginX + offsetX)),
        y: Math.max(r + 18, Math.min(TRAY_H - r - 18, previewOriginY)),
        z: dragState ? 26 : 0,
        vx: 0,
        vy: 0,
        vz: 0,
        angle: i === 0 ? -0.18 : 0.22,
        omega: 0,
        radius: r,
        sides: spec.sides,
        displayFace: spec.sides === 6 ? (i === 0 ? 5 : 3) : spec.max,
        targetFace: spec.max,
        settled: false,
        lastTumbleAt: 0,
      };
      drawDieBody(ctx, mockDie, '#f59e0b', false);
    }

    // Draw flick/slingshot direction vector while dragging
    if (dragState) {
      const dx = dragState.curX - dragState.startX;
      const dy = dragState.curY - dragState.startY;
      const dist = Math.hypot(dx, dy);
      if (dist > 8) {
        const endX = Math.max(20, Math.min(TRAY_W - 20, dragState.curX + dx * 0.7));
        const endY = Math.max(20, Math.min(TRAY_H - 20, dragState.curY + dy * 0.7));
        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(dragState.startX, dragState.startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        // Arrowhead
        const ang = Math.atan2(endY - dragState.startY, endX - dragState.startX);
        ctx.setLineDash([]);
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(endX, endY);
        ctx.lineTo(endX - 13 * Math.cos(ang - 0.45), endY - 13 * Math.sin(ang - 0.45));
        ctx.lineTo(endX - 13 * Math.cos(ang + 0.45), endY - 13 * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }, [pendingLocalRoll, activeDiceEvent, selectedDiceId, dragState]);

  // Run 60fps deterministic physics replay for ALL players when activeDiceEvent arrives!
  useEffect(() => {
    if (!activeDiceEvent) {
      setSettledEventId(null);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setSettledEventId(null);
    const spec = getDiceSpec(activeDiceEvent.diceId);
    const sim: DiceSimState = createDiceSimulation({
      width: TRAY_W,
      height: TRAY_H,
      sides: spec.sides,
      targetFaces: activeDiceEvent.roll.dice,
      seed: activeDiceEvent.seed,
      throwVector: activeDiceEvent.throwVector,
    });

    let rafId = 0;
    let lastFrame = performance.now();
    let lastSoundAt = 0;
    let autoDismissTimer: number | null = null;
    const isCrit = activeDiceEvent.roll.band === 'crit';

    const renderFrame = (now: number) => {
      const dtSec = (now - lastFrame) / 1000;
      lastFrame = now;

      const step = stepDiceSimulation(sim, dtSec, activeDiceEvent.seed);
      if (step.impacts > 0 && now - lastSoundAt > 55) {
        lastSoundAt = now;
        playDiceBounceSound(Math.min(1, 0.35 + step.impacts * 0.25), soundEnabled);
      }

      drawFeltTable(ctx, TRAY_W, TRAY_H);
      // Draw higher-z dice on top
      const sorted = [...sim.dice].sort((a, b) => a.z - b.z);
      for (const die of sorted) {
        drawDieBody(ctx, die, activeDiceEvent.actorColor || '#f59e0b', isCrit);
      }

      if (step.justSettled) {
        setSettledEventId(activeDiceEvent.rollId);
        const sfx =
          activeDiceEvent.roll.band === 'crit'
            ? 'dice_crit'
            : activeDiceEvent.roll.band === 'miss'
              ? 'dice_miss'
              : 'dice_hit';
        playSoundEffect(sfx, soundEnabled);

        autoDismissTimer = window.setTimeout(() => {
          clearActiveDiceEvent();
        }, 3200);
        return;
      }

      if (!sim.settled) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (autoDismissTimer !== null) {
        window.clearTimeout(autoDismissTimer);
      }
    };
  }, [activeDiceEvent, soundEnabled, clearActiveDiceEvent]);

  if (!pendingLocalRoll && !activeDiceEvent) return null;

  const isReplayMode = Boolean(activeDiceEvent);
  const spec = getDiceSpec(activeDiceEvent ? activeDiceEvent.diceId : selectedDiceId);
  const rangeValues = Array.from({ length: spec.max - spec.min + 1 }, (_, i) => spec.min + i);

  const commitThrow = (vector: DiceThrowVector) => {
    if (!pendingLocalRoll) return;
    submitEntry(pendingLocalRoll.kind, pendingLocalRoll.content, {
      forceRoll: pendingLocalRoll.forceRoll,
      diceId: selectedDiceId,
      calledNumber,
      throwVector: vector,
    });
    closeRollTray();
  };

  const getCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: TRAY_W / 2, y: TRAY_H / 2 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * TRAY_W,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * TRAY_H,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isReplayMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e.clientX, e.clientY);
    setDragState({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y, startedAt: performance.now() });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragState || isReplayMode) return;
    const pt = getCanvasPoint(e.clientX, e.clientY);
    setDragState((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragState || isReplayMode) return;
    const pt = getCanvasPoint(e.clientX, e.clientY);
    const dtSec = Math.max(0.06, Math.min(0.6, (performance.now() - dragState.startedAt) / 1000));
    const dxNorm = (pt.x - dragState.startX) / TRAY_W;
    const dyNorm = (pt.y - dragState.startY) / TRAY_H;
    const vx = Math.max(-2.6, Math.min(2.6, (dxNorm / dtSec) * 0.9));
    const vy = Math.max(-2.6, Math.min(2.6, (dyNorm / dtSec) * 0.9));
    const spin = (dxNorm >= 0 ? 1 : -1) * (12 + Math.min(18, Math.hypot(vx, vy) * 6));

    setDragState(null);
    commitThrow({
      startX: Math.max(0.12, Math.min(0.88, pt.x / TRAY_W)),
      startY: Math.max(0.15, Math.min(0.85, pt.y / TRAY_H)),
      vx,
      vy,
      spin,
    });
  };

  const handleQuickThrow = () => {
    const angle = -Math.PI * (0.2 + Math.random() * 0.6);
    const speed = 1.65 + Math.random() * 0.75;
    commitThrow({
      startX: 0.2 + Math.random() * 0.6,
      startY: 0.78,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      spin: (Math.random() > 0.5 ? 1 : -1) * (14 + Math.random() * 10),
    });
  };

  const isSettled = Boolean(activeDiceEvent && settledEventId === activeDiceEvent.rollId);
  const roll = activeDiceEvent?.roll;

  const outcomePalette =
    roll?.band === 'crit'
      ? 'border-amber-400/70 bg-amber-500/20 text-amber-100'
      : roll?.band === 'hit'
        ? 'border-emerald-400/60 bg-emerald-950/70 text-emerald-100'
        : roll?.band === 'mixed'
          ? 'border-amber-500/50 bg-amber-950/60 text-amber-100'
          : 'border-rose-500/55 bg-rose-950/65 text-rose-100';

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="cb-animate-modal w-full max-w-xl overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/70 px-5 py-3.5">
          {isReplayMode && activeDiceEvent ? (
            <div className="flex min-w-0 items-center gap-2.5">
              <AvatarBadge
                name={activeDiceEvent.actorName}
                color={activeDiceEvent.actorColor}
                avatarDataUrl={activeDiceEvent.actorAvatarUrl}
                size="sm"
              />
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold text-zinc-100">
                  {activeDiceEvent.actorName} throws {activeDiceEvent.diceId} ·{' '}
                  <span className="text-amber-300">{activeDiceEvent.category}</span>
                </h2>
                <p className="truncate text-xs text-zinc-400">
                  &ldquo;{activeDiceEvent.actionContent}&rdquo;
                </p>
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-100">
                <Dices className="h-4 w-4 text-amber-400" />
                Roll Check · <span className="text-amber-300">{pendingLocalRoll?.category}</span>
              </h2>
              <p className="truncate text-xs text-zinc-400">
                &ldquo;{pendingLocalRoll?.content}&rdquo;
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => (isReplayMode ? clearActiveDiceEvent() : closeRollTray())}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close dice tray"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {/* Thrower Setup Controls: Dice Type & Call Your Number Range */}
          {!isReplayMode && pendingLocalRoll && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Target className="h-3.5 w-3.5 text-amber-400" />
                  1. Call Your Number ({spec.min}–{spec.max})
                </span>
                <select
                  value={selectedDiceId}
                  onChange={(e) => setSelectedDiceId(e.target.value as DicePresetId)}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-xs text-amber-200 focus:border-amber-500 focus:outline-none"
                  title="Choose dice for this check"
                >
                  {Object.values(DICE_PRESETS).map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {rangeValues.map((num) => {
                  const active = calledNumber === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setCalledNumber(num)}
                      className={`h-8 min-w-[34px] rounded-lg border px-2 font-mono text-xs font-bold transition ${
                        active
                          ? 'border-amber-400 bg-amber-500 text-zinc-950 shadow-xs'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-amber-500/50 hover:text-amber-200'
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>

              <p className="text-[11px] text-zinc-400">
                <strong className="text-amber-300">Exact match</strong> = Critical Call! ·{' '}
                <strong className="text-emerald-300">Off by &plusmn;1</strong> = Close Call (saves a
                Miss into Mixed Success). Host rolls fairly via crypto RNG.
              </p>
            </div>
          )}

          {/* Live Shared Call Pill during Replay */}
          {isReplayMode && activeDiceEvent && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-zinc-300">
                <Target className="h-3.5 w-3.5 text-amber-400" />
                Called Number:{' '}
                <strong className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-amber-200">
                  {activeDiceEvent.calledNumber}
                </strong>
              </span>
              <span className="font-mono text-[11px] text-zinc-400">
                {activeDiceEvent.diceId} · Range {spec.min}–{spec.max}
              </span>
            </div>
          )}

          {/* Physics Felt Dice Tray Canvas */}
          <div className="relative overflow-hidden rounded-2xl border border-zinc-800 shadow-inner">
            <canvas
              ref={canvasRef}
              width={TRAY_W}
              height={TRAY_H}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className={`block h-auto w-full touch-none select-none ${
                isReplayMode ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
              }`}
            />
            {!isReplayMode && !dragState && (
              <div className="pointer-events-none absolute right-0 bottom-3 left-0 flex justify-center">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-zinc-950/85 px-3 py-1 text-[11px] font-medium text-amber-200 backdrop-blur-xs">
                  <Hand className="h-3.5 w-3.5 text-amber-400" />
                  Drag &amp; flick anywhere on the felt to throw!
                </span>
              </div>
            )}
          </div>

          {/* Outcome Reveal Banner (after physics settle) */}
          {isReplayMode && isSettled && roll && (
            <div
              className={`cb-animate-card flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${outcomePalette}`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-base font-extrabold tracking-tight">
                    {roll.band === 'crit' && <Sparkles className="h-4 w-4 text-amber-300" />}
                    {roll.label.toUpperCase()}
                  </span>
                  <span className="rounded-md bg-black/35 px-2 py-0.5 font-mono text-xs font-bold">
                    {roll.dice.join(' + ')} = {roll.total}
                  </span>
                  {roll.callMatch === 'exact' && (
                    <span className="rounded-md bg-amber-400 px-2 py-0.5 font-mono text-[10px] font-bold text-zinc-950">
                      EXACT CALL!
                    </span>
                  )}
                  {roll.callMatch === 'close' && (
                    <span className="rounded-md bg-emerald-400/25 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-200">
                      CLOSE CALL (&plusmn;1)
                    </span>
                  )}
                </div>
                {roll.explanation && (
                  <p className="text-xs leading-snug opacity-90">{roll.explanation}</p>
                )}
              </div>

              <button
                type="button"
                onClick={clearActiveDiceEvent}
                className="shrink-0 rounded-lg bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
              >
                Continue
              </button>
            </div>
          )}

          {/* Footer Action Row for Thrower */}
          {!isReplayMode && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={closeRollTray}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleQuickThrow}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2 text-xs font-bold text-zinc-950 shadow-sm transition hover:bg-amber-400"
              >
                <Dices className="h-4 w-4" />
                Throw {selectedDiceId} (Call {calledNumber})
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
