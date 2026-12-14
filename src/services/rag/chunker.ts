import type { CharacterProfile, RecalledMemory, StoryEntry, WorldConfig } from '../../types/rpg';
import { buildSpeakerMap, formatEntryForPrompt } from '../llm/promptBuilder';

export interface StoryBeat {
  beatId: string;
  roundNumber?: number;
  contentHash: string;
  text: string;
  preview: string;
  seqStart: number;
  seqEnd: number;
}

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'but', 'by', 'do', 'for',
  'from', 'had', 'has', 'have', 'he', 'her', 'his', 'i', 'if', 'in', 'into',
  'is', 'it', 'its', 'me', 'my', 'no', 'not', 'of', 'on', 'or', 'our', 'out',
  'she', 'so', 'that', 'the', 'their', 'them', 'then', 'there', 'they', 'this',
  'to', 'up', 'us', 'was', 'we', 'were', 'what', 'when', 'who', 'will', 'with',
  'you', 'your', 'gm', 'says', 'attempted', 'action', 'speech',
]);

/** Fast non-cryptographic FNV-1a 32-bit hash for stable beat caching keys. */
export function hashText(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function tokenizeForBm25(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9@'_-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^['_-]+|['_-]+$/g, ''))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

/**
 * Separates in-character entries into:
 * - `archiveEntries`: older history outside the sliding window (searched by RAG)
 * - `recentEntries`: verbatim sliding window always sent to the LLM for prose flow
 */
export function splitRecentAndArchive(
  entries: StoryEntry[],
  recentWindowEntries: number
): { archiveEntries: StoryEntry[]; recentEntries: StoryEntry[] } {
  const ic = entries.filter(
    (e) => e.kind !== 'ooc' && (e.kind === 'pass' || e.content.trim().length > 0)
  );
  const windowSize = Math.max(4, Math.round(recentWindowEntries || 10));
  if (ic.length <= windowSize) {
    return { archiveEntries: [], recentEntries: ic };
  }
  const splitIdx = ic.length - windowSize;
  return {
    archiveEntries: ic.slice(0, splitIdx),
    recentEntries: ic.slice(splitIdx),
  };
}

/**
 * Groups archived chronicle entries into coherent scene/round beats (each beat ends
 * when a GM narration arrives or when roundNumber changes) so embeddings capture
 * cause-and-effect pairs instead of fragmented single lines.
 */
export function buildStoryBeats(
  entries: StoryEntry[],
  participants: CharacterProfile[]
): StoryBeat[] {
  if (entries.length === 0) return [];
  const speakerMap = buildSpeakerMap(participants);

  const beats: StoryBeat[] = [];
  let bucketLines: string[] = [];
  let bucketRound: number | undefined;
  let seqStart = entries[0].seq;
  let seqEnd = entries[0].seq;

  const flush = () => {
    if (bucketLines.length === 0) return;
    const text = bucketLines.join('\n').trim();
    if (!text) {
      bucketLines = [];
      return;
    }
    const contentHash = hashText(text);
    const preview = text.replace(/\s+/g, ' ').slice(0, 140);
    beats.push({
      beatId: `beat-${seqStart}-${seqEnd}`,
      roundNumber: bucketRound,
      contentHash,
      text,
      preview: preview.length < text.length ? `${preview}...` : preview,
      seqStart,
      seqEnd,
    });
    bucketLines = [];
  };

  for (const entry of entries) {
    if (entry.kind === 'ooc') continue;
    const line = formatEntryForPrompt(entry, speakerMap);
    if (!line) continue;

    const roundChanged =
      bucketLines.length > 0 &&
      entry.roundNumber !== undefined &&
      bucketRound !== undefined &&
      entry.roundNumber !== bucketRound;

    if (roundChanged) {
      flush();
    }

    if (bucketLines.length === 0) {
      seqStart = entry.seq;
      bucketRound = entry.roundNumber;
    }
    seqEnd = entry.seq;
    bucketLines.push(line);

    // Flush right after a GM resolution beat or when a freeform chunk gets long
    if (entry.kind === 'gm' || bucketLines.length >= 4) {
      flush();
    }
  }
  flush();

  return beats;
}

/**
 * Builds the semantic retrieval query from the active scene state + recent turns
 * so the RAG engine pulls relevant past clues, NPCs, injuries, and promises.
 */
export function buildRagQueryText(
  world: Pick<WorldConfig, 'location' | 'sceneThreat' | 'title'>,
  recentEntries: StoryEntry[],
  participants: CharacterProfile[]
): string {
  const speakerMap = buildSpeakerMap(participants);
  const parts: string[] = [];
  if (world.location.trim()) parts.push(`Location: ${world.location.trim()}`);
  if (world.sceneThreat.trim()) parts.push(`Threat: ${world.sceneThreat.trim()}`);

  const tail = recentEntries.slice(-4);
  for (const entry of tail) {
    const line = formatEntryForPrompt(entry, speakerMap);
    if (line) parts.push(line);
  }
  return parts.join('\n').trim();
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function rankBeatsByBm25(queryText: string, beats: StoryBeat[]): { beat: StoryBeat; score: number }[] {
  if (beats.length === 0) return [];
  const queryTerms = tokenizeForBm25(queryText);
  if (queryTerms.length === 0) return [];

  const docTokens = beats.map((b) => tokenizeForBm25(b.text));
  const docCount = beats.length;
  const avgDocLen =
    docTokens.reduce((sum, toks) => sum + toks.length, 0) / Math.max(1, docCount);

  const df = new Map<string, number>();
  for (const toks of docTokens) {
    const unique = new Set(toks);
    for (const term of unique) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const k1 = 1.4;
  const bParam = 0.75;
  const scored: { beat: StoryBeat; score: number }[] = [];

  for (let i = 0; i < beats.length; i += 1) {
    const toks = docTokens[i];
    if (toks.length === 0) continue;

    const tf = new Map<string, number>();
    for (const t of toks) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
    }

    let score = 0;
    for (const qTerm of queryTerms) {
      const freq = tf.get(qTerm) ?? 0;
      if (freq === 0) continue;
      const docFreq = df.get(qTerm) ?? 0;
      const idf = Math.log(1 + (docCount - docFreq + 0.5) / (docFreq + 0.5));
      const num = freq * (k1 + 1);
      const den = freq + k1 * (1 - bParam + bParam * (toks.length / Math.max(1, avgDocLen)));
      score += idf * (num / den);
    }

    // Minimum BM25 relevance floor prevents a single stray common word in a multi-word query from pulling noise
    const minScore = queryTerms.length >= 3 ? 0.9 : 0.35;
    if (score >= minScore) {
      scored.push({ beat: beats[i], score });
    }
  }

  return scored.sort((a, b) => b.score - a.score);
}

/**
 * Fuses dense semantic rankings (ONNX / OpenAI embeddings) and sparse BM25 rankings
 * using Reciprocal Rank Fusion (RRF), with an optional light boost for beats mentioning
 * the active room or present NPCs, returning the top-K recalled memories in chronological order.
 */
export function fuseHybridRankings(params: {
  beats: StoryBeat[];
  denseRanking: { beat: StoryBeat; score: number }[];
  bm25Ranking: { beat: StoryBeat; score: number }[];
  topK: number;
  boostTerms?: string[];
}): RecalledMemory[] {
  const { beats, denseRanking, bm25Ranking, topK, boostTerms } = params;
  if (beats.length === 0 || topK <= 0) return [];

  const rrfK = 45;
  const fused = new Map<string, { beat: StoryBeat; score: number }>();

  denseRanking.forEach((item, rank) => {
    // Ignore near-zero semantic noise when dense vectors exist
    if (item.score < 0.14) return;
    const contribution = 1.35 / (rrfK + rank + 1);
    const prev = fused.get(item.beat.beatId);
    fused.set(item.beat.beatId, {
      beat: item.beat,
      score: (prev?.score ?? 0) + contribution,
    });
  });

  bm25Ranking.forEach((item, rank) => {
    const contribution = 1.0 / (rrfK + rank + 1);
    const prev = fused.get(item.beat.beatId);
    fused.set(item.beat.beatId, {
      beat: item.beat,
      score: (prev?.score ?? 0) + contribution,
    });
  });

  // Light entity/location boost so revisiting a room or NPC reliably surfaces its exact past history
  const cleanBoosts = (boostTerms ?? [])
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 3);
  if (cleanBoosts.length > 0) {
    for (const entry of fused.values()) {
      const hay = entry.beat.text.toLowerCase();
      if (cleanBoosts.some((term) => hay.includes(term))) {
        entry.score += 0.012;
      }
    }
  }

  const picked = Array.from(fused.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    // Re-order chronologically for coherent reading inside the prompt
    .sort((a, b) => a.beat.seqStart - b.beat.seqStart);

  return picked.map(({ beat, score }) => ({
    beatId: beat.beatId,
    roundNumber: beat.roundNumber,
    score: Number(score.toFixed(4)),
    text: beat.text,
    preview: beat.preview,
  }));
}
