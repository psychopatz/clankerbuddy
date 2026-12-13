import { describe, expect, it } from 'vitest';
import { isAnonymousHordeKey, normalizeHordeApiKey } from '../horde/auth';
import {
  buildAvatarPrompt,
  buildCompatibleImageLanes,
  buildSceneImagePrompt,
  normalizeImageBaseUrl,
} from './client';

describe('image client & Horde auth helpers', () => {
  it('normalizes 00000 and blank Horde keys to canonical 0000000000', () => {
    expect(normalizeHordeApiKey('')).toBe('0000000000');
    expect(normalizeHordeApiKey('00000')).toBe('0000000000');
    expect(normalizeHordeApiKey('0000000000')).toBe('0000000000');
    expect(isAnonymousHordeKey('00000')).toBe(true);
    expect(normalizeHordeApiKey('my-secret-key-123')).toBe('my-secret-key-123');
    expect(isAnonymousHordeKey('my-secret-key-123')).toBe(false);
  });

  it('splits live Horde models into parameter-compatible Turbo + SD 1.5 racing lanes', () => {
    const liveModels = [
      { name: 'Anima-Turbo-v1.1', count: 2, eta: 20 },
      { name: 'Z-Image-Turbo', count: 3, eta: 90 },
      { name: 'Dreamshaper', count: 1, eta: 110 },
      { name: 'AbsoluteReality', count: 1, eta: 150 },
      { name: 'AlbedoBase XL (SDXL)', count: 2, eta: 200 },
    ];

    const lanes = buildCompatibleImageLanes(liveModels, {
      aspect: 'scene',
      anonymous: true,
    });

    expect(lanes).toHaveLength(2);
    expect(lanes[0]).toMatchObject({
      id: 'turbo',
      steps: 8,
      cfgScale: 2,
      models: ['Anima-Turbo-v1.1', 'Z-Image-Turbo'],
    });
    expect(lanes[1]).toMatchObject({
      id: 'sd15',
      steps: 20,
      cfgScale: 7,
      models: ['Dreamshaper', 'AbsoluteReality'],
    });
  });

  it('normalizes trailing slashes from image base URLs', () => {
    expect(normalizeImageBaseUrl('https://api.openai.com/v1///')).toBe('https://api.openai.com/v1');
  });

  it('builds avatar prompts from profile name/persona or custom prompt override', () => {
    const autoPrompt = buildAvatarPrompt('Kael', 'Cyberpunk deck runner with neon visor');
    expect(autoPrompt).toContain('Kael');
    expect(autoPrompt).toContain('Cyberpunk deck runner');

    const custom = buildAvatarPrompt(
      'Kael',
      'Deck runner',
      'armored dwarf blacksmith with glowing axe'
    );
    expect(custom).toContain('armored dwarf blacksmith');
    expect(custom).not.toContain('Deck runner');
  });

  it('builds scene prompts from world context or custom prompt', () => {
    const prompt = buildSceneImagePrompt(
      {
        title: 'Ashen Frontier',
        location: 'Crossroads Tavern',
        setting: 'Dark fantasy ash wastes',
        sceneThreat: 'Storm outside',
      },
      'Rain hisses against the hot stones of the tavern.'
    );
    expect(prompt).toContain('Crossroads Tavern');
    expect(prompt).toContain('Rain hisses against the hot stones');

    const custom = buildSceneImagePrompt(
      { title: 'X', location: 'Y', setting: 'Z', sceneThreat: '' },
      'ignored',
      'a colossal clockwork dragon sleeping inside a library'
    );
    expect(custom).toContain('colossal clockwork dragon');
    expect(custom).not.toContain('ignored');
  });
});
