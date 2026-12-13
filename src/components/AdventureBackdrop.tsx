import { useEffect, useRef, useState } from 'react';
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
const CROSSFADE_MS = 2200;

interface BackdropSlot {
  slide: AdventureSlide | null;
  kbClass: string;
  epoch: number;
}

/**
 * Root-level GPU-composited Ken Burns backdrop showcase using a persistent A/B ping-pong buffer.
 * Because the outgoing slot is never unmounted or re-keyed during a transition, its pan/zoom motion
 * keeps gliding smoothly while the incoming slot crossfades cleanly over 2.2 seconds.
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

  const targetSlide: AdventureSlide | null = (() => {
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

  // Persistent A/B ping-pong slots: outgoing slot keeps animating & fading out without ever remounting!
  const [slot0, setSlot0] = useState<BackdropSlot>(() => ({
    slide: targetSlide,
    kbClass: KB_CLASSES[0],
    epoch: 1,
  }));
  const [slot1, setSlot1] = useState<BackdropSlot>(() => ({
    slide: null,
    kbClass: KB_CLASSES[1],
    epoch: 0,
  }));
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);

  const activeSlotRef = useRef<0 | 1>(0);
  const activeSrcRef = useRef<string | null>(targetSlide?.src ?? null);
  const epochCounterRef = useRef(1);

  useEffect(() => {
    const nextSrc = targetSlide?.src ?? null;
    if (nextSrc === activeSrcRef.current) return;
    activeSrcRef.current = nextSrc;

    if (!targetSlide) {
      return;
    }

    const cur = activeSlotRef.current;
    const next: 0 | 1 = cur === 0 ? 1 : 0;
    const nextEpoch = epochCounterRef.current + 1;
    epochCounterRef.current = nextEpoch;
    const kbClass = KB_CLASSES[nextEpoch % KB_CLASSES.length];

    // Step 1: Load new slide into the currently HIDDEN slot (opacity is already 0, so remounting its img is invisible!)
    if (next === 0) {
      setSlot0({ slide: targetSlide, kbClass, epoch: nextEpoch });
    } else {
      setSlot1({ slide: targetSlide, kbClass, epoch: nextEpoch });
    }

    // Step 2: Double-rAF guarantees browser commits the hidden slot at opacity: 0 before starting CSS crossfade
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        activeSlotRef.current = next;
        setActiveSlot(next);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [targetSlide]);

  if (uiSettings.backdropVisibility <= 0 || (!slot0.slide && !slot1.slide)) {
    return null;
  }

  // Smooth visibility mapping (0% off -> 68% clear vibrant default -> 100% crisp full artwork)
  const vis = Math.max(0, Math.min(100, uiSettings.backdropVisibility)) / 100;
  const imgOpacity = Number((0.06 + vis * 0.94).toFixed(3));
  const topScrim = Number(Math.max(0.08, 0.88 - vis * 0.72).toFixed(3));
  const midScrim = Number(Math.max(0.04, 0.72 - vis * 0.66).toFixed(3));
  const botScrim = Number(Math.max(0.14, 0.92 - vis * 0.7).toFixed(3));
  const vignetteEdge = Number(Math.max(0.1, 0.72 - vis * 0.56).toFixed(3));
  const blurFilter =
    uiSettings.backdropBlurPx > 0
      ? `blur(${uiSettings.backdropBlurPx}px) saturate(1.04)`
      : 'saturate(1.06)';

  const activeCaptionSlide = activeSlot === 0 ? slot0.slide : slot1.slide;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Persistent Slot 0 */}
      <div
        className="absolute inset-0"
        style={{
          opacity: activeSlot === 0 && slot0.slide ? imgOpacity : 0,
          transition: `opacity ${CROSSFADE_MS}ms ease-in-out`,
          willChange: 'opacity',
        }}
      >
        {slot0.slide && (
          <img
            key={slot0.epoch}
            src={slot0.slide.src}
            alt=""
            style={{ filter: blurFilter }}
            className={`${slot0.kbClass} h-full w-full object-cover`}
          />
        )}
      </div>

      {/* Persistent Slot 1 */}
      <div
        className="absolute inset-0"
        style={{
          opacity: activeSlot === 1 && slot1.slide ? imgOpacity : 0,
          transition: `opacity ${CROSSFADE_MS}ms ease-in-out`,
          willChange: 'opacity',
        }}
      >
        {slot1.slide && (
          <img
            key={slot1.epoch}
            src={slot1.slide.src}
            alt=""
            style={{ filter: blurFilter }}
            className={`${slot1.kbClass} h-full w-full object-cover`}
          />
        )}
      </div>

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
      {showCaption && effectiveShowcase && activeCaptionSlide && (
        <div className="fixed bottom-3 left-3 z-10 hidden items-center gap-1.5 rounded-full border border-zinc-800/80 bg-zinc-950/75 px-3 py-1 text-[10px] text-zinc-300 backdrop-blur-md sm:inline-flex">
          <Sparkles className="h-3 w-3 text-amber-400" />
          <span>Adventure Gallery</span>
          <span className="text-zinc-600">·</span>
          <span className="max-w-[180px] truncate font-medium text-zinc-100">
            {activeCaptionSlide.campaignTitle}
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
