import type {
  CharacterProfile,
  CharacterStats,
  CustomSkillDef,
  EnemyAttackEffect,
  GearItem,
  GmStorytellerStyle,
  InhabitantFaction,
  CampaignMapNode,
  MedicalActionKind,
  MeterBoundaryBehavior,
  PrimitiveId,
  ScenarioCustomRecipe,
  ScenarioMeterDef,
  ScenarioMeterThreshold,
  ScenarioWeatherDef,
  SkillId,
  UiIconSpec,
  WeatherKind,
  WorldActionVerbDef,
  WorldConfig,
  WorldContentTone,
  WorldCoreNeedsConfig,
  WorldFateTokenConfig,
  WorldForecastAccessConfig,
  WorldGeography,
  WorldGmPersona,
  WorldInhabitantDef,
  WorldOccupationDef,
  WorldOddsConfig,
  WorldSchema,
  WorldStarterItemOption,
  WorldStatProfileDef,
  WorldTraitOption,
  WorldTraitPool,
  WorldUiTheme,
  WorldWeather,
  WoundArchetype,
} from '../../types/rpg';
import { SKILL_ORDER } from './skills';
import { sanitizeCustomStatusDef } from './customStatuses';
import { sanitizeGoalDef } from './goals';
import { sanitizeJobDef, sanitizeRecurringBillDef, sanitizeScheduleSlot } from './ecosystem';
import { sanitizeFacilityDef } from './safehouse';
import { sanitizeHexColor, sanitizeUiIconSpec } from './svgSanitize';

/**
 * Single source of truth for WorldSchema collection limits.
 * Shared across sanitizers (`ensureWorldSchema`), external JSON parser (`parseExternalWorldPatch`),
 * and additive merges (`mergeWorldSchemaPatch`) so caps can NEVER drift or silently truncate merged items.
 */
export const SCHEMA_CAPS = {
  meters: 6,
  weathers: 8,
  customItems: 32,
  customRecipes: 16,
  rules: 16,
  inhabitants: 16,
  occupations: 12,
  statProfiles: 8,
  starterItemPool: 24,
  customActions: 12,
  goals: 12,
  jobs: 10,
  recurringBills: 10,
  facilities: 12,
  skills: 16,
  traitsPerSide: 16,
  lootLoreChars: 420,
} as const;

export const NARRATOR_VOICE_PRESETS: {
  id: 'dry_camera' | 'gritty_realism' | 'slice_of_life' | 'noir_minimal';
  label: string;
  tagline: string;
  instruction: string;
}[] = [
  {
    id: 'dry_camera',
    label: 'Dry Film Camera',
    tagline: 'Objective, punchy cinema — concrete sights, sounds, and body language with zero purple prose.',
    instruction:
      'Write like an objective modern film script / camera lens in plain, grounded 3rd-person. Describe only observable actions, facial expressions, posture, and physical details. Never use flowery metaphors ("dust motes dancing", "air tastes of", "heavy silence waiting").',
  },
  {
    id: 'gritty_realism',
    label: 'Gritty Realism',
    tagline: 'Taut, physical, unsentimental survival fiction — blunt consequences and human friction.',
    instruction:
      'Write taut, unsentimental 3rd-person realism. Keep sentences short, physical, and blunt. Show cold, pain, fear, and human awkwardness directly without melodrama or RPG narrator clichés.',
  },
  {
    id: 'slice_of_life',
    label: 'Grounded Slice-of-Life',
    tagline: 'Natural everyday dialogue, subtle social cues, and warm lived-in detail.',
    instruction:
      'Write natural, character-driven 3rd-person modern fiction. Focus on realistic conversation, small human mannerisms, everyday atmosphere, and genuine emotional reactions.',
  },
  {
    id: 'noir_minimal',
    label: 'Noir Minimalist',
    tagline: 'Spare, sharp, understated prose — terse observations and quiet tension.',
    instruction:
      'Write spare, understated 3rd-person noir prose. Short declarative sentences, sharp character tells, zero melodrama, zero tabletop jargon.',
  },
];

export const GM_PERSONA_PRESETS: WorldGmPersona[] = [
  {
    id: 'classic',
    name: 'Classic',
    icon: { kind: 'emoji', value: '⚖️' },
    style: 'balanced',
    demeanor: 'Grounded, fair, and atmospheric — escalates tension steadily with breathing room between crises.',
  },
  {
    id: 'wildcard',
    name: 'Wildcard',
    icon: { kind: 'emoji', value: '🎲' },
    style: 'chaotic',
    demeanor: 'Unpredictable and volatile — swings between sudden windfalls, abrupt ambushes, and unexpected curveballs.',
  },
  {
    id: 'story-first',
    name: 'Story-First',
    icon: { kind: 'emoji', value: '🕯️' },
    style: 'merciful',
    demeanor: 'Character-driven and atmospheric — gives longer breathers, generous finds, and deeper NPC moments.',
  },
  {
    id: 'unforgiving',
    name: 'Unforgiving',
    icon: { kind: 'emoji', value: '💀' },
    style: 'brutal',
    demeanor: 'Stark, impartial, and relentless — scarce supplies, harsh consequences, and zero plot armor.',
  },
];

export const DEFAULT_FATE_TOKEN: WorldFateTokenConfig = {
  name: 'Fate Tokens',
  icon: { kind: 'emoji', value: '🍀' },
  startingCount: 3,
  maxCount: 5,
};

export function inferMeterEmoji(label: string): UiIconSpec {
  const l = label.toLowerCase();
  if (/infect|virus|plague|blight|toxic|poison|venom/.test(l)) return { kind: 'emoji', value: '🦠' };
  if (/rad|fallout|nuke|gamma/.test(l)) return { kind: 'emoji', value: '☢️' };
  if (/hunger|food|starv|appetite|ration/.test(l)) return { kind: 'emoji', value: '🍖' };
  if (/thirst|hydrat|water|dehydrat/.test(l)) return { kind: 'emoji', value: '💧' };
  if (/fatigue|tired|sleep|exhaust|drows/.test(l)) return { kind: 'emoji', value: '😴' };
  if (/bored|tedium|ennui/.test(l)) return { kind: 'emoji', value: '🎭' };
  if (/stamina|energy|vigor|endur/.test(l)) return { kind: 'emoji', value: '⚡' };
  if (/stress|panic|fear|dread|terror|sanity/.test(l)) return { kind: 'emoji', value: '😰' };
  if (/pain|ache|agony|trauma|bleed/.test(l)) return { kind: 'emoji', value: '🩹' };
  if (/morale|hope|spirit|resolve|courage/.test(l)) return { kind: 'emoji', value: '🔥' };
  if (/mana|arcana|magic|ether|psi/.test(l)) return { kind: 'emoji', value: '🔮' };
  if (/light|lantern|torch|fuel|battery|power/.test(l)) return { kind: 'emoji', value: '🏮' };
  if (/oxy|air|breath|o2/.test(l)) return { kind: 'emoji', value: '🫧' };
  if (/blood|vamp|crimson/.test(l)) return { kind: 'emoji', value: '🩸' };
  if (/wanted|alert|alarm|trace|suspicion/.test(l)) return { kind: 'emoji', value: '🚨' };
  if (/cred|fame|rep|rizz|charm|lust|arousal/.test(l)) return { kind: 'emoji', value: '✨' };
  if (/cold|frost|freeze|chill|hypotherm/.test(l)) return { kind: 'emoji', value: '❄️' };
  if (/temp|warmth|heat|fever/.test(l)) return { kind: 'emoji', value: '🌡️' };
  if (/steam|pressure/.test(l)) return { kind: 'emoji', value: '⚙️' };
  if (/health|hp|vitality/.test(l)) return { kind: 'emoji', value: '❤️' };
  return { kind: 'emoji', value: '📊' };
}

export function inferWeatherEmoji(label: string): UiIconSpec {
  const l = label.toLowerCase();
  if (/thunder|lightning|tempest/.test(l)) return { kind: 'emoji', value: '⛈️' };
  if (/blizzard|snow|frost|ice|winter|sleet/.test(l)) return { kind: 'emoji', value: '❄️' };
  if (/acid|toxic|rad|fallout/.test(l)) return { kind: 'emoji', value: '☢️' };
  if (/rain|drizzle|shower|monsoon|downpour/.test(l)) return { kind: 'emoji', value: '🌧️' };
  if (/fog|mist|haze|smog|ash/.test(l)) return { kind: 'emoji', value: '🌫️' };
  if (/clear|sun|bright|fair|warm|heat/.test(l)) return { kind: 'emoji', value: '☀️' };
  if (/overcast|cloud|grey|gray|dull/.test(l)) return { kind: 'emoji', value: '☁️' };
  if (/wind|gale|gust|dust|sand/.test(l)) return { kind: 'emoji', value: '💨' };
  return { kind: 'emoji', value: '🌤️' };
}

