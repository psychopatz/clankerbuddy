import type {
  CampaignMap,
  CampaignMapNode,
  CharacterProfile,
  FacilityCategory,
  FacilityModifiers,
  FacilityUpgradePart,
  GearItem,
  RoomBaseState,
  RoomEnemy,
  RoomFacilityInstance,
  SkillId,
  WorldConfig,
  WorldFacilityDef,
  WorldGoalDef,
  WorldSchema,
  WorldWeather,
} from '../../types/rpg';
import { sanitizeUiIconSpec } from './svgSanitize';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function slugId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

const VALID_CATEGORIES = new Set<FacilityCategory>([
  'rest',
  'heat',
  'craft',
  'storage',
  'water',
  'power',
  'medical',
  'defense',
  'comms',
  'food',
  'custom',
]);

/**
 * Genre-agnostic built-in facility catalog (automatically used when a scenario does not
 * provide its own custom `schema.facilities[]`, or merged cleanly alongside custom ones).
 */
export const DEFAULT_FACILITY_CATALOG: WorldFacilityDef[] = [
  {
    id: 'bedding',
    name: 'Sleeping Quarters',
    description: 'Proper bedding that speeds fatigue recovery and natural overnight healing.',
    icon: { kind: 'emoji', value: '🛏️' },
    category: 'rest',
    maxLevel: 3,
    buildCostMoney: 35,
    buildIngredientTags: ['cloth', 'material'],
    upgradeParts: [
      {
        level: 2,
        itemName: 'Insulated Thermal Blanket',
        icon: { kind: 'emoji', value: '🧣' },
        searchHint: 'Check residential homes, motels, or clinics.',
        placeTag: 'house',
      },
      {
        level: 3,
        itemName: 'Reinforced Cot Frame',
        icon: { kind: 'emoji', value: '🛏️' },
        searchHint: 'Check hospitals, shelters, or barracks.',
        placeTag: 'hospital',
      },
    ],
    modifiers: {
      restRecoveryBonus: 0.25,
    },
  },
  {
    id: 'hearth',
    name: 'Stove & Hearth',
    description: 'Provides reliable warmth for drying clothes, boiling water, and cooking.',
    icon: { kind: 'emoji', value: '🔥' },
    category: 'heat',
    maxLevel: 2,
    buildCostMoney: 45,
    buildIngredientTags: ['metal', 'scrap', 'fuel', 'material'],
    upgradeParts: [
      {
        level: 2,
        itemName: 'Cast-Iron Flue Pipe',
        icon: { kind: 'emoji', value: '🔩' },
        searchHint: 'Check workshops, garages, or hardware stores.',
        placeTag: 'warehouse',
      },
    ],
    modifiers: {
      providesHeat: true,
      restRecoveryBonus: 0.1,
    },
  },
  {
    id: 'workbench',
    name: 'Workbench',
    description: 'Improves mechanical crafting & repairs worn gear and tools.',
    icon: { kind: 'emoji', value: '🔧' },
    category: 'craft',
    maxLevel: 3,
    buildCostMoney: 55,
    buildIngredientTags: ['wood', 'scrap', 'tool', 'material'],
    upgradeParts: [
      {
        level: 2,
        itemName: 'Heavy-Duty Bench Vise',
        icon: { kind: 'emoji', value: '🗜️' },
        searchHint: 'Check auto shops, garages, or industrial depots.',
        placeTag: 'garage',
      },
      {
        level: 3,
        itemName: 'Precision Tool Chest',
        icon: { kind: 'emoji', value: '🧰' },
        searchHint: 'Check industrial facilities or engineering bays.',
        placeTag: 'industrial',
      },
    ],
    modifiers: {
      skillRollBonus: { mechanics: 1 },
    },
  },
  {
    id: 'stash_locker',
    name: 'Storage Locker',
    description: 'Expands persistent safehouse stash capacity for heavy supplies.',
    icon: { kind: 'emoji', value: '📦' },
    category: 'storage',
    maxLevel: 3,
    buildCostMoney: 30,
    buildIngredientTags: ['wood', 'scrap', 'material'],
    upgradeParts: [
      {
        level: 2,
        itemName: 'Reinforced Padlock Set',
        icon: { kind: 'emoji', value: '🔒' },
        searchHint: 'Check hardware stores, offices, or police stations.',
        placeTag: 'store',
      },
    ],
    modifiers: {
      stashCapacityBonus: 12,
    },
  },
  {
    id: 'water_collector',
    name: 'Rain Collector',
    description: 'Passively collects drinkable water into your stash whenever it rains.',
    icon: { kind: 'emoji', value: '🪣' },
    category: 'water',
    maxLevel: 2,
    buildCostMoney: 40,
    buildIngredientTags: ['tarp', 'cloth', 'container', 'material'],
    upgradeParts: [
      {
        level: 2,
        itemName: 'Activated Carbon Filter',
        icon: { kind: 'emoji', value: '🧪' },
        searchHint: 'Check pharmacies, clinics, or outdoor stores.',
        placeTag: 'pharmacy',
      },
    ],
    modifiers: {
      producesItemName: 'Collected Water',
      producesEveryHours: 6,
      producesRequiresWeather: 'rain',
    },
  },
  {
    id: 'power_rig',
    name: 'Power & Lighting Rig',
    description: 'Keeps the safehouse brightly lit at night and powers equipment.',
    icon: { kind: 'emoji', value: '⚡' },
    category: 'power',
    maxLevel: 3,
    buildCostMoney: 85,
    buildIngredientTags: ['wire', 'battery', 'scrap', 'material'],
    upgradeParts: [
      {
        level: 2,
        itemName: 'Deep-Cycle Marine Battery',
        icon: { kind: 'emoji', value: '🔋' },
        searchHint: 'Check docks, gas stations, or auto repair shops.',
        placeTag: 'gas',
      },
      {
        level: 3,
        itemName: 'Solar Inverter Panel',
        icon: { kind: 'emoji', value: '☀️' },
        searchHint: 'Check rooftops, warehouses, or utility stations.',
        placeTag: 'warehouse',
      },
    ],
    modifiers: {
      providesLight: true,
      noisePerHour: 4,
      grantsFlag: 'safehouse_powered',
    },
  },
  {
    id: 'perimeter_defense',
    name: 'Perimeter Defense',
    description: 'Lowers ambush chance and automatically damages pursuers hitting the barricade.',
    icon: { kind: 'emoji', value: '🛡️' },
    category: 'defense',
    maxLevel: 3,
    buildCostMoney: 75,
    buildIngredientTags: ['metal', 'scrap', 'wire', 'material'],
    upgradeParts: [
      {
        level: 2,
        itemName: 'Motion Sensor Trigger',
        icon: { kind: 'emoji', value: '📡' },
        searchHint: 'Check police stations, security posts, or electronics shops.',
        placeTag: 'police',
      },
      {
        level: 3,
        itemName: 'Automated Turret Core',
        icon: { kind: 'emoji', value: '🎯' },
        searchHint: 'Check military checkpoints, armories, or depots.',
        placeTag: 'military',
      },
    ],
    modifiers: {
      encounterChanceMod: -22,
      barricadeDefenseBonus: 1,
      grantsFlag: 'perimeter_armed',
    },
  },
];

