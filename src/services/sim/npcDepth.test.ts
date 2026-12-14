import { describe, expect, it } from 'vitest';
import type { CampaignNpc, CharacterProfile } from '../../types/rpg';
import { extractGmSceneUpdate } from '../rpg/director';
import {
  computeFollowerSkillAssist,
  executeNpcRoomService,
  formatRoomNpcsForPrompt,
  NPC_SERVICE_COOLDOWN_MINUTES,
} from './npcs';
import { applyNpcSocialReaction, isNpcSecretsKnownByActor } from './socialFeelings';

function makeActor(overrides?: Partial<CharacterProfile>): CharacterProfile {
  return {
    accountId: 'acc-p1',
    peerId: 'peer-1',
    name: 'Patz',
    handle: 'patz',
    persona: 'Cautious ranger',
    color: '#f59e0b',
    role: 'host',
    occupation: 'ranger',
    stats: { body: 1, mind: 1, craft: 1 },
    hp: 60,
    maxHp: 100,
    energy: 10,
    maxEnergy: 10,
    condition: 'Injured',
    wallet: 50,
    gear: [
      {
        id: 'g-jacket',
        name: 'Heavy Jacket',
        kind: 'clothing',
        effect: 'utility',
        tags: ['clothing'],
        condition: 45,
      },
    ],
    inventory: ['Heavy Jacket'],
    abilities: [],
    currentNodeId: 'n1',
    ...overrides,
  };
}

function makeNpc(overrides?: Partial<CampaignNpc>): CampaignNpc {
  return {
    id: 'npc-doc',
    name: 'Dr. Evelyn',
    role: 'Field Medic',
    gender: 'female',
    stance: 'neutral',
    trust: 10,
    alive: true,
    homeNodeId: 'n1',
    currentNodeId: 'n1',
    health: 100,
    ...overrides,
  };
}

describe('v0.15.0 NPC Traits, Capabilities, Secrets Fog-of-War & Balanced Services', () => {
  it('scales speech sentiment by NPC traits (Hot-Tempered vs Empathetic)', () => {
    const actor = makeActor();
    const calmNpc = makeNpc({ id: 'npc-calm', traits: ['Steady Nerves'], flaw: 'Overworked' });
    const hotNpc = makeNpc({ id: 'npc-hot', traits: ['Steady Nerves'], flaw: 'Hot-Tempered' });

    const rCalm = applyNpcSocialReaction({
      npcs: [calmNpc],
      targetNameOrId: 'npc-calm',
      actor,
      text: 'Shut up you asshole, fuck off!',
    });
    const rHot = applyNpcSocialReaction({
      npcs: [hotNpc],
      targetNameOrId: 'npc-hot',
      actor,
      text: 'Shut up you asshole, fuck off!',
    });

    expect(rHot.sentiment!.trustDelta).toBeLessThan(rCalm.sentiment!.trustDelta);
  });

  it('masks NPC secrets until personal conversation, open_rapport, or NPC_SECRET_REVEALED', () => {
    const actor = makeActor();
    const npc = makeNpc({
      metByAccount: { [actor.accountId]: true },
      nameKnownByAccount: { [actor.accountId]: true },
    });

    expect(isNpcSecretsKnownByActor(npc, actor.accountId)).toBe(false);

    const asked = applyNpcSocialReaction({
      npcs: [npc],
      targetNameOrId: 'Dr. Evelyn',
      actor,
      text: 'Why are you here? What drives you to keep this clinic running?',
    });
    expect(asked.secretsRevealed).toBe(true);
    expect(isNpcSecretsKnownByActor(asked.matchedNpc!, actor.accountId)).toBe(true);

    const parsed = extractGmSceneUpdate(
      'She sighs and admits her brother is missing.\n\nDIRECTOR:\nNPC_SECRET_REVEALED: Dr. Evelyn'
    );
    expect(parsed.npcSecretsRevealed).toEqual(['Dr. Evelyn']);
  });

  it('caps follower skill assist at +1, refuses when furious, and backfires when Clumsy on stealth', () => {
    const actor = makeActor();
    const med1 = makeNpc({
      id: 'f1',
      name: 'Evelyn',
      followingAccountId: actor.accountId,
      skills: { firstAid: 3 },
    });
    const med2 = makeNpc({
      id: 'f2',
      name: 'Clara',
      followingAccountId: actor.accountId,
      skills: { firstAid: 4 },
    });

    // Strict +1 cap even with two Lv3+ medics
    const capped = computeFollowerSkillAssist({
      npcs: [med1, med2],
      actor,
      nodeId: 'n1',
      skillId: 'firstAid',
    });
    expect(capped.modifier).toBe(1);

    // Furious follower refuses to assist
    const furiousMed = makeNpc({
      id: 'f3',
      name: 'Evelyn',
      followingAccountId: actor.accountId,
      skills: { firstAid: 3 },
      moodByAccount: { [actor.accountId]: { mood: 'furious' } },
    });
    const refused = computeFollowerSkillAssist({
      npcs: [furiousMed],
      actor,
      nodeId: 'n1',
      skillId: 'firstAid',
    });
    expect(refused.modifier).toBe(0);

    // Clumsy follower imposes -1 on stealth
    const clumsyScout = makeNpc({
      id: 'f4',
      name: 'Gus',
      followingAccountId: actor.accountId,
      flaw: 'Clumsy',
      skills: { stealth: 2 },
    });
    const backfire = computeFollowerSkillAssist({
      npcs: [clumsyScout],
      actor,
      nodeId: 'n1',
      skillId: 'stealth',
    });
    expect(backfire.modifier).toBe(-1);
  });

  it('executes balanced NPC room services with currency cost, 4h cooldown, and compact prompt serialization', () => {
    const actor = makeActor();
    const mech = makeNpc({
      id: 'npc-mech',
      name: 'Carlos',
      role: 'Hardware Mechanic',
      skills: { mechanics: 3 },
      nameKnownByAccount: { [actor.accountId]: true },
    });

    const rep = executeNpcRoomService({
      actor,
      npcs: [mech],
      npcId: 'npc-mech',
      serviceKind: 'repair',
      playerNodeId: 'n1',
      clockTotalMinutes: 600,
    });
    expect(rep.ok).toBe(true);
    expect(rep.actor.gear[0].condition).toBe(100);
    expect(rep.minutesSpent).toBe(35);
    expect(rep.noiseAdded).toBe(18);
    expect(rep.npcs[0].serviceCooldownUntilMinute).toBe(600 + NPC_SERVICE_COOLDOWN_MINUTES);

    // Immediate repeat is blocked by 4h cooldown
    const repeat = executeNpcRoomService({
      actor: { ...rep.actor, gear: [{ ...rep.actor.gear[0], condition: 50 }] },
      npcs: rep.npcs,
      npcId: 'npc-mech',
      serviceKind: 'repair',
      playerNodeId: 'n1',
      clockTotalMinutes: 635,
    });
    expect(repeat.ok).toBe(false);
    expect(repeat.error).toContain('cooldown');

    // Prompt serialization includes compact Voice, Traits, Skills & Drive
    const lines = formatRoomNpcsForPrompt(rep.npcs, 'n1', undefined, [actor]);
    expect(lines[0]).toContain('Voice:');
    expect(lines[0]).toContain('mechanics Lv3');
    expect(lines[0]).toContain('Drive:');
  });
});
