import type { AiJobStatus, LlmSettings, WorldRuleset } from '../../types/rpg';
import { parseProceduralRulesetLine } from '../rpg/aiAdjudicator';
import { inferAdaptiveRuleset } from '../rpg/ruleset';
import { isBrokenChoiceText, trimAtWordBoundary } from '../rpg/validator';
import { generateGmResponse } from './client';
import type { ChatMessage } from './promptBuilder';
import { extractReasoningAndContent } from './reasoning';

export interface GeneratedScenario {
  title: string;
  location: string;
  sceneThreat: string;
  setting: string;
  openingScene: string;
  memoryNotes: string;
  ruleset: WorldRuleset;
  openingChoices: {
    concrete: [string, string];
    openEndedHint: string;
  };
  model: string;
}

const SURPRISE_SEEDS = [
  'San Francisco blackout survival across foggy Chinatown alleys, BART tunnels, and Fisherman\'s Wharf piers (no mountains)',
  'Hardcore pitch-black bunker expedition where running out of Lantern Light in the dark is instant death',
  'Nuclear winter scavengers trading iodine tabs and fur coats across a frozen coastal highway',
  'Skyship smugglers caught inside a Mana Drain storm above a floating brass casino',
  'Cyberpunk street fixers juggling Fame, Rizz, and Wanted Heat across neon night-market alleys',
  'Survivors stranded inside a Victorian lighthouse as the ocean drains away overnight',
  'Deep-sea trench divers discovering a warm medieval cathedral glowing on the seabed',
  'Velvet Penthouse after-hours comedy-drama where Rizz, Composure, and shameless charm decide who wins the VIP suite (18+ spicy sandbox)',
  'Post-apocalyptic radio repair crew answering a distress call from an orbital hotel with failing Oxygen',
  'Disgraced alchemists breaking into a plague-quarantine library before dawn while Blight creeps up',
  'Border-town couriers smuggling a talking cursed mirror across a frozen salt desert',
  'Undercover bards infiltrating a monster auction beneath a flooded Venetian opera house',
  'Starship janitors accidentally left in command after the bridge crew vanishes in hyperspace',
  'Monster-hunting park rangers tracking an invisible beast through an abandoned winter resort',
];

export function pickRandomScenarioIdea(exclude?: string): string {
  const cleanExclude = exclude?.trim().toLowerCase() ?? '';
  const pool = cleanExclude
    ? SURPRISE_SEEDS.filter((s) => s.toLowerCase() !== cleanExclude)
    : SURPRISE_SEEDS;
  const activePool = pool.length > 0 ? pool : SURPRISE_SEEDS;
  return activePool[Math.floor(Math.random() * activePool.length)];
}

/**
 * Parses line-labeled scenario output (`TITLE:`, `LOCATION:`, `THREAT:`, etc.)
 * resiliently so even small 3B-8B AI Horde or local ONNX models auto-fill cleanly
 * without strict JSON syntax crashes.
 */
