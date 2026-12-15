import type {
  CharacterProfile,
  CombatEncounter,
  EnemyIntentKind,
  EnemyStatusKind,
  LlmSettings,
  RoomEnemy,
  SkillId,
  TerrainTag,
  WorldConfig,
} from '../../types/rpg';
import { generateGmResponse } from '../llm/client';
import type { CheckDifficulty } from './skillCheck';

export interface AgenticStuntBranch {
  enemyDamage?: number; // clamped 0..3
  status?: EnemyStatusKind;
  moraleDelta?: number; // clamped -45..20
  terrainTag?: TerrainTag;
  consumePropId?: string;
  deescalate?: boolean;
  playerComplication?: 'off_balance' | 'minor_wound' | 'noise_spike';
  narrative: string;
}

export interface AgenticStuntPlan {
  skill: SkillId;
  difficulty: CheckDifficulty;
  intentLabel: string;
  onSuccess: AgenticStuntBranch;
  onMixed: AgenticStuntBranch;
  onMiss: AgenticStuntBranch;
  source: 'llm' | 'engine';
}

export interface AgenticEnemyDirective {
  enemyId: string;
  nextIntentKind: EnemyIntentKind;
  nextIntentLabel: string;
  bark: string;
  moraleDelta?: number;
  terrainTag?: TerrainTag;
}

const VALID_SKILLS = new Set<SkillId>([
  'combat',
  'stealth',
  'endurance',
  'perception',
  'persuasion',
  'scavenging',
  'firstAid',
  'mechanics',
  'scouting',
]);
const VALID_DIFFS = new Set<CheckDifficulty>(['easy', 'normal', 'hard', 'extreme']);
const VALID_STATUSES = new Set<EnemyStatusKind>([
  'staggered',
  'blinded',
  'pinned',
  'burning',
  'exposed',
  'panicked',
]);
const VALID_TERRAINS = new Set<TerrainTag>([
  'smoke_cover',
  'slick_ground',
  'burning_floor',
  'broken_cover',
  'pitch_dark',
]);
const VALID_INTENTS = new Set<EnemyIntentKind>(['heavy', 'quick', 'prowl', 'debuff']);

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/**
 * Compact (~180-token) grounded battlefield snapshot fed into both Tier-1 Stunt Referee
 * and Tier-2 Enemy Tactician so the LLM never hallucinates stats, props, or enemies.
 */
