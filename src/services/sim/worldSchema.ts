import type {
  CharacterProfile,
  GearItem,
  MedicalActionKind,
  MeterBoundaryBehavior,
  ScenarioMeterDef,
  ScenarioMeterThreshold,
  ScenarioWeatherDef,
  WeatherKind,
  WorldConfig,
  WorldCoreNeedsConfig,
  WorldGeography,
  WorldOddsConfig,
  WorldSchema,
  WorldUiTheme,
  WorldWeather,
  WoundArchetype,
} from '../../types/rpg';
import { sanitizeHexColor, sanitizeUiIconSpec } from './svgSanitize';

export const DEFAULT_CORE_NEEDS: WorldCoreNeedsConfig = {
  hunger: true,
  thirst: true,
  fatigue: true,
  boredom: true,
  temperature: true,
  lethalMode: true,
};

export const DEFAULT_WORLD_ODDS: WorldOddsConfig = {
  needsPace: 1.0,
  scavengeFindChance: 65,
  scavengeWoundChance: 55,
  encounterChance: 45,
  clothingProtectionScale: 1.0,
  weatherShiftChance: 35,
};

export const DEFAULT_WORLD_GEOGRAPHY: WorldGeography = {
  regionAnchor: '',
  allowedPlaceTypes: [],
  forbiddenMotifs: [],
  mapRoomCount: 7,
  mapMode: 'expedition',
};

export function createDefaultWorldSchema(
  partial?: Partial<WorldSchema>
): WorldSchema {
  return {
    schemaVersion: 1,
    coreNeeds: { ...DEFAULT_CORE_NEEDS, ...(partial?.coreNeeds ?? {}) },
    odds: { ...DEFAULT_WORLD_ODDS, ...(partial?.odds ?? {}) },
    uiTheme: { ...(partial?.uiTheme ?? {}) },
    afflictions: { ...(partial?.afflictions ?? {}) },
    meters: Array.isArray(partial?.meters) ? partial.meters.map((m) => ({ ...m })) : [],
    weathers: Array.isArray(partial?.weathers) ? partial.weathers.map((w) => ({ ...w })) : [],
    geography: { ...DEFAULT_WORLD_GEOGRAPHY, ...(partial?.geography ?? {}) },
    currency: {
      name: partial?.currency?.name || 'Dollars',
      symbol: partial?.currency?.symbol || '$',
      startingBalance:
        typeof partial?.currency?.startingBalance === 'number'
          ? Math.max(0, Math.round(partial.currency.startingBalance))
          : 40,
      ...(partial?.currency?.icon ? { icon: partial.currency.icon } : {}),
      ...(partial?.currency?.barterOnly ? { barterOnly: true } : {}),
    },
    customItems: Array.isArray(partial?.customItems)
      ? partial.customItems.map((i) => ({ ...i }))
      : [],
    customRecipes: Array.isArray(partial?.customRecipes)
      ? partial.customRecipes.map((r) => ({ ...r }))
      : [],
    rules: Array.isArray(partial?.rules) ? partial.rules.map((r) => ({ ...r })) : [],
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function slugifyMeterId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
}

const VALID_BOUNDARIES = new Set<MeterBoundaryBehavior>([
  'none',
  'drain_hp',
  'terminal',
  'incapacitate',
  'inflict_wound',
  'peak_reset',
  'spawn_enemy',
]);

function sanitizeBoundary(raw: unknown): MeterBoundaryBehavior | undefined {
  if (typeof raw === 'string' && VALID_BOUNDARIES.has(raw as MeterBoundaryBehavior)) {
    return raw as MeterBoundaryBehavior;
  }
  return undefined;
}

export function sanitizeMeterDef(raw: Partial<ScenarioMeterDef>): ScenarioMeterDef | null {
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 28) : '';
  const id = slugifyMeterId(typeof raw.id === 'string' && raw.id.trim() ? raw.id : label);
  if (!id || !label) return null;

  const min = Number.isFinite(raw.min) ? Math.round(Number(raw.min)) : 0;
  const max = Number.isFinite(raw.max) ? Math.max(min + 1, Math.round(Number(raw.max))) : 100;
  const initial = Number.isFinite(raw.initial)
    ? clamp(Math.round(Number(raw.initial)), min, max)
    : raw.polarity === 'lower_good' || raw.polarity === 'fill_peak'
      ? min
      : max;

  const polarity: ScenarioMeterDef['polarity'] =
    raw.polarity === 'lower_good' || raw.polarity === 'fill_peak' || raw.polarity === 'higher_good'
      ? raw.polarity
      : 'higher_good';

  const thresholds: ScenarioMeterThreshold[] = Array.isArray(raw.thresholds)
    ? raw.thresholds
        .filter((t) => t && typeof t.label === 'string' && Number.isFinite(t.at))
        .map((t) => ({
          at: clamp(Math.round(Number(t.at)), min, max),
          label: t.label.trim().slice(0, 28),
          ...(typeof t.rollMod === 'number' && Number.isFinite(t.rollMod)
            ? { rollMod: clamp(Math.round(t.rollMod), -2, 2) }
            : {}),
        }))
        .slice(0, 5)
    : [];

  const icon = sanitizeUiIconSpec(raw.icon);
  const onZero = sanitizeBoundary(raw.onZero);
  const onMax = sanitizeBoundary(raw.onMax);

  return {
    id,
    label,
    description:
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim().slice(0, 120)
        : `Tracks ${label} (${min}–${max}).`,
    colorHex: sanitizeHexColor(raw.colorHex, '#38bdf8'),
    ...(icon ? { icon } : {}),
    min,
    max,
    initial,
    polarity,
    driftPerHour: Number.isFinite(raw.driftPerHour)
      ? clamp(Number(raw.driftPerHour), -60, 60)
      : 0,
    thresholds,
    ...(onZero && onZero !== 'none' ? { onZero } : {}),
    ...(typeof raw.onZeroLabel === 'string' && raw.onZeroLabel.trim()
      ? { onZeroLabel: raw.onZeroLabel.trim().slice(0, 60) }
      : {}),
    ...(onMax && onMax !== 'none' ? { onMax } : {}),
    ...(typeof raw.onMaxLabel === 'string' && raw.onMaxLabel.trim()
      ? { onMaxLabel: raw.onMaxLabel.trim().slice(0, 60) }
      : {}),
    ...(typeof raw.hpDrainPerHour === 'number' && Number.isFinite(raw.hpDrainPerHour)
      ? { hpDrainPerHour: clamp(Math.round(raw.hpDrainPerHour), 1, 50) }
      : {}),
    ...(typeof raw.resetTo === 'number' && Number.isFinite(raw.resetTo)
      ? { resetTo: clamp(Math.round(raw.resetTo), min, max) }
      : {}),
  };
}

