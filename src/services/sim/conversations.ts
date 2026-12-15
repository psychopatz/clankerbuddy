import type { ConversationThread, StoryEntry } from '../../types/rpg';

/**
 * Pure, actor-agnostic spatial Conversation Thread engine.
 * Works identically for Player↔NPC and Player↔Player conversations:
 * - Decouples each active conversation so Player A talking to NPC 1 doesn't clutter Player B's chat.
 * - Plug-and-play drop-in: if Player C joins an active thread in the same room on the same day,
 *   they seamlessly inherit today's context and join `participantIds`.
 * - Past-day threads automatically roll over so only today's live chat shows in the box while
 *   prior days remain indexed for RAG recall!
 */

export function makeActorKey(kind: 'player' | 'npc', id: string): string {
  return kind === 'player' ? `acc:${id}` : `npc:${id}`;
}

export function findOrJoinConversationThread(params: {
  threads: ConversationThread[] | undefined;
  nodeId: string;
  day: number;
  initiatorKey: string;
  targetKey: string;
  title: string;
  now?: number;
}): {
  thread: ConversationThread;
  threads: ConversationThread[];
  joinedExisting: boolean;
} {
  const { nodeId, day, initiatorKey, targetKey, title, now = Date.now() } = params;
  const list = (params.threads ?? []).filter((t) => t.day === day);

  // Plug-and-play drop-in: find an active thread in this room today involving the target (or both)
  const existingIdx = list.findIndex(
    (t) =>
      t.nodeId === nodeId &&
      t.day === day &&
      (t.participantIds.includes(targetKey) ||
        (t.participantIds.includes(initiatorKey) && t.participantIds.includes(targetKey)))
  );

  if (existingIdx >= 0) {
    const existing = list[existingIdx];
    const nextParticipants = Array.from(
      new Set([...existing.participantIds, initiatorKey, targetKey])
    );
    const updated: ConversationThread = {
      ...existing,
      participantIds: nextParticipants,
      updatedAt: now,
    };
    const nextList = [...list];
    nextList[existingIdx] = updated;
    return { thread: updated, threads: nextList, joinedExisting: true };
  }

  const created: ConversationThread = {
    id: `thr-${day}-${nodeId.slice(0, 8)}-${Math.random().toString(36).slice(2, 7)}`,
    nodeId,
    day,
    participantIds: Array.from(new Set([initiatorKey, targetKey])),
    title,
    updatedAt: now,
  };
  return {
    thread: created,
    threads: [...list.slice(-11), created],
    joinedExisting: false,
  };
}

/**
 * Filters StoryEntries down to a single same-day conversation thread so each NPC/Player chat
 * stays clean and decoupled from unrelated party chatter.
 */
export function filterEntriesForConversationThread(
  entries: StoryEntry[],
  threadId: string | undefined,
  currentDay: number
): StoryEntry[] {
  if (!threadId) return entries;
  return entries.filter((e) => {
    if (e.kind === 'gm') return false;
    if (e.threadId !== threadId) return false;
    if (e.dayNumber !== undefined && e.dayNumber !== currentDay) return false;
    return true;
  });
}

/**
 * Formats a compact participant-tagged RAG memory cue when a conversation finishes or rolls over.
 */
export function buildThreadRagMemoryCue(
  thread: ConversationThread,
  entries: StoryEntry[]
): string | null {
  const relevant = entries
    .filter((e) => e.threadId === thread.id && (e.kind === 'dialogue' || e.kind === 'action' || e.kind === 'gm'))
    .slice(-4);
  if (relevant.length === 0) return null;
  const snippet = relevant
    .map((e) => `${e.authorName}: ${e.content.replace(/\s+/g, ' ').trim().slice(0, 80)}`)
    .join(' | ');
  return `[Day ${thread.day} · ${thread.title} · ${thread.participantIds.join(',')}] ${snippet}`;
}
