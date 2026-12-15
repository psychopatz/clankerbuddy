import { extractReasoningAndContent } from '../llm/reasoning';
import { parseGmResponseWithChoices, type ParsedGmResponse } from './mechanics';

export interface GmValidationResult {
  valid: boolean;
  reason?: string;
  parsed: ParsedGmResponse;
}

const PROMPT_ECHO_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /(?:^|\n)\s*PARTY\s*\(\d+\s+HUMAN/i, label: 'echoed PARTY prompt header' },
  { pattern: /(?:^|\n)\s*PINNED STORY MEMORY\s*:/i, label: 'echoed PINNED STORY MEMORY header' },
  { pattern: /(?:^|\n)\s*CURRENT SCENE STATE\s*:/i, label: 'echoed CURRENT SCENE STATE header' },
  { pattern: /(?:^|\n)\s*CHAOS\s*\(CONFLICT\)\s*:/i, label: 'echoed malformed CHAOS block' },
  { pattern: /(?:^|\n)\s*CHRONICLE\s*\(RECENT\)\s*:/i, label: 'echoed CHRONICLE header' },
  { pattern: /(?:^|\n)\s*RECALLED PAST EVENTS/i, label: 'echoed RECALLED PAST EVENTS header' },
  { pattern: /ANTI-GODMODING RULE\s*:/i, label: 'echoed system rules' },
  { pattern: /\[Attempted Action by\s+/i, label: 'echoed bracketed player action tag' },
  { pattern: /\[Action by\s+/i, label: 'echoed bracketed player action tag' },
  { pattern: /\[Risky Attempt by\s+/i, label: 'echoed bracketed risky action tag' },
  { pattern: /\[Speech by\s+/i, label: 'echoed bracketed speech tag' },
  { pattern: /(?:^|\n)\s*NEARBY RADAR\s*\(1 hop/i, label: 'echoed NEARBY RADAR header' },
  { pattern: /(?:^|\n)\s*BEAT\s*\[(?:SCENE|ARRIVAL|DIALOGUE|COMBAT|EVENT|CONTINUE)\]\s*:/i, label: 'echoed BEAT directive' },
  { pattern: /(?:^|\n)\s*Scene state:\s*\n-\s*Round:/i, label: 'echoed Scene state block' },
  { pattern: /(?:^|\n)\s*Party roster:\s*\n-\s*/i, label: 'echoed Party roster block' },
];

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /<\s*Concrete\b[^>]*>/i,
  /<\s*Alternative\b[^>]*>/i,
  /<\s*Short\s+creative\b[^>]*>/i,
  /<\s*evocative\b[^>]*>/i,
  /<\s*specific\s+starting\b[^>]*>/i,
  /<\s*urgent\s+active\b[^>]*>/i,
  /\[Open-ended:\s*</i,
];

const META_LEAK_PATTERNS: RegExp[] = [
  /\(Or something like that\.\s*Wait,\s*the user said/i,
  /\bI should follow suit with a more structured\b/i,
  /\bAs an AI language model\b/i,
  /\bWait,\s*let me re-read the prompt\b/i,
];

/**
 * Returns true if a suggested choice line contains template placeholder garbage,
 * meta-commentary, or prompt tags so it can be discarded cleanly.
 */
export function isBrokenChoiceText(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 6) return true;
  if (PLACEHOLDER_PATTERNS.some((rx) => rx.test(clean))) return true;
  if (META_LEAK_PATTERNS.some((rx) => rx.test(clean))) return true;
  if (/^<[^>]{4,}>$/.test(clean)) return true;
  if (/\[(?:Attempted Action|Risky Attempt|Speech by|Scene Event)/i.test(clean)) return true;
  return false;
}

/**
 * Trims descriptive text cleanly on a word boundary without leaving hanging
 * quotes or broken mid-word fragments (e.g. `"A derelict coastal town where a local hospit`).
 */
export function trimAtWordBoundary(text: string, maxChars: number): string {
  const normalized = text
    .replace(/\s+/g, ' ')
    .replace(/^["'`“”]+|["'`“”]+$/g, '')
    .trim();
  if (!normalized || normalized.length <= maxChars) return normalized;
  const slice = normalized.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxChars * 0.55) ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[,;:\-–—("'`“]+$/, '').trim();
}

/**
 * Strips common tabletop/D&D narrator slop ("What do you do?", leading "Narrator:"/"GM:" tags)
 * without altering the actual in-world fiction.
 */
export function stripTabletopSlop(text: string): string {
  let out = text.trim();
  // Remove leading "GM:" or "Narrator:" speaker prefix
  out = out.replace(/^(?:GM|Game Master|Narrator)\s*:\s*/i, '');
  // Strip leaked system-prompt instruction tails & raw bracket tags echoed by models
  out = out.replace(
    /(?:\n+\s*|\s+)(?:CONTENT NOTES\b|DIRECTOR RULES\b|NARRATIVE RULES\b|Choices leads grounded\b|[•*-]\s*Use the DIRECTOR block\b)[\s\S]*$/i,
    ''
  );
  out = out.replace(/\s*·?\s*\[(?:CHOICES|DIRECTOR|OPTIONS|World Event)\s*:[^\]]*\]?/gi, '');
  out = out.replace(/\n+\s*(?:options|choices)\s*:?\s*$/i, '');
  // Remove trailing tabletop prompt clichés at the end of the response
  out = out.replace(
    /(?:\s*\n+\s*|\s+)(?:What (?:do|will) you do(?: next)?\??|How do you (?:respond|proceed)\??|Your move(?:, [^.!?\n]+)?[.!?]?)\s*$/i,
    ''
  );
  return out.trim();
}

/**
 * Validates raw GM output BEFORE committing to the room chronicle so prompt-echoes,
 * `<placeholder>` leaks, meta-thinking, or empty/choices-only replies never poison
 * the story feed or future RAG/context windows.
 */
export function validateGmOutput(params: {
  rawText: string;
  participantNames: string[];
  fallbackContext?: { location?: string; sceneThreat?: string };
  minWords?: number;
}): GmValidationResult {
  const { rawText, participantNames, fallbackContext, minWords = 18 } = params;
  const extracted = extractReasoningAndContent(rawText);
  const trimmed = extracted.content.trim();

  if (!trimmed) {
    return {
      valid: false,
      reason: extracted.isThinkingOpen
        ? 'Model ran out of tokens inside a <think> block without writing story prose.'
        : 'Model returned an empty response.',
      parsed: { content: '', choices: [] },
    };
  }

  // Reject choices-only outputs (no narrative prose before CHOICES:)
  if (/^\s*(?:\*{0,2}|#{1,3}\s*)?(?:CHOICES|OPTIONS)\s*:?/i.test(trimmed)) {
    return {
      valid: false,
      reason: 'Model returned only a CHOICES list without narrating the scene.',
      parsed: { content: '', choices: [] },
    };
  }

  for (const { pattern, label } of PROMPT_ECHO_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        valid: false,
        reason: `Model ${label}.`,
        parsed: { content: '', choices: [] },
      };
    }
  }

  if (META_LEAK_PATTERNS.some((rx) => rx.test(trimmed))) {
    return {
      valid: false,
      reason: 'Model leaked out-of-character meta commentary.',
      parsed: { content: '', choices: [] },
    };
  }

  const rawParsed = parseGmResponseWithChoices(trimmed, participantNames, fallbackContext);
  const parsed: ParsedGmResponse = {
    ...rawParsed,
    content: stripTabletopSlop(rawParsed.content),
    choices: rawParsed.choices.filter((c) => !isBrokenChoiceText(c.text)),
  };

  if (PLACEHOLDER_PATTERNS.some((rx) => rx.test(parsed.content))) {
    return {
      valid: false,
      reason: 'Model echoed template placeholders instead of story prose.',
      parsed,
    };
  }

  const words = parsed.content
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (words.length < minWords) {
    return {
      valid: false,
      reason: `Narrative prose too short (${words.length} words).`,
      parsed,
    };
  }

  return { valid: true, parsed };
}