export function sanitizeWeatherDef(raw: Partial<ScenarioWeatherDef>): ScenarioWeatherDef | null {
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 34) : '';
  const id = slugifyMeterId(typeof raw.id === 'string' && raw.id.trim() ? raw.id : label);
  if (!id || !label) return null;

  const validAmb = new Set(['wind', 'rain', 'storm', 'eerie', 'scifi', 'calm']);
  const ambienceStyle =
    typeof raw.ambienceStyle === 'string' && validAmb.has(raw.ambienceStyle)
      ? (raw.ambienceStyle as ScenarioWeatherDef['ambienceStyle'])
      : 'wind';

  const icon = sanitizeUiIconSpec(raw.icon);
  const meterEffects = Array.isArray(raw.meterEffects)
    ? raw.meterEffects
        .filter((e) => e && typeof e.meterId === 'string' && Number.isFinite(e.deltaPerHour))
        .map((e) => ({
          meterId: slugifyMeterId(e.meterId),
          deltaPerHour: clamp(Number(e.deltaPerHour), -60, 60),
        }))
        .filter((e) => e.meterId.length > 0 && e.deltaPerHour !== 0)
        .slice(0, 4)
    : undefined;

  return {
    id,
    label,
    description:
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim().slice(0, 120)
        : `${label} conditions outdoors.`,
    accentHex: sanitizeHexColor(raw.accentHex, '#38bdf8'),
    ...(icon ? { icon } : {}),
    tempOffsetC: Number.isFinite(raw.tempOffsetC) ? clamp(Number(raw.tempOffsetC), -40, 35) : 0,
    wind: Number.isFinite(raw.wind) ? clamp(Math.round(Number(raw.wind)), 0, 100) : 25,
    wetnessPerHour: Number.isFinite(raw.wetnessPerHour)
      ? clamp(Math.round(Number(raw.wetnessPerHour)), 0, 60)
      : 0,
    ambienceStyle,
    ...(meterEffects && meterEffects.length > 0 ? { meterEffects } : {}),
    ...(typeof raw.garmentWearPerHour === 'number' && Number.isFinite(raw.garmentWearPerHour)
      ? { garmentWearPerHour: clamp(Number(raw.garmentWearPerHour), 0, 25) }
      : {}),
  };
}

