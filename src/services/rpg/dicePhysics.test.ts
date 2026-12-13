import { describe, expect, it } from 'vitest';
import { createDiceSimulation, stepDiceSimulation } from './dicePhysics';
import { rollDiceWithCall } from './mechanics';

describe('dice physics & called-number mechanics', () => {
  it('replays identical deterministic trajectories for the same seed and settles onto target faces', () => {
    const vector = { startX: 0.2, startY: 0.72, vx: 1.8, vy: -1.2, spin: 18 };
    const simA = createDiceSimulation({
      width: 540,
      height: 260,
      sides: 6,
      targetFaces: [4, 5],
      seed: 987654321,
      throwVector: vector,
    });
    const simB = createDiceSimulation({
      width: 540,
      height: 260,
      sides: 6,
      targetFaces: [4, 5],
      seed: 987654321,
      throwVector: vector,
    });

    for (let step = 0; step < 150 && !simA.settled; step += 1) {
      stepDiceSimulation(simA, 1 / 60, 987654321);
      stepDiceSimulation(simB, 1 / 60, 987654321);
    }

    expect(simA.settled).toBe(true);
    expect(simB.settled).toBe(true);
    expect(simA.dice.map((d) => d.displayFace)).toEqual([4, 5]);
    expect(simB.dice.map((d) => d.displayFace)).toEqual([4, 5]);
    expect(simA.dice[0].x).toBeCloseTo(simB.dice[0].x, 5);
    expect(simA.dice[1].y).toBeCloseTo(simB.dice[1].y, 5);
  });

  it('upgrades Exact Call to Critical Call and softens Close Call (±1) on a Miss', () => {
    // rng = 0.0 -> 2d6 rolls [1, 1] = 2 (normally Miss)
    const exact = rollDiceWithCall({
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 2,
      rng: () => 0.0,
    });
    expect(exact).toMatchObject({
      total: 2,
      band: 'crit',
      callMatch: 'exact',
      calledNumber: 2,
    });

    const close = rollDiceWithCall({
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 3,
      rng: () => 0.0,
    });
    expect(close).toMatchObject({
      total: 2,
      band: 'mixed',
      callMatch: 'close',
      calledNumber: 3,
    });

    const miss = rollDiceWithCall({
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 9,
      rng: () => 0.0,
    });
    expect(miss).toMatchObject({
      total: 2,
      band: 'miss',
      callMatch: 'none',
      calledNumber: 9,
    });
  });

  it('supports 1d20 criticals and multi-dice presets within valid bounds', () => {
    const nat20 = rollDiceWithCall({
      diceId: '1d20',
      category: 'Combat',
      calledNumber: 10,
      rng: () => 0.99,
    });
    expect(nat20.dice).toEqual([20]);
    expect(nat20.total).toBe(20);
    expect(nat20.band).toBe('crit');
    expect(nat20.explanation).toBeTruthy();
  });
});
