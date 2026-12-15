import type {
  CampaignMapNode,
  CharacterProfile,
  MechanicalDelta,
  RollBand,
  WorldConfig,
} from '../../types/rpg';
import { formatWorldClock, getDaylightPhase } from './clock';
import { ensurePhysiologyNeeds } from './physiology';
import { inferNodeShelter } from './worldGraph';
import {
  adjustCharacterMeter,
  ensureCharacterMeters,
  getActiveMeterThreshold,
  resolveActiveWeatherDef,
} from './worldSchema';

export interface WorldTransitionToast {
  variant: 'info' | 'warning' | 'error' | 'success';
  title: string;
  description: string;
  durationMs?: number;
}

/**
 * Centralized World Transition Toast Hook Dispatcher (capped to 3 non-spammy cues per transition):
 * Diffs Weather shifts, Daylight phase / New Day rollovers, Enemy Encounter start, and Stat Module threshold crossings.
 */
export function collectWorldTransitionToasts(params: {
  prevWorld: WorldConfig | null | undefined;
  nextWorld: WorldConfig;
  prevActor?: CharacterProfile | null;
  nextActor?: CharacterProfile | null;
}): WorldTransitionToast[] {
  const { prevWorld, nextWorld, prevActor, nextActor } = params;
  const toasts: WorldTransitionToast[] = [];

  // 1. Weather Shift Hook
  const prevW = prevWorld?.weather;
  const nextW = nextWorld.weather;
  if (
    prevW &&
    nextW &&
    (prevW.kind !== nextW.kind || (prevW.customId || '') !== (nextW.customId || ''))
  ) {
    const label = nextW.customLabel || nextW.kind.charAt(0).toUpperCase() + nextW.kind.slice(1);
    toasts.push({
      variant: nextW.kind === 'storm' ? 'warning' : 'info',
      title: `Weather Shifted: ${label}`,
      description: `${Math.round(nextW.ambientTempC)}°C outdoors · Wind ${Math.round(nextW.wind)}%`,
      durationMs: 4000,
    });
  }

  // 2. Time-of-Day Phase Transition & New Day Hook
  if (prevWorld?.clock && nextWorld.clock) {
    const prevPhase = getDaylightPhase(prevWorld.clock);
    const nextPhase = getDaylightPhase(nextWorld.clock);
    if (nextWorld.clock.day > prevWorld.clock.day) {
      toasts.push({
        variant: 'info',
        title: `Day ${nextWorld.clock.day} Begins`,
        description: `${formatWorldClock(nextWorld.clock)} — A new day dawns across the sector.`,
        durationMs: 4200,
      });
    } else if (prevPhase !== nextPhase) {
      const phaseLabels: Record<string, string> = {
        dawn: 'Dawn Breaks — First light creeps across the horizon.',
        day: 'Full Daylight — Outdoor visibility is clear.',
        dusk: 'Dusk Falls — Shadows lengthen as temperatures dip.',
        night: 'Nightfall — Unlit rooms and outdoor paths are now pitch dark.',
      };
      toasts.push({
        variant: nextPhase === 'night' ? 'warning' : 'info',
        title: `${nextPhase.charAt(0).toUpperCase() + nextPhase.slice(1)} · ${formatWorldClock(nextWorld.clock)}`,
        description: phaseLabels[nextPhase] || 'Time of day shifted.',
        durationMs: 4000,
      });
    }
  }

  // 3. Enemy Encounter / Combat Entry Hook
  if (!prevWorld?.combat?.active && nextWorld.combat?.active) {
    const node = nextWorld.campaignMap?.nodes.find((n) => n.id === nextWorld.combat?.nodeId);
    const enemyNames = (node?.enemies ?? [])
      .filter((e) => !e.defeated && e.vitality > 0)
      .map((e) => e.name)
      .join(', ');
    toasts.push({
      variant: 'error',
      title: 'Encounter! Battle Started',
      description: enemyNames
        ? `${enemyNames} engaged at ${node?.title || nextWorld.location}!`
        : 'Hostiles engaged — tactical combat active!',
      durationMs: 4400,
    });
  }

  // 4. Custom Stat Module Threshold Crossing Hook
  if (prevActor && nextActor && nextWorld.schema && nextWorld.schema.meters.length > 0) {
    const prevMeters = ensureCharacterMeters(prevActor.customMeters, nextWorld.schema);
    const nextMeters = ensureCharacterMeters(nextActor.customMeters, nextWorld.schema);
    for (const def of nextWorld.schema.meters) {
      const prevTh = getActiveMeterThreshold(def, prevMeters[def.id]);
      const nextTh = getActiveMeterThreshold(def, nextMeters[def.id]);
      if (nextTh && nextTh.label !== prevTh?.label) {
        toasts.push({
          variant: (nextTh.rollMod ?? 0) < 0 ? 'warning' : 'info',
          title: `${def.label}: ${nextTh.label}`,
          description: `${Math.round(nextMeters[def.id])}/${def.max}${
            nextTh.rollMod ? ` (${nextTh.rollMod > 0 ? '+' : ''}${nextTh.rollMod} roll mod)` : ''
          }`,
          durationMs: 4200,
        });
      }
    }
  }

  return toasts.slice(0, 3);
}

