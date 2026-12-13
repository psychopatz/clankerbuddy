export type SoundEffectKind =
  | 'connected'
  | 'reconnected'
  | 'disconnected'
  | 'image_ready'
  | 'turn'
  | 'dice_hit'
  | 'dice_crit'
  | 'dice_miss';

interface NoteStep {
  freq: number;
  offset: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
}

const SOUND_PATTERNS: Record<SoundEffectKind, NoteStep[]> = {
  // Warm ascending triad chime when a player joins / connects
  connected: [
    { freq: 523.25, offset: 0, duration: 0.13, type: 'sine', gain: 0.12 }, // C5
    { freq: 659.25, offset: 0.09, duration: 0.14, type: 'sine', gain: 0.13 }, // E5
    { freq: 783.99, offset: 0.18, duration: 0.22, type: 'triangle', gain: 0.11 }, // G5
  ],
  // Crisp double-pulse rising fifth when a peer reconnects
  reconnected: [
    { freq: 587.33, offset: 0, duration: 0.1, type: 'triangle', gain: 0.11 }, // D5
    { freq: 880.0, offset: 0.08, duration: 0.11, type: 'sine', gain: 0.12 }, // A5
    { freq: 1174.66, offset: 0.17, duration: 0.2, type: 'sine', gain: 0.1 }, // D6
  ],
  // Soft descending two-note drop when someone disconnects
  disconnected: [
    { freq: 493.88, offset: 0, duration: 0.14, type: 'sine', gain: 0.11 }, // B4
    { freq: 329.63, offset: 0.12, duration: 0.24, type: 'triangle', gain: 0.1 }, // E4
  ],
  // Shimmering bell when an AI scene/avatar image completes
  image_ready: [
    { freq: 698.46, offset: 0, duration: 0.11, type: 'sine', gain: 0.09 }, // F5
    { freq: 1046.5, offset: 0.09, duration: 0.22, type: 'sine', gain: 0.1 }, // C6
  ],
  // Subtle single ping when it becomes your turn
  turn: [
    { freq: 659.25, offset: 0, duration: 0.14, type: 'sine', gain: 0.08 }, // E5
  ],
  // Clean upbeat two-note chime on Strong Hit / Mixed
  dice_hit: [
    { freq: 587.33, offset: 0, duration: 0.1, type: 'triangle', gain: 0.11 },
    { freq: 880.0, offset: 0.08, duration: 0.18, type: 'sine', gain: 0.11 },
  ],
  // Fanfare arpeggio on Critical Hit / Exact Number Call
  dice_crit: [
    { freq: 523.25, offset: 0, duration: 0.09, type: 'triangle', gain: 0.12 },
    { freq: 659.25, offset: 0.07, duration: 0.09, type: 'triangle', gain: 0.12 },
    { freq: 783.99, offset: 0.14, duration: 0.1, type: 'triangle', gain: 0.13 },
    { freq: 1046.5, offset: 0.22, duration: 0.28, type: 'sine', gain: 0.14 },
  ],
  // Low thud on Miss
  dice_miss: [
    { freq: 261.63, offset: 0, duration: 0.12, type: 'triangle', gain: 0.1 },
    { freq: 196.0, offset: 0.1, duration: 0.22, type: 'sine', gain: 0.1 },
  ],
};

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

/**
 * Binds one-time user-gesture unlock listeners so browser autoplay rules
 * never silence incoming WebRTC connect/disconnect chimes.
 */
export function primeAudioContext(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore browser resume rejection
      });
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

export function playSoundEffect(kind: SoundEffectKind, enabled = true): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const schedule = () => {
    const notes = SOUND_PATTERNS[kind];
    if (!notes) return;
    const baseTime = ctx.currentTime + 0.01;

    for (const step of notes) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      const peak = step.gain ?? 0.1;

      osc.type = step.type ?? 'sine';
      osc.frequency.setValueAtTime(step.freq, baseTime + step.offset);

      gainNode.gain.setValueAtTime(0.0001, baseTime + step.offset);
      gainNode.gain.exponentialRampToValueAtTime(peak, baseTime + step.offset + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(
        0.0001,
        baseTime + step.offset + step.duration
      );

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(baseTime + step.offset);
      osc.stop(baseTime + step.offset + step.duration + 0.02);
    }
  };

    ctx.state === 'suspended'
      ? void ctx.resume().then(schedule).catch(() => {})
      : schedule();
}

/** Synthesizes a short woody/plastic dice knock for real-time physics collisions. */
export function playDiceBounceSound(intensity = 0.7, enabled = true): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const clamped = Math.max(0.15, Math.min(1, intensity));
  osc.type = 'triangle';
  const startFreq = 420 + Math.random() * 280;
  osc.frequency.setValueAtTime(startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(140, now + 0.032);
  gain.gain.setValueAtTime(0.08 * clamped, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.04);
}
