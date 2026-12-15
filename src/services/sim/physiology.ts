import type {
  ActiveMoodle,
  BodyState,
  CharacterSkills,
  GearItem,
  MoodleId,
  PhysiologyNeeds,
  RoomShelterKind,
  WeatherKind,
  WorldSchema,
} from '../../types/rpg';
import { BODY_PART_ORDER, getTotalWoundPain, syncBodySummary } from './body';
import { getCarryCapacityKg, getPartThermalGear, getTotalCarryWeightKg } from './equipment';
import { createInitialMetabolism, ensureMetabolismState } from './metabolism';
import { computeNutrientAndMoraleModifiers } from './primitives';
import {
  DEFAULT_CORE_NEEDS,
  ensureCharacterMeters,
  getActiveMeterThreshold,
  resolveTerminalLabels,
} from './worldSchema';

const MOODLE_BASE = '/assets/pz/moodles/';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function createInitialNeeds(): PhysiologyNeeds {
  return {
    hunger: 15,
    thirst: 12,
    fatigue: 10,
    exertion: 5,
    boredom: 8,
    stress: 10,
    pain: 0,
    wetness: 0,
    sickness: 0,
    metabolism: createInitialMetabolism(),
  };
}

export function ensurePhysiologyNeeds(needs: PhysiologyNeeds | undefined | null): PhysiologyNeeds {
  const base = createInitialNeeds();
  if (!needs) return base;
  return {
    hunger: clamp(Number(needs.hunger ?? base.hunger), 0, 100),
    thirst: clamp(Number(needs.thirst ?? base.thirst), 0, 100),
    fatigue: clamp(Number(needs.fatigue ?? base.fatigue), 0, 100),
    exertion: clamp(Number(needs.exertion ?? base.exertion), 0, 100),
    boredom: clamp(Number(needs.boredom ?? base.boredom), 0, 100),
    stress: clamp(Number(needs.stress ?? base.stress), 0, 100),
    pain: clamp(Number(needs.pain ?? base.pain), 0, 100),
    wetness: clamp(Number(needs.wetness ?? base.wetness), 0, 100),
    sickness: clamp(Number(needs.sickness ?? base.sickness), 0, 100),
    metabolism: ensureMetabolismState(needs.metabolism),
  };
}

export interface ThermalContext {
  ambientTempC: number;
  weather: WeatherKind;
  wind: number; // 0..100
  indoor: boolean;
  /** 3-tier shelter: 'indoor_sealed' | 'covered_open' (roofed canopy, open sides) | 'outdoor'. */
  shelter?: RoomShelterKind;
  /** False if roof is breached/leaking rain indoors. */
  roofIntact?: boolean;
  heatSource?: boolean;
  activity: 'idle' | 'light' | 'moderate' | 'heavy' | 'sleeping';
}

/**
 * Advances survival physiology needs AND core/local body temperatures over `minutes`
 * of simulated activity, grounded in worn clothing insulation, weather, wetness, and exertion.
 */