function clampStatTriple(raw?: Partial<CharacterStats>): CharacterStats {
  const stats: CharacterStats = {
    body: Math.max(-1, Math.min(3, Math.round(raw?.body ?? 1))),
    mind: Math.max(-1, Math.min(3, Math.round(raw?.mind ?? 1))),
    craft: Math.max(-1, Math.min(3, Math.round(raw?.craft ?? 1))),
  };
  let sum = stats.body + stats.mind + stats.craft;
  const order: (keyof CharacterStats)[] = ['body', 'mind', 'craft'];
  while (sum > 3) {
    order.sort((a, b) => stats[b] - stats[a]);
    if (stats[order[0]] <= -1) break;
    stats[order[0]] -= 1;
    sum -= 1;
  }
  return stats;
}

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
      name: partial?.currency?.name || 'Gold',
      symbol: partial?.currency?.symbol || 'G',
      startingBalance:
        typeof partial?.currency?.startingBalance === 'number'
          ? Math.max(0, Math.round(partial.currency.startingBalance))
          : 40,
      icon: partial?.currency?.icon ?? { kind: 'emoji', value: '🪙' },
      ...(partial?.currency?.barterOnly ? { barterOnly: true } : {}),
    },
    customItems: Array.isArray(partial?.customItems)
      ? partial.customItems.map((i) => ({ ...i }))
      : [],
    customRecipes: Array.isArray(partial?.customRecipes)
      ? partial.customRecipes.map((r) => ({ ...r }))
      : [],
    rules: Array.isArray(partial?.rules) ? partial.rules.map((r) => ({ ...r })) : [],
    ...(partial?.gmPersona ? { gmPersona: { ...partial.gmPersona } } : {}),
    ...(partial?.contentTone ? { contentTone: partial.contentTone } : {}),
    ...(partial?.lootLore ? { lootLore: partial.lootLore } : {}),
    ...(partial?.fateToken ? { fateToken: { ...partial.fateToken } } : {}),
    ...(partial?.traitPool
      ? {
          traitPool: {
            strengths: partial.traitPool.strengths.map((t) => ({ ...t })),
            flaws: partial.traitPool.flaws.map((t) => ({ ...t })),
          },
        }
      : {}),
    ...(Array.isArray(partial?.starterItemPool)
      ? { starterItemPool: partial.starterItemPool.map((it) => ({ ...it })) }
      : {}),
    ...(Array.isArray(partial?.customActions)
      ? { customActions: partial.customActions.map((a) => ({ ...a, keywords: [...a.keywords] })) }
      : {}),
    ...(Array.isArray(partial?.inhabitants)
      ? { inhabitants: partial.inhabitants.map((h) => ({ ...h })) }
      : {}),
    ...(Array.isArray(partial?.occupations)
      ? { occupations: partial.occupations.map((o) => ({ ...o, startingSkills: { ...o.startingSkills } })) }
      : {}),
    ...(Array.isArray(partial?.statProfiles)
      ? { statProfiles: partial.statProfiles.map((sp) => ({ ...sp, stats: clampStatTriple(sp.stats) })) }
      : {}),
    ...(Array.isArray(partial?.goals)
      ? { goals: partial.goals.map((g) => ({ ...g, conditions: g.conditions.map((c) => ({ ...c })) })) }
      : {}),
    ...(Array.isArray(partial?.customStatuses)
      ? { customStatuses: partial.customStatuses.map((st) => ({ ...st })) }
      : {}),
    ...(Array.isArray(partial?.jobs) ? { jobs: partial.jobs.map((j) => ({ ...j })) } : {}),
    ...(Array.isArray(partial?.recurringBills)
      ? { recurringBills: partial.recurringBills.map((b) => ({ ...b })) }
      : {}),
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
  const rawPol = String(raw.polarity ?? '').toLowerCase();
  const polarity: ScenarioMeterDef['polarity'] =
    rawPol === 'lower_good' || rawPol === 'negative'
      ? 'lower_good'
      : rawPol === 'fill_peak'
        ? 'fill_peak'
        : 'higher_good';

  const initial = Number.isFinite(raw.initial)
    ? clamp(Math.round(Number(raw.initial)), min, max)
    : polarity === 'lower_good' || polarity === 'fill_peak'
      ? min
      : max;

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

  const icon = sanitizeUiIconSpec(raw.icon) ?? inferMeterEmoji(label);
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
    icon,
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
    ...(raw.hiddenUntilTriggered ? { hiddenUntilTriggered: true } : {}),
  };
}

