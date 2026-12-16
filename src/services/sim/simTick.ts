import type {
  CharacterProfile,
  WorldConfig,
} from '../../types/rpg';
import {
  advanceWorldClock,
  createInitialClock,
  deriveWeatherSeed,
  getDaylightPhase,
} from './clock';
import {
  processRecurringBills,
  tickNpcSchedules,
} from './ecosystem';
import {
  collectWorldTransitionToasts,
  type WorldTransitionToast,
} from './eventDirector';
import { ensureBodyState, tickBodyOverMinutes } from './body';
import { evaluateWorldRules } from './rules';
import { tickMetabolismOverMinutes } from './metabolism';
import { tickCustomStatusesOverMinutes } from './customStatuses';
import { computeNutrientAndMoraleModifiers, getActorStaminaState } from './primitives';
import {
  deriveCharacterCondition,
  ensurePhysiologyNeeds,
  evaluateSleepEligibility,
  tickPhysiologyOverMinutes,
} from './physiology';
import { coolNpcMoodsOverMinutes } from './socialFeelings';
import { evaluateWorldEventArcs } from './worldEvents';
import { getStationsNearPlayer, tickWorldStations } from './worldStations';
import {
  getActiveFacilityCatalog,
  resolveBarricadeSiege,
  tickSafehousesOverMinutes,
} from './safehouse';
import {
  regenWorldGraphOverMinutes,
  resolvePlayerEffectiveShelter,
  tickCorpsesOverMinutes,
  tickEnemyPursuitOverMinutes,
  type EnemyPursuitEvent,
} from './worldGraph';

export interface AdvanceSimulationTimeInput {
  world: WorldConfig;
  participants: Record<string, CharacterProfile>;
  minutes: number;
  rng?: () => number;
  /** Skip enemy pursuit movement (e.g. during an active in-room combat exchange). */
  skipPursuit?: boolean;
}

export interface AdvanceSimulationTimeResult {
  world: WorldConfig;
  participants: Record<string, CharacterProfile>;
  pursuitEvents: EnemyPursuitEvent[];
  npcMovedSummaries: string[];
  worldCues: string[];
  toasts: WorldTransitionToast[];
  interruptedByAmbush: boolean;
}

function appendUniqueCues(existing: string[] | undefined, additions: string[], cap = 3): string[] {
  const out = [...(existing ?? [])];
  for (const raw of additions) {
    const clean = raw.trim();
    if (!clean) continue;
    if (!out.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      out.push(clean);
    }
  }
  return out.slice(-cap);
}

