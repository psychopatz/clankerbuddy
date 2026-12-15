import { useMemo } from 'react';
import {
  HelpCircle,
  ImagePlus,
  Loader2,
  MessageSquare,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { getNpcDisplayNameForActor } from '../../services/sim/socialFeelings';
import { getActiveAccount, useRpgStore } from '../../store/useRpgStore';
import { Composer } from '../Composer';
import { StoryFeed } from '../StoryFeed';
import { WritingIndicatorBar } from '../WritingIndicatorBar';

interface NpcDialogueModalProps {
  targetId?: string;
  targetKind?: 'npc' | 'player';
  fallbackTitle: string;
  fallbackSubtitle?: string;
  activeThreadId: string | null;
  onClose: () => void;
  onOpenOoc?: () => void;
}

function pickNpcFaceEmoji(role?: string, isTrader?: boolean): string {
  const low = (role || '').toLowerCase();
  if (isTrader || low.includes('trader') || low.includes('merchant')) return '🧳';
  if (low.includes('medic') || low.includes('doctor') || low.includes('nurse')) return '🩺';
  if (low.includes('guard') || low.includes('soldier') || low.includes('scout')) return '🛡️';
  if (low.includes('mechanic') || low.includes('engineer')) return '🔧';
  if (low.includes('leader') || low.includes('mayor') || low.includes('captain')) return '👑';
  return '🧑';
}

/**
 * Classic RPG Split-Pane NPC / Teammate Dialogue GUI:
 * - Left Column: Framed Portrait (generated image if available, else illuminated role emoji face)
 *   with an on-demand "Generate Portrait" button, live Known/Stranger name, mood/trust pills,
 *   quick "Ask Name" button, and a clean miniature Scene log below the portrait.
 * - Right Column: Clean back-and-forth spoken conversation feed + Act/Say Composer.
 * Fully bounded with `min-w-0` and responsive sizing so nothing ever bleeds or clips.
 */
export function NpcDialogueModal({
  targetId,
  targetKind = 'npc',
  fallbackTitle,
  fallbackSubtitle,
  activeThreadId,
  onClose,
  onOpenOoc,
}: NpcDialogueModalProps) {
  const world = useRpgStore((s) => s.world);
  const entries = useRpgStore((s) => s.entries);
  const participants = useRpgStore((s) => s.participants);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const activeAccount = useRpgStore(getActiveAccount);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const generateNpcPortrait = useRpgStore((s) => s.generateNpcPortrait);

  const myAccountId = activeAccount?.id || selfPeerId;
  const imageBusy = imageStatus.state === 'queued' || imageStatus.state === 'generating';

  const npc = useMemo(
    () => (targetKind === 'npc' && targetId ? (world?.npcs ?? []).find((n) => n.id === targetId) : undefined),
    [targetKind, targetId, world?.npcs]
  );

  const peer = useMemo(
    () => (targetKind === 'player' && targetId ? participants[targetId] : undefined),
    [targetKind, targetId, participants]
  );

  const liveTitle = useMemo(() => {
    if (npc && myAccountId) {
      return getNpcDisplayNameForActor(npc, myAccountId);
    }
    if (peer) return peer.name;
    return fallbackTitle;
  }, [npc, peer, myAccountId, fallbackTitle]);

  const isUnknownStranger = Boolean(npc && liveTitle.startsWith('Stranger'));
  const portraitUrl = npc?.avatarDataUrl || peer?.avatarDataUrl;
  const faceEmoji = peer ? '🙂' : pickNpcFaceEmoji(npc?.role || fallbackSubtitle, npc?.isTrader);

  const stanceLabel = npc?.stance ?? 'neutral';
  const trustVal = npc?.trust ?? 0;
  const stanceBadgeCls =
    stanceLabel === 'allied' || stanceLabel === 'intimate'
      ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
      : stanceLabel === 'wary'
        ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
        : stanceLabel === 'hostile'
          ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
          : 'border-zinc-700 bg-zinc-900 text-zinc-300';

  // Miniature Scene log (recent narrative beats — filters out meta-prompt placeholders)
  const sceneBeats = useMemo(() => {
    const out: Array<{ id: string; text: string; timeLabel: string }> = [];
    for (let i = entries.length - 1; i >= 0 && out.length < 4; i -= 1) {
      const e = entries[i];
      if (e.kind !== 'gm') continue;
      if (e.model === 'Opening Scene') continue;
      const clean = e.content
        .replace(/^\[Engine-Only[^\]]*\]\s*/i, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean || /^set the opening scene/i.test(clean)) continue;
      out.push({
        id: e.id,
        text: clean.length > 200 ? `${clean.slice(0, 197)}…` : clean,
        timeLabel: e.worldClockLabel || '',
      });
    }
    return out.reverse();
  }, [entries]);

  return (
    <div className="flex h-[88%] max-h-[820px] w-full max-w-5xl min-w-0 flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950/95 shadow-2xl">
      {/* Top Bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-900/60 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <MessageSquare className="h-4 w-4 shrink-0 text-sky-400" />
          <span className="truncate font-bold text-zinc-100">{liveTitle}</span>
          {(npc?.role || fallbackSubtitle) && (
            <span className="shrink-0 rounded-md border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] capitalize text-zinc-400">
              {npc?.role || fallbackSubtitle}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-800"
        >
          <X className="h-3.5 w-3.5" />
          Back to Exploring
        </button>
      </div>

      {/* Responsive Split-Pane Body (strictly bounded, zero horizontal bleed!) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[minmax(200px,240px)_minmax(0,1fr)]">
        {/* LEFT COLUMN: Portrait Face + Portrait Generator + Miniature Scene Log */}
        <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden border-b border-zinc-800/90 bg-zinc-950/85 md:border-r md:border-b-0">
          {/* Portrait Card */}
          <div className="flex min-w-0 items-center gap-3 p-3 md:flex-col md:items-stretch md:gap-2">
            <div className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-zinc-700/80 bg-gradient-to-b from-zinc-800/90 via-zinc-900 to-zinc-950 shadow-inner md:h-36 md:w-full">
              {portraitUrl ? (
                <img
                  src={portraitUrl}
                  alt={liveTitle}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full border border-sky-400/30 bg-sky-500/10 text-3xl shadow-lg md:h-16 md:w-16 md:text-4xl">
                    <span role="img" aria-label={liveTitle}>
                      {faceEmoji}
                    </span>
                  </div>
                </div>
              )}

              {/* On-Demand NPC Portrait Generator Button */}
              {npc && (
                <button
                  type="button"
                  disabled={imageBusy}
                  onClick={() => void generateNpcPortrait(npc.id)}
                  title="Generate AI portrait for this character"
                  className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-md border border-zinc-600/80 bg-zinc-950/85 px-1.5 py-1 text-[9px] font-semibold text-zinc-200 shadow-md backdrop-blur-sm transition hover:border-amber-400/60 hover:text-amber-200 disabled:opacity-50"
                >
                  {imageBusy ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <ImagePlus className="h-3 w-3" />
                  )}
                  <span className="hidden md:inline">{portraitUrl ? 'Redraw' : 'Portrait'}</span>
                </button>
              )}

              <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden bg-gradient-to-t from-zinc-950/90 via-zinc-950/40 to-transparent px-2.5 pt-5 pb-1.5 md:block">
                <div className="truncate text-xs font-bold text-zinc-100">{liveTitle}</div>
              </div>
            </div>

            {/* Status & Quick Actions */}
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1">
                {npc && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold capitalize ${stanceBadgeCls}`}
                  >
                    {stanceLabel} · {trustVal >= 0 ? `+${trustVal}` : trustVal}
                  </span>
                )}
                {npc?.isTrader && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                    <ShoppingBag className="h-2.5 w-2.5" />
                    Trader
                  </span>
                )}
              </div>

              {npc?.note && (
                <p className="line-clamp-2 break-words text-[11px] leading-snug text-zinc-400">
                  {npc.note}
                </p>
              )}

              {isUnknownStranger && (
                <button
                  type="button"
                  onClick={() =>
                    submitEntry('dialogue', 'Who are you? What is your name?', {
                      targetLabel: liveTitle,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
                >
                  <HelpCircle className="h-3 w-3" />
                  Ask Name
                </button>
              )}
            </div>
          </div>

          {/* Miniature Scene Feed (below portrait — clean, subtle, no meta-labels!) */}
          {sceneBeats.length > 0 && (
            <div className="hidden min-h-0 min-w-0 flex-1 flex-col border-t border-zinc-800/80 bg-zinc-900/35 md:flex">
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2.5 text-[11px] leading-relaxed text-zinc-300/90">
                {sceneBeats.map((beat) => (
                  <div
                    key={beat.id}
                    className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 p-2 text-[11px] leading-snug break-words text-zinc-300"
                  >
                    {beat.timeLabel && (
                      <div className="mb-0.5 flex items-center gap-1 font-mono text-[9px] text-amber-300/70">
                        <Sparkles className="h-2.5 w-2.5 shrink-0" />
                        <span className="truncate">{beat.timeLabel}</span>
                      </div>
                    )}
                    <p className="break-words">{beat.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* RIGHT COLUMN: Clean Spoken Conversation + Composer */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-zinc-950/60">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <StoryFeed
              filterThreadId={activeThreadId}
              filterDay={world?.clock?.day ?? 1}
            />
          </div>
          <WritingIndicatorBar />
          <Composer
            onOpenOoc={onOpenOoc ?? (() => {})}
            mode="dialogue"
            lockedTarget={{
              label: liveTitle,
              ...(targetKind === 'player' && targetId ? { accountId: targetId } : {}),
            }}
          />
        </div>
      </div>
    </div>
  );
}
