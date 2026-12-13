import { describe, expect, it } from 'vitest';
import type { WorldConfig } from '../../types/rpg';
import {
  attachImageToActiveNode,
  buildProceduralCampaignMap,
  getActiveMapNode,
  getAvailableNextNodes,
  markActiveNodeCleared,
  parseAiCampaignMapOutput,
  travelToCampaignNode,
} from './campaignMap';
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

    // Cannot travel while Start node is not cleared yet
    expect(getAvailableNextNodes(map)).toEqual([]);
    expect(travelToCampaignNode(world, 'node-1a')).toBeNull();
  });

  it('unlocks branching paths when cleared, updates world/scene on travel, and binds art per room', () => {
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
});
