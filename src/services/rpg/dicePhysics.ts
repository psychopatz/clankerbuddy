import type { DiceSweetSpot, DiceThrowVector } from '../../types/rpg';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Mat3 {
  m00: number; m01: number; m02: number;
  m10: number; m11: number; m12: number;
  m20: number; m21: number; m22: number;
}

export interface DieBody {
  id: number;
  x: number;
  y: number;
  z: number; // height above felt (0 = resting on table)
  vx: number;
  vy: number;
  vz: number;
  /** True 3D Euler orientation (radians) for perspective projection & natural top-face detection. */
  rx: number;
  ry: number;
  rz: number;
  /** 3D angular velocity (rad/sec) driven by throw flick, floor friction, and rail/die impacts. */
  wx: number;
  wy: number;
  wz: number;
  /** Legacy 2D alias kept synced with rz for backward compatibility. */
  angle: number;
  omega: number;
  radius: number;
  sides: number;
  bounces: number;
  travelDist: number;
  displayFace: number;
  /** Optional override face; when omitted, the natural 3D physics landing decides the face! */
  targetFace?: number;
  settled: boolean;
  lastTumbleAt: number;
}

export interface DiceSimState {
  width: number;
  height: number;
  dice: DieBody[];
  sweetSpot: DiceSweetSpot;
  elapsedMs: number;
  settled: boolean;
  settledAtMs: number | null;
  precisionHit: boolean;
}

/** Deterministic PRNG (Mulberry32) so Host & every Guest replay identical 3D bounces. */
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

/** Builds a 3x3 rotation matrix Rz * Ry * Rx for true 3D die projection. */
export function buildRotationMatrix(rx: number, ry: number, rz: number): Mat3 {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);

  return {
    m00: cz * cy,
    m01: cz * sy * sx - sz * cx,
    m02: cz * sy * cx + sz * sx,
    m10: sz * cy,
    m11: sz * sy * sx + cz * cx,
    m12: sz * sy * cx - cz * sx,
    m20: -sy,
    m21: cy * sx,
    m22: cy * cx,
  };
}

export function rotateVec3(m: Mat3, v: Vec3): Vec3 {
  return {
    x: m.m00 * v.x + m.m01 * v.y + m.m02 * v.z,
    y: m.m10 * v.x + m.m11 * v.y + m.m12 * v.z,
    z: m.m20 * v.x + m.m21 * v.y + m.m22 * v.z,
  };
}

/** Standard d6 faces (opposite faces sum to 7) with local 3D face basis vectors. */
export const D6_FACES: {
  face: number;
  normal: Vec3;
  u: Vec3;
  v: Vec3;
  /** Target resting (rx, ry) angles that place this face flat facing +Z (up). */
  restRx: number;
  restRy: number;
}[] = [
  { face: 1, normal: { x: 0, y: 0, z: 1 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, restRx: 0, restRy: 0 },
  { face: 6, normal: { x: 0, y: 0, z: -1 }, u: { x: -1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, restRx: Math.PI, restRy: 0 },
  { face: 2, normal: { x: 0, y: 1, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: -1 }, restRx: Math.PI / 2, restRy: 0 },
  { face: 5, normal: { x: 0, y: -1, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 1 }, restRx: -Math.PI / 2, restRy: 0 },
  { face: 3, normal: { x: 1, y: 0, z: 0 }, u: { x: 0, y: 0, z: -1 }, v: { x: 0, y: 1, z: 0 }, restRx: 0, restRy: -Math.PI / 2 },
  { face: 4, normal: { x: -1, y: 0, z: 0 }, u: { x: 0, y: 0, z: 1 }, v: { x: 0, y: 1, z: 0 }, restRx: 0, restRy: Math.PI / 2 },
];

/** Returns which face of a 3D d6 cube is genuinely pointing closest to +Z (tabletop up). */
export function getTopD6Face(rx: number, ry: number, rz: number): number {
  const m = buildRotationMatrix(rx, ry, rz);
  let bestFace = 1;
  let bestZ = -Infinity;
  for (const f of D6_FACES) {
    const nz = m.m20 * f.normal.x + m.m21 * f.normal.y + m.m22 * f.normal.z;
    if (nz > bestZ) {
      bestZ = nz;
      bestFace = f.face;
    }
  }
  return bestFace;
}

/**
 * Deterministic Sweet-Spot target ring randomized across all 4 quadrants of the felt tray
 * while staying away from the idle starting dice cluster (~0.24, 0.56) so every roll requires
 * genuine aiming across a fresh position.
 */
export function createSweetSpot(seed: number): DiceSweetSpot {
  const rng = createSeededRng((seed ^ 0x9e3779b9) >>> 0);
  let x = 0.65;
  let y = 0.5;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const cx = 0.16 + rng() * 0.68; // 0.16 .. 0.84 (full left-to-right range)
    const cy = 0.2 + rng() * 0.6;   // 0.20 .. 0.80 (full top-to-bottom range)
    const distFromOrigin = Math.hypot(cx - 0.24, cy - 0.56);
    if (distFromOrigin >= 0.24) {
      x = cx;
      y = cy;
      break;
    }
  }
  const radius = 0.15 + rng() * 0.03;
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    radius: Number(radius.toFixed(4)),
  };
}