export function sanitizeWeatherDef(raw: Partial<ScenarioWeatherDef>): ScenarioWeatherDef | null {
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 34) : '';
  const id = slugifyMeterId(typeof raw.id === 'string' && raw.id.trim() ? raw.id : label);
  if (!id || !label) return null;

  const rawAmb = typeof raw.ambienceStyle === 'string' ? raw.ambienceStyle.toLowerCase() : '';
  const validAmb = new Set(['wind', 'rain', 'storm', 'eerie', 'scifi', 'calm']);
  const ambienceStyle: ScenarioWeatherDef['ambienceStyle'] = validAmb.has(rawAmb)
    ? (rawAmb as ScenarioWeatherDef['ambienceStyle'])
    : /thunder|storm|lightning|blizzard/.test(rawAmb)
      ? 'storm'
      : /rain|drizzle|shower/.test(rawAmb)
        ? 'rain'
        : /fog|muffled|eerie|dark|ash|rad/.test(rawAmb)
          ? 'eerie'
          : /scifi|hum|cyber|neon|space/.test(rawAmb)
            ? 'scifi'
            : /bird|calm|quiet|clear|gentle/.test(rawAmb)
              ? 'calm'
              : 'wind';

  const rawWind = raw.wind as unknown;
  const parsedWind =
    typeof rawWind === 'number' && Number.isFinite(rawWind)
      ? clamp(Math.round(rawWind), 0, 100)
      : typeof rawWind === 'string'
        ? /severe|gale|extreme|hurricane/i.test(rawWind)
          ? 90
          : /strong|heavy|high/i.test(rawWind)
            ? 70
            : /moderate|medium|steady/i.test(rawWind)
              ? 40
              : /light|gentle|low|calm|none/i.test(rawWind)
                ? 15
                : 25
        : 25;

  const icon = sanitizeUiIconSpec(raw.icon) ?? inferWeatherEmoji(label);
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
    wind: parsedWind,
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
    ...(typeof raw.coreNeeds?.detailedMetabolism === 'boolean'
      ? { detailedMetabolism: raw.coreNeeds.detailedMetabolism }
      : {}),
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

  const validBorderKinds = new Set([
    'ocean_island',
    'mountain_ring',
    'quarantine_wall',
    'canyon_chasm',
    'wasteland_storm',
    'dense_wilderness',
  ]);
  const rawBorder = raw.geography?.worldBorder;
  const worldBorder =
    rawBorder && typeof rawBorder === 'object'
      ? {
          kind: (validBorderKinds.has(String(rawBorder.kind))
            ? rawBorder.kind
            : 'mountain_ring') as NonNullable<WorldGeography['worldBorder']>['kind'],
          label:
            typeof rawBorder.label === 'string' && rawBorder.label.trim()
              ? rawBorder.label.trim().slice(0, 64)
              : 'Impassable Frontier',
          radiusChunks: Number.isFinite(rawBorder.radiusChunks)
            ? clamp(Math.round(Number(rawBorder.radiusChunks)), 1, 4)
            : 2,
          ...(typeof rawBorder.impassableReason === 'string' && rawBorder.impassableReason.trim()
            ? { impassableReason: rawBorder.impassableReason.trim().slice(0, 120) }
            : {}),
        }
      : undefined;

  const validWallStyles = new Set(['brick', 'stone', 'wood', 'metal', 'cave', 'bamboo']);
  const validFloorStyles = new Set([
    'wood_planks',
    'stone_slab',
    'concrete',
    'ceramic_tile',
    'metal_grate',
    'cave_earth',
  ]);
  const validAmbientProps = new Set([
    'moss',
    'cracks',
    'clutter',
    'puddles',
    'ash',
    'cobwebs',
    'rugs',
  ]);
  const hexColorRe = /^#[0-9a-fA-F]{3,8}$/;
  const rawTheme = raw.geography?.interiorTheme;
  const cleanAmbientProps = Array.isArray(rawTheme?.ambientProps)
    ? rawTheme.ambientProps
        .filter((p): p is NonNullable<WorldGeography['interiorTheme']>['ambientProps'] extends (infer U)[] | undefined ? U : never =>
          typeof p === 'string' && validAmbientProps.has(p)
        )
        .slice(0, 5)
    : undefined;
  const interiorTheme =
    rawTheme && typeof rawTheme === 'object'
      ? {
          ...(validWallStyles.has(String(rawTheme.wallStyle))
            ? { wallStyle: rawTheme.wallStyle as NonNullable<WorldGeography['interiorTheme']>['wallStyle'] }
            : {}),
          ...(validFloorStyles.has(String(rawTheme.floorStyle))
            ? { floorStyle: rawTheme.floorStyle as NonNullable<WorldGeography['interiorTheme']>['floorStyle'] }
            : {}),
          ...(typeof rawTheme.wallColor === 'string' && hexColorRe.test(rawTheme.wallColor.trim())
            ? { wallColor: rawTheme.wallColor.trim() }
            : {}),
          ...(typeof rawTheme.wallAccentColor === 'string' && hexColorRe.test(rawTheme.wallAccentColor.trim())
            ? { wallAccentColor: rawTheme.wallAccentColor.trim() }
            : {}),
          ...(typeof rawTheme.floorColor === 'string' && hexColorRe.test(rawTheme.floorColor.trim())
            ? { floorColor: rawTheme.floorColor.trim() }
            : {}),
          ...(typeof rawTheme.floorAltColor === 'string' && hexColorRe.test(rawTheme.floorAltColor.trim())
            ? { floorAltColor: rawTheme.floorAltColor.trim() }
            : {}),
          ...(cleanAmbientProps && cleanAmbientProps.length > 0
            ? { ambientProps: cleanAmbientProps }
            : {}),
          ...(typeof rawTheme.ambientColor === 'string' && hexColorRe.test(rawTheme.ambientColor.trim())
            ? { ambientColor: rawTheme.ambientColor.trim() }
            : {}),
        }
      : undefined;

  const validShelters = new Set([
    'indoor_sealed',
    'underground_cave',
    'covered_open',
    'camp_shelter',
    'outdoor',
  ]);
  const rawStartShelter = raw.geography?.startingShelter;
  const startingShelter =
    typeof rawStartShelter === 'string' && validShelters.has(rawStartShelter)
      ? (rawStartShelter as NonNullable<WorldGeography['startingShelter']>)
      : undefined;
  const npcNamePool = Array.isArray(raw.geography?.npcNamePool)
    ? raw.geography.npcNamePool
        .filter((s): s is string => typeof s === 'string' && s.trim().length >= 2)
        .map((s) => s.trim().slice(0, 40))
        .slice(0, 24)
    : undefined;
  const diurnalSwingC =
    typeof raw.geography?.diurnalSwingC === 'number' && Number.isFinite(raw.geography.diurnalSwingC)
      ? clamp(Math.round(raw.geography.diurnalSwingC), 0, 30)
      : undefined;
  const rawSleepRange = raw.geography?.sleepComfortRangeC;
  const sleepComfortRangeC: [number, number] | undefined =
    Array.isArray(rawSleepRange) &&
    rawSleepRange.length === 2 &&
    Number.isFinite(Number(rawSleepRange[0])) &&
    Number.isFinite(Number(rawSleepRange[1])) &&
    Number(rawSleepRange[0]) < Number(rawSleepRange[1])
      ? [
          clamp(Math.round(Number(rawSleepRange[0])), -20, 40),
          clamp(Math.round(Number(rawSleepRange[1])), 0, 55),
        ]
      : undefined;

  const rawLootRegen = raw.geography?.lootRegen;
  const lootRegenMode =
    rawLootRegen?.mode === 'none' ||
    rawLootRegen?.mode === 'renewable_only' ||
    rawLootRegen?.mode === 'all_rooms'
      ? rawLootRegen.mode
      : undefined;
  const lootRegen = lootRegenMode
    ? {
        mode: lootRegenMode,
        ...(Number.isFinite(Number(rawLootRegen?.regenPerDay))
          ? { regenPerDay: clamp(Math.round(Number(rawLootRegen!.regenPerDay)), 0, 50) }
          : {}),
        ...(Number.isFinite(Number(rawLootRegen?.spotRespawnCost))
          ? { spotRespawnCost: clamp(Math.round(Number(rawLootRegen!.spotRespawnCost)), 15, 40) }
          : {}),
        ...(Number.isFinite(Number(rawLootRegen?.cooldownHours))
          ? { cooldownHours: clamp(Math.round(Number(rawLootRegen!.cooldownHours)), 1, 72) }
          : {}),
      }
    : undefined;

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
    mapMode:
      raw.geography?.mapMode === 'sandbox' || String(raw.geography?.mapMode ?? '').toLowerCase() === 'hybrid'
        ? 'sandbox'
        : 'expedition',
    ...(worldBorder ? { worldBorder } : {}),
    ...(interiorTheme && Object.keys(interiorTheme).length > 0 ? { interiorTheme } : {}),
    ...(startingShelter ? { startingShelter } : {}),
    ...(npcNamePool && npcNamePool.length > 0 ? { npcNamePool } : {}),
    ...(diurnalSwingC !== undefined ? { diurnalSwingC } : {}),
    ...(sleepComfortRangeC ? { sleepComfortRangeC } : {}),
    ...(lootRegen ? { lootRegen } : {}),
  };

  const currencyIcon = sanitizeUiIconSpec(raw.currency?.icon);
  const cleanGmPersona = sanitizeGmPersona(raw.gmPersona);
  const cleanTone = sanitizeContentTone(raw.contentTone);
  const cleanLootLore =
    typeof raw.lootLore === 'string' && raw.lootLore.trim()
      ? raw.lootLore.trim().slice(0, SCHEMA_CAPS.lootLoreChars)
      : undefined;
  const cleanFateToken = sanitizeFateToken(raw.fateToken);
  const cleanTraitPool = sanitizeTraitPool(raw.traitPool);
  const cleanStarterItems = sanitizeStarterItemPool(raw.starterItemPool);
  const cleanCustomActions = Array.isArray(raw.customActions)
    ? raw.customActions
        .map((a) => sanitizeCustomAction(a))
        .filter((a): a is NonNullable<typeof a> => Boolean(a))
        .slice(0, SCHEMA_CAPS.customActions)
    : undefined;
  const cleanInhabitants = Array.isArray(raw.inhabitants)
    ? raw.inhabitants
        .map((h) => sanitizeInhabitantDef(h))
        .filter((h): h is NonNullable<typeof h> => Boolean(h))
        .slice(0, SCHEMA_CAPS.inhabitants)
    : undefined;
  const cleanOccupations = Array.isArray(raw.occupations)
    ? raw.occupations
        .map((o) => sanitizeOccupationDef(o))
        .filter((o): o is NonNullable<typeof o> => Boolean(o))
        .slice(0, SCHEMA_CAPS.occupations)
    : undefined;
  const cleanStatProfiles = Array.isArray(raw.statProfiles)
    ? raw.statProfiles
        .map((sp) => sanitizeStatProfileDef(sp))
        .filter((sp): sp is NonNullable<typeof sp> => Boolean(sp))
        .slice(0, SCHEMA_CAPS.statProfiles)
    : undefined;
  const cleanGoals = Array.isArray(raw.goals)
    ? raw.goals
        .map((g) => sanitizeGoalDef(g))
        .filter((g): g is NonNullable<typeof g> => Boolean(g))
        .slice(0, SCHEMA_CAPS.goals)
    : undefined;
  const cleanCustomStatuses = Array.isArray(raw.customStatuses)
    ? raw.customStatuses
        .map((st) => sanitizeCustomStatusDef(st))
        .filter((st): st is NonNullable<typeof st> => Boolean(st))
        .slice(0, 16)
    : undefined;
  const cleanJobs = Array.isArray(raw.jobs)
    ? raw.jobs
        .map((j) => sanitizeJobDef(j))
        .filter((j): j is NonNullable<typeof j> => Boolean(j))
        .slice(0, SCHEMA_CAPS.jobs)
    : undefined;
  const cleanBills = Array.isArray(raw.recurringBills)
    ? raw.recurringBills
        .map((b) => sanitizeRecurringBillDef(b))
        .filter((b): b is NonNullable<typeof b> => Boolean(b))
        .slice(0, SCHEMA_CAPS.recurringBills)
    : undefined;
  const rawFacilities = Array.isArray(raw.facilities)
    ? raw.facilities
    : Array.isArray((raw as { customFacilities?: unknown[] }).customFacilities)
      ? (raw as { customFacilities?: unknown[] }).customFacilities
      : null;
  const cleanFacilities = rawFacilities
    ? rawFacilities
        .map((f) => sanitizeFacilityDef(f))
        .filter((f): f is NonNullable<typeof f> => Boolean(f))
        .slice(0, SCHEMA_CAPS.facilities)
    : undefined;
  const cleanSkills = Array.isArray(raw.skills)
    ? raw.skills
        .map((sk) => sanitizeCustomSkillDef(sk))
        .filter((sk): sk is NonNullable<typeof sk> => Boolean(sk))
        .slice(0, SCHEMA_CAPS.skills)
    : undefined;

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
    ...(cleanGmPersona ? { gmPersona: cleanGmPersona } : {}),
    ...(cleanTone ? { contentTone: cleanTone } : {}),
    ...(cleanLootLore ? { lootLore: cleanLootLore } : {}),
    ...(cleanFateToken ? { fateToken: cleanFateToken } : {}),
    ...(cleanTraitPool ? { traitPool: cleanTraitPool } : {}),
    ...(cleanStarterItems && cleanStarterItems.length > 0 ? { starterItemPool: cleanStarterItems } : {}),
    ...(cleanCustomActions && cleanCustomActions.length > 0 ? { customActions: cleanCustomActions } : {}),
    ...(cleanInhabitants && cleanInhabitants.length > 0 ? { inhabitants: cleanInhabitants } : {}),
    ...(cleanOccupations && cleanOccupations.length > 0 ? { occupations: cleanOccupations } : {}),
    ...(cleanStatProfiles && cleanStatProfiles.length > 0 ? { statProfiles: cleanStatProfiles } : {}),
    ...(cleanGoals && cleanGoals.length > 0 ? { goals: cleanGoals } : {}),
    ...(cleanCustomStatuses && cleanCustomStatuses.length > 0
      ? { customStatuses: cleanCustomStatuses }
      : {}),
    ...(cleanJobs && cleanJobs.length > 0 ? { jobs: cleanJobs } : {}),
    ...(cleanBills && cleanBills.length > 0 ? { recurringBills: cleanBills } : {}),
    ...(cleanFacilities && cleanFacilities.length > 0 ? { facilities: cleanFacilities } : {}),
    ...(cleanSkills && cleanSkills.length > 0 ? { skills: cleanSkills } : {}),
    ...(raw.characterCreation && typeof raw.characterCreation === 'object'
      ? {
          characterCreation: {
            startingPrimitivePoints: clamp(
              Math.round(Number(raw.characterCreation.startingPrimitivePoints ?? 4)) || 4,
              2,
              12
            ),
            ...(typeof raw.characterCreation.maxPrimitiveAtStart === 'number'
              ? {
                  maxPrimitiveAtStart: clamp(
                    Math.round(raw.characterCreation.maxPrimitiveAtStart),
                    3,
                    5
                  ),
                }
              : {}),
            ...(typeof raw.characterCreation.allowPrimitiveGamble === 'boolean'
              ? { allowPrimitiveGamble: raw.characterCreation.allowPrimitiveGamble }
              : {}),
          },
        }
      : {}),
    ...(raw.narratorVoice && typeof raw.narratorVoice === 'object'
      ? {
          narratorVoice: {
            presetId:
              raw.narratorVoice.presetId === 'gritty_realism' ||
              raw.narratorVoice.presetId === 'slice_of_life' ||
              raw.narratorVoice.presetId === 'noir_minimal' ||
              raw.narratorVoice.presetId === 'custom'
                ? raw.narratorVoice.presetId
                : 'dry_camera',
            ...(typeof raw.narratorVoice.customPrompt === 'string' && raw.narratorVoice.customPrompt.trim()
              ? { customPrompt: raw.narratorVoice.customPrompt.trim().slice(0, 500) }
              : {}),
          },
        }
      : {}),
    ...(raw.forecastAccess && typeof raw.forecastAccess === 'object' && typeof raw.forecastAccess.label === 'string' && raw.forecastAccess.label.trim()
      ? {
          forecastAccess: {
            label: raw.forecastAccess.label.trim().slice(0, 48),
            horizonHours: clamp(Math.round(Number(raw.forecastAccess.horizonHours) || 18), 4, 48),
            ...(typeof raw.forecastAccess.requiredItemTag === 'string' && raw.forecastAccess.requiredItemTag.trim()
              ? { requiredItemTag: raw.forecastAccess.requiredItemTag.trim().toLowerCase().slice(0, 32) }
              : {}),
            ...(typeof raw.forecastAccess.requiredFacilityId === 'string' && raw.forecastAccess.requiredFacilityId.trim()
              ? { requiredFacilityId: raw.forecastAccess.requiredFacilityId.trim().toLowerCase().slice(0, 32) }
              : {}),
            ...(typeof raw.forecastAccess.requiredFlagOrAbility === 'string' && raw.forecastAccess.requiredFlagOrAbility.trim()
              ? { requiredFlagOrAbility: raw.forecastAccess.requiredFlagOrAbility.trim().toLowerCase().slice(0, 32) }
              : {}),
            ...(raw.forecastAccess.meterCost &&
            typeof raw.forecastAccess.meterCost.meterId === 'string' &&
            Number.isFinite(Number(raw.forecastAccess.meterCost.cost)) &&
            Number(raw.forecastAccess.meterCost.cost) > 0
              ? {
                  meterCost: {
                    meterId: slugifyMeterId(raw.forecastAccess.meterCost.meterId),
                    cost: clamp(Math.round(Number(raw.forecastAccess.meterCost.cost)), 1, 80),
                  },
                }
              : {}),
            lockedHint:
              typeof raw.forecastAccess.lockedHint === 'string' && raw.forecastAccess.lockedHint.trim()
                ? raw.forecastAccess.lockedHint.trim().slice(0, 140)
                : `Acquire ${raw.forecastAccess.label.trim()} to unlock weather forecasting.`,
          },
        }
      : {}),
    ...(Array.isArray(raw.worldEvents)
      ? {
          worldEvents: raw.worldEvents
            .filter(
              (ev): ev is NonNullable<WorldSchema['worldEvents']>[number] =>
                Boolean(ev && typeof ev === 'object' && typeof ev.title === 'string' && ev.title.trim())
            )
            .slice(0, 12)
            .map((ev, idx) => ({
              id:
                typeof ev.id === 'string' && ev.id.trim()
                  ? ev.id.trim().slice(0, 40)
                  : `evt-${idx + 1}`,
              title: ev.title.trim().slice(0, 64),
              summary:
                typeof ev.summary === 'string' && ev.summary.trim()
                  ? ev.summary.trim().slice(0, 180)
                  : ev.title.trim().slice(0, 180),
              ...(Number.isFinite(Number(ev.triggerDay)) && Number(ev.triggerDay) >= 1
                ? { triggerDay: clamp(Math.round(Number(ev.triggerDay)), 1, 365) }
                : {}),
              ...(typeof ev.triggerFlag === 'string' && ev.triggerFlag.trim()
                ? { triggerFlag: ev.triggerFlag.trim().slice(0, 40) }
                : {}),
              ...(typeof ev.weatherOverride === 'string' && ev.weatherOverride.trim()
                ? { weatherOverride: ev.weatherOverride.trim().slice(0, 32) }
                : {}),
              ...(Array.isArray(ev.setFlags)
                ? {
                    setFlags: ev.setFlags
                      .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
                      .slice(0, 6)
                      .map((f) => f.trim().slice(0, 40)),
                  }
                : {}),
              ...(Number.isFinite(Number(ev.threatDelta))
                ? { threatDelta: clamp(Math.round(Number(ev.threatDelta)), -4, 4) }
                : {}),
              ...(ev.blackoutPower ? { blackoutPower: true } : {}),
            })),
        }
      : {}),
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