export function buildCombatSnapshot(
  world: WorldConfig,
  combat: CombatEncounter,
  actor: CharacterProfile,
  enemies: RoomEnemy[]
): string {
  const weather = world.weather?.customLabel || world.weather?.kind || 'clear';
  const tempC = Math.round(world.weather?.ambientTempC ?? 17);
  const props = (combat.props ?? [])
    .filter((p) => !p.used)
    .map((p) => `${p.id}="${p.label}" (${p.verb})`)
    .join(', ');
  const terrain = (combat.terrainTags ?? []).join(', ') || 'standard';
  const foeLines = enemies
    .filter((e) => !e.defeated)
    .map(
      (e) =>
        `${e.id}:${e.name} VIT ${e.vitality}/${e.maxVitality} Morale ${e.morale ?? 80}/100 Status[${(e.statuses ?? []).join(',') || 'none'}] Intent:${e.intent?.label || 'attack'}`
    )
    .join(' | ');
  const gearNames = actor.gear
    .slice(0, 6)
    .map((g) => g.name)
    .join(', ');

  return [
    `World: ${world.title} (${world.setting.slice(0, 100)}) | Weather: ${weather} ${tempC}°C | Round ${combat.round}`,
    `Actor: ${actor.name} HP ${actor.hp}/100 Stamina ${Math.round(actor.energy)} Gear[${gearNames || 'unarmed'}]`,
    `Enemies: ${foeLines}`,
    `Available Props: ${props || 'none'} | Terrain: ${terrain}`,
    combat.lastExchangeSummary ? `Last Exchange: ${combat.lastExchangeSummary.slice(0, 140)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Instant 0ms deterministic stunt adjudicator used in Engine-Only mode or as LLM fallback.
 */
export function buildDeterministicStuntPlan(
  actionText: string,
  combat: CombatEncounter,
  actor: CharacterProfile,
  enemies: RoomEnemy[]
): AgenticStuntPlan {
  const lower = actionText.toLowerCase();
  const target = enemies.find((e) => !e.defeated) ?? enemies[0];
  const targetName = target?.name || 'the hostile';
  const unusedProp = (combat.props ?? []).find((p) => !p.used);

  // Social / Parley / Intimidate / Bribe stunt
  if (/\b(parley|talk|negotiate|bribe|offer|surrender|intimidate|threaten|bluff|stop|truce|mercy|calm)\b/.test(lower)) {
    return {
      skill: 'persuasion',
      difficulty: (target?.morale ?? 80) <= 45 ? 'easy' : 'normal',
      intentLabel: 'Parley / Intimidate',
      onSuccess: {
        enemyDamage: 0,
        moraleDelta: -36,
        status: 'panicked',
        deescalate: (target?.morale ?? 80) <= 40,
        narrative: `${actor.name}'s words cut through the tension — ${targetName} hesitates, resolve cracking!`,
      },
      onMixed: {
        enemyDamage: 0,
        moraleDelta: -18,
        playerComplication: 'off_balance',
        narrative: `${targetName} falters briefly at ${actor.name}'s challenge, still wary and coiled to strike.`,
      },
      onMiss: {
        moraleDelta: 5,
        playerComplication: 'minor_wound',
        narrative: `${targetName} scoffs at ${actor.name}'s words and lunges through the opening!`,
      },
      source: 'engine',
    };
  }

  // Fire / Ignite / Smoke / Blind stunt
  if (/\b(fire|burn|ignite|torch|flame|molotov|oil|lamp|spark)\b/.test(lower)) {
    return {
      skill: 'mechanics',
      difficulty: 'normal',
      intentLabel: 'Incendiary Stunt',
      onSuccess: {
        enemyDamage: 2,
        status: 'burning',
        moraleDelta: -24,
        terrainTag: 'burning_floor',
        consumePropId: unusedProp?.id,
        narrative: `${actor.name} sparks a flare across ${targetName}'s flank — flames catch and drive them back!`,
      },
      onMixed: {
        enemyDamage: 1,
        status: 'burning',
        moraleDelta: -12,
        playerComplication: 'noise_spike',
        narrative: `Heat singes ${targetName} as ${actor.name} scrambles back from the flash!`,
      },
      onMiss: {
        playerComplication: 'off_balance',
        narrative: `The spark fizzles short of ${targetName}, leaving ${actor.name} exposed!`,
      },
      source: 'engine',
    };
  }

  // Blind / Dirt / Dust / Flash stunt
  if (/\b(blind|dirt|dust|sand|eyes|flash|smoke|throw|distract)\b/.test(lower)) {
    return {
      skill: 'perception',
      difficulty: 'normal',
      intentLabel: 'Blinding Feint',
      onSuccess: {
        enemyDamage: 1,
        status: 'blinded',
        moraleDelta: -14,
        terrainTag: 'smoke_cover',
        narrative: `${actor.name} blindsides ${targetName}'s vision — they reel back, swinging wild!`,
      },
      onMixed: {
        enemyDamage: 0,
        status: 'exposed',
        moraleDelta: -8,
        playerComplication: 'off_balance',
        narrative: `${targetName} flinches aside, exposing their flank even as they clip ${actor.name}.`,
      },
      onMiss: {
        playerComplication: 'minor_wound',
        narrative: `${targetName} reads the feint and punishes ${actor.name}'s reach!`,
      },
      source: 'engine',
    };
  }

  // Environmental prop / topple / shove / trip stunt
  if (/\b(kick|topple|push|shove|trip|crate|shelf|table|door|hatch|drop|slam|pin)\b/.test(lower) || unusedProp) {
    return {
      skill: 'stealth',
      difficulty: 'normal',
      intentLabel: unusedProp ? `Use ${unusedProp.label}` : 'Tactical Shove',
      onSuccess: {
        enemyDamage: 2,
        status: 'staggered',
        moraleDelta: -18,
        consumePropId: unusedProp?.id,
        narrative: `${actor.name} drives ${unusedProp ? unusedProp.label : 'weight and momentum'} into ${targetName}, staggering them off-balance!`,
      },
      onMixed: {
        enemyDamage: 1,
        status: 'staggered',
        moraleDelta: -10,
        consumePropId: unusedProp?.id,
        playerComplication: 'off_balance',
        narrative: `${actor.name} throws ${targetName} off-stride, though the recoil costs their footing!`,
      },
      onMiss: {
        playerComplication: 'minor_wound',
        narrative: `${targetName} sidesteps the shove and counters hard into ${actor.name}!`,
      },
      source: 'engine',
    };
  }

  return {
    skill: 'combat',
    difficulty: 'normal',
    intentLabel: 'Improvised Maneuver',
    onSuccess: {
      enemyDamage: 2,
      status: 'exposed',
      moraleDelta: -14,
      narrative: `${actor.name} pulls off an improvised strike that catches ${targetName} wide open!`,
    },
    onMixed: {
      enemyDamage: 1,
      moraleDelta: -8,
      playerComplication: 'off_balance',
      narrative: `${actor.name} lands a gritty blow on ${targetName} in a rough scramble.`,
    },
    onMiss: {
      playerComplication: 'minor_wound',
      narrative: `The improvised maneuver falls short and ${targetName} capitalizes!`,
    },
    source: 'engine',
  };
}

