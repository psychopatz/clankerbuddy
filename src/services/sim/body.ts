import type {
  BodyPartId,
  BodyPartState,
  BodyRegionKey,
  BodyState,
  BodyWound,
  ClothingSlot,
  GearItem,
  MedicalActionKind,
  WoundArchetype,
} from '../../types/rpg';
import { computeVitalityBodyModifiers } from './primitives';

export interface BodyPartDefinition {
  id: BodyPartId;
  label: string;
  region: BodyRegionKey;
  /** Exact suffix inside PZ BodyDamage overlays (`male_bandage_<damageSuffix>`). */
  damageSuffix: string;
  /** Exact suffix inside PZ BodyParts thermal/protection silhouettes (`bps_male_<bpsSuffix>`). */
  bpsSuffix: string;
  /** Matching clothing slot group for quick inspection. */
  clothingSlot: ClothingSlot;
  /** Normalized center coordinates (0..1) inside the 123x302 PZ silhouette. */
  x: number;
  y: number;
  /** Relative hit selection weight (matches ProjectHoomans PNC_NPCWounds_PartCatalog). */
  hitWeight: number;
  /** Arterial / vital bleed multiplier. */
  bleedMultiplier: number;
  /** Z-order when resolving overlapping silhouette hit-regions (matches ISBodyPartPanel). */
  z: number;
}

export const BODY_PART_ORDER: BodyPartId[] = [
  'Head',
  'Neck',
  'Torso_Upper',
  'Torso_Lower',
  'Groin',
  'UpperArm_L',
  'UpperArm_R',
  'ForeArm_L',
  'ForeArm_R',
  'Hand_L',
  'Hand_R',
  'UpperLeg_L',
  'UpperLeg_R',
  'LowerLeg_L',
  'LowerLeg_R',
  'Foot_L',
  'Foot_R',
];