const VALID_FACTIONS = new Set<InhabitantFaction>(['friendly', 'neutral', 'enemy', 'boss']);
const VALID_SKILLS = new Set<SkillId>(SKILL_ORDER);

/**
 * Sanitizes a WorldInhabitantDef (Friendly/Neutral NPC, Enemy, or Boss) from presets or external AI JSON.
 */
export function sanitizeInhabitantDef(raw: Partial<WorldInhabitantDef>): WorldInhabitantDef | null {
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 44) : '';
  if (!name || name.length < 2) return null;
  const id = slugifyMeterId(typeof raw.id === 'string' && raw.id.trim() ? raw.id : name) || `inh-${Date.now().toString(36).slice(-4)}`;
  const rawFactionStr = typeof raw.faction === 'string' ? raw.faction.trim().toLowerCase() : '';
  const rawRoleStr = typeof raw.role === 'string' ? raw.role.trim().toLowerCase() : '';
  const faction: InhabitantFaction = VALID_FACTIONS.has(rawFactionStr as InhabitantFaction)
    ? (rawFactionStr as InhabitantFaction)
    : /boss|apex|alpha|tyrant|overlord/.test(`${rawFactionStr} ${rawRoleStr}`)
      ? 'boss'
      : /enemy|hostile|infect|zombie|raider|bandit|mutant|monster|predator|stalker|cultist/.test(
            `${rawFactionStr} ${rawRoleStr}`
          )
        ? 'enemy'
        : /friend|ally|medic|doctor|healer|trader|merchant|companion|helper/.test(
              `${rawFactionStr} ${rawRoleStr}`
            )
          ? 'friendly'
          : /neutral|independ|survivor|civilian|deputy|guard|law|local|wanderer|npc/.test(
                `${rawFactionStr} ${rawRoleStr}`
              )
            ? 'neutral'
            : 'enemy';
  const role =
    typeof raw.role === 'string' && raw.role.trim()
      ? raw.role.trim().slice(0, 36)
      : faction === 'friendly'
        ? 'Local Ally'
        : faction === 'neutral'
          ? 'Trader / Local'
          : faction === 'boss'
            ? 'Apex Threat'
            : 'Hostile';
  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 140)
      : `${name} (${role})`;
  const icon =
    sanitizeUiIconSpec(raw.icon) ??
    ({
      kind: 'emoji',
      value: faction === 'friendly' ? '🧭' : faction === 'neutral' ? '👤' : faction === 'boss' ? '💀' : '👹',
    } as UiIconSpec);
  const spriteDataUrl =
    typeof raw.spriteDataUrl === 'string' && raw.spriteDataUrl.startsWith('data:image/')
      ? raw.spriteDataUrl
      : undefined;
  const threatLevel: 1 | 2 | 3 | undefined =
    faction === 'enemy' || faction === 'boss'
      ? Number(raw.threatLevel) >= 3 || faction === 'boss'
        ? 3
        : Number(raw.threatLevel) === 1
          ? 1
          : 2
      : undefined;
  const rawVit = Number(raw.vitality);
  const vitality =
    faction === 'enemy' || faction === 'boss'
      ? Number.isFinite(rawVit) && rawVit > 0
        ? clamp(Math.round(rawVit > 10 ? rawVit / 20 : rawVit), 2, 8)
        : faction === 'boss'
          ? 5
          : 3
      : undefined;
  const signatureMoves = Array.isArray(raw.signatureMoves)
    ? raw.signatureMoves
        .filter((m): m is string => typeof m === 'string' && m.trim().length >= 3)
        .map((m) => m.trim().slice(0, 48))
        .slice(0, 4)
    : undefined;

  const validWounds = new Set<WoundArchetype>([
    'scratch',
    'laceration',
    'deep_wound',
    'bite',
    'fracture',
    'burn',
    'embedded',
    'projectile',
    'blunt',
  ]);
  const attackEffects: EnemyAttackEffect[] | undefined = Array.isArray(raw.attackEffects)
    ? raw.attackEffects
        .filter((ef): ef is EnemyAttackEffect => Boolean(ef && typeof ef === 'object'))
        .map((ef): EnemyAttackEffect => {
          const rawEf = ef as unknown as Record<string, unknown>;
          const cleanDeltas: Record<string, number> = {};
          if (ef.meterDeltas && typeof ef.meterDeltas === 'object') {
            for (const [mk, mv] of Object.entries(ef.meterDeltas)) {
              const sid = slugifyMeterId(mk);
              if (sid && Number.isFinite(Number(mv)) && Number(mv) !== 0) {
                cleanDeltas[sid] = clamp(Math.round(Number(mv)), -100, 100);
              }
            }
          }
          // Support rule-action-style attackEffects: { kind: "adjust_meter", meterId: "infection", delta: 15, chance: 40 }
          const rawMeterId =
            typeof rawEf.meterId === 'string'
              ? rawEf.meterId
              : typeof rawEf.meter === 'string'
                ? rawEf.meter
                : '';
          const rawDelta = rawEf.delta ?? rawEf.amount;
          if (rawMeterId && Number.isFinite(Number(rawDelta)) && Number(rawDelta) !== 0) {
            const sid = slugifyMeterId(rawMeterId);
            if (sid) {
              cleanDeltas[sid] = clamp(Math.round(Number(rawDelta)), -100, 100);
            }
          }
          const rawFlag =
            typeof ef.setFlag === 'string' && ef.setFlag.trim()
              ? ef.setFlag
              : typeof rawEf.flag === 'string' && rawEf.flag.trim()
                ? rawEf.flag
                : '';
          const rawChance = Number.isFinite(Number(ef.chancePercent))
            ? Number(ef.chancePercent)
            : Number.isFinite(Number(rawEf.chance))
              ? Number(rawEf.chance)
              : undefined;
          const normWound =
            typeof ef.woundType === 'string'
              ? validWounds.has(ef.woundType as WoundArchetype)
                ? (ef.woundType as WoundArchetype)
                : /blunt|bruise|concuss/.test(ef.woundType.toLowerCase())
                  ? ('blunt' as WoundArchetype)
                  : /bite|fang/.test(ef.woundType.toLowerCase())
                    ? ('bite' as WoundArchetype)
                    : /cut|slash|lacerat/.test(ef.woundType.toLowerCase())
                      ? ('laceration' as WoundArchetype)
                      : /scratch|claw/.test(ef.woundType.toLowerCase())
                        ? ('scratch' as WoundArchetype)
                        : /burn|scald|acid/.test(ef.woundType.toLowerCase())
                          ? ('burn' as WoundArchetype)
                          : /break|fracture/.test(ef.woundType.toLowerCase())
                            ? ('fracture' as WoundArchetype)
                            : undefined
              : undefined;
          return {
            ...(typeof ef.moveLabel === 'string' && ef.moveLabel.trim()
              ? { moveLabel: ef.moveLabel.trim().slice(0, 40) }
              : {}),
            ...(normWound ? { woundType: normWound } : {}),
            ...(Object.keys(cleanDeltas).length > 0 ? { meterDeltas: cleanDeltas } : {}),
            ...(rawFlag ? { setFlag: slugifyMeterId(rawFlag) } : {}),
            ...(rawChance !== undefined
              ? { chancePercent: clamp(Math.round(rawChance), 1, 100) }
              : {}),
          };
        })
        .filter((ef) => Boolean(ef.woundType || ef.meterDeltas || ef.setFlag))
        .slice(0, 6)
    : undefined;

  const schedule = Array.isArray(raw.schedule)
    ? raw.schedule
        .map((s) => sanitizeScheduleSlot(s))
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
        .slice(0, 6)
    : undefined;
  const likes = Array.isArray(raw.likes)
    ? raw.likes
        .filter((s): s is string => typeof s === 'string' && s.trim().length >= 2)
        .map((s) => s.trim().slice(0, 28))
        .slice(0, 8)
    : undefined;
  const dislikes = Array.isArray(raw.dislikes)
    ? raw.dislikes
        .filter((s): s is string => typeof s === 'string' && s.trim().length >= 2)
        .map((s) => s.trim().slice(0, 28))
        .slice(0, 8)
    : undefined;

  const rawDrops = Array.isArray(raw.drops)
    ? raw.drops
    : Array.isArray((raw as Record<string, unknown>).lootTable)
      ? ((raw as Record<string, unknown>).lootTable as unknown[])
      : [];
  const drops: WorldInhabitantDef['drops'] =
    rawDrops.length > 0
      ? rawDrops
          .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
          .map((d) => {
            const itemName = String(d.itemName ?? d.name ?? d.item ?? '').trim().slice(0, 48);
            const chance = clamp(
              Math.round(Number(d.chancePercent ?? d.chance ?? 50) || 50),
              1,
              100
            );
            const moneyMin = Number.isFinite(Number(d.moneyMin))
              ? Math.max(0, Math.round(Number(d.moneyMin)))
              : undefined;
            const moneyMax = Number.isFinite(Number(d.moneyMax))
              ? Math.max(moneyMin ?? 0, Math.round(Number(d.moneyMax)))
              : undefined;
            const tags = Array.isArray(d.tags)
              ? d.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6)
              : undefined;
            return {
              itemName,
              ...(typeof d.kind === 'string' &&
              ['tool', 'weapon', 'consumable', 'key', 'food', 'water', 'medical', 'clothing', 'material', 'light'].includes(d.kind)
                ? { kind: d.kind as 'tool' | 'weapon' | 'consumable' | 'key' | 'food' | 'water' | 'medical' | 'clothing' | 'material' | 'light' }
                : {}),
              ...(typeof d.effect === 'string' &&
              ['heal', 'boost', 'calm_threat', 'progress', 'damage', 'utility'].includes(d.effect)
                ? { effect: d.effect as 'heal' | 'boost' | 'calm_threat' | 'progress' | 'damage' | 'utility' }
                : {}),
              ...(tags && tags.length > 0 ? { tags } : {}),
              chancePercent: chance,
              ...(moneyMin !== undefined ? { moneyMin } : {}),
              ...(moneyMax !== undefined ? { moneyMax } : {}),
            };
          })
          .filter((d) => Boolean(d.itemName || (d.moneyMax ?? 0) > 0))
          .slice(0, 5)
      : undefined;

  const respawnable =
    typeof raw.respawnable === 'boolean'
      ? raw.respawnable
      : faction === 'boss'
        ? false
        : faction === 'enemy'
          ? true
          : undefined;
  const requiresFlag =
    typeof raw.requiresFlag === 'string' && raw.requiresFlag.trim()
      ? slugifyMeterId(raw.requiresFlag)
      : undefined;
  const rawPursuit = Number(raw.pursuitSpeedMinutes);
  const pursuitSpeedMinutes =
    Number.isFinite(rawPursuit) && rawPursuit > 0
      ? clamp(Math.round(rawPursuit), 5, 120)
      : faction === 'enemy' || faction === 'boss'
        ? /\b(sprint|fast|hound|wolf|predator|raider|runner)\b/i.test(`${name} ${role}`)
          ? 12
          : 24
        : undefined;

  const traits = Array.isArray(raw.traits)
    ? raw.traits
        .filter((s): s is string => typeof s === 'string' && s.trim().length >= 2)
        .map((s) => s.trim().slice(0, 32))
        .slice(0, 4)
    : undefined;
  const flaw =
    typeof raw.flaw === 'string' && raw.flaw.trim().length >= 2
      ? raw.flaw.trim().slice(0, 36)
      : undefined;
  const capabilities = Array.isArray(raw.capabilities)
    ? raw.capabilities
        .filter((s): s is string => typeof s === 'string' && s.trim().length >= 2)
        .map((s) => s.trim().slice(0, 36))
        .slice(0, 4)
    : undefined;
  let skills: Partial<Record<SkillId, number>> | undefined;
  if (raw.skills && typeof raw.skills === 'object' && !Array.isArray(raw.skills)) {
    const cleanSkills: Partial<Record<SkillId, number>> = {};
    const validSkillIds = new Set<SkillId>([
      'firstAid',
      'combat',
      'stealth',
      'scavenging',
      'mechanics',
      'endurance',
      'perception',
      'persuasion',
      'scouting',
    ]);
    for (const [k, v] of Object.entries(raw.skills)) {
      const sk = k.trim() as SkillId;
      const lvl = Number(v);
      if (validSkillIds.has(sk) && Number.isFinite(lvl) && lvl >= 1) {
        cleanSkills[sk] = clamp(Math.round(lvl), 1, 5);
      }
    }
    if (Object.keys(cleanSkills).length > 0) skills = cleanSkills;
  }
  let personalityProfile: WorldInhabitantDef['personalityProfile'];
  if (raw.personalityProfile && typeof raw.personalityProfile === 'object') {
    const pp = raw.personalityProfile as unknown as Record<string, unknown>;
    const temperament = typeof pp.temperament === 'string' ? pp.temperament.trim().slice(0, 36) : '';
    const speechStyle = typeof pp.speechStyle === 'string' ? pp.speechStyle.trim().slice(0, 64) : '';
    const moralLine = typeof pp.moralLine === 'string' ? pp.moralLine.trim().slice(0, 88) : '';
    const motivation = typeof pp.motivation === 'string' ? pp.motivation.trim().slice(0, 88) : '';
    if (temperament || speechStyle || moralLine || motivation) {
      personalityProfile = {
        temperament: temperament || 'measured',
        speechStyle: speechStyle || 'direct and grounded',
        moralLine: moralLine || 'refuses senseless cruelty',
        motivation: motivation || 'survive and protect their own',
      };
    }
  }

  const speed =
    typeof raw.speed === 'number' && Number.isFinite(raw.speed)
      ? clamp(Math.round(raw.speed), 1, 5)
      : undefined;
  const startsWithPlayer = raw.startsWithPlayer === true ? true : undefined;
  const rawRel = typeof raw.initialRelationship === 'string' ? raw.initialRelationship.trim().toLowerCase() : '';
  const initialRelationship =
    rawRel === 'spouse' || rawRel === 'partner' || rawRel === 'friend' || rawRel === 'acquaintance' || rawRel === 'stranger'
      ? rawRel
      : undefined;
  const relationLabel =
    typeof raw.relationLabel === 'string' && raw.relationLabel.trim()
      ? raw.relationLabel.trim().slice(0, 32)
      : undefined;

  return {
    id,
    name,
    faction,
    role,
    description,
    icon,
    ...(spriteDataUrl ? { spriteDataUrl } : {}),
    ...(vitality !== undefined ? { vitality } : {}),
    ...(threatLevel !== undefined ? { threatLevel } : {}),
    ...(speed !== undefined ? { speed } : {}),
    ...(startsWithPlayer ? { startsWithPlayer } : {}),
    ...(initialRelationship ? { initialRelationship } : {}),
    ...(relationLabel ? { relationLabel } : {}),
    ...(signatureMoves && signatureMoves.length > 0 ? { signatureMoves } : {}),
    ...(attackEffects && attackEffects.length > 0 ? { attackEffects } : {}),
    ...(drops && drops.length > 0 ? { drops } : {}),
    ...(respawnable !== undefined ? { respawnable } : {}),
    ...(requiresFlag ? { requiresFlag } : {}),
    ...(pursuitSpeedMinutes !== undefined ? { pursuitSpeedMinutes } : {}),
    ...(schedule && schedule.length > 0 ? { schedule } : {}),
    ...(likes && likes.length > 0 ? { likes } : {}),
    ...(dislikes && dislikes.length > 0 ? { dislikes } : {}),
    ...(traits && traits.length > 0 ? { traits } : {}),
    ...(flaw ? { flaw } : {}),
    ...(skills ? { skills } : {}),
    ...(capabilities && capabilities.length > 0 ? { capabilities } : {}),
    ...(personalityProfile ? { personalityProfile } : {}),
  };
}

