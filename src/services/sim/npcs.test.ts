import { describe, expect, it } from 'vitest';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { buildProceduralCampaignMap } from '../rpg/campaignMap';
import { extractGmSceneUpdate } from '../rpg/director';
import { createHealthyBody } from './body';
import { createInitialClock } from './clock';
import { compileAndExecuteTextIntents } from './intentCompiler';
import {
  adjustNpcTrustByName,
  executeNpcTrade,
  formatRoomNpcsForPrompt,
  getNpcsInRoom,
  healFollowerNpc,
  moveFollowersWithLeader,
  recruitOrDismissFollower,
  restockNpcsOverMinutes,
  seedWorldNpcs,
} from './npcs';
import { createInitialNeeds } from './physiology';
import { createInitialSkills, OCCUPATION_PRESETS } from './skills';
import { computeCoopRoomBonus, ensureWorldGraph } from './worldGraph';
import { createDefaultWorldSchema } from './worldSchema';

function makeActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  const gear = OCCUPATION_PRESETS.find((o) => o.id === 'ranger')!.starterGear();
  return {
    accountId: 'a1',
    peerId: 'p1',
    handle: 'pats',
    name: 'Pats',
    persona: 'Ranger',
    gender: 'male',
    occupation: 'ranger',
    currentNodeId: 'node-start',
    role: 'host',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    body: createHealthyBody(),
    needs: createInitialNeeds(),
    bodyTempC: 37.0,
    wallet: 60,
    skills: createInitialSkills('ranger'),
    inventory: gear.map((g) => g.name),
    gear,
    abilities: [],
    ...overrides,
  };
}

