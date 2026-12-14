import { describe, expect, it } from 'vitest';
import { buildWorldRuleset } from './ruleset';
import { computeGreedStakesPreview, parseWishList, resolveWishLoadout } from './wishRoll';

describe('Loadout Wish Roll & Pure RNG engine', () => {
  it('parses comma/list item wishes cleanly', () => {
    expect(parseWishList('food, AK-47, bandages, spare rope')).toEqual([
      'food',
      'AK-47',
      'bandages',
      'spare rope',
    ]);
  });

  it('flags out-of-genre wishes like firearms in fantasy or magic in survival', () => {
    const fantasyRules = buildWorldRuleset('fantasy');
    const fantasyWish = resolveWishLoadout({
      mode: 'refinement',
      wishText: 'AK-47, healing potion',
      ruleset: fantasyRules,
      diceId: '2d6',
      calledNumber: 10,
      rng: () => 0.9,
    });
    expect(fantasyWish.rejectedNotes.some((n) => n.includes('AK-47'))).toBe(true);
    expect(fantasyWish.grantedGear.some((g) => g.effect === 'heal')).toBe(true);

    const survivalRules = buildWorldRuleset('survival');
    const survivalWish = resolveWishLoadout({
      mode: 'refinement',
      wishText: 'fireball spell, bandages',
      ruleset: survivalRules,
      diceId: '2d6',
      calledNumber: 10,
      rng: () => 0.9,
    });
    expect(survivalWish.rejectedNotes.some((n) => n.includes('fireball spell'))).toBe(true);
    expect(survivalWish.grantedGear.some((g) => g.name.toLowerCase().includes('bandage'))).toBe(
      true
    );
  });

  it('supports Pure RNG kit rolling with scenario-adapted gear and skills', () => {
    const scifiRules = buildWorldRuleset('scifi');
    const rngKit = resolveWishLoadout({
      mode: 'random',
      wishText: '',
      ruleset: scifiRules,
      diceId: '2d6',
      rng: () => 0.9,
    });
    expect(rngKit.mode).toBe('random');
    expect(rngKit.grantedGear.length).toBeGreaterThanOrEqual(2);
    expect(rngKit.grantedAbilities.length).toBeGreaterThanOrEqual(1);
    expect(rngKit.summary).toContain('Pure RNG Kit');
  });

  it('supports up to 6 greedy starter picks and scales stakes cleanly without legacy 2d6 cutoffs', () => {
    const parsed = parseWishList('water, beans, bandage, knife, flashlight, radio');
    expect(parsed).toHaveLength(6);

    const stakes4 = computeGreedStakesPreview(4, 4);
    expect(stakes4.critKeep).toBe(4);
    expect(stakes4.hitKeep).toBe(4);
    expect(stakes4.mixedKeep).toBe(2);
    expect(stakes4.missKeep).toBe(0);

    const extremeStakes = computeGreedStakesPreview(6, 6);
    expect(extremeStakes.critKeep).toBe(6);
    expect(extremeStakes.hitKeep).toBe(5);
    expect(extremeStakes.mixedKeep).toBe(3);
  });
});
