import type {
  CharacterProfile,
  GearItem,
  MetabolismState,
  PhysiologyNeeds,
  WorldSchema,
} from '../../types/rpg';
import { BODY_PART_ORDER, ensureBodyState, syncBodySummary } from './body';
import { applyItemMeterDeltas, type MeterBoundaryEvent } from './worldSchema';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function createInitialMetabolism(): MetabolismState {
  return {
    stomachFill: 25,
    calories: 72,
    protein: 68,
    vitaminC: 65,
    nausea: 0,
    pendingCalories: 0,
    pendingProtein: 0,
    pendingVitaminC: 0,
  };
}

export function ensureMetabolismState(m?: Partial<MetabolismState> | null): MetabolismState {
  const base = createInitialMetabolism();
  if (!m) return base;
  return {
    stomachFill: typeof m.stomachFill === 'number' ? clamp(m.stomachFill, 0, 100) : base.stomachFill,
    calories: typeof m.calories === 'number' ? clamp(m.calories, 0, 100) : base.calories,
    protein: typeof m.protein === 'number' ? clamp(m.protein, 0, 100) : base.protein,
    vitaminC: typeof m.vitaminC === 'number' ? clamp(m.vitaminC, 0, 100) : base.vitaminC,
    nausea: typeof m.nausea === 'number' ? clamp(m.nausea, 0, 100) : base.nausea,
    pendingCalories: typeof m.pendingCalories === 'number' ? Math.max(0, m.pendingCalories) : 0,
    pendingProtein: typeof m.pendingProtein === 'number' ? Math.max(0, m.pendingProtein) : 0,
    pendingVitaminC: typeof m.pendingVitaminC === 'number' ? Math.max(0, m.pendingVitaminC) : 0,
    ...(typeof m.lastVomitedMinute === 'number' ? { lastVomitedMinute: m.lastVomitedMinute } : {}),
  };
}

export interface FoodNutrientProfile {
  stomachFill: number;
  calories: number;
  protein: number;
  vitaminC: number;
  spoilageRisk: number;
  /** True when the item was recognized specifically (false = exotic/unknown food eligible for Decision Model fallback). */
  matchedSpecifically: boolean;
}

/**
 * Instant, deterministic food macronutrient & spoilage classifier.
 * Honors explicit `item.nutrition` values first, then infers realistic Calories, Protein,
 * Vitamin C, Stomach Fill, and Spoilage/Nausea risk from item name & tags.
 */
export function classifyFoodNutrientsLocal(item: Pick<GearItem, 'name' | 'kind' | 'tags' | 'nutrition'>): FoodNutrientProfile {
  const hay = `${item.name} ${(item.tags ?? []).join(' ')}`.toLowerCase();
  const explicit = item.nutrition;

  let stomachFill = explicit?.stomachFill ?? 24;
  let calories = explicit?.calories ?? 18;
  let protein = explicit?.protein ?? 8;
  let vitaminC = explicit?.vitaminC ?? 4;
  let spoilageRisk = explicit?.spoilageRisk ?? (explicit?.tainted ? 65 : 0);
  let matched = Boolean(
    explicit && (explicit.calories !== undefined || explicit.protein !== undefined || explicit.vitaminC !== undefined)
  );

  // Spoiled / raw / tainted detection
  if (/\b(rotten|spoiled|moldy|rancid|stale|raw\s+meat|raw\s+fish|tainted|dirty|sewage|maggot)\b/.test(hay)) {
    spoilageRisk = Math.max(spoilageRisk, 75);
    matched = true;
  } else if (/\b(questionable|unwashed|expired|suspect)\b/.test(hay)) {
    spoilageRisk = Math.max(spoilageRisk, 35);
    matched = true;
  }

  if (!matched) {
    if (/\b(orange|lemon|lime|citrus|grapefruit|kiwi|berry|berries|strawberry|pepper|broccoli|salad|apple|fruit|juice|vitamin|multivitamin|c-pack|greens|cabbage|tomato)\b/.test(hay)) {
      stomachFill = 18;
      calories = 14;
      protein = 4;
      vitaminC = 42;
      matched = true;
    } else if (/\b(steak|jerky|meat|beef|pork|chicken|fish|salmon|tuna|sardine|venison|egg|eggs|bacon|sausage|ham|protein|pemmican)\b/.test(hay)) {
      stomachFill = 30;
      calories = 32;
      protein = 40;
      vitaminC = 2;
      matched = true;
    } else if (/\b(bean|beans|lentil|chili|stew|soup|ration|mre|canned\s+meal|burger|sandwich|taco|pizza)\b/.test(hay)) {
      stomachFill = 34;
      calories = 35;
      protein = 26;
      vitaminC = 12;
      matched = true;
    } else if (/\b(bread|pasta|rice|oat|cereal|cracker|chip|chips|chocolate|candy|bar|granola|donut|pastry|noodle|ramen|potato)\b/.test(hay)) {
      stomachFill = 26;
      calories = 36;
      protein = 7;
      vitaminC = 2;
      matched = true;
    } else if (item.kind === 'water' || /\b(water|tea|coffee|soda|cola|broth|drink|milk|electrolyte)\b/.test(hay)) {
      stomachFill = 12;
      calories = /\b(milk|soda|cola|broth)\b/.test(hay) ? 10 : 0;
      protein = /\bmilk\b/.test(hay) ? 8 : 0;
      vitaminC = /\b(juice|lemon|tea)\b/.test(hay) ? 14 : 0;
      matched = true;
    }
  }

  return {
    stomachFill: clamp(Math.round(stomachFill), 4, 65),
    calories: clamp(Math.round(calories), 0, 80),
    protein: clamp(Math.round(protein), 0, 80),
    vitaminC: clamp(Math.round(vitaminC), 0, 80),
    spoilageRisk: clamp(Math.round(spoilageRisk), 0, 100),
    matchedSpecifically: matched,
  };
}

