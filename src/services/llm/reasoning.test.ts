import { describe, expect, it } from 'vitest';
import { validateGmOutput } from '../rpg/validator';
import { extractReasoningAndContent } from './reasoning';

describe('<think> & reasoning extraction', () => {
  it('strips closed <think> and <thought> blocks while preserving clean prose and trace', () => {
    const raw = `<think>
The player missed a Stealth check, so the void-leech hears them without dealing HP damage.
</think>

The rusted floorboards groan beneath your boots as the void-leech swivels its lantern-pale head toward the shattered window frame.

CHOICES:
1. [ROLL: 3d6 | Athletics] Vault across the gap toward the keeper's desk
2. [ROLL: 2d6 | Stealth] Drop flat behind the overturned chest
3. [SAFE] Open-ended: Signal your partner or ready an item`;

    const res = extractReasoningAndContent(raw);
    expect(res.isThinkingOpen).toBe(false);
    expect(res.reasoning).toContain('missed a Stealth check');
    expect(res.content).not.toContain('<think>');
    expect(res.content).toContain('rusted floorboards groan');

    const validated = validateGmOutput({ rawText: raw, participantNames: ['Pats'] });
    expect(validated.valid).toBe(true);
    expect(validated.parsed.content).not.toContain('<think>');
    expect(validated.parsed.choices).toHaveLength(3);
  });

  it('detects unclosed mid-stream <think> blocks and rejects thinking-only cutoffs in validator', () => {
    const midStream = '<think>Analyzing round 5 tension and lighthouse layout...';
    const split = extractReasoningAndContent(midStream);
    expect(split.isThinkingOpen).toBe(true);
    expect(split.content).toBe('');
    expect(split.reasoning).toContain('Analyzing round 5');

    const validated = validateGmOutput({ rawText: midStream, participantNames: ['Pats'] });
    expect(validated.valid).toBe(false);
    expect(validated.reason).toContain('<think>');
  });

  it('handles orphan </think> tags and combines external reasoning_content cleanly', () => {
    const raw = 'Thinking through the encounter pacing first.\n</think>\nA cold gust sweeps across the gallery.';
    const res = extractReasoningAndContent(raw, 'External trace line.');
    expect(res.content).toBe('A cold gust sweeps across the gallery.');
    expect(res.reasoning).toContain('External trace line.');
    expect(res.reasoning).toContain('Thinking through the encounter pacing first.');
  });
});
