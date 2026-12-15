import type { DaylightPhase, WorldWeather } from '../../types/rpg';

export interface AtmosphereVisualSpec {
  /** Base precipitation / atmospheric primitive. */
  effect: 'none' | 'rain' | 'storm' | 'snow' | 'fog' | 'heatwave';
  /** Hue-tinted stroke/fill color for precipitation, puddles & fog (auto-adapts to Acid Rain, Ashfall, Blood Moon, Mana Storm, etc.). */
  particleColor: string;
  /** Secondary puddle / glow accent color. */
  puddleColor: string;
  /** Subtle ambient daylight/night wash overlay. */
  ambientOverlayColor: string;
  ambientOverlayOpacity: number;
  /** Horizontal wind slant in SVG px (scales with weather.wind 0..100). */
  windSlant: number;
  /** Whether strong horizontal wind gusts should animate across the scene. */
  hasWindGusts: boolean;
  /** Whether periodic storm lightning flashes should trigger. */
  hasLightning: boolean;
  /** Human-readable atmosphere tag for subtle HUD display. */
  label: string;
}

/**
 * Pure, genre-agnostic resolver mapping live `WorldWeather` (including LLM-authored custom weathers
 * like "Acid Rain", "Ashfall", "Blood Moon", or "Mana Storm") + `DaylightPhase` into SVG color & motion tokens.
 */
export function resolveAtmosphereVisuals(
  weather: WorldWeather | undefined,
  daylight: DaylightPhase
): AtmosphereVisualSpec {
  const kind = weather?.kind ?? 'overcast';
  const customText = `${weather?.customId ?? ''} ${weather?.customLabel ?? ''}`.toLowerCase();
  const wind = Math.max(0, Math.min(100, weather?.wind ?? 15));
  const windSlant = Math.round((wind / 100) * 18);

  // 1. Time-of-day ambient wash
  const daylightWash: Record<DaylightPhase, { color: string; opacity: number }> = {
    dawn: { color: '#f59e0b', opacity: 0.12 },
    day: { color: '#ffffff', opacity: 0 },
    dusk: { color: '#c2410c', opacity: 0.16 },
    night: { color: '#020617', opacity: 0.34 },
  };
  let ambientOverlayColor = daylightWash[daylight].color;
  let ambientOverlayOpacity = daylightWash[daylight].opacity;

  // 2. Base weather primitive
  let effect: AtmosphereVisualSpec['effect'] =
    kind === 'storm'
      ? 'storm'
      : kind === 'rain'
        ? 'rain'
        : kind === 'snow'
          ? 'snow'
          : kind === 'fog'
            ? 'fog'
            : kind === 'heatwave'
              ? 'heatwave'
              : 'none';

  // Default colors by base weather
  let particleColor =
    effect === 'snow'
      ? '#e2e8f0'
      : effect === 'fog'
        ? '#cbd5e1'
        : effect === 'heatwave'
          ? '#fbbf24'
          : '#7dd3fc';
  let puddleColor = '#38bdf8';

  // 3. Automatic custom LLM weather hue tinting (single unified pipeline!)
  if (/(acid|toxic|corros|blight|plague|miasma|spore)/.test(customText)) {
    particleColor = '#4ade80';
    puddleColor = '#22c55e';
    ambientOverlayColor = '#14532d';
    ambientOverlayOpacity = Math.max(ambientOverlayOpacity, 0.16);
    if (effect === 'none') effect = customText.includes('rain') ? 'rain' : 'fog';
  } else if (/(ash|cinder|volcan|ember|soot|fallout)/.test(customText)) {
    particleColor = '#fb923c';
    puddleColor = '#f97316';
    ambientOverlayColor = '#431407';
    ambientOverlayOpacity = Math.max(ambientOverlayOpacity, 0.18);
    if (effect === 'none') effect = 'snow';
  } else if (/(blood|crimson|scarlet|eclipse)/.test(customText)) {
    particleColor = '#f43f5e';
    puddleColor = '#e11d48';
    ambientOverlayColor = '#4c0519';
    ambientOverlayOpacity = Math.max(ambientOverlayOpacity, 0.22);
    if (effect === 'none') effect = 'rain';
  } else if (/(mana|arcane|aether|ether|rad|ion|emp|plasma|nebula)/.test(customText)) {
    particleColor = '#a78bfa';
    puddleColor = '#22d3ee';
    ambientOverlayColor = '#2e1065';
    ambientOverlayOpacity = Math.max(ambientOverlayOpacity, 0.16);
    if (effect === 'none') effect = 'fog';
  }

  return {
    effect,
    particleColor,
    puddleColor,
    ambientOverlayColor,
    ambientOverlayOpacity,
    windSlant,
    hasWindGusts: wind >= 45 || effect === 'storm',
    hasLightning: effect === 'storm',
    label: weather?.customLabel || kind,
  };
}

