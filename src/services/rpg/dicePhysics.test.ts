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

  it('applies character Primitives, Traits, Gear, Condition, and Precision Toss into roll totals', () => {
    const fantasy = buildWorldRuleset('fantasy');
    const mods = computeCharacterRollModifiers({
      player: {
        primitives: { vitality: 5, speed: 1, charisma: 1, perception: 1 },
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

    // +2 VIT + 1 Iron Grip + 1 Circle Spot = +4 correctiveness pulls raw 6 cleanly to Called 9 (clamped, no overshoot!)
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
    expect(evaluated.total).toBe(9);
    expect(evaluated.proximityDistance).toBe(0);
    expect(evaluated.band).toBe('hit');
    expect(evaluated.precisionBonus).toBe(true);
  });

  it('uses proximity guessing with Circle Spot ±1 correction and Exact + Circle = Legit Critical', () => {
    // Exact guess (10) AND inside Circle Spot = Legit Critical!
    const legitCrit = evaluateDiceOutcome({
      dice: [5, 5],
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 10,
      precisionBonus: true,
    });
    expect(legitCrit).toMatchObject({
      rawTotal: 10,
      total: 10,
      proximityDistance: 0,
      band: 'crit',
      callMatch: 'exact',
      calledNumber: 10,
    });

    // Off by +1 (11 vs 10) + Circle Spot -> deducts 1 -> 10 = Strong Hit!
    const circleMinusOne = evaluateDiceOutcome({
      dice: [5, 6],
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 10,
      precisionBonus: true,
    });
    expect(circleMinusOne).toMatchObject({
      rawTotal: 11,
      total: 10,
      proximityDistance: 0,
      band: 'hit',
      calledNumber: 10,
    });

    // Off by -1 (9 vs 10) + Circle Spot -> adds 1 -> 10 = Strong Hit!
    const circlePlusOne = evaluateDiceOutcome({
      dice: [4, 5],
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 10,
      precisionBonus: true,
    });
    expect(circlePlusOne).toMatchObject({
      rawTotal: 9,
      total: 10,
      proximityDistance: 0,
      band: 'hit',
      calledNumber: 10,
    });

    // Far away (rolled 3 vs called 10 on 2d6) = Miss!
    const farMiss = evaluateDiceOutcome({
      dice: [1, 2],
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 10,
    });
    expect(farMiss.proximityDistance).toBe(7);
    expect(farMiss.band).toBe('miss');

    // Exact guess outside Circle Spot = Strong Hit (not Crit)
    const exactNoCircle = rollDiceWithCall({
      diceId: '4d6',
      category: 'Combat',
      calledNumber: 24,
      rng: () => 0.99,
    });
    expect(exactNoCircle.dice).toEqual([6, 6, 6, 6]);
    expect(exactNoCircle.total).toBe(24);
    expect(exactNoCircle.band).toBe('hit');
    expect(exactNoCircle.callMatch).toBe('exact');
  });
});
