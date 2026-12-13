import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { AdventureSlide } from '../services/storage/gallery';
import { useRpgStore } from '../store/useRpgStore';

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
 * Visibility, blur, and slideshow toggling are live-controlled from Settings -> Appearance.
 */
export function AdventureBackdrop({
  slides,
  showcaseActive,
  pinnedRoomImage = null,
  showCaption = false,
}: AdventureBackdropProps) {
  const uiSettings = useRpgStore((s) => s.uiSettings);
  const [slideIdx, setSlideIdx] = useState(0);

  const effectiveShowcase = showcaseActive && uiSettings.backdropShowcase;

  useEffect(() => {
    if (slides.length > 0 && slideIdx >= slides.length) {
      setSlideIdx(0);
    }
  }, [slides.length, slideIdx]);

  useEffect(() => {
    if (!effectiveShowcase || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slides.length);
    }, CYCLE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [effectiveShowcase, slides.length]);

  const activeSlide: AdventureSlide | null = (() => {
    if (uiSettings.backdropVisibility <= 0) return null;
    if (!effectiveShowcase && pinnedRoomImage) {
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
    if (effectiveShowcase && slides.length > 0) {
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

  if (uiSettings.backdropVisibility <= 0 || (!layers.current && !layers.previous)) {
    return null;
  }

  // Smooth visibility mapping:
  // 0% -> invisible, 25% -> subtle moody tint, 68% -> clear vibrant default, 100% -> full crisp artwork
  const vis = Math.max(0, Math.min(100, uiSettings.backdropVisibility)) / 100;
  const imgOpacity = Number((0.06 + vis * 0.94).toFixed(3));
  // Scrim eases away smoothly as visibility rises toward 100%
  const topScrim = Number(Math.max(0.08, 0.88 - vis * 0.72).toFixed(3));
  const midScrim = Number(Math.max(0.04, 0.72 - vis * 0.66).toFixed(3));
  const botScrim = Number(Math.max(0.14, 0.92 - vis * 0.7).toFixed(3));
  const vignetteEdge = Number(Math.max(0.1, 0.72 - vis * 0.56).toFixed(3));
  const blurFilter =
    uiSettings.backdropBlurPx > 0
      ? `blur(${uiSettings.backdropBlurPx}px) saturate(1.04)`
      : 'saturate(1.06)';

  const kbClass = KB_CLASSES[layers.kbIndex % KB_CLASSES.length];
  const prevKbClass = KB_CLASSES[(layers.kbIndex + KB_CLASSES.length - 1) % KB_CLASSES.length];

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
          style={{
            opacity: fadingIn ? 0 : imgOpacity,
            filter: blurFilter,
          }}
          className={`${prevKbClass} absolute inset-0 h-full w-full object-cover transition-opacity duration-[1500ms]`}
        />
      )}
      {layers.current && (
        <img
          key={`cur-${layers.current.id}`}
          src={layers.current.src}
          alt=""
          style={{
            opacity: fadingIn ? imgOpacity : 0,
            filter: blurFilter,
          }}
          className={`${kbClass} absolute inset-0 h-full w-full object-cover transition-opacity duration-[1500ms]`}
        />
      )}

      {/* Adaptive atmospheric scrim calibrated to backdropVisibility */}
      <div
        className="absolute inset-0 transition-all duration-300"
        style={{
          background: `linear-gradient(to bottom, rgba(9,9,11,${topScrim}) 0%, rgba(9,9,11,${midScrim}) 50%, rgba(9,9,11,${botScrim}) 100%)`,
        }}
      />
      <div
        className="absolute inset-0 transition-all duration-300"
        style={{
          background: `radial-gradient(ellipse 74% 60% at 50% 45%, transparent 0%, rgba(9,9,11,${vignetteEdge}) 100%)`,
        }}
      />

      {/* Subtle adventure showcase badge when cycling saved adventures */}
      {showCaption && effectiveShowcase && layers.current && (
        <div className="fixed bottom-3 left-3 z-10 hidden items-center gap-1.5 rounded-full border border-zinc-800/80 bg-zinc-950/75 px-3 py-1 text-[10px] text-zinc-300 backdrop-blur-md sm:inline-flex">
          <Sparkles className="h-3 w-3 text-amber-400" />
          <span>Adventure Gallery</span>
          <span className="text-zinc-600">·</span>
          <span className="max-w-[180px] truncate font-medium text-zinc-100">
            {layers.current.campaignTitle}
          </span>
          {slides.length > 1 && (
            <span className="font-mono text-[9px] text-zinc-400">
              {(slideIdx % slides.length) + 1}/{slides.length}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
