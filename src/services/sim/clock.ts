import type {
  CampaignMapNode,
  CharacterProfile,
  DaylightPhase,
  LunarPhase,
  RoomEnemy,
  TimeFormat,
  WeatherKind,
  WorldClock,
  WorldConfig,
  WorldSchema,
  WorldWeather,
} from '../../types/rpg';
import { ensureBodyState, inflictWound, selectContextualBodyPart, tickBodyOverMinutes } from './body';
import { ensurePhysiologyNeeds, tickPhysiologyOverMinutes, type ThermalContext } from './physiology';
import { evaluateWorldRules } from './rules';
import { ensureCharacterSkills } from './skills';
import {
  DEFAULT_CORE_NEEDS,
  DEFAULT_WORLD_ODDS,
  ensureCharacterMeters,
  inferWeatherKindFromCustom,
  resolveActiveWeatherDef,
  resolveTerminalLabels,
  tickCharacterMetersOverMinutes,
} from './worldSchema';

export function createClockFromTotalMinutes(totalMinutes: number): WorldClock {
  const safe = Math.max(0, Math.round(totalMinutes));
  const day = Math.floor(safe / 1440) + 1;
  const rem = safe % 1440;
  const hour = Math.floor(rem / 60);
  const minute = rem % 60;
  return { totalMinutes: safe, day, hour, minute };
}

export function createInitialClock(startHour = 8, startMinute = 30): WorldClock {
  return createClockFromTotalMinutes(startHour * 60 + startMinute);
}

const LUNAR_CYCLE: Array<{ phase: LunarPhase; label: string; glyph: string; baseLight: number }> = [
  { phase: 'waxing_crescent', label: 'Waxing Crescent', glyph: '🌒', baseLight: 0.28 },
  { phase: 'first_quarter', label: 'First Quarter', glyph: '🌓', baseLight: 0.48 },
  { phase: 'waxing_gibbous', label: 'Waxing Gibbous', glyph: '🌔', baseLight: 0.72 },
  { phase: 'full_moon', label: 'Full Moon', glyph: '🌕', baseLight: 0.92 },
  { phase: 'waning_gibbous', label: 'Waning Gibbous', glyph: '🌖', baseLight: 0.7 },
  { phase: 'last_quarter', label: 'Last Quarter', glyph: '🌗', baseLight: 0.45 },
  { phase: 'waning_crescent', label: 'Waning Crescent', glyph: '🌘', baseLight: 0.24 },
  { phase: 'new_moon', label: 'New Moon', glyph: '🌑', baseLight: 0.06 },
];

export function getLunarPhaseInfo(day: number | undefined): {
  phase: LunarPhase;
  label: string;
  glyph: string;
  baseLight: number;
} {
  const safeDay = Math.max(1, Math.floor(day ?? 1));
  return LUNAR_CYCLE[(safeDay - 1) % LUNAR_CYCLE.length];
}

export function computeMoonlightFactor(phase: LunarPhase, weatherKind: WeatherKind): number {
  const info = LUNAR_CYCLE.find((p) => p.phase === phase) ?? LUNAR_CYCLE[0];
  const cloudAttenuation: Record<WeatherKind, number> = {
    clear: 1.0,
    heatwave: 0.95,
    overcast: 0.45,
    snow: 0.55,
    fog: 0.32,
    rain: 0.25,
    storm: 0.12,
  };
  return Number(Math.max(0.04, Math.min(1, info.baseLight * (cloudAttenuation[weatherKind] ?? 0.5))).toFixed(2));
}

export function withLunarWeather(weather: WorldWeather, day: number | undefined): WorldWeather {
  const lunar = getLunarPhaseInfo(day);
  return {
    ...weather,
    lunarPhase: lunar.phase,
    moonlightFactor: computeMoonlightFactor(lunar.phase, weather.kind),
  };
}

export function formatWorldClock(
  clock: WorldClock | undefined,
  format: TimeFormat = '24h'
): string {
  const c = clock ?? createInitialClock();
  const mm = String(c.minute).padStart(2, '0');
  if (format === '12h') {
    const period = c.hour >= 12 ? 'PM' : 'AM';
    const h12 = c.hour % 12 === 0 ? 12 : c.hour % 12;
    return `Day ${c.day} · ${h12}:${mm} ${period}`;
  }
  const hh = String(c.hour).padStart(2, '0');
  return `Day ${c.day} · ${hh}:${mm}`;
}

