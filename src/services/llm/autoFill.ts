import type { AiJobStatus, LlmSettings } from '../../types/rpg';
import { generateGmResponse } from './client';
import type { ChatMessage } from './promptBuilder';

export interface GeneratedScenario {
  title: string;
  location: string;
  sceneThreat: string;
  setting: string;
  openingScene: string;
  memoryNotes: string;
  openingChoices: {
    concrete: [string, string];
    openEndedHint: string;
  };
  model: string;
}

const SURPRISE_SEEDS = [
  'Skyship smugglers caught inside an electrical storm above a floating brass casino',
  'Two cursed debt-collectors hired to exorcise a sunken subway station in neo-Tokyo',
  'Survivors stranded inside a Victorian lighthouse as the ocean drains away overnight',
  'Goblin street-food chefs competing in a rigged royal banquet where the judges are vampires',
  'Deep-sea trench divers discovering a warm medieval cathedral glowing on the seabed',
  'Outlaw train robbers who just hijacked a locomotive carrying a sleeping mechanical dragon',
  'Time-looping academy detectives trapped in the last ten minutes before a moonfall',
  'Post-apocalyptic radio repair crew answering a distress call from an orbital hotel',
  'Disgraced alchemists breaking into a floating plague-quarantine library before dawn',
  'Mecha junkyard salvagers waking up an ancient war-machine that thinks it is a royal butler',
  'Border-town couriers smuggling a talking cursed mirror across a frozen salt desert',
  'Undercover bards infiltrating a monster auction beneath a flooded Venetian opera house',
  'Starship janitors accidentally left in command after the bridge crew vanishes in hyperspace',
  'Monster-hunting park rangers tracking an invisible beast through an abandoned mountain resort',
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
  const cleaned = rawText
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const keys = [
    'TITLE',
    'LOCATION',
    'THREAT',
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

  const singleLineKeys = new Set(['TITLE', 'LOCATION', 'THREAT', 'CHOICE1', 'CHOICE2', 'CHOICE3']);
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

  const c1 = (
    extracted.CHOICE1 || `Confront the immediate threat at ${location} head-on`
  ).replace(/^\d+[.)]\s*/, '');
  const c2 = (
    extracted.CHOICE2 || `Scout the surroundings quietly for cover, clues, or leverage`
  ).replace(/^\d+[.)]\s*/, '');
  const c3 = (
    extracted.CHOICE3 || `Improvise your own plan, speak in character, or use your gear`
  ).replace(/^(?:open[- ]ended\s*:\s*|\d+[.)]\s*)/i, '');

  return {
    title,
    location,
    sceneThreat,
    setting,
    openingScene,
    memoryNotes,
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
Output ONLY these exact labeled fields in plain text (no intro, no markdown code fences):
TITLE: <evocative 2-5 word campaign title>
LOCATION: <specific starting location>
THREAT: <urgent active threat or stakes in 1 concise line>
SETTING: <2-3 vivid sentences describing the world, tone, factions, and rules>
OPENING: <3-4 atmospheric sentences dropping the party straight into the opening scene with a concrete hook; do not control player actions>
MEMORY:
- <key fact or objective 1>
- <key fact or NPC/item 2>
CHOICE1: <concrete risky or bold opening move, 8-14 words>
CHOICE2: <alternative stealthy, investigative, or social move, 8-14 words>
CHOICE3: <short creative open-ended prompt inviting custom moves>`;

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

export async function generateCharacterBioFromIdea(params: {
  characterName: string;
  idea: string;
  settings: LlmSettings;
  variationSeed?: number;
  signal?: AbortSignal;
  onStatus?: (status: AiJobStatus) => void;
}): Promise<{ bio: string; model: string }> {
  const cleanName = params.characterName.trim() || 'Adventurer';
  const cleanIdea = params.idea.trim();
  const twist =
    params.variationSeed && params.variationSeed > 1
      ? ` Make it noticeably different from earlier drafts (take #${params.variationSeed}).`
      : '';

  const system = `You write concise, vivid tabletop RPG character bios (1 to 2 sentences, max 220 characters). Include class/role, one memorable quirk or flaw, and one signature piece of gear. Output ONLY the bio text with no quotes, no character name prefix, and no extra notes.${twist}`;

  const user = cleanIdea
    ? `Character Name: ${cleanName}\nRough Concept: ${cleanIdea}\nWrite a detailed 1-2 sentence RPG persona:`
    : `Character Name: ${cleanName}\nInvent a compelling 1-2 sentence RPG persona for this character:`;

  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const prompt = `${system}\n\n${user}\nBio:`;

  const adjustedSettings: LlmSettings = {
    ...params.settings,
    maxLength: 140,
    temperature: Math.min(1.1, Math.max(0.8, params.settings.temperature)),
  };

  const result = await generateGmResponse({
    prompt,
    messages,
    stopSequences: ['\n\n', '\nCharacter', '\nUser:'],
    settings: adjustedSettings,
    signal: params.signal,
    onStatus: params.onStatus ?? (() => {}),
  });

  const bio = result.text
    .trim()
    .replace(/^(?:Bio|Persona)\s*:\s*/i, '')
    .replace(/^["']|["']$/g, '')
    .trim();

  return { bio, model: result.model };
}
