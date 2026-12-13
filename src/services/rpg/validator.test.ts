import { describe, expect, it } from 'vitest';
import { isBrokenChoiceText, trimAtWordBoundary, validateGmOutput } from './validator';

describe('GM output validator & choice sanitizer', () => {
  it('rejects prompt-echo outputs like CHAOS/PARTY/PINNED STORY MEMORY', () => {
    const poisoned = `[Attempted Action by Patrick] <Concrete risky or tactical option, 6-14 words>
CHAOS (CONFLICT):
- Round: 8
PARTY (1 HUMAN PLAYER):
- Patrick [@Patz] (HP 6/6)
PINNED STORY MEMORY:
- The tunnel company sent a contractor in 2034.`;

    const res = validateGmOutput({
      rawText: poisoned,
      participantNames: ['Patrick'],
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toBeTruthy();
  });

  it('rejects choices-only responses with no narrative prose', () => {
    const choicesOnly = `CHOICES:
1. Grab the nearby pipe and make a frantic dash toward harbor district.
2. Attempt to improvise using available materials for another quick fix.
3. Open-ended: Create a makeshift shield with surrounding debris.`;

    const res = validateGmOutput({
      rawText: choicesOnly,
      participantNames: ['Patrick'],
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('CHOICES');
  });

  it('rejects template placeholder leaks and meta-commentary', () => {
    expect(isBrokenChoiceText('<Concrete risky or tactical option, 6-14 words>')).toBe(true);
    expect(
      isBrokenChoiceText(
        '(Or something like that. Wait, the user said the previous output was good?)'
      )
    ).toBe(true);
    expect(isBrokenChoiceText('Cut the live relay cable before it arcs across the pier')).toBe(
      false
    );

    const leaked = validateGmOutput({
      rawText:
        'Rain hammers the rusted relay tower while Patrick braces his boots against the concrete pier and waits for <Concrete risky or tactical option, 6-14 words> to happen next in the storm.',
      participantNames: ['Patrick'],
    });
    expect(leaked.valid).toBe(false);
  });

  it('accepts valid grounded narration and trims fallback strings cleanly on word boundaries', () => {
    const good = `Lightning cracks over Harbor Town as Patrick wedged the spliced cable into the relay junction. Blue sparks hiss against the wet concrete, steadying the orbital beacon into a clear distress pulse while the loose overhead line groans under the gale.

CHOICES:
1. Anchor the frayed overhead power line before it snaps across the pier
2. Trace the stabilized distress frequency toward the flooded ferry terminal
3. Open-ended: Radio the orbital caller directly or check your remaining gear`;

    const res = validateGmOutput({
      rawText: good,
      participantNames: ['Patrick'],
    });
    expect(res.valid).toBe(true);
    expect(res.parsed.content).toContain('Lightning cracks over Harbor Town');
    expect(res.parsed.choices).toHaveLength(3);
    expect(res.parsed.choices[0].text).toContain('Anchor the frayed overhead power line');

    expect(
      trimAtWordBoundary(
        '"A derelict coastal town where a local hospital roof has been torn by hurricane debris"',
        42
      )
    ).toBe('A derelict coastal town where a local');
  });
});
