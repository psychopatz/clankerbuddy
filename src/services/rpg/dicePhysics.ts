import type { DiceThrowVector } from '../../types/rpg';

export interface DieBody {
  id: number;
  x: number;
  y: number;
  z: number; // height above felt (0 = resting on table)
  vx: number;
  vy: number;
  vz: number;
  angle: number;
  omega: number;
  radius: number;
  sides: number;
  displayFace: number;
  targetFace: number;
  settled: boolean;
  lastTumbleAt: number;
}

export interface DiceSimState {
  width: number;
  height: number;
  dice: DieBody[];
  elapsedMs: number;
  settled: boolean;
  settledAtMs: number | null;
}

/** Deterministic PRNG (Mulberry32) so Host & every Guest replay identical bounces! */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createDiceSimulation(params: {
  width: number;
  height: number;
  sides: number;
  targetFaces: number[];
  seed: number;
  throwVector: DiceThrowVector;
}): DiceSimState {
  const { width, height, sides, targetFaces, seed, throwVector } = params;
  const rng = createSeededRng(seed);
  const count = Math.max(1, targetFaces.length);
  const radius = count === 1 ? Math.min(width, height) * 0.135 : Math.min(width, height) * 0.115;
  const pad = radius + 18;

  const baseX = Math.max(pad, Math.min(width - pad, throwVector.startX * width));
  const baseY = Math.max(pad, Math.min(height - pad, throwVector.startY * height));

  // Scale normalized throw vector into crisp tray px/sec speeds with sane bounds
  const clampedVx = Math.max(-2.8, Math.min(2.8, throwVector.vx));
  const clampedVy = Math.max(-2.8, Math.min(2.8, throwVector.vy));
  let speedX = clampedVx * width * 1.15;
  let speedY = clampedVy * height * 1.15;

  // Ensure even a soft click-toss has lively tabletop travel
  const speedMag = Math.hypot(speedX, speedY);
  if (speedMag < 340) {
    const dir = rng() * Math.PI * 2;
    const boost = 460 + rng() * 240;
    speedX = Math.cos(dir) * boost;
    speedY = Math.sin(dir) * boost;
  }

  const dice: DieBody[] = targetFaces.map((targetFace, idx) => {
    const spreadOffset = count > 1 ? (idx === 0 ? -radius * 1.35 : radius * 1.35) : 0;
    const jitterAngle = (rng() - 0.5) * 0.32;
    const cos = Math.cos(jitterAngle);
    const sin = Math.sin(jitterAngle);
    const vx = (speedX * cos - speedY * sin) * (0.92 + rng() * 0.18);
    const vy = (speedX * sin + speedY * cos) * (0.92 + rng() * 0.18);
    const initialX = Math.max(pad, Math.min(width - pad, baseX + spreadOffset));
    const initialY = Math.max(pad, Math.min(height - pad, baseY + (idx % 2 === 0 ? -10 : 10)));

    return {
      id: idx,
      x: initialX,
      y: initialY,
      z: 36 + idx * 14 + rng() * 14,
      vx,
      vy,
      vz: 145 + rng() * 85,
      angle: rng() * Math.PI * 2,
      omega:
        (throwVector.spin || (rng() > 0.5 ? 1 : -1) * 14) *
        (0.85 + rng() * 0.4) *
        (idx % 2 === 0 ? 1 : -1),
      radius,
      sides,
      displayFace: Math.floor(rng() * sides) + 1,
      targetFace,
      settled: false,
      lastTumbleAt: 0,
    };
  });

  return {
    width,
    height,
    dice,
    elapsedMs: 0,
    settled: false,
    settledAtMs: null,
  };
}

export interface StepResult {
  impacts: number; // number of wall/floor/die-die collisions this step (for Web Audio clatter!)
  justSettled: boolean;
}

const GRAVITY = 1380;
const WALL_RESTITUTION = 0.68;
const FLOOR_RESTITUTION = 0.48;
const FLOOR_FRICTION = 0.968;
const AIR_DRAG = 0.994;
const RAIL_MARGIN = 14;
const MAX_SIM_MS = 1850;

