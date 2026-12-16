import type { ChatMessage } from './promptBuilder';

export interface EngineOnlyNarrationResult {
  text: string;
  model: string;
  estimatedPromptTokens: number;
  promptChars: number;
}

/**
 * 0ms Pure-Engine Deterministic Narrator (`provider: 'engine-only'`).
 * Reads the EXACT compiled `messages` array built by `promptBuilder.ts` so every
 * game-loop stage (intentCompiler, 3D dice, director, simTick, combat, metabolism,
 * wounds, NPC feelings, P2P sync, and post-narration consistency audit) runs
 * identically with ZERO LLM latency or token cost!
 */
export function synthesizeEngineOnlyNarration(messages: ChatMessage[]): EngineOnlyNarrationResult {
  const fullText = messages.map((m) => m.content).join('\n');
  const promptChars = fullText.length;
  const estimatedPromptTokens = Math.max(1, Math.round(promptChars / 4));

  // Extract live world truth & settled deltas straight from the compiled system/user prompt
  const lines = fullText.split(/\r?\n/);

  const roomLine =
    lines.find((l) => /^\s*-\s*\[ROOM:/.test(l))?.replace(/^\s*-\s*/, '').trim() ||
    lines.find((l) => /^\s*-\s*Location:/i.test(l))?.replace(/^\s*-\s*/, '').trim() ||
    'Active Scene';

  const clockLine =
    lines.find((l) => /^\s*-\s*Clock:/i.test(l))?.replace(/^\s*-\s*/, '').trim() || '';

  const sensoryLine =
    lines.find((l) => /^SENSORY:/i.test(l.trim()))?.trim() || '';

  const radarIdx = lines.findIndex((l) => /^NEARBY RADAR/i.test(l.trim()));
  const radarLines: string[] = [];
  if (radarIdx >= 0) {
    for (let i = radarIdx + 1; i < Math.min(lines.length, radarIdx + 5); i++) {
      if (lines[i].trim().startsWith('- ')) radarLines.push(lines[i].trim().slice(2));
      else break;
    }
  }

  const settledIdx = lines.findIndex((l) => /^SETTLED THIS TURN/i.test(l.trim()));
  const settledLines: string[] = [];
  if (settledIdx >= 0) {
    for (let i = settledIdx + 1; i < Math.min(lines.length, settledIdx + 14); i++) {
      const t = lines[i].trim();
      if (t.startsWith('- ')) settledLines.push(t.slice(2));
      else if (t.length === 0 || /^[A-Z][A-Z\s]+:/.test(t)) break;
    }
  }

  // Detect if the user turn explicitly addressed a real NPC in Say mode (never match prompt template `<NpcName>`!)
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const directTargetMatch =
    /\[NPC_REPLY:\s*([^\]<>]{2,40})\]/.exec(lastUserMsg) ||
    /(?:said to|spoke directly to|speaking to|addressed|DIRECT SPEECH[^\n]*?to)\s+([A-Z][A-Za-z0-9' -]{1,30})/i.exec(
      lastUserMsg
    );
  const directNpcName = directTargetMatch?.[1]?.trim();
  const isRealNpcName =
    Boolean(directNpcName) && !/[<>]|^name$|^npc|^room$/i.test(directNpcName!);
  const actorActionMatch =
    /-\s*Acting Character:\s*([^(]+?)\s*\((acted|said[^)]*)\)\s*->\s*"([^"]+)"/i.exec(fullText);
  const actingName = actorActionMatch?.[1]?.trim();
  const actingMode = actorActionMatch?.[2]?.trim().toLowerCase() || '';
  const actingContent = actorActionMatch?.[3]?.trim();

  const out: string[] = [];

  if (isRealNpcName && directNpcName) {
    const moodNote = settledLines.find((s) => s.toLowerCase().includes(directNpcName.toLowerCase()));
    const introMatch = settledLines
      .map((s) => /Introduced themselves as\s+([^(.;\n]+)/i.exec(s)?.[1]?.trim())
      .find(Boolean);
    const speakerName = introMatch || directNpcName;
    const askedName = /\b(?:your name|who are you|call you)\b/i.test(lastUserMsg);
    const spoken = askedName
      ? `Name's ${speakerName.replace(/^Stranger\s*\(([^)]+)\)/i, '$1')}.`
      : moodNote
        ? `${moodNote}.`
        : 'What do you need?';
    out.push(`[NPC_REPLY: ${speakerName}] "${spoken}"`);
  }

  const cleanRoom = roomLine.replace(/^\[ROOM:\s*/i, '').split(']')[0]?.trim() || roomLine;
  const cleanSensory = sensoryLine.replace(/^SENSORY:\s*/i, '').trim();
  const sensoryTail = cleanSensory ? ` Around them, ${cleanSensory.replace(/\.$/, '')}.` : '';

  if (actingName && actingContent && !actingMode.startsWith('said')) {
    const cleanAct = actingContent.replace(/^@\w+\s*/i, '').trim();
    const outcomeNote =
      settledLines.length > 0 ? ` ${settledLines.slice(0, 3).join('; ')}.` : '';
    out.push(
      `Inside ${cleanRoom}, ${actingName} follows through — ${cleanAct}.${outcomeNote}${sensoryTail}`
    );
  } else if (settledLines.length > 0) {
    out.push(`${cleanRoom}${clockLine ? ` (${clockLine})` : ''} — ${settledLines.slice(0, 4).join('; ')}.${sensoryTail}`);
  } else {
    out.push(`Quiet settles over ${cleanRoom}${clockLine ? ` (${clockLine})` : ''}.${sensoryTail}`);
  }

  if (radarLines.length > 0) {
    out.push(`Nearby: ${radarLines.join(' · ')}.`);
  }

  return {
    text: out.join('\n'),
    model: 'Engine-Only (No LLM)',
    estimatedPromptTokens,
    promptChars,
  };
}
