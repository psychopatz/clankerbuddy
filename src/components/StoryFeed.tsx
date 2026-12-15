import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowDown,
  Backpack,
  Check,
  Dices,
  Edit3,
  FastForward,
  Flame,
  Heart,
  Image as ImageIcon,
  Lock,
  Radio,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Sparkles,
  Target,
  X,
  Zap,
} from 'lucide-react';
import { ACTION_BEAT_STYLE } from '../services/rpg/storybook';
import { formatClockLabelForPreference } from '../services/sim/clock';
import { filterEntriesForConversationThread } from '../services/sim/conversations';
import { confirmAction } from '../store/useConfirmStore';
import { useRpgStore } from '../store/useRpgStore';
import type { CharacterProfile, DiceRoll, MechanicalDelta, Role, StoryEntry } from '../types/rpg';
import { AvatarBadge } from './AvatarBadge';
import { ActionBeatBanner, TravelStoryCard, WorldEventStoryCard } from './StorybookCards';

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function RollResultCard({ roll }: { roll: DiceRoll }) {
  const palette =
    roll.band === 'crit'
      ? 'border-amber-400/55 bg-amber-500/15 text-amber-100'
      : roll.band === 'hit'
        ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-100'
        : roll.band === 'mixed'
          ? 'border-amber-500/40 bg-amber-950/45 text-amber-100'
          : 'border-rose-500/45 bg-rose-950/50 text-rose-100';

  const pillColor =
    roll.band === 'crit'
      ? 'bg-amber-400 text-zinc-950'
      : roll.band === 'hit'
        ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40'
        : roll.band === 'mixed'
          ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/40'
          : 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/40';

  const diceNotation = roll.diceId || `${roll.dice.length}d${roll.sides || 6}`;
  const bandLabel =
    roll.label ||
    (roll.band === 'crit'
      ? 'Critical Hit!'
      : roll.band === 'hit'
        ? 'Strong Hit'
        : roll.band === 'mixed'
          ? 'Mixed Success'
          : 'Miss');

  const fallbackExplanation =
    roll.band === 'crit'
      ? 'Extraordinary critical success with maximum momentum.'
      : roll.band === 'hit'
        ? 'Clean success — you pull it off cleanly.'
        : roll.band === 'mixed'
          ? 'Partial success — you succeed, but with a cost or complication.'
          : 'Fails or backfires — the Game Master introduces danger or setback.';

  return (
    <div className={`mt-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${palette}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold">
            <Dices className="h-3.5 w-3.5 shrink-0" />
            {roll.category ? `${roll.category} · ` : ''}
            {diceNotation}
          </span>

          {/* Individual Rolled Die Faces + Modifiers */}
          <div className="inline-flex flex-wrap items-center gap-1 font-mono">
            {roll.dice.map((face, i) => (
              <span
                key={i}
                className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-md border border-white/20 bg-zinc-950/75 px-1.5 text-xs font-extrabold text-zinc-50 shadow-xs"
              >
                {face}
              </span>
            ))}
            {roll.modifiers &&
              roll.modifiers.map((mod, idx) => (
                <span
                  key={idx}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    mod.value > 0
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'bg-rose-500/20 text-rose-200'
                  }`}
                >
                  {mod.value > 0 ? `+${mod.value}` : mod.value} {mod.label}
                </span>
              ))}
            <span className="px-0.5 text-zinc-400">=</span>
            <span className="rounded-md bg-black/40 px-2 py-0.5 text-sm font-extrabold text-white">
              {roll.total}
            </span>
          </div>

          {roll.calledNumber !== undefined && (
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${
                roll.callMatch === 'exact'
                  ? 'bg-amber-400 text-zinc-950'
                  : roll.callMatch === 'close'
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : 'bg-zinc-900/80 text-zinc-400'
              }`}
            >
              Called {roll.calledNumber}
              {roll.callMatch === 'exact'
                ? ' · EXACT!'
                : roll.callMatch === 'close'
                  ? ' · Close (±1)'
                  : ''}
            </span>
          )}
        </div>

        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${pillColor}`}>
          {bandLabel}
        </span>
      </div>

      <p className="mt-1.5 text-[11px] leading-snug opacity-90">
        {roll.explanation || fallbackExplanation}
      </p>
    </div>
  );
}