export interface IngestFoodResult {
  needs: PhysiologyNeeds;
  vomited: boolean;
  profile: FoodNutrientProfile;
  summary: string;
}

/** True when an item is a drink (works for `kind: 'water'` OR `kind: 'consumable'` with drink/water tags/name). */
export function isDrinkItem(item: Pick<GearItem, 'name' | 'kind' | 'tags' | 'nutrition'>): boolean {
  if (item.kind === 'water') return true;
  if ((item.nutrition?.thirstDelta ?? 0) <= -15) return true;
  const hay = `${item.name} ${(item.tags ?? []).join(' ')}`.toLowerCase();
  return /\b(water|canteen|drink|hydration|flask|juice|coffee|tea|soda|broth|milk|tonic|elixir)\b/.test(
    hay
  );
}

/** True when an item is edible or drinkable (works for `food`, `water`, AND scenario `consumable` items; excludes medical wipes/bandages!). */
export function isFoodOrDrinkItem(item: Pick<GearItem, 'name' | 'kind' | 'tags' | 'nutrition' | 'medicalAction'>): boolean {
  if (item.kind === 'food' || item.kind === 'water' || Boolean(item.nutrition)) return true;
  if (item.medicalAction) return false;
  const hay = `${item.name} ${(item.tags ?? []).join(' ')}`.toLowerCase();
  if (/\b(antiseptic|wipes?|bandage|bandages|gauze|splint|suture|needle|tourniquet|medkit|alcohol\s+pad|disinfectant)\b/.test(hay)) {
    return false;
  }
  if (isDrinkItem(item)) return true;
  return /\b(food|canned|beans|ration|rations|provisions|jerky|meat|bread|apple|orange|citrus|berry|berries|fruit|soup|stew|chocolate|snack|meal|biscuit|crackers|fish|venison|mushroom|whiskey)\b/.test(
    hay
  );
}

/** True when an item is an analgesic / painkiller. */
export function isPainkillerItem(
  item: Pick<GearItem, 'name' | 'kind' | 'tags' | 'medicalAction'>
): boolean {
  if (item.medicalAction === 'painkiller') return true;
  const hay = `${item.name} ${(item.tags ?? []).join(' ')}`.toLowerCase();
  return /\b(painkiller|painkillers|ibuprofen|morphine|analgesic|aspirin|acetaminophen|opioid)\b/.test(
    hay
  );
}

