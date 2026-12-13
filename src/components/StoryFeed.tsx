import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  Edit3,
  FastForward,
  Lock,
  MessageSquareOff,
  Radio,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import type { StoryEntry } from '../types/rpg';

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function StoryFeed() {
  const entries = useRpgStore((s) => s.entries);
  const participants = useRpgStore((s) => s.participants);
  const role = useRpgStore((s) => s.role);
  const synced = useRpgStore((s) => s.synced);
  const passphrase = useRpgStore((s) => s.passphrase);
  const relayHealth = useRpgStore((s) => s.relayHealth);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const typingPeers = useRpgStore((s) => s.typingPeers);
  const editEntry = useRpgStore((s) => s.editEntry);
  const rewindFromSeq = useRpgStore((s) => s.rewindFromSeq);
  const regenerateLastGm = useRpgStore((s) => s.regenerateLastGm);
  const triggerGm = useRpgStore((s) => s.triggerGm);
  const leaveRoom = useRpgStore((s) => s.leaveRoom);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const lastEntry = entries[entries.length - 1];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [entries.length, aiStatus.state]);

  const startEdit = (entry: StoryEntry) => {
    setEditingId(entry.id);
    setEditDraft(entry.content);
  };

  const commitEdit = () => {
    if (editingId && editDraft.trim()) {
      editEntry(editingId, editDraft);
    }
    setEditingId(null);
    setEditDraft('');
  };

  const handleRewind = (entry: StoryEntry) => {
    const count = entries.filter((e) => e.seq >= entry.seq).length;
    const confirmed = window.confirm(
      `Rewind story and remove this entry${count > 1 ? ` plus ${count - 1} newer entries` : ''}?`
    );
    if (confirmed) {
      rewindFromSeq(entry.seq);
    }
  };

  const typingNames = Object.values(typingPeers);

  if (role === 'guest' && !synced && entries.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <div className="max-w-md space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
          <Sparkles className="mx-auto h-7 w-7 animate-pulse text-amber-400" />
          <h2 className="text-base font-semibold text-zinc-100">Connecting to Host via WebRTC...</h2>
          <p className="text-sm text-zinc-400">
            Waiting for the room Host to handshake and sync the adventure.
          </p>

          <div className="flex items-center justify-center gap-3 text-xs">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${
                relayHealth.connected > 0
                  ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-950/30 text-amber-300'
              }`}
            >
              <Radio className="h-3 w-3" />
              Relays online: {relayHealth.connected}/{relayHealth.total || 4}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-950 px-2.5 py-0.5 text-zinc-300">
              <Lock className="h-3 w-3" />
              {passphrase ? 'Passphrase set' : 'No passphrase'}
            </span>
          </div>

          {!passphrase && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-950/30 p-3 text-left text-xs text-amber-200">
              <strong>Stuck connecting?</strong> If the Host&apos;s header shows{' '}
              <code>Key: ...</code>, you must join with that exact passphrase (or use their{' '}
              <strong>Copy Invite</strong> button, which embeds the key automatically).
            </div>
          )}

          <button
            type="button"
            onClick={() => void leaveRoom()}
            className="mt-1 inline-flex items-center justify-center rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
          >
            Back to Lobby / Re-enter Passphrase
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-5">
      <div className="mx-auto flex max-w-3xl flex-col gap-3.5">
        {entries.length === 0 && (
          <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-400">
            The chronicle is blank. Write an action below or click{' '}
            <strong className="text-amber-300">Ask GM</strong> to begin the adventure.
          </div>
        )}

        {entries.map((entry) => {
          const isEditing = editingId === entry.id;
          const isGm = entry.kind === 'gm';
          const isOoc = entry.kind === 'ooc';
          const isLatestGm = isGm && lastEntry?.id === entry.id;
          const authorProfile = participants[entry.authorPeerId];
          const accentColor = authorProfile?.color || '#38bdf8';
          const handleLabel = entry.authorHandle || authorProfile?.handle;

          return (
            <article
              key={entry.id}
              className={`group relative rounded-xl border px-4 py-3.5 transition ${
                isGm
                  ? 'border-amber-500/25 bg-gradient-to-b from-amber-950/20 to-zinc-900/70'
                  : isOoc
                    ? 'border-zinc-800/80 bg-zinc-900/35'
                    : 'border-zinc-800 bg-zinc-900/80'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {isGm ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                      <Sparkles className="h-3.5 w-3.5" />
                      Game Master
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-100">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: accentColor }}
                      />
                      {entry.authorName}
                      {handleLabel && (
                        <span className="font-mono text-[11px] font-normal text-zinc-500">
                          @{handleLabel}
                        </span>
                      )}
                    </span>
                  )}

                  {entry.kind === 'action' && (
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400">
                      Action
                    </span>
                  )}
                  {entry.kind === 'dialogue' && (
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-sky-300">
                      Says
                    </span>
                  )}
                  {isOoc && (
                    <span className="inline-flex items-center gap-1 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400">
                      <MessageSquareOff className="h-2.5 w-2.5" />
                      OOC · Hidden from GM
                    </span>
                  )}
                  {isGm && entry.model && (
                    <span className="max-w-[220px] truncate rounded bg-zinc-900/90 px-1.5 py-0.5 text-[10px] text-zinc-500">
                      {entry.model}
                    </span>
                  )}
                  <span className="text-[11px] text-zinc-500">{formatTime(entry.timestamp)}</span>
                  {entry.editedAt && (
                    <span className="text-[10px] italic text-zinc-500">(edited)</span>
                  )}
                </div>

                {role === 'host' && !isEditing && (
                  <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => startEdit(entry)}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                      title="Edit entry"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRewind(entry)}
                      className="rounded p-1 text-zinc-400 hover:bg-rose-950/60 hover:text-rose-300"
                      title="Rewind story to before this entry"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {isEditing ? (
                <div className="space-y-2">
                  <textarea
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    rows={4}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={commitEdit}
                      className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save & Sync
                    </button>
                  </div>
                </div>
              ) : isGm ? (
                <div className="rpg-prose text-[15px] text-zinc-200">
                  <Markdown remarkPlugins={[remarkGfm]}>{entry.content}</Markdown>
                </div>
              ) : entry.kind === 'dialogue' ? (
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-zinc-100">
                  &ldquo;{entry.content.replace(/^"|"$/g, '')}&rdquo;
                </p>
              ) : isOoc ? (
                <p className="whitespace-pre-wrap text-sm text-zinc-400">{entry.content}</p>
              ) : (
                <p className="whitespace-pre-wrap text-[15px] italic leading-relaxed text-zinc-200">
                  {entry.content}
                </p>
              )}

              {isLatestGm && role === 'host' && !isEditing && !aiBusy && (
                <div className="mt-3 flex items-center gap-2 border-t border-amber-500/15 pt-2.5">
                  <button
                    type="button"
                    onClick={() => void regenerateLastGm()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-300 hover:border-amber-500/40 hover:text-amber-200"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Regenerate
                  </button>
                  <button
                    type="button"
                    onClick={() => void triggerGm('continue')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-300 hover:border-amber-500/40 hover:text-amber-200"
                  >
                    <FastForward className="h-3 w-3" />
                    Continue GM
                  </button>
                </div>
              )}
            </article>
          );
        })}

        {typingNames.length > 0 && (
          <div className="px-2 text-xs italic text-zinc-500">
            {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing...
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
