import { describe, expect, it } from 'vitest';
import type { CharacterProfile, GearItem, WorldConfig, WorldSchema } from '../../types/rpg';
import { buildRpgPrompt } from '../llm/promptBuilder';
import { extractGmSceneUpdate } from '../rpg/director';
import { createHealthyBody } from './body';
import { advanceWorldClock, createInitialClock, shiftWeatherToCustomId, tickCharacterSimulation } from './clock';
import { createInitialNeeds } from './physiology';
import {
  buildExternalAiPromptKit,
  computeReactiveUiOverrides,
  evaluateWorldRules,
  mergeWorldSchemaPatch,
  parseAndLintSchemaPaste,
  parseWorldRuleDsl,
} from './rules';
import { createInitialSkills } from './skills';
import { sanitizeInlineSvg } from './svgSanitize';
import {
  applyItemMeterDeltas,
  createDefaultWorldSchema,
  ensureCharacterMeters,
  guessMeterStyleLocal,
} from './worldSchema';

function makeSurvivor(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
  return {
    accountId: 'a1',
    peerId: 'p1',
    handle: 'pats',
    name: 'Pats',
    persona: 'Survivor',
    gender: 'male',
    occupation: 'ranger',
    currentNodeId: 'node-start',
    role: 'host',
    color: '#38bdf8',
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    condition: 'Healthy',
    body: createHealthyBody(),
    needs: createInitialNeeds(),
    bodyTempC: 37.0,
    skills: createInitialSkills('ranger'),
    inventory: [],
    gear: [],
    abilities: [],
    ...overrides,
  };
}