// Deterministic lightweight particle coordinates (percentage-based so it scales to any viewBox)
const RAIN_DROPS = [
  { x: 0.06, y: 0.12, d: 0.0, s: 0.72 },
  { x: 0.14, y: 0.48, d: 0.35, s: 0.85 },
  { x: 0.21, y: 0.25, d: 0.15, s: 0.68 },
  { x: 0.29, y: 0.66, d: 0.55, s: 0.78 },
  { x: 0.36, y: 0.18, d: 0.22, s: 0.74 },
  { x: 0.44, y: 0.52, d: 0.48, s: 0.82 },
  { x: 0.52, y: 0.1, d: 0.12, s: 0.69 },
  { x: 0.6, y: 0.42, d: 0.62, s: 0.76 },
  { x: 0.68, y: 0.22, d: 0.28, s: 0.8 },
  { x: 0.76, y: 0.58, d: 0.41, s: 0.71 },
  { x: 0.84, y: 0.15, d: 0.08, s: 0.77 },
  { x: 0.92, y: 0.46, d: 0.52, s: 0.84 },
];

const PUDDLES = [
  { x: 0.18, y: 0.34, d: 0.0 },
  { x: 0.46, y: 0.72, d: 0.7 },
  { x: 0.72, y: 0.44, d: 1.3 },
  { x: 0.83, y: 0.78, d: 0.4 },
  { x: 0.31, y: 0.62, d: 1.1 },
];

const SNOW_FLAKES = [
  { x: 0.08, y: 0.15, d: 0.0, r: 2.1 },
  { x: 0.19, y: 0.45, d: 0.9, r: 1.7 },
  { x: 0.31, y: 0.25, d: 1.7, r: 2.3 },
  { x: 0.43, y: 0.65, d: 0.4, r: 1.8 },
  { x: 0.55, y: 0.18, d: 1.3, r: 2.2 },
  { x: 0.67, y: 0.52, d: 2.1, r: 1.6 },
  { x: 0.79, y: 0.28, d: 0.7, r: 2.4 },
  { x: 0.9, y: 0.6, d: 1.5, r: 1.9 },
];

/**
 * Pure animated SVG atmospheric overlay (rain streaks, puddle ripples, storm lightning,
 * drifting fog bands, swaying snow/ash, wind gusts, and time-of-day color wash).
 */
