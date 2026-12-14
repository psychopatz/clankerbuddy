import type { AiJobStatus, LlmSettings } from '../../types/rpg';
import { generateGmResponse } from './client';
import type { ChatMessage } from './promptBuilder';
import { extractReasoningAndContent } from './reasoning';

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

  const system = `You write concise, vivid tabletop RPG character appearance & characteristics blurbs (1 to 2 sentences, max 240 characters). Describe physical build, face/hair, distinctive attire/vibe, and mannerisms so both the GM and portrait generator can picture them clearly. Strictly honor every selected character sheet detail (gender, background/occupation, stats, world genre, magic availability, traits, and wished gear) — NEVER invent conflicting gear, magic in a no-magic world, or contradict the chosen occupation/gender. Output ONLY the description text with no quotes, no character name prefix, no thinking tags, and no extra notes.${twist}`;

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
