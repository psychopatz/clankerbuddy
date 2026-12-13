import { describe, expect, it } from 'vitest';
import type { CharacterProfile, GearItem } from '../../types/rpg';
import {
  applyWoundFlavor,
  computeBodyImpairment,
  createHealthyBody,
  inflictWound,
  resolveBodyPartOverlaySprites,
  tickBodyOverMinutes,
  treatBodyWound,
} from './body';
import {
  advanceWorldClock,
  createInitialClock,
  formatWorldClock,
  parseActionDurationMinutes,
  tickCharacterSimulation,
} from './clock';
import {
  getCarryCapacityKg,
  getPartClothingProtection,
  getTotalCarryWeightKg,
  tearClothingToRags,
  toggleEquipItem,
} from './equipment';
import {
  consumeNutritionItem,
  createInitialNeeds,
  evaluateActiveMoodles,
  formatExceptionOnlyStatus,
  tickPhysiologyOverMinutes,
} from './physiology';
import { awardSkillXp, createInitialSkills, OCCUPATION_PRESETS } from './skills';

describe('Grounded Realism Simulation Engine (Phase R1)', () => {
  it('inflicts 17-part wounds, absorbs light hits via worn clothing, flavors wounds, and models fatal bleeding vs treatment', () => {
    const body = createHealthyBody();
    const furJacket: GearItem = {
      id: 'jacket-1',
      name: 'Heavy Fur Jacket',
      kind: 'clothing',
      effect: 'utility',
      equipped: true,
      condition: 100,
      clothing: {
        slot: 'torso',
        covers: ['Torso_Upper', 'Torso_Lower', 'UpperArm_L', 'UpperArm_R'],
        insulation: 88,
        waterproof: 58,
        protection: 65,
      },
      tags: ['jacket', 'fur'],
    };

    const prot = getPartClothingProtection([furJacket], 'Torso_Upper');
    expect(prot.protection).toBe(65);

    // Deterministic roll inside protection band absorbs a minor scratch
    const absorbed = inflictWound({
      body,
      partId: 'Torso_Upper',
      baseType: 'scratch',
      severity: 1,
      cause: 'Rusted nail snag',
      clothingProtection: prot.protection,
      clothingItemName: furJacket.name,
      rng: () => 0.1,
    });
    expect(absorbed.wound).toBeNull();
    expect(absorbed.absorbedByClothing).toBe('Heavy Fur Jacket');

    // Unprotected hand takes an embedded glass wound
    const hit = inflictWound({
      body,
      partId: 'Hand_R',
      baseType: 'embedded',
      severity: 3,
      cause: 'Rummaging broken pharmacy display',
      rng: () => 0.9,
    });
    expect(hit.wound).not.toBeNull();
    expect(hit.body.bleedingRate).toBeGreaterThan(0);
    expect(hit.body.parts.Hand_R.wounds[0].lodgedObject).toBeTruthy();

    // LLM flavors the wound detail cleanly
    const flavored = applyWoundFlavor(
      hit.body,
      'Hand_R',
      'Shattered Vial Cut',
      'amber glass shard'
    );
    expect(flavored.parts.Hand_R.wounds[0].displayName).toBe('Shattered Vial Cut');
    expect(flavored.parts.Hand_R.wounds[0].lodgedObject).toBe('amber glass shard');

    // Impairment applies to hand/combat/craft rolls
    const imp = computeBodyImpairment(flavored, 'Combat');
    expect(imp.rollPenalty).toBeLessThan(0);

    // Resolve PZ overlay layers
    const layers = resolveBodyPartOverlaySprites('male', flavored.parts.Hand_R, {
      male_glass_hand_right: [0, 0, 1, 1, 0, 0, 123, 302],
      male_bandage_hand_right: [0, 0, 1, 1, 0, 0, 123, 302],
    });
    expect(layers.some((l) => l.spriteName === 'male_glass_hand_right')).toBe(true);

    // Extract glass then bandage stops bleeding
    const extracted = treatBodyWound({
      body: flavored,
      partId: 'Hand_R',
      action: 'extract',
      firstAidLevel: 2,
    });
    expect(extracted.ok).toBe(true);
    expect(extracted.body.parts.Hand_R.wounds[0].lodgedObject).toBeNull();

    const bandaged = treatBodyWound({
      body: extracted.body,
      partId: 'Hand_R',
      action: 'bandage',
      item: {
        id: 'b1',
        name: 'Sterile Bandage',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'bandage',
        tags: ['bandage'],
      },
    });
    expect(bandaged.ok).toBe(true);
    expect(bandaged.body.bleedingRate).toBe(0);

    // After 7 hours, bandage turns dirty
    const aged = tickBodyOverMinutes(bandaged.body, 420);
    expect(aged.body.parts.Hand_R.wounds[0].bandageDirty).toBe(true);
  });

  it('tracks hunger, thirst, fatigue, boredom, hypothermia vs fur jacket overheating, and PZ moodles', () => {
    const ranger = OCCUPATION_PRESETS.find((o) => o.id === 'ranger')!;
    const gear = ranger.starterGear();
    const skills = createInitialSkills('ranger');
    const body = createHealthyBody();
    const needs = createInitialNeeds();

    // Bare character in -10°C snowstorm becomes hypothermic
    const coldBare = tickPhysiologyOverMinutes({
      needs,
      body,
      bodyTempC: 37.0,
      gear: [],
      skills,
      minutes: 180,
      thermal: {
        ambientTempC: -10,
        weather: 'snow',
        wind: 70,
        indoor: false,
        activity: 'idle',
      },
    });
    expect(coldBare.bodyTempC).toBeLessThan(35.8);

    // Wearing Heavy Fur Jacket in the exact same snowstorm stays significantly warmer!
    const coldClothed = tickPhysiologyOverMinutes({
      needs,
      body,
      bodyTempC: 37.0,
      gear,
      skills,
      minutes: 180,
      thermal: {
        ambientTempC: -10,
        weather: 'snow',
        wind: 70,
        indoor: false,
        activity: 'idle',
      },
    });
    expect(coldClothed.bodyTempC).toBeGreaterThan(coldBare.bodyTempC);

    // Moodles surface for cold + hunger/thirst
    const moodles = evaluateActiveMoodles({
      body: coldBare.body,
      needs: { ...coldBare.needs, hunger: 65, fatigue: 70, boredom: 62 },
      bodyTempC: coldBare.bodyTempC,
      gear: [],
      skills,
    });
    expect(moodles.some((m) => m.id === 'cold')).toBe(true);
    expect(moodles.some((m) => m.id === 'hunger')).toBe(true);
    expect(moodles.some((m) => m.id === 'tired')).toBe(true);
    expect(moodles.some((m) => m.id === 'bored')).toBe(true);

    // Eating rations lowers hunger
    const rations = gear.find((g) => g.kind === 'food')!;
    const fed = consumeNutritionItem({ ...needs, hunger: 65 }, rations);
    expect(fed.needs.hunger).toBeLessThan(65);

    // Exception-only status stays ultra-compact
    const compact = formatExceptionOnlyStatus({
      body: coldClothed.body,
      needs: coldClothed.needs,
      bodyTempC: coldClothed.bodyTempC,
      gear,
      skills,
    });
    expect(compact).toContain('Heavy Fur Jacket');
  });

  it('approximates activity durations, advances world clock, supports clothing tear/equip, and levels skills', () => {
    const startClock = createInitialClock(22, 0);
    expect(formatWorldClock(startClock)).toBe('Day 1 · 22:00');

    expect(parseActionDurationMinutes('I sleep until dawn', 'action', startClock)).toMatchObject({
      minutes: 480,
      activity: 'sleeping',
      explicit: true,
    });
    expect(parseActionDurationMinutes('I wait 2 hours by the fire', 'action', startClock)).toMatchObject({
      minutes: 120,
      activity: 'idle',
      explicit: true,
    });
    expect(parseActionDurationMinutes('I scavenge the back shelves', 'action', startClock)).toMatchObject({
      minutes: 20,
      activity: 'moderate',
    });

    const adv = advanceWorldClock(startClock, undefined, 180);
    expect(adv.clock.day).toBe(2);
    expect(adv.clock.hour).toBe(1);

    // Equip / tear clothing & carry weight
    const rangerGear = OCCUPATION_PRESETS.find((o) => o.id === 'ranger')!.starterGear();
    const fur = rangerGear.find((g) => g.name.includes('Fur Jacket'))!;
    expect(getTotalCarryWeightKg(rangerGear)).toBeGreaterThan(0);
    expect(getCarryCapacityKg(rangerGear, createInitialSkills('ranger'))).toBeGreaterThan(18);

    const unequipped = toggleEquipItem(rangerGear, fur.id);
    expect(unequipped.nowEquipped).toBe(false);

    const torn = tearClothingToRags(unequipped.gear, fur.id);
    expect(torn.createdItem?.name).toBe('Ripped Sheets');
    expect(torn.gear.some((g) => g.id === fur.id)).toBe(false);

    // Skill XP progression
    const sk0 = createInitialSkills('drifter');
    const lv = awardSkillXp(sk0, 'firstAid', 115);
    expect(lv.leveledUp).toBe(true);
    expect(lv.newLevel).toBe(1);
    expect(lv.skills.firstAid.xp).toBe(15);

    // Full character tick
    const profile: CharacterProfile = {
      accountId: 'a1',
      peerId: 'p1',
      handle: 'pats',
      name: 'Pats',
      persona: 'Ranger',
      gender: 'male',
      occupation: 'ranger',
      role: 'host',
      color: '#38bdf8',
      hp: 100,
      maxHp: 100,
      energy: 100,
      maxEnergy: 100,
      condition: 'Healthy',
      body: createHealthyBody(),
      needs: createInitialNeeds(),
      bodyTempC: 37.0,
      skills: sk0,
      inventory: rangerGear.map((g) => g.name),
      gear: rangerGear,
      abilities: [],
    };
    const ticked = tickCharacterSimulation({
      profile,
      minutes: 60,
      thermal: { ambientTempC: 10, weather: 'rain', wind: 35, indoor: true, activity: 'moderate' },
    });
    expect(ticked.profile.needs!.hunger).toBeGreaterThan(profile.needs!.hunger);
  });
});
