import { describe, expect, it } from 'vitest';
import type { CampaignMap, CharacterProfile, RoundState, WorldConfig } from '../../types/rpg';
import { enterCombat, escalateNpcToCombatant, runFollowerCombatTurns } from './combat';
import { seedWorldNpcs } from './npcs';
import {
  buildTurnOrderRibbonSlots,
  computeEffectivePrimitives,
  getActorStaminaState,
  recoverActorStamina,
  spendActorStamina,
} from './primitives';
import { mergeWorldSchemaPatch, parseAndLintSchemaPaste } from './schemaPatch';
import { createDefaultWorldSchema } from './worldSchema';

function makeActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'acct-host',
    peerId: 'peer-host',
    handle: 'patz',
    name: 'Patz',
    persona: 'Survivor',
    role: 'host',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    inventory: [],
    gear: [],
    abilities: [],
    currentNodeId: 'node-start',
    primitives: { vitality: 2, speed: 2, charisma: 1, perception: 1 },
    needs: {
      hunger: 15,
      thirst: 15,
      fatigue: 10,
      exertion: 5,
      boredom: 10,
      stress: 10,
      pain: 0,
      wetness: 0,
      sickness: 0,
    },
    ...overrides,
  };
}

const sampleMap: CampaignMap = {
  source: 'procedural',
  activeNodeId: 'node-start',
  goalSummary: 'Survive together',
  nodes: [
    {
      id: 'node-start',
      layer: 0,
      lane: 0,
      kind: 'start',
      title: 'Safe Apartment',
      summary: 'A quiet apartment.',
      objectiveLabel: 'Prepare',
      threatLabel: 'Raiders',
      entities: [],
      progressMax: 2,
      visited: true,
      cleared: false,
      nextNodeIds: ['node-street'],
      enemies: [
        {
          id: 'en-raider',
          name: 'Roadside Raider',
          threatLevel: 2,
          speed: 2,
          vitality: 2,
          maxVitality: 2,
          defeated: false,
          signatureMoves: ['Pipe Swing'],
        },
      ],
    },
    {
      id: 'node-street',
      layer: 1,
      lane: 0,
      kind: 'loot',
      title: 'Corner Store',
      summary: 'Dusty shelves.',
      objectiveLabel: 'Scavenge',
      threatLabel: 'Quiet',
      entities: [],
      progressMax: 2,
      visited: false,
      cleared: false,
      nextNodeIds: ['node-start'],
      enemies: [],
    },
  ],
};