export function sanitizeUiTheme(raw: Partial<WorldUiTheme> | undefined): WorldUiTheme {
  if (!raw || typeof raw !== 'object') return {};
  const heartIcon = sanitizeUiIconSpec(raw.heartIcon);
  const moodleOverrides: WorldUiTheme['moodleOverrides'] = {};
  if (raw.moodleOverrides && typeof raw.moodleOverrides === 'object') {
    for (const [k, v] of Object.entries(raw.moodleOverrides)) {
      if (!v || typeof v !== 'object') continue;
      const ovIcon = sanitizeUiIconSpec(v.icon);
      const ovLabel = typeof v.label === 'string' && v.label.trim() ? v.label.trim().slice(0, 28) : undefined;
      if (ovIcon || ovLabel) {
        (moodleOverrides as Record<string, { label?: string; icon?: unknown }>)[k] = {
          ...(ovLabel ? { label: ovLabel } : {}),
          ...(ovIcon ? { icon: ovIcon } : {}),
        };
      }
    }
  }

  return {
    ...(typeof raw.accentHex === 'string' ? { accentHex: sanitizeHexColor(raw.accentHex) } : {}),
    ...(typeof raw.bodyTabLabel === 'string' && raw.bodyTabLabel.trim()
      ? { bodyTabLabel: raw.bodyTabLabel.trim().slice(0, 16) }
      : {}),
    ...(typeof raw.primaryBarLabel === 'string' && raw.primaryBarLabel.trim()
      ? { primaryBarLabel: raw.primaryBarLabel.trim().slice(0, 28) }
      : {}),
    ...(raw.primaryBarPolarity === 'fill_to_peak' || raw.primaryBarPolarity === 'drain_to_zero'
      ? { primaryBarPolarity: raw.primaryBarPolarity }
      : {}),
    ...(typeof raw.primaryBarHighHex === 'string'
      ? { primaryBarHighHex: sanitizeHexColor(raw.primaryBarHighHex, '#34d399') }
      : {}),
    ...(typeof raw.primaryBarMidHex === 'string'
      ? { primaryBarMidHex: sanitizeHexColor(raw.primaryBarMidHex, '#f59e0b') }
      : {}),
    ...(typeof raw.primaryBarLowHex === 'string'
      ? { primaryBarLowHex: sanitizeHexColor(raw.primaryBarLowHex, '#f43f5e') }
      : {}),
    ...(heartIcon ? { heartIcon } : {}),
    ...(typeof raw.silhouetteTintHex === 'string' && raw.silhouetteTintHex.trim()
      ? { silhouetteTintHex: sanitizeHexColor(raw.silhouetteTintHex) }
      : {}),
    ...(typeof raw.incapacitatedLabel === 'string' && raw.incapacitatedLabel.trim()
      ? { incapacitatedLabel: raw.incapacitatedLabel.trim().slice(0, 28) }
      : {}),
    ...(typeof raw.terminalLabel === 'string' && raw.terminalLabel.trim()
      ? { terminalLabel: raw.terminalLabel.trim().slice(0, 28) }
      : {}),
    ...(Object.keys(moodleOverrides).length > 0 ? { moodleOverrides } : {}),
  };
}

