/**
 * Shared SVG <defs> & lightweight CSS keyframe animations for all modular stage sprites.
 */
export function StageSpriteDefs() {
  return (
    <defs>
      <style>{`
        @keyframes cr-stage-bob {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-2.2px); }
        }
        @keyframes cr-stage-pulse {
          0%, 100% { opacity: 0.72; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.06); }
        }
        @keyframes cr-stage-flicker {
          0%, 100% { opacity: 0.92; }
          45% { opacity: 0.62; }
          70% { opacity: 1; }
        }
        @keyframes cr-stage-sway {
          0%, 100% { transform: rotate(-2deg); }
          50% { transform: rotate(2deg); }
        }
        @keyframes cr-noise-ring {
          0% { transform: scale(0.35); opacity: 0.9; }
          100% { transform: scale(3.2); opacity: 0; }
        }
        .cr-bob { animation: cr-stage-bob 1.9s ease-in-out infinite; }
        .cr-bob-fast { animation: cr-stage-bob 1.15s ease-in-out infinite; }
        .cr-pulse { animation: cr-stage-pulse 2.2s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
        .cr-flicker { animation: cr-stage-flicker 2.6s ease-in-out infinite; }
        .cr-sway { animation: cr-stage-sway 3.4s ease-in-out infinite; transform-box: fill-box; transform-origin: bottom center; }
        .cr-noise-ring { animation: cr-noise-ring 0.95s ease-out forwards; transform-box: fill-box; transform-origin: center; }
      `}</style>
      <radialGradient id="cr-player-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#fef3c7" stopOpacity="0.45" />
        <stop offset="100%" stopColor="#fef3c7" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="cr-danger-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.4" />
        <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}