function wrapAngleDiff(target: number, current: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function computePolyFaceFromRotation(die: DieBody, seed: number): number {
  // Deterministic 3D orientation hash so every spin, bounce, and travel angle genuinely shifts the top facet
  const qx = Math.round(((die.rx % (Math.PI * 2)) + Math.PI * 2) * 10);
  const qy = Math.round(((die.ry % (Math.PI * 2)) + Math.PI * 2) * 10);
  const qz = Math.round(((die.rz % (Math.PI * 2)) + Math.PI * 2) * 7);
  const h =
    Math.imul((qx * 73856093) ^ (qy * 19349663) ^ (qz * 83492791) ^ (die.bounces * 2654435761) ^ seed ^ (die.id * 4099), 0x45d9f3b) >>>
    0;
  return (h % die.sides) + 1;
}

export function createDiceSimulation(params: {
  width: number;
  height: number;
  sides: number;
  diceCount?: number;
  targetFaces?: number[];
  seed: number;
  sweetSpot?: DiceSweetSpot;
  throwVector: DiceThrowVector;
}): DiceSimState {
  const { width, height, sides, targetFaces, seed, throwVector } = params;
  const rng = createSeededRng(seed);
  const count = Math.max(1, Math.min(6, params.diceCount ?? targetFaces?.length ?? 2));

  // Scale die size cleanly for 1 to 6 dice on a larger 640x360 tray
  const radiusFactor =
    count === 1 ? 0.125 : count === 2 ? 0.105 : count <= 4 ? 0.092 : 0.08;
  const radius = Math.min(width, height) * radiusFactor;
  const pad = radius + 20;

  const baseX = Math.max(pad, Math.min(width - pad, throwVector.startX * width));
  const baseY = Math.max(pad, Math.min(height - pad, throwVector.startY * height));

  const clampedVx = Math.max(-3.0, Math.min(3.0, throwVector.vx));
  const clampedVy = Math.max(-3.0, Math.min(3.0, throwVector.vy));
  let speedX = clampedVx * width * 1.15;
  let speedY = clampedVy * height * 1.15;

  // Ensure even a light flick has realistic tabletop carry
  const speedMag = Math.hypot(speedX, speedY);
  if (speedMag < 290) {
    const dir = speedMag > 5 ? Math.atan2(speedY, speedX) : rng() * Math.PI * 2;
    const boost = 420 + rng() * 190;
    speedX = Math.cos(dir) * boost;
    speedY = Math.sin(dir) * boost;
  }

  const dice: DieBody[] = Array.from({ length: count }, (_, idx) => {
    const cols = count <= 2 ? count : Math.ceil(count / 2);
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    const spreadX = (col - (cols - 1) / 2) * (radius * 2.25);
    const spreadY = (row - (Math.ceil(count / cols) - 1) / 2) * (radius * 2.15);

    const jitterAngle = (rng() - 0.5) * 0.24;
    const cos = Math.cos(jitterAngle);
    const sin = Math.sin(jitterAngle);
    const vx = (speedX * cos - speedY * sin) * (0.93 + rng() * 0.15);
    const vy = (speedX * sin + speedY * cos) * (0.93 + rng() * 0.15);

    const initialX = Math.max(pad, Math.min(width - pad, baseX + spreadX));
    const initialY = Math.max(pad, Math.min(height - pad, baseY + spreadY));

    // Initial 3D orientation & angular momentum derived from throw vector + table salt
    const rx = rng() * Math.PI * 2;
    const ry = rng() * Math.PI * 2;
    const rz = rng() * Math.PI * 2;
    const baseSpin = throwVector.spin || (rng() > 0.5 ? 1 : -1) * 14;
    const wx = (-vy / Math.max(24, radius)) * 0.52 + (rng() - 0.5) * 5;
    const wy = (vx / Math.max(24, radius)) * 0.52 + (rng() - 0.5) * 5;
    const wz = baseSpin * (0.7 + rng() * 0.5) * (idx % 2 === 0 ? 1 : -1);

    const targetFace = targetFaces?.[idx];
    const displayFace =
      sides === 6 ? getTopD6Face(rx, ry, rz) : Math.floor(rng() * sides) + 1;

    return {
      id: idx,
      x: initialX,
      y: initialY,
      z: 48 + idx * 14 + rng() * 18,
      vx,
      vy,
      vz: 165 + rng() * 90,
      rx,
      ry,
      rz,
      wx,
      wy,
      wz,
      angle: rz,
      omega: wz,
      radius,
      sides,
      bounces: 0,
      travelDist: 0,
      displayFace,
      targetFace,
      settled: false,
      lastTumbleAt: 0,
    };
  });

  return {
    width,
    height,
    dice,
    sweetSpot: params.sweetSpot ?? createSweetSpot(seed),
    elapsedMs: 0,
    settled: false,
    settledAtMs: null,
    precisionHit: false,
  };
}

export interface StepResult {
  impacts: number;
  justSettled: boolean;
}

const GRAVITY = 1480;
const WALL_RESTITUTION = 0.66;
const FLOOR_RESTITUTION = 0.46;
const FLOOR_FRICTION = 0.962;
const AIR_DRAG = 0.994;
const RAIL_MARGIN = 18;
const MAX_SIM_MS = 2150;

export function checkPrecisionHit(state: DiceSimState): boolean {
  if (state.dice.length === 0) return false;
  const cx = state.dice.reduce((s, d) => s + d.x, 0) / state.dice.length;
  const cy = state.dice.reduce((s, d) => s + d.y, 0) / state.dice.length;
  const totalBounces = state.dice.reduce((s, d) => s + d.bounces, 0);
  const avgTravel = state.dice.reduce((s, d) => s + d.travelDist, 0) / state.dice.length;

  // Must actually throw/bounce across the tray (cannot just drop in place)
  if (totalBounces < state.dice.length || avgTravel < state.width * 0.14) {
    return false;
  }

  const targetX = state.sweetSpot.x * state.width;
  const targetY = state.sweetSpot.y * state.height;
  const targetR = state.sweetSpot.radius * state.height;
  return Math.hypot(cx - targetX, cy - targetY) <= targetR;
}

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
    const prevX = die.x;
    const prevY = die.y;

    // 3D arc & tumbling integration
    die.x += die.vx * dt;
    die.y += die.vy * dt;
    die.z += die.vz * dt;
    die.vz -= GRAVITY * dt;
    die.travelDist += Math.hypot(die.x - prevX, die.y - prevY);

    die.rx += die.wx * dt;
    die.ry += die.wy * dt;
    die.rz += die.wz * dt;

    // Floor bounce & rolling torque
    if (die.z <= 0) {
      die.z = 0;
      if (Math.abs(die.vz) > 85) {
        die.vz = -die.vz * FLOOR_RESTITUTION;
        die.bounces += 1;
        impacts += 1;
        // Edge-contact torque kick on floor impact
        const kick = (((seed ^ (die.id * 313) ^ (die.bounces * 97)) & 7) - 3.5) * 1.4;
        die.wx = (-die.vy / Math.max(20, die.radius)) * 0.58 + kick;
        die.wy = (die.vx / Math.max(20, die.radius)) * 0.58 - kick * 0.7;
        die.wz *= 0.84;
        die.vx *= 0.9;
        die.vy *= 0.9;
      } else {
        die.vz = 0;
        const drag = Math.pow(FLOOR_FRICTION, dt * 60);
        die.vx *= drag;
        die.vy *= drag;

        // Rolling coupling on felt
        const speed = Math.hypot(die.vx, die.vy);
        if (speed > 45) {
          die.wx = die.wx * 0.72 + (-die.vy / Math.max(20, die.radius)) * 0.28;
          die.wy = die.wy * 0.72 + (die.vx / Math.max(20, die.radius)) * 0.28;
          die.wz *= Math.pow(0.92, dt * 60);
        } else {
          // Gentle flat-face settling torque (gravity pulling the cube flat onto its natural top face!)
          die.wx *= Math.pow(0.76, dt * 60);
          die.wy *= Math.pow(0.76, dt * 60);
          die.wz *= Math.pow(0.82, dt * 60);

          if (die.sides === 6) {
            const desiredFace = die.targetFace ?? getTopD6Face(die.rx, die.ry, die.rz);
            const faceMeta = D6_FACES.find((f) => f.face === desiredFace) ?? D6_FACES[0];
            die.rx += wrapAngleDiff(faceMeta.restRx, die.rx) * Math.min(1, dt * 11);
            die.ry += wrapAngleDiff(faceMeta.restRy, die.ry) * Math.min(1, dt * 11);
          }
        }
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
      die.wy = Math.abs(die.vx) * 0.045;
      die.wz = -die.wz * 0.78 + die.vy / 85;
      die.bounces += 1;
      impacts += 1;
    } else if (die.x + die.radius > maxX) {
      die.x = maxX - die.radius;
      die.vx = -Math.abs(die.vx) * WALL_RESTITUTION;
      die.wy = -Math.abs(die.vx) * 0.045;
      die.wz = -die.wz * 0.78 - die.vy / 85;
      die.bounces += 1;
      impacts += 1;
    }

    if (die.y - die.radius < minY) {
      die.y = minY + die.radius;
      die.vy = Math.abs(die.vy) * WALL_RESTITUTION;
      die.wx = -Math.abs(die.vy) * 0.045;
      die.wz = -die.wz * 0.78 - die.vx / 85;
      die.bounces += 1;
      impacts += 1;
    } else if (die.y + die.radius > maxY) {
      die.y = maxY - die.radius;
      die.vy = -Math.abs(die.vy) * WALL_RESTITUTION;
      die.wx = Math.abs(die.vy) * 0.045;
      die.wz = -die.wz * 0.78 + die.vx / 85;
      die.bounces += 1;
      impacts += 1;
    }

    die.angle = die.rz;
    die.omega = die.wz;
  }

  // Elastic die-to-die collisions
  for (let i = 0; i < state.dice.length; i += 1) {
    for (let j = i + 1; j < state.dice.length; j += 1) {
      const a = state.dice[i];
      const b = state.dice[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius + 5;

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
          const spinKick = (nx * rvy - ny * rvx) * 0.018;
          a.wz += spinKick;
          b.wz -= spinKick;
          a.wx += ny * impulse * 0.03;
          b.wx -= ny * impulse * 0.03;
          a.bounces += 1;
          b.bounces += 1;
          impacts += 1;
        }
      }
    }
  }

  let allStopped = true;
  const forceSnap = state.elapsedMs >= MAX_SIM_MS;

  for (const die of state.dice) {
    const speed = Math.hypot(die.vx, die.vy);
    const spinning = Math.hypot(die.wx, die.wy, die.wz);

    if (forceSnap || (die.z === 0 && speed < 14 && spinning < 0.7)) {
      die.vx = 0;
      die.vy = 0;
      die.vz = 0;
      die.z = 0;
      die.wx = 0;
      die.wy = 0;
      die.wz = 0;
      die.omega = 0;

      if (die.sides === 6) {
        const finalFace = die.targetFace ?? getTopD6Face(die.rx, die.ry, die.rz);
        const faceMeta = D6_FACES.find((f) => f.face === finalFace) ?? D6_FACES[0];
        die.rx = faceMeta.restRx;
        die.ry = faceMeta.restRy;
        die.displayFace = finalFace;
      } else {
        die.displayFace = die.targetFace ?? computePolyFaceFromRotation(die, seed);
      }
      die.settled = true;
    } else {
      allStopped = false;
      if (die.sides === 6) {
        die.displayFace = getTopD6Face(die.rx, die.ry, die.rz);
      } else {
        const tumbleIntervalMs = Math.max(45, Math.min(180, 2600 / Math.max(20, speed + spinning * 30)));
        if (state.elapsedMs - die.lastTumbleAt >= tumbleIntervalMs) {
          die.lastTumbleAt = state.elapsedMs;
          if (die.targetFace && (state.elapsedMs > MAX_SIM_MS * 0.72 || (speed < 75 && die.z < 5))) {
            die.displayFace = die.targetFace;
          } else {
            die.displayFace = computePolyFaceFromRotation(die, seed);
          }
        }
      }
    }
  }

  if (allStopped) {
    state.settled = true;
    state.settledAtMs = state.elapsedMs;
    state.precisionHit = checkPrecisionHit(state);
    return { impacts, justSettled: true };
  }

  return { impacts, justSettled: false };
}

