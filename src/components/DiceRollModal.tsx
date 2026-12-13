import { useEffect, useMemo, useRef, useState } from 'react';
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
const TRAY_H = 260;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  vertexCount: number
) {
  ctx.beginPath();
  for (let i = 0; i < vertexCount; i += 1) {
    const a = (i / vertexCount) * Math.PI * 2 - Math.PI / 2;
    const px = cx + Math.cos(a) * radius;
    const py = cy + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawD6Pips(ctx: CanvasRenderingContext2D, face: number, r: number, pipColor: string) {
  const offset = r * 0.44;
  const pipR = Math.max(2.6, r * 0.145);
  const coords: Record<number, [number, number][]> = {
    1: [[0, 0]],
    2: [
      [-offset, -offset],
      [offset, offset],
    ],
    3: [
      [-offset, -offset],
      [0, 0],
      [offset, offset],
    ],
    4: [
      [-offset, -offset],
      [offset, -offset],
      [-offset, offset],
      [offset, offset],
    ],
    5: [
      [-offset, -offset],
      [offset, -offset],
      [0, 0],
      [-offset, offset],
      [offset, offset],
    ],
    6: [
      [-offset, -offset],
      [offset, -offset],
      [-offset, 0],
      [offset, 0],
      [-offset, offset],
      [offset, offset],
    ],
  };

  ctx.fillStyle = pipColor;
  for (const [px, py] of coords[face] || coords[1]) {
    ctx.beginPath();
    ctx.arc(px, py, pipR, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFeltTray(ctx: CanvasRenderingContext2D, width: number, height: number) {
  // Deep tabletop felt gradient
  const felt = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    18,
    width * 0.5,
    height * 0.5,
    width * 0.65
  );
  felt.addColorStop(0, '#132a24');
  felt.addColorStop(0.7, '#0d1e1a');
  felt.addColorStop(1, '#081210');
  ctx.fillStyle = felt;
  ctx.fillRect(0, 0, width, height);

  // Subtle brass inner rail border
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.28)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 10, 10, width - 20, height - 20, 14);
  ctx.stroke();

  // Faint tabletop center ring watermark
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(width * 0.5, height * 0.5, Math.min(width, height) * 0.28, 0, Math.PI * 2);
  ctx.stroke();
}

function drawDieBody(
  ctx: CanvasRenderingContext2D,
  die: DieBody,
  accentColor: string,
  highlightSettled: boolean
) {
  const liftScale = 1 + (die.z / 220) * 0.34;
  const r = die.radius * liftScale;
  const shadowOffsetX = 4 + die.z * 0.16;
  const shadowOffsetY = 6 + die.z * 0.22;

  // Ground shadow
  ctx.save();
  ctx.translate(die.x + shadowOffsetX, die.y + shadowOffsetY);
  ctx.rotate(die.angle);
  ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.16, 0.44 - die.z * 0.002)})`;
  if (die.sides === 6) {
    drawRoundedRect(ctx, -die.radius, -die.radius, die.radius * 2, die.radius * 2, die.radius * 0.28);
  } else {
    const verts = die.sides === 20 ? 6 : die.sides === 12 ? 5 : 8;
    drawPolygon(ctx, 0, 0, die.radius * 1.06, verts);
  }
  ctx.fill();
  ctx.restore();

  // Die body
  ctx.save();
  ctx.translate(die.x, die.y - die.z * 0.42);
  ctx.rotate(die.settled ? die.angle * 0.18 : die.angle);

  const grad = ctx.createLinearGradient(-r, -r, r, r);
  if (highlightSettled) {
    grad.addColorStop(0, '#fffbeb');
    grad.addColorStop(0.5, '#fde68a');
    grad.addColorStop(1, '#f59e0b');
  } else {
    grad.addColorStop(0, '#27272a');
    grad.addColorStop(0.55, '#18181b');
    grad.addColorStop(1, '#09090b');
  }

  ctx.fillStyle = grad;
  ctx.strokeStyle = highlightSettled ? '#fef3c7' : accentColor;
  ctx.lineWidth = highlightSettled ? 2.6 : 2.2;

  if (die.sides === 6) {
    drawRoundedRect(ctx, -r, -r, r * 2, r * 2, r * 0.26);
    ctx.fill();
    ctx.stroke();

    // Inner bevel shine
    ctx.strokeStyle = highlightSettled ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, -r * 0.82, -r * 0.82, r * 1.64, r * 1.64, r * 0.18);
    ctx.stroke();

    drawD6Pips(ctx, die.displayFace, r, highlightSettled ? '#18181b' : '#fafafa');
  } else {
    const verts = die.sides === 20 ? 6 : die.sides === 12 ? 5 : 8;
    drawPolygon(ctx, 0, 0, r * 1.08, verts);
    ctx.fill();
    ctx.stroke();

    // Inner facet ring
    ctx.strokeStyle = highlightSettled ? 'rgba(24,24,27,0.22)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.2;
    drawPolygon(ctx, 0, 0, r * 0.72, verts);
    ctx.stroke();

    ctx.fillStyle = highlightSettled ? '#18181b' : '#fafafa';
    ctx.font = `800 ${Math.round(r * 0.88)}px ui-monospace, SFMono-Regular, monospace`;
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

  const [diceId, setDiceId] = useState<DicePresetId>('2d6');
  const [calledNumber, setCalledNumber] = useState<number>(7);
  const [settled, setSettled] = useState(false);

  // Drag-to-throw pointer state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    vx: number;
    vy: number;
  } | null>(null);
  const [dragVisual, setDragVisual] = useState<{
    sx: number;
    sy: number;
    cx: number;
    cy: number;
    power: number;
  } | null>(null);

  const isPlayback = Boolean(activeDiceEvent);
  const isThrower = Boolean(pendingLocalRoll && !activeDiceEvent);
  const open = isPlayback || isThrower;

  // Sync dice preset & default middle call whenever thrower tray opens
  useEffect(() => {
    if (!pendingLocalRoll) return;
    const spec = getDiceSpec(pendingLocalRoll.diceId);
    setDiceId(spec.id);
    setCalledNumber(Math.round((spec.min + spec.max) / 2));
    setDragVisual(null);
    dragRef.current = null;
  }, [pendingLocalRoll]);

  const activeSpec = useMemo(
    () => getDiceSpec(activeDiceEvent?.diceId || diceId),
    [activeDiceEvent?.diceId, diceId]
  );

  // Clamp calledNumber if player switches dice preset inside the tray
  const handleSelectDicePreset = (nextId: DicePresetId) => {
    const spec = getDiceSpec(nextId);
    setDiceId(spec.id);
    setCalledNumber((prev) =>
      prev < spec.min || prev > spec.max ? Math.round((spec.min + spec.max) / 2) : prev
    );
  };

  // Draw static ready-to-throw canvas in Thrower Mode
  useEffect(() => {
    if (!isThrower || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = TRAY_W * dpr;
    canvas.height = TRAY_H * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    drawFeltTray(ctx, TRAY_W, TRAY_H);

    // Draw ready dice waiting on the felt
    const spec = getDiceSpec(diceId);
    const r = spec.count === 1 ? 35 : 30;
    const cx = dragVisual ? dragVisual.cx : TRAY_W * 0.24;
    const cy = dragVisual ? dragVisual.cy : TRAY_H * 0.56;

    for (let i = 0; i < spec.count; i += 1) {
      const ox = spec.count > 1 ? (i === 0 ? -r * 1.15 : r * 1.15) : 0;
      const previewDie: DieBody = {
        id: i,
        x: Math.max(r + 18, Math.min(TRAY_W - r - 18, cx + ox)),
        y: Math.max(r + 18, Math.min(TRAY_H - r - 18, cy + (i === 0 ? -6 : 6))),
        z: dragVisual ? 18 : 2,
        vx: 0,
        vy: 0,
        vz: 0,
        angle: i === 0 ? -0.14 : 0.18,
        omega: 0,
        radius: r,
        sides: spec.sides,
        displayFace: Math.min(spec.sides, Math.max(1, Math.round(calledNumber / spec.count))),
        targetFace: 1,
        settled: false,
        lastTumbleAt: 0,
      };
      drawDieBody(ctx, previewDie, '#f59e0b', false);
    }

    // Draw aim trajectory vector while dragging
    if (dragVisual) {
      const dx = dragVisual.cx - dragVisual.sx;
      const dy = dragVisual.cy - dragVisual.sy;
      const dist = Math.hypot(dx, dy);
      if (dist > 10) {
        const endX = Math.max(20, Math.min(TRAY_W - 20, dragVisual.cx + dx * 0.9));
        const endY = Math.max(20, Math.min(TRAY_H - 20, dragVisual.cy + dy * 0.9));

        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(dragVisual.cx, dragVisual.cy);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Arrowhead
        const ang = Math.atan2(endY - dragVisual.cy, endX - dragVisual.cx);
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(endX, endY);
        ctx.lineTo(endX - Math.cos(ang - 0.45) * 12, endY - Math.sin(ang - 0.45) * 12);
        ctx.lineTo(endX - Math.cos(ang + 0.45) * 12, endY - Math.sin(ang + 0.45) * 12);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Drag & flick across the felt to throw your dice', TRAY_W * 0.55, TRAY_H * 0.84);
    }

    ctx.restore();
  }, [isThrower, diceId, calledNumber, dragVisual]);

  // Run 60fps deterministic Canvas physics loop in Playback Mode (for ALL players!)
  useEffect(() => {
    if (!activeDiceEvent || !canvasRef.current) return;
    setSettled(false);

    const canvas = canvasRef.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = TRAY_W * dpr;
    canvas.height = TRAY_H * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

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
    let dismissTimer: number | null = null;
    let lastTs = performance.now();
    let lastSoundAt = 0;

    const renderFrame = (ts: number) => {
      const dtSec = Math.min(0.032, Math.max(0.004, (ts - lastTs) / 1000));
      lastTs = ts;

      const step = stepDiceSimulation(sim, dtSec, activeDiceEvent.seed);
      if (step.impacts > 0 && ts - lastSoundAt > 50) {
        lastSoundAt = ts;
        playDiceBounceSound(Math.min(1, 0.4 + step.impacts * 0.25), soundEnabled);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      drawFeltTray(ctx, TRAY_W, TRAY_H);
      // Draw higher dice last for accurate Z overlap
      const ordered = [...sim.dice].sort((a, b) => a.z - b.z);
      for (const die of ordered) {
        drawDieBody(ctx, die, activeDiceEvent.actorColor || '#f59e0b', sim.settled);
      }
      ctx.restore();

      if (step.justSettled) {
        setSettled(true);
        const band = activeDiceEvent.roll.band;
        playSoundEffect(
          band === 'crit' ? 'dice_crit' : band === 'miss' ? 'dice_miss' : 'dice_hit',
          soundEnabled
        );
        dismissTimer = window.setTimeout(() => {
          clearActiveDiceEvent();
        }, 3000);
        return;
      }

      if (!sim.settled) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (dismissTimer !== null) window.clearTimeout(dismissTimer);
    };
  }, [activeDiceEvent, soundEnabled, clearActiveDiceEvent]);

  if (!open) return null;

  const fireThrow = (vector: DiceThrowVector) => {
    if (!pendingLocalRoll) return;
    submitEntry(pendingLocalRoll.kind, pendingLocalRoll.content, {
      forceRoll: pendingLocalRoll.forceRoll,
      diceId,
      calledNumber,
      throwVector: vector,
      usedItemId: pendingLocalRoll.usedItemId,
      usedAbilityId: pendingLocalRoll.usedAbilityId,
      targetLabel: pendingLocalRoll.targetLabel,
      targetAccountId: pendingLocalRoll.targetAccountId,
    });
    closeRollTray();
  };

  const getCanvasPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * TRAY_W,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * TRAY_H,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isThrower) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pos = getCanvasPos(e);
    dragRef.current = {
      active: true,
      startX: pos.x,
      startY: pos.y,
      curX: pos.x,
      curY: pos.y,
      lastX: pos.x,
      lastY: pos.y,
      lastTime: performance.now(),
      vx: 0,
      vy: 0,
    };
    setDragVisual({ sx: pos.x, sy: pos.y, cx: pos.x, cy: pos.y, power: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || !d.active || !isThrower) return;
    const pos = getCanvasPos(e);
    const now = performance.now();
    const dt = Math.max(0.008, (now - d.lastTime) / 1000);
    const instVx = (pos.x - d.lastX) / dt;
    const instVy = (pos.y - d.lastY) / dt;
    d.vx = d.vx * 0.45 + instVx * 0.55;
    d.vy = d.vy * 0.45 + instVy * 0.55;
    d.lastX = pos.x;
    d.lastY = pos.y;
    d.curX = pos.x;
    d.curY = pos.y;
    d.lastTime = now;

    const power = Math.min(100, Math.round((Math.hypot(pos.x - d.startX, pos.y - d.startY) / 180) * 100));
    setDragVisual({ sx: d.startX, sy: d.startY, cx: pos.x, cy: pos.y, power });
  };

  const handlePointerUp = () => {
    const d = dragRef.current;
    if (!d || !d.active || !isThrower) return;
    dragRef.current = null;
    setDragVisual(null);

    const dx = d.curX - d.startX;
    const dy = d.curY - d.startY;
    // Blend release flick velocity with drag displacement so both quick flicks and slow drags throw cleanly
    const normVx = (d.vx * 0.55 + dx * 3.8) / TRAY_W;
    const normVy = (d.vy * 0.55 + dy * 3.8) / TRAY_H;
    const mag = Math.hypot(normVx, normVy);

    const vector: DiceThrowVector =
      mag > 0.35
        ? {
            startX: Math.max(0.1, Math.min(0.9, d.curX / TRAY_W)),
            startY: Math.max(0.12, Math.min(0.88, d.curY / TRAY_H)),
            vx: Math.max(-2.6, Math.min(2.6, normVx)),
            vy: Math.max(-2.6, Math.min(2.6, normVy)),
            spin: (normVx >= 0 ? 1 : -1) * Math.min(26, 10 + mag * 7),
          }
        : {
            startX: 0.2,
            startY: 0.72,
            vx: 1.55 + Math.random() * 0.5,
            vy: -1.1 - Math.random() * 0.45,
            spin: 17,
          };

    fireThrow(vector);
  };

  const numberRange = Array.from(
    { length: activeSpec.max - activeSpec.min + 1 },
    (_, i) => activeSpec.min + i
  );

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
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="cb-animate-modal w-full max-w-xl overflow-hidden rounded-2xl border border-amber-500/35 bg-zinc-950 shadow-2xl">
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
                  {activeDiceEvent.actorName} is rolling{' '}
                  <span className="font-mono text-amber-300">{activeDiceEvent.diceId}</span>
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
                Call Your Number &amp; Throw the Dice
              </h2>
              <p className="text-[11px] text-zinc-400">
                {pendingLocalRoll?.category || 'Risky Check'} — live throw broadcasts to every
                player at the table.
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

        <div className="space-y-3.5 p-4">
          {/* Action being attempted */}
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 px-3.5 py-2 text-xs italic text-zinc-200">
            &ldquo;{isPlayback ? activeDiceEvent?.actionContent : pendingLocalRoll?.content}&rdquo;
          </div>

          {/* Thrower Controls: Dice Preset + Number Range Picker */}
          {isThrower && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                  <Target className="h-3.5 w-3.5 text-sky-400" />
                  1. Pick Your Called Number ({activeSpec.min}–{activeSpec.max})
                </span>
                <div className="inline-flex flex-wrap gap-1">
                  {(Object.keys(DICE_PRESETS) as DicePresetId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectDicePreset(id)}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition ${
                        diceId === id
                          ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {id}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {numberRange.map((num) => {
                  const picked = calledNumber === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setCalledNumber(num)}
                      className={`flex h-8 min-w-[34px] items-center justify-center rounded-lg border font-mono text-xs font-bold transition ${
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

              <p className="text-[11px] text-zinc-400">
                <strong className="text-violet-300">Exact Call</strong> upgrades to a{' '}
                <strong>Critical Call!</strong> ·{' '}
                <strong className="text-sky-300">Off by ±1</strong> softens a Miss into a Mixed
                Success. Roll is decided fairly by the Host&apos;s crypto RNG.
              </p>
            </div>
          )}

          {/* Physics Felt Canvas */}
          <div className="relative overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950 shadow-inner">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`block aspect-[540/260] w-full touch-none ${
                isThrower ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
              }`}
            />
            {isThrower && dragVisual && dragVisual.power > 0 && (
              <div className="pointer-events-none absolute top-2.5 right-2.5 rounded-md border border-amber-400/40 bg-zinc-950/85 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                Throw Power: {dragVisual.power}%
              </div>
            )}
          </div>

          {/* Thrower Footer */}
          {isThrower && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={closeRollTray}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancel (Edit Action)
              </button>
              <button
                type="button"
                onClick={() =>
                  fireThrow({
                    startX: 0.18 + Math.random() * 0.14,
                    startY: 0.65 + Math.random() * 0.18,
                    vx: 1.55 + Math.random() * 0.65,
                    vy: -1.1 - Math.random() * 0.55,
                    spin: (Math.random() > 0.5 ? 1 : -1) * (15 + Math.random() * 8),
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow-sm transition hover:bg-amber-400"
              >
                <Hand className="h-3.5 w-3.5" />
                Quick Toss {diceId} (Called #{calledNumber})
              </button>
            </div>
          )}

          {/* Playback Outcome Reveal Banner (Crystal Clear Result!) */}
          {isPlayback && roll && (
            <div
              className={`rounded-xl border px-4 py-3 transition-all duration-300 ${
                settled
                  ? `${bandPalette} cb-animate-card`
                  : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'
              }`}
            >
              {settled ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-base font-extrabold tracking-tight">
                        {roll.band === 'crit' && <Sparkles className="h-4 w-4 text-violet-300" />}
                        {roll.label.toUpperCase()}
                      </span>
                      <span className="rounded-md bg-black/35 px-2 py-0.5 font-mono text-sm font-bold">
                        {roll.dice.length > 1
                          ? `${roll.dice.join(' + ')} = ${roll.total}`
                          : `Rolled ${roll.total}`}
                      </span>
                    </div>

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
                  <p className="text-xs leading-relaxed opacity-90">{roll.explanation}</p>
                </div>
              ) : (
                <div className="flex items-center justify-between text-xs">
                  <span>Dice tumbling across the table...</span>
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