export interface MicroEventResult {
  triggered: boolean;
  actor: CharacterProfile;
  delta?: MechanicalDelta;
  toast?: WorldTransitionToast;
}

/**
 * Deterministic, Shelter-Aware World Event Director:
 * Fires grounded stat-affecting environmental events ONLY against enabled modules
 * (never triggers outdoor squalls indoors, never invents fake stats) so players feel
 * their World Mold modules come alive during gameplay!
 */
export function evaluateWorldMicroEvent(params: {
  world: WorldConfig;
  actor: CharacterProfile;
  node: CampaignMapNode | null;
  rollBand?: RollBand;
  turnsInRoom: number;
}): MicroEventResult {
  const { world, actor, node, rollBand, turnsInRoom } = params;
  const schema = world.schema;
  const gmStyle = schema?.gmPersona?.style ?? 'balanced';
  const shelter = node ? inferNodeShelter(node) : 'indoor_sealed';
  const isExposedWeather = shelter === 'outdoor' || (shelter === 'covered_open' && world.weather?.kind === 'storm');

  // RimWorld-style Storyteller pacing:
  // - 'merciful' (Hearthkeeper): longer breathers (requires miss or >= 3 turns), softer penalties
  // - 'brutal' (Iron Warden): shorter breathers (triggers even on turn 1 indoors), sharper penalties
  // - 'chaotic' (Chaos Gremlin): unpredictable variance (can trigger on any turn or grant surprise windfall!)
  // - 'balanced' (Chronicler): classic steady escalation
  const minTurns = gmStyle === 'merciful' ? 3 : gmStyle === 'brutal' ? 2 : 2;
  const turnsSinceLast = world.turnsSinceLastEvent ?? minTurns;
  const cooldownReady = rollBand === 'miss' || turnsSinceLast >= minTurns;
  const shouldTrigger =
    cooldownReady &&
    (rollBand === 'miss' ||
      turnsInRoom >= minTurns ||
      (isExposedWeather && turnsInRoom >= 1) ||
      (gmStyle === 'chaotic' && turnsSinceLast >= 2 && Math.random() < 0.38));
  if (!shouldTrigger) {
    return { triggered: false, actor };
  }

  // 1. Custom Stat Module Environmental Event (skip dormant hiddenUntilTriggered bars!)
  const activeMeters = (schema?.meters ?? []).filter(
    (m) => !m.hiddenUntilTriggered || (actor.customMeters?.[m.id] ?? m.initial) !== m.initial
  );
  if (schema && activeMeters.length > 0) {
    const customWeather = resolveActiveWeatherDef(world.weather, schema);
    const weatherEffect = isExposedWeather ? customWeather?.meterEffects?.[0] : undefined;
    const targetDef = weatherEffect
      ? activeMeters.find((m) => m.id === weatherEffect.meterId)
      : activeMeters.find((m) => m.driftPerHour < 0) ?? activeMeters[0];

    if (targetDef) {
      const severityScale = gmStyle === 'brutal' ? 1.35 : gmStyle === 'merciful' ? 0.65 : 1;
      const baseMag = Math.max(3, Math.round((rollBand === 'miss' ? 10 : 6) * severityScale));
      const stepDelta = targetDef.polarity === 'higher_good' ? -baseMag : baseMag;
      const res = adjustCharacterMeter({
        meters: ensureCharacterMeters(actor.customMeters, schema),
        schema,
        meterId: targetDef.id,
        delta: stepDelta,
      });
      const nextVal = Math.round(res.meters[targetDef.id] ?? targetDef.initial);
      const causeLabel = isExposedWeather
        ? `${customWeather?.label || world.weather?.kind || 'Harsh weather'} pressure`
        : node?.windowsBroken
          ? 'Draft through broken windows'
          : rollBand === 'miss'
            ? 'Setback strain'
            : `Lingering in ${node?.title || world.location}`;
      const summary = `${targetDef.label} ${stepDelta > 0 ? '+' : ''}${stepDelta} (${nextVal}/${targetDef.max}) — ${causeLabel}`;
      return {
        triggered: true,
        actor: { ...actor, customMeters: res.meters },
        delta: {
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary,
        },
        toast: {
          variant: 'warning',
          title: `World Event · ${targetDef.label}`,
          description: summary,
          durationMs: 4000,
        },
      };
    }
  }

  // 2. High-Noise Acoustic Stress Event (grounded in room noiseLevel >= 50%)
  if (node && (node.noiseLevel ?? 0) >= 50) {
    const needs = ensurePhysiologyNeeds(actor.needs);
    const nextStress = Math.min(100, Math.round(needs.stress + 10));
    const summary = `Echoing noise (${node.noiseLevel}%) spikes Stress +10 (${nextStress}/100)`;
    return {
      triggered: true,
      actor: { ...actor, needs: { ...needs, stress: nextStress } },
      delta: {
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary,
      },
      toast: {
        variant: 'warning',
        title: 'Acoustic Tension',
        description: summary,
        durationMs: 3600,
      },
    };
  }

  return { triggered: false, actor };
}