/**
 * Engine-Law Gated Occupation Sanitizer:
 * Enforces max 2 per skill, max 4 total starting skill points, valid SkillIds only,
 * and max 3 starter items so external LLMs can never sneak in overpowered classes!
 */
export function sanitizeOccupationDef(
  raw: Partial<WorldOccupationDef> & { name?: string; skills?: unknown }
): WorldOccupationDef | null {
  const rawLabel = typeof raw.label === 'string' && raw.label.trim() ? raw.label : raw.name;
  const label = typeof rawLabel === 'string' ? rawLabel.trim().slice(0, 32) : '';
  if (!label || label.length < 2) return null;
  const id = slugifyMeterId(typeof raw.id === 'string' && raw.id.trim() ? raw.id : label) || `occ-${Date.now().toString(36).slice(-4)}`;
  const tagline =
    typeof raw.tagline === 'string' && raw.tagline.trim()
      ? raw.tagline.trim().slice(0, 96)
      : `Trained ${label} adapted to this world.`;
  const icon = sanitizeUiIconSpec(raw.icon) ?? ({ kind: 'emoji', value: '🎒' } as UiIconSpec);

  const fuzzySkillId = (rawKey: string): SkillId | undefined => {
    const clean = rawKey.trim();
    if (VALID_SKILLS.has(clean as SkillId)) return clean as SkillId;
    const low = clean.toLowerCase();
    if (/first\s*aid|medic|heal|triage|doctor|nurse/.test(low)) return 'firstAid';
    if (/mechan|repair|mainten|craft|vehicle|driv|improv|tool|cook/.test(low)) return 'mechanics';
    if (/combat|fight|weapon|gun|melee|brawl/.test(low)) return 'combat';
    if (/stealth|sneak|quiet|hide/.test(low)) return 'stealth';
    if (/scaveng|loot|forag|search/.test(low)) return 'scavenging';
    if (/scout|patrol|track|navig|wilderness/.test(low)) return 'scouting';
    if (/percep|observ|aware|investigat|spot|mind/.test(low)) return 'perception';
    if (/social|persuad|negotiat|empath|charism|barter/.test(low)) return 'persuasion';
    if (/endur|athlet|stamina|body|adapt|surviv/.test(low)) return 'endurance';
    return undefined;
  };

  const startingSkills: Partial<Record<SkillId, number>> = {};
  let budgetLeft = 4;
  const rawSkillsSource = raw.startingSkills ?? raw.skills;
  if (Array.isArray(rawSkillsSource)) {
    for (let i = 0; i < rawSkillsSource.length && budgetLeft > 0; i += 1) {
      const s = rawSkillsSource[i];
      if (typeof s !== 'string') continue;
      const mapped = fuzzySkillId(s);
      if (!mapped || startingSkills[mapped]) continue;
      const pts = i === 0 ? Math.min(2, budgetLeft) : 1;
      startingSkills[mapped] = pts;
      budgetLeft -= pts;
    }
  } else if (rawSkillsSource && typeof rawSkillsSource === 'object') {
    for (const [k, v] of Object.entries(rawSkillsSource as Record<string, unknown>)) {
      if (budgetLeft <= 0) break;
      const mapped = fuzzySkillId(k);
      if (!mapped) continue;
      const lvl = clamp(Math.round(Number(v) || 0), 0, Math.min(2, budgetLeft));
      if (lvl > 0) {
        startingSkills[mapped] = lvl;
        budgetLeft -= lvl;
      }
    }
  }
  if (Object.keys(startingSkills).length === 0) {
    startingSkills.endurance = 1;
    startingSkills.perception = 1;
  }

  const starterGearNames = Array.isArray(raw.starterGearNames)
    ? raw.starterGearNames
        .filter((s): s is string => typeof s === 'string' && s.trim().length >= 2)
        .map((s) => s.trim().slice(0, 36))
        .slice(0, 3)
    : undefined;

  return {
    id,
    label,
    tagline,
    ...(icon ? { icon } : {}),
    startingSkills,
    ...(starterGearNames && starterGearNames.length > 0 ? { starterGearNames } : {}),
  };
}

