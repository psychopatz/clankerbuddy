import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_DECISION_SETTINGS } from '../../data/presets';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { clearDecisionExchanges, getDecisionExchanges } from '../debug/debugMode';
import { createInitialSceneState, resolveTurnConsequences } from '../rpg/director';
import { buildWorldRuleset, createStarterLoadout } from '../rpg/ruleset';
import { inferDefaultMissConsequence, judgePreRollAction } from './client';

function makeWorld(): WorldConfig {
  const ruleset = buildWorldRuleset('survival');
  const w: WorldConfig = {
    title: 'Quarantine Zone',
    location: 'Shuttered Pharmacy',
    sceneThreat: 'Three shamblers outside the glass',
    setting: 'Outbreak survival town.',
    openingScene: 'Glass rattles.',
    gmInstructions: 'Narrate.',
    memoryNotes: '- Reach St. Jude Hospital',
    gameMode: 'round_robin',
    triggerMode: 'all_acted',
    turnTimerSec: 90,
    maxTurnChars: 350,
    roomLocked: false,
    dicePreset: '2d6',
    ruleset,
  };
  w.scene = createInitialSceneState(w);
  return w;
}

function makePlayer(world: WorldConfig): CharacterProfile {
  const loadout = createStarterLoadout(world.ruleset!, 'scout', 0);
  return {
    accountId: 'p1',
    peerId: 'peer1',
    handle: 'patz',
    name: 'Patrick',
    persona: 'Scout',
    role: 'host',
    color: '#38bdf8',
    hp: 6,
    maxHp: 6,
    energy: 4,
    maxEnergy: 4,
    condition: 'Healthy',
    inventory: loadout.gear.map((g) => g.name),
    gear: loadout.gear,
    abilities: loadout.abilities,
  };
}

describe('Unified DecisionEngine & D&D Context-Aware Consequences', () => {
  beforeEach(() => {
    clearDecisionExchanges();
  });

  it('maps check categories to logical D&D miss consequences (no blind HP damage on stealth/social/tech)', () => {
    expect(inferDefaultMissConsequence('Combat', 'I swing my crowbar at the shambler')).toBe('hp_damage');
    expect(inferDefaultMissConsequence('Stealth', 'I sneak past the hallway')).toBe('threat_spike');
    expect(inferDefaultMissConsequence('Social Risk', 'I bluff the guard at the gate')).toBe(
      'social_fallout'
    );
    expect(inferDefaultMissConsequence('Arcane', 'I cast a ward over the door')).toBe(
      'resource_drain'
    );
    expect(inferDefaultMissConsequence('Athletics', 'I climb the fire escape')).toBe(
      'condition_only'
    );
  });

  it('applies 0 HP damage on failed stealth/social checks while keeping combat misses lethal', () => {
    const world = makeWorld();
    const player = makePlayer(world);

    const stealthMiss = resolveTurnConsequences({
      actor: player,
      targetActor: null,
      world,
      actionContent: 'I sneak quietly past the glass storefront',
      roll: { dice: [1, 2], total: 3, band: 'miss', label: 'Miss', category: 'Stealth' },
      missConsequence: 'threat_spike',
      inspection: { status: 'ok', warning: null, linkedItem: null, linkedAbility: null, rollModifier: 0 },
    });
    expect(stealthMiss.updatedActor.hp).toBe(6); // ZERO blind HP damage!
    expect(stealthMiss.updatedActor.condition).toBe('Exposed');
    expect(stealthMiss.updatedScene.threatProgress).toBe(2);

    const socialMiss = resolveTurnConsequences({
      actor: player,
      targetActor: null,
      world,
      actionContent: 'I persuade the nervous survivor to unlock the gate',
      roll: { dice: [2, 2], total: 4, band: 'miss', label: 'Miss', category: 'Social Risk' },
      missConsequence: 'social_fallout',
      inspection: { status: 'ok', warning: null, linkedItem: null, linkedAbility: null, rollModifier: 0 },
    });
    expect(socialMiss.updatedActor.hp).toBe(6);
    expect(socialMiss.updatedScene.threatProgress).toBe(1);

    const combatMiss = resolveTurnConsequences({
      actor: player,
      targetActor: null,
      world,
      actionContent: 'I strike the shambler with my crowbar',
      roll: { dice: [1, 1], total: 2, band: 'miss', label: 'Miss', category: 'Combat' },
      missConsequence: 'hp_damage',
      inspection: { status: 'ok', warning: null, linkedItem: null, linkedAbility: null, rollModifier: 0 },
    });
    expect(combatMiss.updatedActor.hp).toBe(5);
  });

  it('judges pre-roll difficulty & logs full DebugDecisionExchange payloads', async () => {
    const world = makeWorld();
    const player = makePlayer(world);

    const res = await judgePreRollAction({
      world,
      player,
      kind: 'action',
      content: 'I sneak quietly along the shadowed wall',
      settings: { ...DEFAULT_DECISION_SETTINGS, provider: 'heuristic' },
    });

    expect(res.requiresRoll).toBe(true);
    expect(res.category).toBe('Stealth');
    expect(res.missConsequence).toBe('threat_spike');
    expect(res.diceId).toBe('2d6');

    const logs = getDecisionExchanges();
    expect(logs).toHaveLength(1);
    expect(logs[0].stage).toBe('pre_roll');
    expect(logs[0].verdict).toMatchObject({ missConsequence: 'threat_spike', diceId: '2d6' });
  });
});
