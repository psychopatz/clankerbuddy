import type { WorldConfig, WorldEventArcDef, WeatherKind } from '../../types/rpg';

export interface FiredWorldEventResult {
  event: WorldEventArcDef;
  nextWorld: WorldConfig;
  headline: string;
}

const VALID_WEATHER_KINDS = new Set<string>([
  'clear',
  'overcast',
  'rain',
  'storm',
  'fog',
  'heatwave',
  'cold_snap',
  'snow',
]);

/**
 * Evaluates schema-defined `world.schema.worldEvents` against current `world.clock.day`
 * and `world.worldFlags`. Fires at most one pending event per tick for clean dramatic pacing.
 */
export function evaluateWorldEventArcs(world: WorldConfig): FiredWorldEventResult | null {
  const defs = world.schema?.worldEvents;
  if (!defs || defs.length === 0) return null;

  const fired = new Set(world.firedEventIds ?? []);
  const currentDay = world.clock?.day ?? 1;
  const activeFlags = new Set(world.worldFlags ?? []);

  const nextEvent = defs.find((ev) => {
    if (!ev?.id || fired.has(ev.id)) return false;
    const dayMet = ev.triggerDay === undefined || currentDay >= ev.triggerDay;
    const flagMet = !ev.triggerFlag || activeFlags.has(ev.triggerFlag);
    return (ev.triggerDay !== undefined || Boolean(ev.triggerFlag)) && dayMet && flagMet;
  });

  if (!nextEvent) return null;

  const nextFlags = new Set(world.worldFlags ?? []);
  for (const f of nextEvent.setFlags ?? []) {
    if (f.trim()) nextFlags.add(f.trim());
  }
  if (nextEvent.blackoutPower) {
    nextFlags.add('power_out');
  }

  let nextWeather = world.weather;
  if (nextEvent.weatherOverride && nextWeather) {
    const ov = nextEvent.weatherOverride.trim().toLowerCase();
    if (VALID_WEATHER_KINDS.has(ov)) {
      nextWeather = { ...nextWeather, kind: ov as WeatherKind, customLabel: undefined };
    } else {
      nextWeather = { ...nextWeather, customLabel: nextEvent.weatherOverride.trim() };
    }
  }

  const nextScene =
    world.scene && nextEvent.threatDelta
      ? {
          ...world.scene,
          threatProgress: Math.max(
            0,
            Math.min(world.scene.threatMax, world.scene.threatProgress + nextEvent.threatDelta)
          ),
        }
      : world.scene;

  const factLine = `Day ${currentDay} Event: ${nextEvent.title} — ${nextEvent.summary}`.slice(0, 180);
  const nextFacts = [...(world.worldFacts ?? []), factLine].slice(-12);

  const nextWorld: WorldConfig = {
    ...world,
    firedEventIds: [...(world.firedEventIds ?? []), nextEvent.id],
    worldFlags: Array.from(nextFlags),
    ...(nextWeather ? { weather: nextWeather } : {}),
    ...(nextScene ? { scene: nextScene } : {}),
    worldFacts: nextFacts,
  };

  return {
    event: nextEvent,
    nextWorld,
    headline: `World Event: ${nextEvent.title}`,
  };
}