export function sanitizeFacilityDef(raw: unknown): WorldFacilityDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 36) : '';
  if (!name) return null;
  const id = slugId(typeof r.id === 'string' && r.id.trim() ? r.id : name) || `fac_${Date.now().toString(36)}`;
  const rawCat = typeof r.category === 'string' ? r.category.trim().toLowerCase() : 'custom';
  const category: FacilityCategory = VALID_CATEGORIES.has(rawCat as FacilityCategory)
    ? (rawCat as FacilityCategory)
    : 'custom';
  const rawMax = Number(r.maxLevel);
  const maxLevel: 1 | 2 | 3 = rawMax >= 3 ? 3 : rawMax === 1 ? 1 : 2;
  const buildCostMoney = Number.isFinite(Number(r.buildCostMoney))
    ? clamp(Math.round(Number(r.buildCostMoney)), 0, 9999)
    : 50;
  const buildIngredientTags = Array.isArray(r.buildIngredientTags)
    ? r.buildIngredientTags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().toLowerCase().slice(0, 24))
        .slice(0, 5)
    : undefined;

  const upgradeParts: FacilityUpgradePart[] | undefined = Array.isArray(r.upgradeParts)
    ? r.upgradeParts
        .map((p): FacilityUpgradePart | null => {
          if (!p || typeof p !== 'object') return null;
          const pr = p as Record<string, unknown>;
          const itemName = typeof pr.itemName === 'string' ? pr.itemName.trim().slice(0, 44) : '';
          if (!itemName) return null;
          const lv: 2 | 3 = Number(pr.level) === 3 ? 3 : 2;
          return {
            level: lv,
            itemName,
            icon: sanitizeUiIconSpec(pr.icon) ?? { kind: 'emoji', value: '⚙️' },
            searchHint:
              typeof pr.searchHint === 'string' && pr.searchHint.trim()
                ? pr.searchHint.trim().slice(0, 96)
                : 'Search distant unvisited locations across the map.',
            ...(typeof pr.placeTag === 'string' && pr.placeTag.trim()
              ? { placeTag: pr.placeTag.trim().toLowerCase().slice(0, 24) }
              : {}),
          };
        })
        .filter((x): x is FacilityUpgradePart => Boolean(x))
        .slice(0, 2)
    : undefined;

  let modifiers: FacilityModifiers | undefined;
  if (r.modifiers && typeof r.modifiers === 'object') {
    const m = r.modifiers as Record<string, unknown>;
    const cleanMod: FacilityModifiers = {};
    if (Number.isFinite(Number(m.encounterChanceMod))) {
      cleanMod.encounterChanceMod = clamp(Math.round(Number(m.encounterChanceMod)), -40, 40);
    }
    if (Number.isFinite(Number(m.barricadeDefenseBonus))) {
      cleanMod.barricadeDefenseBonus = clamp(Math.round(Number(m.barricadeDefenseBonus)), 0, 5);
    }
    if (Number.isFinite(Number(m.restRecoveryBonus))) {
      cleanMod.restRecoveryBonus = clamp(Number(m.restRecoveryBonus), 0, 1.5);
    }
    if (Number.isFinite(Number(m.stashCapacityBonus))) {
      cleanMod.stashCapacityBonus = clamp(Math.round(Number(m.stashCapacityBonus)), 0, 50);
    }
    if (m.skillRollBonus && typeof m.skillRollBonus === 'object') {
      const sb: Partial<Record<SkillId, number>> = {};
      for (const [k, v] of Object.entries(m.skillRollBonus as Record<string, unknown>)) {
        if (Number.isFinite(Number(v)) && Number(v) !== 0) {
          sb[k as SkillId] = clamp(Math.round(Number(v)), -2, 3);
        }
      }
      if (Object.keys(sb).length > 0) cleanMod.skillRollBonus = sb;
    }
    if (m.hourlyMeterDeltas && typeof m.hourlyMeterDeltas === 'object') {
      const hm: Record<string, number> = {};
      for (const [k, v] of Object.entries(m.hourlyMeterDeltas as Record<string, unknown>)) {
        if (Number.isFinite(Number(v)) && Number(v) !== 0) {
          hm[slugId(k)] = clamp(Math.round(Number(v)), -25, 25);
        }
      }
      if (Object.keys(hm).length > 0) cleanMod.hourlyMeterDeltas = hm;
    }
    if (typeof m.producesItemName === 'string' && m.producesItemName.trim()) {
      cleanMod.producesItemName = m.producesItemName.trim().slice(0, 36);
      cleanMod.producesEveryHours = Number.isFinite(Number(m.producesEveryHours))
        ? clamp(Math.round(Number(m.producesEveryHours)), 1, 72)
        : 12;
      if (typeof m.producesRequiresWeather === 'string' && m.producesRequiresWeather.trim()) {
        cleanMod.producesRequiresWeather = m.producesRequiresWeather.trim().toLowerCase().slice(0, 24);
      }
    }
    if (m.providesHeat === true) cleanMod.providesHeat = true;
    if (m.providesLight === true) cleanMod.providesLight = true;
    if (Number.isFinite(Number(m.noisePerHour))) {
      cleanMod.noisePerHour = clamp(Math.round(Number(m.noisePerHour)), -15, 30);
    }
    if (typeof m.grantsFlag === 'string' && m.grantsFlag.trim()) {
      cleanMod.grantsFlag = slugId(m.grantsFlag);
    }
    if (Object.keys(cleanMod).length > 0) modifiers = cleanMod;
  }

  return {
    id,
    name,
    description:
      typeof r.description === 'string' && r.description.trim()
        ? r.description.trim().slice(0, 140)
        : `${name} facility.`,
    icon: sanitizeUiIconSpec(r.icon) ?? { kind: 'emoji', value: '🏗️' },
    category,
    maxLevel,
    buildCostMoney,
    ...(buildIngredientTags && buildIngredientTags.length > 0 ? { buildIngredientTags } : {}),
    ...(upgradeParts && upgradeParts.length > 0 ? { upgradeParts } : {}),
    ...(modifiers ? { modifiers } : {}),
  };
}

