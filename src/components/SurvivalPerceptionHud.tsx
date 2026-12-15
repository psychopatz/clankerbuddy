import type {
  CampaignMapNode,
  CharacterProfile,
  WorldConfig,
} from '../types/rpg';
import { ensureMetabolismState } from '../services/sim/metabolism';
import { resolvePlayerEffectiveShelter } from '../services/sim/worldGraph';

interface ShelterPerceptionBadgeProps {
  node: CampaignMapNode;
  world: WorldConfig;
  player?: CharacterProfile;
}

/**
 * DinoSystem-inspired animated looping Shelter Perception SVG & Environment Bar.
 * Uses the canonical `resolvePlayerEffectiveShelter` so Overworld walking ALWAYS shows Outdoor exposure!
 */
export function ShelterPerceptionBadge({ node, world, player }: ShelterPerceptionBadgeProps) {
  const eff = resolvePlayerEffectiveShelter(world, player, node);
  const shelter = eff.shelter;
  const roofIntact = eff.roofIntact;
  const drafty = eff.windowsBroken || !roofIntact;
  const weatherKind = world.weather?.kind ?? 'overcast';
  const tempC = Math.round(world.weather?.ambientTempC ?? 17);
  const isWetWeather = weatherKind === 'rain' || weatherKind === 'storm';

  const status =
    shelter === 'underground_cave'
      ? {
          label: 'Underground Cave',
          sub: 'Dry & windproof · Cool & dark',
          tone: 'border-indigo-500/40 bg-indigo-950/30 text-indigo-200',
          mode: 'sealed' as const,
        }
      : shelter === 'camp_shelter'
        ? {
            label: 'Campfire Shelter',
            sub: isWetWeather ? 'Warm fire · Partial rain cover' : 'Warm hearth · Open camp',
            tone: 'border-amber-500/40 bg-amber-950/30 text-amber-200',
            mode: 'partial' as const,
          }
        : shelter === 'indoor_sealed' && !drafty
          ? {
              label: eff.heatSource ? 'Sheltered & Warm' : 'Fully Sheltered',
              sub: isWetWeather ? 'Dry — rain blocked outside' : 'Intact roof & walls',
              tone: 'border-emerald-500/35 bg-emerald-950/25 text-emerald-200',
              mode: 'sealed' as const,
            }
          : shelter === 'outdoor'
            ? {
                label: eff.isOverworld ? 'Overworld · Exposed' : 'Exposed Outdoors',
                sub: isWetWeather ? 'Direct rain & wind exposure' : 'Open sky',
                tone: 'border-rose-500/35 bg-rose-950/25 text-rose-200',
                mode: 'exposed' as const,
              }
            : {
                label: !roofIntact ? 'Leaking Roof' : eff.windowsBroken ? 'Drafty Shelter' : 'Covered Canopy',
                sub: !roofIntact ? 'Rain drips through breach' : 'Overhead cover, open drafts',
                tone: 'border-amber-500/35 bg-amber-950/25 text-amber-200',
                mode: 'partial' as const,
              };

  return (
    <div className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-[11px] ${status.tone}`}>
      <div className="flex items-center gap-2.5">
        {/* Animated Looping Shelter Perception SVG */}
        <svg
          viewBox="0 0 40 40"
          className="h-9 w-9 shrink-0"
          aria-label={status.label}
        >
          {status.mode === 'sealed' && (
            <>
              {/* Solid protective roof & shield glow */}
              <path
                d="M6 20 L20 9 L34 20"
                fill="none"
                stroke="#34d399"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect
                x="11"
                y="20"
                width="18"
                height="13"
                rx="2"
                fill="#064e3b"
                stroke="#34d399"
                strokeWidth="1.6"
              />
              {/* Warm hearth pulse inside if heated */}
              <circle cx="20" cy="26.5" r="3.2" fill={node.heatSource ? '#fbbf24' : '#34d399'}>
                <animate attributeName="opacity" values="0.65;1;0.65" dur="2.2s" repeatCount="indefinite" />
                <animate attributeName="r" values="2.8;3.6;2.8" dur="2.2s" repeatCount="indefinite" />
              </circle>
              {/* Animated weather droplets glancing off the roof */}
              {isWetWeather && (
                <>
                  <line x1="9" y1="3" x2="7" y2="8" stroke="#38bdf8" strokeWidth="1.5" strokeLinecap="round">
                    <animate attributeName="y1" values="2;12;2" dur="1.1s" repeatCount="indefinite" />
                    <animate attributeName="y2" values="7;16;7" dur="1.1s" repeatCount="indefinite" />
                    <animate attributeName="opacity" values="0;1;0" dur="1.1s" repeatCount="indefinite" />
                  </line>
                  <line x1="31" y1="4" x2="29" y2="9" stroke="#38bdf8" strokeWidth="1.5" strokeLinecap="round">
                    <animate attributeName="y1" values="3;13;3" dur="1.3s" repeatCount="indefinite" />
                    <animate attributeName="y2" values="8;17;8" dur="1.3s" repeatCount="indefinite" />
                    <animate attributeName="opacity" values="0;1;0" dur="1.3s" repeatCount="indefinite" />
                  </line>
                </>
              )}
            </>
          )}

          {status.mode === 'partial' && (
            <>
              {/* Canopy / breached roof */}
              <path
                d="M6 18 L20 9 L34 18"
                fill="none"
                stroke="#fbbf24"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeDasharray={!roofIntact ? '5 3' : undefined}
              />
              <line x1="11" y1="18" x2="11" y2="33" stroke="#d97706" strokeWidth="1.6" />
              <line x1="29" y1="18" x2="29" y2="33" stroke="#d97706" strokeWidth="1.6" />
              {/* Animated draft streak or roof drip */}
              {!roofIntact ? (
                <circle cx="20" cy="18" r="2" fill="#38bdf8">
                  <animate attributeName="cy" values="16;31;16" dur="1.4s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="1;0.2;1" dur="1.4s" repeatCount="indefinite" />
                </circle>
              ) : (
                <path d="M12 25 Q20 22 28 25" fill="none" stroke="#93c5fd" strokeWidth="1.6" strokeLinecap="round">
                  <animateTransform
                    attributeName="transform"
                    type="translate"
                    values="-3 0;3 0;-3 0"
                    dur="1.8s"
                    repeatCount="indefinite"
                  />
                </path>
              )}
            </>
          )}

          {status.mode === 'exposed' && (
            <>
              {/* Open sky weather icon */}
              {isWetWeather ? (
                <>
                  <path
                    d="M11 18 A6 6 0 0 1 22 14 A5 5 0 0 1 30 18 Z"
                    fill="#475569"
                    stroke="#94a3b8"
                    strokeWidth="1.4"
                  />
                  {[13, 20, 27].map((x, i) => (
                    <line
                      key={x}
                      x1={x}
                      y1="21"
                      x2={x - 2}
                      y2="28"
                      stroke="#38bdf8"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    >
                      <animate
                        attributeName="y1"
                        values="20;30;20"
                        dur={`${0.9 + i * 0.2}s`}
                        repeatCount="indefinite"
                      />
                      <animate
                        attributeName="y2"
                        values="26;36;26"
                        dur={`${0.9 + i * 0.2}s`}
                        repeatCount="indefinite"
                      />
                      <animate
                        attributeName="opacity"
                        values="0.2;1;0.2"
                        dur={`${0.9 + i * 0.2}s`}
                        repeatCount="indefinite"
                      />
                    </line>
                  ))}
                </>
              ) : (
                <>
                  <circle cx="20" cy="19" r="6" fill="#fbbf24">
                    <animate attributeName="r" values="5.4;6.4;5.4" dur="2.4s" repeatCount="indefinite" />
                  </circle>
                  <circle cx="20" cy="19" r="10" fill="none" stroke="#fbbf24" strokeWidth="1.2" strokeDasharray="3 4">
                    <animateTransform
                      attributeName="transform"
                      type="rotate"
                      from="0 20 19"
                      to="360 20 19"
                      dur="12s"
                      repeatCount="indefinite"
                    />
                  </circle>
                </>
              )}
            </>
          )}
        </svg>

        <div>
          <div className="font-semibold leading-tight">{status.label}</div>
          <div className="text-[10px] opacity-80">{status.sub}</div>
        </div>
      </div>

      <div className="text-right font-mono text-[10px]">
        <div className="font-bold">{tempC}°C</div>
        <div className="text-[9px] capitalize opacity-75">{world.weather?.customLabel || weatherKind}</div>
      </div>
    </div>
  );
}

interface StomachMetabolismWidgetProps {
  actor: CharacterProfile;
  enabled: boolean;
  showHydration?: boolean;
}

/**
 * Unified DinoSystem-inspired animated Stomach, Hydration & Macronutrient HUD widget.
 * Replaces the legacy Hunger & Thirst bars whenever `coreNeeds.hunger || coreNeeds.thirst` is enabled.
 */
export function StomachMetabolismWidget({
  actor,
  enabled,
  showHydration = true,
}: StomachMetabolismWidgetProps) {
  if (!enabled) return null;
  const m = ensureMetabolismState(actor.needs?.metabolism);
  const fillPct = Math.round(m.stomachFill);
  const hydrationPct = Math.max(0, Math.min(100, Math.round(100 - (actor.needs?.thirst ?? 10))));
  const isNauseous = m.nausea >= 45;
  const fillY = 58 - Math.round((fillPct / 100) * 38);

  const macroRows = [
    ...(showHydration
      ? [{ label: 'Hydration', value: hydrationPct, color: 'bg-sky-400', warn: hydrationPct < 25 }]
      : []),
    { label: 'Calories', value: Math.round(m.calories), color: 'bg-amber-400', warn: m.calories < 22 },
    { label: 'Protein', value: Math.round(m.protein), color: 'bg-rose-400', warn: m.protein < 22 },
    { label: 'Vitamin C', value: Math.round(m.vitaminC), color: 'bg-emerald-400', warn: m.vitaminC < 18 },
  ];

  return (
    <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold text-zinc-200">Stomach &amp; Nutrients</span>
        <span className={`font-mono text-[10px] ${isNauseous ? 'text-lime-400 font-bold' : 'text-zinc-400'}`}>
          {isNauseous ? `🤢 Nausea ${Math.round(m.nausea)}%` : `Fill ${fillPct}%`}
        </span>
      </div>

      <div className="flex items-center gap-3">
        {/* Animated Looping DinoSystem-style Stomach SVG */}
        <svg
          viewBox="0 0 64 68"
          className="h-16 w-16 shrink-0"
          aria-label={`Stomach ${fillPct}% full`}
        >
          <defs>
            <clipPath id={`stomach-clip-${actor.accountId}`}>
              <path d="M26 8 C26 16 14 20 14 35 C14 50 26 58 40 56 C52 54 55 40 50 30 C46 22 36 22 34 15 L34 8 Z" />
            </clipPath>
          </defs>

          {/* Outer stomach organ silhouette */}
          <path
            d="M26 8 C26 16 14 20 14 35 C14 50 26 58 40 56 C52 54 55 40 50 30 C46 22 36 22 34 15 L34 8 Z"
            fill={isNauseous ? '#1a2e05' : '#271a1f'}
            stroke={isNauseous ? '#84cc16' : '#f472b6'}
            strokeWidth="2.4"
          >
            {isNauseous && (
              <animateTransform
                attributeName="transform"
                type="scale"
                values="1 1;1.04 0.96;1 1"
                dur="0.9s"
                repeatCount="indefinite"
                additive="sum"
              />
            )}
          </path>

          {/* Animated sloshing nutrient liquid inside stomach */}
          <g clipPath={`url(#stomach-clip-${actor.accountId})`}>
            <rect
              x="8"
              y={fillY}
              width="52"
              height="48"
              fill={isNauseous ? '#65a30d' : '#ea580c'}
              opacity="0.88"
            >
              <animate
                attributeName="y"
                values={`${fillY};${Math.max(16, fillY - 2)};${fillY}`}
                dur="2.4s"
                repeatCount="indefinite"
              />
            </rect>
            {/* Lighter surface wave highlight */}
            <ellipse
              cx="32"
              cy={fillY}
              rx="22"
              ry="3"
              fill={isNauseous ? '#bef264' : '#fdba74'}
              opacity="0.7"
            >
              <animate
                attributeName="cy"
                values={`${fillY};${Math.max(16, fillY - 2)};${fillY}`}
                dur="2.4s"
                repeatCount="indefinite"
              />
            </ellipse>
          </g>

          {/* Percentage readout */}
          <text
            x="33"
            y="40"
            textAnchor="middle"
            fontSize="11"
            fontWeight="700"
            fill="#ffffff"
            style={{ textShadow: '0 1px 3px rgba(0,0,0,0.8)' }}
          >
            {fillPct}%
          </text>
        </svg>

        {/* Macronutrient Bars (Calories, Protein, Vitamin C) */}
        <div className="flex-1 space-y-1.5 text-[10px]">
          {macroRows.map((row) => (
            <div key={row.label} className="space-y-0.5">
              <div className="flex items-center justify-between">
                <span className={row.warn ? 'font-semibold text-rose-300' : 'text-zinc-300'}>
                  {row.label}
                  {row.warn ? ' (!)' : ''}
                </span>
                <span className="font-mono text-zinc-400">{row.value}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div className={`h-full ${row.color}`} style={{ width: `${row.value}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
