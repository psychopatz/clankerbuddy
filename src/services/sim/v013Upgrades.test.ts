import { describe, expect, it } from 'vitest';
import type { CampaignMap, CampaignNpc, CharacterProfile, WorldConfig } from '../../types/rpg';
import { extractGmSceneUpdate } from '../rpg/director';
import { resolveTurnIntent } from '../rpg/targetResolver';
import { formatRoomNpcsForPrompt } from './npcs';
import {
  applyNpcSocialReaction,
  getNpcDisplayNameForActor,
  getNpcRelationshipForActor,
  isNpcMetByActor,
  markRoomNpcsMet,
} from './socialFeelings';
import { movePlayerToRoom } from './worldGraph';
import { checkForecastAccess } from './worldSchema';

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
    hp: 100,
    maxHp: 100,
    energy: 10,
    maxEnergy: 10,
    condition: 'Healthy',
    gear: [],
    inventory: [],
    abilities: [],
    currentNodeId: 'n1',
    ...overrides,
  };
}

function makeNpc(overrides?: Partial<CampaignNpc>): CampaignNpc {
  return {
    id: 'npc-1',
    name: 'Bramwell',
    role: 'Caravan Peddler',
    gender: 'male',
    personality: 'Weary tinker',
    stance: 'neutral',
    trust: 10,
    alive: true,
    homeNodeId: 'n1',
    currentNodeId: 'n1',
    ...overrides,
  };
}

function makeMap(): CampaignMap {
  return {
    source: 'procedural',
    goalSummary: 'Survive the outbreak',
    activeNodeId: 'n1',
    nodes: [
      {
        id: 'n1',
        title: 'Quiet Suburban House',
        summary: 'A dimly lit home.',
        kind: 'start',
        layer: 0,
        lane: 0,
        nextNodeIds: ['n2', 'n3'],
        visited: true,
        cleared: false,
        progressMax: 2,
        objectiveLabel: 'Search the house',
        threatLabel: 'Quiet',
        entities: [],
        exits: [
          {
            toNodeId: 'n2',
            label: 'Moss-Slick Stairwell',
            passageLabel: 'Moss-Slick Stairwell',
            discovered: true,
            locked: false,
            unlocked: true,
          },
          {
            toNodeId: 'n3',
            label: 'Sealed Vault Hatch',
            passageLabel: 'Sealed Vault Hatch',
            discovered: true,
            locked: true,
            unlocked: false,
            requiredKeyId: 'key-vault',
            requiredKeyName: 'Brass Vault Key',
            puzzleHint: 'Sealed tight — requires Brass Vault Key.',
          },
        ],
      },
      {
        id: 'n2',
        title: 'Elmwood Civic Center',
        summary: 'Overturned desks.',
        kind: 'loot',
        layer: 1,
        lane: 0,
        nextNodeIds: [],
        visited: false,
        cleared: false,
        progressMax: 2,
        objectiveLabel: 'Find meds',
        threatLabel: 'Guards',
        entities: [],
        exits: [],
      },
      {
        id: 'n3',
        title: 'Underground Bunker',
        summary: 'Reinforced concrete shelter.',
        kind: 'camp',
        layer: 1,
        lane: 1,
        nextNodeIds: [],
        visited: false,
        cleared: false,
        progressMax: 2,
        objectiveLabel: 'Secure bunker',
        threatLabel: 'Quiet',
        entities: [],
        exits: [],
      },
    ],
  };
}

describe('v0.13.0 NPC Fog-of-War, Identity Reveal & 4-Axis Relationships', () => {
  it('hides unmet NPCs and masks real name as Stranger (Role) until introduced', () => {
    const actor = makeActor();
    const npc = makeNpc({ currentNodeId: 'n2' });

    expect(isNpcMetByActor(npc, actor.accountId)).toBe(false);
    expect(getNpcDisplayNameForActor(npc, actor.accountId)).toBe('Stranger (Caravan Peddler)');

    // Entering the NPC's room marks them met, but still masks their real name until asked!
    const afterMeet = markRoomNpcsMet([npc], 'n2', actor.accountId)!;
    expect(isNpcMetByActor(afterMeet[0], actor.accountId)).toBe(true);
    expect(getNpcDisplayNameForActor(afterMeet[0], actor.accountId)).toBe(
      'Stranger (Caravan Peddler)'
    );

    // Prompt serialization withholds real name so the LLM cannot spoil it
    const promptLines = formatRoomNpcsForPrompt(afterMeet, 'n2', undefined, [actor]);
    expect(promptLines[0]).toContain('Stranger (Caravan Peddler)');
    expect(promptLines[0]).not.toContain('Bramwell');
    expect(promptLines[0]).toContain('NAME NOT YET SHARED');
  });

  it('auto-reveals NPC name when asked and updates 4-axis relationship + phase', () => {
    const actor = makeActor();
    const npc = makeNpc({ metByAccount: { [actor.accountId]: true } });

    const res = applyNpcSocialReaction({
      npcs: [npc],
      targetNameOrId: 'Stranger (Caravan Peddler)',
      actor,
      text: 'Hey there, what is your name? Thanks for the help!',
    });

    expect(res.nameRevealed).toBe(true);
    expect(getNpcDisplayNameForActor(res.matchedNpc!, actor.accountId)).toBe('Bramwell');

    const rel = getNpcRelationshipForActor(res.matchedNpc!, actor.accountId);
    expect(rel.warmth).toBeGreaterThan(0);
    expect(rel.respect).toBeGreaterThan(0);
    expect(rel.topics).toContain('kindness');

    // Insult spikes tension and moves phase to strained
    const insultRes = applyNpcSocialReaction({
      npcs: res.npcs,
      targetNameOrId: 'Bramwell',
      actor,
      text: 'Shut up you asshole, fuck off!',
    });
    const relAfter = getNpcRelationshipForActor(insultRes.matchedNpc!, actor.accountId);
    expect(relAfter.tension).toBeGreaterThan(20);
    expect(relAfter.trust).toBeLessThan(rel.trust);
  });

  it('parses NPC_INTRODUCED from GM director blocks', () => {
    const parsed = extractGmSceneUpdate(
      'The peddler wipes his hands and nods.\n\nDIRECTOR:\nNPC_INTRODUCED: Bramwell\nTIME_MINS: 8'
    );
    expect(parsed.npcIntroduced).toEqual(['Bramwell']);
    expect(parsed.timeMinutes).toBe(8);
  });
});

