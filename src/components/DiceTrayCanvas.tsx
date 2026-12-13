import { lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import type { DiceTrayPlaybackSpec, ThreeDiceTrayProps } from './ThreeDiceTray';

const LazyThreeDiceTray = lazy(() => import('./ThreeDiceTray'));

export type { DiceTrayPlaybackSpec };

/**
 * Lazy-loaded Three.js 3D WebGL interactive physics dice tray.
 * Code-splits `three` out of the main bundle so startup stays fast while
 * delivering genuine 3D bevelled dice, soft shadows, and fluid drag-and-flick physics.
 */
export function DiceTrayCanvas(props: ThreeDiceTrayProps) {
  return (
    <Suspense
      fallback={
        <div className="flex aspect-[16/9] w-full items-center justify-center rounded-2xl border border-amber-500/25 bg-zinc-950 text-xs text-zinc-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-amber-400" />
          Loading 3D Dice Tray...
        </div>
      }
    >
      <LazyThreeDiceTray {...props} />
    </Suspense>
  );
}
