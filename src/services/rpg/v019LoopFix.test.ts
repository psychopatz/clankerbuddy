import { describe, expect, it } from 'vitest';
import type { CharacterProfile, StoryEntry, WorldConfig } from '../../types/rpg';
import { buildRpgPrompt } from '../llm/promptBuilder';
import { inspectActionCapabilities } from './loadout';
import { inferWorldGenre, resolveWorldRuleset } from './ruleset';

const ohioQuarantineWorld: WorldConfig = {
  title: 'Ohio River Quarantine',
  location: 'Quiet Suburban House, Elmwood Heights',
  sceneThreat: 'A dead-eyed neighbor shuffles toward the front door.',
  setting:
    'A grounded, no-magic zombie outbreak has swallowed a Kentucky-style river city of about 300,000 people. The military quarantine has collapsed.',
  openingScene: 'Sirens wail across the river.',
  gmInstructions: 'Be grounded and concise.',
  memoryNotes: '',
  gameMode: 'round_robin',
  triggerMode: 'all_acted',
  turnTimerSec: 90,
  maxTurnChars: 350,
  roomLocked: false,
  campaignMap: {
    source: 'procedural',
    activeNodeId: 'node-house',
    goalSummary: 'Survive and escape the quarantine.',
    nodes: [
      {
        id: 'node-house',
        layer: 0,
        lane: 0,
        title: 'Quiet Suburban House',
        summary: 'A dim suburban house with locked windows.',
        objectiveLabel: 'Secure the house',
        threatLabel: 'Infected outside',
        entities: [],
        progressMax: 2,
        kind: 'camp',
        visited: true,
        cleared: true,
        nextNodeIds: ['node-garage'],
        enemies: [],
      },
      {
        id: 'node-garage',
        layer: 1,
        lane: 0,
        title: 'Elmwood Heights Garage',
        summary: 'A cramped two-car garage smelling of motor oil.',
        objectiveLabel: 'Clear the garage',
        threatLabel: 'Shambler Horde',
        entities: [],
        progressMax: 3,
        kind: 'monster',
        visited: true,
        cleared: false,
        nextNodeIds: ['node-house'],
        enemies: [
          {
            id: 'enemy-shambler',
            name: 'Shambler Horde',
            vitality: 2,
            maxVitality: 3,
            threatLevel: 2,
            defeated: false,
            signatureMoves: ['Grasping Clutch'],
          },
        ],
      },
    ],
  },
};

const patzProfile: CharacterProfile = {
  accountId: 'acct-patz',
  peerId: 'peer-patz',
  handle: 'Patz',
  name: 'Patz',
  persona: 'ER Nurse',
  role: 'host',
  color: '#38bdf8',
  hp: 100,
  maxHp: 100,
  energy: 100,
  maxEnergy: 100,
  condition: 'Healthy',
  inventory: ['Crowbar', 'Bandages'],
  gear: [
    {
      id: 'item-bandage',
      name: 'Improvised Bandage',
      kind: 'consumable',
      effect: 'heal',
      uses: 1,
      tags: ['medical'],
    },
    {
      id: 'item-crowbar',
      name: 'Steel Crowbar',
      kind: 'weapon',
      effect: 'damage',
      tags: ['melee'],
    },
  ],
  abilities: [
    {
      id: 'ab-ember',
      name: 'Ember Bolt',
      kind: 'spell',
      cost: 1,
      category: 'Combat',
      bonus: 2,
      effect: 'boost',
      tags: ['fire', 'spell'],
    },
  ],
  currentNodeId: 'node-garage',
};

const ffProfile: CharacterProfile = {
  accountId: 'acct-ff',
  peerId: 'peer-ff',
  handle: 'sadasd',
  name: 'ff',
  persona: 'Auto Mechanic',
  role: 'guest',
  color: '#a78bfa',
  hp: 100,
  maxHp: 100,
  energy: 100,
  maxEnergy: 100,
  condition: 'Healthy',
  inventory: ['Sledgehammer'],
  gear: [],
  abilities: [],
  currentNodeId: 'node-house',
};