export function tickPhysiologyOverMinutes(params: {
  needs: PhysiologyNeeds;
  body: BodyState;
  bodyTempC: number;
  gear: GearItem[];
  skills?: CharacterSkills | null;
  minutes: number;
  thermal: ThermalContext;
}): { needs: PhysiologyNeeds; body: BodyState; bodyTempC: number } {
  const { gear, skills, minutes, thermal } = params;
  const nextNeeds = ensurePhysiologyNeeds(params.needs);
  let nextBody: BodyState = {
    ...params.body,
    parts: { ...params.body.parts },
  };
  if (minutes <= 0 || nextBody.deceased) {
    return { needs: nextNeeds, body: nextBody, bodyTempC: params.bodyTempC };
  }

  const hours = minutes / 60;
  const endurance = skills?.endurance?.level ?? 0;
  const endurMult = Math.max(0.65, 1 - endurance * 0.06);

  const carryKg = getTotalCarryWeightKg(gear);
  const capKg = getCarryCapacityKg(gear, skills);
  const encumbered = carryKg > capKg;

  // 1. Hunger & Thirst progression (balanced survival pace: ~3.2 hunger/hr, ~4.2 thirst/hr, 0.4x while sleeping)
  const activityMetab =
    thermal.activity === 'sleeping'
      ? 0.4
      : thermal.activity === 'heavy'
        ? 1.45
        : thermal.activity === 'moderate'
          ? 1.15
          : 1.0;

  nextNeeds.hunger = clamp(nextNeeds.hunger + 3.2 * hours * activityMetab, 0, 100);
  nextNeeds.thirst = clamp(
    nextNeeds.thirst + (4.2 * activityMetab + (params.bodyTempC > 37.8 ? 3.5 : 0)) * hours,
    0,
    100
  );

  // 2. Fatigue (sleepiness) & Exertion (short-term stamina)
  if (thermal.activity === 'sleeping') {
    nextNeeds.fatigue = clamp(nextNeeds.fatigue - 15.5 * hours, 0, 100);
    nextNeeds.exertion = clamp(nextNeeds.exertion - 45 * hours, 0, 100);
    nextNeeds.stress = clamp(nextNeeds.stress - 8 * hours, 0, 100);
  } else {
    nextNeeds.fatigue = clamp(nextNeeds.fatigue + 5.8 * hours * endurMult, 0, 100);
    if (thermal.activity === 'heavy') {
      nextNeeds.exertion = clamp(
        nextNeeds.exertion + (36 + (encumbered ? 16 : 0)) * hours * endurMult,
        0,
        100
      );
    } else if (thermal.activity === 'moderate') {
      nextNeeds.exertion = clamp(
        nextNeeds.exertion + (14 + (encumbered ? 10 : 0)) * hours * endurMult,
        0,
        100
      );
    } else {
      nextNeeds.exertion = clamp(nextNeeds.exertion - 28 * hours, 0, 100);
    }
  }

  const nutMods = computeNutrientAndMoraleModifiers(nextNeeds);

  // 3. Boredom & Stress
  if (thermal.activity === 'idle' && thermal.indoor) {
    nextNeeds.boredom = clamp(nextNeeds.boredom + 12 * hours, 0, 100);
  } else if (thermal.activity === 'moderate' || thermal.activity === 'heavy') {
    nextNeeds.boredom = clamp(nextNeeds.boredom - 14 * hours, 0, 100);
  }
  if (nextNeeds.boredom >= 65) {
    const stressRate = nextNeeds.boredom >= 90 ? 10 : 5;
    nextNeeds.stress = clamp(nextNeeds.stress + stressRate * hours, 0, 100);
  }

  // 4. Pain & Infection Sickness synced from 17-part body (intertwined with Vitamin C immunity!)
  nextNeeds.pain = getTotalWoundPain(nextBody);
  let maxInfection = 0;
  for (const partId of BODY_PART_ORDER) {
    for (const w of nextBody.parts[partId].wounds) {
      if (w.infectionLevel > maxInfection) maxInfection = w.infectionLevel;
    }
  }
  if (maxInfection >= 40) {
    nextNeeds.sickness = clamp(
      nextNeeds.sickness + (maxInfection / 12) * nutMods.vitaminCImmunityMult * hours,
      0,
      100
    );
  } else if (nextNeeds.sickness > 0) {
    const clearRate = 4 + nutMods.vitaminCSicknessClearPerHr;
    nextNeeds.sickness = clamp(nextNeeds.sickness - clearRate * hours, 0, 100);
  }

  // 5. Local & Core Body Temperature (°C) + Wetness per 17 body parts (5-tier shelter aware!)
  const resolvedShelter: RoomShelterKind =
    thermal.shelter ?? (thermal.indoor ? 'indoor_sealed' : 'outdoor');
  const roofIntact = thermal.roofIntact !== false;
  const shelterTempBonus =
    resolvedShelter === 'indoor_sealed'
      ? 4.5
      : resolvedShelter === 'underground_cave'
        ? Math.max(-6, Math.min(8, 12 - thermal.ambientTempC)) // Caves stabilize near cool 12°C
        : resolvedShelter === 'camp_shelter'
          ? 2.0
          : resolvedShelter === 'covered_open'
            ? 1.0
            : 0;
  const windExposure =
    resolvedShelter === 'indoor_sealed' || resolvedShelter === 'underground_cave'
      ? 0
      : resolvedShelter === 'camp_shelter'
        ? 0.45
        : resolvedShelter === 'covered_open'
          ? 0.7
          : 1.0;

  const effectiveAirTemp =
    thermal.ambientTempC +
    shelterTempBonus +
    (thermal.heatSource || resolvedShelter === 'camp_shelter' ? 9.0 : 0) -
    (thermal.wind / 100) * 6.5 * windExposure;

  const isRainWeather = thermal.weather === 'rain' || thermal.weather === 'storm';
  const rainExposure =
    !isRainWeather
      ? 0
      : resolvedShelter === 'outdoor'
        ? 1.0
        : resolvedShelter === 'camp_shelter'
          ? thermal.weather === 'storm'
            ? 0.25
            : 0.1
          : !roofIntact
            ? 0.25
            : resolvedShelter === 'covered_open' && thermal.weather === 'storm'
              ? 0.12
              : 0;
  let sumPartTemp = 0;
  let sumPartWet = 0;

  for (const partId of BODY_PART_ORDER) {
    const prevPart = nextBody.parts[partId];
    const { insulation, waterproof } = getPartThermalGear(gear, partId);

    // Local wetness update (rain soaks according to shelter exposure; heavy activity in heavy insulation causes sweat!)
    let partWet = prevPart.wetness;
    if (rainExposure > 0) {
      const rainRate = (thermal.weather === 'storm' ? 42 : 24) * rainExposure;
      partWet += rainRate * (1 - waterproof / 110) * hours;
    } else {
      const dryRate = (thermal.heatSource ? 34 : 16) + Math.max(0, effectiveAirTemp - 16) * 0.8;
      partWet -= dryRate * hours;
    }

    // Over-insulation sweat & Wetness-collapsed insulation (DinoSystem/PZ thermal intertwining!)
    const effectiveIns = insulation * (1 - partWet / 130);
    const wetHeatLoss =
      partWet >= 50 && effectiveAirTemp < 18
        ? (partWet / 100) * (18 - effectiveAirTemp) * 0.45
        : 0;
    const overInsulatedHeat =
      (effectiveIns / 100) * 14 +
      (thermal.activity === 'heavy' ? 4.5 : thermal.activity === 'moderate' ? 1.8 : 0) -
      (partWet / 100) * 6.5;

    // Target skin temperature around 37.0°C shifted by thermal balance & wet chill
    const heatBalance = effectiveAirTemp + overInsulatedHeat - wetHeatLoss - 24;
    if (heatBalance > 9 && thermal.activity !== 'sleeping') {
      partWet += (heatBalance - 8) * 3.2 * hours;
    }
    partWet = clamp(partWet, 0, 100);

    const feverOffset = nextNeeds.sickness >= 35 ? (nextNeeds.sickness / 100) * 2.2 : 0;
    const targetPartTemp = clamp(
      37.0 + heatBalance * 0.19 + feverOffset + nutMods.calorieWarmthC,
      31.0,
      41.5
    );
    const blend = clamp(hours * 1.15, 0.08, 0.85);
    const newPartTemp = Number((prevPart.tempC + (targetPartTemp - prevPart.tempC) * blend).toFixed(2));

    nextBody.parts[partId] = {
      ...prevPart,
      tempC: newPartTemp,
      wetness: Math.round(partWet),
    };
    sumPartTemp += newPartTemp;
    sumPartWet += partWet;
  }

  const nextBodyTempC = Number((sumPartTemp / BODY_PART_ORDER.length).toFixed(1));
  nextNeeds.wetness = Math.round(sumPartWet / BODY_PART_ORDER.length);

  // Soaked + chilly air increases sickness/cold risk (2x faster when Vitamin C is low!) & drains extra stamina
  if (nextNeeds.wetness >= 65 && effectiveAirTemp < 17) {
    nextNeeds.sickness = clamp(
      nextNeeds.sickness + 5.5 * nutMods.vitaminCImmunityMult * hours,
      0,
      100
    );
    if (thermal.activity !== 'sleeping') {
      nextNeeds.exertion = clamp(nextNeeds.exertion + 6 * hours, 0, 100);
    }
  }

  // 6. Persistent Systemic HP Drain (Dehydration, Starvation, Hypothermia/Heatstroke, Severe Sickness)
  // Stored on `body.systemicDamage` so `syncBodySummary` NEVER resets HP back to 100%!
  const drain = computePhysiologyHpDrainPerHour(nextNeeds, nextBodyTempC);
  if (!nextBody.deceased) {
    const prevSys = Number(nextBody.systemicDamage ?? 0);
    if (drain.totalPerHour > 0) {
      nextBody = syncBodySummary({
        ...nextBody,
        systemicDamage: clamp(prevSys + drain.totalPerHour * hours, 0, 100),
      });
    } else if (
      prevSys > 0 &&
      nextNeeds.thirst < 75 &&
      nextNeeds.hunger < 80 &&
      nextBodyTempC > 35.6 &&
      nextBodyTempC < 38.6
    ) {
      const healRate = (thermal.activity === 'sleeping' ? 8 : 3.5) * nutMods.proteinHealMult;
      nextBody = syncBodySummary({
        ...nextBody,
        systemicDamage: Math.max(0, prevSys - healRate * hours),
      });
    }
  }

  return {
    needs: nextNeeds,
    body: nextBody,
    bodyTempC: nextBodyTempC,
  };
}

