import { describe, expect, it } from 'vitest';
import type { CampaignNpc, CharacterProfile, WorldConfig, WorldGoalDef } from '../../types/rpg';
import { extractGmSceneUpdate } from '../rpg/director';
import { createHealthyBody } from './body';
import { createInitialClock } from './clock';
import { evaluateWorldGoals, formatActiveGoalsForPrompt, sanitizeGoalDef } from './goals';
import { createInitialNeeds } from './physiology';
import { buildExternalAiPromptKit, parseAndLintSchemaPaste } from './rules';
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
});