function detectVitalThresholdCrossings(params: {
  actorName: string;
  prevNeeds: ReturnType<typeof ensurePhysiologyNeeds>;
  nextNeeds: ReturnType<typeof ensurePhysiologyNeeds>;
  prevTemp: number;
  nextTemp: number;
  prevHp: number;
  nextHp: number;
  coreNeeds?: { hunger?: boolean; thirst?: boolean; fatigue?: boolean; boredom?: boolean };
}): WorldTransitionToast[] {
  const { actorName, prevNeeds, nextNeeds, prevTemp, nextTemp, prevHp, nextHp, coreNeeds } = params;
  const out: WorldTransitionToast[] = [];
  const prefix = actorName ? `${actorName} · ` : '';

  // Hydration (Thirst)
  if (coreNeeds?.thirst !== false) {
    if (prevNeeds.thirst < 85 && nextNeeds.thirst >= 85) {
      out.push({
        variant: 'warning',
        title: `${prefix}Severely Dehydrated`,
        description: 'Hydration critical — Stamina capped at 55% & HP draining. Drink water soon!',
        durationMs: 4800,
      });
    } else if (prevNeeds.thirst < 55 && nextNeeds.thirst >= 55) {
      out.push({
        variant: 'info',
        title: `${prefix}Getting Thirsty`,
        description: 'Hydration is dropping below half — look for water.',
        durationMs: 3600,
      });
    }
  }

  // Calories (Hunger)
  if (coreNeeds?.hunger !== false) {
    if (prevNeeds.hunger < 85 && nextNeeds.hunger >= 85) {
      out.push({
        variant: 'warning',
        title: `${prefix}Starving`,
        description: 'Calories critical — Stamina recovery halved & HP draining. Eat food soon!',
        durationMs: 4800,
      });
    } else if (prevNeeds.hunger < 55 && nextNeeds.hunger >= 55) {
      out.push({
        variant: 'info',
        title: `${prefix}Getting Hungry`,
        description: 'Calories are getting low — eat something when you can.',
        durationMs: 3600,
      });
    }
  }

  // Tiredness (Sleep Debt)
  if (coreNeeds?.fatigue !== false) {
    if (prevNeeds.fatigue < 90 && nextNeeds.fatigue >= 90) {
      out.push({
        variant: 'warning',
        title: `${prefix}Exhausted`,
        description: 'Tiredness critical — Stamina capped at 50%. Find indoor shelter to sleep.',
        durationMs: 4600,
      });
    } else if (prevNeeds.fatigue < 70 && nextNeeds.fatigue >= 70) {
      out.push({
        variant: 'info',
        title: `${prefix}Drowsy`,
        description: 'Tiredness is rising — Stamina capped at 75%. Plan to sleep soon.',
        durationMs: 3600,
      });
    }
  }

  // Body Temperature (Hypothermia / Overheating)
  if (prevTemp > 35.0 && nextTemp <= 35.0) {
    out.push({
      variant: 'warning',
      title: `${prefix}Hypothermia!`,
      description: `Core temp dropped to ${nextTemp.toFixed(1)}°C — losing HP & Stamina capped at 50%. Warm up indoors!`,
      durationMs: 5000,
    });
  } else if (prevTemp > 35.8 && nextTemp <= 35.8) {
    out.push({
      variant: 'info',
      title: `${prefix}Chilled (${nextTemp.toFixed(1)}°C)`,
      description: 'Body temperature is dropping — get indoors, dry off, or wear warmer gear.',
      durationMs: 3800,
    });
  } else if (prevTemp < 38.6 && nextTemp >= 38.6) {
    out.push({
      variant: 'warning',
      title: `${prefix}Overheating (${nextTemp.toFixed(1)}°C)`,
      description: 'Core temp spiking — cool down, hydrate, or remove heavy layers.',
      durationMs: 4400,
    });
  }

  // Wetness
  if (prevNeeds.wetness < 70 && nextNeeds.wetness >= 70) {
    out.push({
      variant: 'info',
      title: `${prefix}Soaked`,
      description: 'Wet clothes are collapsing insulation — dry off indoors or near heat.',
      durationMs: 3800,
    });
  }

  // Boredom
  if (coreNeeds?.boredom !== false && prevNeeds.boredom < 75 && nextNeeds.boredom >= 75) {
    out.push({
      variant: 'info',
      title: `${prefix}Restless (Bored)`,
      description: 'High boredom (-1 Focus, +Stress) — talk to someone or explore new areas.',
      durationMs: 3600,
    });
  }

  // Health Thresholds
  if (prevHp > 22 && nextHp <= 22 && nextHp > 0) {
    out.push({
      variant: 'warning',
      title: `${prefix}Incapacitated!`,
      description: 'Critical health (≤ 22%) — Sprint disabled & Stamina capped at 25%!',
      durationMs: 5200,
    });
  } else if (prevHp > 55 && nextHp <= 55) {
    out.push({
      variant: 'warning',
      title: `${prefix}Injured`,
      description: 'Health dropped below 55% — Stamina capped at 65%.',
      durationMs: 4000,
    });
  }

  return out;
}