export function ensureWorldSchema(raw: Partial<WorldSchema> | undefined | null): WorldSchema {
  if (!raw || typeof raw !== 'object') return createDefaultWorldSchema();
  const base = createDefaultWorldSchema();
  const coreNeeds: WorldCoreNeedsConfig = {
    hunger: typeof raw.coreNeeds?.hunger === 'boolean' ? raw.coreNeeds.hunger : base.coreNeeds.hunger,
    thirst: typeof raw.coreNeeds?.thirst === 'boolean' ? raw.coreNeeds.thirst : base.coreNeeds.thirst,
    fatigue: typeof raw.coreNeeds?.fatigue === 'boolean' ? raw.coreNeeds.fatigue : base.coreNeeds.fatigue,
    boredom: typeof raw.coreNeeds?.boredom === 'boolean' ? raw.coreNeeds.boredom : base.coreNeeds.boredom,
    temperature:
      typeof raw.coreNeeds?.temperature === 'boolean'
        ? raw.coreNeeds.temperature
        : base.coreNeeds.temperature,
    lethalMode:
      typeof raw.coreNeeds?.lethalMode === 'boolean'
        ? raw.coreNeeds.lethalMode
        : base.coreNeeds.lethalMode,
  };

  const odds: WorldOddsConfig = {
    needsPace: Number.isFinite(raw.odds?.needsPace)
      ? clamp(Number(raw.odds!.needsPace), 0.25, 2.5)
      : base.odds.needsPace,
    scavengeFindChance: Number.isFinite(raw.odds?.scavengeFindChance)
      ? clamp(Math.round(Number(raw.odds!.scavengeFindChance)), 10, 95)
      : base.odds.scavengeFindChance,
    scavengeWoundChance: Number.isFinite(raw.odds?.scavengeWoundChance)
      ? clamp(Math.round(Number(raw.odds!.scavengeWoundChance)), 0, 100)
      : base.odds.scavengeWoundChance,
    encounterChance: Number.isFinite(raw.odds?.encounterChance)
      ? clamp(Math.round(Number(raw.odds!.encounterChance)), 0, 100)
      : base.odds.encounterChance,
    clothingProtectionScale: Number.isFinite(raw.odds?.clothingProtectionScale)
      ? clamp(Number(raw.odds!.clothingProtectionScale), 0, 1.5)
      : base.odds.clothingProtectionScale,
    weatherShiftChance: Number.isFinite(raw.odds?.weatherShiftChance)
      ? clamp(Math.round(Number(raw.odds!.weatherShiftChance)), 0, 100)
      : base.odds.weatherShiftChance,
  };

  const meters: ScenarioMeterDef[] = [];
  const seenMeterIds = new Set<string>();
  for (const m of Array.isArray(raw.meters) ? raw.meters : []) {
    const clean = sanitizeMeterDef(m);
    if (clean && !seenMeterIds.has(clean.id)) {
      seenMeterIds.add(clean.id);
      meters.push(clean);
      if (meters.length >= 6) break;
    }
  }

  const weathers: ScenarioWeatherDef[] = [];
  const seenWeatherIds = new Set<string>();
  for (const w of Array.isArray(raw.weathers) ? raw.weathers : []) {
    const clean = sanitizeWeatherDef(w);
    if (clean && !seenWeatherIds.has(clean.id)) {
      seenWeatherIds.add(clean.id);
      weathers.push(clean);
      if (weathers.length >= 8) break;
    }
  }

  const geography: WorldGeography = {
    regionAnchor:
      typeof raw.geography?.regionAnchor === 'string'
        ? raw.geography.regionAnchor.trim().slice(0, 120)
        : '',
    allowedPlaceTypes: Array.isArray(raw.geography?.allowedPlaceTypes)
      ? raw.geography.allowedPlaceTypes
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 48))
          .slice(0, 12)
      : [],
    forbiddenMotifs: Array.isArray(raw.geography?.forbiddenMotifs)
      ? raw.geography.forbiddenMotifs
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 64))
          .slice(0, 10)
      : [],
    mapRoomCount: Number.isFinite(raw.geography?.mapRoomCount)
      ? clamp(Math.round(Number(raw.geography!.mapRoomCount)), 5, 24)
      : 7,
    mapMode: raw.geography?.mapMode === 'sandbox' ? 'sandbox' : 'expedition',
  };

  const currencyIcon = sanitizeUiIconSpec(raw.currency?.icon);

  return {
    schemaVersion: 1,
    coreNeeds,
    odds,
    uiTheme: sanitizeUiTheme(raw.uiTheme),
    afflictions: raw.afflictions && typeof raw.afflictions === 'object' ? { ...raw.afflictions } : {},
    meters,
    weathers,
    geography,
    currency: {
      name:
        typeof raw.currency?.name === 'string' && raw.currency.name.trim()
          ? raw.currency.name.trim().slice(0, 24)
          : base.currency.name,
      symbol:
        typeof raw.currency?.symbol === 'string' && raw.currency.symbol.trim()
          ? raw.currency.symbol.trim().slice(0, 4)
          : base.currency.symbol,
      startingBalance: Number.isFinite(raw.currency?.startingBalance)
        ? clamp(Math.round(Number(raw.currency!.startingBalance)), 0, 99999)
        : base.currency.startingBalance,
      ...(currencyIcon ? { icon: currencyIcon } : {}),
      ...(raw.currency?.barterOnly ? { barterOnly: true } : {}),
    },
    customItems: Array.isArray(raw.customItems)
      ? raw.customItems
          .filter((i) => i && typeof i.name === 'string' && i.name.trim().length > 0)
          .slice(0, 32)
      : [],
    customRecipes: Array.isArray(raw.customRecipes)
      ? raw.customRecipes
          .filter((r) => r && typeof r.name === 'string' && r.name.trim().length > 0)
          .slice(0, 16)
      : [],
    rules: Array.isArray(raw.rules)
      ? raw.rules
          .filter((r) => r && typeof r.name === 'string' && Array.isArray(r.actions))
          .slice(0, 16)
      : [],
  };
}