describe('v0.13.0 Unified exit.passageLabel & Locked/Gated Travel Pipeline', () => {
  it('matches both unlocked and locked discovered passageLabels in natural language', () => {
    const map = makeMap();
    const actor = makeActor();

    const unlockedIntent = resolveTurnIntent({
      kind: 'action',
      text: 'I go to the moss-slick stairwell',
      map,
      actor,
      participants: { [actor.accountId]: actor },
    });
    expect(unlockedIntent.travelTargetNodeId).toBe('n2');

    const lockedIntent = resolveTurnIntent({
      kind: 'action',
      text: 'enter the sealed vault hatch',
      map,
      actor,
      participants: { [actor.accountId]: actor },
    });
    expect(lockedIntent.travelTargetNodeId).toBe('n3');
  });

  it('blocks locked exit with exact key hint when missing key, and auto-unlocks when carrying key', () => {
    const map = makeMap();
    const actorWithoutKey = makeActor();
    const blocked = movePlayerToRoom({ map, actor: actorWithoutKey, toNodeId: 'n3' });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain('Brass Vault Key');

    const actorWithKey = makeActor({
      gear: [
        {
          id: 'g-key',
          name: 'Brass Vault Key',
          kind: 'key',
          effect: 'utility',
          tags: ['key'],
          keyId: 'key-vault',
        },
      ],
    });
    const unlocked = movePlayerToRoom({ map, actor: actorWithKey, toNodeId: 'n3' });
    expect(unlocked.ok).toBe(true);
    expect(unlocked.enteredNode?.id).toBe('n3');
    const updatedExit = unlocked.map.nodes
      .find((n) => n.id === 'n1')
      ?.exits?.find((e) => e.toNodeId === 'n3');
    expect(updatedExit?.unlocked).toBe(true);
  });
});

describe('v0.13.0 Scenario-Agnostic Constrained Weather Forecast', () => {
  it('gates forecasts by scenario-authored device, ability, or meter cost', () => {
    const fantasyWorld = {
      title: 'Arcane Frontier',
      ruleset: { genre: 'fantasy' },
      schema: {
        schemaVersion: 1,
        meters: [
          {
            id: 'mana',
            label: 'Mana',
            description: 'Arcane pool',
            colorHex: '#8b5cf6',
            min: 0,
            max: 100,
            initial: 30,
            polarity: 'higher_good',
            driftPerHour: 5,
          },
        ],
        forecastAccess: {
          label: 'Clairvoyance',
          horizonHours: 10,
          requiredFlagOrAbility: 'clairvoyance',
          meterCost: { meterId: 'mana', cost: 10 },
          lockedHint: 'Learn Clairvoyance to foresee 10 hours of sky.',
        },
      },
    } as unknown as WorldConfig;

    const mundaneActor = makeActor({ customMeters: { mana: 30 } });
    const locked = checkForecastAccess(fantasyWorld, mundaneActor, null);
    expect(locked.unlocked).toBe(false);
    expect(locked.config.horizonHours).toBe(10);

    const mageActor = makeActor({
      customMeters: { mana: 30 },
      abilities: [
        {
          id: 'ab-clair',
          name: 'Clairvoyance',
          kind: 'spell',
          category: 'magic',
          cost: 10,
          bonus: 1,
          effect: 'utility',
          tags: ['magic'],
        },
      ],
    });
    const unlocked = checkForecastAccess(fantasyWorld, mageActor, null);
    expect(unlocked.unlocked).toBe(true);
    expect(unlocked.requiresCastCost).toBe(true);
    expect(unlocked.canAffordCost).toBe(true);
  });
});
