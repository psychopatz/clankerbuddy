import { describe, expect, it } from 'vitest';
import { createHealthyBody, inflictWound } from './body';
import {
  computeVitalityBodyModifiers,
  resolvePrimitivePointGamble,
  ZERO_PRIMITIVES,
} from './primitives';
import { mergeWorldSchemaPatch, parseAndLintSchemaPaste } from './schemaPatch';
import { createDefaultWorldSchema } from './worldSchema';

describe('v0.22.0 PZ Anatomical Health, Vitality Resilience, Scenario Points & 3D Dice Gamble', () => {
  it('weights vital anatomical parts (Head/Neck) heavier than extremities and scales trauma by Vitality', () => {
    const baseBody = createHealthyBody();

    // Head wound impacts overallHealth far more than a Foot wound of the same severity
    const headHit = inflictWound({
      body: baseBody,
      partId: 'Head',
      baseType: 'laceration',
      severity: 2,
      cause: 'pipe blow',
    });
    const footHit = inflictWound({
      body: baseBody,
      partId: 'Foot_L',
      baseType: 'laceration',
      severity: 2,
      cause: 'broken glass',
    });
    expect(headHit.body.overallHealth).toBeLessThan(footHit.body.overallHealth);

    // High Vitality reduces incoming limb damage & bleeding rate compared to Vitality 0
    const fragileHit = inflictWound({
      body: baseBody,
      partId: 'Torso_Upper',
      baseType: 'laceration',
      severity: 3,
      cause: 'slash',
      vitalityLevel: 0,
    });
    const toughHit = inflictWound({
      body: baseBody,
      partId: 'Torso_Upper',
      baseType: 'laceration',
      severity: 3,
      cause: 'slash',
      vitalityLevel: 4,
    });
    expect(toughHit.body.parts.Torso_Upper.health).toBeGreaterThan(
      fragileHit.body.parts.Torso_Upper.health
    );
    expect(toughHit.wound!.bleedingRate).toBeLessThan(fragileHit.wound!.bleedingRate);
    expect(computeVitalityBodyModifiers(4).healSpeedScale).toBeGreaterThan(1.4);
  });

  it('parses & merges scenario-packaged startingPrimitivePoints and starts primitives unallocated', () => {
    expect(
      ZERO_PRIMITIVES.vitality +
        ZERO_PRIMITIVES.speed +
        ZERO_PRIMITIVES.charisma +
        ZERO_PRIMITIVES.perception
    ).toBe(0);

    const base = createDefaultWorldSchema();
    const parsed = parseAndLintSchemaPaste(
      JSON.stringify({
        schema: {
          characterCreation: {
            startingPrimitivePoints: 7,
            maxPrimitiveAtStart: 5,
            allowPrimitiveGamble: true,
          },
        },
      }),
      base
    );
    expect(parsed.ok).toBe(true);
    const merged = mergeWorldSchemaPatch(base, parsed.schemaPatch, 'merge');
    expect(merged.characterCreation?.startingPrimitivePoints).toBe(7);
    expect(merged.characterCreation?.maxPrimitiveAtStart).toBe(5);
    expect(merged.characterCreation?.allowPrimitiveGamble).toBe(true);
  });

  it('resolves 1-shot 3D dice gamble outcomes for +1/+2/+3 primitive point stakes', () => {
    const critHigh = resolvePrimitivePointGamble({
      stake: 3,
      seed: 101,
      roll: {
        dice: [4, 4, 3, 3],
        total: 14,
        band: 'crit',
        label: 'Critical Hit',
        calledNumber: 14,
        callMatch: 'exact',
      },
    });
    expect(critHigh.pointsDelta).toBe(4);
    expect(critHigh.entryAffliction).toBeUndefined();

    const bustHigh = resolvePrimitivePointGamble({
      stake: 3,
      seed: 102,
      roll: {
        dice: [1, 1, 1, 2],
        total: 5,
        band: 'miss',
        label: 'Miss',
        calledNumber: 18,
        callMatch: 'none',
      },
    });
    expect(bustHigh.pointsDelta).toBe(-2);
    expect(bustHigh.entryAffliction).toBeDefined();
  });
});
