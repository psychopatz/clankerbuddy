import { describe, expect, it } from 'vitest';
import { DEFAULT_GM_INSTRUCTIONS, type WorldPreset } from '../../data/presets';
import { mergeCustomPresetList } from './localStore';

describe('custom scenario presets', () => {
  it('merges saved custom presets into Quick Presets without duplicate titles', () => {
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

    const list3 = mergeCustomPresetList(list2, makePreset('c3', 'brasshaven'));
    expect(list3).toHaveLength(2);
    expect(list3[0].id).toBe('c3');
    expect(list3[1].id).toBe('c2');
  });
});