export function getActiveFacilityCatalog(schema?: WorldSchema | null): WorldFacilityDef[] {
  const custom = schema?.facilities ?? [];
  if (custom.length >= 3) return custom;
  if (custom.length === 0) return DEFAULT_FACILITY_CATALOG;
  const customIds = new Set(custom.map((f) => f.id));
  return [...custom, ...DEFAULT_FACILITY_CATALOG.filter((d) => !customIds.has(d.id))];
}

export interface AggregatedRoomModifiers {
  encounterChanceMod: number;
  barricadeDefenseBonus: number;
  restRecoveryBonus: number;
  skillRollBonus: Partial<Record<SkillId, number>>;
  stashCapacity: number;
  hourlyMeterDeltas: Record<string, number>;
  providesHeat: boolean;
  providesLight: boolean;
  noisePerHour: number;
  grantedFlags: string[];
}

export function computeRoomFacilityModifiers(
  node: CampaignMapNode | undefined | null,
  catalog: WorldFacilityDef[]
): AggregatedRoomModifiers {
  const out: AggregatedRoomModifiers = {
    encounterChanceMod: 0,
    barricadeDefenseBonus: 0,
    restRecoveryBonus: 0,
    skillRollBonus: {},
    stashCapacity: 16,
    hourlyMeterDeltas: {},
    providesHeat: false,
    providesLight: false,
    noisePerHour: 0,
    grantedFlags: [],
  };
  if (!node?.base) return out;

  const byId = new Map(catalog.map((d) => [d.id, d]));
  for (const inst of node.base.facilities) {
    if (inst.condition <= 10) continue; // broken facility provides no active bonuses until repaired
    const def = byId.get(inst.facilityId);
    const mod = def?.modifiers;
    if (!mod) continue;
    const lv = inst.level;
    if (mod.encounterChanceMod) out.encounterChanceMod += mod.encounterChanceMod * lv;
    if (mod.barricadeDefenseBonus) out.barricadeDefenseBonus += mod.barricadeDefenseBonus * lv;
    if (mod.restRecoveryBonus) out.restRecoveryBonus += mod.restRecoveryBonus * lv;
    if (mod.stashCapacityBonus) out.stashCapacity += mod.stashCapacityBonus * lv;
    if (mod.providesHeat) out.providesHeat = true;
    if (mod.providesLight) out.providesLight = true;
    if (mod.noisePerHour) out.noisePerHour += mod.noisePerHour;
    if (mod.grantsFlag && !out.grantedFlags.includes(mod.grantsFlag)) {
      out.grantedFlags.push(mod.grantsFlag);
    }
    if (mod.skillRollBonus) {
      for (const [k, v] of Object.entries(mod.skillRollBonus)) {
        if (typeof v === 'number') {
          const sk = k as SkillId;
          out.skillRollBonus[sk] = (out.skillRollBonus[sk] ?? 0) + v * lv;
        }
      }
    }
    if (mod.hourlyMeterDeltas) {
      for (const [mid, d] of Object.entries(mod.hourlyMeterDeltas)) {
        out.hourlyMeterDeltas[mid] = (out.hourlyMeterDeltas[mid] ?? 0) + d * lv;
      }
    }
  }
  return out;
}