/**
 * Engine-Law Gated Starting Stat Profile Sanitizer:
 * Clamps every stat to [-1..3] and enforces total sum <= 3 via `clampCharacterStats`.
 */
export function sanitizeStatProfileDef(raw: Partial<WorldStatProfileDef>): WorldStatProfileDef | null {
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 28) : '';
  if (!label || label.length < 2) return null;
  const id = slugifyMeterId(typeof raw.id === 'string' && raw.id.trim() ? raw.id : label) || `prof-${Date.now().toString(36).slice(-4)}`;
  const stats = clampStatTriple(raw.stats);
  return { id, label, stats };
}

const VALID_GM_STYLES = new Set<GmStorytellerStyle>(['balanced', 'chaotic', 'merciful', 'brutal']);
const VALID_CONTENT_TONES = new Set<WorldContentTone>(['grounded', 'gritty', 'cozy', 'mature_18']);

export function sanitizeContentTone(raw: unknown): WorldContentTone | undefined {
  return typeof raw === 'string' && VALID_CONTENT_TONES.has(raw as WorldContentTone)
    ? (raw as WorldContentTone)
    : undefined;
}

export function sanitizeGmPersona(raw?: Partial<WorldGmPersona> | null): WorldGmPersona | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 36) : '';
  if (!name) return undefined;
  const style: GmStorytellerStyle =
    typeof raw.style === 'string' && VALID_GM_STYLES.has(raw.style as GmStorytellerStyle)
      ? (raw.style as GmStorytellerStyle)
      : 'balanced';
  const preset = GM_PERSONA_PRESETS.find((p) => p.style === style) ?? GM_PERSONA_PRESETS[0];
  return {
    id: slugifyMeterId(raw.id || name) || preset.id,
    name,
    icon: sanitizeUiIconSpec(raw.icon) ?? preset.icon,
    style,
    demeanor:
      typeof raw.demeanor === 'string' && raw.demeanor.trim()
        ? raw.demeanor.trim().slice(0, 180)
        : preset.demeanor,
  };
}

export function sanitizeFateToken(raw?: Partial<WorldFateTokenConfig> | null): WorldFateTokenConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 28) : DEFAULT_FATE_TOKEN.name;
  const startingCount = Number.isFinite(raw.startingCount) ? clamp(Math.round(Number(raw.startingCount)), 0, 5) : 3;
  const maxCount = Number.isFinite(raw.maxCount) ? clamp(Math.round(Number(raw.maxCount)), Math.max(1, startingCount), 8) : 5;
  return {
    name,
    icon: sanitizeUiIconSpec(raw.icon) ?? DEFAULT_FATE_TOKEN.icon,
    startingCount,
    maxCount,
  };
}

export function sanitizeTraitPool(raw?: Partial<WorldTraitPool> | null): WorldTraitPool | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const cleanList = (arr: unknown, fallbackEmoji: string): WorldTraitOption[] => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>();
    const out: WorldTraitOption[] = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Partial<WorldTraitOption>;
      const name = typeof r.name === 'string' ? r.name.trim().slice(0, 32) : '';
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({
        id: slugifyMeterId(r.id || name) || `trait-${out.length + 1}`,
        name,
        description: typeof r.description === 'string' && r.description.trim() ? r.description.trim().slice(0, 100) : name,
        icon: sanitizeUiIconSpec(r.icon) ?? { kind: 'emoji', value: fallbackEmoji },
        ...(typeof r.category === 'string' && r.category.trim() ? { category: r.category.trim().slice(0, 24) } : {}),
      });
      if (out.length >= SCHEMA_CAPS.traitsPerSide) break;
    }
    return out;
  };
  const strengths = cleanList(raw.strengths, '✨');
  const flaws = cleanList(raw.flaws, '⚠️');
  if (strengths.length === 0 && flaws.length === 0) return undefined;
  return { strengths, flaws };
}

export function sanitizeStarterItemPool(raw: unknown): WorldStarterItemOption[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: WorldStarterItemOption[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<WorldStarterItemOption> & { rarity?: unknown };
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 36) : '';
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const rawTier = String(r.tier ?? r.rarity ?? 'common').trim().toLowerCase();
    const tier: 'common' | 'uncommon' | 'rare' =
      rawTier === 'rare' || rawTier === 'epic' || rawTier === 'legendary'
        ? 'rare'
        : rawTier === 'uncommon'
          ? 'uncommon'
          : 'common';
    out.push({
      id: slugifyMeterId(r.id || name) || `starter-${out.length + 1}`,
      name,
      icon: sanitizeUiIconSpec(r.icon) ?? { kind: 'emoji', value: tier === 'rare' ? '💎' : tier === 'uncommon' ? '🧰' : '🎒' },
      tier,
      ...(r.kind ? { kind: r.kind } : {}),
      ...(r.effect ? { effect: r.effect } : {}),
      ...(Array.isArray(r.tags) ? { tags: r.tags.filter((t): t is string => typeof t === 'string').slice(0, 4) } : {}),
    });
    if (out.length >= SCHEMA_CAPS.starterItemPool) break;
  }
  return out.length > 0 ? out : undefined;
}

export function sanitizeCustomAction(raw: Partial<WorldActionVerbDef>): WorldActionVerbDef | null {
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 32) : '';
  if (!label || label.length < 2) return null;
  const id = slugifyMeterId(raw.id || label) || `act-${Date.now().toString(36).slice(-4)}`;
  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords
        .filter((k): k is string => typeof k === 'string' && k.trim().length >= 2)
        .map((k) => k.trim().toLowerCase().slice(0, 24))
        .slice(0, 6)
    : [label.toLowerCase()];
  const cleanMeters = (rec: unknown): Record<string, number> | undefined => {
    if (!rec || typeof rec !== 'object') return undefined;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(rec as Record<string, unknown>)) {
      const mid = slugifyMeterId(k);
      if (mid && Number.isFinite(Number(v)) && Number(v) !== 0) {
        out[mid] = clamp(Math.round(Number(v)), -100, 100);
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };
  const onSuccessMeters = cleanMeters(raw.onSuccessMeters);
  const onFailMeters = cleanMeters(raw.onFailMeters);
  const diff = Number(raw.difficultyDice);
  const difficultyDice: 1 | 2 | 3 | 4 =
    diff === 1 ? 1 : diff === 3 || diff === 5 || diff === 6 ? 3 : diff >= 4 ? 4 : 2;
  const rawSkill = typeof raw.skill === 'string' ? raw.skill.trim().toLowerCase() : '';
  const mappedSkill: SkillId | undefined = VALID_SKILLS.has(raw.skill as SkillId)
    ? (raw.skill as SkillId)
    : rawSkill === 'craft'
      ? 'mechanics'
      : rawSkill === 'body'
        ? 'endurance'
        : rawSkill === 'mind'
          ? 'perception'
          : undefined;
  return {
    id,
    label,
    icon: sanitizeUiIconSpec(raw.icon) ?? { kind: 'emoji', value: '⚡' },
    keywords: keywords.length > 0 ? keywords : [label.toLowerCase()],
    ...(mappedSkill ? { skill: mappedSkill } : {}),
    difficultyDice,
    ...(onSuccessMeters ? { onSuccessMeters } : {}),
    ...(onFailMeters ? { onFailMeters } : {}),
    ...(typeof raw.narrativeHint === 'string' && raw.narrativeHint.trim()
      ? { narrativeHint: raw.narrativeHint.trim().slice(0, 140) }
      : {}),
  };
}

const VALID_PRIMITIVES = new Set<PrimitiveId>(['vitality', 'speed', 'charisma', 'perception']);

/**
 * Sanitizes a scenario-authored CustomSkillDef tailored by the parent LLM.
 */
