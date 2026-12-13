import { describe, expect, it } from 'vitest';
import { parseGeneratedScenario } from './autoFill';

describe('AI scenario autoFill parser', () => {
  it('parses all labeled scenario fields and opening choices cleanly', () => {
    const raw = `TITLE: Storm Over Brasshaven
LOCATION: Upper Gondola Deck of the Gilded Roulette
THREAT: Lightning arcs across the rigging while clockwork guards close the airlock
SETTING: Floating brass sky-casinos drift above a perpetual thundercloud sea. Smuggler crews barter stolen ether cores under the eyes of ruthless sky-barons.
OPENING: Ozone stings your nostrils as the Gilded Roulette tilts sharply in a crosswind. Beneath the glass chandelier, the vault marshal slams a heavy brass lever and alarm bells begin to toll. Your escape skiff sways on a single frayed tether thirty feet below the rail.
MEMORY:
- Goal: Escape with the ether cipher ledger before the airlock seals.
- Hazard: Sky-casino tilting in a lightning storm; frayed skiff tether.
CHOICE1: Sprint across the slick deck and tackle the vault marshal before the gate locks
CHOICE2: Sneak behind the roulette tables to cut the alarm conduit silently
CHOICE3: Improvise your own daring escape, bluff the guards, or grab loot on the way out`;

    const parsed = parseGeneratedScenario(raw, 'skyship casino heist', 'test-model');
    expect(parsed.title).toBe('Storm Over Brasshaven');
    expect(parsed.location).toBe('Upper Gondola Deck of the Gilded Roulette');
    expect(parsed.sceneThreat).toContain('clockwork guards');
    expect(parsed.setting).toContain('Floating brass sky-casinos');
    expect(parsed.openingScene).toContain('Ozone stings your nostrils');
    expect(parsed.memoryNotes).toContain('- Goal: Escape with the ether cipher ledger');
    expect(parsed.openingChoices.concrete[0]).toContain('tackle the vault marshal');
    expect(parsed.openingChoices.concrete[1]).toContain('cut the alarm conduit');
    expect(parsed.openingChoices.openEndedHint).toContain('Improvise your own daring escape');
  });

  it('recovers gracefully with sensible fallbacks if a small model omits labels', () => {
    const parsed = parseGeneratedScenario(
      'TITLE: Sunken Bell\nThe tide drops away beneath the lighthouse stones, revealing a bronze doorway humming in the dark.',
      'sunken lighthouse mystery',
      'small-model'
    );
    expect(parsed.title).toBe('Sunken Bell');
    expect(parsed.setting.length).toBeGreaterThan(20);
    expect(parsed.openingScene.length).toBeGreaterThan(20);
    expect(parsed.openingChoices.concrete).toHaveLength(2);
    expect(parsed.openingChoices.openEndedHint.length).toBeGreaterThan(10);
  });
});