export function claimSafehouse(params: {
  map: CampaignMap;
  nodeId: string;
  actor: CharacterProfile;
  ownership?: RoomBaseState['ownership'];
  linkedBillId?: string;
}): { ok: boolean; map: CampaignMap; error?: string; summary: string } {
  const { map, nodeId, actor, ownership = 'claimed', linkedBillId } = params;
  const node = map.nodes.find((n) => n.id === nodeId);
  if (!node) return { ok: false, map, error: 'Location not found.', summary: '' };
  if (node.shelter === 'outdoor') {
    return {
      ok: false,
      map,
      error: 'Cannot claim an open outdoor location — find an indoor or covered building.',
      summary: '',
    };
  }
  const activeHostiles = (node.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);
  if (activeHostiles.length > 0) {
    return {
      ok: false,
      map,
      error: 'Clear active hostiles before claiming this building as a safehouse.',
      summary: '',
    };
  }
  if (node.base) {
    return { ok: false, map, error: 'This building is already a claimed safehouse.', summary: '' };
  }

  const base: RoomBaseState = {
    ownership,
    claimedByAccountId: actor.accountId,
    claimedByName: actor.name,
    condition: node.roofIntact === false ? 55 : node.windowsBroken ? 72 : 90,
    barricade: node.windowsBroken ? 15 : 35,
    stash: [],
    facilities: [],
    ...(linkedBillId ? { linkedBillId } : {}),
  };

  const nextMap: CampaignMap = {
    ...map,
    nodes: map.nodes.map((n) => (n.id === nodeId ? { ...n, base, cleared: true } : n)),
  };
  return {
    ok: true,
    map: nextMap,
    summary: `${actor.name} claimed ${node.title} as a safehouse (Condition ${base.condition}%, Barricade ${base.barricade}%).`,
  };
}

function findMatchingGearIndex(gear: GearItem[], tagsOrName: string[]): number {
  const needles = tagsOrName.map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (needles.length === 0) return -1;
  return gear.findIndex((g) => {
    const nameLow = g.name.toLowerCase();
    const gTags = (g.tags ?? []).map((t) => t.toLowerCase());
    return needles.some(
      (n) => nameLow.includes(n) || gTags.includes(n) || (n === 'material' && g.kind === 'material')
    );
  });
}

function consumeOneGearAt(gear: GearItem[], idx: number): GearItem[] {
  return gear
    .map((g, i) => {
      if (i !== idx) return g;
      if (g.uses !== undefined && g.uses > 1) return { ...g, uses: g.uses - 1 };
      return null;
    })
    .filter((g): g is GearItem => Boolean(g));
}

export function repairSafehouse(params: {
  map: CampaignMap;
  nodeId: string;
  actor: CharacterProfile;
  target: 'condition' | 'barricade';
  paymentMode: 'materials' | 'money';
}): { ok: boolean; map: CampaignMap; actor: CharacterProfile; minutesSpent: number; error?: string; summary: string } {
  const { map, nodeId, actor, target, paymentMode } = params;
  const node = map.nodes.find((n) => n.id === nodeId);
  if (!node?.base) {
    return { ok: false, map, actor, minutesSpent: 0, error: 'Claim this building as a safehouse first.', summary: '' };
  }

  const currentVal = target === 'condition' ? node.base.condition : node.base.barricade;
  if (currentVal >= 100 && !node.windowsBroken && node.roofIntact !== false) {
    return {
      ok: false,
      map,
      actor,
      minutesSpent: 0,
      error: `${target === 'condition' ? 'Building condition' : 'Barricade'} is already at 100%.`,
      summary: '',
    };
  }

  let nextActor = { ...actor };
  const moneyCost = target === 'barricade' ? 20 : 25;
  if (paymentMode === 'money') {
    const wallet = actor.wallet ?? 0;
    if (wallet < moneyCost) {
      return {
        ok: false,
        map,
        actor,
        minutesSpent: 0,
        error: `Need ${moneyCost} funds to hire/buy supplies (have ${wallet}).`,
        summary: '',
      };
    }
    nextActor = { ...actor, wallet: wallet - moneyCost };
  } else {
    // Check pack OR safehouse stash for repair materials
    const packIdx = findMatchingGearIndex(actor.gear, ['wood', 'plank', 'scrap', 'tape', 'cloth', 'material']);
    if (packIdx >= 0) {
      const nextGear = consumeOneGearAt(actor.gear, packIdx);
      nextActor = { ...actor, gear: nextGear, inventory: nextGear.map((g) => g.name) };
    } else {
      const stashIdx = findMatchingGearIndex(node.base.stash, ['wood', 'plank', 'scrap', 'tape', 'cloth', 'material']);
      if (stashIdx < 0) {
        return {
          ok: false,
          map,
          actor,
          minutesSpent: 0,
          error: 'No repair materials (scrap/wood/cloth) in pack or stash — scavenge or pay with funds.',
          summary: '',
        };
      }
      // Consume from stash below
      const nextStash = consumeOneGearAt(node.base.stash, stashIdx);
      node.base = { ...node.base, stash: nextStash };
    }
  }

  const boost = 25;
  const nextBase: RoomBaseState = {
    ...node.base,
    condition: target === 'condition' ? clamp(node.base.condition + boost, 0, 100) : node.base.condition,
    barricade: target === 'barricade' ? clamp(node.base.barricade + boost, 0, 100) : node.base.barricade,
    // Also restore damaged facility conditions when repairing structure
    facilities:
      target === 'condition'
        ? node.base.facilities.map((f) => ({ ...f, condition: clamp(f.condition + 20, 0, 100) }))
        : node.base.facilities,
  };

  const nextMap: CampaignMap = {
    ...map,
    nodes: map.nodes.map((n) =>
      n.id === nodeId
        ? {
            ...n,
            base: nextBase,
            ...(target === 'condition' && nextBase.condition >= 60 ? { roofIntact: true } : {}),
            ...(target === 'barricade' && nextBase.barricade >= 40 ? { windowsBroken: false } : {}),
            noiseLevel: clamp((n.noiseLevel ?? 0) + (target === 'barricade' ? 14 : 8), 0, 100),
          }
        : n
    ),
  };

  return {
    ok: true,
    map: nextMap,
    actor: nextActor,
    minutesSpent: 25,
    summary:
      target === 'barricade'
        ? `${actor.name} reinforced ${node.title}'s barricade to ${nextBase.barricade}% (+25m).`
        : `${actor.name} repaired ${node.title}'s structure to ${nextBase.condition}% (+25m).`,
  };
}

