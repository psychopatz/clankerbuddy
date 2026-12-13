import type { MapNodeKind, RoomShelterKind, WorldGenre } from '../../types/rpg';
import { toCoreGenreKey } from '../rpg/ruleset';

export type SoundEffectKind =
  | 'connected'
  | 'reconnected'
  | 'disconnected'
  | 'image_ready'
  | 'turn'
  | 'dice_hit'
  | 'dice_crit'
  | 'dice_miss'
  | 'combat_start'
  | 'combat_hit'
  | 'combat_guard'
  | 'combat_victory'
  | 'combat_flee';

interface NoteStep {
  freq: number;
  offset: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
}

const SOUND_PATTERNS: Record<SoundEffectKind, NoteStep[]> = {
  connected: [
    { freq: 523.25, offset: 0, duration: 0.13, type: 'sine', gain: 0.12 },
    { freq: 659.25, offset: 0.09, duration: 0.14, type: 'sine', gain: 0.13 },
    { freq: 783.99, offset: 0.18, duration: 0.22, type: 'triangle', gain: 0.11 },
  ],
  reconnected: [
    { freq: 587.33, offset: 0, duration: 0.1, type: 'triangle', gain: 0.11 },
    { freq: 880.0, offset: 0.08, duration: 0.11, type: 'sine', gain: 0.12 },
    { freq: 1174.66, offset: 0.17, duration: 0.2, type: 'sine', gain: 0.1 },
  ],
  disconnected: [
    { freq: 493.88, offset: 0, duration: 0.14, type: 'sine', gain: 0.11 },
    { freq: 329.63, offset: 0.12, duration: 0.24, type: 'triangle', gain: 0.1 },
  ],
  image_ready: [
    { freq: 698.46, offset: 0, duration: 0.11, type: 'sine', gain: 0.09 },
    { freq: 1046.5, offset: 0.09, duration: 0.22, type: 'sine', gain: 0.1 },
  ],
  turn: [{ freq: 659.25, offset: 0, duration: 0.14, type: 'sine', gain: 0.08 }],
  dice_hit: [
    { freq: 587.33, offset: 0, duration: 0.1, type: 'triangle', gain: 0.11 },
    { freq: 880.0, offset: 0.08, duration: 0.18, type: 'sine', gain: 0.11 },
  ],
  dice_crit: [
    { freq: 523.25, offset: 0, duration: 0.09, type: 'triangle', gain: 0.12 },
    { freq: 659.25, offset: 0.07, duration: 0.09, type: 'triangle', gain: 0.12 },
    { freq: 783.99, offset: 0.14, duration: 0.1, type: 'triangle', gain: 0.13 },
    { freq: 1046.5, offset: 0.22, duration: 0.28, type: 'sine', gain: 0.14 },
  ],
  dice_miss: [
    { freq: 261.63, offset: 0, duration: 0.12, type: 'triangle', gain: 0.1 },
    { freq: 196.0, offset: 0.1, duration: 0.22, type: 'sine', gain: 0.1 },
  ],
  // JRPG Combat Stingers
  combat_start: [
    { freq: 220.0, offset: 0, duration: 0.08, type: 'sawtooth', gain: 0.11 },
    { freq: 261.63, offset: 0.07, duration: 0.08, type: 'sawtooth', gain: 0.11 },
    { freq: 329.63, offset: 0.14, duration: 0.1, type: 'sawtooth', gain: 0.12 },
    { freq: 440.0, offset: 0.22, duration: 0.24, type: 'triangle', gain: 0.13 },
  ],
  combat_hit: [
    { freq: 185.0, offset: 0, duration: 0.06, type: 'sawtooth', gain: 0.13 },
    { freq: 110.0, offset: 0.04, duration: 0.14, type: 'triangle', gain: 0.14 },
  ],
  combat_guard: [
    { freq: 392.0, offset: 0, duration: 0.09, type: 'triangle', gain: 0.11 },
    { freq: 523.25, offset: 0.08, duration: 0.16, type: 'sine', gain: 0.1 },
  ],
  combat_victory: [
    { freq: 523.25, offset: 0, duration: 0.1, type: 'triangle', gain: 0.12 },
    { freq: 659.25, offset: 0.09, duration: 0.1, type: 'triangle', gain: 0.12 },
    { freq: 783.99, offset: 0.18, duration: 0.11, type: 'triangle', gain: 0.13 },
    { freq: 1046.5, offset: 0.28, duration: 0.34, type: 'sine', gain: 0.14 },
  ],
  combat_flee: [
    { freq: 440.0, offset: 0, duration: 0.08, type: 'sine', gain: 0.09 },
    { freq: 349.23, offset: 0.07, duration: 0.09, type: 'sine', gain: 0.09 },
    { freq: 293.66, offset: 0.15, duration: 0.16, type: 'triangle', gain: 0.08 },
  ],
};

