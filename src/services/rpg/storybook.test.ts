import { describe, expect, it } from 'vitest';
import {
  buildStorybookImagePrompt,
  classifyActionBeat,
  cleanRoomTitleForDisplay,
  inferTravelMode,
} from './storybook';
import type { CharacterProfile, StoryEntry, WorldConfig } from '../../types/rpg';

function makeActor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'acc-1',
    peerId: 'peer-1',
    handle: 'bob',
    name: 'Bob',
    persona: 'Resourceful survivor',
    role: 'host',
    color: '#f59e0b',
    stats: { body: 2, mind: 1, craft: 1 },
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    inventory: [],
    gear: [],
    abilities: [],
    wallet: 40,
    ...overrides,
  };
}

describe('cleanRoomTitleForDisplay', () => {
  it('strips runaway parenthetical regionAnchor prose from room titles', () => {
    const raw =
      'Residential Neighborhood (Buffton, fictional modern American metropolitan city inspired by contemporary American coastal and...';
    expect(cleanRoomTitleForDisplay(raw)).toBe('Residential Neighborhood');
  });

  it('strips closed overly long parentheticals while keeping short clarifiers', () => {
    expect(
      cleanRoomTitleForDisplay(
        'Old Pharmacy (Blackridge County, a fictional rural county surrounded by dense woodland)'
      )
    ).toBe('Old Pharmacy');
    expect(cleanRoomTitleForDisplay('Pier 4 (North Dock)')).toBe('Pier 4 (North Dock)');
  });

  it('handles empty or nullish inputs gracefully', () => {
    expect(cleanRoomTitleForDisplay('')).toBe('Unknown Location');
    expect(cleanRoomTitleForDisplay(undefined)).toBe('Unknown Location');
  });
});

describe('inferTravelMode', () => {
  it('defaults to walking with footprints for a healthy actor', () => {
    const res = inferTravelMode({ actor: makeActor() });
    expect(res.mode).toBe('walk');
    expect(res.verb).toBe('walks');
    expect(res.isFootprint).toBe(true);
  });

  it('infers limping when a leg body part has an active wound', () => {
    const actor = makeActor({
      body: {
        overallHealth: 75,
        parts: {
          LowerLeg_L: {
            id: 'LowerLeg_L',
            label: 'Left Lower Leg',
            health: 60,
            wounds: [
              {
                id: 'w1',
                type: 'laceration',
                severity: 2,
                bleeding: true,
                bandaged: false,
                infected: false,
              },
            ],
          },
        } as unknown as NonNullable<CharacterProfile['body']>['parts'],
      } as unknown as NonNullable<CharacterProfile['body']>,
    });
    const res = inferTravelMode({ actor });
    expect(res.mode).toBe('limp');
    expect(res.verb).toBe('limps');
    expect(res.isFootprint).toBe(true);
  });

  it('infers crawling when critically injured or downed', () => {
    const res = inferTravelMode({ actor: makeActor({ hp: 15 }) });
    expect(res.mode).toBe('crawl');
    expect(res.verb).toBe('crawls');
  });

  it('infers motorcycle from owned gear and switches off footprints', () => {
    const actor = makeActor({
      gear: [
        {
          id: 'g1',
          name: 'Vintage Motorcycle',
          kind: 'tool',
          quantity: 1,
          tags: ['vehicle'],
        } as unknown as CharacterProfile['gear'][number],
      ],
    });
    const res = inferTravelMode({ actor });
    expect(res.mode).toBe('motorcycle');
    expect(res.verb).toBe('rides a motorcycle');
    expect(res.isFootprint).toBe(false);
  });

  it('prioritizes explicit movement verbs in player action text', () => {
    expect(inferTravelMode({ actor: makeActor(), actionText: 'Sprint to the subway station' }).mode).toBe('run');
    expect(inferTravelMode({ actor: makeActor(), actionText: 'Sneak quietly into the alley' }).mode).toBe('sneak');
    expect(inferTravelMode({ actor: makeActor(), actionText: 'Drive the rusted sedan north' }).mode).toBe('car');
  });
});

