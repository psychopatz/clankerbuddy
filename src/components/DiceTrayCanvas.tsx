import { useEffect, useRef, useState } from 'react';
import { playDiceBounceSound } from '../services/audio/sfx';
import {
  buildRotationMatrix,
  createDiceSimulation,
  D6_FACES,
  rotateVec3,
  stepDiceSimulation,
  type DieBody,
  type DiceSimState,
  type Vec3,
} from '../services/rpg/dicePhysics';
import type { DiceSweetSpot, DiceThrowVector } from '../types/rpg';

export const TRAY_W = 640;
export const TRAY_H = 360;

const LIGHT_DIR: Vec3 = (() => {
  const len = Math.hypot(-0.35, -0.45, 0.82);
  return { x: -0.35 / len, y: -0.45 / len, z: 0.82 / len };
})();

const PIP_COORDS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-0.46, -0.46],
    [0.46, 0.46],
  ],
  3: [
    [-0.48, -0.48],
    [0, 0],
    [0.48, 0.48],
  ],
  4: [
    [-0.46, -0.46],
    [0.46, -0.46],
    [-0.46, 0.46],
    [0.46, 0.46],
  ],
  5: [
    [-0.48, -0.48],
    [0.48, -0.48],
    [0, 0],
    [-0.48, 0.48],
    [0.48, 0.48],
  ],
  6: [
    [-0.46, -0.52],
    [0.46, -0.52],
    [-0.46, 0],
    [0.46, 0],
    [-0.46, 0.52],
    [0.46, 0.52],
  ],
};

function drawFeltTable(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sweetSpot: DiceSweetSpot,
  precisionHit: boolean,
  settled: boolean
) {
  // Rich dark walnut outer frame
  const woodGrad = ctx.createLinearGradient(0, 0, w, h);
  woodGrad.addColorStop(0, '#271a13');
  woodGrad.addColorStop(0.5, '#19110d');
  woodGrad.addColorStop(1, '#120c09');
  ctx.fillStyle = woodGrad;
  ctx.fillRect(0, 0, w, h);

  // Recessed emerald felt surface
  const felt = ctx.createRadialGradient(w * 0.5, h * 0.44, 24, w * 0.5, h * 0.5, w * 0.68);
  felt.addColorStop(0, '#16382f');
  felt.addColorStop(0.65, '#0e2620');
  felt.addColorStop(1, '#081613');
  ctx.fillStyle = felt;
  ctx.beginPath();
  ctx.roundRect(12, 12, w - 24, h - 24, 16);
  ctx.fill();

  // Inner rail shadow for tabletop depth
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.58)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(14, 14, w - 28, h - 28, 14);
  ctx.stroke();

  // Brass inlay trim
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(16, 16, w - 32, h - 32, 12);
  ctx.stroke();

  // Subtle felt table compass rings
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, 0, Math.PI * 2);
  ctx.stroke();

  // Dynamic Precision Sweet-Spot Ring (+1 Precision Toss)
  const sx = sweetSpot.x * w;
  const sy = sweetSpot.y * h;
  const sr = sweetSpot.radius * h;

  const ringFill = ctx.createRadialGradient(sx, sy, 4, sx, sy, sr);
  if (settled && precisionHit) {
    ringFill.addColorStop(0, 'rgba(52, 211, 153, 0.28)');
    ringFill.addColorStop(1, 'rgba(52, 211, 153, 0.03)');
  } else {
    ringFill.addColorStop(0, 'rgba(251, 191, 36, 0.14)');
    ringFill.addColorStop(1, 'rgba(251, 191, 36, 0.01)');
  }
  ctx.fillStyle = ringFill;
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.strokeStyle =
    settled && precisionHit ? 'rgba(52, 211, 153, 0.85)' : 'rgba(251, 191, 36, 0.48)';
  ctx.lineWidth = settled && precisionHit ? 2.4 : 1.6;
  ctx.setLineDash(settled && precisionHit ? [] : [6, 5]);
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner crosshair dot
  ctx.fillStyle = settled && precisionHit ? 'rgba(52, 211, 153, 0.8)' : 'rgba(251, 191, 36, 0.38)';
  ctx.beginPath();
  ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '700 10px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = settled && precisionHit ? '#6ee7b7' : 'rgba(253, 230, 138, 0.72)';
  ctx.fillText(settled && precisionHit ? '+1 PRECISION!' : 'SWEET SPOT +1', sx, sy + sr + 13);
  ctx.restore();
}

