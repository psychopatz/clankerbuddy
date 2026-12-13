import { describe, expect, it } from 'vitest';
import {
  createDiceSimulation,
  createSweetSpot,
  getTopD6Face,
  simulateDiceToRest,
  stepDiceSimulation,
} from './dicePhysics';
import { computeCharacterRollModifiers, evaluateDiceOutcome, rollDiceWithCall } from './mechanics';
import { buildWorldRuleset } from './ruleset';

describe('3D dice physics, player throw influence & modifiers', () => {
  it('replays identical deterministic 3D trajectories and settles cleanly onto natural faces', () => {
    const vector = { startX: 0.2, startY: 0.72, vx: 1.8, vy: -1.2, spin: 18 };
    const simA = createDiceSimulation({
      width: 640,
      height: 360,
      sides: 6,
      diceCount: 3,
      seed: 987654321,
      throwVector: vector,
    });
    const simB = createDiceSimulation({
      width: 640,
      height: 360,
      sides: 6,
      diceCount: 3,
      seed: 987654321,
      throwVector: vector,
    });

    for (let step = 0; step < 240 && !simA.settled; step += 1) {
      stepDiceSimulation(simA, 1 / 60, 987654321);
      stepDiceSimulation(simB, 1 / 60, 987654321);
    }

    expect(simA.settled).toBe(true);
    expect(simB.settled).toBe(true);
    expect(simA.dice).toHaveLength(3);
    expect(simA.dice.map((d) => d.displayFace)).toEqual(simB.dice.map((d) => d.displayFace));
    expect(simA.dice[0].x).toBeCloseTo(simB.dice[0].x, 5);
    expect(simA.dice[1].y).toBeCloseTo(simB.dice[1].y, 5);
    for (const d of simA.dice) {
      expect(d.displayFace).toBeGreaterThanOrEqual(1);
      expect(d.displayFace).toBeLessThanOrEqual(6);
      expect(getTopD6Face(d.rx, d.ry, d.rz)).toBe(d.displayFace);
    }
  });

  it('randomizes Sweet-Spot coordinates across all quadrants while avoiding the throw origin', () => {
    const spots = Array.from({ length: 24 }, (_, i) => createSweetSpot(1000 + i * 7919));
    const xs = spots.map((s) => s.x);
    const ys = spots.map((s) => s.y);
    expect(Math.min(...xs)).toBeLessThan(0.35);
    expect(Math.max(...xs)).toBeGreaterThan(0.65);
    expect(Math.min(...ys)).toBeLessThan(0.35);
    expect(Math.max(...ys)).toBeGreaterThan(0.65);
    for (const s of spots) {
      expect(Math.hypot(s.x - 0.24, s.y - 0.56)).toBeGreaterThanOrEqual(0.23);
    }
  });

  it('genuinely reflects player throw vector changes in natural physics landing outcomes', () => {
    const seed = 424242;
    const sweet = createSweetSpot(seed);
    const softThrow = simulateDiceToRest({
      sides: 6,
      diceCount: 2,
      seed,
      sweetSpot: sweet,
      throwVector: { startX: 0.18, startY: 0.65, vx: 0.9, vy: -0.4, spin: 8 },
    });
    const hardThrow = simulateDiceToRest({
      sides: 6,
      diceCount: 2,
      seed,
      sweetSpot: sweet,
      throwVector: { startX: 0.18, startY: 0.65, vx: 2.6, vy: -1.9, spin: 26 },
    });

    expect(softThrow.faces).toHaveLength(2);
    expect(hardThrow.faces).toHaveLength(2);
    expect(hardThrow.totalBounces).toBeGreaterThan(softThrow.totalBounces);
  });

  it('applies character Stats, Traits, Gear, Condition, and Precision Toss into roll totals', () => {
    const fantasy = buildWorldRuleset('fantasy');
    const mods = computeCharacterRollModifiers({
      player: {
        stats: { body: 2, mind: 1, craft: 0 },
        traits: [
          {
            id: 't1',
            name: 'Iron Grip',
            kind: 'strength',
            description: 'Steady in melee combat.',
            tags: ['combat', 'sword'],
          },
          {
            id: 't2',
            name: 'Bad Knee',
            kind: 'flaw',
            description: 'Struggles when climbing.',
            tags: ['climb'],
          },
        ],
        condition: 'Healthy',
      },
      ruleset: fantasy,
      category: 'Combat',
      actionText: 'I strike with my sword',
      precisionBonus: true,
    });

    // +2 Might + 1 Iron Grip + 1 Precision Toss = +4
    const evaluated = evaluateDiceOutcome({
      dice: [3, 3],
      diceId: '2d6',
      category: 'Combat',
      calledNumber: 9,
      modifiers: mods,
      precisionBonus: true,
    });
    expect(evaluated.rawTotal).toBe(6);
    expect(evaluated.modifierTotal).toBe(4);
    expect(evaluated.total).toBe(10);
    expect(evaluated.band).toBe('hit');
    expect(evaluated.precisionBonus).toBe(true);
  });

  it('grants +2 Exact Call and +1 Close Call bonuses without turning snake eyes into a free Crit', () => {
    const snakeEyes = rollDiceWithCall({
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 2,
      rng: () => 0.0,
    });
    expect(snakeEyes).toMatchObject({
      rawTotal: 2,
      total: 4,
      band: 'miss',
      callMatch: 'exact',
      calledNumber: 2,
    });

    const boldExact = rollDiceWithCall({
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 10,
      rng: () => 0.82, // rolls 5+5 = 10 -> +2 Exact Call = 12 Crit!
    });
    expect(boldExact).toMatchObject({
      rawTotal: 10,
      total: 12,
      band: 'crit',
      callMatch: 'exact',
      calledNumber: 10,
    });

    const close = rollDiceWithCall({
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 7,
      rng: () => 0.45, // rolls 3+3 = 6 -> +1 Close Call = 7 Mixed!
    });
    expect(close).toMatchObject({
      rawTotal: 6,
      total: 7,
      band: 'mixed',
      callMatch: 'close',
      calledNumber: 7,
    });

    const brutal4d6 = rollDiceWithCall({
      diceId: '4d6',
      category: 'Combat',
      calledNumber: 24,
      rng: () => 0.99,
    });
    expect(brutal4d6.dice).toEqual([6, 6, 6, 6]);
    expect(brutal4d6.total).toBe(26);
    expect(brutal4d6.band).toBe('crit');
    expect(brutal4d6.callMatch).toBe('exact');
  });
});
