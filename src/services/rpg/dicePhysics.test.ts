import { describe, expect, it } from 'vitest';
import { createDiceSimulation, stepDiceSimulation } from './dicePhysics';
import { rollDiceWithCall } from './mechanics';

describe('dice physics & called-number mechanics', () => {
  it('replays deterministic physics identically across peers and settles on authoritative faces', () => {
    const params = {
      width: 540,
      height: 290,
      sides: 6,
      targetFaces: [5, 3],
      seed: 424242,
      throwVector: { startX: 0.25, startY: 0.7, vx: 1.8, vy: -1.3, spin: 18 },
    };

    const simA = createDiceSimulation(params);
    const simB = createDiceSimulation(params);

    let settled = false;
    let totalImpactsA = 0;
    let totalImpactsB = 0;

    for (let step = 0; step < 240 && !settled; step += 1) {
      const rA = stepDiceSimulation(simA, 1 / 60, params.seed);
      const rB = stepDiceSimulation(simB, 1 / 60, params.seed);
      totalImpactsA += rA.impacts;
      totalImpactsB += rB.impacts;
      if (rA.justSettled) {
        settled = true;
      }
    }

    expect(simA.settled).toBe(true);
    expect(simB.settled).toBe(true);
    expect(totalImpactsA).toBe(totalImpactsB);
    expect(totalImpactsA).toBeGreaterThan(0);
    expect(simA.dice.map((d) => d.displayFace)).toEqual([5, 3]);
    expect(simB.dice.map((d) => d.displayFace)).toEqual([5, 3]);
    expect(simA.dice[0].x).toBeCloseTo(simB.dice[0].x, 4);
    expect(simA.dice[0].y).toBeCloseTo(simB.dice[0].y, 4);
  });

  it('upgrades an exact called number to Critical Call and softens a Miss on Close Call (±1)', () => {
    // 0.0 -> 1+1 = 2 on 2d6 (normally Miss)
    const exactCrit = rollDiceWithCall({
      diceId: '2d6',
      category: 'Athletics',
      calledNumber: 2,
      rng: () => 0.0,
    });
    expect(exactCrit.total).toBe(2);
    expect(exactCrit.band).toBe('crit');
    expect(exactCrit.callMatch).toBe('exact');
    expect(exactCrit.label).toContain('Critical');

    // Roll 2, called 3 -> off by 1 -> Miss softened to Mixed Success
    const closeSave = rollDiceWithCall({
      diceId: '2d6',
      category: 'Stealth',
      calledNumber: 3,
      rng: () => 0.0,
    });
    expect(closeSave.total).toBe(2);
    expect(closeSave.band).toBe('mixed');
    expect(closeSave.callMatch).toBe('close');

    // 1d20 roll 20 -> natural crit
    const d20Crit = rollDiceWithCall({
      diceId: '1d20',
      category: 'Combat',
      calledNumber: 12,
      rng: () => 0.99,
    });
    expect(d20Crit.total).toBe(20);
    expect(d20Crit.band).toBe('crit');
    expect(d20Crit.explanation).toBeTruthy();
  });
});