/**
 * Single canonical character condition string derived from live wounds, vitals & temperature.
 * Shared across Vitals UI, Party Cards, Combat Cards, and LLM Prompts!
 */
export function deriveCharacterCondition(
  body: BodyState,
  needs: PhysiologyNeeds,
  bodyTempC: number
): string {
  if (body.deceased || body.overallHealth <= 0) return 'Deceased';
  if (body.incapacitated || body.overallHealth <= 22) return 'Critical';
  if (body.bleedingRate > 0) return 'Bleeding';
  if (bodyTempC <= 35.0) return 'Hypothermic';
  if (bodyTempC >= 39.5) return 'Heatstroke';
  if (needs.thirst >= 90) return 'Dehydrated';
  if (needs.hunger >= 95) return 'Starving';
  if (needs.sickness >= 65) return 'Feverish';
  if (needs.fatigue >= 92) return 'Exhausted';
  if (body.overallHealth < 75 || body.openWoundCount > 0) return 'Injured';
  return 'Healthy';
}

/**
 * Single source of truth for non-bleeding physiological HP drain (HP/hr).
 * Shared by `tickPhysiologyOverMinutes` and the Vitals UI (`BodyInspectorPanel`).
 */
export function computePhysiologyHpDrainPerHour(
  needs: PhysiologyNeeds,
  bodyTempC: number
): { totalPerHour: number; reasons: Array<{ label: string; perHour: number }> } {
  const reasons: Array<{ label: string; perHour: number }> = [];
  if (needs.thirst >= 90) {
    reasons.push({ label: 'Dehydration', perHour: needs.thirst >= 98 ? 8 : 4 });
  }
  if (needs.hunger >= 95) {
    reasons.push({ label: 'Starvation', perHour: needs.hunger >= 99 ? 6 : 3 });
  }
  if (bodyTempC <= 35.0) {
    reasons.push({ label: 'Hypothermia', perHour: bodyTempC <= 33.5 ? 8 : 4 });
  } else if (bodyTempC >= 39.5) {
    reasons.push({ label: 'Heatstroke', perHour: bodyTempC >= 40.5 ? 8 : 4 });
  }
  if (needs.sickness >= 70) {
    reasons.push({ label: 'Severe Sickness', perHour: needs.sickness >= 88 ? 6 : 3 });
  }
  const totalPerHour = reasons.reduce((sum, r) => sum + r.perHour, 0);
  return { totalPerHour, reasons };
}