describe('classifyActionBeat', () => {
  it('classifies combat, intimate/18+, medical, craft, gift, work, stealth, and social beats', () => {
    expect(classifyActionBeat({ text: 'Slash the raider with my crowbar' }).actionCategory).toBe('combat');
    expect(classifyActionBeat({ text: 'Kiss Veronica under the candlelight', targetLabel: 'Veronica' })).toMatchObject({
      cardType: 'action_beat',
      actionCategory: 'intimate',
      emoji: '🔥',
      targetName: 'Veronica',
    });
    expect(classifyActionBeat({ text: 'Bandage my bleeding arm with antiseptic' }).actionCategory).toBe('medical');
    expect(classifyActionBeat({ text: 'Barricade the broken storefront window' }).actionCategory).toBe('craft');
    expect(classifyActionBeat({ text: 'Give a bouquet of roses as a gift' }).actionCategory).toBe('gift');
    expect(classifyActionBeat({ text: 'Clock in for the morning barista shift' }).actionCategory).toBe('work');
    expect(classifyActionBeat({ text: 'Sneak past the patrol and lockpick the door' }).actionCategory).toBe('stealth');
    expect(classifyActionBeat({ text: 'Negotiate a fair barter with the trader' }).actionCategory).toBe('social');
  });

  it('respects Decision Model category hints and active combat state', () => {
    expect(classifyActionBeat({ text: 'Hold my ground', inCombat: true }).actionCategory).toBe('combat');
    expect(classifyActionBeat({ text: 'Lean closer', decisionCategory: 'romance' }).actionCategory).toBe('intimate');
    expect(classifyActionBeat({ text: 'Inspect the ridge', decisionCategory: 'scouting' }).actionCategory).toBe(
      'stealth'
    );
  });
});

describe('buildStorybookImagePrompt', () => {
  const world = {
    title: 'Buffton Nights',
    setting: 'Grounded modern coastal metropolis',
    location: 'Downtown Diner',
    weather: { kind: 'rain', customLabel: 'Heavy Rain' },
  } as unknown as WorldConfig;

  it('builds tailored prompts for travel, event, combat, and intimate Storybook cards', () => {
    const travelEntry: StoryEntry = {
      id: 'e1',
      seq: 1,
      kind: 'system',
      authorPeerId: 'peer-1',
      authorAccountId: 'acc-1',
      authorName: 'Bob',
      content: 'Bob walks to Residential Neighborhood.',
      timestamp: 1,
      cardMeta: {
        cardType: 'travel',
        travelMode: 'walk',
        travelVerb: 'walks',
        destination: 'Residential Neighborhood (Buffton, fictional modern American metropolitan city...)',
        weatherLabel: 'Heavy Rain',
      },
    };
    const travelPrompt = buildStorybookImagePrompt(travelEntry, world);
    expect(travelPrompt).toContain('Bob walks toward Residential Neighborhood');
    expect(travelPrompt).not.toContain('fictional modern American');

    const eventEntry: StoryEntry = {
      id: 'e2',
      seq: 2,
      kind: 'system',
      authorPeerId: 'host',
      authorName: 'World Event',
      content: 'Hostile scavengers block the crosswalk.',
      timestamp: 2,
      cardMeta: {
        cardType: 'event',
        eventKind: 'ambush',
        headline: 'Ambush at Residential Neighborhood',
        destination: 'Residential Neighborhood',
      },
    };
    expect(buildStorybookImagePrompt(eventEntry, world)).toContain('Ambush at Residential Neighborhood');

    const intimateEntry: StoryEntry = {
      id: 'e3',
      seq: 3,
      kind: 'action',
      authorPeerId: 'peer-1',
      authorAccountId: 'acc-1',
      authorName: 'Bob',
      content: 'Embrace Veronica by the window',
      timestamp: 3,
      cardMeta: {
        cardType: 'action_beat',
        actionCategory: 'intimate',
        targetName: 'Veronica',
      },
    };
    const intimatePrompt = buildStorybookImagePrompt(intimateEntry, world);
    expect(intimatePrompt).toContain('Bob with Veronica');
    expect(intimatePrompt).toContain('candlelit intimate romantic moment');
  });
});