/** True when an item is an antibiotic / anti-infection medicine. */
export function isAntibioticItem(item: Pick<GearItem, 'name' | 'kind' | 'tags'>): boolean {
  const hay = `${item.name} ${(item.tags ?? []).join(' ')}`.toLowerCase();
  return /\b(antibiotic|antibiotics|penicillin|amoxicillin|antiviral)\b/.test(hay);
}

/**
 * Ingests a food/drink item into the DinoSystem-style stomach:
 * - Adds `stomachFill` + queues pending Calories/Protein/Vitamin C for gradual digestion
 * - Updates Hydration (`needs.thirst`) and legacy `needs.hunger` in sync
 * - Overeating (>92% stomach) or spoiled food spikes `nausea`
 * - If `nausea >= 80`, triggers Vomiting (empties stomach, spikes thirst & fatigue!)
 */
export function ingestFoodIntoStomach(params: {
  needs: PhysiologyNeeds;
  item: Pick<GearItem, 'name' | 'kind' | 'tags' | 'nutrition'>;
  clockTotalMinutes?: number;
  rng?: () => number;
}): IngestFoodResult {
  const { needs, item, clockTotalMinutes = 0, rng = Math.random } = params;
  const meta = ensureMetabolismState(needs.metabolism);
  const profile = classifyFoodNutrientsLocal(item);
  const drink = isDrinkItem(item);

  const nextFill = clamp(meta.stomachFill + profile.stomachFill, 0, 100);
  let nextNausea = meta.nausea;
  // Absorb a small immediate fraction (~20%) so eating feels responsive right away, queue the rest
  const instantCal = Math.round(profile.calories * 0.2);
  const instantPro = Math.round(profile.protein * 0.2);
  const instantVit = Math.round(profile.vitaminC * 0.2);
  const nextPendingCal = meta.pendingCalories + Math.max(0, profile.calories - instantCal);
  const nextPendingPro = meta.pendingProtein + Math.max(0, profile.protein - instantPro);
  const nextPendingVit = meta.pendingVitaminC + Math.max(0, profile.vitaminC - instantVit);

  // Overstuffing stomach triggers nausea
  if (meta.stomachFill + profile.stomachFill > 92) {
    nextNausea = clamp(nextNausea + 38, 0, 100);
  }
  // Spoiled / tainted food risks acute nausea
  if (profile.spoilageRisk > 0 && rng() * 100 < profile.spoilageRisk) {
    nextNausea = clamp(nextNausea + Math.round(profile.spoilageRisk * 0.85), 0, 100);
  }

  // Hydration & hunger sync (works even when scenario items omit `item.nutrition`)
  const thirstDelta =
    typeof item.nutrition?.thirstDelta === 'number'
      ? item.nutrition.thirstDelta
      : drink
        ? -35
        : /\b(soup|stew|fruit|apple|orange|citrus|berry|berries)\b/i.test(item.name)
          ? -12
          : 0;
  const hungerDelta =
    typeof item.nutrition?.hungerDelta === 'number'
      ? item.nutrition.hungerDelta
      : !drink
        ? -Math.max(12, Math.round(profile.calories * 0.75))
        : 0;
  const boredomDelta = item.nutrition?.boredomDelta ?? 0;

  let vomited = false;
  let nextNeeds: PhysiologyNeeds = {
    ...needs,
    thirst: clamp(needs.thirst + thirstDelta, 0, 100),
    hunger: clamp(needs.hunger + hungerDelta, 0, 100),
    boredom: clamp(needs.boredom + boredomDelta, 0, 100),
    ...(item.nutrition?.tainted ? { sickness: clamp(needs.sickness + 32, 0, 100) } : {}),
  };
  let finalMeta: MetabolismState = {
    ...meta,
    stomachFill: nextFill,
    calories: clamp(Number((meta.calories + instantCal).toFixed(1)), 0, 100),
    protein: clamp(Number((meta.protein + instantPro).toFixed(1)), 0, 100),
    vitaminC: clamp(Number((meta.vitaminC + instantVit).toFixed(1)), 0, 100),
    nausea: nextNausea,
    pendingCalories: nextPendingCal,
    pendingProtein: nextPendingPro,
    pendingVitaminC: nextPendingVit,
  };

  if (nextNausea >= 80) {
    vomited = true;
    finalMeta = {
      ...finalMeta,
      stomachFill: Math.min(10, Math.round(nextFill * 0.1)),
      nausea: 28,
      pendingCalories: 0,
      pendingProtein: 0,
      pendingVitaminC: 0,
      lastVomitedMinute: clockTotalMinutes,
    };
    nextNeeds = {
      ...nextNeeds,
      thirst: clamp(nextNeeds.thirst + 18, 0, 100),
      fatigue: clamp(nextNeeds.fatigue + 12, 0, 100),
      sickness: clamp(nextNeeds.sickness + 12, 0, 100),
    };
  }

  nextNeeds = { ...nextNeeds, metabolism: finalMeta };
  const hydrationPct = Math.round(100 - nextNeeds.thirst);
  const summary = vomited
    ? `Vomited after consuming ${item.name}! Stomach emptied (${Math.round(finalMeta.stomachFill)}%), Hydration ${hydrationPct}%, Fatigue +12.`
    : drink
      ? `Drank ${item.name} (Hydration ${hydrationPct}% · Stomach ${Math.round(finalMeta.stomachFill)}%).`
      : `Ate ${item.name} (Stomach ${Math.round(finalMeta.stomachFill)}% · +${profile.calories} Cal / +${profile.protein} Pro / +${profile.vitaminC} VitC queued).`;

  return { needs: nextNeeds, vomited, profile, summary };
}