function sanitizeBranch(raw: unknown, fallback: AgenticStuntBranch): AgenticStuntBranch {
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Record<string, unknown>;
  const dmg = Number.isFinite(Number(r.enemyDamage))
    ? clamp(Math.round(Number(r.enemyDamage)), 0, 3)
    : fallback.enemyDamage;
  const status = VALID_STATUSES.has(r.status as EnemyStatusKind)
    ? (r.status as EnemyStatusKind)
    : fallback.status;
  const moraleDelta = Number.isFinite(Number(r.moraleDelta))
    ? clamp(Math.round(Number(r.moraleDelta)), -45, 20)
    : fallback.moraleDelta;
  const terrainTag = VALID_TERRAINS.has(r.terrainTag as TerrainTag)
    ? (r.terrainTag as TerrainTag)
    : fallback.terrainTag;
  const narrative =
    typeof r.narrative === 'string' && r.narrative.trim().length >= 8
      ? r.narrative.trim().slice(0, 190)
      : fallback.narrative;
  const comp =
    r.playerComplication === 'off_balance' ||
    r.playerComplication === 'minor_wound' ||
    r.playerComplication === 'noise_spike'
      ? r.playerComplication
      : fallback.playerComplication;

  return {
    enemyDamage: dmg,
    status,
    moraleDelta,
    terrainTag,
    consumePropId: typeof r.consumePropId === 'string' ? r.consumePropId : fallback.consumePropId,
    deescalate: typeof r.deescalate === 'boolean' ? r.deescalate : fallback.deescalate,
    playerComplication: comp,
    narrative,
  };
}

/**
 * Tier-1 Bounded Agentic Stunt Referee:
 * Turns ANY creative freeform player combat action into a strictly clamped engine Stunt Plan.
 */
export async function adjudicateAgenticStunt(params: {
  world: WorldConfig;
  combat: CombatEncounter;
  actor: CharacterProfile;
  enemies: RoomEnemy[];
  actionText: string;
  settings: LlmSettings;
}): Promise<AgenticStuntPlan> {
  const fallback = buildDeterministicStuntPlan(
    params.actionText,
    params.combat,
    params.actor,
    params.enemies
  );
  if (params.settings.provider === 'engine-only') {
    return fallback;
  }

  const snapshot = buildCombatSnapshot(params.world, params.combat, params.actor, params.enemies);
  const system = [
    'You are a Bounded Tactical Combat Referee. Adjudicate the player\'s improvised combat move strictly using engine primitives.',
    'Respond with ONLY a single valid JSON object (no markdown prose):',
    '{"skill":"combat|stealth|endurance|perception|persuasion|scavenging|firstAid|mechanics|scouting","difficulty":"easy|normal|hard|extreme","intentLabel":"Short Move Title","onSuccess":{"enemyDamage":0-3,"status":"staggered|blinded|pinned|burning|exposed|panicked","moraleDelta":-40..0,"terrainTag":"smoke_cover|slick_ground|burning_floor|broken_cover|pitch_dark","consumePropId":"optional prop id","deescalate":false,"narrative":"1 vivid 3rd-person sentence"},"onMixed":{"enemyDamage":0-2,"moraleDelta":-20..0,"playerComplication":"off_balance|minor_wound|noise_spike","narrative":"1 vivid sentence"},"onMiss":{"playerComplication":"minor_wound|off_balance","narrative":"1 vivid sentence"}}',
    'Only set deescalate:true if the move is a genuine parley/surrender/bribe/intimidation. Never invent unowned items.',
  ].join('\n');
  const user = `${snapshot}\nPlayer Stunt: "${params.actionText.slice(0, 220)}"`;

  try {
    const res = await generateGmResponse({
      prompt: `${system}\n\n${user}`,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      stopSequences: [],
      settings: {
        ...params.settings,
        maxLength: Math.min(params.settings.maxLength || 320, 320),
      },
      onStatus: () => {},
    });
    const cleaned = res.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s < 0 || e <= s) return fallback;
    const parsed = JSON.parse(cleaned.slice(s, e + 1)) as Record<string, unknown>;
    return {
      skill: VALID_SKILLS.has(parsed.skill as SkillId) ? (parsed.skill as SkillId) : fallback.skill,
      difficulty: VALID_DIFFS.has(parsed.difficulty as CheckDifficulty)
        ? (parsed.difficulty as CheckDifficulty)
        : fallback.difficulty,
      intentLabel:
        typeof parsed.intentLabel === 'string' && parsed.intentLabel.trim().length >= 3
          ? parsed.intentLabel.trim().slice(0, 42)
          : fallback.intentLabel,
      onSuccess: sanitizeBranch(parsed.onSuccess, fallback.onSuccess),
      onMixed: sanitizeBranch(parsed.onMixed, fallback.onMixed),
      onMiss: sanitizeBranch(parsed.onMiss, fallback.onMiss),
      source: 'llm',
    };
  } catch {
    return fallback;
  }
}