describe('Grounded Room-Bound NPCs, Traders, Followers & Economy (Phase S3)', () => {
  it('seeds room-bound traders, executes atomic buy/sell with finite stock & wallets, and restocks after 24h', () => {
    const schema = createDefaultWorldSchema();
    const map = ensureWorldGraph(
      buildProceduralCampaignMap({
        title: 'Quarantine Zone',
        setting: 'Coastal blackout.',
        location: 'Shuttered Pharmacy',
        sceneThreat: 'Stalkers',
        memoryNotes: '',
        schema,
      })
    );

    const npcs = seedWorldNpcs(
      {
        title: 'Quarantine Zone',
        setting: 'Coastal blackout.',
        location: 'Shuttered Pharmacy',
        sceneThreat: 'Stalkers',
        schema,
        clock: createInitialClock(8, 30),
      },
      map
    );
    expect(npcs.length).toBe(3);

    const startNpcs = getNpcsInRoom(npcs, 'node-start');
    expect(startNpcs).toHaveLength(1);
    const scout = startNpcs[0];
    const firstStock = scout.stock![0];

    const actor = makeActor({ wallet: 80 });
    const bought = executeNpcTrade({
      actor,
      npcs,
      npcId: scout.id,
      mode: 'buy',
      itemId: firstStock.item.id,
      currency: schema.currency,
      playerNodeId: 'node-start',
    });
    expect(bought.ok).toBe(true);
    expect(bought.actor.wallet!).toBe(80 - bought.price);
    expect(bought.actor.gear.length).toBe(actor.gear.length + 1);
    expect(bought.npcs.find((n) => n.id === scout.id)!.stock![0].qty).toBe(firstStock.qty - 1);

    // Selling an item back adds funds and boosts NPC trust
    const sellItem = bought.actor.gear.find((g) => g.kind === 'food')!;
    const sold = executeNpcTrade({
      actor: bought.actor,
      npcs: bought.npcs,
      npcId: scout.id,
      mode: 'sell',
      itemId: sellItem.id,
      currency: schema.currency,
      playerNodeId: 'node-start',
    });
    expect(sold.ok).toBe(true);
    expect(sold.actor.wallet!).toBeGreaterThan(bought.actor.wallet!);

    // 24h restock restores depleted stock qty
    const restocked = restockNpcsOverMinutes(bought.npcs, 510 + 1500)!;
    expect(restocked.find((n) => n.id === scout.id)!.stock![0].qty).toBe(firstStock.qty);

    // Prompt formatter only emits NPCs in the requested room
    expect(formatRoomNpcsForPrompt(npcs, 'node-start', schema.currency)).toHaveLength(1);
    expect(formatRoomNpcsForPrompt(npcs, 'node-boss', schema.currency)).toHaveLength(0);
  });

  it('recruits followers, moves them with leader, grants solo Co-Op +1 flanking, heals wounded followers, and handles natural-language trades + NPC_TRUST', () => {
    const schema = createDefaultWorldSchema();
    const map = ensureWorldGraph(
      buildProceduralCampaignMap({
        title: 'Bay Survival',
        setting: 'Foggy coast.',
        location: 'Ferry Terminal',
        sceneThreat: 'Looters',
        memoryNotes: '',
        schema,
      })
    );
    const npcs = seedWorldNpcs(
      {
        title: 'Bay Survival',
        setting: 'Foggy coast.',
        location: 'Ferry Terminal',
        sceneThreat: 'Looters',
        schema,
        clock: createInitialClock(9, 0),
      },
      map
    );
    const scout = getNpcsInRoom(npcs, 'node-start')[0];
    const actor = makeActor({ wallet: 50 });

    // Solo without follower: no co-op bonus
    expect(computeCoopRoomBonus({ a1: actor }, 'node-start', npcs).bonus).toBe(0);

    // Hire follower -> moves with leader & grants Co-Op +1!
    const hired = recruitOrDismissFollower({
      actor,
      npcs,
      npcId: scout.id,
      currency: schema.currency,
      playerNodeId: 'node-start',
    });
    expect(hired.ok).toBe(true);
    expect(computeCoopRoomBonus({ a1: hired.actor }, 'node-start', hired.npcs).bonus).toBe(1);

    const movedNpcs = moveFollowersWithLeader(hired.npcs, 'a1', 'node-1a')!;
    expect(movedNpcs.find((n) => n.id === scout.id)?.currentNodeId).toBe('node-1a');

    // Healing a wounded follower consumes bandage and boosts trust
    const woundedNpcs = movedNpcs.map((n) =>
      n.id === scout.id ? { ...n, health: 45, bleeding: true } : n
    );
    const healed = healFollowerNpc({
      actor: { ...hired.actor, currentNodeId: 'node-1a' },
      npcs: woundedNpcs,
      npcId: scout.id,
      playerNodeId: 'node-1a',
    });
    expect(healed.ok).toBe(true);
    expect(healed.npcs.find((n) => n.id === scout.id)?.bleeding).toBe(false);

    // Dropping trust below 0 dismisses follower cleanly
    const betrayed = adjustNpcTrustByName(healed.npcs, scout.name, -90, 'Abandoned in alley');
    const afterTrustDrop = adjustNpcTrustByName(betrayed, scout.name, -90, 'Second betrayal');
    expect(afterTrustDrop.find((n) => n.id === scout.id)?.followingAccountId).toBeNull();

    // Natural-language buy via intentCompiler
    const world: WorldConfig = {
      title: 'Bay Survival',
      setting: 'Foggy coast.',
      openingScene: 'Fog.',
      gmInstructions: 'Be grounded.',
      memoryNotes: '',
      gameMode: 'adventure',
      triggerMode: 'manual',
      turnTimerSec: 0,
      maxTurnChars: 350,
      roomLocked: false,
      location: 'Ferry Terminal',
      sceneThreat: 'Looters',
      schema,
      campaignMap: map,
      npcs,
    };
    const nlBuy = compileAndExecuteTextIntents({
      text: `I buy Trail Jerky from ${scout.name}`,
      kind: 'action',
      actor: makeActor({ wallet: 60 }),
      participants: { a1: makeActor({ wallet: 60 }) },
      world,
    });
    expect(nlBuy.mutated).toBe(true);
    expect(nlBuy.actor.gear.some((g) => g.name === 'Trail Jerky')).toBe(true);

    // DIRECTOR NPC_TRUST tag parsing & clamping
    const evo = extractGmSceneUpdate(
      `Samira nods with newfound respect.\n\nDIRECTOR:\nNPC_TRUST: Samira Cho | +85 | Saved her from ambush`
    );
    expect(evo.npcTrustUpdates).toEqual([
      { name: 'Samira Cho', delta: 30, note: 'Saved her from ambush' },
    ]);
  });
});
