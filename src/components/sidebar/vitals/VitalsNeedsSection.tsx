import { computeNutrientAndMoraleModifiers } from '../../../services/sim/primitives';
import { useRpgStore } from '../../../store/useRpgStore';
import type { CharacterProfile, PhysiologyNeeds } from '../../../types/rpg';
import { StomachMetabolismWidget } from '../../SurvivalPerceptionHud';

interface VitalsNeedsSectionProps {
  actor: CharacterProfile;
  needs: PhysiologyNeeds;
  isMyActor: boolean;
  isDeceased: boolean;
  showHunger: boolean;
  showThirst: boolean;
  showFatigue: boolean;
  showBoredom: boolean;
}

/**
 * Decoupled Stomach, Nutrients, Tiredness (with dynamic Sleep/Wake Up toggle) & Boredom section.
 * Rendered strictly on the primary Vitals/Wounds view so it never bleeds into Temp °C, Insulation, or Wetness!
 */
export function VitalsNeedsSection({
  actor,
  needs,
  isMyActor,
  isDeceased,
  showHunger,
  showThirst,
  showFatigue,
  showBoredom,
}: VitalsNeedsSectionProps) {
  const toggleSleepAction = useRpgStore((s) => s.toggleSleepAction);
  const isSleeping = Boolean(actor.isSleeping);
  const nutMods = computeNutrientAndMoraleModifiers(needs);

  return (
    <div className="space-y-2.5">
      {(showHunger || showThirst) && (
        <StomachMetabolismWidget
          actor={actor}
          enabled={true}
          showHydration={showThirst}
        />
      )}

      {(showFatigue || showBoredom) && (
        <div className="grid grid-cols-2 gap-2 text-[10px]">
          {showFatigue && (
            <div
              className="space-y-0.5"
              title="Circadian sleep debt — cleared dynamically while Sleeping (high tiredness caps max Stamina)"
            >
              <div className="flex items-center justify-between text-zinc-400">
                <span>😴 Tiredness</span>
                <span className="font-mono text-zinc-300">{Math.round(needs.fatigue)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-full ${needs.fatigue >= 70 ? 'bg-rose-500' : 'bg-violet-400'}`}
                  style={{ width: `${Math.max(3, Math.round(needs.fatigue))}%` }}
                />
              </div>
              {isMyActor && !isDeceased && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => toggleSleepAction()}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[9px] font-semibold transition ${
                      isSleeping
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                        : 'border-violet-500/45 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25'
                    }`}
                  >
                    {isSleeping ? '☀️ Wake Up' : '🌙 Sleep'}
                  </button>
                </div>
              )}
            </div>
          )}

          {showBoredom && (
            <div className="space-y-0.5">
              <div className="flex justify-between text-zinc-400">
                <span>Boredom</span>
                <span className="font-mono text-zinc-300">{Math.round(needs.boredom)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-full ${needs.boredom >= 75 ? 'bg-rose-500' : 'bg-zinc-400'}`}
                  style={{ width: `${Math.max(3, Math.round(needs.boredom))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {nutMods.activeEffects.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {nutMods.activeEffects.map((eff) => (
            <span
              key={eff}
              className="rounded border border-zinc-700/80 bg-zinc-900/90 px-1.5 py-0.5 text-[9px] text-zinc-300"
            >
              {eff}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