function MechanicalDeltaStrip({ deltas }: { deltas: MechanicalDelta[] }) {
  if (!deltas || deltas.length === 0) return null;
  return (
    <div className="mt-2.5 space-y-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/75 px-3 py-2 text-[11px]">
      {deltas.map((d, idx) => (
        <div key={idx} className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-zinc-200">{d.actorName}:</span>
            {typeof d.hpDelta === 'number' && d.hpDelta !== 0 && (
              <span
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  d.hpDelta < 0
                    ? 'bg-rose-500/20 text-rose-300'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                <Heart className="h-2.5 w-2.5" />
                {d.hpDelta > 0 ? `+${d.hpDelta}` : d.hpDelta} HP
              </span>
            )}
            {typeof d.energyDelta === 'number' && d.energyDelta !== 0 && (
              <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                <Zap className="h-2.5 w-2.5" />
                {d.energyDelta > 0 ? `+${d.energyDelta}` : d.energyDelta}
              </span>
            )}
            {d.conditionSet && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  d.conditionSet === 'Healthy'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : d.conditionSet === 'Downed'
                      ? 'bg-rose-500 text-zinc-950'
                      : 'bg-amber-500/20 text-amber-200'
                }`}
              >
                {d.conditionSet}
              </span>
            )}
            {d.itemUsed && (
              <span className="inline-flex items-center gap-0.5 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                <Backpack className="h-2.5 w-2.5 text-amber-400" />
                {d.itemUsed}
              </span>
            )}
            {d.abilityUsed && (
              <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] text-violet-200">
                <Sparkles className="h-2.5 w-2.5" />
                {d.abilityUsed}
              </span>
            )}
            {d.itemGained && (
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                +Loot: {d.itemGained}
              </span>
            )}
            {typeof d.objectiveDelta === 'number' && d.objectiveDelta !== 0 && (
              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                <Target className="h-2.5 w-2.5" />+{d.objectiveDelta} Obj
              </span>
            )}
            {typeof d.threatDelta === 'number' && d.threatDelta !== 0 && (
              <span
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  d.threatDelta > 0
                    ? 'bg-rose-500/15 text-rose-300'
                    : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                <Flame className="h-2.5 w-2.5" />
                {d.threatDelta > 0 ? `+${d.threatDelta}` : d.threatDelta} Threat
              </span>
            )}
            <span className="text-zinc-400">{d.summary}</span>
          </div>
          {d.sceneEvent && (
            <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/35 bg-amber-950/35 px-2.5 py-1.5 text-[11px] font-medium text-amber-200">
              <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{d.sceneEvent}</span>
            </div>
          )}
        </div>
      ))}
    </div>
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
  timeFormat: '12h' | '24h';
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
  timeFormat,
}: StoryEntryCardProps) {
  const isGm = entry.kind === 'gm';
  const isSystemImage = entry.kind === 'system' && Boolean(entry.imageDataUrl);
  const isPass = entry.kind === 'pass';
  const isRisky = entry.kind === 'risky_action' || Boolean(entry.roll);
  const accentColor = authorProfile?.color || '#38bdf8';
  const handleLabel = entry.authorHandle || authorProfile?.handle;

  if (entry.cardMeta?.cardType === 'travel') {
    return (
      <div className="space-y-3">
        {showRoundDivider && (
          <div className="flex items-center gap-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">
            <div className="h-px flex-1 bg-zinc-800" />
            <span>Round {entry.roundNumber}</span>
            <div className="h-px flex-1 bg-zinc-800" />
          </div>
        )}
        <TravelStoryCard entry={entry} imageBusy={imageBusy} onIllustrate={onIllustrate} />
      </div>
    );
  }

  if (entry.cardMeta?.cardType === 'event') {
    return (
      <div className="space-y-3">
        {showRoundDivider && (
          <div className="flex items-center gap-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">
            <div className="h-px flex-1 bg-zinc-800" />
            <span>Round {entry.roundNumber}</span>
            <div className="h-px flex-1 bg-zinc-800" />
          </div>
        )}
        <WorldEventStoryCard entry={entry} imageBusy={imageBusy} onIllustrate={onIllustrate} />
      </div>
    );
  }

  const actionBeatStyle =
    entry.cardMeta?.cardType === 'action_beat'
      ? ACTION_BEAT_STYLE[entry.cardMeta.actionCategory || 'action']
      : null;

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
        className={`cb-story-card cb-animate-card group relative rounded-2xl border px-5 py-4 shadow-sm backdrop-blur-xs transition ${
          isGm
            ? 'border-amber-500/30 border-l-2 border-l-amber-400/75 bg-gradient-to-b from-amber-950/30 via-zinc-900/85 to-zinc-900/80'
            : isSystemImage
              ? 'border-emerald-500/25 bg-zinc-900/85'
              : actionBeatStyle
                ? actionBeatStyle.borderCls
                : isPass
                  ? 'border-zinc-800/70 bg-zinc-900/55'
                  : isRisky
                    ? 'border-rose-500/30 bg-zinc-900/88'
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
            <span
              className="inline-flex items-center gap-1 text-[11px] text-zinc-500"
              title={`Real time: ${formatTime(entry.timestamp)}`}
            >
              {entry.worldClockLabel ? (
                <>
                  <span className="font-mono text-amber-200/75">
                    {formatClockLabelForPreference(entry.worldClockLabel, timeFormat)}
                  </span>
                  {typeof entry.elapsedMinutes === 'number' && entry.elapsedMinutes > 0 && (
                    <span className="rounded bg-zinc-800/90 px-1 py-0.5 font-mono text-[9px] text-sky-300">
                      +{entry.elapsedMinutes}m
                    </span>
                  )}
                </>
              ) : (
                formatTime(entry.timestamp)
              )}
            </span>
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

        {!isEditing && (entry.usedItemName || entry.usedAbilityName || entry.targetLabel) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
            {entry.usedItemName && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-200">
                <Backpack className="h-2.5 w-2.5" />
                {entry.usedItemName}
              </span>
            )}
            {entry.usedAbilityName && (
              <span className="inline-flex items-center gap-1 rounded-md border border-violet-500/35 bg-violet-500/15 px-2 py-0.5 font-medium text-violet-200">
                <Sparkles className="h-2.5 w-2.5" />
                {entry.usedAbilityName}
              </span>
            )}
            {entry.targetLabel && (
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-medium text-sky-200">
                <Target className="h-2.5 w-2.5" />
                {entry.targetLabel}
              </span>
            )}
          </div>
        )}

        {!isEditing && entry.roll && <RollResultCard roll={entry.roll} />}
        {!isEditing && entry.deltas && entry.deltas.length > 0 && (
          <MechanicalDeltaStrip deltas={entry.deltas} />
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

        {entry.cardMeta?.cardType === 'action_beat' && !isEditing && (
          <ActionBeatBanner entry={entry} imageBusy={imageBusy} onIllustrate={onIllustrate} />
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

export function StoryFeed({
  filterThreadId,
  filterDay,
}: {
  filterThreadId?: string | null;
  filterDay?: number;
} = {}) {
  const uiSettings = useRpgStore((s) => s.uiSettings);
  const timeFormat = uiSettings.timeFormat ?? '12h';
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
  const [visibleLimit, setVisibleLimit] = useState(40);
  const [feedFilter, setFeedFilter] = useState<'all' | 'story' | 'travel' | 'events' | 'actions'>('all');
  const [lightboxImage, setLightboxImage] = useState<{ src: string; caption?: string } | null>(
    null
  );
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [unreadBelow, setUnreadBelow] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevCountRef = useRef(0);

  const storyEntries = useMemo(() => {
    const nonOoc = entries.filter((e) => e.kind !== 'ooc');
    if (!filterThreadId) return nonOoc;
    return filterEntriesForConversationThread(nonOoc, filterThreadId, filterDay ?? 1);
  }, [entries, filterThreadId, filterDay]);
  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const imageBusy = imageStatus.state === 'queued' || imageStatus.state === 'generating';
  const lastEntryId = storyEntries[storyEntries.length - 1]?.id;

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 140;
    isNearBottomRef.current = nearBottom;
    setShowScrollDown(!nearBottom);
    if (nearBottom) {
      setUnreadBelow(0);
    }
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    bottomRef.current?.scrollIntoView({ behavior, block: 'end' });
    isNearBottomRef.current = true;
    setShowScrollDown(false);
    setUnreadBelow(0);
  }, []);

  useEffect(() => {
    const added = storyEntries.length - prevCountRef.current;
    prevCountRef.current = storyEntries.length;

    if (isNearBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    } else if (added > 0) {
      setUnreadBelow((prev) => prev + added);
    }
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
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto px-2.5 py-3 sm:px-4 sm:py-5"
      >
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3">
        {storyEntries.length >= 4 && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1.5 text-[10px] sm:px-3">
            <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto">
              {(
                [
                  ['all', '📖 All'],
                  ['story', '✨ Story'],
                  ['travel', '👣 Travel'],
                  ['events', '🌍 Events'],
                  ['actions', '⚡ Actions'],
                ] as const
              ).map(([fid, label]) => (
                <button
                  key={fid}
                  type="button"
                  onClick={() => setFeedFilter(fid)}
                  className={`shrink-0 rounded-md px-2 py-0.5 font-semibold transition ${
                    feedFilter === fid
                      ? 'bg-amber-500/20 text-amber-200'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="shrink-0 font-mono text-zinc-500">{storyEntries.length} beats</span>
          </div>
        )}

        {storyEntries.length === 0 && (
          <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-400">
            The chronicle is blank. Take your first turn below to begin the adventure.
          </div>
        )}

        {(() => {
          const filtered =
            feedFilter === 'all'
              ? storyEntries
              : storyEntries.filter((e) => {
                  if (feedFilter === 'story') return e.kind === 'gm' || e.kind === 'dialogue';
                  if (feedFilter === 'travel') return e.cardMeta?.cardType === 'travel';
                  if (feedFilter === 'events') return e.cardMeta?.cardType === 'event';
                  return e.cardMeta?.cardType === 'action_beat' || e.kind === 'action';
                });
          const hiddenCount = Math.max(0, filtered.length - visibleLimit);
          const windowed = hiddenCount > 0 ? filtered.slice(-visibleLimit) : filtered;
          return (
            <>
              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + 40)}
                  className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900/85 px-3.5 py-1.5 text-[11px] font-semibold text-zinc-300 transition hover:border-amber-400/60 hover:text-amber-200"
                >
                  Load 40 Earlier Entries ({hiddenCount} archived for performance)
                </button>
              )}
              {windowed.map((entry, idx) => {
                const prevEntry = idx > 0 ? windowed[idx - 1] : null;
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
                    timeFormat={timeFormat}
                  />
                );
              })}
            </>
          );
        })()}

        <div ref={bottomRef} />
      </div>
      </div>

      {/* Floating Scroll-to-Bottom Arrow Button (appears when scrolled up) */}
      {showScrollDown && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
          <button
            type="button"
            onClick={() => scrollToBottom('smooth')}
            className="cb-animate-card pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-zinc-700/90 bg-zinc-900/92 px-3 py-2 text-xs font-semibold text-zinc-100 shadow-xl backdrop-blur-md transition hover:border-amber-400/70 hover:bg-zinc-800 hover:text-amber-200"
            title="Scroll back to latest turn"
            aria-label="Scroll to bottom"
          >
            <ArrowDown className="h-4 w-4 text-amber-400" />
            {unreadBelow > 0 && (
              <span className="rounded-full bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-950">
                {unreadBelow} new
              </span>
            )}
          </button>
        </div>
      )}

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
