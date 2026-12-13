import { evaluateActiveMoodles } from '../services/sim/physiology';
import type { ActiveMoodle, CharacterProfile } from '../types/rpg';

interface MoodleStripProps {
  profile: CharacterProfile | null | undefined;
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
 * Displays live Project Zomboid 64px Moodles driven by the character's 17-part body,
 * physiology needs, temperature, wetness, and carry load.
 */
export function MoodleStrip({ profile, compact = false, onClickMoodle }: MoodleStripProps) {
  if (!profile) return null;

  const moodles = evaluateActiveMoodles({
    body: profile.body,
    needs: profile.needs,
    bodyTempC: profile.bodyTempC,
    gear: profile.gear,
    skills: profile.skills,
  });

  if (moodles.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {moodles.map((m) => {
        const ring =
          m.tone === 'danger' ? DANGER_RING[m.severity] : SEVERITY_RING[m.severity];
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onClickMoodle?.(m)}
            title={`${m.label} (Tier ${m.severity}/4)\n${m.effect}`}
            className={`group relative inline-flex items-center gap-1 rounded-full border transition hover:scale-105 ${
              compact ? 'h-6 px-1.5 py-0.5' : 'h-7 px-2 py-0.5'
            } ${ring}`}
          >
            <img
              src={m.iconPath}
              alt={m.label}
              className={compact ? 'h-4 w-4 shrink-0 object-contain' : 'h-5 w-5 shrink-0 object-contain'}
              draggable={false}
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
