import type { MapNodeKind, RoomShelterKind, WorldGenre } from '../../types/rpg';
import { unifiedAudio } from './audioEngine';

/**
 * Backward-compatible facade over `unifiedAudio` (shares one AudioContext + smooth combat crossfade).
 */
export const roomAmbience = {
  sync(params: {
    enabled: boolean;
    volumePct: number;
    nodeKind?: MapNodeKind;
    genre?: WorldGenre;
    shelter?: RoomShelterKind;
    inCombat?: boolean;
    battleEnabled?: boolean;
    battleVolumePct?: number;
    sfxVolumePct?: number;
  }): void {
    unifiedAudio.sync({
      masterEnabled: params.enabled || Boolean(params.inCombat && params.battleEnabled),
      sfxVolumePct: params.sfxVolumePct ?? 80,
      ambientEnabled: params.enabled,
      ambientVolumePct: params.volumePct,
      battleEnabled: params.battleEnabled ?? true,
      battleVolumePct: params.battleVolumePct ?? 55,
      inCombat: Boolean(params.inCombat),
      nodeKind: params.nodeKind,
      genre: params.genre,
      shelter: params.shelter,
    });
  },
  stop(): void {
    unifiedAudio.stopAll();
  },
  dispose(): void {
    unifiedAudio.stopAll();
  },
};
