import { describe, expect, it } from 'vitest';
import { SCHEMA_CAPS, createDefaultWorldSchema, ensureWorldSchema, sanitizeStarterItemPool } from './worldSchema';
import { mergeWorldSchemaPatch } from './rules';
import { buildScoreUpgradePrompt, evaluateScenarioDepth } from './scenarioGrader';

describe('scenarioGrader (decoupled pinpoint grader)', () => {
  it('flags inverted meter polarity, exact enemies missing drops, flat starter tiers, and broken cross-references', () => {
    const schema = createDefaultWorldSchema({
      gmPersona: {
        id: 'unforgiving',
        name: 'Unforgiving',
        icon: { kind: 'emoji', value: '💀' },
        style: 'brutal',
        demeanor: 'Stark and relentless.',
      },
      lootLore: 'Scarce supplies in ruined buildings and pharmacies.',
      geography: {
        regionAnchor: 'Ohio River city',
        allowedPlaceTypes: ['House', 'Clinic', 'Pawn Shop'],
        forbiddenMotifs: ['No magic'],
        mapRoomCount: 16,
        mapMode: 'sandbox',
      },
      meters: [
        {
          id: 'infection',
          label: 'Zombie Infection',
          description: 'Deadly at 100',
          colorHex: '#65a30d',
          icon: { kind: 'emoji', value: '🦠' },
          min: 0,
          max: 100,
          initial: 0,
          polarity: 'higher_good', // inverted!
          driftPerHour: 0,
          thresholds: [{ at: 40, label: 'Fever', rollMod: -1 }],
          onMax: 'drain_hp',
          hpDrainPerHour: 25,
        },
      ],
      inhabitants: [
        {
          id: 'gus',
          name: 'Gus Dalton',
          faction: 'friendly',
          role: 'Trader',
          description: 'Fortified pawn shop owner.',
          icon: { kind: 'emoji', value: '🧔' },
        },
        {
          id: 'shambler',
          name: 'Shambler Horde',
          faction: 'enemy',
          role: 'Swarm',
          description: 'Slow rotting dead.',
          icon: { kind: 'emoji', value: '🧟' },
          vitality: 2,
          threatLevel: 2,
          signatureMoves: ['Bite'],
          attackEffects: [{ meterDeltas: { infection: 15 } }],
          // no drops!
        },
      ],
      starterItemPool: Array.from({ length: 6 }, (_, i) => ({
        id: `item_${i}`,
        name: `Common Item ${i}`,
        tier: 'common' as const,
        kind: 'consumable' as const,
        icon: { kind: 'emoji' as const, value: '🥫' },
      })),
      rules: [
        {
          id: 'r1',
          name: 'Bad Tick Rule',
          enabled: true,
          trigger: 'on_tick',
          logic: 'ALL',
          conditions: [], // unconditional on_tick!
          actions: [{ kind: 'adjust_meter', meterId: 'radiation', delta: 5 }], // unknown meterId!
        },
      ],
      goals: [
        {
          id: 'g1',
          title: 'Help Ghost NPC',
          description: 'Bring meds to someone not in inhabitants[]',
          kind: 'side',
          scope: 'party',
          status: 'active',
          logic: 'ALL',
          conditions: [{ kind: 'npc_survive_days', npcName: 'Dr. Missing', days: 5 }],
        },
      ],
      // Omit contentTone intentionally to verify Zero Silent Deductions
    });

    const report = evaluateScenarioDepth(schema, {
      title: 'Ohio River Quarantine',
      setting: 'A grounded, no-magic zombie outbreak has swallowed a river city.',
      openingScene: '', // missing openingScene
    });

    const allGaps = report.pillars.flatMap((p) => p.gaps).join('\n');
    expect(allGaps).toContain('Inverted meter polarity');
    expect(allGaps).toContain('Zombie Infection');
    expect(allGaps).toContain('Shambler Horde');
    expect(allGaps).toContain('0 uncommon, 0 rare');
    expect(allGaps).toContain('unknown meterId "radiation"');
    expect(allGaps).toContain('empty conditions[]');
    expect(allGaps).toContain('Dr. Missing');
    expect(allGaps).toContain('Set contentTone');

    // Zero Silent Deductions invariant: every pillar below max MUST have >= 1 gap
    for (const p of report.pillars) {
      if (p.score < p.max) {
        expect(p.gaps.length).toBeGreaterThan(0);
      }
    }

    const upgradePrompt = buildScoreUpgradePrompt(report, 'Ohio River Quarantine');
    expect(upgradePrompt).toContain('exact pinpoint gaps');
    expect(upgradePrompt).toContain('lower_good');
  });

  it('normalizes starterItemPool rarity aliases and preserves up to 24 items on additive merge', () => {
    const base = createDefaultWorldSchema({
      starterItemPool: Array.from({ length: 14 }, (_, i) => ({
        id: `common_${i}`,
        name: `Common ${i}`,
        tier: 'common' as const,
        kind: 'consumable' as const,
        icon: { kind: 'emoji' as const, value: '🥫' },
      })),
    });

    const patchPool = sanitizeStarterItemPool([
      { id: 'start-knife', name: 'Hunting Knife', kind: 'weapon', rarity: 'uncommon', icon: { kind: 'emoji', value: '🔪' } },
      { id: 'start-rifle', name: 'Hunting Rifle', kind: 'weapon', rarity: 'rare', icon: { kind: 'emoji', value: '🎯' } },
    ]);
    expect(patchPool?.[0].tier).toBe('uncommon');
    expect(patchPool?.[1].tier).toBe('rare');

    const merged = mergeWorldSchemaPatch(base, { starterItemPool: patchPool }, 'merge');
    expect(merged.starterItemPool?.length).toBe(16);
    expect(merged.starterItemPool?.some((i) => i.tier === 'uncommon')).toBe(true);
    expect(merged.starterItemPool?.some((i) => i.tier === 'rare')).toBe(true);
  });

  it('keeps mergeWorldSchemaPatch and ensureWorldSchema caps aligned via SCHEMA_CAPS', () => {
    const strengths = Array.from({ length: 12 }, (_, i) => ({
      id: `str_${i}`,
      name: `Strength ${i}`,
      description: 'Desc',
      icon: { kind: 'emoji' as const, value: '✨' },
    }));
    const merged = ensureWorldSchema(
      mergeWorldSchemaPatch(createDefaultWorldSchema(), { traitPool: { strengths, flaws: [] } }, 'merge')
    );
    expect(merged.traitPool?.strengths.length).toBe(12);
    expect(SCHEMA_CAPS.traitsPerSide).toBe(16);
  });

  it('warns when hunger/thirst is enabled but the scenario lacks Vitamin C, Protein, or Hydration sources', () => {
    const unbalanced = createDefaultWorldSchema({
      coreNeeds: { hunger: true, thirst: true, fatigue: true, boredom: true, temperature: true, lethalMode: true },
      customItems: [
        { id: 'c1', name: 'Crackers', kind: 'food', effect: 'utility', tags: ['carb'] },
      ],
    });
    const report = evaluateScenarioDepth(unbalanced);
    const econGaps = report.pillars.find((p) => p.id === 'economy')?.gaps.join(' ') ?? '';
    expect(econGaps).toContain('Incomplete food/nutrition balance');
    expect(econGaps).toContain('Hydration');
    expect(econGaps).toContain('Protein');
    expect(econGaps).toContain('Vitamin C');
  });
});
