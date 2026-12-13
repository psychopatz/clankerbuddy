import { useEffect, useState } from 'react';

interface SceneBackdropProps {
  imageUrl: string | null;
}

/**
 * Lightweight, GPU-composited atmospheric backdrop that crossfades smoothly
 * whenever a new scene illustration is generated in the room.
 */
export function SceneBackdrop({ imageUrl }: SceneBackdropProps) {
  const [layers, setLayers] = useState<{ current: string | null; previous: string | null }>({
    current: imageUrl,
    previous: null,
  });
  const [fadingIn, setFadingIn] = useState(Boolean(imageUrl));

  useEffect(() => {
    if (imageUrl === layers.current) return;
    setLayers((prev) => ({ previous: prev.current, current: imageUrl }));
    if (imageUrl) {
      setFadingIn(false);
      const raf = window.requestAnimationFrame(() => {
        setFadingIn(true);
      });
      return () => window.cancelAnimationFrame(raf);
    }
    setFadingIn(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl]);

  if (!layers.current && !layers.previous) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {layers.previous && (
        <img
          src={layers.previous}
          alt=""
          className={`absolute inset-0 h-full w-full object-cover blur-[3px] saturate-[0.85] transition-opacity duration-1000 ${
            fadingIn ? 'opacity-0' : 'opacity-25'
          }`}
        />
      )}
      {layers.current && (
        <img
          src={layers.current}
          alt=""
          className={`cb-animate-backdrop absolute inset-0 h-full w-full object-cover blur-[3px] saturate-[0.88] transition-opacity duration-1000 ${
            fadingIn ? 'opacity-[0.26]' : 'opacity-0'
          }`}
        />
      )}
      {/* Atmospheric readability vignette & top/bottom gradient scrim */}
      <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/90 via-zinc-950/65 to-zinc-950/95" />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 70% 55% at 50% 42%, transparent 0%, rgba(9,9,11,0.72) 100%)',
        }}
      />
    </div>
  );
}
