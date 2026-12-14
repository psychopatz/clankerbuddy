import { memo, useState } from 'react';
import { Image as ImageIcon, Loader2, Sparkles } from 'lucide-react';
import { ACTION_BEAT_STYLE, cleanRoomTitleForDisplay } from '../services/rpg/storybook';
import { getMediaDataUrl } from '../services/storage/mediaDb';
import type { StoryEntry, TravelMode } from '../types/rpg';

/**
 * Animated SVG walking footprints (for walk/limp/crawl/run/sneak) or gliding motion trail
 * (for motorcycle/car/bike/horse/boat/fly) — pure CSS keyframes, zero JS loop!
 */
export function AnimatedTravelSvg({ mode }: { mode?: TravelMode }) {
  const isFoot = !mode || mode === 'walk' || mode === 'limp' || mode === 'crawl' || mode === 'run' || mode === 'sneak';
  if (!isFoot) {
    return (
      <svg
        viewBox="0 0 96 24"
        className="h-5 w-20 shrink-0 text-amber-400/80"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M4 12 C 26 6, 46 18, 90 12"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          className="cb-track-glide"
        />
        <circle cx="90" cy="12" r="2.8" fill="currentColor" />
      </svg>
    );
  }

  // Alternating left & right boot/foot silhouettes stepping left-to-right
  return (
    <svg
      viewBox="0 0 96 28"
      className="h-5 w-20 shrink-0 text-amber-300"
      fill="currentColor"
      aria-hidden="true"
    >
      {/* Step 1 (left, lower) */}
      <g className="cb-fp-1" transform="translate(8 14) rotate(-8)">
        <ellipse cx="4" cy="3" rx="3.4" ry="2.1" />
        <ellipse cx="9.2" cy="3.2" rx="1.8" ry="1.5" />
      </g>
      {/* Step 2 (right, upper) */}
      <g className="cb-fp-2" transform="translate(29 6) rotate(8)">
        <ellipse cx="4" cy="3" rx="3.4" ry="2.1" />
        <ellipse cx="9.2" cy="2.8" rx="1.8" ry="1.5" />
      </g>
      {/* Step 3 (left, lower) */}
      <g className="cb-fp-3" transform="translate(52 14) rotate(-8)">
        <ellipse cx="4" cy="3" rx="3.4" ry="2.1" />
        <ellipse cx="9.2" cy="3.2" rx="1.8" ry="1.5" />
      </g>
      {/* Step 4 (right, upper) */}
      <g className="cb-fp-4" transform="translate(74 6) rotate(8)">
        <ellipse cx="4" cy="3" rx="3.4" ry="2.1" />
        <ellipse cx="9.2" cy="2.8" rx="1.8" ry="1.5" />
      </g>
    </svg>
  );
}

/**
 * Shared lazy illustration block for ANY Storybook card — supports live imageDataUrl,
 * on-demand IndexedDB hydration (zero RAM bloat on 500+ turns), and 1-click Illustrate.
 */