/**
 * Deterministic instant style guesser for any custom variable name (offline/fallback & auto-repair).
 */
export function guessMeterStyleLocal(rawName: string): ScenarioMeterDef {
  const label = rawName.trim().slice(0, 28) || 'Custom Meter';
  const id = slugifyMeterId(label) || 'custom_meter';
  const low = label.toLowerCase();

  if (/\b(mana|arcana|magicka|ether|aether|qi|chi|psi|spirit)\b/.test(low)) {
    return {
      id,
      label,
      description: `Mystical fuel spent on spells and rituals; slowly recovers over time.`,
      colorHex: '#818cf8',
      icon: { kind: 'emoji', value: '🔮' },
      min: 0,
      max: 100,
      initial: 80,
      polarity: 'higher_good',
      driftPerHour: 8,
      thresholds: [
        { at: 20, label: `${label} Low`, rollMod: -1 },
        { at: 85, label: `${label} Surging`, rollMod: 1 },
      ],
    };
  }
  if (/\b(light|torch|lantern|fuel|oxygen|o2|battery|power)\b/.test(low)) {
    return {
      id,
      label,
      description: `Critical reserve that drains steadily; running out is perilous.`,
      colorHex: '#fbbf24',
      icon: { kind: 'emoji', value: /oxygen|o2/.test(low) ? '🫧' : '🕯️' },
      min: 0,
      max: 100,
      initial: 75,
      polarity: 'higher_good',
      driftPerHour: -10,
      thresholds: [
        { at: 25, label: `${label} Flickering`, rollMod: -1 },
        { at: 5, label: `${label} Critical`, rollMod: -2 },
      ],
      onZero: 'terminal',
      onZeroLabel: `Ran out of ${label}`,
    };
  }
  if (/\b(rad|radiation|blight|corrupt|toxic|poison|infect|curse)\b/.test(low)) {
    return {
      id,
      label,
      description: `Hazardous buildup from exposure; reaching 100 is lethal.`,
      colorHex: '#84cc16',
      icon: { kind: 'emoji', value: '☢️' },
      min: 0,
      max: 100,
      initial: 0,
      polarity: 'lower_good',
      driftPerHour: -2,
      thresholds: [
        { at: 40, label: `${label} Exposed`, rollMod: -1 },
        { at: 75, label: `Severe ${label}`, rollMod: -2 },
      ],
      onMax: 'terminal',
      onMaxLabel: `Lethal ${label} overload`,
    };
  }
  if (/\b(fame|cred|reputation|rep|clout|influence|honor)\b/.test(low)) {
    return {
      id,
      label,
      description: `Public standing and street recognition affecting social leverage.`,
      colorHex: '#facc15',
      icon: { kind: 'emoji', value: '⭐' },
      min: 0,
      max: 100,
      initial: 25,
      polarity: 'higher_good',
      driftPerHour: 0,
      thresholds: [
        { at: 60, label: 'Recognized', rollMod: 1 },
        { at: 85, label: 'Famous', rollMod: 1 },
      ],
    };
  }
  if (/\b(rizz|charm|charisma|allure|seduc|flirt|romance)\b/.test(low)) {
    return {
      id,
      label,
      description: `Magnetic presence and charm in tense or intimate social encounters.`,
      colorHex: '#c084fc',
      icon: { kind: 'emoji', value: '✨' },
      min: 0,
      max: 100,
      initial: 50,
      polarity: 'higher_good',
      driftPerHour: 0,
      thresholds: [
        { at: 20, label: 'Awkward', rollMod: -1 },
        { at: 75, label: 'Irresistible', rollMod: 1 },
      ],
    };
  }
  if (/\b(jizz|arousal|lust|pleasure|climax|horny|heat|desire|stamina_nsfw)\b/.test(low)) {
    return {
      id,
      label,
      description: `Builds during intense encounters; peaking at 100 triggers climax & resets.`,
      colorHex: '#ec4899',
      icon: { kind: 'emoji', value: '💦' },
      min: 0,
      max: 100,
      initial: 10,
      polarity: 'fill_peak',
      driftPerHour: -6,
      thresholds: [
        { at: 50, label: 'Flushed' },
        { at: 80, label: 'On Edge', rollMod: -1 },
      ],
      onMax: 'peak_reset',
      onMaxLabel: `Peaked ${label} — spent & catching breath`,
      resetTo: 15,
    };
  }
  if (/\b(sanity|mind|composure|morale|resolve|will)\b/.test(low)) {
    return {
      id,
      label,
      description: `Mental stability under dread, isolation, or shock.`,
      colorHex: '#a78bfa',
      icon: { kind: 'emoji', value: '🧠' },
      min: 0,
      max: 100,
      initial: 85,
      polarity: 'higher_good',
      driftPerHour: 2,
      thresholds: [
        { at: 35, label: 'Frayed', rollMod: -1 },
        { at: 15, label: 'Shattered', rollMod: -2 },
      ],
      onZero: 'incapacitate',
      onZeroLabel: `${label} broke completely`,
    };
  }
  if (/\b(heat|wanted|alert|suspicion|notoriety)\b/.test(low)) {
    return {
      id,
      label,
      description: `Security and faction attention; high heat draws patrols and ambushes.`,
      colorHex: '#f43f5e',
      icon: { kind: 'emoji', value: '🚨' },
      min: 0,
      max: 100,
      initial: 10,
      polarity: 'lower_good',
      driftPerHour: -4,
      thresholds: [
        { at: 50, label: 'Tracked', rollMod: -1 },
        { at: 80, label: 'Hunted', rollMod: -1 },
      ],
      onMax: 'spawn_enemy',
      onMaxLabel: 'Security response squad converged!',
    };
  }

  return {
    id,
    label,
    description: `Scenario-defined ${label} tracker.`,
    colorHex: '#38bdf8',
    icon: { kind: 'emoji', value: '📊' },
    min: 0,
    max: 100,
    initial: 50,
    polarity: 'higher_good',
    driftPerHour: 0,
    thresholds: [],
  };
}

