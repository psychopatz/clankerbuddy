import { describe, expect, it } from 'vitest';
import { buildAvatarPrompt, buildSceneImagePrompt, normalizeImageBaseUrl } from './client';

describe('image client helpers', () => {
  it('normalizes trailing slashes from image base URLs', () => {
    expect(normalizeImageBaseUrl('https://api.openai.com/v1///')).toBe('https://api.openai.com/v1');
  });

  it('builds avatar prompts from profile name/persona or custom prompt override', () => {
    const autoPrompt = buildAvatarPrompt('Kael', 'Cyberpunk deck runner with neon visor');
    expect(autoPrompt).toContain('Kael');
    expect(autoPrompt).toContain('Cyberpunk deck runner');

    const custom = buildAvatarPrompt('Kael', 'Deck runner', 'armored dwarf blacksmith with glowing axe');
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
