import type {
  CharacterProfile,
  WorldConfig,
  WorldStation,
  WorldStationKind,
} from '../../types/rpg';

export interface StationBlueprint {
  kind: WorldStationKind;
  label: string;
  staminaCost: number;
  fuelMinutes?: number;
  providesLight: boolean;
  warmthBonusC: number;
  blocksHostiles: boolean;
  enablesCrafting: boolean;
  description: string;
}

export const STATION_BLUEPRINTS: Record<WorldStationKind, StationBlueprint> = {
  campfire: {
    kind: 'campfire',
    label: 'Campfire',
    staminaCost: 8,
    fuelMinutes: 480, // 8 simulated hours
    providesLight: true,
    warmthBonusC: 14,
    blocksHostiles: false,
    enablesCrafting: true,
    description: 'Casts warm light in darkness, dries wetness, warms nearby survivors (+14°C), and allows cooking.',
  },
  barricade: {
    kind: 'barricade',
    label: 'Barricade',
    staminaCost: 12,
    providesLight: false,
    warmthBonusC: 0,
    blocksHostiles: true,
    enablesCrafting: false,
    description: 'Blocks hostile movement on this tile and reduces local ambush danger.',
  },
  workbench: {
    kind: 'workbench',
    label: 'Field Workbench',
    staminaCost: 10,
    providesLight: false,
    warmthBonusC: 0,
    blocksHostiles: false,
    enablesCrafting: true,
    description: 'Improvised crafting station enabling repairs and field assembly.',
  },
  beacon: {
    kind: 'beacon',
    label: 'Signal Beacon',
    staminaCost: 6,
    fuelMinutes: 720,
    providesLight: true,
    warmthBonusC: 0,
    blocksHostiles: false,
    enablesCrafting: false,
    description: 'Illuminates a landmark and marks a rally point for party members.',
  },
};

export interface NearbyStationBenefits {
  hasLightSource: boolean;
  warmthBonusC: number;
  hasWorkbench: boolean;
  hasBarricade: boolean;
  nearbyStations: WorldStation[];
}

export function getStationsNearPlayer(
  world: WorldConfig | null | undefined,
  player: CharacterProfile | null | undefined,
  radius = 3
): NearbyStationBenefits {
  const stations = world?.stations ?? [];
  if (!player || stations.length === 0) {
    return {
      hasLightSource: false,
      warmthBonusC: 0,
      hasWorkbench: false,
      hasBarricade: false,
      nearbyStations: [],
    };
  }

  const scope = player.spatialPos?.mode === 'overworld' ? 'overworld' : 'interior';
  const px = player.spatialPos?.x ?? 0;
  const py = player.spatialPos?.y ?? 0;
  const pNodeId = player.currentNodeId || world?.campaignMap?.activeNodeId;

  const nearby: WorldStation[] = [];
  let hasLightSource = false;
  let warmthBonusC = 0;
  let hasWorkbench = false;
  let hasBarricade = false;

  for (const st of stations) {
    if (st.scope !== scope) continue;
    if (scope === 'interior' && st.nodeId && pNodeId && st.nodeId !== pNodeId) continue;
    const dist = Math.hypot(st.x - px, st.y - py);
    if (dist <= radius) {
      nearby.push(st);
      if (st.providesLight && (st.fuelMinutes === undefined || st.fuelMinutes > 0)) {
        hasLightSource = true;
      }
      if ((st.warmthBonusC ?? 0) > 0 && (st.fuelMinutes === undefined || st.fuelMinutes > 0)) {
        warmthBonusC = Math.max(warmthBonusC, st.warmthBonusC ?? 0);
      }
      if (st.enablesCrafting) hasWorkbench = true;
      if (st.blocksHostiles) hasBarricade = true;
    }
  }

  return {
    hasLightSource,
    warmthBonusC,
    hasWorkbench,
    hasBarricade,
    nearbyStations: nearby,
  };
}

export function deployWorldStation(params: {
  world: WorldConfig;
  player: CharacterProfile;
  accountId: string;
  kind: WorldStationKind;
  customLabel?: string;
}): { nextStations: WorldStation[]; station: WorldStation; staminaCost: number } {
  const bp = STATION_BLUEPRINTS[params.kind];
  const scope = params.player.spatialPos?.mode === 'overworld' ? 'overworld' : 'interior';
  const x = params.player.spatialPos?.x ?? 0;
  const y = params.player.spatialPos?.y ?? 0;
  const nodeId =
    scope === 'interior'
      ? params.player.currentNodeId || params.world.campaignMap?.activeNodeId
      : undefined;

  const station: WorldStation = {
    id: `st-${params.kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    kind: params.kind,
    label: (params.customLabel || bp.label).trim().slice(0, 40),
    scope,
    ...(nodeId ? { nodeId } : {}),
    x,
    y,
    placedByAccountId: params.accountId,
    placedByName: params.player.name,
    placedAtMin: params.world.clock?.totalMinutes ?? 0,
    ...(bp.fuelMinutes !== undefined ? { fuelMinutes: bp.fuelMinutes } : {}),
    providesLight: bp.providesLight,
    warmthBonusC: bp.warmthBonusC,
    blocksHostiles: bp.blocksHostiles,
    enablesCrafting: bp.enablesCrafting,
  };

  // Replace any existing station on the exact same tile to prevent clutter
  const existing = (params.world.stations ?? []).filter(
    (s) => !(s.scope === scope && s.nodeId === nodeId && s.x === x && s.y === y)
  );
  // Cap total stations per world to keep sync payloads tiny (max 24)
  const nextStations = [...existing, station].slice(-24);

  return { nextStations, station, staminaCost: bp.staminaCost };
}

export function tickWorldStations(
  stations: WorldStation[] | undefined,
  deltaMinutes: number
): { nextStations: WorldStation[]; extinguishedLabels: string[] } {
  if (!stations || stations.length === 0 || deltaMinutes <= 0) {
    return { nextStations: stations ?? [], extinguishedLabels: [] };
  }
  const nextStations: WorldStation[] = [];
  const extinguishedLabels: string[] = [];

  for (const st of stations) {
    if (st.fuelMinutes === undefined) {
      nextStations.push(st);
      continue;
    }
    const remaining = st.fuelMinutes - deltaMinutes;
    if (remaining <= 0) {
      extinguishedLabels.push(st.label);
    } else {
      nextStations.push({ ...st, fuelMinutes: Math.round(remaining) });
    }
  }

  return { nextStations, extinguishedLabels };
}