interface AmbienceProfile {
  filterType: BiquadFilterType;
  filterFreq: number;
  filterQ: number;
  droneFreq: number;
  droneType: OscillatorType;
  droneGain: number;
  noiseGain: number;
  lfoRate: number;
  lfoDepth: number;
}

function resolveAmbienceProfile(
  nodeKind: MapNodeKind | undefined,
  genre: WorldGenre | undefined,
  shelter?: RoomShelterKind
): AmbienceProfile {
  const core = toCoreGenreKey(genre || 'survival');
  // Shelter-aware acoustic damping: indoor rooms muffle exterior wind/rain cleanly
  const shelterFreqMult =
    shelter === 'indoor_sealed' ? 0.65 : shelter === 'covered_open' ? 0.88 : 1.08;

  if (nodeKind === 'camp') {
    return {
      filterType: 'lowpass',
      filterFreq: 340 * shelterFreqMult,
      filterQ: 0.7,
      droneFreq: 110,
      droneType: 'sine',
      droneGain: 0.04,
      noiseGain: 0.14,
      lfoRate: 0.14,
      lfoDepth: 55,
    };
  }

  if (nodeKind === 'boss' || nodeKind === 'monster') {
    return {
      filterType: 'bandpass',
      filterFreq: (core === 'scifi' ? 520 : 280) * shelterFreqMult,
      filterQ: 1.4,
      droneFreq: nodeKind === 'boss' ? 55 : 65.4,
      droneType: core === 'scifi' ? 'sawtooth' : 'triangle',
      droneGain: 0.085,
      noiseGain: 0.16,
      lfoRate: 0.32,
      lfoDepth: 90,
    };
  }

  if (core === 'scifi') {
    return {
      filterType: 'bandpass',
      filterFreq: 420 * shelterFreqMult,
      filterQ: 1.8,
      droneFreq: 82.4,
      droneType: 'sine',
      droneGain: 0.065,
      noiseGain: 0.13,
      lfoRate: 0.18,
      lfoDepth: 45,
    };
  }

  if (core === 'horror') {
    return {
      filterType: 'bandpass',
      filterFreq: 240 * shelterFreqMult,
      filterQ: 2.2,
      droneFreq: 61.7,
      droneType: 'triangle',
      droneGain: 0.07,
      noiseGain: 0.15,
      lfoRate: 0.11,
      lfoDepth: 70,
    };
  }

  if (core === 'fantasy') {
    return {
      filterType: 'lowpass',
      filterFreq: 460 * shelterFreqMult,
      filterQ: 0.9,
      droneFreq: 98,
      droneType: 'sine',
      droneGain: 0.05,
      noiseGain: 0.14,
      lfoRate: 0.16,
      lfoDepth: 65,
    };
  }

  return {
    filterType: 'lowpass',
    filterFreq: 520 * shelterFreqMult,
    filterQ: 0.8,
    droneFreq: 73.4,
    droneType: 'sine',
    droneGain: 0.045,
    noiseGain: 0.16,
    lfoRate: 0.2,
    lfoDepth: 80,
  };
}

export interface UnifiedAudioSyncParams {
  masterEnabled: boolean;
  sfxVolumePct?: number;
  ambientEnabled: boolean;
  ambientVolumePct: number;
  battleEnabled: boolean;
  battleVolumePct: number;
  inCombat: boolean;
  nodeKind?: MapNodeKind;
  genre?: WorldGenre;
  shelter?: RoomShelterKind;
}

/**
 * Single Unified Web Audio Pipeline for ClankerBuddy:
 * - One shared `AudioContext` + single user-gesture unlock
 * - Three isolated Gain buses: `sfxBus`, `ambienceBus`, and `battleBus`
 * - Smooth automatic crossfading between Room Ambience and Procedural JRPG Battle Music
 */
class UnifiedAudioEngine {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private battleBus: GainNode | null = null;

  // Ambience nodes
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private lfoOsc: OscillatorNode | null = null;
  private lfoGain: GainNode | null = null;
  private ambienceBuilt = false;

  // Battle music step sequencer
  private battleTimer: number | null = null;
  private battleStep = 0;
  private battleGenre: WorldGenre = 'survival';
  private battleRunning = false;
  private previewingBattle = false;

