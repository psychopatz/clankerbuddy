import { describe, expect, it } from 'vitest';
import { extractNpcRepliesFromGmText, resolveTurnIntent } from './targetResolver';
import { buildWeatherForecast, deriveWeatherSeed, resolveSeededWeatherAtMinutes } from '../sim/clock';
import { findShortestRoomPath } from '../sim/worldGraph';
import { generateRoomId } from '../../utils/invite';
import type { CampaignMap, CampaignNpc, CharacterProfile } from '../../types/rpg';

function makeMap(): CampaignMap {
  return {
    sectorNumber: 1,
    activeNodeId: 'n3',
    pathVotes: {},
    completed: false,
    nodes: [
      {
        id: 'n1',
        title: 'Residential Neighborhood (Buffton, fictional modern American metropolitan city...)',
        kind: 'start',
        layer: 0,
        lane: 1,
        nextNodeIds: ['n2'],
        visited: true,
        cleared: true,
        threatLabel: 'Quiet',
        exits: [{ id: 'e12', toNodeId: 'n2', label: 'Alley', discovered: true, locked: false, unlocked: true }],
      },
      {
        id: 'n2',
        title: 'Service Alley',
        kind: 'loot',
        layer: 1,
        lane: 1,
        nextNodeIds: ['n3'],
        visited: true,
        cleared: true,
        threatLabel: 'Damp',
        exits: [
          { id: 'e21', toNodeId: 'n1', label: 'Back', discovered: true, locked: false, unlocked: true },
          { id: 'e23', toNodeId: 'n3', label: 'Mall', discovered: true, locked: false, unlocked: true },
        ],
      },
      {
        id: 'n3',
        title: 'Shopping Mall',
        kind: 'incident',
        layer: 2,
        lane: 1,
        nextNodeIds: [],
        visited: true,
        cleared: true,
        threatLabel: 'Dim',
        exits: [{ id: 'e32', toNodeId: 'n2', label: 'Service Alley', discovered: true, locked: false, unlocked: true }],
      },
    ],
  } as unknown as CampaignMap;
}

describe('v0.5.0 unified target resolver, BFS pathing, seeded weather & room codes', () => {
  it('computes real multi-hop BFS shortest paths without teleporting', () => {
    const map = makeMap();
    expect(findShortestRoomPath(map, 'n3', 'n1')).toEqual(['n3', 'n2', 'n1']);
  });

  it('resolves both @walk and natural language backtracking into the same travel intent', () => {
    const map = makeMap();
    const actor = { accountId: 'a1', name: 'Robert', currentNodeId: 'n3' } as CharacterProfile;
    const nl = resolveTurnIntent({
      kind: 'action',
      text: "Ill go back to residential neighborhood",
      map,
      actor,
      participants: { a1: actor },
    });
    expect(nl.travelTargetNodeId).toBe('n1');
    expect(nl.travelTargetTitle).toBe('Residential Neighborhood');

    const atCmd = resolveTurnIntent({
      kind: 'action',
      text: '@walk Residential Neighborhood',
      map,
      actor,
      participants: { a1: actor },
    });
    expect(atCmd.travelTargetNodeId).toBe('n1');
  });

  it('auto-binds Say dialogue to a sole NPC in the room and extracts [NPC_REPLY:] bubbles', () => {
    const map = makeMap();
    const actor = { accountId: 'a1', name: 'Robert', currentNodeId: 'n3' } as CharacterProfile;
    const npcs = [
      { id: 'npc1', name: 'Dr. Evelyn Carter', role: 'Medic', currentNodeId: 'n3' } as CampaignNpc,
    ];
    const resolved = resolveTurnIntent({
      kind: 'dialogue',
      text: 'Do you have any clean bandages left?',
      map,
      actor,
      participants: { a1: actor },
      npcs,
    });
    expect(resolved.targetLabel).toBe('Dr. Evelyn Carter');
    expect(resolved.targetKind).toBe('npc');

    const parsed = extractNpcRepliesFromGmText(
      '[NPC_REPLY: Dr. Evelyn Carter] "Only two rolls left, keep them dry."\n\nShe zips her field kit as rain taps the skylights.'
    );
    expect(parsed.npcReplies).toEqual([
      { npcName: 'Dr. Evelyn Carter', text: 'Only two rolls left, keep them dry.' },
    ]);
    expect(parsed.cleanedNarrative).toContain('She zips her field kit');

    // Same-line [NPC_REPLY: Name] "speech" 3rd-person prose must NOT bleed prose into the SAYS bubble or leak tags!
    const sameLine = extractNpcRepliesFromGmText(
      '[NPC_REPLY: Irena Vasko] "My stomach has been empty since my last break, but I can wait until we have privacy." Irena shifts her weight, glancing at the peeling paint of the hallway wall.'
    );
    expect(sameLine.npcReplies).toEqual([
      {
        npcName: 'Irena Vasko',
        text: 'My stomach has been empty since my last break, but I can wait until we have privacy.',
      },
    ]);
    expect(sameLine.cleanedNarrative).toBe(
      'Irena shifts her weight, glancing at the peeling paint of the hallway wall.'
    );
    expect(sameLine.cleanedNarrative).not.toContain('NPC_REPLY');
  });

  it('produces deterministic seeded weather matching the 36h forecast', () => {
    const seed = deriveWeatherSeed({ title: 'Buffton', location: 'Downtown', weatherSeed: 998877 });
    const baseWeather = { kind: 'clear' as const, baseTempC: 18, ambientTempC: 18, wind: 20 };
    const f1 = buildWeatherForecast({ weatherSeed: seed, baseWeather, slots: 6 });
    const f2 = buildWeatherForecast({ weatherSeed: seed, baseWeather, slots: 6 });
    expect(f1).toEqual(f2);
    const liveAtSlot2 = resolveSeededWeatherAtMinutes({
      weatherSeed: seed,
      totalMinutes: f1[2].slotIndex * 360 + 180,
      baseWeather,
    });
    expect(liveAtSlot2.kind).toBe(f1[2].kind);
  });

  it('generates scenario-relevant, high-entropy collision-proof room IDs', () => {
    const id1 = generateRoomId('BUFFTON: The Living American Dream');
    const id2 = generateRoomId('BUFFTON: The Living American Dream');
    expect(id1).toMatch(/^buffton-living-[a-z2-9]{8}$/);
    expect(id1).not.toBe(id2);
  });
});