export const BODY_PART_CATALOG: Record<BodyPartId, BodyPartDefinition> = {
  Head: {
    id: 'Head',
    label: 'Head',
    region: 'head_neck',
    damageSuffix: 'head',
    bpsSuffix: 'head',
    clothingSlot: 'head',
    x: 0.5,
    y: 0.08,
    hitWeight: 5,
    bleedMultiplier: 1.35,
    z: 10,
  },
  Neck: {
    id: 'Neck',
    label: 'Neck',
    region: 'head_neck',
    damageSuffix: 'neck',
    bpsSuffix: 'neck',
    clothingSlot: 'neck',
    x: 0.5,
    y: 0.16,
    hitWeight: 3,
    bleedMultiplier: 1.85,
    z: 20,
  },
  Torso_Upper: {
    id: 'Torso_Upper',
    label: 'Upper Torso',
    region: 'torso',
    damageSuffix: 'chest',
    bpsSuffix: 'chest',
    clothingSlot: 'torso',
    x: 0.5,
    y: 0.28,
    hitWeight: 18,
    bleedMultiplier: 1.25,
    z: 30,
  },
  Torso_Lower: {
    id: 'Torso_Lower',
    label: 'Lower Torso',
    region: 'torso',
    damageSuffix: 'abdomen',
    bpsSuffix: 'abdomen',
    clothingSlot: 'torso',
    x: 0.5,
    y: 0.42,
    hitWeight: 14,
    bleedMultiplier: 1.25,
    z: 50,
  },
  Groin: {
    id: 'Groin',
    label: 'Groin',
    region: 'pelvis_groin',
    damageSuffix: 'groin',
    bpsSuffix: 'groin',
    clothingSlot: 'waist',
    x: 0.5,
    y: 0.51,
    hitWeight: 5,
    bleedMultiplier: 1.4,
    z: 100,
  },
  UpperArm_L: {
    id: 'UpperArm_L',
    label: 'Left Upper Arm',
    region: 'upper_limb',
    damageSuffix: 'upperarm_left',
    bpsSuffix: 'upper-left-arm',
    clothingSlot: 'torso',
    x: 0.24,
    y: 0.3,
    hitWeight: 6,
    bleedMultiplier: 1.0,
    z: 10,
  },
  UpperArm_R: {
    id: 'UpperArm_R',
    label: 'Right Upper Arm',
    region: 'upper_limb',
    damageSuffix: 'upperarm_right',
    bpsSuffix: 'upper-right-arm',
    clothingSlot: 'torso',
    x: 0.76,
    y: 0.3,
    hitWeight: 6,
    bleedMultiplier: 1.0,
    z: 10,
  },
  ForeArm_L: {
    id: 'ForeArm_L',
    label: 'Left Forearm',
    region: 'upper_limb',
    damageSuffix: 'lowerarm_left',
    bpsSuffix: 'lower-left-arm',
    clothingSlot: 'hands',
    x: 0.15,
    y: 0.45,
    hitWeight: 5,
    bleedMultiplier: 1.0,
    z: 15,
  },
  ForeArm_R: {
    id: 'ForeArm_R',
    label: 'Right Forearm',
    region: 'upper_limb',
    damageSuffix: 'lowerarm_right',
    bpsSuffix: 'lower-right-arm',
    clothingSlot: 'hands',
    x: 0.85,
    y: 0.45,
    hitWeight: 5,
    bleedMultiplier: 1.0,
    z: 15,
  },
  Hand_L: {
    id: 'Hand_L',
    label: 'Left Hand',
    region: 'upper_limb',
    damageSuffix: 'hand_left',
    bpsSuffix: 'left-hand',
    clothingSlot: 'hands',
    x: 0.09,
    y: 0.58,
    hitWeight: 3,
    bleedMultiplier: 0.85,
    z: 20,
  },
  Hand_R: {
    id: 'Hand_R',
    label: 'Right Hand',
    region: 'upper_limb',
    damageSuffix: 'hand_right',
    bpsSuffix: 'right-hand',
    clothingSlot: 'hands',
    x: 0.91,
    y: 0.58,
    hitWeight: 3,
    bleedMultiplier: 0.85,
    z: 20,
  },
  UpperLeg_L: {
    id: 'UpperLeg_L',
    label: 'Left Thigh',
    region: 'lower_limb',
    damageSuffix: 'upperleg_left',
    bpsSuffix: 'left-thigh',
    clothingSlot: 'legs',
    x: 0.39,
    y: 0.62,
    hitWeight: 8,
    bleedMultiplier: 1.2,
    z: 10,
  },
  UpperLeg_R: {
    id: 'UpperLeg_R',
    label: 'Right Thigh',
    region: 'lower_limb',
    damageSuffix: 'upperleg_right',
    bpsSuffix: 'right-thigh',
    clothingSlot: 'legs',
    x: 0.61,
    y: 0.62,
    hitWeight: 8,
    bleedMultiplier: 1.2,
    z: 10,
  },
  LowerLeg_L: {
    id: 'LowerLeg_L',
    label: 'Left Shin',
    region: 'lower_limb',
    damageSuffix: 'lowerleg_left',
    bpsSuffix: 'left-calf',
    clothingSlot: 'legs',
    x: 0.39,
    y: 0.8,
    hitWeight: 6,
    bleedMultiplier: 1.0,
    z: 15,
  },
  LowerLeg_R: {
    id: 'LowerLeg_R',
    label: 'Right Shin',
    region: 'lower_limb',
    damageSuffix: 'lowerleg_right',
    bpsSuffix: 'right-calf',
    clothingSlot: 'legs',
    x: 0.61,
    y: 0.8,
    hitWeight: 6,
    bleedMultiplier: 1.0,
    z: 15,
  },
  Foot_L: {
    id: 'Foot_L',
    label: 'Left Foot',
    region: 'lower_limb',
    damageSuffix: 'foot_left',
    bpsSuffix: 'left-foot',
    clothingSlot: 'feet',
    x: 0.36,
    y: 0.96,
    hitWeight: 2,
    bleedMultiplier: 0.8,
    z: 20,
  },
  Foot_R: {
    id: 'Foot_R',
    label: 'Right Foot',
    region: 'lower_limb',
    damageSuffix: 'foot_right',
    bpsSuffix: 'right-foot',
    clothingSlot: 'feet',
    x: 0.64,
    y: 0.96,
    hitWeight: 2,
    bleedMultiplier: 0.8,
    z: 20,
  },
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function createHealthyBody(): BodyState {
  const parts = {} as Record<BodyPartId, BodyPartState>;
  for (const partId of BODY_PART_ORDER) {
    parts[partId] = {
      partId,
      health: 100,
      tempC: 37.0,
      wetness: 0,
      wounds: [],
      scars: [],
    };
  }
  return {
    overallHealth: 100,
    bleedingRate: 0,
    openWoundCount: 0,
    bandagedWoundCount: 0,
    incapacitated: false,
    deceased: false,
    parts,
  };
}

export function ensureBodyState(body: BodyState | undefined | null): BodyState {
  if (!body || !body.parts) return createHealthyBody();
  const parts = {} as Record<BodyPartId, BodyPartState>;
  for (const partId of BODY_PART_ORDER) {
    const existing = body.parts[partId];
    parts[partId] = existing
      ? {
          partId,
          health: clamp(Number(existing.health ?? 100), 0, 100),
          tempC: Number.isFinite(existing.tempC) ? existing.tempC : 37.0,
          wetness: clamp(Number(existing.wetness ?? 0), 0, 100),
          wounds: Array.isArray(existing.wounds) ? existing.wounds.map((w) => ({ ...w })) : [],
          scars: Array.isArray(existing.scars) ? [...existing.scars] : [],
        }
      : {
          partId,
          health: 100,
          tempC: 37.0,
          wetness: 0,
          wounds: [],
          scars: [],
        };
  }
  return syncBodySummary({
    ...body,
    parts,
  });
}

/**
 * Project Zomboid–style anatomical criticality weights:
 * Vital organs (Head, Neck, Torso) carry far more weight toward overall body integrity than extremities.
 */
const PART_CRITICALITY_WEIGHT: Record<BodyPartId, number> = {
  Head: 2.4,
  Neck: 2.2,
  Torso_Upper: 2.0,
  Torso_Lower: 1.6,
  Groin: 1.3,
  UpperArm_L: 1.0,
  UpperArm_R: 1.0,
  ForeArm_L: 0.9,
  ForeArm_R: 0.9,
  Hand_L: 0.6,
  Hand_R: 0.6,
  UpperLeg_L: 1.1,
  UpperLeg_R: 1.1,
  LowerLeg_L: 0.95,
  LowerLeg_R: 0.95,
  Foot_L: 0.6,
  Foot_R: 0.6,
};

/**
 * Recomputes aggregate overallHealth (0..100%), bleedingRate, open/bandaged counts,
 * and Incapacitated / Deceased state directly from the 17 anatomical parts (weighted PZ model).
 */
export function syncBodySummary(body: BodyState): BodyState {
  let weightedSum = 0;
  let totalWeight = 0;
  let bleedingRate = 0;
  let openWoundCount = 0;
  let bandagedWoundCount = 0;

  for (const partId of BODY_PART_ORDER) {
    const part = body.parts[partId];
    const wgt = PART_CRITICALITY_WEIGHT[partId] ?? 1.0;
    weightedSum += clamp(part.health, 0, 100) * wgt;
    totalWeight += wgt;
    for (const w of part.wounds) {
      if (w.bandaged) {
        bandagedWoundCount += 1;
      } else {
        const closed =
          (w.baseType === 'blunt' && w.bleedingRate <= 0) ||
          (w.baseType === 'fracture' && w.splinted && w.bleedingRate <= 0) ||
          (w.stitched && w.bleedingRate <= 0);
        if (!closed) {
          openWoundCount += 1;
          bleedingRate += Math.max(0, w.bleedingRate);
        }
      }
    }
  }

  const vitalFatal =
    (body.parts.Head?.health ?? 100) <= 0 || (body.parts.Neck?.health ?? 100) <= 0;
  const systemicDamage = clamp(Number(body.systemicDamage ?? 0), 0, 100);
  const anatomicalHealth = Math.round((weightedSum / Math.max(1, totalWeight)) * 10) / 10;
  const overallHealth = vitalFatal
    ? 0
    : Math.max(0, Number((anatomicalHealth - systemicDamage).toFixed(1)));
  const deceased = body.deceased || vitalFatal || overallHealth <= 0;
  const incapacitated = deceased || overallHealth <= 22;

  return {
    ...body,
    overallHealth: deceased ? 0 : clamp(overallHealth, 0, 100),
    systemicDamage: Number(systemicDamage.toFixed(2)),
    bleedingRate: Number(bleedingRate.toFixed(2)),
    openWoundCount,
    bandagedWoundCount,
    incapacitated,
    deceased,
  };
}

export function getTotalWoundPain(body: BodyState): number {
  let pain = 0;
  for (const partId of BODY_PART_ORDER) {
    for (const w of body.parts[partId].wounds) {
      let mult = 1.0;
      if (w.bandaged && !w.bandageDirty) mult *= 0.72;
      if (w.splinted && w.baseType === 'fracture') mult *= 0.55;
      if (w.lodgedObject) mult *= 1.3;
      pain += w.painLevel * mult;
    }
  }
  return clamp(Math.round(pain), 0, 100);
}

const ARCHETYPE_DEFAULTS: Record<
  WoundArchetype,
  {
    name: string;
    bleedPerHour: number;
    pain: number;
    instantPartDamage: number;
    hoursToHeal: number;
    defaultLodged?: string;
    defaultContamination?: string;
  }
> = {
  scratch: {
    name: 'Shallow Scratch',
    bleedPerHour: 4,
    pain: 14,
    instantPartDamage: 10,
    hoursToHeal: 12,
  },
  laceration: {
    name: 'Jagged Laceration',
    bleedPerHour: 11,
    pain: 26,
    instantPartDamage: 22,
    hoursToHeal: 28,
  },
  deep_wound: {
    name: 'Deep Gaping Cut',
    bleedPerHour: 22,
    pain: 42,
    instantPartDamage: 34,
    hoursToHeal: 56,
  },
  bite: {
    name: 'Puncture Bite',
    bleedPerHour: 14,
    pain: 36,
    instantPartDamage: 28,
    hoursToHeal: 42,
    defaultContamination: 'saliva',
  },
  fracture: {
    name: 'Bone Fracture',
    bleedPerHour: 0,
    pain: 52,
    instantPartDamage: 32,
    hoursToHeal: 96,
  },
  burn: {
    name: 'Thermal Burn',
    bleedPerHour: 2,
    pain: 48,
    instantPartDamage: 26,
    hoursToHeal: 48,
    defaultContamination: 'ash',
  },
  embedded: {
    name: 'Embedded Debris Cut',
    bleedPerHour: 15,
    pain: 38,
    instantPartDamage: 26,
    hoursToHeal: 36,
    defaultLodged: 'jagged shard',
  },
  projectile: {
    name: 'Ballistic Wound',
    bleedPerHour: 26,
    pain: 55,
    instantPartDamage: 42,
    hoursToHeal: 72,
    defaultLodged: 'metal fragment',
  },
  blunt: {
    name: 'Heavy Contusion',
    bleedPerHour: 0,
    pain: 24,
    instantPartDamage: 18,
    hoursToHeal: 20,
  },
};

/**
 * Selects a grounded body part weighted by the player's action context
 * (scavenging hits hands/forearms; falling hits legs/feet; combat hits torso/arms/head).
 */
export function selectContextualBodyPart(
  actionContext: string,
  rng: () => number = Math.random
): BodyPartId {
  const lower = actionContext.toLowerCase();
  let pool: BodyPartId[];

  if (/\b(scavenge|search|reach|pry|lockpick|loot|wire|glass|drawer|cabinet|craft|repair)\b/.test(lower)) {
    pool = ['Hand_R', 'Hand_L', 'ForeArm_R', 'ForeArm_L', 'Hand_R', 'ForeArm_R'];
  } else if (/\b(climb|jump|leap|fall|sprint|flee|run|vault|floor|stairs|ankle)\b/.test(lower)) {
    pool = ['LowerLeg_L', 'LowerLeg_R', 'Foot_L', 'Foot_R', 'UpperLeg_L', 'UpperLeg_R', 'Hand_L'];
  } else if (/\b(head|face|choke|throat|gas|smoke|flash)\b/.test(lower)) {
    pool = ['Head', 'Neck', 'Torso_Upper'];
  } else {
    // Weighted anatomical distribution
    const total = BODY_PART_ORDER.reduce((acc, id) => acc + BODY_PART_CATALOG[id].hitWeight, 0);
    let pick = rng() * total;
    for (const id of BODY_PART_ORDER) {
      pick -= BODY_PART_CATALOG[id].hitWeight;
      if (pick <= 0) return id;
    }
    return 'Torso_Upper';
  }

  return pool[Math.floor(rng() * pool.length)] ?? 'Torso_Upper';
}

export interface InflictWoundResult {
  body: BodyState;
  wound: BodyWound | null;
  absorbedByClothing?: string;
  summary: string;
}

/**
 * Inflicts a realistic wound on a specific body part after checking worn clothing protection.
 * If clothing absorbs a lighter hit, it tears/degrades the garment or downgrades to a bruise instead of bleeding!
 */
export function inflictWound(params: {
  body: BodyState;
  partId: BodyPartId;
  baseType: WoundArchetype;
  severity: 1 | 2 | 3 | 4;
  cause: string;
  displayName?: string;
  lodgedObject?: string | null;
  contamination?: string | null;
  clothingProtection?: number;
  clothingItemName?: string;
  /** Optional Vitality primitive (0..5) scaling trauma resistance, bleeding rate, and heal time. */
  vitalityLevel?: number;
  currentMinute?: number;
  rng?: () => number;
}): InflictWoundResult {
  const rng = params.rng ?? Math.random;
  const next = ensureBodyState(params.body);
  const partDef = BODY_PART_CATALOG[params.partId];
  const protection = clamp(params.clothingProtection ?? 0, 0, 95);

  let effectiveType = params.baseType;
  let effectiveSeverity = params.severity;

  // Clothing absorption check (e.g., Heavy Fur Jacket protects torso/arms from scrapes & lacerations)
  if (protection > 0 && effectiveType !== 'fracture' && effectiveType !== 'blunt') {
    const roll = rng() * 100;
    if (roll < protection * 0.72) {
      if (effectiveSeverity <= 2) {
        return {
          body: next,
          wound: null,
          absorbedByClothing: params.clothingItemName || 'clothing',
          summary: `${params.clothingItemName || 'Worn clothing'} absorbed the hit on ${partDef.label} (no skin broken).`,
        };
      }
      // Downgrade severe slash/bite into a blunt bruise + downgraded severity
      effectiveType = 'blunt';
      effectiveSeverity = Math.max(1, effectiveSeverity - 1) as 1 | 2 | 3 | 4;
    } else if (roll < protection) {
      effectiveSeverity = Math.max(1, effectiveSeverity - 1) as 1 | 2 | 3 | 4;
    }
  }

  const tpl = ARCHETYPE_DEFAULTS[effectiveType];
  const sevScale = 0.65 + effectiveSeverity * 0.35;
  const vitMods =
    typeof params.vitalityLevel === 'number'
      ? computeVitalityBodyModifiers(params.vitalityLevel)
      : { damageTakenScale: 1, bleedRateScale: 1, healSpeedScale: 1 };
  const part = next.parts[params.partId];

  const instantDamage = Math.max(1, Math.round(tpl.instantPartDamage * sevScale * vitMods.damageTakenScale));
  part.health = clamp(part.health - instantDamage, 0, 100);

  const wound: BodyWound = {
    id: `wnd-${Date.now().toString(36).slice(-4)}-${Math.floor(rng() * 9999).toString(36)}`,
    partId: params.partId,
    baseType: effectiveType,
    displayName: (params.displayName || tpl.name).slice(0, 48),
    cause: params.cause.slice(0, 90),
    lodgedObject:
      params.lodgedObject !== undefined ? params.lodgedObject : tpl.defaultLodged ?? null,
    contamination:
      params.contamination !== undefined ? params.contamination : tpl.defaultContamination ?? null,
    severity: effectiveSeverity,
    bleedingRate: Number(
      (tpl.bleedPerHour * sevScale * partDef.bleedMultiplier * vitMods.bleedRateScale).toFixed(1)
    ),
    painLevel: clamp(Math.round(tpl.pain * sevScale), 5, 85),
    infectionLevel: tpl.defaultContamination || params.contamination ? 12 : 0,
    bandaged: false,
    bandageDirty: false,
    bandageHours: 0,
    disinfected: false,
    stitched: false,
    splinted: false,
    hoursToHeal: Math.max(2, Math.round((tpl.hoursToHeal * sevScale) / vitMods.healSpeedScale)),
    createdAtMinute: params.currentMinute ?? 0,
  };

  part.wounds.push(wound);
  const synced = syncBodySummary(next);
  if (synced.deceased && !synced.deathCause) {
    synced.deathCause = `Fatal trauma to ${partDef.label} (${wound.displayName})`;
  }

  return {
    body: synced,
    wound,
    summary: `${wound.displayName} on ${partDef.label}${
      wound.bleedingRate > 0 ? ' (BLEEDING)' : ''
    }${wound.lodgedObject ? ` [lodged: ${wound.lodgedObject}]` : ''}`,
  };
}

/**
 * Applies optional LLM-authored clinical/narrative wound detail (`WOUND_DETAIL:`) onto
 * the newest wound on the specified body part without altering engine severity/bleeding math.
 */
export function applyWoundFlavor(
  body: BodyState,
  partId: BodyPartId,
  displayName: string,
  lodgedObject?: string | null
): BodyState {
  const next = ensureBodyState(body);
  const part = next.parts[partId];
  if (!part || part.wounds.length === 0) return next;
  const latest = part.wounds[part.wounds.length - 1];
  if (displayName.trim().length >= 3) {
    latest.displayName = displayName.trim().slice(0, 48);
  }
  if (lodgedObject && lodgedObject.trim().length >= 2 && !/^none$/i.test(lodgedObject.trim())) {
    latest.lodgedObject = lodgedObject.trim().slice(0, 36);
  }
  return next;
}

export interface TreatWoundResult {
  ok: boolean;
  body: BodyState;
  consumedItemId?: string;
  minutesSpent: number;
  summary: string;
  error?: string;
}

/**
 * Performs a grounded PZ-style medical treatment on a specific body part using a real owned item.
 */
export function treatBodyWound(params: {
  body: BodyState;
  partId: BodyPartId;
  action: MedicalActionKind;
  item?: GearItem | null;
  firstAidLevel?: number;
}): TreatWoundResult {
  const next = ensureBodyState(params.body);
  const part = next.parts[params.partId];
  const partDef = BODY_PART_CATALOG[params.partId];
  const aidBonus = Math.max(0, Math.min(5, params.firstAidLevel ?? 0));

  if (!part || part.wounds.length === 0) {
    return {
      ok: false,
      body: next,
      minutesSpent: 0,
      summary: '',
      error: `No active wounds on ${partDef.label}.`,
    };
  }

  // Pick the most urgent wound on this part that matches the requested treatment
  const target =
    params.action === 'extract'
      ? part.wounds.find((w) => Boolean(w.lodgedObject))
      : params.action === 'splint'
        ? part.wounds.find((w) => w.baseType === 'fracture' && !w.splinted)
        : params.action === 'stitch'
          ? part.wounds.find(
              (w) =>
                (w.baseType === 'deep_wound' || w.baseType === 'projectile' || w.severity >= 3) &&
                !w.stitched &&
                !w.lodgedObject
            )
          : params.action === 'disinfect'
            ? part.wounds.find((w) => !w.disinfected || w.infectionLevel > 0)
            : part.wounds.find((w) => !w.bandaged || w.bandageDirty) ?? part.wounds[0];

  if (!target) {
    return {
      ok: false,
      body: next,
      minutesSpent: 0,
      summary: '',
      error: `${partDef.label} does not need that treatment right now.`,
    };
  }

  let minutesSpent = 8;
  let summary = '';

  const itemTag = params.item?.name ? ` using ${params.item.name}` : '';

  switch (params.action) {
    case 'bandage': {
      const wasDirty = target.bandaged && target.bandageDirty;
      target.bandaged = true;
      target.bandageDirty = false;
      target.bandageHours = 0;
      const isSterile = Boolean(
        params.item && /steril|clean|medical|trauma|antiseptic/i.test(params.item.name)
      );
      if (isSterile) {
        target.disinfected = true;
        target.infectionLevel = Math.max(0, target.infectionLevel - 15);
      }
      minutesSpent = Math.max(4, 9 - aidBonus);
      summary = wasDirty
        ? `Replaced dirty dressing on ${partDef.label} (${target.displayName})${itemTag}.`
        : `Bandaged ${target.displayName} on ${partDef.label}${itemTag} (bleeding stopped).`;
      break;
    }
    case 'disinfect': {
      target.disinfected = true;
      target.contamination = null;
      target.infectionLevel = Math.max(0, target.infectionLevel - (35 + aidBonus * 8));
      minutesSpent = 5;
      summary = `Disinfected ${target.displayName} on ${partDef.label}${itemTag}.`;
      break;
    }
    case 'extract': {
      const obj = target.lodgedObject || 'debris';
      target.lodgedObject = null;
      target.bandaged = false; // Must re-bandage after extraction
      target.painLevel = clamp(target.painLevel + 6, 0, 90);
      minutesSpent = Math.max(6, 14 - aidBonus);
      summary = `Extracted ${obj} from ${target.displayName} on ${partDef.label}${itemTag} — ready to disinfect & bandage.`;
      break;
    }
    case 'stitch': {
      target.stitched = true;
      target.bleedingRate = Math.max(0, Number((target.bleedingRate * 0.15).toFixed(1)));
      target.hoursToHeal = Math.max(8, Math.round(target.hoursToHeal * 0.65));
      minutesSpent = Math.max(10, 18 - aidBonus * 2);
      summary = `Stitched ${target.displayName} on ${partDef.label}${itemTag}.`;
      break;
    }
    case 'splint': {
      target.splinted = true;
      target.hoursToHeal = Math.max(24, Math.round(target.hoursToHeal * 0.72));
      minutesSpent = Math.max(8, 15 - aidBonus);
      summary = `Splinted ${target.displayName} on ${partDef.label}${itemTag}.`;
      break;
    }
    case 'painkiller': {
      for (const pId of BODY_PART_ORDER) {
        for (const w of next.parts[pId].wounds) {
          w.painLevel = Math.max(4, Math.round(w.painLevel * 0.55));
        }
      }
      minutesSpent = 2;
      summary = `Took ${params.item?.name || 'painkillers'} — throbbing wound pain dulled.`;
      break;
    }
  }

  return {
    ok: true,
    body: syncBodySummary(next),
    consumedItemId: params.item?.id,
    minutesSpent,
    summary,
  };
}

/**
 * Advances all 17 body parts and active wounds over `minutes` of simulated world time:
 * - Untreated bleeding drains health (can cause Incapacitation & Death!)
 * - Clean bandages turn dirty after ~6h (faster when soaked)
 * - Dirty/contaminated wounds accumulate infection
 * - Properly treated wounds slowly heal over hours and archive severe scars
 */
export function tickBodyOverMinutes(
  body: BodyState,
  minutes: number,
  options: {
    sleeping?: boolean;
    wetness?: number;
    hypothermic?: boolean;
    starving?: boolean;
    dehydrated?: boolean;
    firstAidRecoveryMult?: number;
  } = {}
): { body: BodyState; events: string[] } {
  const next = ensureBodyState(body);
  if (next.deceased || minutes <= 0) {
    return { body: next, events: [] };
  }

  const hours = minutes / 60;
  const events: string[] = [];
  const wetness = clamp(options.wetness ?? 0, 0, 100);
  const healMult =
    (options.sleeping ? 1.55 : 1.0) *
    (options.starving || options.dehydrated ? 0.45 : 1.0) *
    (options.firstAidRecoveryMult ?? 1.0);

  let totalBleedDamage = 0;

  for (const partId of BODY_PART_ORDER) {
    const part = next.parts[partId];
    const partDef = BODY_PART_CATALOG[partId];
    const surviving: BodyWound[] = [];

    for (const w of part.wounds) {
      // 1. Active bleeding when unbandaged
      if (!w.bandaged && w.bleedingRate > 0) {
        const bleedLoss = w.bleedingRate * hours;
        part.health = clamp(part.health - bleedLoss * 0.7, 0, 100);
        totalBleedDamage += bleedLoss;
      }

      // 2. Bandage aging -> dirty after ~6h (faster if soaked)
      if (w.bandaged) {
        w.bandageHours += hours * (wetness > 60 ? 1.6 : 1.0);
        if (!w.bandageDirty && w.bandageHours >= 6) {
          w.bandageDirty = true;
          events.push(`Bandage on ${partDef.label} is soaked dirty — needs changing.`);
        }
      }

      // 3. Wound infection progression
      const infRisk =
        (w.bandageDirty ? 7 : 0) +
        (w.contamination ? 6 : 0) +
        (!w.bandaged && !w.disinfected && w.bleedingRate > 0 ? 4 : 0) +
        (w.lodgedObject ? 5 : 0);
      if (infRisk > 0) {
        w.infectionLevel = clamp(w.infectionLevel + infRisk * hours, 0, 100);
      } else if (w.disinfected && w.infectionLevel > 0) {
        w.infectionLevel = clamp(w.infectionLevel - 5 * hours, 0, 100);
      }

      // Severe infection damages part slowly
      if (w.infectionLevel >= 55) {
        part.health = clamp(part.health - 2.5 * hours, 0, 100);
      }

      // 4. Healing progress (blocked by lodged objects or unbandaged heavy bleeding)
      const canHeal =
        !w.lodgedObject &&
        (w.bandaged || w.stitched || w.splinted || w.bleedingRate <= 2);
      if (canHeal) {
        const dirtyPenalty = w.bandageDirty ? 0.35 : 1.0;
        const splintMult = w.baseType === 'fracture' && !w.splinted ? 0.25 : 1.0;
        w.hoursToHeal -= hours * healMult * dirtyPenalty * splintMult;
        if (part.health < 100 && !w.bandageDirty) {
          part.health = clamp(part.health + 3.2 * hours * healMult, 0, 100);
        }
      }

      if (w.hoursToHeal <= 0) {
        if (w.severity >= 3) {
          part.scars = [...(part.scars ?? []).slice(-3), `Healed ${w.displayName}`];
        }
        events.push(`${w.displayName} on ${partDef.label} has healed.`);
      } else {
        surviving.push(w);
      }
    }

    part.wounds = surviving;

    // Gradual baseline part recovery if no open wounds remain
    if (part.wounds.length === 0 && part.health < 100 && !options.starving && !options.dehydrated) {
      part.health = clamp(part.health + 5 * hours * healMult, 0, 100);
    }
  }

  // Systemic blood loss drains overall body parts evenly (matches PZ blood-loss lethality)
  if (totalBleedDamage > 0) {
    const perPart = (totalBleedDamage * 0.45) / BODY_PART_ORDER.length;
    for (const partId of BODY_PART_ORDER) {
      next.parts[partId].health = clamp(next.parts[partId].health - perPart, 0, 100);
    }
  }

  // Systemic hypothermia / starvation / dehydration organ stress
  const systemicDrain =
    (options.hypothermic ? 6 : 0) +
    (options.starving ? 3 : 0) +
    (options.dehydrated ? 5 : 0);
  if (systemicDrain > 0) {
    const drain = systemicDrain * hours;
    for (const partId of BODY_PART_ORDER) {
      next.parts[partId].health = clamp(next.parts[partId].health - drain, 0, 100);
    }
  }

  const synced = syncBodySummary(next);
  if (synced.deceased && !body.deceased) {
    synced.deathCause =
      totalBleedDamage > 0
        ? 'Bled to death from untreated wounds'
        : options.hypothermic
          ? 'Succumbed to severe hypothermia'
          : options.dehydrated
            ? 'Died of severe dehydration'
            : 'Succumbed to critical injuries';
    events.push(`DECEASED: ${synced.deathCause}.`);
  }

  return { body: synced, events };
}

/**
 * Functional limb impairment: injured hands/arms penalize combat/craft/scavenge,
 * injured legs/feet penalize athletics/escape & slow room travel.
 */
export function computeBodyImpairment(
  body: BodyState | undefined,
  category?: string | null
): { rollPenalty: number; travelTimeMultiplier: number; notes: string[] } {
  if (!body) return { rollPenalty: 0, travelTimeMultiplier: 1, notes: [] };

  let armImpaired = false;
  let legImpaired = false;
  let headTorsoImpaired = false;

  for (const partId of BODY_PART_ORDER) {
    const part = body.parts[partId];
    if (!part) continue;
    const activeInjury = part.wounds.length > 0 || part.health < 70;
    if (!activeInjury) continue;
    const region = BODY_PART_CATALOG[partId].region;
    if (region === 'upper_limb') armImpaired = true;
    else if (region === 'lower_limb') legImpaired = true;
    else headTorsoImpaired = true;
  }

  const cat = (category || '').toLowerCase();
  let rollPenalty = 0;
  const notes: string[] = [];

  if (
    armImpaired &&
    (!cat || /(combat|craft|tech|breach|scavenge|survival|medical|first)/.test(cat))
  ) {
    rollPenalty -= 1;
    notes.push('Injured arm/hand (-1)');
  }
  if (legImpaired && /(athletics|stealth|climb|flee|escape|dodge|combat)/.test(cat)) {
    rollPenalty -= 1;
    notes.push('Injured leg/foot (-1)');
  }
  if (headTorsoImpaired && body.overallHealth < 65) {
    rollPenalty -= 1;
    notes.push('Core trauma (-1)');
  }

  return {
    rollPenalty: Math.max(-2, rollPenalty),
    travelTimeMultiplier: legImpaired ? 1.55 : 1.0,
    notes,
  };
}

/**
 * Resolves exact PZ atlas sprite layers for a body part's wounds (matching ProjectHoomans
 * `PNC_CharacterWindow_Health_Body.lua` & PZ `UI_BodyPart.java` layer ordering).
 */
export function resolveBodyPartOverlaySprites(
  sex: 'male' | 'female',
  part: BodyPartState,
  availableSprites: Record<string, unknown>
): { spriteName: string; alpha: number }[] {
  const def = BODY_PART_CATALOG[part.partId];
  const suffix = def.damageSuffix;
  const prefix = `${sex}_`;
  const layers: { spriteName: string; alpha: number }[] = [];
  const pushIfExists = (name: string, alpha = 1) => {
    if (availableSprites[name]) {
      layers.push({ spriteName: name, alpha });
      return true;
    }
    return false;
  };

  if (part.wounds.length === 0) return layers;

  const anyBandagedClean = part.wounds.some((w) => w.bandaged && !w.bandageDirty);
  const anyBandagedDirty = part.wounds.some((w) => w.bandaged && w.bandageDirty);
  const anyBandaged = anyBandagedClean || anyBandagedDirty;
  const maxInf = Math.max(...part.wounds.map((w) => w.infectionLevel));

  // Layer 1: Infection glow when unbandaged
  if (!anyBandaged && maxInf >= 20) {
    pushIfExists(`${prefix}infection_${suffix}`, clamp(maxInf / 100, 0.35, 1));
  }

  // Layer 2: Primary dressing or wound graphic
  if (anyBandagedDirty) {
    pushIfExists(`${prefix}bandagedirty_${suffix}`, 1);
  } else if (anyBandagedClean) {
    pushIfExists(`${prefix}bandage_${suffix}`, 1);
  } else if (part.wounds.some((w) => w.stitched)) {
    pushIfExists(`${prefix}stitches_${suffix}`, 1);
  } else if (part.wounds.some((w) => w.baseType === 'bite')) {
    pushIfExists(`${prefix}bite_${suffix}`, 1);
  } else if (part.wounds.some((w) => w.baseType === 'deep_wound')) {
    pushIfExists(`${prefix}deepwound_${suffix}`, 1);
  } else if (part.wounds.some((w) => w.baseType === 'scratch' || w.baseType === 'laceration')) {
    pushIfExists(`${prefix}scratch_${suffix}`, 1);
  }

  // Layer 3: Splint or Fracture
  if (part.wounds.some((w) => w.splinted)) {
    pushIfExists(`${prefix}splint_${suffix}`, 1);
  } else if (part.wounds.some((w) => w.baseType === 'fracture')) {
    if (!pushIfExists(`${prefix}bones_${suffix}`, 1)) {
      pushIfExists(`${prefix}bone_${suffix}`, 1);
    }
  }

  // Layer 4-6: Embedded Glass, Projectile, Burn (when unbandaged)
  if (!anyBandaged) {
    if (part.wounds.some((w) => w.baseType === 'embedded' || Boolean(w.lodgedObject && w.baseType !== 'projectile'))) {
      if (!pushIfExists(`${prefix}glass_${suffix}`, 1)) {
        pushIfExists(`${prefix}deepwound_${suffix}`, 1);
      }
    }
    if (part.wounds.some((w) => w.baseType === 'projectile')) {
      pushIfExists(`${prefix}bullet_${suffix}`, 1);
    }
    if (part.wounds.some((w) => w.baseType === 'burn')) {
      pushIfExists(`${prefix}burn_${suffix}`, 1);
    }
  }

  // Fallback for blunt bruises or parts missing a specific overlay
  if (layers.length === 0) {
    pushIfExists(`${prefix}scratch_${suffix}`, 0.55);
  }

  return layers;
}
