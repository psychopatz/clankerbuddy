import { describe, expect, it } from 'vitest';
import type { CharacterProfile, WorldConfig } from '../../types/rpg';
import { evaluateDiceOutcome } from '../rpg/mechanics';
import { ensureBodyState } from './body';
import { tickCharacterSimulation } from './clock';
import { collectWorldTransitionToasts, evaluateWorldMicroEvent } from './eventDirector';
import { createInitialNeeds } from './physiology';
import { buildExternalAiPromptKit } from './rules';
import { createInitialSkills } from './skills';
import { createDefaultWorldSchema, resolveTerminalLabels } from './worldSchema';

function makeActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'a1',
    peerId: 'p1',
    role: 'host',
    handle: 'patz',
    name: 'Patz',
    color: '#f59e0b',
    persona: 'Survivor',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    body: ensureBodyState(undefined),
    needs: createInitialNeeds(),
    bodyTempC: 37,
    inventory: [],
    gear: [],
    abilities: [],
    skills: createInitialSkills('ranger'),
    ...overrides,
  };
}

describe('Unification Parts A-F: HP Primitive, Guided AI Kit, Event Director, Toasts & Balanced Dice', () => {
  it('locks Overall Health (HP) as non-overridable base primitive and drains HP from empty drain_hp modules', () => {
    const schema = createDefaultWorldSchema({
      uiTheme: { primaryBarLabel: 'Should Be Ignored' },
      meters: [
        {
          id: 'oxygen',
          label: 'Oxygen',
          description: 'Air supply',
          colorHex: '#38bdf8',
          min: 0,
          max: 100,
          initial: 0,
          polarity: 'higher_good',
          driftPerHour: -10,
          thresholds: [{ at: 25, label: 'Low Air', rollMod: -1 }],
          onZero: 'drain_hp',
          hpDrainPerHour: 20,
        },
      ],
    });

    expect(resolveTerminalLabels(schema).primaryBarLabel).toBe('Overall Health');

    const actor = makeActor({ customMeters: { oxygen: 0 } });
    const ticked = tickCharacterSimulation({
      profile: actor,
      minutes: 30,
      thermal: {
        ambientTempC: 18,
        weather: 'clear',
        wind: 10,
        indoor: true,
        activity: 'idle',
      },
      schema,
    });

    // Empty oxygen drains HP buffer (~10 HP over 30m at 20/hr) instead of instant-killing at 100 HP!
    expect(ticked.profile.hp).toBeLessThan(100);
    expect(ticked.profile.hp).toBeGreaterThan(70);
    expect(ticked.profile.body?.deceased).toBe(false);
    expect(ticked.events.some((e) => e.includes('HP Buffer Draining'))).toBe(true);
  });

  it('builds a Guided Co-Designer External AI Prompt Kit that interviews the user before JSON', () => {
    const guided = buildExternalAiPromptKit({ scope: 'full', mode: 'guided', worldTitle: 'Test' });
    expect(guided).toContain('DO NOT output JSON on your first reply');
    expect(guided).toContain('drain_hp');
    expect(guided).toContain('strictly ONE question per turn');

    const instant = buildExternalAiPromptKit({ scope: 'full', mode: 'instant', worldTitle: 'Test' });
    expect(instant).toContain('ONLY the JSON block');
  });

  it('fires weather shift, nightfall, encounter, and module threshold toasts cleanly', () => {
    const schema = createDefaultWorldSchema({
      meters: [
        {
          id: 'light',
          label: 'Lantern Fuel',
          description: 'Light',
          colorHex: '#fbbf24',
          min: 0,
          max: 100,
          initial: 60,
          polarity: 'higher_good',
          driftPerHour: -5,
          thresholds: [{ at: 25, label: 'Dim Flicker', rollMod: -1 }],
          onZero: 'drain_hp',
        },
      ],
    });
    const prevWorld: WorldConfig = {
      title: 'Outpost',
      setting: 'Snow',
      openingScene: 'Cold',
      gmInstructions: '',
      memoryNotes: '',
      gameMode: 'round_robin',
      triggerMode: 'manual',
      turnTimerSec: 0,
      maxTurnChars: 350,
      roomLocked: false,
      location: 'Depot',
      sceneThreat: 'Cold',
      schema,
      clock: { day: 1, hour: 18, minute: 45, totalMinutes: 1125 },
      weather: { kind: 'overcast', baseTempC: -5, ambientTempC: -5, wind: 20 },
      combat: null,
    };
    const nextWorld: WorldConfig = {
      ...prevWorld,
      clock: { day: 1, hour: 20, minute: 15, totalMinutes: 1215 },
      weather: { kind: 'storm', baseTempC: -18, ambientTempC: -18, wind: 75 },
      combat: {
        active: true,
        nodeId: 'node-1a',
        round: 1,
        enemyIds: ['e1'],
        guardingAccountIds: [],
        momentumByAccount: {},
        startedAt: Date.now(),
      },
    };

    const toasts = collectWorldTransitionToasts({
      prevWorld,
      nextWorld,
      prevActor: makeActor({ customMeters: { light: 40 } }),
      nextActor: makeActor({ customMeters: { light: 20 } }),
    });
    expect(toasts.length).toBe(3); // Capped cleanly at 3 per transition
    expect(toasts.some((t) => t.title.includes('Weather Shifted'))).toBe(true);
    expect(toasts.some((t) => t.title.includes('Night'))).toBe(true);
    expect(toasts.some((t) => t.title.includes('Encounter'))).toBe(true);

    // Deterministic World Micro-Event mutates active custom module
    const micro = evaluateWorldMicroEvent({
      world: nextWorld,
      actor: makeActor({ customMeters: { light: 60 } }),
      node: null,
      rollBand: 'miss',
      turnsInRoom: 2,
    });
    expect(micro.triggered).toBe(true);
    expect(micro.actor.customMeters?.light).toBe(50);
  });

  it('evaluates proximity guessing: Exact + Circle = Crit, Exact outside Circle = Hit, Far = Miss', () => {
    // Calling 7 and rolling 7 outside Circle -> Strong Hit (not a free Crit!)
    const midCall = evaluateDiceOutcome({ dice: [3, 4], diceId: '2d6', calledNumber: 7 });
    expect(midCall.callMatch).toBe('exact');
    expect(midCall.total).toBe(7);
    expect(midCall.band).toBe('hit');

    // Calling 10 and rolling 10 INSIDE Circle Spot -> genuine Critical Bullseye!
    const boldCall = evaluateDiceOutcome({
      dice: [5, 5],
      diceId: '2d6',
      calledNumber: 10,
      precisionBonus: true,
    });
    expect(boldCall.callMatch).toBe('exact');
    expect(boldCall.total).toBe(10);
    expect(boldCall.band).toBe('crit');

    // Calling 10 and rolling 2 (far away) -> Miss!
    const farMiss = evaluateDiceOutcome({ dice: [1, 1], diceId: '2d6', calledNumber: 10 });
    expect(farMiss.proximityDistance).toBe(8);
    expect(farMiss.band).toBe('miss');
  });
});
