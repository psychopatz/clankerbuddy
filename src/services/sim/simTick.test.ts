import { describe, expect, it } from 'vitest';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { buildProceduralCampaignMap } from '../rpg/campaignMap';
import { createInitialClock, inferInitialWeather } from './clock';
import { ensureWorldGraph } from './worldGraph';
import { advanceSimulationTime } from './simTick';

function makeActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'p1',
    peerId: 'peer1',
    handle: 'bob',
    name: 'Bob',
    persona: 'Mechanic',
    role: 'host',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 4,
    maxEnergy: 4,
    condition: 'Healthy',
    inventory: [],
    gear: [],
    abilities: [],
    currentNodeId: 'node-start',
    wallet: 200,
    ...overrides,
  };
}

describe('advanceSimulationTime (unified master tick)', () => {
  it('advances clock, weather, NPC schedules, pursuers, and queues pendingWorldCues atomically', () => {
    const baseMap = ensureWorldGraph(
      buildProceduralCampaignMap({
        title: 'Blackridge Outbreak',
        setting: 'Rural zombie survival.',
        location: 'Safe House',
        sceneThreat: 'Infected roaming outside',
        memoryNotes: '- Survive',
      })
    );
    const secondNode = baseMap.nodes.find((n) => n.id !== 'node-start')!;
    const mapWithPursuer = {
      ...baseMap,
      nodes: baseMap.nodes.map((n) =>
        n.id === secondNode.id
          ? {
              ...n,
              enemies: [
                {
                  id: 'e-sprint',
                  name: 'Fresh Sprinter',
                  vitality: 3,
                  maxVitality: 3,
                  threatLevel: 3 as const,
                  defeated: false,
                  chasingAccountId: 'p1',
                  pursuitSpeedMinutes: 10,
                  pursuitAccumMinutes: 0,
                },
              ],
            }
          : n
      ),
    };

    const world: WorldConfig = {
      title: 'Blackridge Outbreak',
      setting: 'Rural zombie survival.',
      openingScene: 'Quiet dawn.',
      gmInstructions: 'Be grounded.',
      memoryNotes: '',
      gameMode: 'round_robin',
      triggerMode: 'all_acted',
      turnTimerSec: 90,
      maxTurnChars: 350,
      roomLocked: false,
      location: 'Safe House',
      sceneThreat: 'Infected roaming outside',
      clock: createInitialClock(17, 50), // 10m before Dusk (18:00)
      weather: inferInitialWeather({
        title: 'Blackridge Outbreak',
        setting: 'Rural zombie survival.',
        location: 'Safe House',
        sceneThreat: 'Infected',
      }),
      campaignMap: mapWithPursuer,
      npcs: [
        {
          id: 'npc-gus',
          name: 'Gus Dalton',
          role: 'Trader',
          stance: 'neutral',
          alive: true,
          currentNodeId: 'node-start',
          schedule: [
            { startHour: 18, endHour: 24, locationHint: secondNode.title, activity: 'Locking up' },
          ],
        },
      ],
    };

    const res = advanceSimulationTime({
      world,
      participants: { p1: makeActor() },
      minutes: 20,
    });

    // Clock crossed 18:00 (Dusk)
    expect(res.world.clock?.hour).toBe(18);
    expect(res.world.clock?.minute).toBe(10);
    // NPC schedule ticked to secondNode
    expect(res.world.npcs?.[0].currentNodeId).toBe(secondNode.id);
    // Pursuer ticked & caught up / moved closer
    expect(res.pursuitEvents.length).toBeGreaterThan(0);
    // World cues queued for the next GM Beat Sheet (capped to <= 3)
    expect((res.world.pendingWorldCues ?? []).length).toBeGreaterThan(0);
    expect((res.world.pendingWorldCues ?? []).length).toBeLessThanOrEqual(3);
  });
});
