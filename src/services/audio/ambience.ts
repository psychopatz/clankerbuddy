import type { MapNodeKind, RoomShelterKind, WorldGenre } from '../../types/rpg';
import { unifiedAudio, type SoundtrackMode } from './audioEngine';

/**
 * Backward-compatible facade over `unifiedAudio` (shares one AudioContext + smooth crossfades
 * across room ambience, menu/exploration soundtrack, and JRPG battle music).
 */
export const roomAmbience = {
  sync(params: {
    masterEnabled?: boolean;
    enabled: boolean;
    volumePct: number;
    nodeKind?: MapNodeKind;
    genre?: WorldGenre;
    shelter?: RoomShelterKind;
    tensionActive?: boolean;
    inCombat?: boolean;
    battleEnabled?: boolean;
    battleVolumePct?: number;
    musicEnabled?: boolean;
    musicVolumePct?: number;
    musicMode?: SoundtrackMode;
    sfxVolumePct?: number;
  }): void {
    const resolvedMaster =
      params.masterEnabled !== undefined
        ? params.masterEnabled
        : params.enabled ||
          Boolean(params.inCombat && params.battleEnabled) ||
          Boolean(params.musicEnabled && params.musicMode && params.musicMode !== 'none');

    unifiedAudio.sync({
      masterEnabled: resolvedMaster,
      sfxVolumePct: params.sfxVolumePct ?? 80,
      ambientEnabled: params.enabled,
      ambientVolumePct: params.volumePct,
      battleEnabled: params.battleEnabled ?? true,
      battleVolumePct: params.battleVolumePct ?? 55,
      musicEnabled: params.musicEnabled ?? true,
      musicVolumePct: params.musicVolumePct ?? 45,
      musicMode: params.musicMode ?? 'none',
      inCombat: Boolean(params.inCombat),
      nodeKind: params.nodeKind,
      genre: params.genre,
      shelter: params.shelter,
      tensionActive: Boolean(params.tensionActive),
    });
  },
  stop(): void {
    unifiedAudio.stopAll();
  },
  dispose(): void {
    unifiedAudio.stopAll();
  },
};