function StorybookIllustrationSlot({
  entry,
  imageBusy,
  onIllustrate,
}: {
  entry: StoryEntry;
  imageBusy: boolean;
  onIllustrate?: (entryId: string) => void;
}) {
  const [hydratedUrl, setHydratedUrl] = useState<string | null>(null);
  const [loadingSaved, setLoadingSaved] = useState(false);

  const src = entry.imageDataUrl || hydratedUrl;

  const handleLoadSaved = async () => {
    if (!entry.imageMediaKey || loadingSaved) return;
    setLoadingSaved(true);
    try {
      const url = await getMediaDataUrl(entry.imageMediaKey);
      if (url) setHydratedUrl(url);
    } finally {
      setLoadingSaved(false);
    }
  };

  return (
    <div className="mt-2 space-y-2">
      {src ? (
        <div className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-950/70">
          <img
            src={src}
            alt={entry.cardMeta?.headline || entry.content.slice(0, 80)}
            loading="lazy"
            className="max-h-72 w-full object-cover"
          />
        </div>
      ) : entry.imageMediaKey ? (
        <button
          type="button"
          onClick={() => void handleLoadSaved()}
          disabled={loadingSaved}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-950/70 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-amber-400/60 hover:text-amber-200"
        >
          {loadingSaved ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImageIcon className="h-3 w-3" />}
          {loadingSaved ? 'Loading illustration...' : 'View Saved Illustration'}
        </button>
      ) : null}

      {onIllustrate && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            disabled={imageBusy}
            onClick={() => onIllustrate(entry.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-950/75 px-2.5 py-1 text-[10px] font-semibold text-zinc-300 transition hover:border-amber-400/60 hover:text-amber-200 disabled:opacity-40"
            title="Generate an illustration for this storybook moment"
          >
            {imageBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImageIcon className="h-3 w-3" />}
            {src ? 'Re-Illustrate' : 'Illustrate Scene'}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Dedicated Travel / Movement Storybook Bubble with animated SVG footprints.
 */
export const TravelStoryCard = memo(function TravelStoryCard({
  entry,
  imageBusy,
  onIllustrate,
}: {
  entry: StoryEntry;
  imageBusy: boolean;
  onIllustrate?: (entryId: string) => void;
}) {
  const meta = entry.cardMeta!;
  const dest = cleanRoomTitleForDisplay(meta.destination || '');
  const headline =
    meta.headline ||
    `${entry.authorName} ${meta.travelVerb || 'walks'} to ${dest || 'the next area'}`;

  return (
    <div className="cb-story-card mx-auto w-full max-w-2xl rounded-2xl border border-amber-500/35 bg-gradient-to-r from-amber-950/35 via-zinc-900/80 to-zinc-950/85 px-4 py-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="text-base leading-none">{meta.emoji || '👣'}</span>
          <AnimatedTravelSvg mode={meta.travelMode} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-amber-200/85">
          {meta.travelMinutes ? (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5">
              {meta.travelMinutes} min
            </span>
          ) : null}
          {meta.weatherLabel ? (
            <span className="rounded-full border border-zinc-700 bg-zinc-900/80 px-2 py-0.5 text-zinc-300">
              {meta.weatherLabel}
            </span>
          ) : null}
        </div>
      </div>

      <div className="mt-2 text-sm font-semibold leading-snug text-amber-100">{headline}</div>
      {entry.content && entry.content !== headline && (
        <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-zinc-300">
          {entry.content}
        </p>
      )}

      <StorybookIllustrationSlot entry={entry} imageBusy={imageBusy} onIllustrate={onIllustrate} />
    </div>
  );
});

/**
 * Dedicated Full-Width World Event Bubble (Ambushes, Weather Shifts, Goals, Rent/Bills, Day Rollover)
 * — wraps full text cleanly and NEVER cuts off mid-sentence!
 */
export const WorldEventStoryCard = memo(function WorldEventStoryCard({
  entry,
  imageBusy,
  onIllustrate,
}: {
  entry: StoryEntry;
  imageBusy: boolean;
  onIllustrate?: (entryId: string) => void;
}) {
  const meta = entry.cardMeta!;
  const toneCls =
    meta.eventKind === 'ambush' || meta.eventKind === 'hazard'
      ? 'border-rose-500/45 bg-gradient-to-br from-rose-950/45 via-zinc-900/85 to-zinc-950/90 text-rose-100'
      : meta.eventKind === 'goal'
        ? 'border-emerald-500/45 bg-gradient-to-br from-emerald-950/40 via-zinc-900/85 to-zinc-950/90 text-emerald-100'
        : meta.eventKind === 'weather'
          ? 'border-sky-500/45 bg-gradient-to-br from-sky-950/40 via-zinc-900/85 to-zinc-950/90 text-sky-100'
          : 'border-amber-500/40 bg-gradient-to-br from-amber-950/35 via-zinc-900/85 to-zinc-950/90 text-amber-100';

  return (
    <div className={`cb-story-card mx-auto w-full max-w-2xl rounded-2xl border px-4 py-3 shadow-sm ${toneCls}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-base leading-none">{meta.emoji || '✨'}</span>
        <span className="text-xs font-bold uppercase tracking-wider">
          {meta.headline || 'World Event'}
        </span>
        {entry.roundNumber !== undefined && (
          <span className="ml-auto font-mono text-[10px] opacity-70">R{entry.roundNumber}</span>
        )}
      </div>
      <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-zinc-200">
        {entry.content}
      </p>
      <StorybookIllustrationSlot entry={entry} imageBusy={imageBusy} onIllustrate={onIllustrate} />
    </div>
  );
});

/**
 * Unified Action / Combat / Intimate / Medical / Craft / Gift / Shift Storybook Card.
 * Works identically for fighting, 18+ intimate scenes, crafting, triage, and life-sim shifts!
 */
export const ActionBeatBanner = memo(function ActionBeatBanner({
  entry,
  imageBusy,
  onIllustrate,
}: {
  entry: StoryEntry;
  imageBusy: boolean;
  onIllustrate?: (entryId: string) => void;
}) {
  const meta = entry.cardMeta;
  if (!meta || meta.cardType !== 'action_beat') return null;
  const cat = meta.actionCategory || 'action';
  const style = ACTION_BEAT_STYLE[cat];

  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${style.badgeCls}`}
        >
          <span>{meta.emoji || style.emoji}</span>
          <span>{style.label}</span>
          {meta.targetName ? <span className="opacity-85">→ {meta.targetName}</span> : null}
        </span>
        {entry.usedItemName && (
          <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900/80 px-2 py-0.5 text-[10px] text-zinc-300">
            <Sparkles className="h-2.5 w-2.5 text-amber-400" />
            {entry.usedItemName}
          </span>
        )}
      </div>
      <StorybookIllustrationSlot entry={entry} imageBusy={imageBusy} onIllustrate={onIllustrate} />
    </div>
  );
});