export interface ExecuteConsumableResult {
  actor: CharacterProfile;
  consumed: boolean;
  vomited: boolean;
  remainingUses: number;
  summary: string;
  boundaryEvents: MeterBoundaryEvent[];
}

/**
 * Single Canonical Consumable Engine (shared identically by Sidebar Use button,
 * typed `intentCompiler` actions, and `director` Loadout usage — ZERO split systems!):
 * - Food & Drinks -> DinoSystem Stomach + Hydration + Nutrients + Nausea/Vomiting
 * - Painkillers -> Reduces `needs.pain` (-35) + dulls active wound pain across all 17 parts
 * - Antibiotics -> Reduces wound `infectionLevel` (-25) + `needs.sickness` (-20)
 * - Custom Meters -> Applies `item.meterDeltas` (Stress, Infection, Generator Fuel, etc.)
 * - Decrements `uses` once and reports exact `(X left)` or `(last — now empty)`.
 */
export function executeConsumableItemEffect(params: {
  actor: CharacterProfile;
  item: GearItem;
  schema?: WorldSchema;
  clockTotalMinutes?: number;
  rng?: () => number;
}): ExecuteConsumableResult {
  const { actor, item, schema, clockTotalMinutes = 0, rng = Math.random } = params;
  let nextNeeds: PhysiologyNeeds = {
    hunger: actor.needs?.hunger ?? 15,
    thirst: actor.needs?.thirst ?? 15,
    fatigue: actor.needs?.fatigue ?? 10,
    exertion: actor.needs?.exertion ?? 5,
    boredom: actor.needs?.boredom ?? 10,
    stress: actor.needs?.stress ?? 10,
    pain: actor.needs?.pain ?? 0,
    wetness: actor.needs?.wetness ?? 0,
    sickness: actor.needs?.sickness ?? 0,
    metabolism: ensureMetabolismState(actor.needs?.metabolism),
  };
  let nextBody = actor.body ? ensureBodyState(actor.body) : undefined;
  let nextMeters = actor.customMeters ? { ...actor.customMeters } : undefined;
  const boundaryEvents: MeterBoundaryEvent[] = [];
  const summaryParts: string[] = [];
  let vomited = false;

  const isFoodDrink = isFoodOrDrinkItem(item);
  const isPain = isPainkillerItem(item);
  const isAbx = isAntibioticItem(item);

  // 1. Food & Drink -> DinoSystem Stomach + Hydration + Nutrients
  if (isFoodDrink) {
    const ingest = ingestFoodIntoStomach({
      needs: nextNeeds,
      item,
      clockTotalMinutes,
      rng,
    });
    nextNeeds = ingest.needs;
    vomited = ingest.vomited;
    summaryParts.push(ingest.summary);
  }

  // 2. Painkillers -> Lower systemic pain & dull wound throbbing across all 17 parts
  if (isPain) {
    const prevPain = Math.round(nextNeeds.pain);
    nextNeeds = { ...nextNeeds, pain: clamp(nextNeeds.pain - 35, 0, 100) };
    let dulledWounds = 0;
    if (nextBody) {
      for (const pid of BODY_PART_ORDER) {
        for (const w of nextBody.parts[pid].wounds) {
          w.painLevel = Math.max(4, Math.round(w.painLevel * 0.55));
          dulledWounds += 1;
        }
      }
      nextBody = syncBodySummary(nextBody);
    }
    const painDrop = prevPain - Math.round(nextNeeds.pain);
    summaryParts.push(
      dulledWounds > 0
        ? `Took ${item.name} — dulled pain on ${dulledWounds} wound${dulledWounds === 1 ? '' : 's'}${painDrop > 0 ? ` (-${painDrop} Pain)` : ''}`
        : `Took ${item.name}${painDrop > 0 ? ` (-${painDrop} Pain)` : ' (analgesic active)'}`
    );
  }

  // 3. Antibiotics -> Fight wound infection & systemic sickness
  if (isAbx) {
    nextNeeds = { ...nextNeeds, sickness: clamp(nextNeeds.sickness - 20, 0, 100) };
    if (nextBody) {
      for (const pid of BODY_PART_ORDER) {
        for (const w of nextBody.parts[pid].wounds) {
          w.infectionLevel = Math.max(0, w.infectionLevel - 25);
        }
      }
      nextBody = syncBodySummary(nextBody);
    }
    summaryParts.push(`Took ${item.name} — suppressed infection & sickness`);
  }

  // 4. Custom WorldSchema Meter Deltas (e.g. Stress -10, Infection -20, Generator Fuel +40)
  if (item.meterDeltas && schema) {
    const mRes = applyItemMeterDeltas({
      meters: nextMeters,
      schema,
      item,
    });
    nextMeters = mRes.meters;
    boundaryEvents.push(...mRes.boundaryEvents);
    if (mRes.notes.length > 0) {
      summaryParts.push(
        summaryParts.length > 0
          ? `(${mRes.notes.join(', ')})`
          : `Used ${item.name} (${mRes.notes.join(', ')})`
      );
    }
  }

  // 5. Decrement uses ONCE and report exact remaining charges so the GM never calls a 1-left canteen "empty"
  const prevUses = item.uses ?? 1;
  const remainingUses = item.uses !== undefined ? Math.max(0, prevUses - 1) : 1;
  const nextGear =
    item.uses !== undefined
      ? actor.gear
          .map((g) => (g.id === item.id ? { ...g, uses: remainingUses } : g))
          .filter((g) => g.uses === undefined || g.uses > 0)
      : [...actor.gear];

  const chargeTag =
    item.uses !== undefined
      ? remainingUses > 0
        ? `[${remainingUses} left]`
        : `[last — now empty]`
      : '';

  const updatedActor: CharacterProfile = {
    ...actor,
    needs: nextNeeds,
    ...(nextBody ? { body: nextBody } : {}),
    ...(nextMeters ? { customMeters: nextMeters } : {}),
    gear: nextGear,
    inventory: nextGear.map((g) => g.name),
  };

  const baseSummary = summaryParts.join(' · ') || `Used ${item.name}.`;
  const summary = chargeTag ? `${baseSummary} ${chargeTag}` : baseSummary;

  return {
    actor: updatedActor,
    consumed: true,
    vomited,
    remainingUses,
    summary,
    boundaryEvents,
  };
}