export interface SleepEligibilityResult {
  allowed: boolean;
  reason?: string;
  qualityMult: number;
  qualityLabel: string;
  effectiveTempC: number;
}

/**
 * DinoSystem-style Indoor & Thermal Sleep Eligibility & Quality evaluator.
 * Requires indoor/cave/camp shelter (or sleeping gear/heat source) and gates sleep
 * when freezing or scorching based on ambient temp, shelter, heat, clothing insulation & wetness.
 */
export function evaluateSleepEligibility(params: {
  ambientTempC: number;
  shelter: RoomShelterKind;
  heatSource: boolean;
  hasSafehouse: boolean;
  gear?: GearItem[];
  wetness?: number;
  sleepComfortRangeC?: [number, number];
}): SleepEligibilityResult {
  const { ambientTempC, shelter, heatSource, hasSafehouse, gear = [], wetness = 0 } = params;
  const [minComfort, maxComfort] = params.sleepComfortRangeC ?? [14, 27];
  const hasSleepingGear = gear.some((g) =>
    /\b(sleeping bag|bedroll|tent|blanket|cot|hammock)\b/i.test(g.name)
  );
  const sheltered =
    shelter === 'indoor_sealed' ||
    shelter === 'underground_cave' ||
    shelter === 'camp_shelter' ||
    heatSource ||
    hasSleepingGear;

  const shelterBonus =
    shelter === 'indoor_sealed'
      ? 5.0
      : shelter === 'underground_cave'
        ? Math.max(-5, Math.min(8, 12 - ambientTempC))
        : shelter === 'camp_shelter'
          ? 2.5
          : 0;
  const heatBonus = heatSource ? 10.0 : 0;
  const torsoIns =
    BODY_PART_ORDER.reduce((acc, partId) => acc + getPartThermalGear(gear, partId).insulation, 0) /
    Math.max(1, BODY_PART_ORDER.length);
  const effectiveIns = torsoIns * (1 - clamp(wetness, 0, 100) / 140);
  const insulationBonus = (effectiveIns / 100) * 11.0 + (hasSleepingGear ? 4.5 : 0);
  const wetChill = (clamp(wetness, 0, 100) / 100) * 5.0;
  const effectiveTempC = Number(
    (ambientTempC + shelterBonus + heatBonus + insulationBonus - wetChill).toFixed(1)
  );

  if (!sheltered) {
    return {
      allowed: false,
      reason: 'Too exposed outdoors — go indoors or build a camp/heat source to sleep.',
      qualityMult: 0,
      qualityLabel: 'Blocked (Outdoors)',
      effectiveTempC,
    };
  }
  if (effectiveTempC < minComfort - 8) {
    return {
      allowed: false,
      reason: `Too freezing to sleep (${effectiveTempC}°C) — dry off, layer up, or find heat first.`,
      qualityMult: 0,
      qualityLabel: 'Blocked (Freezing)',
      effectiveTempC,
    };
  }
  if (effectiveTempC > maxComfort + 11) {
    return {
      allowed: false,
      reason: `Too scorching to sleep (${effectiveTempC}°C) — cool down or find shade first.`,
      qualityMult: 0,
      qualityLabel: 'Blocked (Scorching)',
      effectiveTempC,
    };
  }
  if (effectiveTempC < minComfort) {
    return {
      allowed: true,
      qualityMult: 0.55,
      qualityLabel: `Restless · Chilly (${effectiveTempC}°C)`,
      effectiveTempC,
    };
  }
  if (effectiveTempC > maxComfort) {
    return {
      allowed: true,
      qualityMult: 0.6,
      qualityLabel: `Restless · Hot (${effectiveTempC}°C)`,
      effectiveTempC,
    };
  }
  return {
    allowed: true,
    qualityMult: hasSafehouse ? 1.0 : 0.9,
    qualityLabel: `Deep Rest (${effectiveTempC}°C)`,
    effectiveTempC,
  };
}

