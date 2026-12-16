import { describe, expect, it } from 'vitest';
import { WORLD_PRESETS } from '../../data/presets';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import {
  applyFactionReputationRipple,
  getFactionAttitudeLabel,
  getFactionPriceMultiplier,
} from './factions';
import { evaluateWorldEventArcs } from './worldEvents';
import {
  deployWorldStation,
  getStationsNearPlayer,
  tickWorldStations,
} from './worldStations';

function makeWorld(overrides: Partial<WorldConfig> = {}): WorldConfig {
  const base = WORLD_PRESETS[0].world;
  return {
    ...base,
    gameMode: 'adventure',
    triggerMode: 'manual',
    turnTimerSec: 0,
    maxTurnChars: 350,
    roomLocked: false,
    clock: { day: 1, hour: 12, minute: 0, totalMinutes: 720 },
    weather: {
      kind: 'clear',
      baseTempC: 12,
      ambientTempC: 12,
      wind: 10,
      moonlightFactor: 0.4,
    },
    ...overrides,
  };
}

function makeHero(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'acc-1',
    peerId: 'peer-1',
    handle: 'Tester',
    name: 'Gideon',
    persona: 'Resourceful survivor',
    condition: 'Healthy',
    role: 'host',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    gear: [],
    inventory: [],
    abilities: [],
    traits: [],
    spatialPos: { mode: 'overworld', nodeId: 'node-0', x: 5, y: 5 },
    ...overrides,
  } as CharacterProfile;
}

describe('World Stations, World Event Arcs & Faction Ripple', () => {
  it('deploys a campfire, grants local light & +14°C warmth, and burns down fuel over time', () => {
    const world = makeWorld();
    const hero = makeHero();

    const deployed = deployWorldStation({
      world,
      player: hero,
      accountId: hero.accountId,
      kind: 'campfire',
    });

    expect(deployed.station.kind).toBe('campfire');
    expect(deployed.staminaCost).toBeGreaterThan(0);

    const updatedWorld: WorldConfig = { ...world, stations: deployed.nextStations };
    const benefits = getStationsNearPlayer(updatedWorld, hero);
    expect(benefits.hasLightSource).toBe(true);
    expect(benefits.warmthBonusC).toBe(14);
    expect(benefits.hasWorkbench).toBe(true);

    // Burn all fuel -> extinguishes cleanly
    const burned = tickWorldStations(updatedWorld.stations, 600);
    expect(burned.nextStations.length).toBe(0);
    expect(burned.extinguishedLabels).toContain('Campfire');
  });

  it('fires schema-driven World Event Arcs once on matching day/flag and mutates world state', () => {
    const baseWorld = makeWorld({
      clock: { day: 3, hour: 8, minute: 0, totalMinutes: 3 * 1440 + 480 },
      schema: {
        ...WORLD_PRESETS[0].world.schema!,
        worldEvents: [
          {
            id: 'grid-blackout',
            title: 'Regional Power Grid Failure',
            summary: 'Substation transformers blow out across the district.',
            triggerDay: 3,
            blackoutPower: true,
            weatherOverride: 'storm',
            setFlags: ['grid_collapsed'],
          },
        ],
      },
    });

    const first = evaluateWorldEventArcs(baseWorld);
    expect(first).not.toBeNull();
    expect(first?.event.id).toBe('grid-blackout');
    expect(first?.nextWorld.worldFlags).toContain('power_out');
    expect(first?.nextWorld.worldFlags).toContain('grid_collapsed');
    expect(first?.nextWorld.weather?.kind).toBe('storm');
    expect(first?.nextWorld.firedEventIds).toContain('grid-blackout');

    // Must not fire a second time
    expect(evaluateWorldEventArcs(first!.nextWorld)).toBeNull();
  });

  it('ripples NPC trust changes to parent faction standing and scales trader prices', () => {
    const world = makeWorld();
    const positive = applyFactionReputationRipple(world, 'Iron Wardens', 40);
    expect(positive).not.toBeNull();
    expect(positive!.newValue).toBe(14);
    expect(positive!.attitude).toBe('Friendly');
    expect(getFactionPriceMultiplier(positive!.newValue)).toBeLessThan(1.0);

    const hostile = applyFactionReputationRipple(
      { ...world, factionStanding: { 'Iron Wardens': -30 } },
      'Iron Wardens',
      -40
    );
    expect(hostile!.newValue).toBe(-44);
    expect(getFactionAttitudeLabel(hostile!.newValue)).toBe('Hostile');
    expect(getFactionPriceMultiplier(hostile!.newValue)).toBeGreaterThan(1.0);
  });
});
