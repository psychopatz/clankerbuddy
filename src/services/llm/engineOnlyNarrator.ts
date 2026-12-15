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

  const spotsLine =
    lines.find((l) => /^\s*Searchable spots/i.test(l))?.trim() || '';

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
    /(?:spoke directly to|speaking to|addressed|DIRECT SPEECH[^\n]*?to)\s+([A-Z][A-Za-z0-9' -]{1,30})/i.exec(
      lastUserMsg
    );
  const directNpcName = directTargetMatch?.[1]?.trim();
  const isRealNpcName =
    Boolean(directNpcName) && !/[<>]|^name$|^npc/i.test(directNpcName!);
  const mandatoryBeat = /\[MANDATORY BEAT TO NARRATE\][^\n]*\n([^\n]+)/i.exec(lastUserMsg)?.[1]?.trim();

  const out: string[] = [];

  if (isRealNpcName && directNpcName) {
    const moodNote = settledLines.find((s) => s.toLowerCase().includes(directNpcName.toLowerCase()));
    out.push(
      `[NPC_REPLY: ${directNpcName}] "${moodNote ? `(${moodNote})` : 'Understood.'} — [Engine-Only Mode]"`
    );
  }

  out.push(`**[Engine-Only Benchmark · ~${estimatedPromptTokens} tok · 0ms]**`);
  out.push(`${roomLine}${clockLine ? ` · ${clockLine}` : ''}`);

  if (mandatoryBeat) {
    out.push(`**Turn Beat:** ${mandatoryBeat}`);
  }

  if (settledLines.length > 0) {
    out.push('**Settled Outcomes:**');
    for (const s of settledLines.slice(0, 8)) {
      out.push(`- ${s}`);
    }
  } else {
    out.push('**Settled Outcomes:** No state mutations recorded this turn.');
  }

  if (sensoryLine) {
    out.push(`**Active Sensory State:** ${sensoryLine.replace(/^SENSORY:\s*/i, '')}`);
  }
  if (spotsLine) {
    out.push(`**Room Containers:** ${spotsLine.replace(/^Searchable spots[^:]*:\s*/i, '')}`);
  }
  if (radarLines.length > 0) {
    out.push(`**Nearby Radar:** ${radarLines.join(' · ')}`);
  }

  return {
    text: out.join('\n'),
    model: 'Engine-Only (No LLM)',
    estimatedPromptTokens,
    promptChars,
  };
}