export function buildOrUpgradeFacility(params: {
  map: CampaignMap;
  nodeId: string;
  actor: CharacterProfile;
  facilityDef: WorldFacilityDef;
  paymentMode: 'materials' | 'money';
  catalog: WorldFacilityDef[];
}): {
  ok: boolean;
  map: CampaignMap;
  actor: CharacterProfile;
  minutesSpent: number;
  builtLevel?: 1 | 2 | 3;
  error?: string;
  summary: string;
} {
  const { map, nodeId, actor, facilityDef, paymentMode, catalog } = params;
  const node = map.nodes.find((n) => n.id === nodeId);
  if (!node?.base) {
    return { ok: false, map, actor, minutesSpent: 0, error: 'Claim this building as a safehouse first.', summary: '' };
  }

  const existing = node.base.facilities.find((f) => f.facilityId === facilityDef.id);
  const nextLevel = (existing ? existing.level + 1 : 1) as 1 | 2 | 3;
  if (existing && existing.level >= facilityDef.maxLevel) {
    return {
      ok: false,
      map,
      actor,
      minutesSpent: 0,
      error: `${facilityDef.name} is already at max level (Lv${facilityDef.maxLevel}).`,
      summary: '',
    };
  }

  let nextActor = { ...actor };
  let nextStash = [...node.base.stash];

  if (nextLevel >= 2) {
    // Lv2 / Lv3 requires the planted MacGuffin Upgrade Part (if defined) OR higher Cash/Materials
    const reqPart = facilityDef.upgradeParts?.find((p) => p.level === nextLevel);
    if (reqPart) {
      const packIdx = findMatchingGearIndex(actor.gear, [reqPart.itemName]);
      const stashIdx = findMatchingGearIndex(nextStash, [reqPart.itemName]);
      if (packIdx >= 0) {
        const nextGear = consumeOneGearAt(actor.gear, packIdx);
        nextActor = { ...actor, gear: nextGear, inventory: nextGear.map((g) => g.name) };
      } else if (stashIdx >= 0) {
        nextStash = consumeOneGearAt(nextStash, stashIdx);
      } else {
        return {
          ok: false,
          map,
          actor,
          minutesSpent: 0,
          error: `Requires "${reqPart.itemName}" to upgrade to Lv${nextLevel}. Click "Track Part" to locate it on the map!`,
          summary: '',
        };
      }
    } else if (paymentMode === 'money') {
      const cost = facilityDef.buildCostMoney * nextLevel;
      if ((actor.wallet ?? 0) < cost) {
        return { ok: false, map, actor, minutesSpent: 0, error: `Need ${cost} funds for Lv${nextLevel}.`, summary: '' };
      }
      nextActor = { ...actor, wallet: (actor.wallet ?? 0) - cost };
    }
  } else {
    // Lv1: supports BOTH Cash/Gold purchasing AND scavenged materials!
    if (paymentMode === 'money') {
      const cost = facilityDef.buildCostMoney;
      if ((actor.wallet ?? 0) < cost) {
        return {
          ok: false,
          map,
          actor,
          minutesSpent: 0,
          error: `Need ${cost} funds to buy/install ${facilityDef.name} (have ${actor.wallet ?? 0}).`,
          summary: '',
        };
      }
      nextActor = { ...actor, wallet: (actor.wallet ?? 0) - cost };
    } else {
      const tags = facilityDef.buildIngredientTags?.length
        ? facilityDef.buildIngredientTags
        : ['scrap', 'material'];
      const packIdx = findMatchingGearIndex(actor.gear, tags);
      const stashIdx = findMatchingGearIndex(nextStash, tags);
      if (packIdx >= 0) {
        const nextGear = consumeOneGearAt(actor.gear, packIdx);
        nextActor = { ...actor, gear: nextGear, inventory: nextGear.map((g) => g.name) };
      } else if (stashIdx >= 0) {
        nextStash = consumeOneGearAt(nextStash, stashIdx);
      } else {
        return {
          ok: false,
          map,
          actor,
          minutesSpent: 0,
          error: `Need materials (${tags.slice(0, 3).join('/')}) in pack or stash, or buy with ${facilityDef.buildCostMoney} funds.`,
          summary: '',
        };
      }
    }
  }

  const nextFacilities: RoomFacilityInstance[] = existing
    ? node.base.facilities.map((f) =>
        f.facilityId === facilityDef.id ? { ...f, level: nextLevel, condition: 100 } : f
      )
    : [
        ...node.base.facilities,
        {
          facilityId: facilityDef.id,
          name: facilityDef.name,
          level: 1,
          condition: 100,
          productionAccumMinutes: 0,
        },
      ];

  const updatedNodeDraft: CampaignMapNode = {
    ...node,
    base: { ...node.base, stash: nextStash, facilities: nextFacilities },
  };
  const mods = computeRoomFacilityModifiers(updatedNodeDraft, catalog);

  const nextMap: CampaignMap = {
    ...map,
    nodes: map.nodes.map((n) =>
      n.id === nodeId
        ? {
            ...updatedNodeDraft,
            ...(mods.providesHeat ? { heatSource: true } : {}),
            ...(mods.providesLight ? { lightLevel: 'bright' as const } : {}),
            noiseLevel: clamp((n.noiseLevel ?? 0) + 12, 0, 100),
          }
        : n
    ),
  };

  return {
    ok: true,
    map: nextMap,
    actor: nextActor,
    minutesSpent: nextLevel === 1 ? 35 : 45,
    builtLevel: nextLevel,
    summary: `${actor.name} ${existing ? `upgraded ${facilityDef.name} to Lv${nextLevel}` : `built ${facilityDef.name} (Lv1)`} in ${node.title}.`,
  };
}

/**
 * Deterministically plants a facility's Lv2/Lv3 Upgrade MacGuffin into a distant unvisited room
 * matching its `placeTag` (or farthest non-base room) and spawns a tracked `collect_items` side goal!
 */