describe('v0.19.0 loop, genre, loadout & spatial lock fixes', () => {
  it('classifies no-magic zombie outbreak worlds as survival with magicAllowed=false', () => {
    const genre = inferWorldGenre(ohioQuarantineWorld);
    const ruleset = resolveWorldRuleset(ohioQuarantineWorld);

    expect(genre).toBe('survival');
    expect(ruleset.genre).toBe('survival');
    expect(ruleset.magicAllowed).toBe(false);
    expect(ruleset.resourceLabel).toBe('Stamina');
  });

  it('does not auto-fire unrelated abilities on generic strike text unless explicitly named', () => {
    const fantasyWorld: WorldConfig = {
      ...ohioQuarantineWorld,
      title: 'Ashen Keep',
      setting: 'High fantasy realm of ancient arcane magic and enchanted blades.',
    };

    const fistCheck = inspectActionCapabilities({
      content: 'Strike Shambler Horde directly with my fist',
      player: patzProfile,
      world: fantasyWorld,
    });
    expect(fistCheck.linkedAbility).toBeNull();

    const explicitSpellCheck = inspectActionCapabilities({
      content: 'I cast Ember Bolt at Shambler Horde',
      player: patzProfile,
      world: fantasyWorld,
    });
    expect(explicitSpellCheck.linkedAbility?.name).toBe('Ember Bolt');

    const noMagicSpellCheck = inspectActionCapabilities({
      content: 'I cast Ember Bolt at Shambler Horde',
      player: patzProfile,
      world: ohioQuarantineWorld,
    });
    expect(noMagicSpellCheck.status).toBe('no_magic');
  });

  it('partitions split-party rooms, locks GM spotlight to acting room, and omits CHOICES directive', () => {
    const entries: StoryEntry[] = [
      {
        id: 'e1',
        seq: 1,
        kind: 'gm',
        authorPeerId: 'gm',
        authorName: 'Game Master',
        content: 'The garage door rattles as a shambler pushes inside.',
        timestamp: 1000,
      },
      {
        id: 'e2',
        seq: 2,
        kind: 'action',
        authorPeerId: 'peer-patz',
        authorAccountId: 'acct-patz',
        authorName: 'Patz',
        content: 'Strike Shambler Horde directly with my crowbar',
        timestamp: 2000,
        deltas: [
          {
            actorAccountId: 'acct-patz',
            actorName: 'Patz',
            summary: 'Patz struck Shambler Horde cleanly (-1 Vitality).',
          },
        ],
      },
    ];

    const built = buildRpgPrompt({
      world: ohioQuarantineWorld,
      participants: [patzProfile, ffProfile],
      entries,
      mode: 'respond',
      maxContextLength: 4096,
      maxLength: 320,
    });

    const lastUserMessage = built.messages[built.messages.length - 1]?.content ?? '';
    expect(lastUserMessage).toContain('[ROOM: Elmwood Heights Garage — ACTIVE SPOTLIGHT]');
    expect(lastUserMessage).toContain(
      '[ROOM: Quiet Suburban House — DIFFERENT LOCATION (DO NOT MERGE INTO SPOTLIGHT)]'
    );
    expect(lastUserMessage).toContain('[MANDATORY BEAT TO NARRATE — ALREADY HAPPENED]');
    expect(lastUserMessage).toContain('Active Room: [ROOM: Elmwood Heights Garage]');
    expect(lastUserMessage).toContain('Patz struck Shambler Horde cleanly (-1 Vitality).');
    expect(lastUserMessage).toContain(
      'NOT IN THIS ROOM (DO NOT MENTION, INCLUDE, OR TELEPORT HERE): ff (in Quiet Suburban House)'
    );
    expect(lastUserMessage).toContain('Do NOT output CHOICES:.');
    expect(lastUserMessage).not.toContain('End with CHOICES:');
  });
});