/**
 * Consumes a food or water item to update Hunger, Thirst, Boredom, and Sickness (if tainted).
 */
export function consumeNutritionItem(
  needs: PhysiologyNeeds,
  item: GearItem
): { needs: PhysiologyNeeds; summary: string } {
  const next = ensurePhysiologyNeeds(needs);
  const nut = item.nutrition;
  if (!nut) {
    return { needs: next, summary: `Used ${item.name}.` };
  }

  next.hunger = clamp(next.hunger + nut.hungerDelta, 0, 100);
  next.thirst = clamp(next.thirst + nut.thirstDelta, 0, 100);
  if (nut.boredomDelta) {
    next.boredom = clamp(next.boredom + nut.boredomDelta, 0, 100);
  }
  if (nut.tainted) {
    next.sickness = clamp(next.sickness + 32, 0, 100);
  }

  const parts: string[] = [];
  if (nut.hungerDelta < 0) parts.push(`${nut.hungerDelta} Hunger`);
  if (nut.thirstDelta < 0) parts.push(`${nut.thirstDelta} Thirst`);
  if (nut.tainted) parts.push('tainted (+Sickness!)');

  return {
    needs: next,
    summary: `Consumed ${item.name}${parts.length > 0 ? ` (${parts.join(', ')})` : ''}.`,
  };
}

function tierFromValue(val: number, t1: number, t2: number, t3: number, t4: number): 1 | 2 | 3 | 4 | null {
  if (val >= t4) return 4;
  if (val >= t3) return 3;
  if (val >= t2) return 2;
  if (val >= t1) return 1;
  return null;
}

/**
 * Evaluates active Project Zomboid-style Moodles with real 64px PZ icons,
 * severity levels (1..4), and clear mechanical descriptions.
 */