export function ensureCharacterMeters(
  existing: Record<string, number> | undefined,
  schema: WorldSchema | undefined
): Record<string, number> {
  const out: Record<string, number> = { ...(existing ?? {}) };
  if (!schema || schema.meters.length === 0) return out;
  for (const m of schema.meters) {
    if (typeof out[m.id] !== 'number' || !Number.isFinite(out[m.id])) {
      out[m.id] = m.initial;
    } else {
      out[m.id] = clamp(Number(out[m.id].toFixed(1)), m.min, m.max);
    }
  }
  return out;
}

export function getActiveMeterThreshold(
  def: ScenarioMeterDef,
  value: number
): ScenarioMeterThreshold | null {
  if (!def.thresholds || def.thresholds.length === 0) return null;
  const sorted = [...def.thresholds].sort((a, b) => a.at - b.at);
  if (def.polarity === 'higher_good') {
    // Low thresholds fire when value <= at; high thresholds (>50) fire when value >= at
    for (const t of sorted) {
      if (t.at <= (def.min + def.max) / 2 && value <= t.at) return t;
    }
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      const t = sorted[i];
      if (t.at > (def.min + def.max) / 2 && value >= t.at) return t;
    }
    return null;
  }
  // lower_good / fill_peak: highest threshold crossed (value >= at)
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    if (value >= sorted[i].at) return sorted[i];
  }
  return null;
}

export interface MeterBoundaryEvent {
  meterId: string;
  meterLabel: string;
  edge: 'min' | 'max';
  behavior: MeterBoundaryBehavior;
  message: string;
}

export function adjustCharacterMeter(params: {
  meters: Record<string, number>;
  schema: WorldSchema;
  meterId: string;
  delta: number;
  setExact?: boolean;
}): {
  meters: Record<string, number>;
  newValue: number;
  boundaryEvent: MeterBoundaryEvent | null;
} {
  const next = ensureCharacterMeters(params.meters, params.schema);
  const def = params.schema.meters.find((m) => m.id === params.meterId);
  if (!def) {
    return { meters: next, newValue: next[params.meterId] ?? 0, boundaryEvent: null };
  }

  const prevVal = next[def.id] ?? def.initial;
  const rawNext = params.setExact ? params.delta : prevVal + params.delta;
  const clamped = Number(clamp(rawNext, def.min, def.max).toFixed(1));
  next[def.id] = clamped;

  let boundaryEvent: MeterBoundaryEvent | null = null;

  if (clamped <= def.min && prevVal > def.min && def.onZero && def.onZero !== 'none') {
    boundaryEvent = {
      meterId: def.id,
      meterLabel: def.label,
      edge: 'min',
      behavior: def.onZero,
      message: def.onZeroLabel || `${def.label} hit ${def.min}!`,
    };
    if (def.onZero === 'peak_reset') {
      next[def.id] = clamp(def.resetTo ?? def.max, def.min, def.max);
    }
  } else if (clamped >= def.max && prevVal < def.max && def.onMax && def.onMax !== 'none') {
    boundaryEvent = {
      meterId: def.id,
      meterLabel: def.label,
      edge: 'max',
      behavior: def.onMax,
      message: def.onMaxLabel || `${def.label} reached ${def.max}!`,
    };
    if (def.onMax === 'peak_reset') {
      next[def.id] = clamp(def.resetTo ?? def.min, def.min, def.max);
    }
  }

  return { meters: next, newValue: next[def.id], boundaryEvent };
}

