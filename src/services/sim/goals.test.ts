import { describe, expect, it } from 'vitest';
import type { CampaignNpc, CharacterProfile, WorldConfig, WorldGoalDef } from '../../types/rpg';
import { extractGmSceneUpdate } from '../rpg/director';
import { createHealthyBody } from './body';
import { createInitialClock } from './clock';
import { applyRuleGoalActions, evaluateWorldGoals, formatActiveGoalsForPrompt, sanitizeGoalDef } from './goals';
import { createInitialNeeds } from './physiology';
import { buildExternalAiPromptKit, parseAndLintSchemaPaste } from './rules';
import { regenWorldGraphOverMinutes } from './worldGraph';
import { createDefaultWorldSchema } from './worldSchema';

function makeActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'p1',
    peerId: 'peer-1',
    handle: 'patz',
    name: 'Patz',
    persona: 'Survivor',
    role: 'host',
    color: '#38bdf8',
    stats: { body: 1, mind: 1, craft: 1 },
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    body: createHealthyBody(),
    needs: createInitialNeeds(),
    bodyTempC: 37,
    customMeters: { reputation: 85 },
    wallet: 120,
    fateTokens: 3,
    inventory: [],
    gear: [
      { id: 'g1', name: 'Antibiotics', kind: 'consumable', effect: 'heal', tags: ['medical'] },
      { id: 'g2', name: 'Antibiotics', kind: 'consumable', effect: 'heal', tags: ['medical'] },
    ],
    abilities: [],
    ...overrides,
  };
}

