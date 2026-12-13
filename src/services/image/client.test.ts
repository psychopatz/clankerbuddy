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

  it('ranks compatible Horde lanes dynamically by lowest ETA and drops 1000s+ congested models', () => {
    const liveModels = [
      { name: 'Unstable Diffusers XL', count: 1, jobs: 0, eta: 0 },
      { name: 'Pony Realism', count: 1, jobs: 2, eta: 63 },
      { name: 'Anima-Turbo-v1.1', count: 2, jobs: 15, eta: 51 },
      { name: 'Z-Image-Turbo', count: 3, jobs: 324, eta: 1203 },
      { name: 'Dreamshaper', count: 1, jobs: 14, eta: 302 },
      { name: 'AbsoluteReality', count: 1, jobs: 17, eta: 232 },
    ];

    const lanes = buildCompatibleImageLanes(liveModels, {
      aspect: 'avatar',
      anonymous: true,
    });

    expect(lanes).toHaveLength(2);
    // SDXL (0s ETA) + Turbo (51s ETA) beat congested SD1.5 (232s ETA)
    expect(lanes[0]).toMatchObject({
      id: 'sdxl',
      steps: 14,
      cfgScale: 6.5,
      models: ['Unstable Diffusers XL', 'Pony Realism'],
    });
    expect(lanes[1]).toMatchObject({
      id: 'turbo',
      steps: 6,
      cfgScale: 2,
      // Congested 1203s Z-Image-Turbo is excluded because fast Anima-Turbo is online!
      models: ['Anima-Turbo-v1.1'],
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
