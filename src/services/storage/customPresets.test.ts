import { describe, expect, it } from 'vitest';
import { DEFAULT_GM_INSTRUCTIONS, type WorldPreset } from '../../data/presets';
import { ensureWorldSchema } from '../sim/worldSchema';
import { loadCustomPresets, mergeCustomPresetList, saveCustomPresets } from './localStore';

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

  it('preserves full world.schema when saving and reloading custom presets', () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as unknown as { window?: unknown }).window;
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };
    try {
      const schema = ensureWorldSchema({
        geography: {
          regionAnchor: 'Ohio River Quarantine',
          allowedPlaceTypes: ['Hospital', 'Pawn Shop'],
          forbiddenMotifs: ['No magic'],
          mapRoomCount: 22,
          mapMode: 'sandbox',
        },
        currency: {
          name: 'Cash',
          symbol: '$',
          startingBalance: 60,
          icon: { kind: 'emoji', value: '💵' },
        },
      });
      saveCustomPresets([
        {
          id: 'p-ohio',
          label: 'Ohio River Quarantine',
          tagline: 'Grounded survival',
          isCustom: true,
          world: {
            title: 'Ohio River Quarantine',
            location: 'Elmwood Heights',
            sceneThreat: 'Outbreak',
            setting: 'River city',
            openingScene: 'Sirens wail.',
            gmInstructions: DEFAULT_GM_INSTRUCTIONS,
            memoryNotes: '',
            schema,
          },
          openingChoices: {
            concrete: ['Barricade door', 'Check the hallway'],
            openEndedHint: 'Act',
          },
        },
      ]);

      const reloaded = loadCustomPresets();
      expect(reloaded).toHaveLength(1);
      expect(reloaded[0].world.schema?.geography?.regionAnchor).toBe('Ohio River Quarantine');
      expect(reloaded[0].world.schema?.geography?.mapRoomCount).toBe(22);
      expect(reloaded[0].world.schema?.currency?.name).toBe('Cash');
    } finally {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  });
});
