import { describe, expect, it } from 'vitest';
import { buildWorldRuleset } from './ruleset';
import { parseWishList, resolveWishLoadout } from './wishRoll';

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
});