export function StageAtmosphereSvg({
  width,
  height,
  weather,
  daylight,
  isExposed,
}: {
  width: number;
  height: number;
  weather: WorldWeather | undefined;
  daylight: DaylightPhase;
  /** True on Overworld, outdoor rooms, covered open areas, or indoor rooms with a breached roof. */
  isExposed: boolean;
}) {
  const spec = resolveAtmosphereVisuals(weather, daylight);

  return (
    <g pointerEvents="none">
      <defs>
        <style>{`
          @keyframes cr-rain-fall {
            0% { transform: translate(0px, -28px); opacity: 0; }
            15% { opacity: 0.82; }
            85% { opacity: 0.75; }
            100% { transform: translate(${spec.windSlant}px, 90px); opacity: 0; }
          }
          @keyframes cr-puddle-ripple {
            0% { transform: scale(0.25); opacity: 0.85; }
            100% { transform: scale(1.65); opacity: 0; }
          }
          @keyframes cr-fog-drift {
            0%, 100% { transform: translateX(-18px); opacity: 0.16; }
            50% { transform: translateX(22px); opacity: 0.28; }
          }
          @keyframes cr-snow-drift {
            0% { transform: translate(0px, -20px); opacity: 0; }
            15% { opacity: 0.85; }
            85% { opacity: 0.8; }
            100% { transform: translate(${Math.max(8, spec.windSlant)}px, 84px); opacity: 0; }
          }
          @keyframes cr-wind-gust {
            0% { transform: translateX(-60px); opacity: 0; }
            25% { opacity: 0.35; }
            75% { opacity: 0.3; }
            100% { transform: translateX(140px); opacity: 0; }
          }
          @keyframes cr-lightning-flash {
            0%, 92%, 100% { opacity: 0; }
            93.5% { opacity: 0.32; }
            95% { opacity: 0.06; }
            96.5% { opacity: 0.26; }
          }
          .cr-rain { animation: cr-rain-fall 0.85s linear infinite; }
          .cr-puddle { animation: cr-puddle-ripple 1.8s ease-out infinite; transform-box: fill-box; transform-origin: center; }
          .cr-fog { animation: cr-fog-drift 7.5s ease-in-out infinite; }
          .cr-snow { animation: cr-snow-drift 3.4s linear infinite; }
          .cr-gust { animation: cr-wind-gust 2.4s ease-in-out infinite; }
          .cr-lightning { animation: cr-lightning-flash 7.2s linear infinite; }
        `}</style>
      </defs>

      {/* 1. Ambient Time-of-Day / Custom Weather Color Wash */}
      {spec.ambientOverlayOpacity > 0 && (
        <rect
          width={width}
          height={height}
          fill={spec.ambientOverlayColor}
          opacity={isExposed ? spec.ambientOverlayOpacity : spec.ambientOverlayOpacity * 0.45}
        />
      )}

      {/* 2. Precipitation, Puddles, Fog & Wind (Only rendered when exposed to the elements) */}
      {isExposed && (spec.effect === 'rain' || spec.effect === 'storm') && (
        <g>
          {/* Animated ground puddles & concentric ripples */}
          {PUDDLES.map((p, idx) => (
            <g key={`pud-${idx}`} transform={`translate(${p.x * width}, ${p.y * height})`}>
              <ellipse rx="11" ry="4.5" fill={spec.puddleColor} opacity="0.18" />
              <ellipse
                rx="9"
                ry="3.6"
                fill="none"
                stroke={spec.puddleColor}
                strokeWidth="1.2"
                className="cr-puddle"
                style={{ animationDelay: `${p.d}s` }}
              />
            </g>
          ))}
          {/* Slanted falling rain streaks */}
          {RAIN_DROPS.map((r, idx) => (
            <line
              key={`rain-${idx}`}
              x1={r.x * width}
              y1={r.y * height}
              x2={r.x * width + Math.max(2, spec.windSlant * 0.35)}
              y2={r.y * height + (spec.effect === 'storm' ? 18 : 13)}
              stroke={spec.particleColor}
              strokeWidth={spec.effect === 'storm' ? '1.5' : '1.15'}
              strokeLinecap="round"
              className="cr-rain"
              style={{ animationDelay: `${r.d}s`, animationDuration: `${r.s}s` }}
            />
          ))}
        </g>
      )}

      {isExposed && spec.effect === 'snow' && (
        <g>
          {SNOW_FLAKES.map((f, idx) => (
            <circle
              key={`snow-${idx}`}
              cx={f.x * width}
              cy={f.y * height}
              r={f.r}
              fill={spec.particleColor}
              className="cr-snow"
              style={{ animationDelay: `${f.d}s` }}
            />
          ))}
        </g>
      )}

      {isExposed && (spec.effect === 'fog' || spec.effect === 'heatwave') && (
        <g>
          {[0.22, 0.54, 0.8].map((row, idx) => (
            <rect
              key={`fog-${idx}`}
              x={-24}
              y={row * height - 18}
              width={width + 48}
              height={34}
              rx={17}
              fill={spec.particleColor}
              fillOpacity={0.18}
              className="cr-fog"
              style={{ animationDelay: `${idx * 1.9}s` }}
            />
          ))}
        </g>
      )}

      {isExposed && spec.hasWindGusts && (
        <g>
          {[0.28, 0.62].map((row, idx) => (
            <path
              key={`gust-${idx}`}
              d={`M ${width * 0.15} ${row * height} Q ${width * 0.32} ${row * height - 8}, ${width * 0.48} ${row * height}`}
              fill="none"
              stroke={spec.particleColor}
              strokeWidth="1.4"
              strokeLinecap="round"
              className="cr-gust"
              style={{ animationDelay: `${idx * 1.1}s` }}
            />
          ))}
        </g>
      )}

      {isExposed && spec.hasLightning && (
        <rect width={width} height={height} fill="#e0f2fe" className="cr-lightning" />
      )}
    </g>
  );
}