export function stepDiceSimulation(
  state: DiceSimState,
  dtSec: number,
  seed: number
): StepResult {
  if (state.settled) {
    return { impacts: 0, justSettled: false };
  }

  const dt = Math.min(0.032, Math.max(0.004, dtSec));
  state.elapsedMs += dt * 1000;
  let impacts = 0;

  const minX = RAIL_MARGIN;
  const maxX = state.width - RAIL_MARGIN;
  const minY = RAIL_MARGIN;
  const maxY = state.height - RAIL_MARGIN;

  for (const die of state.dice) {
    // 3D arc motion
    die.x += die.vx * dt;
    die.y += die.vy * dt;
    die.z += die.vz * dt;
    die.vz -= GRAVITY * dt;
    die.angle += die.omega * dt;

    // Floor bounce
    if (die.z <= 0) {
      die.z = 0;
      if (Math.abs(die.vz) > 85) {
        die.vz = -die.vz * FLOOR_RESTITUTION;
        impacts += 1;
        // Floor contact adds realistic tumble deflection
        die.omega *= 0.86;
        die.vx *= 0.92;
        die.vy *= 0.92;
      } else {
        die.vz = 0;
        const drag = Math.pow(FLOOR_FRICTION, dt * 60);
        die.vx *= drag;
        die.vy *= drag;
        die.omega *= Math.pow(0.92, dt * 60);
      }
    } else {
      const air = Math.pow(AIR_DRAG, dt * 60);
      die.vx *= air;
      die.vy *= air;
    }

    // Wooden rail wall collisions
    if (die.x - die.radius < minX) {
      die.x = minX + die.radius;
      die.vx = Math.abs(die.vx) * WALL_RESTITUTION;
      die.omega = -die.omega * 0.78 + (die.vy / 85);
      impacts += 1;
    } else if (die.x + die.radius > maxX) {
      die.x = maxX - die.radius;
      die.vx = -Math.abs(die.vx) * WALL_RESTITUTION;
      die.omega = -die.omega * 0.78 - (die.vy / 85);
      impacts += 1;
    }

    if (die.y - die.radius < minY) {
      die.y = minY + die.radius;
      die.vy = Math.abs(die.vy) * WALL_RESTITUTION;
      die.omega = -die.omega * 0.78 - (die.vx / 85);
      impacts += 1;
    } else if (die.y + die.radius > maxY) {
      die.y = maxY - die.radius;
      die.vy = -Math.abs(die.vy) * WALL_RESTITUTION;
      die.omega = -die.omega * 0.78 + (die.vx / 85);
      impacts += 1;
    }
  }

  // Elastic die-to-die collisions
  for (let i = 0; i < state.dice.length; i += 1) {
    for (let j = i + 1; j < state.dice.length; j += 1) {
      const a = state.dice[i];
      const b = state.dice[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius + 4;

      if (dist > 0 && dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.52;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal < 0) {
          const impulse = -(1 + 0.76) * velAlongNormal * 0.5;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;
          a.omega += (nx * rvy - ny * rvx) * 0.015;
          b.omega -= (nx * rvy - ny * rvx) * 0.015;
          impacts += 1;
        }
      }
    }
  }

  // Face tumbling synced to angular/linear motion, snapping cleanly to authoritative targetFace as it slows
  let allStopped = true;
  const forceSnap = state.elapsedMs >= MAX_SIM_MS;

  for (const die of state.dice) {
    const speed = Math.hypot(die.vx, die.vy);
    const spinning = Math.abs(die.omega);

    if (forceSnap || (die.z === 0 && speed < 18 && spinning < 0.75)) {
      die.vx = 0;
      die.vy = 0;
      die.vz = 0;
      die.z = 0;
      die.omega = 0;
      // Gently align d6/polyhedron upright enough to read clearly
      die.displayFace = die.targetFace;
      die.settled = true;
    } else {
      allStopped = false;
      const tumbleIntervalMs = Math.max(45, Math.min(180, 2600 / Math.max(20, speed + spinning * 35)));
      if (state.elapsedMs - die.lastTumbleAt >= tumbleIntervalMs) {
        die.lastTumbleAt = state.elapsedMs;
        if (state.elapsedMs > MAX_SIM_MS * 0.72 || (speed < 85 && die.z < 5)) {
          die.displayFace = die.targetFace;
        } else {
          const mix = ((seed ^ (die.id * 997) ^ Math.floor(state.elapsedMs)) >>> 0) % die.sides;
          die.displayFace = mix + 1;
        }
      }
    }
  }

  if (allStopped) {
    state.settled = true;
    state.settledAtMs = state.elapsedMs;
    return { impacts, justSettled: true };
  }

  return { impacts, justSettled: false };
}