export function trackUpgradeMacGuffin(params: {
  map: CampaignMap;
  world: WorldConfig;
  nodeId: string;
  facilityDef: WorldFacilityDef;
  targetLevel: 2 | 3;
}): {
  ok: boolean;
  map: CampaignMap;
  newGoal?: WorldGoalDef;
  plantedNodeTitle?: string;
  partName?: string;
  hint?: string;
  error?: string;
} {
  const { map, nodeId, facilityDef, targetLevel } = params;
  const baseNode = map.nodes.find((n) => n.id === nodeId);
  if (!baseNode?.base) {
    return { ok: false, map, error: 'Claim this safehouse first.' };
  }
  const part = facilityDef.upgradeParts?.find((p) => p.level === targetLevel);
  if (!part) {
    return { ok: false, map, error: `No special upgrade part defined for Lv${targetLevel}.` };
  }

  const partKey = `${facilityDef.id}:lv${targetLevel}`;
  if (baseNode.base.plantedPartKeys?.includes(partKey)) {
    return {
      ok: true,
      map,
      partName: part.itemName,
      hint: part.searchHint,
    };
  }

  // Pick a distant room (prefer unvisited + matching placeTag, never the current safehouse)
  const candidates = map.nodes.filter((n) => n.id !== nodeId && !n.base);
  if (candidates.length === 0) {
    return { ok: false, map, error: 'No other rooms available on this sector map.' };
  }

  const tag = part.placeTag?.toLowerCase() || '';
  const scored = candidates
    .map((n) => {
      let score = n.visited ? 0 : 10;
      if (tag && `${n.title} ${n.summary}`.toLowerCase().includes(tag)) score += 15;
      score += Math.abs(n.layer - baseNode.layer) * 3;
      return { node: n, score };
    })
    .sort((a, b) => b.score - a.score);

  const targetNode = scored[0].node;
  const macGuffinItem: GearItem = {
    id: `part-${facilityDef.id}-lv${targetLevel}-${Date.now().toString(36).slice(-4)}`,
    name: part.itemName,
    kind: 'material',
    effect: 'utility',
    weightKg: 1.5,
    tags: ['upgrade_part', 'facility_part', facilityDef.id],
    baseValue: 65 * targetLevel,
  };

  const nextMap: CampaignMap = {
    ...map,
    nodes: map.nodes.map((n) => {
      if (n.id === targetNode.id) {
        return {
          ...n,
          floorItems: [...(n.floorItems ?? []), macGuffinItem],
        };
      }
      if (n.id === nodeId && n.base) {
        return {
          ...n,
          base: {
            ...n.base,
            plantedPartKeys: [...(n.base.plantedPartKeys ?? []), partKey],
          },
        };
      }
      return n;
    }),
  };

  const newGoal: WorldGoalDef = {
    id: `goal-part-${facilityDef.id}-lv${targetLevel}`,
    title: `Find ${part.itemName}`,
    description: `Needed to upgrade ${facilityDef.name} to Lv${targetLevel} at ${baseNode.title}. Rumor: ${part.searchHint}`,
    icon: part.icon ?? { kind: 'emoji', value: '⚙️' },
    kind: 'side',
    scope: 'party',
    status: 'active',
    logic: 'ALL',
    conditions: [{ kind: 'collect_items', itemNameOrTag: part.itemName, count: 1 }],
    rewards: {
      toast: `Secured ${part.itemName}! Return to ${baseNode.title} to upgrade ${facilityDef.name}.`,
    },
    source: 'gm',
  };

  return {
    ok: true,
    map: nextMap,
    newGoal,
    plantedNodeTitle: targetNode.title,
    partName: part.itemName,
    hint: part.searchHint,
  };
}

export function stashDepositItem(params: {
  map: CampaignMap;
  nodeId: string;
  actor: CharacterProfile;
  itemId: string;
  catalog: WorldFacilityDef[];
}): { ok: boolean; map: CampaignMap; actor: CharacterProfile; error?: string; summary: string } {
  const { map, nodeId, actor, itemId, catalog } = params;
  const node = map.nodes.find((n) => n.id === nodeId);
  if (!node?.base) return { ok: false, map, actor, error: 'No safehouse here.', summary: '' };
  const mods = computeRoomFacilityModifiers(node, catalog);
  if (node.base.stash.length >= mods.stashCapacity) {
    return {
      ok: false,
      map,
      actor,
      error: `Stash full (${node.base.stash.length}/${mods.stashCapacity}). Build or upgrade Storage Locker!`,
      summary: '',
    };
  }
  const item = actor.gear.find((g) => g.id === itemId);
  if (!item) return { ok: false, map, actor, error: 'Item not found in pack.', summary: '' };

  const nextGear = actor.gear.filter((g) => g.id !== itemId);
  const nextActor: CharacterProfile = { ...actor, gear: nextGear, inventory: nextGear.map((g) => g.name) };
  const nextMap: CampaignMap = {
    ...map,
    nodes: map.nodes.map((n) =>
      n.id === nodeId && n.base
        ? { ...n, base: { ...n.base, stash: [...n.base.stash, { ...item, equipped: false }] } }
        : n
    ),
  };
  return { ok: true, map: nextMap, actor: nextActor, summary: `Stashed ${item.name} in ${node.title}.` };
}

