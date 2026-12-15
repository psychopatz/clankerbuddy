import { evaluateSleepEligibility, type SleepEligibilityResult } from '../../services/sim/physiology';
import { resolvePlayerEffectiveShelter } from '../../services/sim/worldGraph';
import type { CampaignNpc, CharacterProfile, WorldConfig } from '../../types/rpg';

/**
 * Modular Adventure Mode domain helpers extracted from `useRpgStore.ts`.
 * Keeps sleep eligibility, Overworld NPC registration, and portrait prompting
 * cohesive, pure, and testable outside the main Zustand store.
 */

export function checkActorSleepEligibility(
  world: WorldConfig,
  actor: CharacterProfile
): SleepEligibilityResult {
  const nodeId = actor.currentNodeId || world.campaignMap?.activeNodeId;
  const node = world.campaignMap?.nodes.find((n) => n.id === nodeId);
  const effShelter = resolvePlayerEffectiveShelter(world, actor, node);
  return evaluateSleepEligibility({
    ambientTempC: world.weather?.ambientTempC ?? 17,
    shelter: effShelter.shelter,
    heatSource: effShelter.heatSource,
    hasSafehouse: Boolean(node?.base),
    gear: actor.gear ?? [],
    wetness: actor.needs?.wetness ?? 0,
    sleepComfortRangeC: world.schema?.geography?.sleepComfortRangeC,
  });
}

export function ensureOverworldNpcInRoster(
  world: WorldConfig,
  targetId: string,
  nodeId: string
): { npcs: CampaignNpc[]; matched?: CampaignNpc } {
  const existingList = world.npcs ?? [];
  const found = existingList.find((n) => n.id === targetId);
  if (found) return { npcs: existingList, matched: found };

  const owEnt = (world.overworldEntities ?? []).find((e) => e.id === targetId);
  if (!owEnt || owEnt.kind === 'hostile') {
    return { npcs: existingList };
  }

  const isTrader = owEnt.kind === 'trader' || /trader|merchant/i.test(owEnt.role);
  const created: CampaignNpc = {
    id: owEnt.id,
    name: owEnt.name,
    role: owEnt.role || (isTrader ? 'Trader' : 'Scout'),
    stance: 'neutral',
    trust: 0,
    alive: true,
    note: `${owEnt.role || 'Traveler'} moving cautiously through the region.`,
    homeNodeId: nodeId,
    currentNodeId: nodeId,
    isTrader,
  };
  return { npcs: [...existingList, created], matched: created };
}

export function buildNpcPortraitPrompt(npc: CampaignNpc, world: WorldConfig): string {
  const appearanceCue = npc.appearance || npc.note || npc.role;
  return `Close-up RPG character portrait of a ${npc.role}, ${appearanceCue}, world setting: ${world.title} (${world.setting.slice(0, 120)}), expressive face, moody atmospheric lighting, painterly concept art, no text, no watermark`;
}
