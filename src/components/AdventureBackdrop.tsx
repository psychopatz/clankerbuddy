import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { AdventureSlide } from '../services/storage/gallery';

interface AdventureBackdropProps {
  slides: AdventureSlide[];
  /** When true (Lobby, AccountGate, or during AI/Image generation), cycles through saved adventures. */
  showcaseActive: boolean;
  /** Optional pinned room image when idle inside an active room. */
  pinnedRoomImage?: string | null;
  /** Shows a subtle bottom-left attribution pill in Lobby/AccountGate/Generation showcase mode. */
  showCaption?: boolean;
}

const KB_CLASSES = ['cb-kb-1', 'cb-kb-2', 'cb-kb-3', 'cb-kb-4'] as const;
const CYCLE_INTERVAL_MS = 14_000;

/**
 * Root-level GPU-composited Ken Burns backdrop showcase.
 * - On AccountGate & LobbyView: pans & zooms across previously generated adventure illustrations.
 * - During AI / Image generation: showcases your saved adventures, then crossfades onto the new scene.
 * - In an active room (idle): gently drifts on the room's latest scene illustration.
 */
export function AdventureBackdrop({
  slides,
  showcaseActive,
  pinnedRoomImage = null,
  showCaption = false,
}: AdventureBackdropProps) {
  const [slideIdx, setSlideIdx] = useState(0);

  // Reset index cleanly if slide list shrinks
  useEffect(() => {
    if (slides.length > 0 && slideIdx >= slides.length) {
      setSlideIdx(0);
    }
  }, [slides.length, slideIdx]);

  // Cycle slides automatically whenever showcase mode is active and multiple slides exist
  useEffect(() => {
    if (!showcaseActive || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slides.length);
    }, CYCLE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [showcaseActive, slides.length]);

  const activeSlide: AdventureSlide | null = (() => {
    if (!showcaseActive && pinnedRoomImage) {
      const matched = slides.find((s) => s.src === pinnedRoomImage);
      return (
        matched ?? {
          id: 'pinned-room',
          src: pinnedRoomImage,
          campaignTitle: 'Current Scene',
          timestamp: Date.now(),
        }
      );
    }
    if (slides.length > 0) {
      return slides[slideIdx % slides.length];
    }
    if (pinnedRoomImage) {
      return {
        id: 'pinned-room',
        src: pinnedRoomImage,
        campaignTitle: 'Current Scene',
        timestamp: Date.now(),
      };
    }
    return null;
  })();

  const [layers, setLayers] = useState<{
    current: AdventureSlide | null;
    previous: AdventureSlide | null;
    kbIndex: number;
  }>({
    current: activeSlide,
    previous: null,
    kbIndex: 0,
  });
  const [fadingIn, setFadingIn] = useState(Boolean(activeSlide));

  useEffect(() => {
    const nextSrc = activeSlide?.src ?? null;
    const curSrc = layers.current?.src ?? null;
    if (nextSrc === curSrc) return;

    setLayers((prev) => ({
      previous: prev.current,
      current: activeSlide,
      kbIndex: (prev.kbIndex + 1) % KB_CLASSES.length,
    }));

    if (activeSlide) {
      setFadingIn(false);
      const raf = window.requestAnimationFrame(() => {
        setFadingIn(true);
      });
      return () => window.cancelAnimationFrame(raf);
    }
    setFadingIn(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSlide?.src]);

  if (!layers.current && !layers.previous) return null;

  const kbClass = KB_CLASSES[layers.kbIndex % KB_CLASSES.length];
  const prevKbClass = KB_CLASSES[(layers.kbIndex + KB_CLASSES.length - 1) % KB_CLASSES.length];
  const targetOpacity = showcaseActive ? 'opacity-[0.30]' : 'opacity-[0.24]';

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {layers.previous && (
        <img
          key={`prev-${layers.previous.id}`}
          src={layers.previous.src}
          alt=""
          className={`${prevKbClass} absolute inset-0 h-full w-full object-cover blur-[2px] saturate-[0.9] transition-opacity duration-[1500ms] ${
            fadingIn ? 'opacity-0' : targetOpacity
          }`}
        />
      )}
      {layers.current && (
        <img
          key={`cur-${layers.current.id}`}
          src={layers.current.src}
          alt=""
          className={`${kbClass} absolute inset-0 h-full w-full object-cover blur-[2px] saturate-[0.92] transition-opacity duration-[1500ms] ${
            fadingIn ? targetOpacity : 'opacity-0'
          }`}
        />
      )}

      {/* Atmospheric gradient scrim & cinematic vignette so UI text always pops crisply */}
      <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/88 via-zinc-950/60 to-zinc-950/92" />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 72% 58% at 50% 44%, transparent 0%, rgba(9,9,11,0.74) 100%)',
        }}
      />

      {/* Subtle adventure showcase badge when cycling saved adventures */}
      {showCaption && showcaseActive && layers.current && (
        <div className="fixed bottom-3 left-3 z-10 hidden items-center gap-1.5 rounded-full border border-zinc-800/80 bg-zinc-950/75 px-3 py-1 text-[10px] text-zinc-400 backdrop-blur-md sm:inline-flex">
          <Sparkles className="h-3 w-3 text-amber-400/80" />
          <span>Adventure Gallery</span>
          <span className="text-zinc-600">·</span>
          <span className="max-w-[180px] truncate font-medium text-zinc-300">
            {layers.current.campaignTitle}
          </span>
          {slides.length > 1 && (
            <span className="font-mono text-[9px] text-zinc-500">
              {(slideIdx % slides.length) + 1}/{slides.length}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
