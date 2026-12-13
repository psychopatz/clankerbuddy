import type { CharacterProfile, StoryEntry, WorldConfig } from '../../types/rpg';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface BuildPromptInput {
  world: WorldConfig;
  participants: CharacterProfile[];
  entries: StoryEntry[];
  mode: 'respond' | 'continue';
  maxContextLength: number;
  maxLength: number;
}

export interface BuiltPrompt {
  /** Plain-text prompt for raw completion backends (AI Horde v2). */
  prompt: string;
  /** Structured chat messages for OpenAI-compatible /chat/completions backends. */
  messages: ChatMessage[];
  stopSequences: string[];
  estimatedTokens: number;
  includedEntries: number;
}

const CHARS_PER_TOKEN = 3.5;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/**
 * Returns a unique display label for each character so the Game Master
 * never confuses two players—even if both picked the same character name.
 */
export function buildSpeakerMap(participants: CharacterProfile[]): Map<string, string> {
  const nameCounts = new Map<string, number>();
  for (const p of participants) {
    const key = p.name.trim().toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }

  const map = new Map<string, string>();
  for (const p of participants) {
    const cleanName = p.name.trim() || p.handle.trim() || 'Adventurer';
    const isDuplicate = (nameCounts.get(cleanName.toLowerCase()) ?? 0) > 1;
    const label = isDuplicate && p.handle.trim() ? `${cleanName} (@${p.handle.trim()})` : cleanName;
    map.set(p.peerId, label);
    if (p.accountId) {
      map.set(`acct:${p.accountId}`, label);
    }
  }
  return map;
}

export function resolveEntrySpeaker(entry: StoryEntry, speakerMap: Map<string, string>): string {
  if (entry.authorAccountId && speakerMap.has(`acct:${entry.authorAccountId}`)) {
    return speakerMap.get(`acct:${entry.authorAccountId}`)!;
  }
  if (speakerMap.has(entry.authorPeerId)) {
    return speakerMap.get(entry.authorPeerId)!;
  }
  return entry.authorName.trim() || entry.authorHandle?.trim() || 'Adventurer';
}

export function formatEntryForPrompt(
  entry: StoryEntry,
  speakerMap: Map<string, string>
): string {
  const body = entry.content.trim();
  if (!body) return '';

  const speaker = resolveEntrySpeaker(entry, speakerMap);

  switch (entry.kind) {
    case 'gm':
      return `GM: ${body}`;
    case 'dialogue': {
      const quoted = body.startsWith('"') && body.endsWith('"') ? body : `"${body}"`;
      return `${speaker} says: ${quoted}`;
    }
    case 'action':
      return `${speaker}: ${body}`;
    case 'system':
      return `[Scene Note: ${body}]`;
    case 'ooc':
      return '';
  }
}

export function buildSystemContext(
  world: WorldConfig,
  participants: CharacterProfile[],
  speakerMap: Map<string, string>
): string {
  const parts: string[] = [
    '### GAME MASTER INSTRUCTIONS',
    world.gmInstructions.trim(),
    '',
    `### WORLD: ${world.title.trim() || 'Untitled Campaign'}`,
    world.setting.trim(),
  ];

  if (participants.length > 0) {
    parts.push('', `### PARTY (${participants.length} HUMAN PLAYER${participants.length === 1 ? '' : 'S'})`);
    for (const p of participants) {
      const label = speakerMap.get(p.peerId) || p.name.trim() || 'Adventurer';
      const handleNote =
        p.handle.trim() && !label.includes(`@${p.handle.trim()}`)
          ? ` [player: @${p.handle.trim()}]`
          : '';
      const bio = p.persona.trim() ? ` — ${p.persona.trim()}` : '';
      parts.push(`- ${label}${handleNote}${bio}`);
    }
  }

  if (world.memoryNotes.trim()) {
    parts.push('', '### STORY MEMORY & KEY FACTS', world.memoryNotes.trim());
  }

  return parts.join('\n');
}

export function buildRpgPrompt({
  world,
  participants,
  entries,
  mode,
  maxContextLength,
  maxLength,
}: BuildPromptInput): BuiltPrompt {
  const speakerMap = buildSpeakerMap(participants);
  const systemContext = buildSystemContext(world, participants, speakerMap);
  const header = `${systemContext}\n\n### STORY CHRONICLE\n`;

  const footer =
    mode === 'continue'
      ? '\n[Continue narrating the scene directly in-world as GM without controlling player characters.]\nGM:'
      : '\nGM:';

  // Reserve space for generated tokens + safety margin
  const promptTokenBudget = Math.max(512, maxContextLength - maxLength - 180);
  const maxPromptChars = Math.floor(promptTokenBudget * CHARS_PER_TOKEN);
  const historyBudgetChars = Math.max(600, maxPromptChars - header.length - footer.length);

  // Filter out OOC player banter and empty entries so they never pollute the RPG context
  const inCharacterEntries = entries.filter((e) => e.kind !== 'ooc' && e.content.trim().length > 0);
  const formattedPairs = inCharacterEntries
    .map((entry) => ({
      entry,
      line: formatEntryForPrompt(entry, speakerMap),
    }))
    .filter((item) => item.line.length > 0);

  const selected: { entry: StoryEntry; line: string }[] = [];
  let usedChars = 0;

  for (let i = formattedPairs.length - 1; i >= 0; i -= 1) {
    const item = formattedPairs[i];
    const cost = item.line.length + 2;
    if (selected.length > 0 && usedChars + cost > historyBudgetChars) {
      break;
    }
    selected.push(item);
    usedChars += cost;
  }

  selected.reverse();

  // 1. Plain-text prompt (AI Horde raw completion)
  const prompt = `${header}${selected.map((s) => s.line).join('\n\n')}${footer}`;

  // 2. Structured Chat Messages (OpenAI-compatible /chat/completions)
  const messages: ChatMessage[] = [{ role: 'system', content: systemContext }];
  let pendingUserLines: string[] = [];

  const flushUserLines = () => {
    if (pendingUserLines.length > 0) {
      messages.push({ role: 'user', content: pendingUserLines.join('\n') });
      pendingUserLines = [];
    }
  };

  for (const { entry, line } of selected) {
    if (entry.kind === 'gm') {
      flushUserLines();
      messages.push({ role: 'assistant', content: entry.content.trim() });
    } else {
      pendingUserLines.push(line);
    }
  }
  flushUserLines();

  if (mode === 'continue') {
    messages.push({
      role: 'user',
      content: 'Continue narrating the scene directly as the Game Master without acting for any player character.',
    });
  } else if (messages[messages.length - 1]?.role !== 'user') {
    messages.push({
      role: 'user',
      content: 'Narrate what happens next in the scene.',
    });
  }

  const stopSet = new Set<string>(['\n###', '\nPlayer:', '\nUser:']);
  for (const label of speakerMap.values()) {
    const clean = label.trim();
    if (clean) {
      stopSet.add(`\n${clean}:`);
      stopSet.add(`\n${clean} says:`);
    }
  }

  return {
    prompt,
    messages,
    stopSequences: Array.from(stopSet).slice(0, 8),
    estimatedTokens: estimateTokens(prompt),
    includedEntries: selected.length,
  };
}
