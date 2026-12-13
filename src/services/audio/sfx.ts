import { unifiedAudio, type SoundEffectKind } from './audioEngine';

export type { SoundEffectKind };

export function primeAudioContext(): void {
  unifiedAudio.prime();
}

export function playSoundEffect(kind: SoundEffectKind, enabled = true): void {
  unifiedAudio.playSfx(kind, enabled);
}

export function playDiceBounceSound(intensity = 0.7, enabled = true): void {
  unifiedAudio.playDiceBounce(intensity, enabled);
}
