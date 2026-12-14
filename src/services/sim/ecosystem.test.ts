import { describe, expect, it } from 'vitest';
import type { CampaignMap, CampaignNpc, CharacterProfile, WorldJobDef, WorldRecurringBillDef } from '../../types/rpg';
import { createHealthyBody } from './body';
import { createInitialClock } from './clock';
import {
  formatRoomPopulationHint,
  giveGiftToNpc,
  processRecurringBills,
  tickNpcSchedules,
  workJobShift,
} from './ecosystem';
import { evaluateWorldGoals, sanitizeGoalDef } from './goals';
import { createInitialNeeds } from './physiology';

function makePlayer(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'p1',
    peerId: 'peer-1',
    handle: 'patz',
    name: 'Patz',
    persona: 'Barista',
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
    wallet: 50,
    fateTokens: 3,
    inventory: [],
    gear: [
      { id: 'gift-1', name: 'Artisan Coffee', kind: 'consumable', effect: 'utility', tags: ['coffee'] },
      { id: 'gift-2', name: 'Wedding Ring', kind: 'tool', effect: 'utility', tags: ['ring'] },
    ],
    abilities: [],
    ...overrides,
  };
}

describe('Living Ecosystem Simulation (Schedules, Gifts/Marriage, Jobs & Rent)', () => {
  it('moves Veronica across town by daily schedule, handles loved gifts & marriage proposal, works shifts, pays rent, and completes a personal Marry Veronica goal', () => {
    const map: CampaignMap = {
      source: 'procedural',
      activeNodeId: 'n-home',
      goalSummary: 'Build a life in town',
      sectorNumber: 1,
      completed: false,
      nodes: [
        {
          id: 'n-home',
          layer: 0,
          lane: 0,
          nextNodeIds: ['n-bakery'],
          kind: 'camp',
          title: 'Oak Street Apartment',
          summary: 'Your rented flat',
          objectiveLabel: '',
          threatLabel: '',
          entities: [],
          progressMax: 2,
          visited: true,
          cleared: true,
        },
        {
          id: 'n-bakery',
          layer: 1,
          lane: 0,
          nextNodeIds: [],
          kind: 'camp',
          title: 'Sunlit Bakery',
          summary: 'Neighborhood bakery and café',
          objectiveLabel: '',
          threatLabel: '',
          entities: [],
          progressMax: 2,
          visited: true,
          cleared: true,
        },
      ],
    };

    const veronica: CampaignNpc = {
      id: 'npc-veronica',
      name: 'Veronica',
      role: 'Baker',
      stance: 'neutral',
      trust: 60,
      alive: true,
      homeNodeId: 'n-home',
      currentNodeId: 'n-home',
      likes: ['coffee', 'flowers'],
      dislikes: ['trash'],
      schedule: [
        { startHour: 8, endHour: 17, locationHint: 'Bakery', activity: 'Working the pastry counter' },
        { startHour: 17, endHour: 24, locationHint: 'Apartment', activity: 'Relaxing at home' },
      ],
    };

    // 1. At 10:00, Veronica moves to Sunlit Bakery; at 20:00 she returns to Oak Street Apartment
    const morning = tickNpcSchedules([veronica], map, 10);
    expect(morning.npcs[0].currentNodeId).toBe('n-bakery');
    expect(morning.npcs[0].note).toBe('Working the pastry counter');
    expect(formatRoomPopulationHint(map.nodes[1], 10)).toContain('Active daytime hours');

    const evening = tickNpcSchedules(morning.npcs, map, 20);
    expect(evening.npcs[0].currentNodeId).toBe('n-home');

    // 2. Work a café shift to earn rent money
    const job: WorldJobDef = {
      id: 'barista',
      title: 'Café Shift',
      payPerShift: 180,
      hoursSpent: 4,
      fatigueCost: 20,
    };
    const shift = workJobShift({
      actor: makePlayer(),
      job,
      clock: createInitialClock(9, 0),
    });
    expect(shift.updatedActor.wallet).toBe(230);
    expect(shift.updatedClock.hour).toBe(13);

    // 3. Pay Day 8 Apartment Rent (200G) automatically
    const rentBill: WorldRecurringBillDef = {
      id: 'rent',
      label: 'Apartment Rent',
      amount: 200,
      everyNDays: 7,
      lastPaidDay: 1,
      onUnpaidFlag: 'rent_overdue',
    };
    const billsRes = processRecurringBills({
      bills: [rentBill],
      participants: [shift.updatedActor],
      day: 8,
    });
    expect(billsRes.participants[0].wallet).toBe(30);
    expect(billsRes.addedFlags).toEqual([]);
    expect(billsRes.bills[0].lastPaidDay).toBe(8);

    // 4. Give Veronica loved coffee (+18 trust -> 78), then propose with Wedding Ring -> Married!
    const gift1 = giveGiftToNpc({
      actor: billsRes.participants[0],
      npc: evening.npcs[0],
      itemId: 'gift-1',
    });
    expect(gift1.ok).toBe(true);
    expect(gift1.reaction).toBe('loved');
    expect(gift1.updatedNpc.trust).toBe(78);

    const gift2 = giveGiftToNpc({
      actor: gift1.updatedActor,
      npc: gift1.updatedNpc,
      itemId: 'gift-2',
    });
    expect(gift2.ok).toBe(true);
    expect(gift2.reaction).toBe('proposal');
    expect(gift2.updatedNpc.relationshipStage).toBe('married');
    expect(gift2.updatedNpc.stance).toBe('intimate');

    // 5. Personal goal "Marry Veronica" completes deterministically!
    const marryGoal = sanitizeGoalDef({
      id: 'marry_veronica',
      title: 'Marry Veronica',
      kind: 'personal',
      scope: 'personal',
      ownerAccountId: 'p1',
      conditions: [{ kind: 'npc_relation', npcName: 'Veronica', stage: 'married' }],
    })!;
    const evalRes = evaluateWorldGoals({
      goals: [marryGoal],
      world: { location: 'Oak Street Apartment', npcs: [gift2.updatedNpc], worldFlags: [] },
      participants: [gift2.updatedActor],
      clock: { ...shift.updatedClock, day: 8 },
    });
    expect(evalRes.goals[0].status).toBe('completed');
  });
});