export function sanitizeCustomSkillDef(raw: unknown): CustomSkillDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const label = typeof r.label === 'string'
    ? r.label.trim().slice(0, 32)
    : typeof r.name === 'string'
      ? r.name.trim().slice(0, 32)
      : '';
  if (!label || label.length < 2) return null;
  const id = slugifyMeterId(typeof r.id === 'string' ? r.id : label) || `sk-${Date.now().toString(36).slice(-4)}`;
  const rawPrim = typeof r.linkedPrimitive === 'string' ? r.linkedPrimitive.trim().toLowerCase() : '';
  const linkedPrimitive: PrimitiveId = VALID_PRIMITIVES.has(rawPrim as PrimitiveId)
    ? (rawPrim as PrimitiveId)
    : /(fast|run|dodge|sneak|stealth|drive|pilot|reflex|quick|agil)/.test(label.toLowerCase())
      ? 'speed'
      : /(talk|persuad|bargain|barter|charm|flirt|lead|social|diplom|intimidat)/.test(label.toLowerCase())
        ? 'charisma'
        : /(combat|fight|brawl|endur|survive|strength|heavy|tough|melee|athlet)/.test(label.toLowerCase())
          ? 'vitality'
          : 'perception';
  const keywords = Array.isArray(r.keywords)
    ? r.keywords
        .filter((k): k is string => typeof k === 'string' && k.trim().length >= 2)
        .map((k) => k.trim().toLowerCase().slice(0, 24))
        .slice(0, 8)
    : [];
  const synergyWith = Array.isArray(r.synergyWith)
    ? r.synergyWith
        .filter((s): s is string => typeof s === 'string' && s.trim().length >= 2)
        .map((s) => slugifyMeterId(s))
        .filter(Boolean)
        .slice(0, 3)
    : undefined;
  const shortLabel =
    typeof r.shortLabel === 'string' && r.shortLabel.trim()
      ? r.shortLabel.trim().slice(0, 14)
      : label.slice(0, 14);
  const icon = sanitizeUiIconSpec(r.icon) ?? { kind: 'emoji', value: '🎯' };
  const description =
    typeof r.description === 'string' && r.description.trim()
      ? r.description.trim().slice(0, 140)
      : `Scenario skill governing ${label.toLowerCase()} checks.`;

  return {
    id,
    label,
    shortLabel,
    icon,
    description,
    linkedPrimitive,
    keywords: keywords.length > 0 ? keywords : [label.toLowerCase()],
    ...(synergyWith && synergyWith.length > 0 ? { synergyWith } : {}),
  };
}

export function sanitizeCustomRecipe(raw: Partial<ScenarioCustomRecipe>): ScenarioCustomRecipe | null {
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 36) : '';
  if (!name || name.length < 2) return null;
  const id = slugifyMeterId(raw.id || name) || `rec-${Date.now().toString(36).slice(-4)}`;
  const ingredientTags = Array.isArray(raw.ingredientTags)
    ? raw.ingredientTags
        .filter((t): t is string => typeof t === 'string' && t.trim().length >= 2)
        .map((t) => t.trim().toLowerCase().slice(0, 24))
        .slice(0, 4)
    : ['materials'];
  const outRaw = raw.outputItem;
  const outputItem: GearItem = outRaw && typeof outRaw === 'object' && typeof outRaw.name === 'string' && outRaw.name.trim()
    ? {
        id: slugifyMeterId(outRaw.id || outRaw.name) || `item-${id}`,
        name: outRaw.name.trim().slice(0, 36),
        kind: outRaw.kind || 'consumable',
        effect: outRaw.effect || 'utility',
        uses: typeof outRaw.uses === 'number' ? clamp(Math.round(outRaw.uses), 1, 10) : 2,
        weightKg: typeof outRaw.weightKg === 'number' ? Math.max(0.1, outRaw.weightKg) : 0.4,
        tags: Array.isArray(outRaw.tags) ? outRaw.tags.slice(0, 5) : [slugifyMeterId(outRaw.name)],
        ...(outRaw.meterDeltas ? { meterDeltas: outRaw.meterDeltas } : {}),
        ...(Array.isArray(outRaw.clearFlags) ? { clearFlags: outRaw.clearFlags.map((f) => slugifyMeterId(f)).filter(Boolean) } : {}),
      }
    : {
        id: `item-${id}`,
        name,
        kind: 'consumable',
        effect: 'utility',
        uses: 2,
        weightKg: 0.4,
        tags: [slugifyMeterId(name)],
      };
  return {
    id,
    name,
    description: typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim().slice(0, 120) : `Craft ${name}.`,
    minutesSpent: Number.isFinite(raw.minutesSpent) ? clamp(Math.round(Number(raw.minutesSpent)), 5, 240) : 20,
    ...(raw.requiresHeat ? { requiresHeat: true } : {}),
    ...(raw.requiredSkill && VALID_SKILLS.has(raw.requiredSkill) ? { requiredSkill: raw.requiredSkill } : {}),
    ingredientTags: ingredientTags.length > 0 ? ingredientTags : ['materials'],
    outputItem,
  };
}

/**
 * Returns true if a Stat Module should be shown in the player HUD & LLM prompt.
 * Dormant `hiddenUntilTriggered` bars stay hidden until their value moves off initial or a matching flag is active.
 */
export function isMeterVisibleToPlayer(
  meter: ScenarioMeterDef,
  currentValue: number | undefined,
  worldFlags?: string[]
): boolean {
  if (!meter.hiddenUntilTriggered) return true;
  if (typeof currentValue === 'number' && currentValue !== meter.initial) return true;
  if (worldFlags && worldFlags.length > 0) {
    const idLower = meter.id.toLowerCase();
    return worldFlags.some((f) => {
      const fl = f.toLowerCase();
      return fl === idLower || fl.includes(idLower) || idLower.includes(fl);
    });
  }
  return false;
}

export function getFallbackTraitPool(genre?: string): WorldTraitPool {
  const g = (genre || '').toLowerCase();
  if (/fantasy|arcana|medieval/.test(g)) {
    return {
      strengths: [
        { id: 'str-keen-ward', name: 'Arcane Attuned', description: '+1 when sensing wards, relics, or magic.', icon: { kind: 'emoji', value: '🔮' } },
        { id: 'str-iron-stance', name: 'Shield-Wall Veteran', description: '+1 when holding ground or parrying blows.', icon: { kind: 'emoji', value: '🛡️' } },
        { id: 'str-catfoot', name: 'Crypt Stalker', description: '+1 on stealth and ruin scouting checks.', icon: { kind: 'emoji', value: '🗝️' } },
        { id: 'str-herbalist', name: 'Field Herbalist', description: '+1 when tending wounds or brewing tonics.', icon: { kind: 'emoji', value: '🌿' } },
      ],
      flaws: [
        { id: 'flw-oathbound', name: 'Oath-Bound Pride', description: '-1 when forced to retreat or break word.', icon: { kind: 'emoji', value: '⚖️' } },
        { id: 'flw-blight-scar', name: 'Old Blight Scar', description: '-1 resisting curses or arcane corruption.', icon: { kind: 'emoji', value: '☣️' } },
        { id: 'flw-heavy-gait', name: 'Clanking Armor', description: '-1 on quiet stealth maneuvers.', icon: { kind: 'emoji', value: '🥾' } },
        { id: 'flw-reckless', name: 'Reckless Zeal', description: '-1 when exercising patience or caution.', icon: { kind: 'emoji', value: '🔥' } },
      ],
    };
  }
  if (/sci|cyber|neon|space/.test(g)) {
    return {
      strengths: [
        { id: 'str-icebreaker', name: 'Fast Splicer', description: '+1 hacking locks, drones, or terminals.', icon: { kind: 'emoji', value: '💻' } },
        { id: 'str-streetwise', name: 'Sprawl Connected', description: '+1 bargaining with fixers or reading crowds.', icon: { kind: 'emoji', value: '🕶️' } },
        { id: 'str-reflex', name: 'Wired Reflexes', description: '+1 dodging ambushes or firing first.', icon: { kind: 'emoji', value: '⚡' } },
        { id: 'str-ghost', name: 'Signal Ghost', description: '+1 slipping past cameras and sweeps.', icon: { kind: 'emoji', value: '📡' } },
      ],
      flaws: [
        { id: 'flw-wanted', name: 'Corp Blacklist', description: '-1 blending in around security checkpoints.', icon: { kind: 'emoji', value: '🚨' } },
        { id: 'flw-glitch', name: 'Cheap Chrome', description: '-1 under electrical shock or heavy rain.', icon: { kind: 'emoji', value: '🔌' } },
        { id: 'flw-debt', name: 'Fixer Debt', description: '-1 haggling over steep prices.', icon: { kind: 'emoji', value: '💳' } },
        { id: 'flw-nerves', name: 'Stim Jitters', description: '-1 on steady long-range aim.', icon: { kind: 'emoji', value: '💉' } },
      ],
    };
  }
  return {
    strengths: [
      { id: 'str-keen-hearing', name: 'Keen Hearing', description: '+1 spotting ambushes, footsteps, or hidden exits.', icon: { kind: 'emoji', value: '👂' } },
      { id: 'str-stout', name: 'Stout Frame', description: '+1 enduring cold, hauling gear, or melee brawls.', icon: { kind: 'emoji', value: '💪' } },
      { id: 'str-improviser', name: 'Field Improviser', description: '+1 jury-rigging tools, barricades, or repairs.', icon: { kind: 'emoji', value: '🔧' } },
      { id: 'str-steady-hands', name: 'Steady Hands', description: '+1 bandaging wounds or threading tight shots.', icon: { kind: 'emoji', value: '🩹' } },
    ],
    flaws: [
      { id: 'flw-bad-knee', name: 'Old Knee Injury', description: '-1 sprinting, climbing, or fleeing.', icon: { kind: 'emoji', value: '🦵' } },
      { id: 'flw-short-sighted', name: 'Short-Sighted', description: '-1 scouting distant threats in dim light.', icon: { kind: 'emoji', value: '👓' } },
      { id: 'flw-nervous', name: 'High-Strung', description: '-1 keeping calm in pitch darkness or ambushes.', icon: { kind: 'emoji', value: '😰' } },
      { id: 'flw-heavy-sleeper', name: 'Restless Fatigue', description: '-1 pushing through long sleepless stretches.', icon: { kind: 'emoji', value: '😴' } },
    ],
  };
}