export function parseGeneratedScenario(
  rawText: string,
  idea: string,
  model: string
): GeneratedScenario {
  const { content: strippedRaw } = extractReasoningAndContent(rawText);
  const cleaned = strippedRaw
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const keys = [
    'TITLE',
    'LOCATION',
    'THREAT',
    'RULESET',
    'SETTING',
    'OPENING',
    'MEMORY',
    'CHOICE1',
    'CHOICE2',
    'CHOICE3',
  ] as const;

  const extracted: Record<string, string> = {};
  const tagRegex = new RegExp(
    `(?:^|\\n)\\s*(?:\\*{0,2}|#{1,3}\\s*)?(${keys.join('|')})(?:\\*{0,2})\\s*:\\s*`,
    'gi'
  );

  const matches: { key: string; start: number; contentStart: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(cleaned)) !== null) {
    matches.push({
      key: m[1].toUpperCase(),
      start: m.index,
      contentStart: m.index + m[0].length,
    });
  }

  const singleLineKeys = new Set([
    'TITLE',
    'LOCATION',
    'THREAT',
    'RULESET',
    'CHOICE1',
    'CHOICE2',
    'CHOICE3',
  ]);
  let overflowNarrative = '';

  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : cleaned.length;
    const rawSlice = cleaned
      .slice(cur.contentStart, nextStart)
      .trim()
      .replace(/^\*{1,2}|\*{1,2}$/g, '')
      .trim();

    if (!rawSlice || extracted[cur.key]) continue;

    if (singleLineKeys.has(cur.key)) {
      const [firstLine, ...restLines] = rawSlice.split('\n');
      extracted[cur.key] = firstLine.trim().replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
      const trailing = restLines.join('\n').trim();
      if (trailing.length > 30 && !overflowNarrative) {
        overflowNarrative = trailing;
      }
    } else {
      extracted[cur.key] = rawSlice;
    }
  }

  const fallbackTitle = idea
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

  const title = (extracted.TITLE || fallbackTitle || 'Custom Adventure').slice(0, 80);
  const location = (extracted.LOCATION || 'Frontier Outpost').slice(0, 120);
  const sceneThreat = (extracted.THREAT || 'Rising danger closes in on the party').slice(0, 180);
  const setting =
    extracted.SETTING ||
    `An interactive multiplayer RPG world built around: ${idea.trim()}. Factions vie for control while resources and trust remain scarce.`;
  const openingScene =
    extracted.OPENING ||
    overflowNarrative ||
    (matches.length === 0 && cleaned.length > 40
      ? cleaned
      : `The air hums with tension at ${location}. ${sceneThreat}. Your party exchanges a quick glance—whatever happens next starts right now.`);

  const rawMemory = extracted.MEMORY || `- Premise: ${idea.trim()}\n- Location: ${location}`;
  const memoryNotes = rawMemory
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => (line.startsWith('-') ? line : `- ${line.replace(/^[*•]\s*/, '')}`))
    .join('\n');

  const rawC1 = (extracted.CHOICE1 || '').replace(/^\d+[.)]\s*/, '').trim();
  const rawC2 = (extracted.CHOICE2 || '').replace(/^\d+[.)]\s*/, '').trim();
  const rawC3 = (extracted.CHOICE3 || '').replace(/^(?:open[- ]ended\s*:\s*|\d+[.)]\s*)/i, '').trim();

  const cleanLoc = trimAtWordBoundary(location, 42);
  const c1 = !isBrokenChoiceText(rawC1)
    ? rawC1
    : `Confront the immediate threat at ${cleanLoc || 'the scene'} head-on`;
  const c2 = !isBrokenChoiceText(rawC2)
    ? rawC2
    : `Scout the surroundings quietly for cover, clues, or leverage`;
  const c3 = !isBrokenChoiceText(rawC3)
    ? rawC3
    : `Improvise your own plan, speak in character, or use your gear`;

  const finalTitle = trimAtWordBoundary(title, 72) || 'Custom Adventure';
  const finalLocation = trimAtWordBoundary(location, 96) || 'Frontier Outpost';
  const finalThreat = trimAtWordBoundary(sceneThreat, 160) || 'Rising danger closes in on the party';
  const fallbackRuleset = inferAdaptiveRuleset({
    title: finalTitle,
    location: finalLocation,
    sceneThreat: finalThreat,
    setting,
  });
  const ruleset = parseProceduralRulesetLine(extracted.RULESET, fallbackRuleset);

  return {
    title: finalTitle,
    location: finalLocation,
    sceneThreat: finalThreat,
    setting,
    openingScene,
    memoryNotes,
    ruleset,
    openingChoices: {
      concrete: [c1, c2],
      openEndedHint: c3,
    },
    model,
  };
}

export async function generateScenarioFromIdea(params: {
  idea: string;
  settings: LlmSettings;
  variationSeed?: number;
  signal?: AbortSignal;
  onStatus?: (status: AiJobStatus) => void;
}): Promise<GeneratedScenario> {
  const cleanIdea = params.idea.trim() || pickRandomScenarioIdea();
  const variationHint =
    params.variationSeed && params.variationSeed > 1
      ? ` (Give a fresh, distinct creative twist — variation #${params.variationSeed}.)`
      : '';

  const system = `You are a tabletop RPG campaign designer. Expand the user's short idea into a rich, immediately playable multiplayer RPG setup.${variationHint}
Output ONLY these labeled plain-text fields with real content (no intro, no markdown code fences, no angle-bracket placeholders):
TITLE: short 2 to 5 word campaign title
LOCATION: concise starting location name (under 10 words)
THREAT: one concise urgent active threat
RULESET: genre_name | resource_name (like Mana, Stamina, Steam, Qi, Charge, or Resolve) | magic yes or no | BodyStat, MindStat, CraftStat
SETTING: 2 to 3 vivid sentences describing the world, tone, and factions
OPENING: 3 to 4 atmospheric sentences dropping the party into the opening scene with a concrete hook without controlling player actions
MEMORY:
- first key lore fact or objective
- second key NPC, hazard, or lead
CHOICE1: one concrete bold opening move in 8 to 14 words
CHOICE2: one alternative stealthy, investigative, or social move in 8 to 14 words
CHOICE3: one short open-ended prompt inviting custom moves`;

  const user = `Campaign Idea: ${cleanIdea}`;
  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const prompt = `${system}\n\n${user}\n\nTITLE:`;

  // Local ONNX WASM/WebGPU works best with a tight 260-token cap so it completes quickly;
  // remote APIs / Horde get 420+ tokens for extra detail.
  const isLocalOnnx = params.settings.provider === 'onnx';
  const adjustedSettings: LlmSettings = {
    ...params.settings,
    maxLength: isLocalOnnx
      ? Math.min(260, Math.max(180, params.settings.maxLength))
      : Math.max(420, params.settings.maxLength),
    temperature: Math.min(1.15, Math.max(0.75, params.settings.temperature)),
  };

  const result = await generateGmResponse({
    prompt,
    messages,
    stopSequences: ['\n###', '\nUser:', '\nCampaign Idea:'],
    settings: adjustedSettings,
    signal: params.signal,
    onStatus: params.onStatus ?? (() => {}),
  });

  // For raw completion backends (AI Horde), re-attach "TITLE:" prefix if omitted
  const normalizedRaw = /^\s*TITLE\s*:/i.test(result.text)
    ? result.text
    : `TITLE: ${result.text}`;

  return parseGeneratedScenario(normalizedRaw, cleanIdea, result.model);
}

