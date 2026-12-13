import type { CharacterProfile, StoryEntry, WorldConfig } from '../../types/rpg';

export interface BuildPromptInput {
  world: WorldConfig;
  participants: CharacterProfile[];
  entries: StoryEntry[];
  mode: 'respond' | 'continue';
  maxContextLength: number;
  maxLength: number;
}

export interface BuiltPrompt {
  prompt: string;
  stopSequences: string[];
  estimatedTokens: number;
  includedEntries: number;
}

const CHARS_PER_TOKEN = 3.5;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function formatEntryForPrompt(entry: StoryEntry): string {
  const body = entry.content.trim();
  if (!body) return '';

  switch (entry.kind) {
    case 'gm':
      return `GM: ${body}`;
    case 'dialogue': {
      const quoted = body.startsWith('"') && body.endsWith('"') ? body : `"${body}"`;
      return `${entry.authorName} says: ${quoted}`;
    }
    case 'action':
      return `${entry.authorName}: ${body}`;
    case 'system':
      return `[Scene Note: ${body}]`;
    case 'ooc':
      return '';
  }
}

export function buildRpgPrompt({
  world,
  participants,
  entries,
  mode,
  maxContextLength,
  maxLength,
}: BuildPromptInput): BuiltPrompt {
  const headerParts: string[] = [
    '### GAME MASTER INSTRUCTIONS',
    world.gmInstructions.trim(),
    '',
    `### WORLD: ${world.title.trim() || 'Untitled Campaign'}`,
    world.setting.trim(),
  ];

  if (participants.length > 0) {
    headerParts.push('', '### PLAYER CHARACTERS');
    for (const p of participants) {
      const bio = p.persona.trim() ? ` — ${p.persona.trim()}` : '';
      headerParts.push(`- ${p.name.trim() || 'Adventurer'}${bio}`);
    }
  }

  if (world.memoryNotes.trim()) {
    headerParts.push('', '### STORY MEMORY & KEY FACTS', world.memoryNotes.trim());
  }

  headerParts.push('', '### STORY CHRONICLE');
  const header = `${headerParts.join('\n')}\n`;

  const footer =
    mode === 'continue'
      ? '\n[Continue narrating the scene directly as GM without taking over player characters.]\nGM:'
      : '\nGM:';

  // Reserve space for generated tokens + safety margin
  const promptTokenBudget = Math.max(512, maxContextLength - maxLength - 160);
  const maxPromptChars = Math.floor(promptTokenBudget * CHARS_PER_TOKEN);
  const historyBudgetChars = Math.max(600, maxPromptChars - header.length - footer.length);

  // Filter out OOC player banter and empty lines so they never pollute the RPG context
  const inCharacter = entries
    .filter((e) => e.kind !== 'ooc')
    .map((e) => formatEntryForPrompt(e))
    .filter(Boolean);

  const selected: string[] = [];
  let usedChars = 0;

  for (let i = inCharacter.length - 1; i >= 0; i -= 1) {
    const line = inCharacter[i];
    const cost = line.length + 2;
    if (selected.length > 0 && usedChars + cost > historyBudgetChars) {
      break;
    }
    selected.push(line);
    usedChars += cost;
  }

  selected.reverse();

  const prompt = `${header}${selected.join('\n\n')}${footer}`;

  const stopSet = new Set<string>(['\n###', '\nPlayer:', '\nUser:']);
  for (const p of participants) {
    const clean = p.name.trim();
    if (clean) {
      stopSet.add(`\n${clean}:`);
      stopSet.add(`\n${clean} says:`);
    }
  }

  return {
    prompt,
    stopSequences: Array.from(stopSet).slice(0, 8),
    estimatedTokens: estimateTokens(prompt),
    includedEntries: selected.length,
  };
}