export function evaluateActiveMoodles(params: {
  body?: BodyState | null;
  needs?: PhysiologyNeeds | null;
  bodyTempC?: number;
  gear?: GearItem[];
  skills?: CharacterSkills | null;
  customMeters?: Record<string, number>;
  schema?: WorldSchema | null;
}): ActiveMoodle[] {
  const moodles: ActiveMoodle[] = [];
  const body = params.body;
  const needs = ensurePhysiologyNeeds(params.needs);
  const tempC = params.bodyTempC ?? 37.0;
  const core = params.schema?.coreNeeds ?? DEFAULT_CORE_NEEDS;
  const overrides = params.schema?.uiTheme?.moodleOverrides;
  const terms = resolveTerminalLabels(params.schema);

  const pushMoodle = (id: MoodleId, item: Omit<ActiveMoodle, 'id'>) => {
    const ov = overrides?.[id];
    moodles.push({
      id,
      ...item,
      ...(ov?.label ? { label: ov.label } : {}),
      ...(ov?.icon ? { icon: ov.icon } : {}),
    });
  };

  if (body?.deceased) {
    pushMoodle('dead', {
      label: terms.terminalLabel,
      severity: 4,
      iconPath: `${MOODLE_BASE}Mood_Dead.png`,
      effect: body.deathCause || `${terms.terminalLabel}. Create a new survivor to rejoin at Start.`,
      tone: 'danger',
    });
    return moodles;
  }

  // Bleeding (highest urgency)
  if (body && body.bleedingRate > 0) {
    const sev = tierFromValue(body.bleedingRate, 1, 10, 18, 28) || 1;
    const labels = ['', 'Minor Bleeding', 'Bleeding', 'Severe Bleeding', 'Massive Hemorrhage'];
    pushMoodle('bleeding', {
      label: labels[sev],
      severity: sev,
      iconPath: `${MOODLE_BASE}Status_Bleeding.png`,
      effect: `Losing ~${Math.round(body.bleedingRate)} health/hr — treat open wounds immediately!`,
      tone: 'danger',
    });
  }

  // Injury
  if (body && body.overallHealth < 88) {
    const loss = 100 - body.overallHealth;
    const sev = tierFromValue(loss, 12, 30, 55, 75) || 1;
    pushMoodle('injured', {
      label: sev >= 3 ? 'Critically Injured' : 'Injured',
      severity: sev,
      iconPath: `${MOODLE_BASE}${sev >= 3 ? 'Status_InjuredMajor.png' : 'Status_InjuredMinor.png'}`,
      effect: `${terms.primaryBarLabel} ${Math.round(body.overallHealth)}%. Open Body Panel to inspect & treat.`,
      tone: sev >= 3 ? 'danger' : 'warning',
    });
  }

  // Temperature (Cold / Hot) — gated by schema.coreNeeds.temperature
  if (core.temperature && tempC <= 35.8) {
    const drop = 37.0 - tempC;
    const sev = tierFromValue(drop, 1.2, 2.0, 3.0, 4.0) || 1;
    const labels = ['', 'Chilly', 'Cold', 'Freezing', 'Hypothermia'];
    pushMoodle('cold', {
      label: `${labels[sev]} (${tempC.toFixed(1)}°C)`,
      severity: sev,
      iconPath: `${MOODLE_BASE}Status_TemperatureLow.png`,
      effect:
        sev >= 3
          ? 'Severe cold drains health & impairs fine motor rolls. Wear insulated layers or find shelter/heat.'
          : 'Feeling cold — layer up or get indoors out of the wind.',
      tone: sev >= 3 ? 'danger' : 'info',
    });
  } else if (core.temperature && tempC >= 38.0) {
    const rise = tempC - 37.0;
    const sev = tierFromValue(rise, 1.0, 1.8, 2.6, 3.4) || 1;
    const labels = ['', 'Warm', 'Overheated', 'Heat Exhaustion', 'Hyperthermia'];
    pushMoodle('hot', {
      label: `${labels[sev]} (${tempC.toFixed(1)}°C)`,
      severity: sev,
      iconPath: `${MOODLE_BASE}Status_TemperatureHot.png`,
      effect: 'Rapid thirst & sweating — remove heavy insulated layers or rest in shade.',
      tone: sev >= 3 ? 'danger' : 'warning',
    });
  }

  // Hunger
  const hSev = core.hunger ? tierFromValue(needs.hunger, 30, 55, 78, 92) : null;
  if (hSev) {
    const labels = ['', 'Peckish', 'Hungry', 'Very Hungry', 'Starving'];
    pushMoodle('hunger', {
      label: labels[hSev],
      severity: hSev,
      iconPath: `${MOODLE_BASE}Status_Hunger.png`,
      effect: hSev >= 3 ? 'Slowed healing and physical weakness — eat food soon.' : 'Could use a meal.',
      tone: hSev >= 3 ? 'danger' : 'warning',
    });
  }

  // Thirst
  const tSev = core.thirst ? tierFromValue(needs.thirst, 28, 52, 75, 90) : null;
  if (tSev) {
    const labels = ['', 'Slightly Thirsty', 'Thirsty', 'Parched', 'Dying of Thirst'];
    pushMoodle('thirst', {
      label: labels[tSev],
      severity: tSev,
      iconPath: `${MOODLE_BASE}Status_Thirst.png`,
      effect: tSev >= 3 ? 'Dehydration drains health & stamina — drink water immediately.' : 'Need water soon.',
      tone: tSev >= 3 ? 'danger' : 'warning',
    });
  }

  // Fatigue (Sleepiness)
  const fSev = core.fatigue ? tierFromValue(needs.fatigue, 38, 60, 78, 92) : null;
  if (fSev) {
    const labels = ['', 'Drowsy', 'Tired', 'Very Tired', 'Ridiculously Tired'];
    pushMoodle('tired', {
      label: labels[fSev],
      severity: fSev,
      iconPath: `${MOODLE_BASE}Mood_Sleepy.png`,
      effect: fSev >= 3 ? '+1d6 difficulty on perception & combat until you sleep.' : 'Getting sleepy.',
      tone: fSev >= 3 ? 'danger' : 'warning',
    });
  }

  // Exertion
  const eSev = core.fatigue ? tierFromValue(needs.exertion, 40, 62, 80, 92) : null;
  if (eSev) {
    const labels = ['', 'Moderate Exertion', 'High Exertion', 'Exhausted', 'Collapsed'];
    pushMoodle('exertion', {
      label: labels[eSev],
      severity: eSev,
      iconPath: `${MOODLE_BASE}Mood_Exhausted.png`,
      effect: 'Winded — pause to catch your breath before heavy combat or sprinting.',
      tone: eSev >= 3 ? 'danger' : 'warning',
    });
  }

  // Pain
  const pSev = tierFromValue(needs.pain, 20, 42, 65, 82);
  if (pSev) {
    const labels = ['', 'Minor Pain', 'Pain', 'Severe Pain', 'Agony'];
    pushMoodle('pain', {
      label: labels[pSev],
      severity: pSev,
      iconPath: `${MOODLE_BASE}Mood_Pained.png`,
      effect: pSev >= 3 ? 'Hard to focus or sleep — treat wounds or take painkillers.' : 'Aching wounds.',
      tone: pSev >= 3 ? 'danger' : 'warning',
    });
  }

  // Wetness
  const wSev = core.temperature ? tierFromValue(needs.wetness, 35, 58, 78, 92) : null;
  if (wSev) {
    const labels = ['', 'Damp', 'Wet', 'Soaking Wet', 'Drenched'];
    pushMoodle('wet', {
      label: labels[wSev],
      severity: wSev,
      iconPath: `${MOODLE_BASE}Status_Wet.png`,
      effect: 'Accelerates heat loss and dirties bandages faster.',
      tone: 'info',
    });
  }

  // Boredom
  const bSev = core.boredom ? tierFromValue(needs.boredom, 38, 60, 78, 92) : null;
  if (bSev) {
    const labels = ['', 'Getting Bored', 'Bored', 'Very Bored', 'Stuck in a Rut'];
    pushMoodle('bored', {
      label: labels[bSev],
      severity: bSev,
      iconPath: `${MOODLE_BASE}Mood_Bored.png`,
      effect: 'Gradually raises Stress — explore, talk, craft, or read to clear boredom.',
      tone: 'info',
    });
  }

  // Stress / Panic
  const sSev = tierFromValue(needs.stress, 40, 62, 80, 92);
  if (sSev) {
    const labels = ['', 'Anxious', 'Stressed', 'Agitated', 'Nervous Wreck'];
    pushMoodle('stress', {
      label: labels[sSev],
      severity: sSev,
      iconPath: `${MOODLE_BASE}${sSev >= 3 ? 'Mood_Panicked.png' : 'Mood_Stressed.png'}`,
      effect: 'Shaky nerves under pressure — steady yourself or regroup with allies.',
      tone: sSev >= 3 ? 'danger' : 'warning',
    });
  }

  // Sickness
  const sickSev = tierFromValue(needs.sickness, 25, 50, 72, 88);
  if (sickSev) {
    const labels = ['', 'Queasy', 'Nauseous', 'Sick', 'Feverish'];
    pushMoodle('sick', {
      label: labels[sickSev],
      severity: sickSev,
      iconPath: `${MOODLE_BASE}${sickSev >= 3 ? 'Mood_Ill.png' : 'Mood_Nauseous.png'}`,
      effect: 'Wound infection or tainted water — disinfect wounds, hydrate, and rest.',
      tone: sickSev >= 3 ? 'danger' : 'warning',
    });
  }

  // Carry Weight Encumbrance
  if (params.gear && params.gear.length > 0) {
    const carry = getTotalCarryWeightKg(params.gear);
    const cap = getCarryCapacityKg(params.gear, params.skills);
    if (carry > cap) {
      const over = carry - cap;
      const sev = tierFromValue(over, 0.1, 2.5, 5.5, 9.0) || 1;
      pushMoodle('heavy_load', {
        label: `Heavy Load (${carry}/${cap} kg)`,
        severity: sev,
        iconPath: `${MOODLE_BASE}Status_HeavyLoad.png`,
        effect: 'Faster exertion drain & slower movement — drop excess items or equip a backpack.',
        tone: sev >= 3 ? 'danger' : 'warning',
      });
    }
  }

  // Scenario-defined Custom Meter Threshold Moodles (color-coded!)
  if (params.schema && params.schema.meters.length > 0) {
    const meterVals = ensureCharacterMeters(params.customMeters, params.schema);
    for (const def of params.schema.meters) {
      const val = meterVals[def.id] ?? def.initial;
      const thr = getActiveMeterThreshold(def, val);
      if (!thr) continue;
      const pct = Math.round(((val - def.min) / Math.max(1, def.max - def.min)) * 100);
      moodles.push({
        id: `meter:${def.id}`,
        label: `${thr.label} (${Math.round(val)})`,
        severity: (thr.rollMod ?? 0) <= -2 ? 4 : (thr.rollMod ?? 0) < 0 ? 3 : 2,
        iconPath: '',
        icon: def.icon ?? { kind: 'emoji', value: '📊' },
        accentHex: def.colorHex,
        effect: `${def.label}: ${Math.round(val)}/${def.max} (${pct}%). ${def.description}`,
        tone: (thr.rollMod ?? 0) < 0 ? 'danger' : 'info',
      });
    }
  }

  return moodles;
}