export interface CharacterBioContext {
  gender?: string;
  occupation?: string;
  startingSkills?: string[];
  statsSummary?: string;
  strength?: string;
  flaw?: string;
  wishedItems?: string[];
  worldTitle?: string;
  worldSetting?: string;
  genre?: string;
  magicAllowed?: boolean;
  resourceLabel?: string;
}

export async function generateCharacterBioFromIdea(params: {
  characterName: string;
  idea: string;
  context?: CharacterBioContext;
  settings: LlmSettings;
  variationSeed?: number;
  signal?: AbortSignal;
  onStatus?: (status: AiJobStatus) => void;
}): Promise<{ bio: string; model: string }> {
  const cleanName = params.characterName.trim() || 'Adventurer';
  const cleanIdea = params.idea.trim();
  const ctx = params.context;
  const twist =
    params.variationSeed && params.variationSeed > 1
      ? ` Make it noticeably different from earlier drafts (take #${params.variationSeed}).`
      : '';

  const system = `You write concise, vivid tabletop RPG character bios (1 to 2 sentences, max 240 characters). Strictly honor every selected character sheet detail (gender, background/occupation, stats, world genre, magic availability, traits, and wished gear) — NEVER invent conflicting gear, magic in a no-magic world, or contradict the chosen occupation/gender. Output ONLY the bio text with no quotes, no character name prefix, no thinking tags, and no extra notes.${twist}`;

  const detailLines: string[] = [`Character Name: ${cleanName}`];
  if (ctx?.gender) detailLines.push(`Gender: ${ctx.gender}`);
  if (ctx?.occupation) {
    const sk = ctx.startingSkills?.length ? ` (${ctx.startingSkills.join(', ')})` : '';
    detailLines.push(`Background / Occupation: ${ctx.occupation}${sk}`);
  }
  if (ctx?.statsSummary) detailLines.push(`Stats: ${ctx.statsSummary}`);
  if (ctx?.strength) detailLines.push(`Strength Trait: ${ctx.strength}`);
  if (ctx?.flaw) detailLines.push(`Flaw / Drawback: ${ctx.flaw}`);
  if (ctx?.wishedItems && ctx.wishedItems.length > 0) {
    detailLines.push(`Wished Gear: ${ctx.wishedItems.join(', ')}`);
  }
  if (ctx?.worldTitle || ctx?.genre) {
    detailLines.push(
      `Campaign World: ${ctx.worldTitle || 'Custom'} (${ctx.genre || 'RPG'}, ${
        ctx.magicAllowed ? `magic enabled, resource: ${ctx.resourceLabel || 'Mana'}` : 'no magic'
      })`
    );
  }
  if (ctx?.worldSetting) {
    detailLines.push(`World Setting: ${ctx.worldSetting.slice(0, 220)}`);
  }
  if (cleanIdea) detailLines.push(`Player Concept Notes: ${cleanIdea}`);
  detailLines.push('Write a grounded 1-2 sentence RPG persona matching all details above:');

  const user = detailLines.join('\n');

  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const prompt = `${system}\n\n${user}\nBio:`;

  const isLocalOnnx = params.settings.provider === 'onnx';
  const adjustedSettings: LlmSettings = {
    ...params.settings,
    // Give remote/reasoning models headroom so <think> blocks never truncate the actual bio!
    maxLength: isLocalOnnx ? 160 : Math.max(380, Math.min(640, params.settings.maxLength)),
    temperature: Math.min(1.05, Math.max(0.7, params.settings.temperature)),
  };

  const result = await generateGmResponse({
    prompt,
    messages,
    stopSequences: ['\nCharacter', '\nUser:'],
    settings: adjustedSettings,
    signal: params.signal,
    onStatus: params.onStatus ?? (() => {}),
  });

  const extracted = extractReasoningAndContent(result.text, result.reasoning || '');
  const bio = (extracted.content || result.text)
    .trim()
    .replace(/^(?:Bio|Persona)\s*:\s*/i, '')
    .replace(/^["']|["']$/g, '')
    .split(/\n{2,}/)[0]
    .trim();

  return { bio, model: result.model };
}
