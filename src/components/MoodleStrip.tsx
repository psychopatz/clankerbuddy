import { evaluateActiveMoodles } from '../services/sim/physiology';
import type { ActiveMoodle, CharacterProfile, WorldSchema } from '../types/rpg';
import { SchemaIcon } from './SchemaIcon';

interface MoodleStripProps {
  profile: CharacterProfile | null | undefined;
  schema?: WorldSchema | null;
  compact?: boolean;
  onClickMoodle?: (moodle: ActiveMoodle) => void;
}

const SEVERITY_RING: Record<1 | 2 | 3 | 4, string> = {
  1: 'border-sky-400/60 bg-sky-950/75',
  2: 'border-amber-400/75 bg-amber-950/80',
  3: 'border-orange-500/85 bg-orange-950/85',
  4: 'border-rose-500 bg-rose-950/90 animate-pulse',
};

const DANGER_RING: Record<1 | 2 | 3 | 4, string> = {
  1: 'border-amber-400/70 bg-amber-950/80',
  2: 'border-orange-500/80 bg-orange-950/85',
  3: 'border-rose-500/90 bg-rose-950/90',
  4: 'border-rose-400 bg-rose-950 animate-pulse',
};

/**
 * Displays live Project Zomboid 64px Moodles + WorldSchema custom meter thresholds
 * and emoji/SVG moodle overrides.
 */
export function MoodleStrip({ profile, schema, compact = false, onClickMoodle }: MoodleStripProps) {
  if (!profile) return null;

  const moodles = evaluateActiveMoodles({
    body: profile.body,
    needs: profile.needs,
    bodyTempC: profile.bodyTempC,
    gear: profile.gear,
    skills: profile.skills,
    customMeters: profile.customMeters,
    schema,
  });

  if (moodles.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {moodles.map((m) => {
        const ring = m.accentHex
          ? 'bg-zinc-950/85'
          : m.tone === 'danger'
            ? DANGER_RING[m.severity]
            : SEVERITY_RING[m.severity];
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onClickMoodle?.(m)}
            title={`${m.label} (Tier ${m.severity}/4)\n${m.effect}`}
            style={
              m.accentHex
                ? { borderColor: `${m.accentHex}99`, backgroundColor: `${m.accentHex}22` }
                : undefined
            }
            className={`group relative inline-flex items-center gap-1 rounded-full border transition hover:scale-105 ${
              compact ? 'h-6 px-1.5 py-0.5' : 'h-7 px-2 py-0.5'
            } ${ring}`}
          >
            <SchemaIcon
              icon={m.icon}
              fallbackPath={m.iconPath}
              alt={m.label}
              sizePx={compact ? 15 : 18}
            />
            <span
              className={`font-medium leading-none ${
                compact ? 'text-[10px]' : 'text-[11px]'
              } text-zinc-100`}
            >
              {m.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
