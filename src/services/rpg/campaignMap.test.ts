import { describe, expect, it } from 'vitest';
import { getVisibleMapNodeIds } from '../../components/sidebar/SectorMapView';
import type { WorldConfig } from '../../types/rpg';
import {
  attachImageToActiveNode,
  buildCampaignStatsSummary,
  buildNextSectorMap,
  buildProceduralCampaignMap,
  getActiveMapNode,
  getAvailableNextNodes,
  getFrontierNodesToChart,
  markActiveNodeCleared,
  parseAiCampaignMapOutput,
  travelToCampaignNode,
} from './campaignMap';
import { createDefaultWorldSchema } from '../sim/worldSchema';
import { ensureWorldGraph } from '../sim/worldGraph';
import { createInitialSceneState } from './director';
import { buildWorldRuleset } from './ruleset';

function makeWorld(): WorldConfig {
  const ruleset = buildWorldRuleset('survival');
  const w: WorldConfig = {
    title: 'Quarantine Zone',
    location: 'Shuttered Pharmacy',
    sceneThreat: 'Three shamblers outside the glass',
    setting: 'Coastal outbreak quarantine zone.',
    openingScene: 'Rain rattles the pharmacy windows.',
    gmInstructions: 'Narrate.',
    memoryNotes: '- Goal: Reach the shortwave repeater at St. Jude Hospital',
    gameMode: 'round_robin',
    triggerMode: 'all_acted',
    turnTimerSec: 90,
    maxTurnChars: 350,
    roomLocked: false,
    dicePreset: '2d6',
    ruleset,
  };
  w.scene = createInitialSceneState(w);
  w.campaignMap = buildProceduralCampaignMap(w);
  return w;
}