function projectPoint(
  local: Vec3,
  cx: number,
  cy: number,
  liftZ: number,
  halfSize: number
): { x: number; y: number; scale: number } {
  const fov = 420;
  const wz = local.z * halfSize + liftZ * 0.45;
  const scale = fov / Math.max(140, fov - wz);
  return {
    x: cx + local.x * halfSize * scale,
    y: cy - liftZ * 0.36 + local.y * halfSize * scale,
    scale,
  };
}

/** True 3D perspective-projected cube renderer with backface culling, directional shading & 3D pips. */
function draw3DCubeDie(
  ctx: CanvasRenderingContext2D,
  die: DieBody,
  accentColor: string,
  highlightCrit: boolean
) {
  const half = die.radius * 0.94;
  const rot = buildRotationMatrix(die.rx, die.ry, die.rz);

  // Soft height-responsive cast shadow on felt
  const shadowOffX = 8 + die.z * 0.24;
  const shadowOffY = 12 + die.z * 0.32;
  const shadowAlpha = Math.max(0.14, 0.48 - die.z * 0.0022);
  ctx.save();
  ctx.translate(die.x + shadowOffX, die.y + shadowOffY);
  ctx.rotate(die.rz);
  ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha})`;
  const sr = half * (1.06 + die.z * 0.0012);
  ctx.beginPath();
  ctx.roundRect(-sr, -sr, sr * 2, sr * 2, sr * 0.26);
  ctx.fill();
  ctx.restore();

  // Compute all visible faces sorted back-to-front by depth
  const visibleFaces = D6_FACES.map((f) => {
    const n = rotateVec3(rot, f.normal);
    const u = rotateVec3(rot, f.u);
    const v = rotateVec3(rot, f.v);
    return { meta: f, n, u, v };
  })
    .filter((item) => item.n.z > 0.02)
    .sort((a, b) => a.n.z - b.n.z);

  const isGold = highlightCrit && die.settled;

  for (const { meta, n, u, v } of visibleFaces) {
    // 4 face corners in 3D cube space
    const corners3D: Vec3[] = [
      { x: n.x - u.x - v.x, y: n.y - u.y - v.y, z: n.z - u.z - v.z },
      { x: n.x + u.x - v.x, y: n.y + u.y - v.y, z: n.z + u.z - v.z },
      { x: n.x + u.x + v.x, y: n.y + u.y + v.y, z: n.z + u.z + v.z },
      { x: n.x - u.x + v.x, y: n.y - u.y + v.y, z: n.z - u.z + v.z },
    ];
    const pts = corners3D.map((c) => projectPoint(c, die.x, die.y, die.z, half));

    // Directional Lambertian lighting
    const dot = Math.max(0, n.x * LIGHT_DIR.x + n.y * LIGHT_DIR.y + n.z * LIGHT_DIR.z);
    const light = 0.42 + dot * 0.58;

    let fillStyle: string;
    if (isGold) {
      const r = Math.round(252 * light);
      const g = Math.round(211 * light);
      const b = Math.round(77 * light);
      fillStyle = `rgb(${r}, ${g}, ${b})`;
    } else {
      // Warm ivory tabletop resin look with realistic darker shaded side faces
      const r = Math.round(248 * light);
      const g = Math.round(244 * light);
      const b = Math.round(234 * light);
      fillStyle = `rgb(${r}, ${g}, ${b})`;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();

    ctx.fillStyle = fillStyle;
    ctx.fill();

    // Subtle bevel edge stroke
    ctx.strokeStyle = isGold ? 'rgba(180, 83, 9, 0.8)' : 'rgba(24, 24, 27, 0.48)';
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Inner bevel highlight on top-lit face
    if (n.z > 0.65) {
      const inset = 0.86;
      const innerPts = corners3D.map((c) =>
        projectPoint(
          {
            x: n.x + (c.x - n.x) * inset,
            y: n.y + (c.y - n.y) * inset,
            z: n.z + (c.z - n.z) * inset,
          },
          die.x,
          die.y,
          die.z,
          half
        )
      );
      ctx.beginPath();
      ctx.moveTo(innerPts[0].x, innerPts[0].y);
      ctx.lineTo(innerPts[1].x, innerPts[1].y);
      ctx.lineTo(innerPts[2].x, innerPts[2].y);
      ctx.lineTo(innerPts[3].x, innerPts[3].y);
      ctx.closePath();
      ctx.strokeStyle = isGold ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Project pips directly on the 3D face plane so they tilt & foreshorten naturally!
    const pips = PIP_COORDS[meta.face] || PIP_COORDS[1];
    const pipBaseR = Math.max(2.3, half * 0.165);
    const pipColor =
      meta.face === 1 && !isGold
        ? '#dc2626' // classic crimson ace pip!
        : isGold
          ? '#451a03'
          : '#18181b';

    for (const [pu, pv] of pips) {
      const p3: Vec3 = {
        x: n.x + u.x * pu + v.x * pv,
        y: n.y + u.y * pu + v.y * pv,
        z: n.z + u.z * pu + v.z * pv,
      };
      const proj = projectPoint(p3, die.x, die.y, die.z, half);
      // Foreshorten ellipse along the projected face normal
      const rx = pipBaseR * proj.scale * Math.max(0.35, Math.hypot(u.x, u.y));
      const ry = pipBaseR * proj.scale * Math.max(0.35, Math.hypot(v.x, v.y));
      const tilt = Math.atan2(u.y, u.x);

      ctx.save();
      ctx.translate(proj.x, proj.y);
      ctx.rotate(tilt);
      ctx.fillStyle = pipColor;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      // Tiny specular highlight dot inside pip
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      ctx.ellipse(-rx * 0.25, -ry * 0.25, rx * 0.28, ry * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Subtle colored ring glow under settled die matching actor color
  if (die.settled) {
    ctx.save();
    ctx.strokeStyle = isGold ? '#fbbf24' : accentColor;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(die.x, die.y, half * 1.38, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/** True 3D faceted polyhedron renderer for d10 / d12 / d20 dice. */
function draw3DPolyDie(
  ctx: CanvasRenderingContext2D,
  die: DieBody,
  accentColor: string,
  highlightCrit: boolean
) {
  const verts = die.sides === 20 ? 6 : die.sides === 12 ? 5 : 8;
  const liftScale = 1 + Math.min(0.36, die.z / 210);
  const r = die.radius * 1.12 * liftScale;
  const tiltX = Math.sin(die.rx) * 0.26;
  const tiltY = Math.sin(die.ry) * 0.26;
  const isGold = highlightCrit && die.settled;

  // Cast shadow
  ctx.save();
  ctx.translate(die.x + 8 + die.z * 0.24, die.y + 12 + die.z * 0.32);
  ctx.rotate(die.rz);
  ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.14, 0.46 - die.z * 0.0022)})`;
  ctx.beginPath();
  for (let i = 0; i < verts; i += 1) {
    const a = (i / verts) * Math.PI * 2 - Math.PI / 2;
    const px = Math.cos(a) * die.radius * 1.12;
    const py = Math.sin(a) * die.radius * 1.12;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Outer silhouette + inner shifted top facet for genuine 3D bevel illusion
  ctx.save();
  ctx.translate(die.x, die.y - die.z * 0.38);
  ctx.rotate(die.settled ? die.rz * 0.16 : die.rz);

  const outer: [number, number][] = [];
  const inner: [number, number][] = [];
  const shiftX = die.settled ? 0 : tiltY * r * 0.65;
  const shiftY = die.settled ? 0 : tiltX * r * 0.65;

  for (let i = 0; i < verts; i += 1) {
    const a = (i / verts) * Math.PI * 2 - Math.PI / 2;
    outer.push([Math.cos(a) * r, Math.sin(a) * r]);
    inner.push([shiftX + Math.cos(a + 0.15) * r * 0.62, shiftY + Math.sin(a + 0.15) * r * 0.62]);
  }

  // Draw lit bevel side facets
  for (let i = 0; i < verts; i += 1) {
    const next = (i + 1) % verts;
    const midAngle = ((i + 0.5) / verts) * Math.PI * 2 - Math.PI / 2;
    const shade = 0.55 + Math.max(0, Math.cos(midAngle + 2.3)) * 0.45;
    ctx.beginPath();
    ctx.moveTo(outer[i][0], outer[i][1]);
    ctx.lineTo(outer[next][0], outer[next][1]);
    ctx.lineTo(inner[next][0], inner[next][1]);
    ctx.lineTo(inner[i][0], inner[i][1]);
    ctx.closePath();
    if (isGold) {
      ctx.fillStyle = `rgb(${Math.round(235 * shade)}, ${Math.round(170 * shade)}, ${Math.round(35 * shade)})`;
    } else {
      ctx.fillStyle = `rgb(${Math.round(52 * shade)}, ${Math.round(58 * shade)}, ${Math.round(74 * shade)})`;
    }
    ctx.fill();
    ctx.strokeStyle = isGold ? 'rgba(254, 243, 199, 0.65)' : 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Top primary facet
  const topGrad = ctx.createLinearGradient(-r * 0.6, -r * 0.6, r * 0.6, r * 0.6);
  if (isGold) {
    topGrad.addColorStop(0, '#fffbeb');
    topGrad.addColorStop(1, '#f59e0b');
  } else {
    topGrad.addColorStop(0, '#3f3f46');
    topGrad.addColorStop(1, '#18181b');
  }
  ctx.beginPath();
  inner.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = topGrad;
  ctx.fill();
  ctx.strokeStyle = isGold ? '#fef3c7' : accentColor;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Crisp face numeral
  ctx.fillStyle = isGold ? '#451a03' : '#fafafa';
  ctx.font = `800 ${Math.round(r * 0.56)}px ui-monospace, SFMono-Regular, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(die.displayFace), shiftX, shiftY + 1);
  ctx.restore();
}

export interface DiceTrayPlaybackSpec {
  id: string;
  sides: number;
  diceCount: number;
  targetFaces?: number[];
  seed: number;
  sweetSpot: DiceSweetSpot;
  throwVector: DiceThrowVector;
  accentColor?: string;
  highlightCrit?: boolean;
}

interface DiceTrayCanvasProps {
  mode: 'aim' | 'playback';
  sides: number;
  diceCount: number;
  sweetSpot: DiceSweetSpot;
  accentColor?: string;
  soundEnabled?: boolean;
  /** Optional label drawn subtly on the felt when idle in aim mode. */
  idleHint?: string;
  playback?: DiceTrayPlaybackSpec | null;
  onThrow?: (vector: DiceThrowVector) => void;
  onSettled?: (result: { faces: number[]; precisionHit: boolean }) => void;
  className?: string;
}

/**
 * Single unified 3D interactive physics dice tray used across BOTH in-game turns
 * and session character creation (zero split canvases).
 */
export function DiceTrayCanvas({
  mode,
  sides,
  diceCount,
  sweetSpot,
  accentColor = '#f59e0b',
  soundEnabled = true,
  idleHint = 'Grab & flick across the felt — land inside the Sweet Spot for +1 Precision!',
  playback = null,
  onThrow,
  onSettled,
  className = '',
}: DiceTrayCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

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

  // AIM MODE: draw live 3D resting/lifted dice + Sweet-Spot + aiming trajectory vector
  useEffect(() => {
    if (mode !== 'aim' || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = TRAY_W * dpr;
    canvas.height = TRAY_H * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    drawFeltTable(ctx, TRAY_W, TRAY_H, sweetSpot, false, false);

    const count = Math.max(1, Math.min(6, diceCount));
    const radiusFactor =
      count === 1 ? 0.125 : count === 2 ? 0.105 : count <= 4 ? 0.092 : 0.08;
    const r = Math.min(TRAY_W, TRAY_H) * radiusFactor;
    const cx = dragVisual ? dragVisual.cx : TRAY_W * 0.22;
    const cy = dragVisual ? dragVisual.cy : TRAY_H * 0.56;
    const cols = count <= 2 ? count : Math.ceil(count / 2);

    for (let i = 0; i < count; i += 1) {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const ox = (col - (cols - 1) / 2) * (r * 2.15);
      const oy = (row - (Math.ceil(count / cols) - 1) / 2) * (r * 2.1);

      const previewDie: DieBody = {
        id: i,
        x: Math.max(r + 22, Math.min(TRAY_W - r - 22, cx + ox)),
        y: Math.max(r + 22, Math.min(TRAY_H - r - 22, cy + oy)),
        z: dragVisual ? 28 : 4,
        vx: 0,
        vy: 0,
        vz: 0,
        // Tilted isometric 3D showcase angle so all 3 faces of the cube gleam!
        rx: 0.42 + (i % 2 === 0 ? -0.1 : 0.12) + (dragVisual ? 0.25 : 0),
        ry: -0.38 + (i % 3) * 0.16,
        rz: (i % 2 === 0 ? -0.22 : 0.24),
        wx: 0,
        wy: 0,
        wz: 0,
        angle: 0,
        omega: 0,
        radius: r,
        sides,
        bounces: 0,
        travelDist: 0,
        displayFace: sides === 6 ? ((i + 4) % 6) + 1 : sides,
        settled: false,
        lastTumbleAt: 0,
      };

      if (sides === 6) {
        draw3DCubeDie(ctx, previewDie, accentColor, false);
      } else {
        draw3DPolyDie(ctx, previewDie, accentColor, false);
      }
    }

    // Draw aiming trajectory vector while dragging
    if (dragVisual) {
      const dx = dragVisual.cx - dragVisual.sx;
      const dy = dragVisual.cy - dragVisual.sy;
      const dist = Math.hypot(dx, dy);
      if (dist > 10) {
        const endX = Math.max(24, Math.min(TRAY_W - 24, dragVisual.cx + dx * 0.95));
        const endY = Math.max(24, Math.min(TRAY_H - 24, dragVisual.cy + dy * 0.95));

        ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
        ctx.lineWidth = 3.2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(dragVisual.cx, dragVisual.cy);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        ctx.setLineDash([]);

        const ang = Math.atan2(endY - dragVisual.cy, endX - dragVisual.cx);
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(endX, endY);
        ctx.lineTo(endX - Math.cos(ang - 0.45) * 14, endY - Math.sin(ang - 0.45) * 14);
        ctx.lineTo(endX - Math.cos(ang + 0.45) * 14, endY - Math.sin(ang + 0.45) * 14);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
      ctx.font = '600 12.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(idleHint, TRAY_W * 0.5, TRAY_H - 26);
    }

    ctx.restore();
  }, [mode, sides, diceCount, sweetSpot, accentColor, idleHint, dragVisual]);

  // PLAYBACK MODE: run exact 60fps 3D deterministic physics simulation
  useEffect(() => {
    if (mode !== 'playback' || !playback || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = TRAY_W * dpr;
    canvas.height = TRAY_H * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sim: DiceSimState = createDiceSimulation({
      width: TRAY_W,
      height: TRAY_H,
      sides: playback.sides,
      diceCount: playback.diceCount,
      targetFaces: playback.targetFaces,
      seed: playback.seed,
      sweetSpot: playback.sweetSpot,
      throwVector: playback.throwVector,
    });

    let rafId = 0;
    let lastTs = performance.now();
    let lastSoundAt = 0;
    const dieAccent = playback.accentColor || accentColor;

    const renderFrame = (ts: number) => {
      const dtSec = Math.min(0.032, Math.max(0.004, (ts - lastTs) / 1000));
      lastTs = ts;

      const step = stepDiceSimulation(sim, dtSec, playback.seed);
      if (step.impacts > 0 && ts - lastSoundAt > 48) {
        lastSoundAt = ts;
        playDiceBounceSound(Math.min(1, 0.4 + step.impacts * 0.25), soundEnabled);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      drawFeltTable(ctx, TRAY_W, TRAY_H, sim.sweetSpot, sim.precisionHit, sim.settled);

      const ordered = [...sim.dice].sort((a, b) => a.z - b.z);
      for (const die of ordered) {
        if (die.sides === 6) {
          draw3DCubeDie(ctx, die, dieAccent, Boolean(playback.highlightCrit));
        } else {
          draw3DPolyDie(ctx, die, dieAccent, Boolean(playback.highlightCrit));
        }
      }
      ctx.restore();

      if (step.justSettled) {
        onSettledRef.current?.({
          faces: sim.dice.map((d) => d.displayFace),
          precisionHit: sim.precisionHit,
        });
        return;
      }

      if (!sim.settled) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [mode, playback, accentColor, soundEnabled]);

  const getCanvasPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * TRAY_W,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * TRAY_H,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== 'aim' || !onThrow) return;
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
    if (!d || !d.active || mode !== 'aim') return;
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

    const power = Math.min(
      100,
      Math.round((Math.hypot(pos.x - d.startX, pos.y - d.startY) / 210) * 100)
    );
    setDragVisual({ sx: d.startX, sy: d.startY, cx: pos.x, cy: pos.y, power });
  };

  const handlePointerUp = () => {
    const d = dragRef.current;
    if (!d || !d.active || mode !== 'aim' || !onThrow) return;
    dragRef.current = null;
    setDragVisual(null);

    const dx = d.curX - d.startX;
    const dy = d.curY - d.startY;
    const normVx = (d.vx * 0.55 + dx * 3.8) / TRAY_W;
    const normVy = (d.vy * 0.55 + dy * 3.8) / TRAY_H;
    const mag = Math.hypot(normVx, normVy);

    const vector: DiceThrowVector =
      mag > 0.28
        ? {
            startX: Math.max(0.1, Math.min(0.9, d.curX / TRAY_W)),
            startY: Math.max(0.12, Math.min(0.88, d.curY / TRAY_H)),
            vx: Math.max(-2.8, Math.min(2.8, normVx)),
            vy: Math.max(-2.8, Math.min(2.8, normVy)),
            spin: (normVx >= 0 ? 1 : -1) * Math.min(28, 10 + mag * 7),
          }
        : {
            startX: 0.2,
            startY: 0.68,
            vx: 1.55 + Math.random() * 0.45,
            vy: -0.95 - Math.random() * 0.4,
            spin: 17,
          };

    onThrow(vector);
  };

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-amber-500/30 bg-zinc-950 shadow-inner ${className}`}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`block aspect-[16/9] w-full touch-none ${
          mode === 'aim' ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
        }`}
      />
      {mode === 'aim' && dragVisual && dragVisual.power > 0 && (
        <div className="pointer-events-none absolute top-3 right-3 rounded-lg border border-amber-400/50 bg-zinc-950/90 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-300 shadow-lg">
          Power: {dragVisual.power}%
        </div>
      )}
    </div>
  );
}