export function stashWithdrawItem(params: {
  map: CampaignMap;
  nodeId: string;
  actor: CharacterProfile;
  itemId: string;
}): { ok: boolean; map: CampaignMap; actor: CharacterProfile; error?: string; summary: string } {
  const { map, nodeId, actor, itemId } = params;
  const node = map.nodes.find((n) => n.id === nodeId);
  if (!node?.base) return { ok: false, map, actor, error: 'No safehouse here.', summary: '' };
  const item = node.base.stash.find((g) => g.id === itemId);
  if (!item) return { ok: false, map, actor, error: 'Item not found in stash.', summary: '' };

  const nextGear = [...actor.gear, item];
  const nextActor: CharacterProfile = { ...actor, gear: nextGear, inventory: nextGear.map((g) => g.name) };
  const nextMap: CampaignMap = {
    ...map,
    nodes: map.nodes.map((n) =>
      n.id === nodeId && n.base
        ? { ...n, base: { ...n.base, stash: n.base.stash.filter((g) => g.id !== itemId) } }
        : n
    ),
  };
  return { ok: true, map: nextMap, actor: nextActor, summary: `Took ${item.name} from ${node.title}'s stash.` };
}

export function stashDepositAllMaterials(params: {
  map: CampaignMap;
  nodeId: string;
  actor: CharacterProfile;
  catalog: WorldFacilityDef[];
}): { ok: boolean; map: CampaignMap; actor: CharacterProfile; movedCount: number; summary: string } {
  const { map, nodeId, actor, catalog } = params;
  const node = map.nodes.find((n) => n.id === nodeId);
  if (!node?.base) return { ok: false, map, actor, movedCount: 0, summary: '' };
  const mods = computeRoomFacilityModifiers(node, catalog);
  const freeSlots = Math.max(0, mods.stashCapacity - node.base.stash.length);
  if (freeSlots <= 0) return { ok: false, map, actor, movedCount: 0, summary: 'Stash is full.' };

  const mats = actor.gear.filter((g) => g.kind === 'material' && !g.equipped).slice(0, freeSlots);
  if (mats.length === 0) return { ok: false, map, actor, movedCount: 0, summary: 'No materials in pack.' };

  const matIds = new Set(mats.map((m) => m.id));
  const nextGear = actor.gear.filter((g) => !matIds.has(g.id));
  const nextActor: CharacterProfile = { ...actor, gear: nextGear, inventory: nextGear.map((g) => g.name) };
  const nextMap: CampaignMap = {
    ...map,
    nodes: map.nodes.map((n) =>
      n.id === nodeId && n.base
        ? { ...n, base: { ...n.base, stash: [...n.base.stash, ...mats] } }
        : n
    ),
  };
  return {
    ok: true,
    map: nextMap,
    actor: nextActor,
    movedCount: mats.length,
    summary: `Stashed ${mats.length} material item${mats.length === 1 ? '' : 's'} into ${node.title}.`,
  };
}

/**
 * Ticks all claimed safehouses over elapsed simulated minutes:
 * - Applies storm/daily structural wear & tear (<40 condition re-opens leaks/drafts)
 * - Runs passive facility item production into `base.stash` (e.g. Rain Collector during rain, Garden every 24h)
 * - Syncs heatSource / bright light / noise and collects `grantsFlag` world flags
 */
export function tickSafehousesOverMinutes(params: {
  map: CampaignMap | undefined;
  minutes: number;
  weather: WorldWeather | undefined;
  day: number;
  catalog: WorldFacilityDef[];
}): {
  map: CampaignMap | undefined;
  cues: string[];
  grantedFlags: string[];
} {
  const { map, minutes, weather, day, catalog } = params;
  if (!map || minutes <= 0) return { map, cues: [], grantedFlags: [] };

  const byId = new Map(catalog.map((d) => [d.id, d]));
  const cues: string[] = [];
  const grantedFlags: string[] = [];
  let changed = false;

  const weatherKind = weather?.kind ?? 'overcast';
  const weatherCustomId = (weather?.customId ?? '').toLowerCase();
  const hours = minutes / 60;

  const nextNodes = map.nodes.map((node) => {
    if (!node.base) return node;
    changed = true;
    const base = { ...node.base, stash: [...node.base.stash], facilities: node.base.facilities.map((f) => ({ ...f })) };
    const mods = computeRoomFacilityModifiers(node, catalog);
    for (const fl of mods.grantedFlags) {
      if (!grantedFlags.includes(fl)) grantedFlags.push(fl);
    }

    // 1. Structural wear & tear (storms wear faster; daily gentle decay for 100-day upkeep)
    let condLoss = 0;
    if (weatherKind === 'storm' || weatherKind === 'snow') {
      condLoss += Math.round(hours * 2.5);
    }
    if ((base.lastUpkeepDay ?? day) < day) {
      const daysPassed = day - (base.lastUpkeepDay ?? day);
      condLoss += daysPassed * 2;
      base.lastUpkeepDay = day;
    } else if (!base.lastUpkeepDay) {
      base.lastUpkeepDay = day;
    }

    if (condLoss > 0) {
      base.condition = clamp(base.condition - condLoss, 0, 100);
      if (base.condition < 40 && node.roofIntact !== false) {
        cues.push(`${node.title}'s roof began leaking (Condition ${base.condition}%)`);
      }
    }

    // 2. Passive facility item production into safehouse stash
    for (const inst of base.facilities) {
      if (inst.condition <= 10) continue;
      const def = byId.get(inst.facilityId);
      const fm = def?.modifiers;
      if (!fm?.producesItemName || !fm.producesEveryHours) continue;

      if (fm.producesRequiresWeather) {
        const req = fm.producesRequiresWeather.toLowerCase();
        const matchesWeather =
          weatherKind === req ||
          weatherCustomId === req ||
          (req === 'rain' && (weatherKind === 'rain' || weatherKind === 'storm'));
        if (!matchesWeather) continue;
      }

      const cycleMinutes = Math.max(60, Math.round((fm.producesEveryHours * 60) / inst.level));
      const nextAccum = (inst.productionAccumMinutes ?? 0) + minutes;
      if (nextAccum >= cycleMinutes) {
        const produced = Math.min(3, Math.floor(nextAccum / cycleMinutes));
        inst.productionAccumMinutes = nextAccum % cycleMinutes;
        if (base.stash.length < mods.stashCapacity) {
          const existingIdx = base.stash.findIndex(
            (g) => g.name.toLowerCase() === fm.producesItemName!.toLowerCase()
          );
          if (existingIdx >= 0) {
            base.stash[existingIdx] = {
              ...base.stash[existingIdx],
              uses: (base.stash[existingIdx].uses ?? 1) + produced,
            };
          } else {
            base.stash.push({
              id: `prod-${inst.facilityId}-${Date.now().toString(36).slice(-4)}`,
              name: fm.producesItemName,
              kind: def?.category === 'water' ? 'water' : def?.category === 'food' ? 'food' : 'consumable',
              effect: 'utility',
              uses: produced,
              weightKg: 0.4,
              tags: [def?.category || 'consumable', 'produced'],
            });
          }
          cues.push(`${inst.name} at ${node.title} produced +${produced} ${fm.producesItemName}`);
        }
      } else {
        inst.productionAccumMinutes = nextAccum;
      }
    }

    return {
      ...node,
      base,
      ...(base.condition < 40 ? { roofIntact: false } : {}),
      ...(mods.providesHeat ? { heatSource: true } : {}),
      ...(mods.providesLight ? { lightLevel: 'bright' as const } : {}),
      ...(mods.noisePerHour > 0
        ? { noiseLevel: clamp((node.noiseLevel ?? 0) + Math.round(mods.noisePerHour * hours), 0, 100) }
        : {}),
    };
  });

  return {
    map: changed ? { ...map, nodes: nextNodes } : map,
    cues: cues.slice(0, 3),
    grantedFlags,
  };
}

