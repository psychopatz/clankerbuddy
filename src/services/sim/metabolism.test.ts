import { describe, expect, it } from 'vitest';
import {
  classifyFoodNutrientsLocal,
  createInitialMetabolism,
  formatMetabolismSensoryCue,
  ingestFoodIntoStomach,
  tickMetabolismOverMinutes,
} from './metabolism';
import { createInitialNeeds } from './physiology';

describe('DinoSystem-style modular stomach & nutrient metabolism', () => {
  it('classifies protein, vitamin C, calories, and spoilage risk accurately', () => {
    const steak = classifyFoodNutrientsLocal({ name: 'Grilled Steak', kind: 'food', tags: ['meat'] });
    expect(steak.protein).toBeGreaterThanOrEqual(35);
    expect(steak.vitaminC).toBeLessThan(10);

    const orange = classifyFoodNutrientsLocal({ name: 'Fresh Orange', kind: 'food', tags: ['fruit'] });
    expect(orange.vitaminC).toBeGreaterThanOrEqual(35);

    const rotten = classifyFoodNutrientsLocal({ name: 'Rotten Meat', kind: 'food', tags: ['spoiled'] });
    expect(rotten.spoilageRisk).toBeGreaterThanOrEqual(70);
  });

  it('digests queued stomach nutrients over time and triggers vomiting on spoiled/overstuffed ingestion', () => {
    const baseNeeds = { ...createInitialNeeds(), hunger: 60, metabolism: createInitialMetabolism() };

    // Eat fresh citrus -> fills stomach & queues Vitamin C
    const ate = ingestFoodIntoStomach({
      needs: baseNeeds,
      item: { name: 'Fresh Orange', kind: 'food', tags: ['fruit'] },
      clockTotalMinutes: 600,
    });
    expect(ate.vomited).toBe(false);
    expect(ate.needs.metabolism!.stomachFill).toBeGreaterThan(baseNeeds.metabolism.stomachFill);
    expect(ate.needs.metabolism!.pendingVitaminC).toBeGreaterThan(0);

    // Tick 3 hours -> stomach empties partially and Vitamin C absorbs into bloodstream
    const digested = tickMetabolismOverMinutes({
      needs: ate.needs,
      minutes: 180,
      clockTotalMinutes: 780,
    });
    expect(digested.needs.metabolism!.stomachFill).toBeLessThan(ate.needs.metabolism!.stomachFill);
    expect(digested.needs.metabolism!.vitaminC).toBeGreaterThan(baseNeeds.metabolism.vitaminC);

    // Eating spoiled food with already-high nausea triggers vomiting -> empties stomach & spikes thirst/fatigue
    const nauseousNeeds = {
      ...digested.needs,
      metabolism: { ...digested.needs.metabolism!, stomachFill: 75, nausea: 45 },
    };
    const sick = ingestFoodIntoStomach({
      needs: nauseousNeeds,
      item: { name: 'Rotten Beef', kind: 'food', tags: ['spoiled'] },
      clockTotalMinutes: 800,
      rng: () => 0.1,
    });
    expect(sick.vomited).toBe(true);
    expect(sick.needs.metabolism!.stomachFill).toBeLessThanOrEqual(10);
    expect(sick.needs.thirst).toBeGreaterThan(nauseousNeeds.thirst);

    // Sensory cue fires when Vitamin C drops to scurvy range
    const scurvyCue = formatMetabolismSensoryCue({
      ...baseNeeds,
      metabolism: { ...createInitialMetabolism(), vitaminC: 12 },
    });
    expect(scurvyCue).toContain('Vitamin C');
  });
});
