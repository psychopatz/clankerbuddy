import { describe, expect, it } from 'vitest';
import type { CampaignNpc, CharacterProfile } from '../../types/rpg';
import {
  applyNpcSocialReaction,
  extractFallbackNpcSpeech,
  getNpcMoodForActor,
  getNpcTrustForActor,
  normalizeSpeechForSentiment,
} from './socialFeelings';

function makePlayer(id: string, name: string): CharacterProfile {
  return {
    accountId: id,
    peerId: id,
    handle: name.toLowerCase(),
    name,
    persona: 'Survivor',
    role: 'host',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 4,
    maxEnergy: 4,
    condition: 'Healthy',
    inventory: [],
    gear: [],
    abilities: [],
  };
}

describe('socialFeelings (3-layer semantic & multi-actor NPC feelings)', () => {
  it('handles misspellings/slang and isolates per-player trust & moods in multiplayer', () => {
    expect(normalizeSpeechForSentiment('fuk u btch sry ment luv')).toContain('fuck');
    expect(normalizeSpeechForSentiment('fuk u btch sry ment luv')).toContain('bitch');

    const bob = makePlayer('acc-bob', 'Bob');
    const alice = makePlayer('acc-alice', 'Alice');
    const rebecca: CampaignNpc = {
      id: 'npc-reb',
      name: 'Rebecca',
      role: 'Scout',
      gender: 'female',
      stance: 'neutral',
      trust: 10,
      alive: true,
    };

    // Bob insults Rebecca with typos -> Rebecca is FURIOUS at Bob (Trust drops sharply)
    const r1 = applyNpcSocialReaction({
      npcs: [rebecca],
      targetNameOrId: 'Rebecca',
      actor: bob,
      text: 'shut up you btch, fuk off',
      clockTotalMinutes: 600,
    });
    expect(r1.sentiment?.mood).toBe('furious');
    expect(getNpcTrustForActor(r1.npcs[0], bob.accountId)).toBeLessThan(0);
    expect(getNpcMoodForActor(r1.npcs[0], bob.accountId).mood).toBe('furious');

    // Alice speaks kindly to Rebecca -> Rebecca stays WARM/GRATEFUL toward Alice while STILL furious at Bob!
    const r2 = applyNpcSocialReaction({
      npcs: r1.npcs,
      targetNameOrId: 'Rebecca',
      actor: alice,
      text: 'thx for watching the street, are you okay?',
      clockTotalMinutes: 602,
    });
    expect(getNpcMoodForActor(r2.npcs[0], alice.accountId).mood).toBe('grateful');
    expect(getNpcTrustForActor(r2.npcs[0], alice.accountId)).toBeGreaterThan(10);
    // Bob is STILL in the doghouse!
    expect(getNpcMoodForActor(r2.npcs[0], bob.accountId).mood).toBe('furious');
    expect(getNpcTrustForActor(r2.npcs[0], bob.accountId)).toBeLessThan(0);

    // Crude remark to a stranger offends them
    const r3 = applyNpcSocialReaction({
      npcs: [rebecca],
      targetNameOrId: 'Rebecca',
      actor: bob,
      text: 'i ment do you have a lovelife? have you tried sex? fuck?',
      clockTotalMinutes: 605,
    });
    expect(r3.sentiment?.mood).toBe('offended');
    expect(r3.sentiment?.trustDelta).toBeLessThan(0);
  });

  it('recovers NPC speech into a dedicated bubble when the LLM omits [NPC_REPLY:]', () => {
    const raw =
      'Kestrel narrows her eyes and steps back. "Watch your mouth, Patz. Ask me that again and you can find your own way out." Her jaw tightens.';
    const recovered = extractFallbackNpcSpeech(raw, 'Kestrel');
    expect(recovered).not.toBeNull();
    expect(recovered?.npcLine).toContain('Watch your mouth, Patz');
    expect(recovered?.remainingProse).toContain('Kestrel narrows her eyes');
    expect(recovered?.remainingProse).not.toContain('Watch your mouth');
  });
});