/**
 * Translates active physiology/body/custom-meter state into compact exception-only text
 * for the LLM prompt (~25-45 tokens instead of dumping raw tables).
 */
export function formatExceptionOnlyStatus(params: {
  body?: BodyState | null;
  needs?: PhysiologyNeeds | null;
  bodyTempC?: number;
  gear?: GearItem[];
  skills?: CharacterSkills | null;
  customMeters?: Record<string, number>;
  schema?: WorldSchema | null;
}): string {
  const moodles = evaluateActiveMoodles(params);
  const parts: string[] = [];

  if (params.body && !params.body.deceased) {
    const woundedParts: string[] = [];
    for (const partId of BODY_PART_ORDER) {
      const p = params.body.parts[partId];
      for (const w of p.wounds) {
        const flags = [
          w.baseType,
          w.bandaged ? (w.bandageDirty ? 'DIRTY_BANDAGE' : 'bandaged') : w.bleedingRate > 0 ? 'BLEEDING' : '',
          w.lodgedObject ? `lodged:${w.lodgedObject}` : '',
          w.infectionLevel >= 35 ? 'INFECTED' : '',
        ].filter(Boolean);
        woundedParts.push(`${partId}(${w.displayName}[${flags.join(',')}])`);
      }
    }
    if (woundedParts.length > 0) {
      parts.push(`Wounds: ${woundedParts.join('; ')}`);
    }
  }

  // Always include concise active custom meters when defined on schema
  if (params.schema && params.schema.meters.length > 0) {
    const vals = ensureCharacterMeters(params.customMeters, params.schema);
    const meterBits = params.schema.meters.map((m) => {
      const v = Math.round(vals[m.id] ?? m.initial);
      const thr = getActiveMeterThreshold(m, v);
      return `${m.label} ${v}/${m.max}${thr ? `(${thr.label})` : ''}`;
    });
    if (meterBits.length > 0) {
      parts.push(`Meters: ${meterBits.join(', ')}`);
    }
  }

  const activeLabels = moodles
    .filter((m) => m.id !== 'injured' && !String(m.id).startsWith('meter:'))
    .map((m) => m.label);
  if (activeLabels.length > 0) {
    parts.push(`State: ${activeLabels.join(', ')}`);
  }

  if (params.gear) {
    const worn = params.gear.filter((g) => g.equipped && g.clothing).map((g) => g.name);
    if (worn.length > 0) {
      parts.push(`Worn: ${worn.join(', ')}`);
    }
  }

  return parts.join(' | ');
}