/**
 * Synchronously runs the exact deterministic 3D physics simulation to rest (<1ms)
 * so the Host obtains authoritative natural landing faces + Sweet-Spot precision status
 * directly from the player's actual throw vector and cryptographic table-salt seed!
 */
export function simulateDiceToRest(params: {
  width?: number;
  height?: number;
  sides: number;
  diceCount: number;
  seed: number;
  sweetSpot?: DiceSweetSpot;
  throwVector: DiceThrowVector;
}): {
  faces: number[];
  precisionHit: boolean;
  sweetSpot: DiceSweetSpot;
  totalBounces: number;
} {
  const sim = createDiceSimulation({
    width: params.width ?? 640,
    height: params.height ?? 360,
    sides: params.sides,
    diceCount: params.diceCount,
    seed: params.seed,
    sweetSpot: params.sweetSpot,
    throwVector: params.throwVector,
  });

  for (let i = 0; i < 240 && !sim.settled; i += 1) {
    stepDiceSimulation(sim, 1 / 60, params.seed);
  }

  return {
    faces: sim.dice.map((d) => d.displayFace),
    precisionHit: sim.precisionHit,
    sweetSpot: sim.sweetSpot,
    totalBounces: sim.dice.reduce((s, d) => s + d.bounces, 0),
  };
}
