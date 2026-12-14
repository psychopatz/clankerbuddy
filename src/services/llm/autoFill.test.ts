import { describe, expect, it } from 'vitest';
import { DEFAULT_GM_INSTRUCTIONS, type WorldPreset } from '../../data/presets';
import { mergeCustomPresetList } from '../storage/localStore';
import { parseGeneratedScenario, pickRandomScenarioIdea } from './autoFill';

describe('AI scenario autoFill & custom presets', () => {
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

  it('pickRandomScenarioIdea never repeats the currently displayed idea', () => {
    const first = pickRandomScenarioIdea();
    for (let i = 0; i < 12; i += 1) {
      const next = pickRandomScenarioIdea(first);
      expect(next.toLowerCase()).not.toBe(first.toLowerCase());
    }
  });

  it('merges generated custom presets into Quick Presets without duplicate titles', () => {
    const makePreset = (id: string, label: string): WorldPreset => ({
      id,
      label,
      tagline: 'Test tagline',
      isCustom: true,
      world: {
        title: label,
        location: 'Test Loc',
        sceneThreat: 'Test Threat',
        setting: 'Test Setting',
        openingScene: 'Test Opening',
        gmInstructions: DEFAULT_GM_INSTRUCTIONS,
        memoryNotes: '',
      },
      openingChoices: {
        concrete: ['Option 1', 'Option 2'],
        openEndedHint: 'Custom move',
      },
    });

    const list1 = mergeCustomPresetList([], makePreset('c1', 'Brasshaven'));
    const list2 = mergeCustomPresetList(list1, makePreset('c2', 'Sunken Bell'));
    expect(list2.map((p) => p.label)).toEqual(['Sunken Bell', 'Brasshaven']);

    // Re-generating with same title replaces the older entry and moves it to front
    const list3 = mergeCustomPresetList(list2, makePreset('c3', 'brasshaven'));
    expect(list3).toHaveLength(2);
    expect(list3[0].id).toBe('c3');
    expect(list3[1].id).toBe('c2');
  });

  it('synthesizes a complete coherent WorldSchema (geography, drain_hp modules, currency, inhabitants) from Auto-Fill', () => {
    const raw = `TITLE: Sunken Brass Opera
LOCATION: Flooded Balcony Box
THREAT: Rising tide and masked clockwork guards
RULESET: steampunk | Steam | magic no | Brawn, Wit, Craft
REGION: Flooded Venetian Canal District
PLACES: Flooded Balcony Box, Clockwork Catwalk, Drowned Vault, Gondola Dock
MODULES: Steam Pressure, Sanity
WEATHER: Canal Tempest
CURRENCY: Ducats | D | 🪙
FRIENDLIES: Maestro Bellini
ENEMIES: Brass Automaton, Grand Conductor
SETTING: A flooded opera house ruled by rival guilds.
OPENING: Water laps against the velvet stairs as gears groan overhead.
MEMORY:
- Goal: Steal the cipher score before high tide.
CHOICE1: Climb the brass catwalk above the orchestra pit
CHOICE2: Slip behind the velvet curtain to eavesdrop
CHOICE3: Improvise a plan with your gear`;

    const parsed = parseGeneratedScenario(raw, 'Venetian steampunk heist', 'test-model');
    expect(parsed.schema.geography.regionAnchor).toBe('Flooded Venetian Canal District');
    // Deduplicates starting location out of allowedPlaceTypes
    expect(parsed.schema.geography.allowedPlaceTypes).not.toContain('Flooded Balcony Box');
    expect(parsed.schema.geography.allowedPlaceTypes).toContain('Clockwork Catwalk');
    expect(parsed.schema.currency.name).toBe('Ducats');
    expect(parsed.schema.currency.icon).toEqual({ kind: 'emoji', value: '🪙' });
    expect(parsed.schema.meters.length).toBe(2);
    expect(parsed.schema.weathers[0].label).toBe('Canal Tempest');
    expect(parsed.schema.inhabitants?.some((i) => i.name === 'Maestro Bellini' && i.faction === 'friendly')).toBe(true);
    expect(parsed.schema.inhabitants?.some((i) => i.name === 'Grand Conductor' && i.faction === 'boss')).toBe(true);
  });
});