export function getFallbackStarterItemPool(genre?: string): WorldStarterItemOption[] {
  const g = (genre || '').toLowerCase();
  if (/fantasy|arcana|medieval/.test(g)) {
    return [
      { id: 'it-rations', name: 'Traveler Hardtack', icon: { kind: 'emoji', value: '🍞' }, tier: 'common', kind: 'food', effect: 'heal', tags: ['food'] },
      { id: 'it-linen', name: 'Clean Linen Wraps', icon: { kind: 'emoji', value: '🩹' }, tier: 'common', kind: 'medical', effect: 'heal', tags: ['bandage', 'medical'] },
      { id: 'it-torch', name: 'Pitch-Wrapped Torch', icon: { kind: 'emoji', value: '🔥' }, tier: 'common', kind: 'light', effect: 'utility', tags: ['light'] },
      { id: 'it-dagger', name: 'Iron Belt Dagger', icon: { kind: 'emoji', value: '🗡️' }, tier: 'common', kind: 'weapon', effect: 'boost', tags: ['weapon'] },
      { id: 'it-mana-vial', name: 'Blue Mana Tonic', icon: { kind: 'emoji', value: '🧪' }, tier: 'uncommon', kind: 'consumable', effect: 'utility', tags: ['mana', 'potion'] },
      { id: 'it-lockpicks', name: 'Thief Lockpick Roll', icon: { kind: 'emoji', value: '🗝️' }, tier: 'uncommon', kind: 'tool', effect: 'utility', tags: ['tools', 'lockpick'] },
      { id: 'it-steel-blade', name: 'Tempered Arming Sword', icon: { kind: 'emoji', value: '⚔️' }, tier: 'uncommon', kind: 'weapon', effect: 'boost', tags: ['weapon'] },
      { id: 'it-ward-cloak', name: 'Warded Ash-Cloak', icon: { kind: 'emoji', value: '🧥' }, tier: 'rare', kind: 'clothing', effect: 'utility', tags: ['clothing', 'ward'] },
      { id: 'it-relic-focus', name: 'Runed Ember Focus', icon: { kind: 'emoji', value: '🔮' }, tier: 'rare', kind: 'tool', effect: 'boost', tags: ['magic', 'relic'] },
    ];
  }
  if (/sci|cyber|neon|space/.test(g)) {
    return [
      { id: 'it-noodles', name: 'Self-Heating Ration Pack', icon: { kind: 'emoji', value: '🍜' }, tier: 'common', kind: 'food', effect: 'heal', tags: ['food'] },
      { id: 'it-patch', name: 'Synth-Skin Patch', icon: { kind: 'emoji', value: '🩹' }, tier: 'common', kind: 'medical', effect: 'heal', tags: ['bandage', 'medical'] },
      { id: 'it-lamp', name: 'LED Clip-Light', icon: { kind: 'emoji', value: '🔦' }, tier: 'common', kind: 'light', effect: 'utility', tags: ['light'] },
      { id: 'it-multitool', name: 'Micro-Driver Kit', icon: { kind: 'emoji', value: '🔧' }, tier: 'common', kind: 'tool', effect: 'utility', tags: ['tools', 'tech'] },
      { id: 'it-scrambler', name: 'Signal Scrambler', icon: { kind: 'emoji', value: '📡' }, tier: 'uncommon', kind: 'consumable', effect: 'utility', tags: ['tech', 'stealth'] },
      { id: 'it-baton', name: 'Shock Baton', icon: { kind: 'emoji', value: '⚡' }, tier: 'uncommon', kind: 'weapon', effect: 'boost', tags: ['weapon'] },
      { id: 'it-biofoam', name: 'Trauma Bio-Foam', icon: { kind: 'emoji', value: '💉' }, tier: 'uncommon', kind: 'medical', effect: 'heal', tags: ['medical'] },
      { id: 'it-kevlar', name: 'Armored Rain-Shell', icon: { kind: 'emoji', value: '🧥' }, tier: 'rare', kind: 'clothing', effect: 'utility', tags: ['clothing', 'armor'] },
      { id: 'it-smartpistol', name: 'Compact Smart-Pistol', icon: { kind: 'emoji', value: '🔫' }, tier: 'rare', kind: 'weapon', effect: 'boost', tags: ['weapon', 'gun'] },
    ];
  }
  return [
    { id: 'it-canned', name: 'Canned Provisions', icon: { kind: 'emoji', value: '🥫' }, tier: 'common', kind: 'food', effect: 'heal', tags: ['food'] },
    { id: 'it-water', name: 'Canteen of Clean Water', icon: { kind: 'emoji', value: '💧' }, tier: 'common', kind: 'water', effect: 'heal', tags: ['water'] },
    { id: 'it-bandages', name: 'Sterile Bandage Roll', icon: { kind: 'emoji', value: '🩹' }, tier: 'common', kind: 'medical', effect: 'heal', tags: ['bandage', 'medical'] },
    { id: 'it-flashlight', name: 'Hand-Crank Flashlight', icon: { kind: 'emoji', value: '🔦' }, tier: 'common', kind: 'light', effect: 'utility', tags: ['light'] },
    { id: 'it-crowbar', name: 'Steel Crowbar', icon: { kind: 'emoji', value: '🔧' }, tier: 'uncommon', kind: 'weapon', effect: 'boost', tags: ['weapon', 'tools'] },
    { id: 'it-traumakit', name: 'Field Trauma Kit', icon: { kind: 'emoji', value: '🧰' }, tier: 'uncommon', kind: 'medical', effect: 'heal', tags: ['medical', 'disinfect'] },
    { id: 'it-radio', name: 'Two-Way Walkie-Talkie', icon: { kind: 'emoji', value: '📻' }, tier: 'uncommon', kind: 'tool', effect: 'utility', tags: ['tools', 'radio'] },
    { id: 'it-parka', name: 'Insulated Field Parka', icon: { kind: 'emoji', value: '🧥' }, tier: 'rare', kind: 'clothing', effect: 'utility', tags: ['clothing', 'warm'] },
    { id: 'it-rifle', name: 'Scoped Hunting Rifle', icon: { kind: 'emoji', value: '🔫' }, tier: 'rare', kind: 'weapon', effect: 'boost', tags: ['weapon', 'gun'] },
  ];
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

/**
 * Resolves the active scenario's weather forecast access rule.
 * Uses scenario-authored `schema.forecastAccess` when present, or a clean genre-aware default
 * so players never get free 36h omniscient weather spoilers without an in-world device/spell/facility.
 */
export function resolveForecastAccessConfig(
  world: WorldConfig | null | undefined
): WorldForecastAccessConfig {
  const explicit = world?.schema?.forecastAccess;
  if (explicit && explicit.label) return explicit;

  const genre = world?.ruleset?.genre ?? 'fantasy';
  const hasMana = world?.schema?.meters?.some((m) => m.id === 'mana' || /mana|aether|spirit|energy/i.test(m.label));

  if (genre === 'fantasy') {
    return {
      label: 'Clairvoyance / Sky Augury',
      horizonHours: 12,
      requiredItemTag: 'augury',
      requiredFlagOrAbility: 'clairvoyance',
      ...(hasMana ? { meterCost: { meterId: 'mana', cost: 10 } } : {}),
      lockedHint: hasMana
        ? 'Requires Clairvoyance / Sky Augury ability, an augury focus item, or casting with Mana.'
        : 'Requires a Sky Augury / Clairvoyance ability or weather-scrying charm.',
    };
  }
  if (genre === 'scifi') {
    return {
      label: 'Orbital Met-Sat Uplink',
      horizonHours: 36,
      requiredItemTag: 'comms',
      requiredFacilityId: 'comms_array',
      lockedHint: 'Requires a Comms/Scanner item or a Safehouse Comms Array to pull orbital weather telemetry.',
    };
  }
  return {
    label: 'Emergency Weather Radio',
    horizonHours: 24,
    requiredItemTag: 'radio',
    requiredFacilityId: 'ham_radio',
    lockedHint: 'Requires a Radio / Walkie-Talkie item or a Safehouse Radio Station to receive weather broadcasts.',
  };
}

export interface ForecastAccessEvaluation {
  config: WorldForecastAccessConfig;
  unlocked: boolean;
  unlockedVia?: string;
  lockedReason: string;
  requiresCastCost: boolean;
  canAffordCost: boolean;
  costMeterLabel?: string;
  costMeterValue?: number;
}

export function checkForecastAccess(
  world: WorldConfig | null | undefined,
  actor?: CharacterProfile | null,
  activeNode?: CampaignMapNode | null
): ForecastAccessEvaluation {
  const config = resolveForecastAccessConfig(world);
  const hasReqItem = Boolean(config.requiredItemTag?.trim());
  const hasReqFac = Boolean(config.requiredFacilityId?.trim());
  const hasReqFlag = Boolean(config.requiredFlagOrAbility?.trim());

  let unlocked = false;
  let unlockedVia: string | undefined;

  // 1. Item tag/name match
  if (hasReqItem && actor?.gear) {
    const needle = config.requiredItemTag!.trim().toLowerCase();
    const matched = actor.gear.find(
      (it) =>
        (it.uses === undefined || it.uses > 0) &&
        (it.tags?.some((t) => t.toLowerCase().includes(needle)) ||
          it.name.toLowerCase().includes(needle))
    );
    if (matched) {
      unlocked = true;
      unlockedVia = matched.name;
    }
  }

  // 2. Safehouse facility match (active room base)
  if (!unlocked && hasReqFac) {
    const needle = config.requiredFacilityId!.trim().toLowerCase();
    const fac = activeNode?.base?.facilities?.find((f) =>
      f.facilityId.toLowerCase().includes(needle)
    );
    if (fac) {
      unlocked = true;
      unlockedVia = `${fac.facilityId} (Lv${fac.level})`;
    }
  }

  // 3. World flag or character ability match
  if (!unlocked && hasReqFlag) {
    const needle = config.requiredFlagOrAbility!.trim().toLowerCase();
    const hasFlag = (world?.worldFlags ?? []).some((f) => f.toLowerCase() === needle);
    const hasAbility = (actor?.abilities ?? []).some(
      (a) => a.id.toLowerCase().includes(needle) || a.name.toLowerCase().includes(needle)
    );
    if (hasFlag || hasAbility) {
      unlocked = true;
      unlockedVia = hasAbility ? config.label : `Flag: ${config.requiredFlagOrAbility}`;
    }
  }

  // 4. Meter-cost castable (e.g. Clairvoyance using Mana)
  const costDef = config.meterCost;
  let requiresCastCost = false;
  let canAffordCost = true;
  let costMeterLabel: string | undefined;
  let costMeterValue: number | undefined;
  if (costDef && costDef.cost > 0) {
    const schema = getWorldSchema(world);
    const meterDef = schema.meters.find((m) => m.id === costDef.meterId);
    if (meterDef) {
      requiresCastCost = true;
      costMeterLabel = meterDef.label;
      costMeterValue = actor?.customMeters?.[meterDef.id] ?? meterDef.initial;
      canAffordCost = costMeterValue >= costDef.cost;
    }
  }

  // If no item/facility/flag gate is configured at all, it's either free or purely meter-castable
  if (!hasReqItem && !hasReqFac && !hasReqFlag) {
    unlocked = true;
    unlockedVia = config.label;
  }

  return {
    config,
    unlocked,
    unlockedVia,
    lockedReason:
      config.lockedHint ||
      `Requires ${config.label} to read the ${config.horizonHours}h weather forecast.`,
    requiresCastCost,
    canAffordCost,
    costMeterLabel,
    costMeterValue,
  };
}
