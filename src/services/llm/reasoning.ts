export interface ExtractedReasoning {
  /** Clean user-facing content with all <think> / <thought> / <reasoning> blocks stripped. */
  content: string;
  /** Extracted reasoning trace (combined from inline tags + separate reasoning_content field). */
  reasoning: string;
  /** True while an opening <think> / <thought> tag has not yet closed (useful during live SSE streaming). */
  isThinkingOpen: boolean;
}

const CLOSED_THINK_RX =
  /<(?:think|thinking|thought|reasoning|\|thought\||\|think\||\|begin_of_thought\|)>([\s\S]*?)<\/?(?:\/?(?:think|thinking|thought|reasoning|\|thought\||\|think\||\|end_of_thought\|))>/gi;

const OPEN_THINK_RX =
  /<(?:think|thinking|thought|reasoning|\|thought\||\|think\||\|begin_of_thought\|)>/i;

const ORPHAN_CLOSE_RX =
  /<(?:\/(?:think|thinking|thought|reasoning|\|thought\||\|think\|)|\|end_of_thought\|)>/i;

const PLAIN_THINK_PREFIX_RX =
  /^\s*(?:\*{0,2})(?:Thinking Process|Internal Reasoning|Chain of Thought|Thought)(?:\*{0,2})\s*:\s*([\s\S]*?)(?:\n{2,}(?:Final Response|Response|Answer|Story|GM|Bio|TITLE)\s*:\s*|\n{2,}(?=[A-Z]))/i;

/**
 * First-class `<think>` / `<thought>` / `reasoning_content` separator.
 * Safely strips both closed and unclosed reasoning blocks so thinking tokens never leak
 * into story prose or break CHOICES:/DIRECTOR: parsing, while preserving the trace for Debug inspection.
 */
export function extractReasoningAndContent(
  rawText: string,
  externalReasoning = ''
): ExtractedReasoning {
  const traces: string[] = [];
  if (externalReasoning.trim()) {
    traces.push(externalReasoning.trim());
  }

  // 1. Extract all closed reasoning blocks
  let cleaned = rawText.replace(CLOSED_THINK_RX, (_match, inner: string) => {
    const t = inner.trim();
    if (t) traces.push(t);
    return '';
  });

  // 2. Handle an unclosed opening tag (e.g. mid-stream or cut off before </think>)
  let isThinkingOpen = false;
  const openMatch = OPEN_THINK_RX.exec(cleaned);
  if (openMatch) {
    isThinkingOpen = true;
    const partialThought = cleaned.slice(openMatch.index + openMatch[0].length).trim();
    if (partialThought) {
      traces.push(partialThought);
    }
    cleaned = cleaned.slice(0, openMatch.index);
  }

  // 3. Strip any stray orphan closing tag (some models emit reasoning without opening <think>, then close with </think>)
  const orphanMatch = ORPHAN_CLOSE_RX.exec(cleaned);
  if (orphanMatch) {
    const beforeClose = cleaned.slice(0, orphanMatch.index).trim();
    const afterClose = cleaned.slice(orphanMatch.index + orphanMatch[0].length).trim();
    if (beforeClose && afterClose) {
      traces.push(beforeClose);
      cleaned = afterClose;
    } else {
      cleaned = cleaned.replace(ORPHAN_CLOSE_RX, '');
    }
  }

  // 4. Handle plain-text "Thinking Process: ..." preamble emitted by some small/reasoning models
  const plainMatch = PLAIN_THINK_PREFIX_RX.exec(cleaned);
  if (plainMatch && plainMatch[1]?.trim()) {
    traces.push(plainMatch[1].trim());
    cleaned = cleaned.slice(plainMatch[0].length);
  }

  return {
    content: cleaned.trim(),
    reasoning: traces.join('\n\n').trim(),
    isThinkingOpen,
  };
}
