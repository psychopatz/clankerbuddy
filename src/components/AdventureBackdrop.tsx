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

interface EmberParticle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  phase: number;
  hue: 'amber' | 'violet' | 'sky';
  alpha: number;
}

/**
 * Procedural atmospheric fallback backdrop rendered whenever the user has no generated
 * scene artwork yet — candlelit tabletop embers, breathing twilight aurora, and faint atlas arcs.
 */
function AnimatedFallbackCanvas({
  opacity,
  blurFilter,
}: {
  opacity: number;
  blurFilter: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles: EmberParticle[] = Array.from({ length: 48 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.9 + Math.random() * 2.1,
      vy: 0.14 + Math.random() * 0.34,
      vx: (Math.random() - 0.5) * 0.18,
      phase: (i * 0.73) % (Math.PI * 2),
      hue: i % 5 === 0 ? 'violet' : i % 7 === 0 ? 'sky' : 'amber',
      alpha: 0.18 + Math.random() * 0.52,
    }));

    let rafId = 0;
    const startMs = performance.now();

    const drawFrame = (nowMs: number) => {
      const t = (nowMs - startMs) * 0.001;

      // 1. Deep obsidian-twilight base gradient
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#07080d');
      bg.addColorStop(0.55, '#0b0d16');
      bg.addColorStop(1, '#120c0a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // 2. Breathing candlelit hearth glow (bottom-left) + twilight arcane nebula (top-right)
      const pulseA = 0.5 + 0.5 * Math.sin(t * 0.45);
      const pulseB = 0.5 + 0.5 * Math.cos(t * 0.32);

      const hearth = ctx.createRadialGradient(
        width * (0.18 + Math.sin(t * 0.12) * 0.04),
        height * (0.86 + Math.cos(t * 0.15) * 0.03),
        10,
        width * 0.2,
        height * 0.85,
        Math.max(width, height) * 0.62
      );
      hearth.addColorStop(0, `rgba(245, 158, 11, ${(0.16 + pulseA * 0.07).toFixed(3)})`);
      hearth.addColorStop(0.45, `rgba(180, 83, 9, ${(0.06 + pulseA * 0.03).toFixed(3)})`);
      hearth.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = hearth;
      ctx.fillRect(0, 0, width, height);

      const nebula = ctx.createRadialGradient(
        width * (0.82 + Math.cos(t * 0.1) * 0.04),
        height * (0.18 + Math.sin(t * 0.11) * 0.03),
        10,
        width * 0.8,
        height * 0.2,
        Math.max(width, height) * 0.58
      );
      nebula.addColorStop(0, `rgba(129, 140, 248, ${(0.12 + pulseB * 0.06).toFixed(3)})`);
      nebula.addColorStop(0.5, `rgba(56, 189, 248, ${(0.04 + pulseB * 0.02).toFixed(3)})`);
      nebula.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = nebula;
      ctx.fillRect(0, 0, width, height);

      // 3. Faint rotating tabletop atlas / compass arcs
      ctx.save();
      ctx.translate(width * 0.5, height * 0.48);
      ctx.rotate(t * 0.018);
      const maxR = Math.min(width, height) * 0.44;
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.045)';
      ctx.lineWidth = 1;
      for (const frac of [0.52, 0.78, 1.0]) {
        ctx.beginPath();
        ctx.arc(0, 0, maxR * frac, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.035)';
      for (let k = 0; k < 8; k += 1) {
        const ang = (k * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * maxR * 0.42, Math.sin(ang) * maxR * 0.42);
        ctx.lineTo(Math.cos(ang) * maxR * 1.04, Math.sin(ang) * maxR * 1.04);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Drifting warm embers & stardust motes
      for (const p of particles) {
        if (!reducedMotion) {
          p.y -= p.vy;
          p.x += p.vx + Math.sin(t * 0.9 + p.phase) * 0.16;
          if (p.y < -10) {
            p.y = height + 10;
            p.x = Math.random() * width;
          }
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;
        }
        const twinkle = 0.55 + 0.45 * Math.sin(t * 1.6 + p.phase);
        const a = p.alpha * twinkle;
        ctx.fillStyle =
          p.hue === 'amber'
            ? `rgba(251, 191, 36, ${a.toFixed(3)})`
            : p.hue === 'violet'
              ? `rgba(167, 139, 250, ${(a * 0.85).toFixed(3)})`
              : `rgba(125, 211, 252, ${(a * 0.8).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 h-full w-full"
      style={{ opacity, filter: blurFilter }}
    />
  );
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

  if (uiSettings.backdropVisibility <= 0) {
    return null;
  }

  const hasArtSlide = Boolean(slot0.slide || slot1.slide);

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

  if (!hasArtSlide) {
    return (
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
        aria-hidden="true"
      >
        <AnimatedFallbackCanvas opacity={Math.max(0.45, imgOpacity)} blurFilter={blurFilter} />
      </div>
    );
  }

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
        <div className="fixed bottom-3 right-3 z-10 hidden items-center gap-1.5 rounded-full border border-zinc-800/80 bg-zinc-950/75 px-3 py-1 text-[10px] text-zinc-300 backdrop-blur-md sm:inline-flex">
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