  private sfxGainScalar = 0.8;
  private unlockBound = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx && this.sfxBus && this.ambienceBus && this.battleBus) return this.ctx;

    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;

    try {
      const ctx = new Ctx();
      const sfxBus = ctx.createGain();
      sfxBus.gain.value = this.sfxGainScalar;
      sfxBus.connect(ctx.destination);

      const ambienceBus = ctx.createGain();
      ambienceBus.gain.value = 0;
      ambienceBus.connect(ctx.destination);

      const battleBus = ctx.createGain();
      battleBus.gain.value = 0;
      battleBus.connect(ctx.destination);

      this.ctx = ctx;
      this.sfxBus = sfxBus;
      this.ambienceBus = ambienceBus;
      this.battleBus = battleBus;
      return ctx;
    } catch {
      return null;
    }
  }

  private ensureAmbienceGraph(): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.ambienceBus) return false;
    if (this.ambienceBuilt) return true;

    try {
      const bufferSize = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i += 1) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.03 * white) / 1.03;
        lastOut = data[i];
        data[i] *= 2.4;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.Q.value = 0.9;

      const nGain = ctx.createGain();
      nGain.gain.value = 0.14;

      const drone = ctx.createOscillator();
      drone.type = 'sine';
      drone.frequency.value = 73.4;

      const dGain = ctx.createGain();
      dGain.gain.value = 0.05;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.18;

      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 60;

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ambienceBus);

      drone.connect(dGain);
      dGain.connect(this.ambienceBus);

      noise.start();
      drone.start();
      lfo.start();

      this.noiseFilter = filter;
      this.noiseGain = nGain;
      this.droneOsc = drone;
      this.droneGain = dGain;
      this.lfoOsc = lfo;
      this.lfoGain = lfoGain;
      this.ambienceBuilt = true;
      return true;
    } catch {
      return false;
    }
  }

  prime(): void {
    if (typeof window === 'undefined' || this.unlockBound) return;
    this.unlockBound = true;
    const unlock = () => {
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  playSfx(kind: SoundEffectKind, enabled = true): void {
    if (!enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;

    const schedule = () => {
      const notes = SOUND_PATTERNS[kind];
      if (!notes || !this.sfxBus) return;
      const baseTime = ctx.currentTime + 0.01;
      for (const step of notes) {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        const peak = step.gain ?? 0.1;

        osc.type = step.type ?? 'sine';
        osc.frequency.setValueAtTime(step.freq, baseTime + step.offset);
        gainNode.gain.setValueAtTime(0.0001, baseTime + step.offset);
        gainNode.gain.exponentialRampToValueAtTime(peak, baseTime + step.offset + 0.015);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, baseTime + step.offset + step.duration);

        osc.connect(gainNode);
        gainNode.connect(this.sfxBus);
        osc.start(baseTime + step.offset);
        osc.stop(baseTime + step.offset + step.duration + 0.02);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(schedule).catch(() => {});
    } else {
      schedule();
    }
  }

  playDiceBounce(intensity = 0.7, enabled = true): void {
    if (!enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const clamped = Math.max(0.15, Math.min(1, intensity));
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420 + Math.random() * 280, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.032);
    gain.gain.setValueAtTime(0.08 * clamped, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  private triggerBattleStep(): void {
    const ctx = this.ctx;
    const bus = this.battleBus;
    if (!ctx || !bus || ctx.state !== 'running') return;

    const core = toCoreGenreKey(this.battleGenre);
    const step = this.battleStep % 16;
    this.battleStep += 1;
    const now = ctx.currentTime + 0.01;

    // Minor-key JRPG bass pulse (D minor / E minor / C minor depending on genre)
    const bassSeq =
      core === 'scifi'
        ? [82.4, 82.4, 98.0, 82.4, 110.0, 82.4, 98.0, 73.4]
        : core === 'fantasy'
          ? [110.0, 110.0, 130.8, 110.0, 146.8, 130.8, 98.0, 110.0]
          : [73.4, 73.4, 87.3, 73.4, 98.0, 87.3, 65.4, 73.4];

    // 8th-note driving bass
    if (step % 2 === 0) {
      const freq = bassSeq[(step / 2) % bassSeq.length];
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = core === 'scifi' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(480, now);
      filter.frequency.exponentialRampToValueAtTime(160, now + 0.14);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      osc.start(now);
      osc.stop(now + 0.18);
    }

    // Punchy synth kick on steps 0, 4, 8, 12 (and syncopated 14)
    if (step % 4 === 0 || step === 14) {
      const kick = ctx.createOscillator();
      const kGain = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(135, now);
      kick.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      kGain.gain.setValueAtTime(0.24, now);
      kGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      kick.connect(kGain);
      kGain.connect(bus);
      kick.start(now);
      kick.stop(now + 0.12);
    }

    // JRPG arpeggio lead pulse on energetic 16ths
    const arpSeq =
      core === 'scifi'
        ? [329.6, 392.0, 493.9, 659.3, 587.3, 493.9, 392.0, 440.0]
        : core === 'fantasy'
          ? [440.0, 523.3, 659.3, 523.3, 587.3, 523.3, 440.0, 392.0]
          : [293.7, 349.2, 440.0, 349.2, 392.0, 349.2, 329.6, 261.6];

    if (step % 2 === 1 || step === 0 || step === 8) {
      const arpFreq = arpSeq[step % arpSeq.length];
      const lead = ctx.createOscillator();
      const lGain = ctx.createGain();
      lead.type = core === 'horror' ? 'triangle' : 'square';
      lead.frequency.setValueAtTime(arpFreq, now);
      lGain.gain.setValueAtTime(0.032, now);
      lGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      lead.connect(lGain);
      lGain.connect(bus);
      lead.start(now);
      lead.stop(now + 0.11);
    }
  }

  private startBattleSequencer(): void {
    if (this.battleRunning || typeof window === 'undefined') return;
    this.battleRunning = true;
    this.battleStep = 0;
    const stepMs = 118; // ~127 BPM 16th-note JRPG battle tempo
    this.battleTimer = window.setInterval(() => this.triggerBattleStep(), stepMs);
  }

  private stopBattleSequencer(): void {
    if (this.battleTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.battleTimer);
      this.battleTimer = null;
    }
    this.battleRunning = false;
  }

  sync(params: UnifiedAudioSyncParams): void {
    this.sfxGainScalar = Math.max(0, Math.min(1, (params.sfxVolumePct ?? 80) / 100));
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(
        params.masterEnabled ? this.sfxGainScalar : 0,
        this.ctx.currentTime,
        0.05
      );
    }

    const wantBattle =
      params.masterEnabled &&
      params.battleEnabled &&
      (params.inCombat || this.previewingBattle) &&
      params.battleVolumePct > 0;

    const wantAmbience =
      params.masterEnabled &&
      params.ambientEnabled &&
      !wantBattle &&
      params.ambientVolumePct > 0;

    if (!wantBattle && !wantAmbience) {
      if (this.ctx && this.ambienceBus) {
        this.ambienceBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
      }
      if (this.ctx && this.battleBus) {
        this.battleBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
      }
      this.stopBattleSequencer();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.ambienceBus || !this.battleBus) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    this.battleGenre = params.genre || 'survival';

    if (wantBattle) {
      const battleGain = Math.max(0, Math.min(1, params.battleVolumePct / 100)) * 0.34;
      this.ambienceBus.gain.cancelScheduledValues(now);
      this.ambienceBus.gain.setTargetAtTime(0, now, 0.35);
      this.battleBus.gain.cancelScheduledValues(now);
      this.battleBus.gain.setTargetAtTime(battleGain, now, 0.35);
      this.startBattleSequencer();
    } else {
      this.battleBus.gain.cancelScheduledValues(now);
      this.battleBus.gain.setTargetAtTime(0, now, 0.35);
      this.stopBattleSequencer();
    }

    if (wantAmbience && this.ensureAmbienceGraph()) {
      const profile = resolveAmbienceProfile(params.nodeKind, params.genre, params.shelter);
      const ambGain = Math.max(0, Math.min(1, params.ambientVolumePct / 100)) * 0.28;
      if (this.noiseFilter) {
        this.noiseFilter.type = profile.filterType;
        this.noiseFilter.frequency.setTargetAtTime(profile.filterFreq, now, 0.5);
        this.noiseFilter.Q.setTargetAtTime(profile.filterQ, now, 0.5);
      }
      if (this.noiseGain) this.noiseGain.gain.setTargetAtTime(profile.noiseGain, now, 0.5);
      if (this.droneOsc) {
        this.droneOsc.type = profile.droneType;
        this.droneOsc.frequency.setTargetAtTime(profile.droneFreq, now, 0.6);
      }
      if (this.droneGain) this.droneGain.gain.setTargetAtTime(profile.droneGain, now, 0.5);
      if (this.lfoOsc) this.lfoOsc.frequency.setTargetAtTime(profile.lfoRate, now, 0.5);
      if (this.lfoGain) this.lfoGain.gain.setTargetAtTime(profile.lfoDepth, now, 0.5);

      this.ambienceBus.gain.cancelScheduledValues(now);
      this.ambienceBus.gain.setTargetAtTime(ambGain, now, 0.35);
    }
  }

  setBattlePreview(active: boolean, volumePct = 55, genre?: WorldGenre): void {
    this.previewingBattle = active;
    this.sync({
      masterEnabled: active,
      ambientEnabled: false,
      ambientVolumePct: 0,
      battleEnabled: active,
      battleVolumePct: volumePct,
      inCombat: active,
      genre,
    });
  }

  stopAll(): void {
    this.previewingBattle = false;
    this.stopBattleSequencer();
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.ambienceBus?.gain.setTargetAtTime(0, now, 0.15);
      this.battleBus?.gain.setTargetAtTime(0, now, 0.15);
    }
  }
}

export const unifiedAudio = new UnifiedAudioEngine();