/**
 * Formats a persisted `worldClockLabel` (e.g., "Day 1 · 14:30") into the user's preferred
 * 12h (AM/PM) or 24h display format so all UI logs stay unified.
 */
export function formatClockLabelForPreference(
  label: string,
  format: TimeFormat = '12h'
): string {
  const match = label.match(/^(Day\s+\d+\s*·\s*)(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return label;
  const prefix = match[1];
  let hour = Number(match[2]);
  const minute = match[3];
  const existingPeriod = match[4]?.toUpperCase();
  if (existingPeriod === 'PM' && hour < 12) hour += 12;
  if (existingPeriod === 'AM' && hour === 12) hour = 0;

  if (format === '12h') {
    const period = hour >= 12 ? 'PM' : 'AM';
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${prefix}${h12}:${minute} ${period}`;
  }
  return `${prefix}${String(hour).padStart(2, '0')}:${minute}`;
}

export function getDaylightPhase(clock: WorldClock | undefined): DaylightPhase {
  const h = clock?.hour ?? 9;
  if (h >= 5 && h < 7) return 'dawn';
  if (h >= 7 && h < 18) return 'day';
  if (h >= 18 && h < 20) return 'dusk';
  return 'night';
}

export function inferInitialWeather(
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat' | 'schema'>
): WorldWeather {
  if (world.schema?.weathers && world.schema.weathers.length > 0) {
    const first = world.schema.weathers[0];
    const baseTempC = 17;
    return {
      kind: inferWeatherKindFromCustom(first),
      customId: first.id,
      customLabel: first.label,
      baseTempC,
      ambientTempC: Number((baseTempC + first.tempOffsetC).toFixed(1)),
      wind: first.wind,
    };
  }
  const hay = `${world.title} ${world.setting} ${world.location} ${world.sceneThreat}`.toLowerCase();
  if (/\b(arctic|blizzard|snow|glacier|tundra|frozen|ice|winter|frost)\b/.test(hay)) {
    return { kind: 'snow', baseTempC: -6, ambientTempC: -6, wind: 55 };
  }
  if (/\b(desert|arid|dune|heatwave|scorching|wasteland|sahara)\b/.test(hay)) {
    return { kind: 'heatwave', baseTempC: 34, ambientTempC: 34, wind: 25 };
  }
  if (/\b(storm|hurricane|gale|thunder|tempest|lightning|lighthouse)\b/.test(hay)) {
    return { kind: 'storm', baseTempC: 11, ambientTempC: 9, wind: 68 };
  }
  if (/\b(rain|drizzle|flood|coastal|neon|noir|wet|monsoon)\b/.test(hay)) {
    return { kind: 'rain', baseTempC: 14, ambientTempC: 13, wind: 38 };
  }
  if (/\b(fog|mist|marsh|swamp|hollow|crypt|asylum)\b/.test(hay)) {
    return { kind: 'fog', baseTempC: 12, ambientTempC: 12, wind: 18 };
  }
  return { kind: 'overcast', baseTempC: 17, ambientTempC: 17, wind: 22 };
}

/**
 * Computes outdoor ambient temperature (°C) using a smooth diurnal curve (coldest at 03:00,
 * warmest at 15:00) plus custom or standard weather offsets.
 */
export function computeAmbientTempC(
  weather: WorldWeather,
  clock: WorldClock,
  schema?: WorldSchema
): number {
  const hourFloat = clock.hour + clock.minute / 60;
  // DinoSystem-style dynamic diurnal curve (coldest pre-dawn ~3-4 AM, warmest ~3 PM)
  // + gentle multi-day cold/warm front drift, configurable via schema.geography.diurnalSwingC
  const swing = schema?.geography?.diurnalSwingC ?? 7.0;
  const diurnal = Math.cos(((hourFloat - 15) / 24) * Math.PI * 2) * swing;
  const frontDrift = Math.sin(clock.day * 1.15) * 2.2;
  const custom = resolveActiveWeatherDef(weather, schema);
  if (custom) {
    return Number((weather.baseTempC + diurnal + frontDrift + custom.tempOffsetC).toFixed(1));
  }
  const weatherOffset =
    weather.kind === 'storm'
      ? -3.5
      : weather.kind === 'rain'
        ? -2.0
        : weather.kind === 'snow'
          ? -4.5
          : weather.kind === 'heatwave'
            ? 5.0
            : weather.kind === 'fog'
              ? -1.0
              : 0;
  return Number((weather.baseTempC + diurnal + frontDrift + weatherOffset).toFixed(1));
}

export interface ParsedActivityTime {
  minutes: number;
  activity: ThermalContext['activity'];
  explicit: boolean;
}

/**
 * Activity-based time approximation engine (non-real-time).
 * Extracts explicit durations ("wait 2 hours", "sleep until dawn", "nap 30 min") with safe
 * Engine Law clamps, or approximates realistic duration from the player's verb/activity.
 */
export function parseActionDurationMinutes(
  content: string,
  kind: 'action' | 'dialogue' | 'pass' | 'ooc',
  clock?: WorldClock
): ParsedActivityTime {
  if (kind === 'ooc') return { minutes: 0, activity: 'idle', explicit: false };
  const text = content.trim().toLowerCase();
  if (!text || kind === 'pass') return { minutes: 5, activity: 'idle', explicit: false };
  if (kind === 'dialogue') return { minutes: 1, activity: 'idle', explicit: false };

  const isSleep = /\b(sleep|nap|doze|slumber|rest for the night|crash for)\b/.test(text);
  const isWait = /\b(wait|rest|sit|camp|shelter|hold out|pass time|read)\b/.test(text);

  if (/\buntil\s+(?:dawn|morning|sunrise)\b/.test(text)) {
    const curHour = clock?.hour ?? 22;
    const targetHour = 6;
    const hoursDiff = curHour < targetHour ? targetHour - curHour : 24 - curHour + targetHour;
    const mins = Math.max(30, Math.min(600, hoursDiff * 60));
    return { minutes: mins, activity: isSleep ? 'sleeping' : 'idle', explicit: true };
  }
  if (/\buntil\s+(?:night|dusk|dark|sunset)\b/.test(text)) {
    const curHour = clock?.hour ?? 14;
    const targetHour = 20;
    const hoursDiff = curHour < targetHour ? targetHour - curHour : 24 - curHour + targetHour;
    const mins = Math.max(30, Math.min(480, hoursDiff * 60));
    return { minutes: mins, activity: isSleep ? 'sleeping' : 'idle', explicit: true };
  }

  const hrMatch = /\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/.exec(text);
  if (hrMatch) {
    const hrs = parseFloat(hrMatch[1]);
    if (Number.isFinite(hrs) && hrs > 0) {
      const cap = isSleep ? 600 : 240;
      return {
        minutes: Math.max(5, Math.min(cap, Math.round(hrs * 60))),
        activity: isSleep ? 'sleeping' : isWait ? 'idle' : 'moderate',
        explicit: true,
      };
    }
  }
  const minMatch = /\b(\d+)\s*(?:minutes?|mins?)\b/.exec(text);
  if (minMatch) {
    const mins = parseInt(minMatch[1], 10);
    if (Number.isFinite(mins) && mins > 0) {
      return {
        minutes: Math.max(1, Math.min(240, mins)),
        activity: isSleep ? 'sleeping' : isWait ? 'idle' : 'moderate',
        explicit: true,
      };
    }
  }

  if (isSleep) return { minutes: 360, activity: 'sleeping', explicit: false };
  if (/\b(scavenge|search|rummage|loot|forage|craft|repair|stitch|splint|barricade|fortify)\b/.test(text)) {
    return { minutes: 20, activity: 'moderate', explicit: false };
  }
  if (/\b(inspect|examine|investigate|decipher|hack|lockpick|pry|study)\b/.test(text)) {
    return { minutes: 12, activity: 'light', explicit: false };
  }
  if (/\b(bandage|disinfect|heal|treat|eat|drink|consume|equip|wear|put on|take off|remove)\b/.test(text)) {
    return { minutes: 6, activity: 'light', explicit: false };
  }
  if (/\b(attack|strike|slash|shoot|fight|sprint|run|flee|climb|vault|grapple|charge|dodge)\b/.test(text)) {
    return { minutes: 5, activity: 'heavy', explicit: false };
  }
  if (isWait) return { minutes: 30, activity: 'idle', explicit: false };

  return { minutes: 8, activity: 'light', explicit: false };
}

/**
 * Shifts active weather directly to a named custom weather ID (from `WEATHER:` director tag or rule).
 */
export function shiftWeatherToCustomId(
  weather: WorldWeather | undefined,
  clock: WorldClock | undefined,
  schema: WorldSchema | undefined,
  weatherId: string
): WorldWeather | null {
  if (!schema || schema.weathers.length === 0) return null;
  const target = schema.weathers.find(
    (w) => w.id.toLowerCase() === weatherId.trim().toLowerCase()
  );
  if (!target) return null;
  const baseTempC = weather?.baseTempC ?? 17;
  const curClock = clock ?? createInitialClock();
  const next: WorldWeather = {
    kind: inferWeatherKindFromCustom(target),
    customId: target.id,
    customLabel: target.label,
    baseTempC,
    ambientTempC: baseTempC,
    wind: target.wind,
  };
  next.ambientTempC = computeAmbientTempC(next, curClock, schema);
  return next;
}

export interface WeatherForecastSlot {
  slotIndex: number;
  day: number;
  hour: number;
  periodLabel: string;
  kind: WeatherKind;
  label: string;
  emoji: string;
  ambientTempC: number;
  wind: number;
  hazardous: boolean;
}

const WEATHER_EMOJI: Record<WeatherKind, string> = {
  clear: '☀️',
  overcast: '☁️',
  rain: '🌧️',
  storm: '⛈️',
  snow: '❄️',
  fog: '🌫️',
  heatwave: '🔥',
};

function seededUnit(seed: number, step: number): number {
  let x = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(step + 1, 0xc2b2ae35)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function deriveWeatherSeed(
  world?: Pick<WorldConfig, 'weatherSeed' | 'title' | 'location'> | null
): number {
  if (typeof world?.weatherSeed === 'number' && Number.isFinite(world.weatherSeed)) {
    return world.weatherSeed >>> 0;
  }
  const str = `${world?.title || 'clankersrealm'}:${world?.location || 'world'}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 133742;
}

const STANDARD_WEATHER_TRANSITIONS: Record<WeatherKind, WeatherKind[]> = {
  clear: ['clear', 'clear', 'overcast', 'fog'],
  overcast: ['clear', 'overcast', 'rain', 'fog'],
  rain: ['overcast', 'rain', 'storm', 'fog'],
  storm: ['rain', 'overcast'],
  snow: ['snow', 'overcast', 'clear'],
  fog: ['overcast', 'clear', 'rain'],
  heatwave: ['clear', 'heatwave', 'overcast'],
};

/**
 * Pure deterministic weather resolver for any simulated minute using `weatherSeed`.
 * Steps cleanly in 6-hour meteorological blocks so the forecast ALWAYS matches actual gameplay.
 */
export function resolveSeededWeatherAtMinutes(params: {
  weatherSeed: number;
  totalMinutes: number;
  baseWeather: WorldWeather;
  schema?: WorldSchema;
}): WorldWeather {
  const slot = Math.max(0, Math.floor(params.totalMinutes / 360));
  const clock = createClockFromTotalMinutes(params.totalMinutes);
  const shiftChance = Math.max(
    0.15,
    Math.min(0.85, (params.schema?.odds?.weatherShiftChance ?? DEFAULT_WORLD_ODDS.weatherShiftChance) / 100)
  );

  if (params.schema && params.schema.weathers.length > 0) {
    const pool = params.schema.weathers;
    let idx = Math.max(
      0,
      pool.findIndex((w) => w.id === params.baseWeather.customId)
    );
    for (let s = 1; s <= slot; s += 1) {
      const r1 = seededUnit(params.weatherSeed, s * 2);
      if (pool.length > 1 && r1 < shiftChance) {
        const r2 = seededUnit(params.weatherSeed, s * 2 + 1);
        idx = Math.floor(r2 * pool.length) % pool.length;
      }
    }
    const def = pool[idx] ?? pool[0];
    const nextW: WorldWeather = {
      kind: inferWeatherKindFromCustom(def),
      customId: def.id,
      customLabel: def.label,
      baseTempC: params.baseWeather.baseTempC,
      ambientTempC: params.baseWeather.baseTempC,
      wind: def.wind,
    };
    nextW.ambientTempC = computeAmbientTempC(nextW, clock, params.schema);
    return nextW;
  }

  let kind: WeatherKind = params.baseWeather.kind;
  for (let s = 1; s <= slot; s += 1) {
    const r1 = seededUnit(params.weatherSeed, s * 2);
    if (r1 < shiftChance) {
      const choices = STANDARD_WEATHER_TRANSITIONS[kind] ?? ['overcast'];
      const r2 = seededUnit(params.weatherSeed, s * 2 + 1);
      kind = choices[Math.floor(r2 * choices.length)] ?? kind;
    }
  }
  const wind =
    kind === 'storm'
      ? 70
      : kind === 'rain' || kind === 'snow'
        ? 42
        : kind === 'fog'
          ? 14
          : 24;
  const nextWeather: WorldWeather = {
    ...params.baseWeather,
    kind,
    wind,
    ambientTempC: computeAmbientTempC({ ...params.baseWeather, kind, wind }, clock),
  };
  return nextWeather;
}

/**
 * Generates an accurate multi-period forecast (default 8 x 6h slots = 48 hours)
 * strictly from `weatherSeed` so players can plan travel, shelter, and clothing ahead.
 */
export function buildWeatherForecast(params: {
  weatherSeed: number;
  clock?: WorldClock;
  baseWeather?: WorldWeather;
  schema?: WorldSchema;
  slots?: number;
}): WeatherForecastSlot[] {
  const curClock = params.clock ?? createInitialClock();
  const baseWeather: WorldWeather = params.baseWeather ?? {
    kind: 'overcast',
    baseTempC: 17,
    ambientTempC: 17,
    wind: 22,
  };
  const startSlot = Math.floor(curClock.totalMinutes / 360);
  const count = Math.max(2, Math.min(12, params.slots ?? 8));
  const out: WeatherForecastSlot[] = [];

  for (let i = 0; i < count; i += 1) {
    const slotIndex = startSlot + i;
    const sampleMinutes = slotIndex * 360 + 180; // midpoint of the 6h block
    const c = createClockFromTotalMinutes(sampleMinutes);
    const w = resolveSeededWeatherAtMinutes({
      weatherSeed: params.weatherSeed,
      totalMinutes: sampleMinutes,
      baseWeather,
      schema: params.schema,
    });
    const custom = resolveActiveWeatherDef(w, params.schema);
    const periodLabel =
      c.hour < 6 ? 'Night' : c.hour < 12 ? 'Morning' : c.hour < 18 ? 'Afternoon' : 'Evening';
    const emoji =
      custom?.icon?.kind === 'emoji' ? custom.icon.value : WEATHER_EMOJI[w.kind] || '☁️';
    out.push({
      slotIndex,
      day: c.day,
      hour: c.hour,
      periodLabel,
      kind: w.kind,
      label: custom?.label || w.customLabel || `${w.kind[0].toUpperCase()}${w.kind.slice(1)}`,
      emoji,
      ambientTempC: w.ambientTempC,
      wind: w.wind,
      hazardous: w.kind === 'storm' || w.kind === 'snow' || w.kind === 'heatwave' || w.wind >= 55,
    });
  }
  return out;
}

/**
 * Advances the World Clock and evolves weather deterministically when `weatherSeed` is supplied
 * (falling back cleanly to seeded derivation or `rng` for legacy callers).
 */
export function advanceWorldClock(
  clock: WorldClock | undefined,
  weather: WorldWeather | undefined,
  minutes: number,
  rng: () => number = Math.random,
  schema?: WorldSchema,
  weatherSeed?: number
): { clock: WorldClock; weather: WorldWeather } {
  const prevClock = clock ?? createInitialClock();
  const nextClock = createClockFromTotalMinutes(prevClock.totalMinutes + Math.max(0, Math.round(minutes)));
  const prevWeather: WorldWeather = weather ?? {
    kind: 'overcast',
    baseTempC: 16,
    ambientTempC: 16,
    wind: 25,
  };

  if (typeof weatherSeed === 'number' && Number.isFinite(weatherSeed)) {
    const nextWeather = withLunarWeather(
      resolveSeededWeatherAtMinutes({
        weatherSeed,
        totalMinutes: nextClock.totalMinutes,
        baseWeather: prevWeather,
        schema,
      }),
      nextClock.day
    );
    return { clock: nextClock, weather: nextWeather };
  }

  const shiftChance = (schema?.odds?.weatherShiftChance ?? DEFAULT_WORLD_ODDS.weatherShiftChance) / 100;

  // Custom Scenario Weather pool rotation
  if (schema && schema.weathers.length > 0) {
    let activeDef = resolveActiveWeatherDef(prevWeather, schema) ?? schema.weathers[0];
    if (minutes >= 120 && schema.weathers.length > 1 && rng() < shiftChance) {
      activeDef = schema.weathers[Math.floor(rng() * schema.weathers.length)] ?? activeDef;
    }
    const nextW: WorldWeather = {
      kind: inferWeatherKindFromCustom(activeDef),
      customId: activeDef.id,
      customLabel: activeDef.label,
      baseTempC: prevWeather.baseTempC,
      ambientTempC: prevWeather.ambientTempC,
      wind: activeDef.wind,
    };
    nextW.ambientTempC = computeAmbientTempC(nextW, nextClock, schema);
    return { clock: nextClock, weather: withLunarWeather(nextW, nextClock.day) };
  }

  let nextKind: WeatherKind = prevWeather.kind;
  let nextWind = prevWeather.wind;

  if (minutes >= 120 && rng() < shiftChance) {
    const transitions: Record<WeatherKind, WeatherKind[]> = {
      clear: ['clear', 'overcast', 'fog'],
      overcast: ['clear', 'rain', 'fog', 'overcast'],
      rain: ['overcast', 'storm', 'rain', 'fog'],
      storm: ['rain', 'overcast'],
      snow: ['snow', 'overcast', 'clear'],
      fog: ['overcast', 'clear', 'rain'],
      heatwave: ['clear', 'heatwave', 'overcast'],
    };
    const pool = transitions[prevWeather.kind] ?? ['overcast'];
    nextKind = pool[Math.floor(rng() * pool.length)] ?? prevWeather.kind;
    nextWind =
      nextKind === 'storm'
        ? 70
        : nextKind === 'rain' || nextKind === 'snow'
          ? 42
          : nextKind === 'fog'
            ? 14
            : 24;
  }

  const nextWeather: WorldWeather = {
    ...prevWeather,
    kind: nextKind,
    wind: nextWind,
    ambientTempC: computeAmbientTempC({ ...prevWeather, kind: nextKind, wind: nextWind }, nextClock),
  };

  return { clock: nextClock, weather: withLunarWeather(nextWeather, nextClock.day) };
}

/**
 * Unified single-pipeline character tick over `minutes` of simulated activity.
 * Runs strict deterministic tick order:
 * 1) Weather & core needs (gated by `schema.coreNeeds` & `schema.odds.needsPace`)
 * 2) 17-part body wounds, bleeding, dirty bandages, infection & healing
 * 3) Custom meters drift + active custom weather `meterEffects` + `onZero`/`onMax` boundary triggers
 * 4) Declarative `WorldRuleBlock` single non-recursive pass
 * Long actions (>30m, e.g. sleep 8h) automatically step in 30-min slices and interrupt early
 * if a lethal/critical rule or meter boundary triggers!
 */
export function tickCharacterSimulation(params: {
  profile: CharacterProfile;
  minutes: number;
  thermal: ThermalContext;
  schema?: WorldSchema;
  room?: CampaignMapNode | null;
  clock?: WorldClock;
  weather?: WorldWeather;
  aloneInRoom?: boolean;
  isDarkRoom?: boolean;
  rng?: () => number;
}): {
  profile: CharacterProfile;
  events: string[];
  spawnedEnemies: RoomEnemy[];
  weatherShiftTo?: string;
  interruptedAtMinute?: number;
} {
  const { thermal, schema, room, weather, rng } = params;
  const totalMinutes = Math.max(0, Math.round(params.minutes));
  const body0 = ensureBodyState(params.profile.body);
  if (body0.deceased || totalMinutes <= 0) {
    return { profile: params.profile, events: [], spawnedEnemies: [] };
  }

  const hasLongStepRules = Boolean(
    schema &&
      (schema.rules.some((r) => r.enabled && r.trigger === 'on_tick') ||
        schema.meters.some((m) => (m.onZero && m.onZero !== 'none') || (m.onMax && m.onMax !== 'none')))
  );
  const sliceSize = hasLongStepRules && totalMinutes > 30 ? 30 : totalMinutes;

  let curProfile: CharacterProfile = {
    ...params.profile,
    customMeters: ensureCharacterMeters(params.profile.customMeters, schema),
  };
  let curClock = params.clock ?? createInitialClock();
  const events: string[] = [];
  const spawnedEnemies: RoomEnemy[] = [];
  let weatherShiftTo: string | undefined;
  let interruptedAtMinute: number | undefined;

  const core = schema?.coreNeeds ?? DEFAULT_CORE_NEEDS;
  const pace = schema?.odds?.needsPace ?? DEFAULT_WORLD_ODDS.needsPace;
  const terms = resolveTerminalLabels(schema);
  const activeCustomWeather = resolveActiveWeatherDef(weather, schema);

  let remaining = totalMinutes;
  while (remaining > 0) {
    const step = Math.min(sliceSize, remaining);
    remaining -= step;
    curClock = createClockFromTotalMinutes(curClock.totalMinutes + step);

    const stepBody0 = ensureBodyState(curProfile.body);
    if (stepBody0.deceased) break;

    const needs0 = ensurePhysiologyNeeds(curProfile.needs);
    const skills0 = ensureCharacterSkills(curProfile.skills, curProfile.occupation);
    const temp0 = curProfile.bodyTempC ?? 37.0;

    // 1. Core physiology + thermal balance (scaled by `odds.needsPace` & gated by `coreNeeds`)
    const phys = tickPhysiologyOverMinutes({
      needs: needs0,
      body: stepBody0,
      bodyTempC: temp0,
      gear: curProfile.gear,
      skills: skills0,
      minutes: step * pace,
      thermal,
    });

    // Freeze disabled core needs cleanly at their pre-tick level
    const gatedNeeds = {
      ...phys.needs,
      hunger: core.hunger ? phys.needs.hunger : needs0.hunger,
      thirst: core.thirst ? phys.needs.thirst : needs0.thirst,
      fatigue: core.fatigue ? phys.needs.fatigue : needs0.fatigue,
      exertion: core.fatigue ? phys.needs.exertion : needs0.exertion,
      boredom: core.boredom ? phys.needs.boredom : needs0.boredom,
      wetness: core.temperature ? phys.needs.wetness : 0,
    };
    const gatedTempC = core.temperature ? phys.bodyTempC : 37.0;

    // Custom outdoor weather wetness & garment wear (e.g. Acid Rain or heavy custom downpour)
    let nextGear = curProfile.gear;
    if (activeCustomWeather && !thermal.indoor) {
      if (core.temperature && activeCustomWeather.wetnessPerHour > 0) {
        gatedNeeds.wetness = Math.min(
          100,
          Math.round(gatedNeeds.wetness + (activeCustomWeather.wetnessPerHour * step) / 60)
        );
      }
      if (activeCustomWeather.garmentWearPerHour && activeCustomWeather.garmentWearPerHour > 0) {
        const wear = (activeCustomWeather.garmentWearPerHour * step) / 60;
        nextGear = nextGear.map((g) =>
          g.equipped && g.clothing
            ? { ...g, condition: Math.max(0, Math.round((g.condition ?? 100) - wear)) }
            : g
        );
      }
    }

    // 2. 17-part body wounds, bleeding, dirty bandages, infection, and healing
    const bodyTick = tickBodyOverMinutes(phys.body, step * pace, {
      sleeping: thermal.activity === 'sleeping',
      wetness: gatedNeeds.wetness,
      hypothermic: core.temperature && gatedTempC <= 34.0,
      starving: core.hunger && gatedNeeds.hunger >= 92,
      dehydrated: core.thirst && gatedNeeds.thirst >= 92,
      firstAidRecoveryMult: 1 + skills0.firstAid.level * 0.08,
    });

    // Respect non-lethal mode when body hits 0% naturally
    let stepBody = bodyTick.body;
    if (stepBody.deceased && !terms.lethalMode) {
      stepBody = {
        ...stepBody,
        deceased: false,
        incapacitated: true,
      };
    }
    events.push(...bodyTick.events);

    // 3. Active equipped light sources drain over simulated time
    nextGear = nextGear.map((item) => {
      if (item.kind === 'light' && item.equipped && typeof item.lightMinutes === 'number') {
        const rem = Math.max(0, item.lightMinutes - step);
        if (rem === 0 && item.lightMinutes > 0) {
          events.push(`${item.name} flickered out (battery/fuel depleted).`);
        }
        return { ...item, lightMinutes: rem, equipped: rem > 0 ? item.equipped : false };
      }
      return item;
    });

    // 4. Custom Meters hourly drift + active weather meterEffects + onZero/onMax boundary behaviors
    const meterTick = tickCharacterMetersOverMinutes({
      meters: curProfile.customMeters,
      schema,
      weather,
      indoor: thermal.indoor,
      minutes: step,
    });
    let nextMeters = meterTick.meters;
    let shouldInterrupt = false;

    // 4B. Base HP Buffer Primitive: depleted vital modules & extreme core survival needs drain HP instead of instant-killing!
    const stepHours = (step / 60) * (schema?.odds?.needsPace ?? 1.0);
    let totalHpDrain = meterTick.hpDrainTotal;
    const drainNotes = [...meterTick.hpDrainReasons];

    if (core.hunger && gatedNeeds.hunger >= 95) {
      const d = Math.max(1, Math.round(10 * stepHours));
      totalHpDrain += d;
      drainNotes.push(`Starvation (-${d} HP)`);
    }
    if (core.thirst && gatedNeeds.thirst >= 95) {
      const d = Math.max(1, Math.round(14 * stepHours));
      totalHpDrain += d;
      drainNotes.push(`Dehydration (-${d} HP)`);
    }
    if (core.temperature && gatedTempC <= 34.0) {
      const d = Math.max(1, Math.round(14 * stepHours));
      totalHpDrain += d;
      drainNotes.push(`Severe Hypothermia (-${d} HP)`);
    }

    if (totalHpDrain > 0) {
      const nextHealth = Math.max(0, stepBody.overallHealth - totalHpDrain);
      stepBody = {
        ...stepBody,
        overallHealth: nextHealth,
        ...(nextHealth <= 0
          ? {
              incapacitated: true,
              deceased: terms.lethalMode,
              deathCause: drainNotes[0] || 'HP depleted by critical vital failure',
            }
          : {}),
      };
      events.push(`HP Buffer Draining: ${drainNotes.join(', ')} (HP ${Math.round(nextHealth)}/100)`);
      shouldInterrupt = true;
    }

    for (const bev of meterTick.boundaryEvents) {
      if (bev.behavior === 'drain_hp') {
        // Routed cleanly through the HP Buffer Primitive above!
        continue;
      }
      events.push(bev.message);
      if (bev.behavior === 'terminal') {
        stepBody = {
          ...stepBody,
          overallHealth: 0,
          incapacitated: true,
          deceased: terms.lethalMode,
          deathCause: bev.message,
        };
        shouldInterrupt = true;
      } else if (bev.behavior === 'incapacitate') {
        stepBody = { ...stepBody, incapacitated: true };
        shouldInterrupt = true;
      } else if (bev.behavior === 'inflict_wound') {
        const partId = selectContextualBodyPart(bev.meterLabel, rng);
        const wHit = inflictWound({
          body: stepBody,
          partId,
          baseType: 'laceration',
          severity: 2,
          cause: bev.message,
          currentMinute: curClock.totalMinutes,
          rng,
        });
        stepBody = wHit.body;
        events.push(wHit.summary);
        shouldInterrupt = true;
      } else if (bev.behavior === 'spawn_enemy') {
        spawnedEnemies.push({
          id: `meter-en-${Date.now().toString(36).slice(-4)}`,
          name: `${bev.meterLabel} Threat`,
          threatLevel: 2,
          vitality: 3,
          maxVitality: 3,
          defeated: false,
        });
        shouldInterrupt = true;
      }
    }

    curProfile = {
      ...curProfile,
      hp: Math.round(stepBody.overallHealth),
      maxHp: 100,
      energy: Math.max(0, Math.round(100 - gatedNeeds.exertion)),
      maxEnergy: 100,
      condition: stepBody.deceased
        ? terms.terminalLabel
        : stepBody.incapacitated
          ? terms.incapacitatedLabel
          : stepBody.bleedingRate > 0
            ? 'Bleeding'
            : stepBody.openWoundCount > 0 || stepBody.bandagedWoundCount > 0
              ? 'Injured'
              : core.temperature && gatedTempC <= 35.0
                ? 'Hypothermic'
                : 'Healthy',
      body: stepBody,
      needs: gatedNeeds,
      bodyTempC: gatedTempC,
      customMeters: nextMeters,
      skills: skills0,
      gear: nextGear,
      inventory: nextGear.map((g) => g.name),
    };

    // 5. Declarative WorldRuleBlock single non-recursive pass (`on_tick`)
    if (schema && schema.rules.length > 0 && !curProfile.body?.deceased) {
      const ruleRes = evaluateWorldRules({
        trigger: 'on_tick',
        actor: curProfile,
        schema,
        room: room ?? null,
        clock: curClock,
        weather,
        aloneInRoom: params.aloneInRoom ?? false,
        isDarkRoom: params.isDarkRoom ?? false,
        minutesElapsed: step,
        rng,
      });
      curProfile = ruleRes.actor;
      nextMeters = curProfile.customMeters ?? nextMeters;
      events.push(...ruleRes.events);
      spawnedEnemies.push(...ruleRes.spawnedEnemies);
      if (ruleRes.weatherShiftTo) weatherShiftTo = ruleRes.weatherShiftTo;
      if (ruleRes.interruptSleep) shouldInterrupt = true;
    }

    if (shouldInterrupt && remaining > 0) {
      interruptedAtMinute = curClock.totalMinutes;
      events.push(`Interrupted at ${formatWorldClock(curClock)}!`);
      break;
    }
  }

  return {
    profile: curProfile,
    events,
    spawnedEnemies,
    ...(weatherShiftTo ? { weatherShiftTo } : {}),
    ...(interruptedAtMinute !== undefined ? { interruptedAtMinute } : {}),
  };
}