describe('FTL / Isaac Branching Campaign Map', () => {
  it('builds a connected 4-layer DAG from Start to Final Goal with zero dead ends', () => {
    const world = makeWorld();
    const map = world.campaignMap!;
    expect(map.nodes).toHaveLength(7);
    expect(map.activeNodeId).toBe('node-start');

    const byId = new Map(map.nodes.map((n) => [n.id, n]));
    for (const node of map.nodes) {
      if (node.kind === 'boss') {
        expect(node.nextNodeIds).toEqual([]);
      } else {
        expect(node.nextNodeIds.length).toBeGreaterThanOrEqual(1);
        for (const nextId of node.nextNodeIds) {
          expect(byId.has(nextId)).toBe(true);
        }
      }
    }

    // Strict Fog of War: at Stage 1 before inspecting/clearing, ONLY node-start is visible (connected paths stay hidden!)
    const stage1Visible = getVisibleMapNodeIds(map);
    expect(Array.from(stage1Visible).sort()).toEqual(['node-start']);
    expect(stage1Visible.has('node-1a')).toBe(false);
    expect(stage1Visible.has('node-2a')).toBe(false);
    expect(stage1Visible.has('node-boss')).toBe(false);

    // Cannot travel while Start node is not cleared yet
    expect(getAvailableNextNodes(map)).toEqual([]);
    expect(travelToCampaignNode(world, 'node-1a')).toBeNull();
  });

  it('unlocks branching paths when cleared, reveals deeper fog on travel, and binds art per room', () => {
    const world = makeWorld();
    world.campaignMap = attachImageToActiveNode(world.campaignMap, 'data:image/webp;base64,START_ART');
    expect(getActiveMapNode(world.campaignMap)?.imageDataUrl).toBe('data:image/webp;base64,START_ART');

    world.campaignMap = markActiveNodeCleared(world.campaignMap!);
    const nextChoices = getAvailableNextNodes(world.campaignMap);
    expect(nextChoices.map((n) => n.id)).toEqual(['node-1a', 'node-1b']);

    // Travel into node-1b (Loot room)
    const moved = travelToCampaignNode(world, 'node-1b');
    expect(moved).not.toBeNull();
    expect(moved!.enteredNode.id).toBe('node-1b');
    expect(moved!.world.location).toBe(moved!.enteredNode.title);
    expect(moved!.world.scene?.phase).toBe('loot_round');
    // Strict Fog of War: upon entering node-1b before inspecting/clearing it, ONLY visited rooms (node-start, node-1b) are visible!
    const stage2Visible = getVisibleMapNodeIds(moved!.world.campaignMap!);
    expect(Array.from(stage2Visible).sort()).toEqual(['node-1b', 'node-start']);
    expect(stage2Visible.has('node-2b')).toBe(false);
    expect(stage2Visible.has('node-boss')).toBe(false);
    // New room has NO leaked artwork from node-start!
    expect(getActiveMapNode(moved!.world.campaignMap)?.imageDataUrl).toBeUndefined();
  });

  it('grafts AI-generated room blueprints onto unvisited layers while keeping Layer 0 Start intact', () => {
    const world = makeWorld();
    const rawAi = `NODE_1A: monster | Flooded Subway Tunnel | Clear the railcar blockage | Shriekers lurking in the floodwater | Submerged commuter cars block the tunnel north. | Salvaged Crowbar
NODE_1B: loot | Abandoned Triage Bus | Break into the locked pharmacy bin | Motion floodlight attracting walkers | A flipped city bus spilled medkits across the asphalt. | Sealed Trauma Pack
NODE_2A: incident | Barricaded Toll Bridge | Negotiate past the armed watch | Trigger-happy lookout on the gantry | Survivors hold the only dry span to St. Jude. | Bridge Flare Key
NODE_2B: camp | Dry Generator Basement | Catch breath and tend wounds | Distant thunder above the concrete | A quiet cellar hums with a working heater. | Full Rest
NODE_2C: mystery | Crashed News Chopper | Pull the hospital rooftop schematic | Shifting blades on the slick roof | A downed chopper crackles with a looped broadcast. | Rooftop Keycard
NODE_BOSS: boss | St. Jude Hospital Roof | Activate the shortwave repeater | Apex stalker prowling the helipad | Lightning flashes over the rusted radio tower. | Campaign Victory`;

    const upgraded = parseAiCampaignMapOutput(rawAi, world.campaignMap!, 'Test-12B');
    expect(upgraded.source).toBe('ai');
    expect(upgraded.nodes.find((n) => n.id === 'node-start')?.title).toBe('Shuttered Pharmacy');
    expect(upgraded.nodes.find((n) => n.id === 'node-1a')?.title).toBe('Flooded Subway Tunnel');
    expect(upgraded.nodes.find((n) => n.id === 'node-boss')?.title).toBe('St. Jude Hospital Roof');
  });

  it('escalates into Sector 2+ and summarizes campaign epilogue stats', () => {
    const world = makeWorld();
    const { world: s2, sectorNumber } = buildNextSectorMap(world);
    expect(sectorNumber).toBe(2);
    expect(s2.campaignMap?.sectorNumber).toBe(2);
    expect(s2.campaignMap?.completed).toBe(false);
    expect(s2.campaignMap?.nodes.find((n) => n.kind === 'boss')?.progressMax).toBeGreaterThan(4);

    const summary = buildCampaignStatsSummary(
      [
        {
          kind: 'action',
          authorName: 'Patrick',
          roundNumber: 4,
          roll: { band: 'crit', callMatch: 'exact' },
        },
        { kind: 'action', authorName: 'Mira', roundNumber: 4, roll: { band: 'hit' } },
      ],
      { p1: { name: 'Patrick' }, p2: { name: 'Mira' } },
      s2
    );
    expect(summary.sectorNumber).toBe(2);
    expect(summary.critsLanded).toBe(1);
    expect(summary.exactCalls).toBe(1);
    expect(summary.mvpName).toBe('Patrick');
  });

  it('builds configurable 5..24 room maps in Expedition & Open Living Sandbox modes anchored to WorldGeography with Just-in-Time frontier charting', () => {
    const sfSchema = createDefaultWorldSchema({
      geography: {
        regionAnchor: 'San Francisco — Foggy Coastal Metropolis',
        allowedPlaceTypes: [
          'BART Subway Concourse',
          'Chinatown Alleyway',
          'Victorian Walk-Up',
          'Fishermans Wharf Pier',
          'Cable Car Barn',
          'Corner Bodega',
        ],
        forbiddenMotifs: ['No Mt. Everest', 'No alpine snow peaks'],
        mapRoomCount: 16,
        mapMode: 'sandbox',
      },
    });

    const sfMap = ensureWorldGraph(
      buildProceduralCampaignMap({
        title: 'Fog City Survival',
        setting: 'Blackout across San Francisco.',
        location: 'Embarcadero Ferry Terminal',
        sceneThreat: 'Looters and fog',
        memoryNotes: '',
        schema: sfSchema,
      })
    );

    expect(sfMap.mapMode).toBe('sandbox');
    expect(sfMap.nodes.length).toBe(16);
    expect(sfMap.nodes.some((n) => n.kind === 'boss')).toBe(false);
    // Procedural fallback titles stay strictly anchored to San Francisco allowedPlaceTypes
    expect(sfMap.nodes[1].title).toBe('BART Subway Concourse');
    expect(sfMap.nodes.every((n) => !/everest|abbey|dungeon/i.test(n.title))).toBe(true);

    // Every non-start node is reachable from at least one predecessor (zero orphans)
    const reachable = new Set<string>(['node-start']);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of sfMap.nodes) {
        if (!reachable.has(n.id)) continue;
        for (const nxt of n.nextNodeIds) {
          if (!reachable.has(nxt)) {
            reachable.add(nxt);
            changed = true;
          }
        }
      }
    }
    expect(reachable.size).toBe(sfMap.nodes.length);

    // Just-in-Time frontier selects unvisited, uncharted nodes in Layers L+1..L+2
    const frontier = getFrontierNodesToChart(sfMap, 1, 4);
    expect(frontier.length).toBeGreaterThan(0);
    expect(frontier.every((n) => n.layer >= 2 && n.layer <= 3)).toBe(true);

    // Parsing arbitrary frontier slot IDs updates title, sets aiCharted, and syncs exit labels
    const target = frontier[0];
    const slotKey = target.id.replace(/^node-/i, 'NODE_').toUpperCase();
    const charted = parseAiCampaignMapOutput(
      `${slotKey}: loot | Mission St. Corner Bodega | Salvage canned food | Flickering neon & glass | A shuttered San Francisco bodega with stocked shelves. | Canned Beans`,
      sfMap,
      'test-model'
    );
    const updatedTarget = charted.nodes.find((n) => n.id === target.id)!;
    expect(updatedTarget.title).toBe('Mission St. Corner Bodega');
    expect(updatedTarget.aiCharted).toBe(true);
  });
});