/**
 * Tier-2 Agentic Enemy Tactician (async between rounds):
 * Adapts the surviving enemy's NEXT telegraphed intent and emits a reactive 1-line in-character bark.
 */
export async function runAgenticEnemyTactician(params: {
  world: WorldConfig;
  combat: CombatEncounter;
  actor: CharacterProfile;
  enemies: RoomEnemy[];
  settings: LlmSettings;
}): Promise<AgenticEnemyDirective | null> {
  const lead = params.enemies.find((e) => !e.defeated);
  if (!lead) return null;

  // Deterministic heuristic bark & adaptation for Engine-Only mode
  const morale = lead.morale ?? 80;
  const fallbackBark =
    morale <= 30
      ? `"Back off — this isn't worth dying for!"`
      : lead.statuses?.includes('staggered')
        ? `"Gah—! Hold still!"`
        : lead.statuses?.includes('blinded')
          ? `"Can't see—where did they go?!"`
          : lead.vitality <= Math.ceil(lead.maxVitality * 0.4)
            ? `"You'll pay for that!"`
            : `"Don't let them breathe!"`;
  const fallbackDirective: AgenticEnemyDirective = {
    enemyId: lead.id,
    nextIntentKind:
      morale <= 30 ? 'prowl' : lead.statuses?.includes('staggered') ? 'quick' : lead.intent?.kind ?? 'quick',
    nextIntentLabel:
      morale <= 30 ? 'Desperate Retreat Feint' : lead.intent?.label || 'Press the Attack',
    bark: fallbackBark,
  };

  if (params.settings.provider === 'engine-only') {
    return fallbackDirective;
  }

  const snapshot = buildCombatSnapshot(params.world, params.combat, params.actor, params.enemies);
  const system = [
    'You are the Tactical Enemy AI for this battle. React to the last exchange, choose the lead enemy\'s NEXT telegraphed move, and write a punchy 1-line in-character bark (under 75 chars).',
    'Respond with ONLY a single valid JSON object:',
    '{"nextIntentKind":"heavy|quick|prowl|debuff","nextIntentLabel":"Short Move Name (max 32 chars)","bark":"Short in-character reaction line"}',
  ].join('\n');

  try {
    const res = await generateGmResponse({
      prompt: `${system}\n\n${snapshot}`,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: snapshot },
      ],
      stopSequences: [],
      settings: {
        ...params.settings,
        maxLength: 140,
      },
      onStatus: () => {},
    });
    const cleaned = res.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s < 0 || e <= s) return fallbackDirective;
    const parsed = JSON.parse(cleaned.slice(s, e + 1)) as Record<string, unknown>;
    return {
      enemyId: lead.id,
      nextIntentKind: VALID_INTENTS.has(parsed.nextIntentKind as EnemyIntentKind)
        ? (parsed.nextIntentKind as EnemyIntentKind)
        : fallbackDirective.nextIntentKind,
      nextIntentLabel:
        typeof parsed.nextIntentLabel === 'string' && parsed.nextIntentLabel.trim().length >= 3
          ? parsed.nextIntentLabel.trim().slice(0, 36)
          : fallbackDirective.nextIntentLabel,
      bark:
        typeof parsed.bark === 'string' && parsed.bark.trim().length >= 4
          ? parsed.bark.trim().slice(0, 84)
          : fallbackDirective.bark,
    };
  } catch {
    return fallbackDirective;
  }
}