/**
 * Resolves a pursuing enemy hitting a barricaded safehouse:
 * - Barricade absorbs the breach so the enemy CANNOT teleport inside while barricade > 0
 * - Defense facilities (`barricadeDefenseBonus`, e.g. Turrets / Spikes) reduce breach damage AND
 *   deal automatic counter-damage to the attacker (repelling/killing weak threats outside!)
 */
export function resolveBarricadeSiege(params: {
  map: CampaignMap;
  targetNodeId: string;
  attackerFromNodeId: string;
  enemy: RoomEnemy;
  catalog: WorldFacilityDef[];
}): {
  blocked: boolean;
  map: CampaignMap;
  enemyDefeated: boolean;
  barricadeRemaining: number;
  summary: string;
} {
  const { map, targetNodeId, attackerFromNodeId, enemy, catalog } = params;
  const targetNode = map.nodes.find((n) => n.id === targetNodeId);
  if (!targetNode?.base || targetNode.base.barricade <= 0) {
    return {
      blocked: false,
      map,
      enemyDefeated: false,
      barricadeRemaining: 0,
      summary: '',
    };
  }

  const mods = computeRoomFacilityModifiers(targetNode, catalog);
  const rawBreachDmg = 18 + enemy.threatLevel * 7;
  const reducedDmg = Math.max(8, rawBreachDmg - mods.barricadeDefenseBonus * 5);
  const nextBarricade = clamp(targetNode.base.barricade - reducedDmg, 0, 100);
  const counterDmg = mods.barricadeDefenseBonus;
  const nextEnemyVit = Math.max(0, enemy.vitality - counterDmg);
  const enemyDefeated = counterDmg > 0 && nextEnemyVit <= 0;

  const nextNodes = map.nodes.map((n) => {
    if (n.id === targetNodeId && n.base) {
      return {
        ...n,
        base: { ...n.base, barricade: nextBarricade },
        noiseLevel: clamp((n.noiseLevel ?? 0) + 22, 0, 100),
      };
    }
    if (n.id === attackerFromNodeId) {
      return {
        ...n,
        enemies: (n.enemies ?? []).map((e) =>
          e.id === enemy.id
            ? {
                ...e,
                vitality: nextEnemyVit,
                defeated: enemyDefeated ? true : e.defeated,
                pursuitAccumMinutes: 0,
                ...(enemyDefeated ? { chasingAccountId: null } : {}),
              }
            : e
        ),
      };
    }
    return n;
  });

  const summary = enemyDefeated
    ? `${targetNode.title}'s defenses repelled and eliminated ${enemy.name} at the barricade (${nextBarricade}% left)!`
    : counterDmg > 0
      ? `${enemy.name} slammed ${targetNode.title}'s barricade (${nextBarricade}% left) and took ${counterDmg} defense damage!`
      : `${enemy.name} slammed against ${targetNode.title}'s barricade (${nextBarricade}% left)!`;

  return {
    blocked: true,
    map: { ...map, nodes: nextNodes },
    enemyDefeated,
    barricadeRemaining: nextBarricade,
    summary,
  };
}

/**
 * Compact 1-line safehouse summary for LIVE WORLD TRUTH (~25 tokens, 0 tokens when not in a safehouse).
 */
export function formatSafehouseForPrompt(
  node: CampaignMapNode | undefined | null,
  catalog: WorldFacilityDef[]
): string | null {
  if (!node?.base) return null;
  const b = node.base;
  const facList =
    b.facilities.length > 0
      ? b.facilities.map((f) => `${f.name} Lv${f.level}${f.condition <= 25 ? ' [damaged]' : ''}`).join(', ')
      : 'none';
  const mods = computeRoomFacilityModifiers(node, catalog);
  const defTag = mods.barricadeDefenseBonus > 0 ? ` · Defense +${mods.barricadeDefenseBonus}` : '';
  return `  BASE [${b.label || node.title} (${b.ownership}) · Cond ${b.condition}% · Barricade ${b.barricade}%${defTag} · Facilities: ${facList} · Stash: ${b.stash.length}/${mods.stashCapacity} items]`;
}
