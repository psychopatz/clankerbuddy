import type { MapNodeKind, WorldGenre } from '../../types/rpg';
import { toCoreGenreKey } from '../rpg/ruleset';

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
  genre: WorldGenre | undefined
): AmbienceProfile {
  const core = toCoreGenreKey(genre || 'survival');

  if (nodeKind === 'camp') {
    // Warm hearth/wind shelter hush
    return {
      filterType: 'lowpass',
      filterFreq: 340,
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
    // Deep, pulsing sub-drone + harsher wind/static
    return {
      filterType: 'bandpass',
      filterFreq: core === 'scifi' ? 520 : 280,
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
    // Starship / server-core ventilation hum
    return {
      filterType: 'bandpass',
      filterFreq: 420,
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
    // Hollow eerie resonance + distant storm air
    return {
      filterType: 'bandpass',
      filterFreq: 240,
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
    // Cavern / windswept stonework hush
    return {
      filterType: 'lowpass',
      filterFreq: 460,
      filterQ: 0.9,
      droneFreq: 98,
      droneType: 'sine',
      droneGain: 0.05,
      noiseGain: 0.14,
      lfoRate: 0.16,
      lfoDepth: 65,
    };
  }

  // Survival rain/wind default
  return {
    filterType: 'lowpass',
    filterFreq: 520,
    filterQ: 0.8,
    droneFreq: 73.4,
    droneType: 'sine',
    droneGain: 0.045,
    noiseGain: 0.16,
    lfoRate: 0.2,
    lfoDepth: 80,
  };
}

class ProceduralAmbienceEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private lfoOsc: OscillatorNode | null = null;
  private lfoGain: GainNode | null = null;
  private active = false;

  private ensureGraph(): boolean {
    if (typeof window === 'undefined') return false;
    if (this.ctx && this.masterGain) return true;

    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return false;

    try {
      const ctx = new Ctx();
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);

      // 3-second seamless brown-ish noise buffer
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
      nGain.connect(master);

      drone.connect(dGain);
      dGain.connect(master);

      noise.start();
      drone.start();
      lfo.start();

      this.ctx = ctx;
      this.masterGain = master;
      this.noiseSource = noise;
      this.noiseFilter = filter;
      this.noiseGain = nGain;
      this.droneOsc = drone;
      this.droneGain = dGain;
      this.lfoOsc = lfo;
      this.lfoGain = lfoGain;
      return true;
    } catch {
      return false;
    }
  }

  sync(params: {
    enabled: boolean;
    volumePct: number;
    nodeKind?: MapNodeKind;
    genre?: WorldGenre;
  }): void {
    const targetGain = params.enabled
      ? Math.max(0, Math.min(1, params.volumePct / 100)) * 0.28
      : 0;

    if (!params.enabled || targetGain <= 0.0005) {
      if (this.active && this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0, now, 0.25);
        this.active = false;
      }
      return;
    }

    if (!this.ensureGraph() || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    const profile = resolveAmbienceProfile(params.nodeKind, params.genre);
    const now = this.ctx.currentTime;

    if (this.noiseFilter) {
      this.noiseFilter.type = profile.filterType;
      this.noiseFilter.frequency.setTargetAtTime(profile.filterFreq, now, 0.5);
      this.noiseFilter.Q.setTargetAtTime(profile.filterQ, now, 0.5);
    }
    if (this.noiseGain) {
      this.noiseGain.gain.setTargetAtTime(profile.noiseGain, now, 0.5);
    }
    if (this.droneOsc) {
      this.droneOsc.type = profile.droneType;
      this.droneOsc.frequency.setTargetAtTime(profile.droneFreq, now, 0.6);
    }
    if (this.droneGain) {
      this.droneGain.gain.setTargetAtTime(profile.droneGain, now, 0.5);
    }
    if (this.lfoOsc) {
      this.lfoOsc.frequency.setTargetAtTime(profile.lfoRate, now, 0.5);
    }
    if (this.lfoGain) {
      this.lfoGain.gain.setTargetAtTime(profile.lfoDepth, now, 0.5);
    }

    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(targetGain, now, 0.35);
    this.active = true;
  }

  stop(): void {
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0, now, 0.15);
    }
    this.active = false;
  }

  dispose(): void {
    try {
      this.noiseSource?.stop();
      this.droneOsc?.stop();
      this.lfoOsc?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
    this.masterGain = null;
    this.active = false;
  }
}

export const roomAmbience = new ProceduralAmbienceEngine();
