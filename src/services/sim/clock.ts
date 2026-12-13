import type {
  CharacterProfile,
  DaylightPhase,
  WeatherKind,
  WorldClock,
  WorldConfig,
  WorldWeather,
} from '../../types/rpg';
import { ensureBodyState, tickBodyOverMinutes } from './body';
import { ensurePhysiologyNeeds, tickPhysiologyOverMinutes, type ThermalContext } from './physiology';
import { ensureCharacterSkills } from './skills';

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

export function formatWorldClock(clock: WorldClock | undefined): string {
  const c = clock ?? createInitialClock();
  const hh = String(c.hour).padStart(2, '0');
  const mm = String(c.minute).padStart(2, '0');
  return `Day ${c.day} · ${hh}:${mm}`;
}

export function getDaylightPhase(clock: WorldClock | undefined): DaylightPhase {
  const h = clock?.hour ?? 9;
  if (h >= 5 && h < 7) return 'dawn';
  if (h >= 7 && h < 18) return 'day';
  if (h >= 18 && h < 20) return 'dusk';
  return 'night';
}

export function inferInitialWeather(
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat'>
): WorldWeather {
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
 * Computes outdoor ambient temperature (°C) using a smooth diurnal curve (coldest at 04:00,
 * warmest at 15:00) plus weather offsets.
 */
export function computeAmbientTempC(weather: WorldWeather, clock: WorldClock): number {
  const hourFloat = clock.hour + clock.minute / 60;
  // Cosine wave peaking at 15:00 (+4.5°C) and troughing at 03:00 (-4.5°C)
  const diurnal = Math.cos(((hourFloat - 15) / 24) * Math.PI * 2) * 4.5;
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
  return Number((weather.baseTempC + diurnal + weatherOffset).toFixed(1));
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
  if (kind === 'dialogue') return { minutes: 2, activity: 'idle', explicit: false };

  const isSleep = /\b(sleep|nap|doze|slumber|rest for the night|crash for)\b/.test(text);
  const isWait = /\b(wait|rest|sit|camp|shelter|hold out|pass time|read)\b/.test(text);

  // 1. Explicit "until dawn / morning / night"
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

  // 2. Explicit numeric durations ("2 hours", "45 minutes", "1.5 hrs")
  const hrMatch = /\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/.exec(text);
  if (hrMatch) {
    const hrs = parseFloat(hrMatch[1]);
    if (Number.isFinite(hrs) && hrs > 0) {
      const cap = isSleep ? 600 : 240; // Max 10h sleep or 4h wait per turn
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

  // 3. Semantic activity defaults
  if (isSleep) return { minutes: 360, activity: 'sleeping', explicit: false }; // 6h default sleep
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

  // General grounded action default
  return { minutes: 8, activity: 'light', explicit: false };
}

/**
 * Advances the World Clock and subtly evolves outdoor weather & ambient temperature.
 */
export function advanceWorldClock(
  clock: WorldClock | undefined,
  weather: WorldWeather | undefined,
  minutes: number,
  rng: () => number = Math.random
): { clock: WorldClock; weather: WorldWeather } {
  const prevClock = clock ?? createInitialClock();
  const nextClock = createClockFromTotalMinutes(prevClock.totalMinutes + Math.max(0, Math.round(minutes)));
  const prevWeather: WorldWeather = weather ?? {
    kind: 'overcast',
    baseTempC: 16,
    ambientTempC: 16,
    wind: 25,
  };

  let nextKind: WeatherKind = prevWeather.kind;
  let nextWind = prevWeather.wind;

  // Gradual weather evolution when >= 2 hours pass
  if (minutes >= 120 && rng() < 0.35) {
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

  return { clock: nextClock, weather: nextWeather };
}

/**
 * Unified single-pipeline character tick over `minutes` of simulated activity.
 * Updates 17-part body, bleeding/healing, needs, core/local temperature, and syncs
 * legacy `hp` / `condition` fields cleanly so all UI panels stay 100% consistent.
 */
export function tickCharacterSimulation(params: {
  profile: CharacterProfile;
  minutes: number;
  thermal: ThermalContext;
}): { profile: CharacterProfile; events: string[] } {
  const { profile, minutes, thermal } = params;
  const body0 = ensureBodyState(profile.body);
  if (body0.deceased || minutes <= 0) {
    return { profile, events: [] };
  }

  const needs0 = ensurePhysiologyNeeds(profile.needs);
  const skills0 = ensureCharacterSkills(profile.skills, profile.occupation);
  const temp0 = profile.bodyTempC ?? 37.0;

  // 1. Tick physiology + local/core temperature
  const phys = tickPhysiologyOverMinutes({
    needs: needs0,
    body: body0,
    bodyTempC: temp0,
    gear: profile.gear,
    skills: skills0,
    minutes,
    thermal,
  });

  // 2. Tick 17-part body wounds, bleeding, dirty bandages, infection, and healing
  const bodyTick = tickBodyOverMinutes(phys.body, minutes, {
    sleeping: thermal.activity === 'sleeping',
    wetness: phys.needs.wetness,
    hypothermic: phys.bodyTempC <= 34.0,
    starving: phys.needs.hunger >= 92,
    dehydrated: phys.needs.thirst >= 92,
    firstAidRecoveryMult: 1 + (skills0.firstAid.level * 0.08),
  });

  // 3. Drain active equipped light sources (flashlights/torches) over simulated time
  const events = [...bodyTick.events];
  const nextGear = profile.gear.map((item) => {
    if (item.kind === 'light' && item.equipped && typeof item.lightMinutes === 'number') {
      const rem = Math.max(0, item.lightMinutes - minutes);
      if (rem === 0 && item.lightMinutes > 0) {
        events.push(`${item.name} flickered out (battery/fuel depleted).`);
      }
      return { ...item, lightMinutes: rem, equipped: rem > 0 ? item.equipped : false };
    }
    return item;
  });

  // Sync aggregate health & condition summary for header/roster consistency
  const nextHp = Math.round(bodyTick.body.overallHealth);
  const nextCondition = bodyTick.body.deceased
    ? 'Deceased'
    : bodyTick.body.incapacitated
      ? 'Downed'
      : bodyTick.body.bleedingRate > 0
        ? 'Bleeding'
        : bodyTick.body.openWoundCount > 0 || bodyTick.body.bandagedWoundCount > 0
          ? 'Injured'
          : phys.bodyTempC <= 35.0
            ? 'Hypothermic'
            : 'Healthy';

  return {
    profile: {
      ...profile,
      hp: nextHp,
      maxHp: 100,
      energy: Math.max(0, Math.round(100 - phys.needs.exertion)),
      maxEnergy: 100,
      condition: nextCondition,
      body: bodyTick.body,
      needs: phys.needs,
      bodyTempC: phys.bodyTempC,
      skills: skills0,
      gear: nextGear,
      inventory: nextGear.map((g) => g.name),
    },
    events,
  };
}