/**
 * Single Unified Master Simulation Tick:
 * Advances clock + deterministic seeded weather, world-graph resource regen/noise decay,
 * NPC daily schedules, recurring bills on day rollover, and time-driven enemy BFS pursuit
 * in one atomic, Host-authoritative step so resting, crafting, travelling, and turn resolution
 * can never desync or freeze the world.
 */
export function advanceSimulationTime(
  input: AdvanceSimulationTimeInput
): AdvanceSimulationTimeResult {
  const { world: prevWorld, participants: prevParticipants, minutes, rng = Math.random, skipPursuit = false } = input;
  const safeMinutes = Math.max(0, Math.round(minutes));
  if (safeMinutes <= 0) {
    return {
      world: prevWorld,
      participants: prevParticipants,
      pursuitEvents: [],
      npcMovedSummaries: [],
      worldCues: [],
      toasts: [],
      interruptedByAmbush: false,
    };
  }

  const prevClock = prevWorld.clock ?? createInitialClock();
  const prevPhase = getDaylightPhase(prevClock);
  const seed = deriveWeatherSeed(prevWorld);

  // 1. Clock & deterministic seeded weather
  const { clock: nextClock, weather: nextWeather } = advanceWorldClock(
    prevClock,
    prevWorld.weather,
    safeMinutes,
    rng,
    prevWorld.schema,
    seed
  );

  // 2. World graph regen, noise decay & corpse decay/GC
  let nextMap = prevWorld.campaignMap
    ? tickCorpsesOverMinutes(
        regenWorldGraphOverMinutes(prevWorld.campaignMap, safeMinutes, prevWorld.schema),
        nextClock.totalMinutes
      )
    : prevWorld.campaignMap;

  const worldCues: string[] = [];
  const toasts: WorldTransitionToast[] = [];
  let nextParticipants: Record<string, CharacterProfile> = prevParticipants;
  let nextFlags = [...(prevWorld.worldFlags ?? [])];

  // Weather & daylight cues for the narrator's BEAT sheet
  const prevW = prevWorld.weather;
  if (
    prevW &&
    (prevW.kind !== nextWeather.kind || (prevW.customId || '') !== (nextWeather.customId || ''))
  ) {
    const label = nextWeather.customLabel || nextWeather.kind;
    worldCues.push(`Weather shifted to ${label} (${Math.round(nextWeather.ambientTempC)}°C outside)`);
  }
  const nextPhase = getDaylightPhase(nextClock);
  if (nextClock.day > prevClock.day) {
    worldCues.push(`Day ${nextClock.day} began`);
  } else if (nextPhase !== prevPhase) {
    const phaseCue: Record<string, string> = {
      dawn: 'First light of dawn broke',
      day: 'Full daylight settled in',
      dusk: 'Dusk fell and shadows lengthened',
      night: 'Nightfall dropped; unlit areas turned pitch dark',
    };
    worldCues.push(phaseCue[nextPhase] || `Time shifted to ${nextPhase}`);
  }

  // 3. Living Ecosystem: NPC daily schedules & gradual mood cooldown
  let nextNpcs = coolNpcMoodsOverMinutes(prevWorld.npcs, nextClock.totalMinutes);
  let npcMovedSummaries: string[] = [];
  if (nextNpcs && nextNpcs.length > 0 && nextMap) {
    const sched = tickNpcSchedules(nextNpcs, nextMap, nextClock.hour);
    nextNpcs = sched.npcs;
    npcMovedSummaries = sched.movedSummaries;
    for (const moved of sched.movedSummaries.slice(0, 2)) {
      worldCues.push(moved);
    }
  }

  // 4. Recurring Bills / Rent on day rollover
  let nextBills = prevWorld.recurringBills ?? prevWorld.schema?.recurringBills;
  if (nextClock.day > prevClock.day && nextBills && nextBills.length > 0) {
    const billRes = processRecurringBills({
      bills: nextBills,
      participants: Object.values(nextParticipants),
      day: nextClock.day,
      currencyName: prevWorld.schema?.currency?.name || 'Gold',
    });
    nextBills = billRes.bills;
    if (billRes.participants.length > 0) {
      const updatedMap: Record<string, CharacterProfile> = { ...nextParticipants };
      for (const p of billRes.participants) {
        updatedMap[p.accountId] = p;
      }
      nextParticipants = updatedMap;
    }
    for (const f of billRes.addedFlags) {
      if (!nextFlags.includes(f)) nextFlags.push(f);
    }
    for (const bt of billRes.toasts) {
      toasts.push({
        variant: bt.variant,
        title: bt.title,
        description: bt.description,
        durationMs: 4200,
      });
      worldCues.push(`${bt.title}: ${bt.description}`);
    }
  }

  // 2b. Safehouse & Building Facilities Tick (storm wear, passive production into stash, granted flags)
  const facilityCatalog = getActiveFacilityCatalog(prevWorld.schema);
  if (nextMap) {
    const baseTick = tickSafehousesOverMinutes({
      map: nextMap,
      minutes: safeMinutes,
      weather: nextWeather,
      day: nextClock.day,
      catalog: facilityCatalog,
    });
    nextMap = baseTick.map;
    for (const c of baseTick.cues) worldCues.push(c);
    for (const fl of baseTick.grantedFlags) {
      if (!nextFlags.includes(fl)) nextFlags.push(fl);
    }
  }

  // 2c. Unified Survival Physiology, Body Wounds/Bleeding, Wetness/Insulation & Metabolism Tick
  {
    const needsPace = prevWorld.schema?.odds?.needsPace ?? 1.0;
    const hungerOrThirstOn =
      prevWorld.schema?.coreNeeds?.hunger !== false || prevWorld.schema?.coreNeeds?.thirst !== false;
    const updatedParticipants: Record<string, CharacterProfile> = { ...nextParticipants };
    for (const [accId, p] of Object.entries(nextParticipants)) {
      if (p.body?.deceased) continue;
      const startNeeds = ensurePhysiologyNeeds(p.needs);
      const startTemp = p.bodyTempC ?? 37.0;
      const startHp = p.body?.overallHealth ?? p.hp ?? 100;
      let curNeeds = startNeeds;
      let curBody = ensureBodyState(p.body);
      let curTemp = startTemp;

      // 1. Body wounds & active bleeding tick (intertwined with sleep, wetness, starvation, dehydration & Protein!)
      const nutMods = computeNutrientAndMoraleModifiers(curNeeds);
      const bTick = tickBodyOverMinutes(curBody, safeMinutes, {
        sleeping: Boolean(p.isSleeping),
        wetness: curNeeds.wetness,
        hypothermic: curTemp <= 35.0,
        starving: curNeeds.hunger >= 90,
        dehydrated: curNeeds.thirst >= 90,
        firstAidRecoveryMult: nutMods.proteinHealMult,
      });
      curBody = bTick.body;

      // 2. Thermal, Wetness, Clothing Insulation/Waterproofing & Needs tick (strictly Overworld-aware + Station-aware!)
      const effShelter = resolvePlayerEffectiveShelter(
        { campaignMap: nextMap },
        p
      );
      const stationBenefits = getStationsNearPlayer(prevWorld, p);
      const effectiveAmbientTempC = nextWeather.ambientTempC + stationBenefits.warmthBonusC;
      const effectiveHeatSource = effShelter.heatSource || stationBenefits.warmthBonusC > 0;
      const pNode = nextMap?.nodes.find(
        (n) => n.id === (p.currentNodeId || nextMap?.activeNodeId)
      );
      let stillSleeping = Boolean(p.isSleeping);
      let sleepQualityMult = 0;
      if (stillSleeping) {
        const sleepChk = evaluateSleepEligibility({
          ambientTempC: effectiveAmbientTempC,
          shelter: effShelter.shelter,
          heatSource: effectiveHeatSource,
          hasSafehouse: Boolean(pNode?.base),
          gear: p.gear ?? [],
          wetness: curNeeds.wetness ?? 0,
          sleepComfortRangeC: prevWorld.schema?.geography?.sleepComfortRangeC,
        });
        if (!sleepChk.allowed) {
          stillSleeping = false;
          toasts.push({
            variant: 'warning',
            title: `${p.name} Woke Up`,
            description: sleepChk.reason || 'Conditions became unsuitable for sleep.',
            durationMs: 4000,
          });
        } else {
          sleepQualityMult = sleepChk.qualityMult;
        }
      }

      const pTick = tickPhysiologyOverMinutes({
        needs: curNeeds,
        body: curBody,
        bodyTempC: curTemp,
        gear: p.gear ?? [],
        minutes: safeMinutes,
        thermal: {
          ambientTempC: effectiveAmbientTempC,
          weather: nextWeather.kind,
          wind: nextWeather.wind ?? 25,
          indoor: effShelter.shelter !== 'outdoor',
          shelter: effShelter.shelter,
          roofIntact: effShelter.roofIntact,
          heatSource: effShelter.heatSource,
          activity: stillSleeping
            ? 'sleeping'
            : p.spatialPos?.mode === 'overworld'
              ? 'moderate'
              : 'idle',
        },
      });
      curNeeds = pTick.needs;
      curBody = pTick.body;
      curTemp = pTick.bodyTempC;

      // Dynamic continuous sleep recovery (non-blocking in multiplayer!)
      let nextEnergy = p.energy;
      if (stillSleeping) {
        const hrs = safeMinutes / 60;
        const nextFatigue = Math.max(0, Math.round(curNeeds.fatigue - 16 * sleepQualityMult * hrs));
        const nextExertion = Math.max(0, Math.round(curNeeds.exertion - 55 * sleepQualityMult * hrs));
        curNeeds = { ...curNeeds, fatigue: nextFatigue, exertion: nextExertion };
        nextEnergy = Math.min(p.maxEnergy, Math.max(0, Math.round(100 - nextExertion)));
        if (nextFatigue <= 0) {
          stillSleeping = false;
          toasts.push({
            variant: 'success',
            title: `${p.name} Fully Rested 🌅`,
            description: 'Woke up refreshed with 0% Tiredness.',
            durationMs: 3600,
          });
        }
      }

      // 3. Stomach & Nutrient digestion tick
      if (hungerOrThirstOn) {
        const mTick = tickMetabolismOverMinutes({
          needs: curNeeds,
          minutes: safeMinutes,
          needsPace,
          clockTotalMinutes: nextClock.totalMinutes,
        });
        curNeeds = mTick.needs;
        for (const c of mTick.cues) {
          worldCues.push(`${p.name}: ${c}`);
          toasts.push({ variant: 'warning', title: `${p.name} · Nutrition`, description: c, durationMs: 4200 });
        }
      }

      // 3b. Scenario-defined Custom Status Effects tick (duration decay, HP/meter deltas)
      let curActiveStatuses = p.activeStatuses;
      if (curActiveStatuses && curActiveStatuses.length > 0) {
        const stTick = tickCustomStatusesOverMinutes({
          actor: { ...p, body: curBody, needs: curNeeds, activeStatuses: curActiveStatuses },
          schema: prevWorld.schema,
          minutes: safeMinutes,
        });
        curBody = stTick.actor.body ?? curBody;
        curActiveStatuses = stTick.actor.activeStatuses;
        for (const expName of stTick.expiredNames) {
          toasts.push({
            variant: 'info',
            title: `${p.name} · Status Cleared`,
            description: `${expName} has worn off.`,
            durationMs: 3600,
          });
        }
      }

      // Emit one-shot Vitals threshold notifications whenever a player crosses into a worse severity tier
      const thresholdToasts = detectVitalThresholdCrossings({
        actorName: p.name,
        prevNeeds: startNeeds,
        nextNeeds: curNeeds,
        prevTemp: startTemp,
        nextTemp: curTemp,
        prevHp: startHp,
        nextHp: curBody.overallHealth,
        coreNeeds: prevWorld.schema?.coreNeeds,
      });
      for (const tt of thresholdToasts) {
        toasts.push(tt);
      }

      const draftProfile: CharacterProfile = {
        ...p,
        body: curBody,
        hp: Math.round(curBody.overallHealth),
        maxHp: 100,
        energy: nextEnergy,
        condition: deriveCharacterCondition(curBody, curNeeds, curTemp),
        bodyTempC: curTemp,
        needs: curNeeds,
        isSleeping: stillSleeping,
        ...(curActiveStatuses ? { activeStatuses: curActiveStatuses } : {}),
      };
      // Clamp live Stamina immediately to the unified bottleneck cap (Incapacitated, Dehydrated, Cold, Tired, etc.)!
      const clampedStamina = getActorStaminaState(draftProfile);
      updatedParticipants[accId] = {
        ...draftProfile,
        energy: Math.min(draftProfile.energy, clampedStamina.effectiveCap),
      };
    }
    nextParticipants = updatedParticipants;
  }

  // 5. Time-driven Enemy BFS Pursuit (barricaded safehouses absorb breaches & trigger on_barricade_hit mod rules!)
  let pursuitEvents: EnemyPursuitEvent[] = [];
  let interruptedByAmbush = false;
  if (!skipPursuit && nextMap) {
    const pTick = tickEnemyPursuitOverMinutes({
      map: nextMap,
      participants: nextParticipants,
      minutes: safeMinutes,
    });
    nextMap = pTick.map;
    pursuitEvents = pTick.events;
    for (const ev of pursuitEvents) {
      const targetNode = nextMap?.nodes.find((n) => n.id === ev.toNodeId);
      if (ev.caughtUp && targetNode?.base && targetNode.base.barricade > 0 && nextMap) {
        // Move attacker back to fromNodeId so barricade blocks entry while taking siege damage
        const movedEnemy = (targetNode.enemies ?? []).find((e) => e.id === ev.enemyId);
        if (movedEnemy) {
          const mapBlocked: typeof nextMap = {
            ...nextMap,
            nodes: nextMap.nodes.map((n) => {
              if (n.id === ev.toNodeId) {
                return { ...n, enemies: (n.enemies ?? []).filter((e) => e.id !== ev.enemyId) };
              }
              if (n.id === ev.fromNodeId) {
                return { ...n, enemies: [...(n.enemies ?? []), movedEnemy] };
              }
              return n;
            }),
          };
          const siege = resolveBarricadeSiege({
            map: mapBlocked,
            targetNodeId: ev.toNodeId,
            attackerFromNodeId: ev.fromNodeId,
            enemy: movedEnemy,
            catalog: facilityCatalog,
          });
          nextMap = siege.map;
          interruptedByAmbush = true;
          worldCues.push(siege.summary);
          toasts.push({
            variant: siege.enemyDefeated ? 'success' : 'warning',
            title: siege.enemyDefeated ? `Defense Repelled ${ev.enemyName}!` : `Barricade Under Attack!`,
            description: siege.summary,
            durationMs: 4800,
          });

          // Evaluate custom on_barricade_hit Mod-Script rules (e.g. ammo-fed Auto-Turrets!)
          const defender = nextParticipants[ev.targetAccountId];
          const updatedTargetNode = nextMap.nodes.find((n) => n.id === ev.toNodeId);
          if (defender && prevWorld.schema && updatedTargetNode) {
            const modRes = evaluateWorldRules({
              trigger: 'on_barricade_hit',
              schema: prevWorld.schema,
              actor: defender,
              room: updatedTargetNode,
              clock: nextClock,
              weather: nextWeather,
              minutesElapsed: 1,
              isDarkRoom: updatedTargetNode.lightLevel === 'dark',
              aloneInRoom: Object.keys(nextParticipants).length <= 1,
              worldFlags: nextFlags,
            });
            nextParticipants = { ...nextParticipants, [defender.accountId]: modRes.actor };
            for (const mt of modRes.toasts ?? []) {
              toasts.push({ variant: mt.tone, title: 'Base Defense', description: mt.text, durationMs: 4500 });
            }
            if ((modRes.pursuerDamage ?? 0) > 0 && nextMap) {
              const extraDmg = modRes.pursuerDamage!;
              nextMap = {
                ...nextMap,
                nodes: nextMap.nodes.map((n) =>
                  n.id === ev.fromNodeId
                    ? {
                        ...n,
                        enemies: (n.enemies ?? []).map((e) =>
                          e.id === ev.enemyId
                            ? {
                                ...e,
                                vitality: Math.max(0, e.vitality - extraDmg),
                                defeated: e.vitality - extraDmg <= 0 ? true : e.defeated,
                                ...(e.vitality - extraDmg <= 0 ? { chasingAccountId: null } : {}),
                              }
                            : e
                        ),
                      }
                    : n
                ),
              };
            }
          }
          continue;
        }
      }

      if (ev.caughtUp) {
        interruptedByAmbush = true;
        worldCues.push(`${ev.enemyName} caught up to ${ev.targetName} at ${ev.toNodeTitle}!`);
        toasts.push({
          variant: 'error',
          title: `Pursuer Caught Up: ${ev.enemyName}`,
          description: `${ev.enemyName} tracked ${ev.targetName} into ${ev.toNodeTitle}!`,
          durationMs: 4500,
        });
      } else {
        worldCues.push(
          `${ev.enemyName} moved closer (${ev.hopsRemaining} room${ev.hopsRemaining === 1 ? '' : 's'} away)`
        );
      }
    }
  }

  // 6. Tick placed stations (campfire fuel burn) & assemble next WorldConfig
  const stationTick = tickWorldStations(prevWorld.stations, safeMinutes);
  for (const extinguished of stationTick.extinguishedLabels) {
    worldCues.push(`${extinguished} burned out`);
    toasts.push({
      variant: 'warning',
      title: `${extinguished} Burned Out`,
      description: 'Fuel depleted — light and warmth faded.',
      durationMs: 3600,
    });
  }

  let nextWorldDraft: WorldConfig = {
    ...prevWorld,
    clock: nextClock,
    weather: nextWeather,
    weatherSeed: seed,
    stations: stationTick.nextStations,
    ...(nextMap ? { campaignMap: nextMap } : {}),
    ...(nextNpcs ? { npcs: nextNpcs } : {}),
    ...(nextBills ? { recurringBills: nextBills } : {}),
    ...(nextFlags.length > 0 ? { worldFlags: nextFlags } : {}),
  };

  // 7. Evaluate schema-driven escalating World Event Arcs (Day / Flag triggers)
  const firedArc = evaluateWorldEventArcs(nextWorldDraft);
  if (firedArc) {
    nextWorldDraft = firedArc.nextWorld;
    worldCues.push(`${firedArc.event.title}: ${firedArc.event.summary}`);
    toasts.push({
      variant: 'warning',
      title: firedArc.headline,
      description: firedArc.event.summary,
      durationMs: 5500,
    });
  }

  const transitionToasts = collectWorldTransitionToasts({
    prevWorld,
    nextWorld: nextWorldDraft,
  });
  for (const t of transitionToasts) {
    if (!toasts.some((x) => x.title === t.title)) {
      toasts.push(t);
    }
  }

  const nextWorld: WorldConfig = {
    ...nextWorldDraft,
    pendingWorldCues: appendUniqueCues(prevWorld.pendingWorldCues, worldCues, 3),
  };

  return {
    world: nextWorld,
    participants: nextParticipants,
    pursuitEvents,
    npcMovedSummaries,
    worldCues,
    toasts: toasts.slice(0, 4),
    interruptedByAmbush,
  };
}