export function resolveActiveWeatherDef(
  weather: WorldWeather | undefined,
  schema: WorldSchema | undefined
): ScenarioWeatherDef | null {
  if (!schema || schema.weathers.length === 0) return null;
  if (weather?.customId) {
    const found = schema.weathers.find((w) => w.id === weather.customId);
    if (found) return found;
  }
  return schema.weathers[0] ?? null;
}

/**
 * Advances all scenario-defined custom meters over `minutes` (passive hourly drift +
 * active custom outdoor weather `meterEffects`), returning any `onZero`/`onMax` boundary triggers.
 */
export function tickCharacterMetersOverMinutes(params: {
  meters: Record<string, number> | undefined;
  schema: WorldSchema | undefined;
  weather: WorldWeather | undefined;
  indoor: boolean;
  minutes: number;
}): {
  meters: Record<string, number>;
  boundaryEvents: MeterBoundaryEvent[];
  hpDrainTotal: number;
  hpDrainReasons: string[];
} {
  if (!params.schema || params.schema.meters.length === 0 || params.minutes <= 0) {
    return {
      meters: ensureCharacterMeters(params.meters, params.schema),
      boundaryEvents: [],
      hpDrainTotal: 0,
      hpDrainReasons: [],
    };
  }

  const hours = (params.minutes / 60) * params.schema.odds.needsPace;
  let current = ensureCharacterMeters(params.meters, params.schema);
  const boundaryEvents: MeterBoundaryEvent[] = [];
  let hpDrainTotal = 0;
  const hpDrainReasons: string[] = [];

  const activeWeather = resolveActiveWeatherDef(params.weather, params.schema);
  const weatherDeltas = new Map<string, number>();
  if (activeWeather && !params.indoor && activeWeather.meterEffects) {
    for (const eff of activeWeather.meterEffects) {
      weatherDeltas.set(eff.meterId, (weatherDeltas.get(eff.meterId) ?? 0) + eff.deltaPerHour);
    }
  }

  for (const def of params.schema.meters) {
    const totalPerHr = def.driftPerHour + (weatherDeltas.get(def.id) ?? 0);
    if (Math.abs(totalPerHr) >= 0.001) {
      const res = adjustCharacterMeter({
        meters: current,
        schema: params.schema,
        meterId: def.id,
        delta: totalPerHr * hours,
      });
      current = res.meters;
      if (res.boundaryEvent) {
        boundaryEvents.push(res.boundaryEvent);
      }
    }

    // HP Buffer Primitive: `drain_hp` modules drain base HP over time instead of instant-killing!
    const val = current[def.id] ?? def.initial;
    const atZeroDrain = val <= def.min && def.onZero === 'drain_hp';
    const atMaxDrain = val >= def.max && def.onMax === 'drain_hp';
    if (atZeroDrain || atMaxDrain) {
      const rate = def.hpDrainPerHour ?? 16;
      const drain = Math.max(1, Math.round(rate * hours));
      hpDrainTotal += drain;
      const reason = atZeroDrain
        ? def.onZeroLabel || `${def.label} depleted`
        : def.onMaxLabel || `${def.label} critical`;
      hpDrainReasons.push(`${reason} (-${drain} HP)`);
    }
  }

  return { meters: current, boundaryEvents, hpDrainTotal, hpDrainReasons };
}

/**
 * Applies custom `item.meterDeltas` when a player consumes or uses an item.
 */
export function applyItemMeterDeltas(params: {
  meters: Record<string, number> | undefined;
  schema: WorldSchema | undefined;
  item: GearItem;
}): {
  meters: Record<string, number>;
  notes: string[];
  boundaryEvents: MeterBoundaryEvent[];
} {
  let current = ensureCharacterMeters(params.meters, params.schema);
  const notes: string[] = [];
  const boundaryEvents: MeterBoundaryEvent[] = [];

  if (!params.schema || !params.item.meterDeltas) {
    return { meters: current, notes, boundaryEvents };
  }

  for (const [meterId, delta] of Object.entries(params.item.meterDeltas)) {
    if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0) continue;
    const def = params.schema.meters.find((m) => m.id === meterId);
    if (!def) continue;
    const res = adjustCharacterMeter({
      meters: current,
      schema: params.schema,
      meterId,
      delta,
    });
    current = res.meters;
    notes.push(`${delta > 0 ? '+' : ''}${Math.round(delta)} ${def.label}`);
    if (res.boundaryEvent) boundaryEvents.push(res.boundaryEvent);
  }

  return { meters: current, notes, boundaryEvents };
}