describe('v0.21.0 Stamina Primitive, Party-vs-Party Combat, Starting Companions & JSON Persona', () => {
  it('separates Stamina (short-term exertion) from Tiredness (sleep debt) with cap & speed penalties', () => {
    const fresh = makeActor();
    expect(getActorStaminaState(fresh).current).toBe(95);

    const spent = spendActorStamina(fresh, 80);
    expect(spent.stamina.state).toBe('winded');
    expect(computeEffectivePrimitives(spent.actor).effective.speed).toBe(1); // 2 - 1 Winded

    // Tiredness >= 70% caps Stamina recovery at 75% even after catching breath!
    const drowsy = {
      ...spent.actor,
      needs: { ...spent.actor.needs!, fatigue: 75 },
    };
    const recovered = recoverActorStamina(drowsy, 90);
    expect(recovered.stamina.tiredCapPct).toBe(75);
    expect(recovered.stamina.current).toBe(75);
    expect(recovered.actor.needs?.fatigue).toBe(75); // Catch Breath does NOT erase Sleep Debt!
  });

  it('parses & merges JSON narratorVoice persona and startsWithPlayer spouse companion', () => {
    const base = createDefaultWorldSchema();
    const rawJson = JSON.stringify({
      schema: {
        contentTone: 'mature_18',
        narratorVoice: {
          presetId: 'custom',
          customPrompt: 'Sensual, grounded 3rd-person romantic survival prose with vivid emotional warmth.',
        },
        inhabitants: [
          {
            id: 'wife_elena',
            name: 'Elena',
            faction: 'friendly',
            role: 'Field Medic',
            relationLabel: 'Wife',
            startsWithPlayer: true,
            initialRelationship: 'spouse',
            speed: 3,
            skills: { firstAid: 3, combat: 2 },
            capabilities: ['Field Surgery'],
            description: 'Devoted wife and ER nurse.',
          },
        ],
      },
    });

    const parsed = parseAndLintSchemaPaste(rawJson, base);
    expect(parsed.ok).toBe(true);
    const merged = mergeWorldSchemaPatch(base, parsed.schemaPatch, 'merge');
    expect(merged.narratorVoice?.presetId).toBe('custom');
    expect(merged.narratorVoice?.customPrompt).toContain('Sensual, grounded 3rd-person');
    expect(merged.inhabitants?.[0].startsWithPlayer).toBe(true);
    expect(merged.inhabitants?.[0].initialRelationship).toBe('spouse');
    expect(merged.inhabitants?.[0].relationLabel).toBe('Wife');

    const npcs = seedWorldNpcs(
      {
        title: 'Together at the End',
        setting: 'Grounded survival romance.',
        location: 'Safe Apartment',
        sceneThreat: 'Raiders outside',
        schema: merged,
      },
      sampleMap,
      'acct-host'
    );
    expect(npcs.length).toBe(1);
    expect(npcs[0].name).toBe('Elena');
    expect(npcs[0].currentNodeId).toBe('node-start');
    expect(npcs[0].followingAccountId).toBe('acct-host');
    expect(npcs[0].relationshipStage).toBe('married');
    expect(npcs[0].trust).toBe(85);
    expect(npcs[0].nameKnownByAccount?.['acct-host']).toBe(true);
  });

  it('runs party-vs-party combat with initiator speed advantage, follower turns, and NPC escalation', () => {
    const actor = makeActor({ hp: 55, maxHp: 100 });
    const world: WorldConfig = {
      title: 'Test',
      location: 'Safe Apartment',
      sceneThreat: 'Raider',
      setting: 'Survival',
      openingScene: 'Start',
      gmInstructions: 'Be concise',
      memoryNotes: '',
      gameMode: 'round_robin',
      triggerMode: 'all_acted',
      turnTimerSec: 90,
      maxTurnChars: 350,
      roomLocked: false,
      campaignMap: sampleMap,
      npcs: [
        {
          id: 'wife_elena',
          name: 'Elena',
          role: 'Wife',
          relationLabel: 'Wife',
          personality: 'Devoted medic',
          stance: 'allied',
          trust: 85,
          alive: true,
          homeNodeId: 'node-start',
          currentNodeId: 'node-start',
          followingAccountId: 'acct-host',
          speed: 3,
          skills: { firstAid: 3 },
          capabilities: ['Field Surgery'],
        },
        {
          id: 'npc_brawler',
          name: 'Marcus',
          role: 'Bodyguard',
          personality: 'Tough fighter',
          stance: 'allied',
          trust: 60,
          alive: true,
          homeNodeId: 'node-start',
          currentNodeId: 'node-start',
          followingAccountId: 'acct-host',
          speed: 2,
          skills: { combat: 3 },
        },
        {
          id: 'npc_bystander',
          name: 'Vance',
          role: 'Scavenger',
          personality: 'Wary loner',
          stance: 'neutral',
          trust: 0,
          alive: true,
          homeNodeId: 'node-street',
          currentNodeId: 'node-street',
          followingAccountId: null,
        },
      ],
    };

    // Player-initiated combat gives +2 Round-1 Initiative to players & allies
    const engaged = enterCombat(world, 'node-start', 'player');
    expect(engaged.entered).toBe(true);
    expect(engaged.world.combat?.initiator).toBe('player');

    const roundState: RoundState = {
      roundNumber: 1,
      phase: 'collecting',
      turnOrder: ['acct-host'],
      activeTurnAccountId: 'acct-host',
      actedAccountIds: [],
      turnStartedAt: null,
      turnDeadlineAt: null,
    };
    const ribbon = buildTurnOrderRibbonSlots({
      participants: { 'acct-host': actor },
      onlineAccountIds: ['acct-host'],
      myAccountId: 'acct-host',
      world: engaged.world,
      roundState,
    });
    expect(ribbon.some((s) => s.kind === 'ally' && s.name === 'Elena')).toBe(true);
    expect(ribbon.find((s) => s.name === 'Elena')?.initiative).toBe(12); // (4 + 3*2) + 2 First Strike

    // Follower combat turn: Elena (medic) heals Patz (+10 HP), Marcus (fighter) flanks Raider (-1 Vit)
    const fTurn = runFollowerCombatTurns({ world: engaged.world, nodeId: 'node-start', actor });
    expect(fTurn.actor.hp).toBe(65);
    expect(fTurn.notes.some((n) => n.includes('Elena patches up Patz'))).toBe(true);
    expect(fTurn.notes.some((n) => n.includes('Marcus flanks Roadside Raider'))).toBe(true);

    // Escalating a neutral NPC into combat spawns them as a RoomEnemy
    const escalated = escalateNpcToCombatant({
      world: engaged.world,
      nodeId: 'node-street',
      npcId: 'npc_bystander',
    });
    expect(escalated.escalated).toBe(true);
    expect(escalated.enemyName).toBe('Vance');
    expect(
      escalated.world.campaignMap?.nodes
        .find((n) => n.id === 'node-street')
        ?.enemies?.some((e) => e.name === 'Vance')
    ).toBe(true);
  });
});
