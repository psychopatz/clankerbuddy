import { describe, expect, it } from 'vitest';
import {
  auditCharacterSetupLocal,
  clampCharacterStats,
  deriveCharacterPools,
  parseCharacterAuditOutput,
  parseProceduralRulesetLine,
  STAT_BUDGET_SUM,
} from './aiAdjudicator';
import { deriveContextualCondition, extractGmSceneUpdate } from './director';
import { buildWorldRuleset } from './ruleset';

describe('AI Adjudicator, Stat/Trait Gating & Dynamic Scene Evolution', () => {
  it('enforces strict Engine Law stat caps (-1..+3, total sum <= 3) and derives HP/Resource pools', () => {
    const overBudget = clampCharacterStats({ body: 3, mind: 3, craft: 3 });
    expect(overBudget.body + overBudget.mind + overBudget.craft).toBeLessThanOrEqual(
      STAT_BUDGET_SUM
    );
    expect(overBudget.body).toBeLessThanOrEqual(3);

    const legal = clampCharacterStats({ body: 2, mind: 1, craft: 0 });
    expect(legal).toEqual({ body: 2, mind: 1, craft: 0 });
    expect(deriveCharacterPools(legal)).toEqual({ maxHp: 8, maxEnergy: 5 });
  });

  it('catches godmode traits & out-of-setting wishes and enforces caps on AI output', () => {
    const survival = buildWorldRuleset('survival');
    const local = auditCharacterSetupLocal({
      world: {
        title: 'Static Repair',
        setting: 'Post-apocalyptic coastal town.',
        location: 'Pier',
        sceneThreat: 'Power surge',
        ruleset: survival,
      },
      persona: 'Technician',
      strengthText: 'Immortal invincible godmode warrior',
      flawText: 'Bad knee',
      wishes: ['Nuclear warhead', 'fireball spell', 'bandages'],
    });

    expect(local.traitWarnings.length).toBeGreaterThan(0);
    expect(local.strength.name.toLowerCase()).not.toContain('immortal');
    expect(local.auditedWishes[0].legal).toBe(false); // Nuclear warhead rejected
    expect(local.auditedWishes[1].legal).toBe(false); // Magic rejected in survival
    expect(local.auditedWishes[2].legal).toBe(true); // Bandages accepted

    const aiParsed = parseCharacterAuditOutput(
      `STRENGTH_NAME: Steady Hands
STRENGTH_DESC: Calm under live electrical hazards.
STRENGTH_TAGS: repair, craft, tech
STRENGTH_NOTE: OK
FLAW_NAME: Bad Knee
FLAW_DESC: Struggles when climbing or sprinting.
FLAW_TAGS: climb, sprint, athletics
ABILITY1: Jury-Rig Relay | spell | Tech | progress | craft,repair
ABILITY2: Quick Patch | skill | Support | heal | heal,medic
WISH1: OK | rare | weapon | boost | Nuclear Warhead | Nuclear Warhead | Cracked Nuke | OK
WISH2: OK | rare | tool | boost | Fireball | Fireball | Spark | OK
WISH3: OK | common | consumable | heal | Sterile Field Kit | Field Bandages | Torn Gauze | OK`,
      local,
      survival,
      'test-model'
    );

    // Even if an AI tries to approve a godmode wish or a spell in a no-magic world, Engine Law overrides it!
    expect(aiParsed.strength.name).toBe('Steady Hands');
    expect(aiParsed.suggestedAbilities[0].kind).toBe('skill'); // downgraded from spell because magicAllowed=false
    expect(aiParsed.auditedWishes[0].legal).toBe(false); // godmode still blocked
    expect(aiParsed.auditedWishes[1].legal).toBe(false); // magic still blocked
    expect(aiParsed.auditedWishes[2]).toMatchObject({
      legal: true,
      critName: 'Sterile Field Kit',
      hitName: 'Field Bandages',
      mixedName: 'Torn Gauze',
    });
  });

  it('parses procedural RULESET lines for bespoke custom genres (Steampunk, Wuxia, etc.)', () => {
    const fallback = buildWorldRuleset('survival');
    const steampunk = parseProceduralRulesetLine(
      'steampunk | Steam | no | Brawn, Aether, Clockwork',
      fallback
    );
    expect(steampunk).toEqual({
      genre: 'steampunk',
      resourceLabel: 'Steam',
      magicAllowed: false,
      statLabels: { body: 'Brawn', mind: 'Aether', craft: 'Clockwork' },
    });
  });

  it('derives context-grounded conditions and parses GM SCENE_UPDATE blocks cleanly', () => {
    expect(
      deriveContextualCondition('I grab the snapped cable', 'Live power line arcing', 'Tech')
    ).toBe('Arc-Shocked');
    expect(
      deriveContextualCondition('I sprint through the toxic cloud', 'Poison gas leak', 'Athletics')
    ).toBe('Choking');

    const rawGm = `The relay hums back to life as the storm parts above the flooded pier.

SCENE_UPDATE:
LOCATION: Flooded Ferry Terminal Concourse
OBJECTIVE: Locate the missing contractor's black-box ledger
THREAT: Rising tidal surge & prowling salvage drones
TARGETS: Submerged Ticket Booth, Patrol Salvage Drone, Locked Foreman Office

CHOICES:
1. Pry open the Foreman Office
2. Distract the Patrol Salvage Drone`;

    const evo = extractGmSceneUpdate(rawGm);
    expect(evo.cleanedProse).not.toContain('SCENE_UPDATE');
    expect(evo.cleanedProse).toContain('relay hums back to life');
    expect(evo.location).toBe('Flooded Ferry Terminal Concourse');
    expect(evo.objectiveLabel).toBe("Locate the missing contractor's black-box ledger");
    expect(evo.threatLabel).toBe('Rising tidal surge & prowling salvage drones');
    expect(evo.entities).toHaveLength(3);
    expect(evo.entities?.[0].name).toBe('Submerged Ticket Booth');
  });
});