describe('Sandbox Goals & Contracts API', () => {
  it('evaluates destination, survive_days, npc_survive_days (including death failure), items, npc_has_item, defeat_target, npc_relation (intimate), flags, meters & currency', () => {
    const evelyn: CampaignNpc = {
      id: 'npc-evelyn',
      name: 'Dr. Evelyn Carter',
      role: 'Medic',
      stance: 'intimate',
      trust: 85,
      alive: true,
      pack: [{ id: 'med-1', name: 'Medical Kit', kind: 'consumable', effect: 'heal', tags: ['medical'] }],
    };
    const marcus: CampaignNpc = {
      id: 'npc-marcus',
      name: 'Deputy Marcus',
      role: 'Deputy',
      stance: 'allied',
      alive: false,
    };

    const goals: WorldGoalDef[] = [
      sanitizeGoalDef({
        id: 'g-dest',
        title: 'Reach Radio Tower',
        kind: 'main',
        conditions: [{ kind: 'reach_location', location: 'Radio Tower' }],
      })!,
      sanitizeGoalDef({
        id: 'g-days',
        title: 'Survive 7 Days',
        kind: 'main',
        conditions: [{ kind: 'survive_days', days: 7 }],
        rewards: { fateTokens: 1, setFlag: 'week_one_done' },
      })!,
      sanitizeGoalDef({
        id: 'g-npc-alive',
        title: 'Keep Evelyn Alive 5 Days',
        kind: 'side',
        conditions: [{ kind: 'npc_survive_days', npcName: 'Dr. Evelyn', days: 5 }],
      })!,
      sanitizeGoalDef({
        id: 'g-npc-dead',
        title: 'Protect Deputy Marcus',
        kind: 'side',
        conditions: [{ kind: 'npc_survive_days', npcName: 'Deputy Marcus', days: 5 }],
      })!,
      sanitizeGoalDef({
        id: 'g-items',
        title: 'Gather 2 Antibiotics',
        kind: 'side',
        conditions: [{ kind: 'collect_items', itemNameOrTag: 'Antibiotics', count: 2 }],
      })!,
      sanitizeGoalDef({
        id: 'g-npc-item',
        title: 'Supply Evelyn with Meds',
        kind: 'side',
        conditions: [{ kind: 'npc_has_item', npcName: 'Dr. Evelyn', itemNameOrTag: 'medical', count: 1 }],
        rewards: { money: 50 },
      })!,
      sanitizeGoalDef({
        id: 'g-kill',
        title: 'Eliminate 3 Raiders',
        kind: 'side',
        conditions: [{ kind: 'defeat_target', targetName: 'Raider', count: 3 }],
      })!,
      sanitizeGoalDef({
        id: 'g-romance',
        title: 'Intimate Bond with Evelyn',
        kind: 'personal',
        conditions: [{ kind: 'npc_relation', npcName: 'Dr. Evelyn', stance: 'intimate' }],
      })!,
      sanitizeGoalDef({
        id: 'g-meter-gold',
        title: 'Town Legend',
        kind: 'side',
        conditions: [
          { kind: 'reach_meter', meterId: 'reputation', op: '>=', value: 80 },
          { kind: 'reach_currency', amount: 100 },
        ],
      })!,
      sanitizeGoalDef({
        id: 'g-chained',
        title: 'Radio Broadcast Follow-Up',
        kind: 'main',
        requiresFlag: 'power_restored',
        conditions: [{ kind: 'has_flag', flag: 'signal_sent' }],
      })!,
    ];

    const world: Pick<WorldConfig, 'location' | 'campaignMap' | 'npcs' | 'worldFlags' | 'defeatedTargets'> = {
      location: 'Coastal Radio Tower',
      npcs: [evelyn, marcus],
      worldFlags: ['power_restored'],
      defeatedTargets: { 'roadside raider': 3 },
    };

    const res = evaluateWorldGoals({
      goals,
      world,
      participants: [makeActor()],
      clock: { ...createInitialClock(10, 0), day: 7 },
    });

    const byId = new Map(res.goals.map((g) => [g.id, g]));
    expect(byId.get('g_dest')?.status).toBe('completed');
    expect(byId.get('g_days')?.status).toBe('completed');
    expect(byId.get('g_npc_alive')?.status).toBe('completed');
    expect(byId.get('g_npc_dead')?.status).toBe('failed');
    expect(byId.get('g_items')?.status).toBe('completed');
    expect(byId.get('g_npc_item')?.status).toBe('completed');
    expect(byId.get('g_kill')?.status).toBe('completed');
    expect(byId.get('g_romance')?.status).toBe('completed');
    expect(byId.get('g_meter_gold')?.status).toBe('completed');
    // Chained goal unlocked from 'locked' -> 'active' because 'power_restored' is set!
    expect(byId.get('g_chained')?.status).toBe('active');
    expect(res.newlyUnlocked.map((g) => g.id)).toEqual(['g_chained']);
    expect(res.rewardMoneyDelta).toBe(50);
    expect(res.rewardFateTokensDelta).toBe(1);
    expect(res.addedFlags).toContain('week_one_done');

    const promptBlock = formatActiveGoalsForPrompt(res.goals);
    expect(promptBlock).toContain('ACTIVE GOALS:');
    expect(promptBlock).toContain('Radio Broadcast Follow-Up');
  });

  it('parses GM DIRECTOR GOAL_ADD, GOAL_FLAG, and intimate NPC_STATUS tags and includes Goals API in full AI prompt', () => {
    const prose = `Dr. Evelyn locks the clinic door behind you as rain batters the glass.
DIRECTOR:
NPC_STATUS: Dr. Evelyn | intimate | Shared a quiet night together
GOAL_FLAG: clinic_bond_formed
GOAL_ADD: Find Fuel for the Clinic | type=collect_items | target=fuel | count=2 | deadline=6`;

    const evo = extractGmSceneUpdate(prose);
    expect(evo.cleanedProse).not.toContain('GOAL_ADD');
    expect(evo.npcUpdates?.[0]).toMatchObject({ name: 'Dr. Evelyn', stance: 'intimate' });
    expect(evo.goalFlags).toEqual(['clinic_bond_formed']);
    expect(evo.goalAdds?.length).toBe(1);
    expect(evo.goalAdds?.[0].title).toBe('Find Fuel for the Clinic');
    expect(evo.goalAdds?.[0].deadlineDay).toBe(6);

    // Full Co-Designer prompt documents Goals API thoroughly
    const fullPrompt = buildExternalAiPromptKit({ scope: 'full', mode: 'guided', startFresh: true });
    expect(fullPrompt).toContain('GOALS API REFERENCE');
    expect(fullPrompt).toContain('npc_survive_days');
    expect(fullPrompt).toContain('npc_has_item');
    expect(fullPrompt).toContain('npc_relation');

    // Smart Paste imports schema.goals cleanly
    const pasted = parseAndLintSchemaPaste(
      JSON.stringify({
        title: 'Sandbox County',
        schema: {
          goals: [
            {
              title: 'Outlast the Siege',
              kind: 'main',
              conditions: [{ kind: 'survive_days', days: 10 }],
            },
          ],
        },
      }),
      createDefaultWorldSchema()
    );
    expect(pasted.ok).toBe(true);
    expect(pasted.schemaPatch.goals?.length).toBe(1);
    expect(pasted.schemaPatch.goals?.[0].title).toBe('Outlast the Siege');
  });

  it('evaluates explore_nodes, clear_nodes, rewardItemNames, Rule->Goal actions, and lootRegen spot replenishment', () => {
    const exploreGoal = sanitizeGoalDef({
      id: 'g-explore',
      title: 'Scout 2 Landmarks',
      kind: 'main',
      conditions: [{ kind: 'explore_nodes', count: 2 }],
      rewards: { itemName: 'Field Compass', money: 25 },
    })!;
    const lockedGoal = sanitizeGoalDef({
      id: 'g-secret',
      title: 'Hidden Vault',
      kind: 'side',
      status: 'locked',
      conditions: [{ kind: 'clear_nodes', count: 1 }],
    })!;

    const mapNodes = [
      {
        id: 'n1',
        layer: 0,
        lane: 0,
        nextNodeIds: ['n2'],
        kind: 'start' as const,
        title: 'Arrival Point',
        summary: 'Start',
        objectiveLabel: 'Scout',
        threatLabel: 'Quiet',
        entities: [],
        progressMax: 2,
        visited: true,
        cleared: true,
        renewable: false,
        scavengeResource: 40,
        scavengeMax: 75,
        spots: [
          {
            id: 'spot-1',
            name: 'Rummaged Crates',
            category: 'materials' as const,
            searched: true,
            pickedClean: true,
            vignette: 'Old stale vignette',
          },
        ],
      },
      {
        id: 'n2',
        layer: 1,
        lane: 0,
        nextNodeIds: [],
        kind: 'loot' as const,
        title: 'Old Depot',
        summary: 'Depot',
        objectiveLabel: 'Loot',
        threatLabel: 'Tense',
        entities: [],
        progressMax: 2,
        visited: true,
        cleared: false,
      },
    ];

    const worldStub = {
      location: 'Old Depot',
      campaignMap: {
        goalSummary: 'Scout and survive',
        activeNodeId: 'n2',
        nodes: mapNodes,
        source: 'procedural' as const,
      },
      npcs: [],
      worldFlags: [],
      defeatedTargets: {},
    };

    const evalRes = evaluateWorldGoals({
      goals: [exploreGoal, lockedGoal],
      world: worldStub,
      participants: [makeActor()],
      clock: createInitialClock(),
    });
    expect(evalRes.newlyCompleted.map((g) => g.id)).toContain('g_explore');
    expect(evalRes.rewardItemNames).toEqual(['Field Compass']);

    const ruleApplied = applyRuleGoalActions(evalRes.goals, [
      { kind: 'unlock_goal', goalId: 'g_secret' },
    ]);
    expect(ruleApplied.goals.find((g) => g.id === 'g_secret')?.status).toBe('active');

    // Loot regen in 'all_rooms' spends scavengeResource points to replenish searched spot with fresh plannedLoot
    const allRoomsSchema = createDefaultWorldSchema({
      geography: {
        ...createDefaultWorldSchema().geography,
        lootRegen: { mode: 'all_rooms', regenPerDay: 24, spotRespawnCost: 25, cooldownHours: 4 },
      },
    });
    const regened = regenWorldGraphOverMinutes(worldStub.campaignMap, 300, allRoomsSchema);
    const n1 = regened.nodes[0];
    expect(n1.spots?.[0].searched).toBe(false);
    expect(n1.spots?.[0].plannedLoot?.length).toBeGreaterThan(0);
    expect(n1.spots?.[0].vignette).toBeUndefined();
    expect(n1.scavengeResource).toBeLessThan(40);

    // Loot regen in 'none' keeps searched spot permanently empty
    const noneSchema = createDefaultWorldSchema({
      geography: {
        ...createDefaultWorldSchema().geography,
        lootRegen: { mode: 'none' },
      },
    });
    const noRegen = regenWorldGraphOverMinutes(worldStub.campaignMap, 1440, noneSchema);
    expect(noRegen.nodes[0].spots?.[0].searched).toBe(true);
  });
});
