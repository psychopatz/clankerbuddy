import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  Dices,
  Edit3,
  FastForward,
  Image as ImageIcon,
  Lock,
  Radio,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import { confirmAction } from '../store/useConfirmStore';
import { useRpgStore } from '../store/useRpgStore';
import type { CharacterProfile, DiceRoll, Role, StoryEntry } from '../types/rpg';
import { AvatarBadge } from './AvatarBadge';

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function RollBadge({ roll }: { roll: DiceRoll }) {
  const palette =
    roll.band === 'hit'
      ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
      : roll.band === 'mixed'
        ? 'border-amber-500/40 bg-amber-950/50 text-amber-200'
        : 'border-rose-500/40 bg-rose-950/50 text-rose-200';

  const bandLabel =
    roll.band === 'hit' ? 'STRONG HIT' : roll.band === 'mixed' ? 'MIXED' : 'MISS';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${palette}`}
      title={roll.label}
    >
      <Dices className="h-3 w-3" />
      {roll.category ? `${roll.category} · ` : ''}2d6 [{roll.dice[0]}+{roll.dice[1]}={roll.total}] ·{' '}
      {bandLabel}
    </span>
  );
}

interface StoryEntryCardProps {
  entry: StoryEntry;
  showRoundDivider: boolean;
  authorProfile?: CharacterProfile;
  role: Role | null;
  isLatestGm: boolean;
  aiBusy: boolean;
  imageBusy: boolean;
  isEditing: boolean;
  editDraft: string;
  onEditDraftChange: (val: string) => void;
  onStartEdit: (entry: StoryEntry) => void;
  onCancelEdit: () => void;
  onCommitEdit: () => void;
  onRewind: (entry: StoryEntry) => void;
  onIllustrate: (entryId: string) => void;
  onRegenerate: () => void;
  onContinue: () => void;
  onOpenLightbox: (src: string, caption?: string) => void;
}

const StoryEntryCard = memo(function StoryEntryCard({
  entry,
  showRoundDivider,
  authorProfile,
  role,
  isLatestGm,
  aiBusy,
  imageBusy,
  isEditing,
  editDraft,
  onEditDraftChange,
  onStartEdit,
  onCancelEdit,
  onCommitEdit,
  onRewind,
  onIllustrate,
  onRegenerate,
  onContinue,
  onOpenLightbox,
}: StoryEntryCardProps) {
  const isGm = entry.kind === 'gm';
  const isSystemImage = entry.kind === 'system' && Boolean(entry.imageDataUrl);
  const isPass = entry.kind === 'pass';
  const isRisky = entry.kind === 'risky_action' || Boolean(entry.roll);
  const accentColor = authorProfile?.color || '#38bdf8';
  const handleLabel = entry.authorHandle || authorProfile?.handle;

  return (
    <div className="space-y-3">
      {showRoundDivider && (
        <div className="flex items-center gap-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">
          <div className="h-px flex-1 bg-zinc-800" />
          <span>Round {entry.roundNumber}</span>
          <div className="h-px flex-1 bg-zinc-800" />
        </div>
      )}

      <article
        className={`group relative rounded-2xl border px-5 py-4 shadow-sm transition ${
          isGm
            ? 'border-amber-500/30 border-l-2 border-l-amber-400/75 bg-gradient-to-b from-amber-950/25 via-zinc-900/80 to-zinc-900/75'
            : isSystemImage
              ? 'border-emerald-500/25 bg-zinc-900/85'
              : isPass
                ? 'border-zinc-800/70 bg-zinc-900/45'
                : isRisky
                  ? 'border-rose-500/30 bg-zinc-900/90'
                  : 'border-zinc-800/90 bg-zinc-900/85'
        }`}
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {isGm ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                <Sparkles className="h-3.5 w-3.5" />
                Game Master
              </span>
            ) : isSystemImage ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                <ImageIcon className="h-3.5 w-3.5" />
                Scene Illustration
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-100">
                <AvatarBadge
                  name={entry.authorName}
                  color={accentColor}
                  avatarDataUrl={authorProfile?.avatarDataUrl}
                  size="sm"
                />
                {entry.authorName}
                {handleLabel && (
                  <span className="font-mono text-[11px] font-normal text-zinc-500">
                    @{handleLabel}
                  </span>
                )}
              </span>
            )}

            {entry.kind === 'action' && !entry.roll && (
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400">
                Action
              </span>
            )}
            {entry.roll && <RollBadge roll={entry.roll} />}
            {entry.kind === 'dialogue' && (
              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-sky-300">
                Says
              </span>
            )}
            {isPass && (
              <span className="inline-flex items-center gap-1 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400">
                <SkipForward className="h-2.5 w-2.5" />
                Passed
              </span>
            )}
            {(isGm || isSystemImage) && entry.model && (
              <span className="max-w-[220px] truncate rounded bg-zinc-900/90 px-1.5 py-0.5 text-[10px] text-zinc-500">
                {entry.model}
              </span>
            )}
            <span className="text-[11px] text-zinc-500">{formatTime(entry.timestamp)}</span>
            {entry.editedAt && <span className="text-[10px] italic text-zinc-500">(edited)</span>}
          </div>

          {role === 'host' && !isEditing && (
            <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
              {!isSystemImage && (
                <button
                  type="button"
                  onClick={() => onStartEdit(entry)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  title="Edit entry"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onRewind(entry)}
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
              onChange={(e) => onEditDraftChange(e.target.value)}
              rows={4}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCancelEdit}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                <X className="h-3.5 w-3.5" />
                Cancel
              </button>
              <button
                type="button"
                onClick={onCommitEdit}
                className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                <Check className="h-3.5 w-3.5" />
                Save &amp; Sync
              </button>
            </div>
          </div>
        ) : isSystemImage ? (
          <p className="text-sm italic leading-relaxed text-zinc-300">{entry.content}</p>
        ) : isGm ? (
          <div className="rpg-prose break-words text-[15.5px] text-zinc-100">
            <Markdown remarkPlugins={[remarkGfm]}>{entry.content}</Markdown>
          </div>
        ) : entry.kind === 'dialogue' ? (
          <p className="whitespace-pre-wrap break-words text-[15.5px] leading-relaxed text-zinc-100">
            &ldquo;{entry.content.replace(/^"|"$/g, '')}&rdquo;
          </p>
        ) : isPass ? (
          <p className="text-sm italic text-zinc-400">{entry.content}</p>
        ) : (
          <p className="whitespace-pre-wrap break-words text-[15.5px] italic leading-relaxed text-zinc-200">
            {entry.content}
          </p>
        )}

        {entry.imageDataUrl && (
          <div className="mt-3 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/80">
            <button
              type="button"
              onClick={() => onOpenLightbox(entry.imageDataUrl!, entry.imagePrompt)}
              className="block w-full overflow-hidden"
              title="Click to expand image"
            >
              <img
                src={entry.imageDataUrl}
                alt={entry.imagePrompt || 'Scene illustration'}
                className="max-h-80 w-full object-cover transition hover:scale-[1.01]"
              />
            </button>
            {entry.imageModel && (
              <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 px-3 py-1.5 text-[10px] text-zinc-500">
                <span className="truncate">{entry.imagePrompt}</span>
                <span className="shrink-0 font-mono">{entry.imageModel}</span>
              </div>
            )}
          </div>
        )}

        {isGm && !isEditing && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-amber-500/15 pt-2.5">
            {!imageBusy && (
              <button
                type="button"
                onClick={() => onIllustrate(entry.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-200"
                title="Generate an illustration for this scene"
              >
                <ImageIcon className="h-3 w-3" />
                {entry.imageDataUrl ? 'Re-illustrate' : 'Illustrate Scene'}
              </button>
            )}

            {isLatestGm && role === 'host' && !aiBusy && (
              <>
                <button
                  type="button"
                  onClick={onRegenerate}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-300 hover:border-amber-500/40 hover:text-amber-200"
                >
                  <RefreshCw className="h-3 w-3" />
                  Regenerate
                </button>
                <button
                  type="button"
                  onClick={onContinue}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-300 hover:border-amber-500/40 hover:text-amber-200"
                >
                  <FastForward className="h-3 w-3" />
                  Continue GM
                </button>
              </>
            )}
          </div>
        )}
      </article>
    </div>
  );
});

export function StoryFeed() {
  const entries = useRpgStore((s) => s.entries);
  const participants = useRpgStore((s) => s.participants);
  const role = useRpgStore((s) => s.role);
  const synced = useRpgStore((s) => s.synced);
  const passphrase = useRpgStore((s) => s.passphrase);
  const relayHealth = useRpgStore((s) => s.relayHealth);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const editEntry = useRpgStore((s) => s.editEntry);
  const rewindFromSeq = useRpgStore((s) => s.rewindFromSeq);
  const regenerateLastGm = useRpgStore((s) => s.regenerateLastGm);
  const triggerGm = useRpgStore((s) => s.triggerGm);
  const illustrateEntry = useRpgStore((s) => s.illustrateEntry);
  const leaveRoom = useRpgStore((s) => s.leaveRoom);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [lightboxImage, setLightboxImage] = useState<{ src: string; caption?: string } | null>(
    null
  );
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const storyEntries = useMemo(() => entries.filter((e) => e.kind !== 'ooc'), [entries]);
  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const imageBusy = imageStatus.state === 'queued' || imageStatus.state === 'generating';
  const lastEntryId = storyEntries[storyEntries.length - 1]?.id;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [storyEntries.length, aiStatus.state]);

  const handleStartEdit = useCallback((entry: StoryEntry) => {
    setEditingId(entry.id);
    setEditDraft(entry.content);
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingId(null);
    setEditDraft('');
  }, []);

  const handleCommitEdit = useCallback(() => {
    if (editingId && editDraft.trim()) {
      editEntry(editingId, editDraft);
    }
    setEditingId(null);
    setEditDraft('');
  }, [editingId, editDraft, editEntry]);

  const handleRewind = useCallback(
    (entry: StoryEntry) => {
      const count = entries.filter((e) => e.seq >= entry.seq).length;
      void confirmAction({
        title: 'Rewind Story Chronicle?',
        message: `Remove this entry${
          count > 1 ? ` and ${count - 1} newer entries` : ''
        } for all players in the room? This cannot be undone.`,
        confirmLabel: 'Rewind Story',
        cancelLabel: 'Keep History',
        tone: 'danger',
      }).then((ok) => {
        if (ok) rewindFromSeq(entry.seq);
      });
    },
    [entries, rewindFromSeq]
  );

  const handleIllustrate = useCallback(
    (entryId: string) => {
      void illustrateEntry(entryId);
    },
    [illustrateEntry]
  );

  const handleRegenerate = useCallback(() => {
    void regenerateLastGm();
  }, [regenerateLastGm]);

  const handleContinue = useCallback(() => {
    void triggerGm('continue');
  }, [triggerGm]);

  const handleOpenLightbox = useCallback((src: string, caption?: string) => {
    setLightboxImage({ src, caption });
  }, []);

  if (role === 'guest' && !synced && storyEntries.length === 0) {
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
        {storyEntries.length === 0 && (
          <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-400">
            The chronicle is blank. Take your first turn below to begin the adventure.
          </div>
        )}

        {storyEntries.map((entry, idx) => {
          const prevEntry = idx > 0 ? storyEntries[idx - 1] : null;
          const showRoundDivider =
            entry.roundNumber !== undefined &&
            entry.roundNumber !== prevEntry?.roundNumber &&
            !(idx === 0 && entry.kind === 'gm');

          const authorProfile = entry.authorAccountId
            ? participants[entry.authorAccountId]
            : Object.values(participants).find((p) => p.peerId === entry.authorPeerId);

          return (
            <StoryEntryCard
              key={entry.id}
              entry={entry}
              showRoundDivider={showRoundDivider}
              authorProfile={authorProfile}
              role={role}
              isLatestGm={entry.kind === 'gm' && entry.id === lastEntryId}
              aiBusy={aiBusy}
              imageBusy={imageBusy}
              isEditing={editingId === entry.id}
              editDraft={editingId === entry.id ? editDraft : ''}
              onEditDraftChange={setEditDraft}
              onStartEdit={handleStartEdit}
              onCancelEdit={handleCancelEdit}
              onCommitEdit={handleCommitEdit}
              onRewind={handleRewind}
              onIllustrate={handleIllustrate}
              onRegenerate={handleRegenerate}
              onContinue={handleContinue}
              onOpenLightbox={handleOpenLightbox}
            />
          );
        })}

        <div ref={bottomRef} />
      </div>

      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] max-w-3xl overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute top-3 right-3 rounded-full bg-black/70 p-1.5 text-zinc-200 hover:bg-black"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={lightboxImage.src}
              alt={lightboxImage.caption || 'Scene illustration'}
              className="max-h-[80vh] w-full object-contain"
            />
            {lightboxImage.caption && (
              <div className="border-t border-zinc-800 px-4 py-2.5 text-xs text-zinc-300">
                {lightboxImage.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