describe('WorldSchema, Custom Color Meters, SVG Sanitizer & Declarative Rule Engine (Phase S1)', () => {
  it('sanitizes valid 24x24 inline SVGs and strictly rejects XSS payloads', () => {
    const clean = sanitizeInlineSvg(
      '<svg viewBox="0 0 24 24"><path d="M12 2L2 22h20z" fill="#ec4899"/></svg>'
    );
    expect(clean).toContain('<svg viewBox="0 0 24 24">');
    expect(clean).toContain('fill="#ec4899"');

    // Reject script, onclick, javascript:, foreignObject
    expect(sanitizeInlineSvg('<svg><script>alert(1)</script></svg>')).toBeNull();
    expect(sanitizeInlineSvg('<svg onclick="alert(1)"><circle cx="12" cy="12" r="5"/></svg>')).toBeNull();
    expect(sanitizeInlineSvg('<svg><foreignObject><div>xss</div></foreignObject></svg>')).toBeNull();
    expect(sanitizeInlineSvg('<svg><path d="M0 0" fill="javascript:alert(1)"/></svg>')).toBeNull();
    expect(sanitizeInlineSvg('<svg>' + 'a'.repeat(5000) + '</svg>')).toBeNull();
  });

  it('ticks custom weather meterEffects, hardcore onZero=terminal death, 30-min sleep interrupts, and non-lethal peak_reset', () => {
    const schema: WorldSchema = createDefaultWorldSchema({
      coreNeeds: {
        hunger: false,
        thirst: false,
        fatigue: true,
        boredom: false,
        temperature: true,
        lethalMode: true,
      },
      meters: [
        {
          ...guessMeterStyleLocal('Light'),
          id: 'light',
          initial: 20,
          driftPerHour: -15,
          onZero: 'terminal',
          onZeroLabel: 'Swallowed by pitch darkness',
        },
        {
          ...guessMeterStyleLocal('Jizz Meter'),
          id: 'jizz_meter',
          initial: 80,
          driftPerHour: 0,
          onMax: 'peak_reset',
          onMaxLabel: 'Peaked and spent!',
          resetTo: 15,
        },
      ],
      weathers: [
        {
          id: 'raining_cum',
          label: 'Raining Cum',
          description: 'Absurd custom downpour.',
          accentHex: '#ec4899',
          icon: { kind: 'emoji', value: '💦' },
          tempOffsetC: 2,
          wind: 20,
          wetnessPerHour: 35,
          ambienceStyle: 'rain',
          meterEffects: [{ meterId: 'jizz_meter', deltaPerHour: 25 }],
        },
      ],
    });

    const p0 = makeSurvivor({ customMeters: ensureCharacterMeters(undefined, schema) });
    const clock0 = createInitialClock(22, 0);
    const weather0 = shiftWeatherToCustomId(undefined, clock0, schema, 'raining_cum')!;
    expect(weather0.customLabel).toBe('Raining Cum');

    // Sleeping 6 hours steps in 30-min slices and interrupts right when Light hits 0!
    const tickRes = tickCharacterSimulation({
      profile: p0,
      minutes: 360,
      thermal: {
        ambientTempC: weather0.ambientTempC,
        weather: weather0.kind,
        wind: weather0.wind,
        indoor: false,
        activity: 'sleeping',
      },
      schema,
      clock: clock0,
      weather: weather0,
      isDarkRoom: true,
    });

    expect(tickRes.profile.body?.deceased).toBe(true);
    expect(tickRes.profile.body?.deathCause).toContain('Swallowed by pitch darkness');
    expect(tickRes.interruptedAtMinute).toBeDefined();
    expect(tickRes.interruptedAtMinute!).toBeLessThan(clock0.totalMinutes + 360);
    // Jizz Meter hit 100 from Raining Cum outdoor effect and peak-reset cleanly to 15!
    expect(tickRes.events.some((e) => e.includes('Peaked and spent'))).toBe(true);
    // Disabled hunger stayed frozen at initial 15
    expect(tickRes.profile.needs?.hunger).toBe(15);

    // Custom item meterDeltas consumption
    const manaSchema = createDefaultWorldSchema({ meters: [guessMeterStyleLocal('Mana')] });
    const potion: GearItem = {
      id: 'pot-1',
      name: 'Mana Tonic',
      kind: 'consumable',
      effect: 'utility',
      uses: 1,
      meterDeltas: { mana: 35 },
      tags: ['mana', 'tonic'],
    };
    const drank = applyItemMeterDeltas({ meters: { mana: 40 }, schema: manaSchema, item: potion });
    expect(drank.meters.mana).toBe(75);
    expect(drank.notes[0]).toContain('+35 Mana');
  });

  it('parses RULE: DSL, evaluates ECA rules & reactive Heart/Accent UI overrides, and auto-repairs Smart Paste JSON', () => {
    const dslText = `
RULE: Pitch-Black Death | ON: on_tick | IF: meter.light <= 0 AND room.dark | DO: trigger_terminal("Taken by the pitch dark", lethal)
RULE: Radiation Heart | ON: on_tick | IF: meter.radiation >= 70 | DO: set_ui_icon(heart, "☢️"), set_accent(#84cc16)
RULE: Fallout Storm | ON: on_tick | IF: weather.id == nuclear_winter AND NOT room.indoor AND NOT wearing_tag(gas_mask) | DO: adjust_meter(radiation, +20/hr)
`;
    const parsedDsl = parseWorldRuleDsl(dslText);
    expect(parsedDsl.rules).toHaveLength(3);

    // Smart Paste auto-creates missing meters referenced in RULE: DSL!
    const pasteRes = parseAndLintSchemaPaste(dslText, createDefaultWorldSchema());
    expect(pasteRes.ok).toBe(true);
    expect(pasteRes.repairs.length).toBeGreaterThanOrEqual(2); // auto-created light & radiation
    const schema = mergeWorldSchemaPatch(createDefaultWorldSchema(), pasteRes.schemaPatch, 'merge');
    expect(schema.meters.some((m) => m.id === 'light')).toBe(true);
    expect(schema.meters.some((m) => m.id === 'radiation')).toBe(true);

    // Reactive UI override activates when radiation >= 70 and reverts cleanly below 70
    const radActor = makeSurvivor({ customMeters: { light: 50, radiation: 80 } });
    const uiHot = computeReactiveUiOverrides({ actor: radActor, schema, room: null });
    expect(uiHot.heartIcon).toEqual({ kind: 'emoji', value: '☢️' });
    expect(uiHot.accentHex).toBe('#84cc16');

    const uiCalm = computeReactiveUiOverrides({
      actor: makeSurvivor({ customMeters: { light: 50, radiation: 10 } }),
      schema,
      room: null,
    });
    expect(uiCalm.heartIcon).toBeUndefined();

    // Evaluate fallout rule outdoors without gas mask vs with gas mask
    const withoutMask = evaluateWorldRules({
      trigger: 'on_tick',
      actor: makeSurvivor({ customMeters: { light: 50, radiation: 10 } }),
      schema,
      room: { id: 'r1', layer: 0, lane: 0, nextNodeIds: [], kind: 'start', title: 'Street', summary: '', objectiveLabel: '', threatLabel: '', entities: [], progressMax: 2, visited: true, cleared: false, indoor: false },
      weather: { kind: 'snow', customId: 'nuclear_winter', customLabel: 'Nuclear Winter', baseTempC: -10, ambientTempC: -22, wind: 70 },
      aloneInRoom: true,
      isDarkRoom: false,
      minutesElapsed: 60,
    });
    expect(withoutMask.actor.customMeters?.radiation).toBe(30);

    // Prompt Kit + Director METER:/WEATHER: parsing & clamping
    const kit = buildExternalAiPromptKit({ scope: 'full', worldTitle: 'Test' });
    expect(kit).toContain('"schemaVersion": 1');
    expect(kit).toContain('uiTheme');

    const evo = extractGmSceneUpdate(`The mist thickens.\n\nDIRECTOR:\nMETER: Pats | mana | -999 | huge spell\nWEATHER: mana_drain`);
    expect(evo.meterChanges).toEqual([{ actorName: 'Pats', meterId: 'mana', delta: -35, reason: 'huge spell' }]);
    expect(evo.weatherId).toBe('mana_drain');

    // Prompt builder injects KV-cacheable WORLD LAWS & Geography Anchor at top + custom meters at bottom
    const schemaWithGeo = mergeWorldSchemaPatch(
      schema,
      {
        geography: {
          regionAnchor: 'San Francisco — Foggy Coastal Metropolis',
          allowedPlaceTypes: ['BART tunnels', 'Victorian walk-ups'],
          forbiddenMotifs: ['No Mt. Everest', 'No alpine snow peaks'],
          mapRoomCount: 12,
          mapMode: 'sandbox',
        },
      },
      'merge'
    );
    const world: WorldConfig = {
      title: 'Bay Fallout',
      setting: 'San Francisco after the blackout.',
      openingScene: 'Fog rolls off the bay.',
      gmInstructions: 'Be grounded.',
      memoryNotes: '',
      gameMode: 'freeform',
      triggerMode: 'manual',
      turnTimerSec: 0,
      maxTurnChars: 350,
      roomLocked: false,
      location: 'Chinatown Alley',
      sceneThreat: 'Fallout',
      schema: schemaWithGeo,
      clock: advanceWorldClock(createInitialClock(10, 0), undefined, 30, () => 0.9, schemaWithGeo).clock,
    };
    const built = buildRpgPrompt({
      world,
      participants: [radActor],
      entries: [],
      mode: 'respond',
      maxContextLength: 4096,
      maxLength: 512,
    });
    expect(built.messages[0].content).toContain('San Francisco — Foggy Coastal Metropolis');
    expect(built.messages[0].content).toContain('No Mt. Everest');
    expect(built.messages[0].content).toContain('WORLD LAWS:');
    expect(built.messages[1].content).toContain('Radiation 80/100');
  });
});