export function resolveTerminalLabels(schema?: WorldSchema | null): {
  primaryBarLabel: string;
  incapacitatedLabel: string;
  terminalLabel: string;
  lethalMode: boolean;
} {
  return {
    // Health (HP) is a non-overridable base primitive; all other stats act as modules buffering into HP
    primaryBarLabel: 'Overall Health',
    incapacitatedLabel: schema?.uiTheme?.incapacitatedLabel || 'Incapacitated',
    terminalLabel: schema?.uiTheme?.terminalLabel || (schema?.coreNeeds?.lethalMode === false ? 'Spent' : 'Deceased'),
    lethalMode: schema?.coreNeeds?.lethalMode ?? true,
  };
}

export function resolveAfflictionDisplayName(
  archetype: WoundArchetype,
  schema?: WorldSchema | null
): string | undefined {
  return schema?.afflictions?.archetypeLabels?.[archetype];
}

export function resolveTreatmentLabel(
  action: MedicalActionKind,
  fallback: string,
  schema?: WorldSchema | null
): string {
  return schema?.afflictions?.treatmentLabels?.[action] || fallback;
}

/**
 * Auto-prices custom items cleanly for Phase S3 NPC shops & barter when no explicit baseValue is set.
 */
export function estimateItemBaseValue(item: GearItem): number {
  if (typeof item.baseValue === 'number' && Number.isFinite(item.baseValue) && item.baseValue >= 0) {
    return Math.round(item.baseValue);
  }
  let val = 10;
  if (item.kind === 'weapon') val = 28 + (item.bonus ?? 0) * 12;
  else if (item.kind === 'clothing' && item.clothing) {
    val = Math.round(12 + item.clothing.insulation * 0.25 + item.clothing.protection * 0.35 + (item.clothing.carryBonusKg ?? 0) * 3);
  } else if (item.kind === 'medical') val = 14 * Math.max(1, item.uses ?? 1);
  else if (item.kind === 'light') val = 22;
  else if (item.kind === 'food' || item.kind === 'water') val = 8 * Math.max(1, item.uses ?? 1);
  else if (item.kind === 'key') val = 0;

  if (item.meterDeltas) {
    const mag = Object.values(item.meterDeltas).reduce((acc, v) => acc + Math.abs(v), 0);
    val += Math.round(mag * 0.35);
  }
  return Math.max(2, Math.min(250, val));
}

export function inferWeatherKindFromCustom(def: ScenarioWeatherDef): WeatherKind {
  const hay = `${def.id} ${def.label} ${def.ambienceStyle}`.toLowerCase();
  if (/snow|winter|blizzard|frost|ice/.test(hay)) return 'snow';
  if (/storm|thunder|gale/.test(hay)) return 'storm';
  if (/rain|drizzle|downpour|cum|acid/.test(hay) || def.wetnessPerHour >= 15) return 'rain';
  if (/fog|mist|smog|ash/.test(hay)) return 'fog';
  if (/heat|scorch|sun|steam/.test(hay) || def.tempOffsetC >= 6) return 'heatwave';
  return 'overcast';
}

export function resolveCharacterCustomRollBonus(
  profile: CharacterProfile,
  schema?: WorldSchema | null
): { bonus: number; notes: string[] } {
  if (!schema || schema.meters.length === 0) return { bonus: 0, notes: [] };
  const meters = ensureCharacterMeters(profile.customMeters, schema);
  let bonus = 0;
  const notes: string[] = [];
  for (const def of schema.meters) {
    const val = meters[def.id] ?? def.initial;
    const thr = getActiveMeterThreshold(def, val);
    if (thr && thr.rollMod) {
      bonus += thr.rollMod;
      notes.push(`${thr.label} (${thr.rollMod > 0 ? `+${thr.rollMod}` : thr.rollMod})`);
    }
  }
  return { bonus: clamp(bonus, -2, 2), notes };
}

export function getWorldSchema(world: WorldConfig | null | undefined): WorldSchema {
  return ensureWorldSchema(world?.schema);
}