export interface MetabolismTickResult {
  needs: PhysiologyNeeds;
  cues: string[];
  vomited: boolean;
}

/**
 * Ticks DinoSystem-style digestion & nutrient burn over elapsed simulated minutes:
 * - Digests stomach contents (~22% stomach/hr) into bloodstream Calories, Protein & Vitamin C
 * - Burns bloodstream reserves steadily over hours (long-term 100-day nutrition loop!)
 * - Applies grounded deficiency effects: low Calories -> fatigue; low Vitamin C -> sickness/scurvy cue
 */
export function tickMetabolismOverMinutes(params: {
  needs: PhysiologyNeeds;
  minutes: number;
  needsPace?: number;
  clockTotalMinutes?: number;
}): MetabolismTickResult {
  const { needs, minutes, needsPace = 1.0, clockTotalMinutes = 0 } = params;
  if (minutes <= 0) return { needs, cues: [], vomited: false };

  const hours = minutes / 60;
  const meta = ensureMetabolismState(needs.metabolism);
  const cues: string[] = [];

  // 1. Gradual stomach digestion into bloodstream (~22% stomach volume per hour)
  const digestRate = Math.min(1, hours * 0.35);
  const digestedFill = Math.min(meta.stomachFill, hours * 22);
  const absCal = meta.pendingCalories * digestRate;
  const absPro = meta.pendingProtein * digestRate;
  const absVit = meta.pendingVitaminC * digestRate;

  let nextFill = clamp(meta.stomachFill - digestedFill, 0, 100);
  let nextPendingCal = Math.max(0, meta.pendingCalories - absCal);
  let nextPendingPro = Math.max(0, meta.pendingProtein - absPro);
  let nextPendingVit = Math.max(0, meta.pendingVitaminC - absVit);

  // 2. Metabolic burn per hour (Calories burn fastest; Vitamin C depletes over ~4-5 days -> scurvy!)
  let nextCal = clamp(meta.calories + absCal - hours * 3.2 * needsPace, 0, 100);
  let nextPro = clamp(meta.protein + absPro - hours * 1.9 * needsPace, 0, 100);
  let nextVit = clamp(meta.vitaminC + absVit - hours * 1.1 * needsPace, 0, 100);
  let nextNausea = clamp(meta.nausea - hours * 16, 0, 100);

  let nextFatigue = needs.fatigue;
  let nextSickness = needs.sickness;
  let nextHunger = needs.hunger;

  // Digested calories ease hunger naturally
  if (absCal >= 2) {
    nextHunger = clamp(nextHunger - absCal * 0.65, 0, 100);
  }

  // Deficiency consequences
  if (nextCal < 22) {
    nextFatigue = clamp(nextFatigue + hours * 4.5, 0, 100);
    if (meta.calories >= 22) cues.push('Low calories — feeling sluggish and lightheaded');
  }
  if (nextPro < 22 && meta.protein >= 22) {
    cues.push('Low protein — muscles aching and wounds healing slowly');
  }
  if (nextVit < 18) {
    nextSickness = clamp(nextSickness + hours * 2.5, 0, 100);
    if (meta.vitaminC >= 18) cues.push('Vitamin C deficiency — gums sore and bruising easily');
  }

  const nextMeta: MetabolismState = {
    stomachFill: Number(nextFill.toFixed(1)),
    calories: Number(nextCal.toFixed(1)),
    protein: Number(nextPro.toFixed(1)),
    vitaminC: Number(nextVit.toFixed(1)),
    nausea: Number(nextNausea.toFixed(1)),
    pendingCalories: Number(nextPendingCal.toFixed(1)),
    pendingProtein: Number(nextPendingPro.toFixed(1)),
    pendingVitaminC: Number(nextPendingVit.toFixed(1)),
    ...(meta.lastVomitedMinute !== undefined ? { lastVomitedMinute: meta.lastVomitedMinute } : {}),
  };

  return {
    needs: {
      ...needs,
      hunger: nextHunger,
      fatigue: nextFatigue,
      sickness: nextSickness,
      metabolism: nextMeta,
    },
    cues,
    vomited: Boolean(meta.lastVomitedMinute && clockTotalMinutes - meta.lastVomitedMinute <= 15),
  };
}

/**
 * Compact 1-line sensory cue when metabolism has an active deficiency, nausea, or recent vomiting
 * (0 tokens when healthy or when detailedMetabolism is OFF).
 */
export function formatMetabolismSensoryCue(needs?: PhysiologyNeeds | null): string | null {
  const m = needs?.metabolism;
  if (!m) return null;
  const bits: string[] = [];
  if (m.nausea >= 45) bits.push('queasy churning stomach');
  if (m.stomachFill >= 90) bits.push('uncomfortably overstuffed');
  if (m.calories < 22) bits.push('weak from calorie deficit');
  if (m.protein < 22) bits.push('sore muscles lacking protein');
  if (m.vitaminC < 18) bits.push('tender bleeding gums (low Vitamin C)');
  return bits.length > 0 ? bits.join(', ') : null;
}
