import { describe, expect, it } from 'vitest';
import type { CharacterProfile, GearItem, WorldConfig, WorldSchema } from '../../types/rpg';
import { buildRpgPrompt } from '../llm/promptBuilder';
import { extractGmSceneUpdate } from '../rpg/director';
import { createHealthyBody } from './body';
import { advanceWorldClock, createInitialClock, shiftWeatherToCustomId, tickCharacterSimulation } from './clock';
import { createInitialNeeds } from './physiology';
import {
  buildExternalAiPromptKit,
  buildScoreUpgradePrompt,
  computeReactiveUiOverrides,
  evaluateScenarioDepth,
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
  inferMeterEmoji,
  isMeterVisibleToPlayer,
  sanitizeMeterDef,
  sanitizeOccupationDef,
  sanitizeStatProfileDef,
  sanitizeWeatherDef,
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
      gameMode: 'adventure',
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

  it('defaults currency to Gold with coin emoji, enforces gated occupations/stat profiles, and supports startFresh AI Kit', () => {
    const defSchema = createDefaultWorldSchema();
    expect(defSchema.currency.name).toBe('Gold');
    expect(defSchema.currency.symbol).toBe('G');
    expect(defSchema.currency.icon).toEqual({ kind: 'emoji', value: '🪙' });

    // Gated occupation sanitizer caps 2/skill, 4 total pts, ignores unknown skills, caps gear at 3
    const occ = sanitizeOccupationDef({
      label: 'Overpowered Archmage',
      tagline: 'Tries to cheat skill caps',
      startingSkills: {
        combat: 5,
        stealth: 4,
        perception: 3,
        // @ts-expect-error testing unknown skill rejection
        fireball_god: 9,
      },
      starterGearNames: ['Staff', 'Robe', 'Ring', 'Extra 4th Item'],
    });
    expect(occ).not.toBeNull();
    const totalPts = Object.values(occ!.startingSkills).reduce((acc, v) => acc + (v ?? 0), 0);
    expect(totalPts).toBeLessThanOrEqual(4);
    for (const v of Object.values(occ!.startingSkills)) {
      expect(v).toBeLessThanOrEqual(2);
    }
    expect(occ!.starterGearNames?.length).toBeLessThanOrEqual(3);

    // Gated stat profile sanitizer clamps each stat to [-1..3] and sum <= 3
    const prof = sanitizeStatProfileDef({
      label: 'Cheater (+9/+9/+9)',
      stats: { body: 9, mind: 9, craft: 9 },
    });
    expect(prof).not.toBeNull();
    expect(prof!.stats.body + prof!.stats.mind + prof!.stats.craft).toBeLessThanOrEqual(3);

    // startFresh omits existing world title/setting so Frostfall never hijacks a new world
    const freshPrompt = buildExternalAiPromptKit({
      scope: 'full',
      mode: 'guided',
      startFresh: true,
      worldTitle: 'Frostfall Outpost',
      worldSetting: 'Alaskan whiteout.',
      existingSchema: defSchema,
    });
    expect(freshPrompt).not.toContain('Frostfall Outpost');
    expect(freshPrompt).not.toContain('Current World:');
    expect(freshPrompt).toContain('Do NOT output JSON yet.');

    // Unified prompt pipeline injects seedIdea cleanly in both New World and Refine Current World modes
    const seededFreshPrompt = buildExternalAiPromptKit({
      scope: 'full',
      mode: 'guided',
      startFresh: true,
      seedIdea: 'Sky pirates robbing a floating brass casino',
    });
    expect(seededFreshPrompt).toContain('Sky pirates robbing a floating brass casino');
    expect(seededFreshPrompt).toContain('ONE question per turn');
    expect(seededFreshPrompt).toContain('gmPersona');
    expect(seededFreshPrompt).toContain('lootLore');
    expect(seededFreshPrompt).toContain('fateToken');
    expect(seededFreshPrompt).toContain('traitPool');
    expect(seededFreshPrompt).toContain('starterItemPool');
    expect(seededFreshPrompt).toContain('goals');

    const seededRefinePrompt = buildExternalAiPromptKit({
      scope: 'full',
      mode: 'guided',
      startFresh: false,
      worldTitle: 'Frostfall Outpost',
      seedIdea: 'Add a romanceable medic NPC and stricter blizzard bills',
    });
    expect(seededRefinePrompt).toContain('Current World to Refine: "Frostfall Outpost"');
    expect(seededRefinePrompt).toContain('Add a romanceable medic NPC and stricter blizzard bills');

    // Hardened parser strips <think>, comments, trailing commas, and imports inhabitants/occupations/statProfiles
    const messyPaste = `<think>Let me craft this world.</think>
Here is your JSON:
\`\`\`json
{
  // Scenario pack
  "title": "Sunken Venice",
  "schema": {
    "currency": { "name": "Ducats", "symbol": "D", "icon": { "kind": "emoji", "value": "🪙" }, "startingBalance": 60, },
    "inhabitants": [
      { "name": "Lagoon Stalker", "faction": "enemy", "vitality": 4, "threatLevel": 2, "signatureMoves": ["Tidal Lunge"] },
    ],
    "occupations": [
      { "label": "Gondolier", "startingSkills": { "scouting": 2, "endurance": 2 }, "starterGearNames": ["Oar Pole"] },
    ],
    "statProfiles": [
      { "label": "Agile (+0/+1/+2)", "stats": { "body": 0, "mind": 1, "craft": 2 } },
    ],
  }
}
\`\`\``;
    const parsed = parseAndLintSchemaPaste(messyPaste, defSchema);
    expect(parsed.ok).toBe(true);
    expect(parsed.worldTextPatch?.title).toBe('Sunken Venice');
    expect(parsed.schemaPatch.inhabitants?.[0].name).toBe('Lagoon Stalker');
    expect(parsed.schemaPatch.occupations?.[0].label).toBe('Gondolier');
    expect(parsed.schemaPatch.statProfiles?.[0].label).toBe('Agile (+0/+1/+2)');
  });

  it('auto-backfills emojis, hides dormant bars until triggered, and evaluates Living Rules v2 (day/flags/toast/wound)', () => {
    const infMeter = sanitizeMeterDef({ label: 'Infection', initial: 100, hiddenUntilTriggered: true })!;
    expect(infMeter.icon).toEqual({ kind: 'emoji', value: '🦠' });
    expect(isMeterVisibleToPlayer(infMeter, 100, [])).toBe(false);
    expect(isMeterVisibleToPlayer(infMeter, 100, ['infection'])).toBe(true);
    expect(isMeterVisibleToPlayer(infMeter, 85, [])).toBe(true);

    const stormW = sanitizeWeatherDef({ label: 'Thunderstorm' })!;
    expect(stormW.icon).toEqual({ kind: 'emoji', value: '⛈️' });

    const dsl = parseWorldRuleDsl(
      'RULE: Knox Bite | ON: on_wound_inflicted | IF: wound.archetype == bite | DO: set_flag(infection), toast("You were bitten!", error), adjust_hp(-10)'
    );
    expect(dsl.rules).toHaveLength(1);
    const schema = createDefaultWorldSchema({ meters: [infMeter], rules: dsl.rules });
    const actor = makeSurvivor();
    const res = evaluateWorldRules({
      trigger: 'on_wound_inflicted',
      actor,
      schema,
      room: null,
      clock: createInitialClock(10, 0),
      aloneInRoom: true,
      isDarkRoom: false,
      minutesElapsed: 5,
      worldFlags: [],
      woundArchetype: 'bite',
    });
    expect(res.firedRuleNames).toEqual(['Knox Bite']);
    expect(res.flagsAdded).toEqual(['infection']);
    expect(res.toasts?.[0]).toEqual({ text: 'You were bitten!', tone: 'error' });
    expect(res.actor.hp).toBe(90);

    // Nested group rule: Nuclear Winter AND (outdoor OR broken windows) AND NOT wearing gas_mask -> +24/hr radiation (+6 per 15 min)
    const radMeter = sanitizeMeterDef({ label: 'Radiation', initial: 0, polarity: 'lower_good' })!;
    const nestedRule = {
      id: 'rule-nuke-shelter',
      name: 'Unprotected Fallout Exposure',
      enabled: true,
      trigger: 'on_tick' as const,
      logic: 'ALL' as const,
      conditions: [
        { kind: 'weather' as const, weatherId: 'nuclear_winter' },
        {
          kind: 'group' as const,
          logic: 'ANY' as const,
          conditions: [
            { kind: 'room_shelter' as const, shelter: 'outdoor' as const },
            { kind: 'room_windows_broken' as const, value: true },
          ],
        },
        { kind: 'wearing_tag' as const, tag: 'gas_mask', negate: true },
      ],
      actions: [{ kind: 'adjust_meter' as const, meterId: 'radiation', delta: 24, perHour: true }],
    };
    const radSchema = createDefaultWorldSchema({ meters: [radMeter], rules: [nestedRule] });
    const nukeWeather = { kind: 'storm' as const, customId: 'nuclear_winter', baseTempC: -15, ambientTempC: -18, wind: 50 };

    // 15 minutes inside a room with broken windows & no mask -> +6 radiation
    const brokenWinRes = evaluateWorldRules({
      trigger: 'on_tick',
      actor: makeSurvivor(),
      schema: radSchema,
      room: { id: 'r1', layer: 0, lane: 0, nextNodeIds: [], kind: 'loot', title: 'Pharmacy', summary: '', objectiveLabel: '', threatLabel: '', entities: [], progressMax: 2, visited: true, cleared: false, indoor: true, shelter: 'indoor_sealed', windowsBroken: true },
      clock: createInitialClock(10, 0),
      weather: nukeWeather,
      aloneInRoom: true,
      isDarkRoom: false,
      minutesElapsed: 15,
    });
    expect(brokenWinRes.actor.customMeters?.radiation).toBe(6);

    // Sealed room with intact windows -> 0 radiation!
    const safeRes = evaluateWorldRules({
      trigger: 'on_tick',
      actor: makeSurvivor(),
      schema: radSchema,
      room: { id: 'r2', layer: 0, lane: 0, nextNodeIds: [], kind: 'camp', title: 'Bunker', summary: '', objectiveLabel: '', threatLabel: '', entities: [], progressMax: 2, visited: true, cleared: true, indoor: true, shelter: 'indoor_sealed', windowsBroken: false },
      clock: createInitialClock(10, 0),
      weather: nukeWeather,
      aloneInRoom: true,
      isDarkRoom: false,
      minutesElapsed: 15,
    });
    expect(safeRes.actor.customMeters?.radiation).toBe(0);
  });

  it('infers accurate survival emojis, strips redundant Health meters on paste, and scores scenario depth with targeted upgrade prompts', () => {
    expect(inferMeterEmoji('Hunger')).toEqual({ kind: 'emoji', value: '🍖' });
    expect(inferMeterEmoji('Thirst')).toEqual({ kind: 'emoji', value: '💧' });
    expect(inferMeterEmoji('Fatigue')).toEqual({ kind: 'emoji', value: '😴' });
    expect(inferMeterEmoji('Boredom')).toEqual({ kind: 'emoji', value: '🎭' });
    expect(inferMeterEmoji('Blood Lust')).toEqual({ kind: 'emoji', value: '🩸' });

    const pasteWithHealth = JSON.stringify({
      title: 'Greywood County',
      schema: {
        meters: [
          { id: 'health', label: 'Health', min: 0, max: 100, initial: 100 },
          { id: 'thirst', label: 'Thirst', min: 0, max: 100, initial: 10 },
        ],
      },
    });
    const parsed = parseAndLintSchemaPaste(pasteWithHealth, createDefaultWorldSchema());
    expect(parsed.ok).toBe(true);
    expect(parsed.schemaPatch.meters?.map((m) => m.id)).toEqual(['thirst']);
    expect(parsed.repairs.some((r) => /redundant "Health"/i.test(r))).toBe(true);

    // Sparse default schema scores low and produces actionable upgrade gaps
    const sparseReport = evaluateScenarioDepth(createDefaultWorldSchema());
    expect(sparseReport.total).toBeLessThan(35);
    expect(sparseReport.grade).toBe('D');
    expect(sparseReport.topGaps.length).toBeGreaterThan(0);

    const upgradePrompt = buildScoreUpgradePrompt(sparseReport, 'Greywood County');
    expect(upgradePrompt).toContain('Greywood County');
    expect(upgradePrompt).toContain('NEVER add a custom "Health" or "HP" meter');
    expect(upgradePrompt).toContain('Living Rules');

    // Richly populated schema scores high (A/S)
    const richSchema = createDefaultWorldSchema({
      geography: {
        regionAnchor: 'Greywood County, Oregon — Flooded Timber Basin',
        allowedPlaceTypes: ['Ranger Station', 'Mill Yard', 'General Store'],
        forbiddenMotifs: ['Desert'],
        mapRoomCount: 16,
        mapMode: 'expedition',
      },
      gmPersona: {
        id: 'iron-warden',
        name: 'The Iron Warden',
        icon: { kind: 'emoji', value: '💀' },
        style: 'brutal',
        demeanor: 'Unforgiving survival tension.',
      },
      lootLore: 'Rural Pacific Northwest logging gear, canned provisions, hunting rifles.',
      contentTone: 'gritty',
      meters: [
        {
          id: 'infection',
          label: 'Infection',
          description: 'Viral progression',
          colorHex: '#22c55e',
          icon: { kind: 'emoji', value: '🦠' },
          min: 0,
          max: 100,
          initial: 0,
          polarity: 'lower_good',
          driftPerHour: 0,
          thresholds: [{ at: 50, label: 'Feverish', rollMod: -1 }],
          onMax: 'drain_hp',
          hpDrainPerHour: 20,
          hiddenUntilTriggered: true,
        },
        {
          id: 'lantern_fuel',
          label: 'Lantern Fuel',
          description: 'Kerosene supply',
          colorHex: '#f59e0b',
          icon: { kind: 'emoji', value: '🏮' },
          min: 0,
          max: 100,
          initial: 80,
          polarity: 'higher_good',
          driftPerHour: -6,
          thresholds: [{ at: 20, label: 'Flickering', rollMod: -1 }],
          onZero: 'none',
        },
      ],
      rules: [
        {
          id: 'r1',
          name: 'Bite Infects',
          enabled: true,
          trigger: 'on_wound_inflicted',
          logic: 'ALL',
          conditions: [{ kind: 'wound_archetype', archetype: 'bite' }],
          actions: [
            { kind: 'adjust_meter', meterId: 'infection', delta: 15 },
            { kind: 'toast', text: 'Fever spreads!', tone: 'error' },
          ],
          narrativeHint: 'The bite burns cold.',
        },
        {
          id: 'r2',
          name: 'Storm Chill',
          enabled: true,
          trigger: 'on_tick',
          logic: 'ALL',
          conditions: [{ kind: 'room_shelter', shelter: 'outdoor' }],
          actions: [{ kind: 'adjust_meter', meterId: 'lantern_fuel', delta: -10, perHour: true }],
        },
        {
          id: 'r3',
          name: 'Day 3 Milestone',
          enabled: true,
          trigger: 'on_enter_room',
          logic: 'ALL',
          conditions: [{ kind: 'day', op: '>=', value: 3 }],
          actions: [{ kind: 'set_flag', flag: 'grid_collapsed' }],
        },
      ],
      inhabitants: [
        {
          id: 'e1',
          name: 'Feral Walker',
          faction: 'enemy',
          role: 'Infected Stalker',
          description: 'Gaunt, rain-soaked infected lunging from alleys.',
          vitality: 3,
          signatureMoves: ['Lunging Bite'],
          attackEffects: [{ moveLabel: 'Bite', woundType: 'bite', meterDeltas: { infection: 12 } }],
        },
        {
          id: 'e2',
          name: 'Timber Wolf',
          faction: 'enemy',
          role: 'Forest Predator',
          description: 'Starving forest predator stalking dark roads.',
          vitality: 3,
          signatureMoves: ['Hamstring Snap'],
        },
        {
          id: 'f1',
          name: 'Doc Harlan',
          faction: 'friendly',
          role: 'Town Physician',
          description: 'Retired town physician trading bandages for fuel.',
        },
      ],
      occupations: [
        { id: 'o1', label: 'Logger', tagline: 'Strong', startingSkills: { combat: 2 } },
        { id: 'o2', label: 'Nurse', tagline: 'Healer', startingSkills: { firstAid: 2 } },
        { id: 'o3', label: 'Ranger', tagline: 'Scout', startingSkills: { scouting: 2 } },
      ],
      statProfiles: [
        { id: 'p1', label: 'Balanced', stats: { body: 1, mind: 1, craft: 1 } },
        { id: 'p2', label: 'Bruiser', stats: { body: 2, mind: 0, craft: 1 } },
      ],
      traitPool: {
        strengths: [
          { id: 's1', name: 'Steady Hands', description: 'Calm under pressure' },
          { id: 's2', name: 'Night Owl', description: 'Keen eyes in dark' },
          { id: 's3', name: 'Iron Stomach', description: 'Resists spoiled rations' },
        ],
        flaws: [
          { id: 'f1', name: 'Bad Knee', description: 'Slower retreats' },
          { id: 'f2', name: 'Jumpy', description: 'Startles easily' },
          { id: 'f3', name: 'Asthma', description: 'Tires quickly' },
        ],
      },
      starterItemPool: [
        { id: 'i1', name: 'Hatchet', tier: 'common' },
        { id: 'i2', name: 'Bandage', tier: 'common' },
        { id: 'i3', name: 'Lantern', tier: 'common' },
        { id: 'i4', name: 'Canned Beans', tier: 'common' },
        { id: 'i5', name: 'Flare Gun', tier: 'uncommon' },
        { id: 'i6', name: 'Antibiotics', tier: 'rare' },
      ],
      weathers: [
        { id: 'w1', label: 'Downpour', description: 'Heavy rain', accentHex: '#38bdf8', icon: { kind: 'emoji', value: '🌧️' }, tempOffsetC: -2, wind: 25, wetnessPerHour: 20, ambienceStyle: 'rain' },
        { id: 'w2', label: 'Fog', description: 'Dense mist', accentHex: '#94a3b8', icon: { kind: 'emoji', value: '🌫️' }, tempOffsetC: -1, wind: 5, wetnessPerHour: 5, ambienceStyle: 'eerie' },
        { id: 'w3', label: 'Clear', description: 'Crisp sky', accentHex: '#f59e0b', icon: { kind: 'emoji', value: '☀️' }, tempOffsetC: 2, wind: 5, wetnessPerHour: 0, ambienceStyle: 'calm' },
      ],
      customItems: [
        { id: 'ci1', name: 'Kerosene Flask', kind: 'consumable', effect: 'utility', tags: ['fuel'] },
        { id: 'ci2', name: 'Herbal Poultice', kind: 'consumable', effect: 'heal', tags: ['med'] },
        { id: 'ci3', name: 'Antiviral Ampoule', kind: 'consumable', effect: 'heal', tags: ['med'] },
      ],
      customRecipes: [
        {
          id: 'cr1',
          name: 'Improvised Torch',
          description: 'Soaked rag torch',
          minutesSpent: 10,
          ingredientTags: ['cloth', 'fuel'],
          outputItem: { id: 'torch-1', name: 'Torch', kind: 'light', effect: 'utility', tags: ['light'] },
        },
        {
          id: 'cr2',
          name: 'Field Splint',
          description: 'Stabilizes fractures',
          minutesSpent: 15,
          ingredientTags: ['wood', 'cloth'],
          outputItem: { id: 'splint-1', name: 'Splint', kind: 'consumable', effect: 'heal', tags: ['splint'] },
        },
      ],
      customActions: [
        { id: 'a1', label: 'Barricade Window', keywords: ['barricade', 'board'], skill: 'mechanics' },
        { id: 'a2', label: 'Listen at Door', keywords: ['listen', 'eavesdrop'], skill: 'perception' },
      ],
    });
    const richReport = evaluateScenarioDepth(richSchema, {
      title: 'Greywood County',
      setting: 'A rain-drenched Pacific Northwest timber county cut off by quarantine and failing power.',
      openingScene: 'Rain hammers the corrugated roof of the Ranger Depot while the emergency radio crackles.',
    });
    expect(richReport.total).toBeGreaterThanOrEqual(90);
    expect(richReport.grade).toBe('S');
  });

  it('cleanly imports real-world ChatGPT dialect JSON (THE LAST LIGHT) with plain emoji strings, custom factions, array skills, and aliased rule keys', () => {
    const chatGptLastLight = JSON.stringify({
      title: 'THE LAST LIGHT',
      location: 'Blackridge County',
      sceneThreat: 'Something is moving through the abandoned settlement.',
      setting: 'A grounded, mature survival horror world inspired by Project Zomboid in a remote rural county.',
      openingScene: 'You regain consciousness inside a small, unfamiliar house. A television displays emergency static.',
      schema: {
        schemaVersion: 1,
        contentTone: 'mature_18',
        gmPersona: {
          id: 'the_observer',
          name: 'The Observer',
          icon: { kind: 'emoji', value: '👁️' },
          style: 'brutal',
          demeanor: 'Realistic, restrained, atmospheric and impartial.',
        },
        lootLore: 'Items follow realistic survival logic. Food spoils, ammunition is finite.',
        fateToken: { name: 'Fate Tokens', icon: '🍀', startingCount: 3 },
        uiTheme: { accentHex: '#A33B32', heartIcon: '🫀' },
        geography: {
          regionAnchor: 'Blackridge County, a fictional rural county.',
          allowedPlaceTypes: ['Residential houses', 'Pharmacies', 'Police stations'],
          forbiddenMotifs: ['Magical resurrection'],
          mapRoomCount: 24,
          mapMode: 'hybrid',
        },
        occupations: [
          {
            id: 'paramedic',
            label: 'Paramedic',
            tagline: 'Keeps people alive.',
            icon: '🚑',
            startingSkills: ['First Aid', 'Medical Knowledge', 'Emergency Response'],
            starterGearNames: ['Medical Bag', 'Bandages'],
          },
        ],
        inhabitants: [
          {
            id: 'infected_wanderer',
            name: 'The Infected',
            faction: 'infected',
            role: 'Hostile',
            description: 'Violently aggressive former residents.',
            icon: '🧟',
            vitality: 100,
            threatLevel: 4,
            signatureMoves: ['Grab', 'Bite'],
            attackEffects: [{ woundType: 'bite', meterDeltas: { stress: 25 }, setFlag: 'infection_exposure', chancePercent: 100 }],
          },
          {
            id: 'blackridge_medic',
            name: 'Dr. Evelyn Carter',
            faction: 'independent',
            role: 'Survivor Medic',
            description: 'Former rural physician establishing a shelter.',
            icon: '👩‍⚕️',
          },
        ],
        meters: [
          { id: 'health', label: 'Health', icon: '🫀', min: 0, max: 100, initial: 100, polarity: 'positive' },
          { id: 'hunger', label: 'Hunger', icon: '🍖', min: 0, max: 100, initial: 10, polarity: 'negative', driftPerHour: 2, onZero: 'drain_hp' },
          { id: 'infection', label: 'Infection Progress', icon: '🦠', min: 0, max: 100, initial: 0, polarity: 'negative', hiddenUntilTriggered: true },
        ],
        weathers: [
          { id: 'rain', label: 'Rain', icon: '🌧️', tempOffsetC: -4, wind: 'moderate', wetnessPerHour: 12, ambienceStyle: 'heavy_rain' },
          { id: 'storm', label: 'Thunderstorm', icon: '⛈️', tempOffsetC: -5, wind: 'strong', wetnessPerHour: 25, ambienceStyle: 'thunder_and_wind' },
        ],
        rules: [
          {
            id: 'shelter_rest',
            name: 'Safe Shelter Rest',
            enabled: true,
            trigger: 'hourly',
            logic: 'ALL',
            conditions: [
              {
                group: 'ALL',
                conditions: [
                  { type: 'room_shelter', value: true },
                  { type: 'has_flag', flag: 'not_in_combat' },
                ],
              },
            ],
            actions: [
              { type: 'adjust_meter', meter: 'hunger', amount: -2, perHour: true },
              { type: 'toast', message: 'You get some much-needed rest.' },
            ],
          },
          {
            id: 'noise_attraction',
            name: 'Sound Attracts the Infected',
            enabled: true,
            trigger: 'action_completed',
            logic: 'ALL',
            conditions: [{ type: 'has_flag', flag: 'loud_noise' }],
            actions: [{ type: 'spawn_enemy', enemyId: 'infected_wanderer', count: 1 }],
          },
        ],
      },
    });

    const parsed = parseAndLintSchemaPaste(chatGptLastLight, createDefaultWorldSchema());
    expect(parsed.ok).toBe(true);
    const merged = mergeWorldSchemaPatch(createDefaultWorldSchema(), parsed.schemaPatch, 'replace');

    // ensureWorldSchema preserves ALL fields (never wipes gmPersona, lootLore, inhabitants, occupations!)
    expect(merged.gmPersona?.name).toBe('The Observer');
    expect(merged.contentTone).toBe('mature_18');
    expect(merged.lootLore).toContain('realistic survival logic');
    expect(merged.uiTheme.heartIcon).toEqual({ kind: 'emoji', value: '🫀' });
    expect(merged.geography.mapMode).toBe('sandbox');

    // Redundant Health meter stripped, Hunger keeps 🍖 emoji and lower_good polarity
    expect(merged.meters.some((m) => m.id === 'health')).toBe(false);
    expect(merged.meters.find((m) => m.id === 'hunger')?.icon).toEqual({ kind: 'emoji', value: '🍖' });
    expect(merged.meters.find((m) => m.id === 'hunger')?.polarity).toBe('lower_good');

    // Inhabitants preserved with mapped factions & scaled vitality
    expect(merged.inhabitants?.length).toBe(2);
    expect(merged.inhabitants?.[0].faction).toBe('enemy');
    expect(merged.inhabitants?.[0].vitality).toBe(5);
    expect(merged.inhabitants?.[1].faction).toBe('friendly');

    // Occupation string skills mapped cleanly
    expect(merged.occupations?.[0].startingSkills.firstAid).toBe(2);

    // Weather string wind & ambienceStyle normalized
    expect(merged.weathers[0].wind).toBe(40);
    expect(merged.weathers[0].ambienceStyle).toBe('rain');
    expect(merged.weathers[1].ambienceStyle).toBe('storm');

    // Rules normalized with real conditions & actions (no empty IF / broken DO)
    expect(merged.rules.length).toBe(2);
    expect(merged.rules[0].trigger).toBe('on_tick');
    expect(merged.rules[0].conditions.length).toBe(1);
    expect(merged.rules[0].actions.length).toBe(2);
    expect(merged.rules[1].trigger).toBe('on_turn_end');
    expect(merged.rules[1].actions[0].kind).toBe('spawn_enemy');
  });

  it('merges inhabitants additively by id without wiping friendlies and normalizes rule-style attackEffects', () => {
    const first = parseAndLintSchemaPaste(
      JSON.stringify({
        schema: {
          inhabitants: [
            {
              id: 'trader_gus',
              name: "Gus 'Pawn' Dalton",
              faction: 'friendly',
              role: 'Trader',
              description: 'Pawn shop owner.',
              icon: { kind: 'emoji', value: '🧔' },
            },
            {
              id: 'shambler_horde',
              name: 'Shambler Horde',
              faction: 'enemy',
              role: 'Slow Swarm',
              description: 'Rotting dead.',
              icon: { kind: 'emoji', value: '🧟' },
              vitality: 2,
              attackEffects: [
                { kind: 'adjust_meter', meterId: 'infection', delta: 15 },
                { kind: 'set_flag', flag: 'bitten_by_dead' },
              ],
            },
          ],
        },
      })
    );
    expect(first.ok).toBe(true);
    const baseSchema = mergeWorldSchemaPatch(createDefaultWorldSchema(), first.schemaPatch!, 'merge');
    expect(baseSchema.inhabitants?.length).toBe(2);
    const shamblerV1 = baseSchema.inhabitants?.find((i) => i.id === 'shambler_horde');
    expect(shamblerV1?.attackEffects?.length).toBe(2);
    expect(shamblerV1?.attackEffects?.[0].meterDeltas?.infection).toBe(15);
    expect(shamblerV1?.attackEffects?.[1].setFlag).toBe('bitten_by_dead');

    // Second patch updates ONLY shambler_horde with chance: 40 and adds sprinter_dead — MUST keep trader_gus!
    const second = parseAndLintSchemaPaste(
      JSON.stringify({
        schema: {
          inhabitants: [
            {
              id: 'shambler_horde',
              name: 'Shambler Horde',
              faction: 'enemy',
              role: 'Slow Swarm',
              description: 'Rotting dead.',
              vitality: 2,
              attackEffects: [
                { kind: 'adjust_meter', meterId: 'infection', delta: 15, chance: 40 },
              ],
            },
            {
              id: 'sprinter_dead',
              name: 'Fresh Sprinter',
              faction: 'enemy',
              role: 'Fast Predator',
              description: 'Fast corpse.',
              vitality: 2,
              attackEffects: [
                { kind: 'adjust_meter', meterId: 'infection', delta: 20, chance: 55 },
              ],
            },
          ],
        },
      })
    );
    expect(second.ok).toBe(true);
    const merged = mergeWorldSchemaPatch(baseSchema, second.schemaPatch!, 'merge');
    expect(merged.inhabitants?.map((i) => i.id)).toEqual([
      'trader_gus',
      'shambler_horde',
      'sprinter_dead',
    ]);
    expect(
      merged.inhabitants?.find((i) => i.id === 'shambler_horde')?.attackEffects?.[0].chancePercent
    ).toBe(40);
  });
});
