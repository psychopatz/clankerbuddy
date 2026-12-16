import type { WorldConfig } from '../../types/rpg';

export type FactionAttitudeLabel =
  | 'Revered'
  | 'Allied'
  | 'Friendly'
  | 'Neutral'
  | 'Wary'
  | 'Hostile'
  | 'Hunted';

export function clampFactionStanding(val: number): number {
  return Math.max(-100, Math.min(100, Math.round(val)));
}

export function getFactionAttitudeLabel(standing: number): FactionAttitudeLabel {
  if (standing >= 65) return 'Revered';
  if (standing >= 35) return 'Allied';
  if (standing >= 12) return 'Friendly';
  if (standing > -12) return 'Neutral';
  if (standing > -35) return 'Wary';
  if (standing > -65) return 'Hostile';
  return 'Hunted';
}

/**
 * Multiplier applied to trader prices based on faction standing (0.75x at Revered .. 1.35x at Hostile).
 */
export function getFactionPriceMultiplier(standing: number): number {
  if (standing >= 65) return 0.75;
  if (standing >= 35) return 0.85;
  if (standing >= 12) return 0.93;
  if (standing > -12) return 1.0;
  if (standing > -35) return 1.15;
  return 1.35;
}

/**
 * Ripples 35% of an individual NPC trust change to their parent faction's standing.
 */
export function applyFactionReputationRipple(
  world: WorldConfig,
  factionName: string | undefined | null,
  npcTrustDelta: number
): {
  nextStanding: Record<string, number>;
  factionDelta: number;
  newValue: number;
  attitude: FactionAttitudeLabel;
} | null {
  const cleanFaction = (factionName || '').trim();
  if (!cleanFaction || !Number.isFinite(npcTrustDelta) || npcTrustDelta === 0) return null;

  const ripple = Math.round(npcTrustDelta * 0.35);
  const factionDelta = ripple !== 0 ? ripple : npcTrustDelta > 0 ? 1 : -1;

  const currentMap = world.factionStanding ?? {};
  const prev = currentMap[cleanFaction] ?? 0;
  const newValue = clampFactionStanding(prev + factionDelta);
  const nextStanding = {
    ...currentMap,
    [cleanFaction]: newValue,
  };

  return {
    nextStanding,
    factionDelta,
    newValue,
    attitude: getFactionAttitudeLabel(newValue),
  };
}
