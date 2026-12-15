import { describe, expect, it } from 'vitest';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { createHealthyBody } from './body';
import { createInitialClock } from './clock';
import {
  applyEnemyTacticianDirective,
  enterCombat,
  resolveCombatTurn,
} from './combat';
import { buildDeterministicStuntPlan } from './combatAgent';
import { createInitialNeeds } from './physiology';
import { computeSkillCheckOdds, resolveSkillCheck, skillCheckToRollResult } from './skillCheck';
import { createDefaultWorldSchema } from './worldSchema';

function makeHero(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'p1',
    peerId: 'peer-1',
    handle: 'hero',
    name: 'Gideon',
    persona: 'Scout',
    role: 'host',
    color: '#38bdf8',
    stats: { body: 2, mind: 1, craft: 1 },
    primitives: { vitality: 2, speed: 2, charisma: 2, perception: 2 },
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
    inventory: ['Crowbar'],
    gear: [{ id: 'w1', name: 'Crowbar', kind: 'weapon', effect: 'damage', bonus: 2, equipped: true, tags: ['weapon', 'metal'] }],
    abilities: [],
    currentNodeId: 'n1',
    ...overrides,
  };
}

function makeBattleWorld(): WorldConfig {
  return {
    title: 'Test World',
    setting: 'Rain-soaked ruins',
    location: 'Old Warehouse',
    openingScene: 'Rain drums on the corrugated roof.',
    memoryNotes: '',
    triggerMode: 'manual',
    turnTimerSec: 0,
    maxTurnChars: 350,
    roomLocked: false,
    sceneThreat: 'Raiders',
    gmInstructions: '',
    gameMode: 'adventure',
    clock: createInitialClock(),
    weather: { kind: 'rain', baseTempC: 14, ambientTempC: 14, wind: 2, customLabel: 'Rain' },
    schema: createDefaultWorldSchema(),
    campaignMap: {
      goalSummary: 'Survive',
      activeNodeId: 'n1',
      source: 'procedural',
      nodes: [
        {
          id: 'n1',
          layer: 0,
          lane: 0,
          nextNodeIds: [],
          kind: 'monster',
          title: 'Old Warehouse',
          summary: 'Crates and puddles',
          objectiveLabel: 'Clear',
          threatLabel: 'Raider',
          entities: [],
          progressMax: 2,
          visited: true,
          cleared: false,
          spots: [
            { id: 'sp1', name: 'Stacked Supply Crates', category: 'materials', searched: false },
          ],
          features: [
            { id: 'ft1', name: 'A Semi-Open Hatch', kind: 'door', inspected: false, revealsExitTo: 'n2' },
          ],
          enemies: [
            {
              id: 'en1',
              name: 'Scrap Raider',
              threatLevel: 1,
              vitality: 5,
              maxVitality: 5,
              defeated: false,
            },
          ],
        },
      ],
    },
  };
}

describe('Unified RPG Skill Checks & Agentic Tactical Combat', () => {
  it('computes transparent % RPG odds and resolves clean 4-band outcomes', () => {
    const hero = makeHero();
    const baseOdds = computeSkillCheckOdds({ actor: hero, skillId: 'combat', difficulty: 'normal' });
    const comboOdds = computeSkillCheckOdds({
      actor: hero,
      skillId: 'combat',
      difficulty: 'normal',
      extraMods: [{ label: 'Follow-Up Combo', delta: 18 }],
    });
    expect(comboOdds.chance).toBeGreaterThan(baseOdds.chance);
    expect(baseOdds.breakdown.length).toBeGreaterThanOrEqual(2);

    const check = resolveSkillCheck({
      actor: hero,
      skillId: 'combat',
      difficulty: 'normal',
      rng: () => 0.01,
    });
    expect(check.band).toBe('crit');
    expect(check.xpGained).toBeGreaterThan(10);
  });

  it('derives real room props, opens Follow-Up Combos, breaks morale via Parley, and executes Agentic Stunts + Barks', () => {
    const hero = makeHero();
    const entered = enterCombat(makeBattleWorld(), 'n1', 'player');
    expect(entered.entered).toBe(true);
    expect(entered.world.combat?.props?.length).toBeGreaterThanOrEqual(2);
    expect(entered.world.combat?.terrainTags).toContain('slick_ground');

    // 1. Topple real room prop -> staggers enemy & opens Follow-Up Combo window
    const toppleProp = entered.world.combat!.props!.find((p) => p.effectKind === 'topple')!;
    const hitRoll = skillCheckToRollResult(
      resolveSkillCheck({ actor: hero, skillId: 'perception', rng: () => 0.15 }),
      'perception'
    );
    const afterProp = resolveCombatTurn({
      world: entered.world,
      actor: hero,
      actionKind: 'prop',
      propId: toppleProp.id,
      roll: hitRoll,
    });
    expect(afterProp.world.combat?.comboWindowTargetId).toBe('en1');
    expect(afterProp.world.combat?.props?.find((p) => p.id === toppleProp.id)?.used).toBe(true);

    // 2. Apply Tier-2 Enemy Tactician directive (bark + adapted intent)
    const withBark = applyEnemyTacticianDirective(afterProp.world, {
      enemyId: 'en1',
      nextIntentKind: 'quick',
      nextIntentLabel: 'Desperate Slash',
      bark: '"Watch the crates!"',
    });
    const leadAfterBark = withBark.campaignMap!.nodes[0].enemies![0];
    expect(leadAfterBark.lastBark).toBe('"Watch the crates!"');
    expect(leadAfterBark.intent?.label).toBe('Desperate Slash');

    // 3. Execute Agentic Stunt (blind with dust)
    const stuntPlan = buildDeterministicStuntPlan(
      'throw dust in their eyes',
      withBark.combat!,
      afterProp.actor,
      withBark.campaignMap!.nodes[0].enemies!
    );
    const afterStunt = resolveCombatTurn({
      world: withBark,
      actor: afterProp.actor,
      actionKind: 'stunt',
      stuntPlan,
      roll: hitRoll,
    });
    expect(afterStunt.world.combat?.terrainTags).toContain('smoke_cover');

    // 4. Parley breaks low morale -> peaceful surrender victory!
    const lowMoraleWorld: WorldConfig = {
      ...afterStunt.world,
      campaignMap: {
        ...afterStunt.world.campaignMap!,
        nodes: afterStunt.world.campaignMap!.nodes.map((n) => ({
          ...n,
          enemies: (n.enemies ?? []).map((e) => ({ ...e, morale: 20 })),
        })),
      },
    };
    const afterParley = resolveCombatTurn({
      world: lowMoraleWorld,
      actor: afterStunt.actor,
      actionKind: 'parley',
      roll: hitRoll,
    });
    expect(afterParley.victory).toBe(true);
    expect(afterParley.world.combat).toBeNull();
  });
});
