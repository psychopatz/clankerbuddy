import type {
  GearItem,
  MetabolismState,
  PhysiologyNeeds,
} from '../../types/rpg';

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

/**
 * Ingests a food/drink item into the DinoSystem-style stomach:
 * - Adds `stomachFill` + queues pending Calories/Protein/Vitamin C for gradual digestion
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

  const nextFill = clamp(meta.stomachFill + profile.stomachFill, 0, 100);
  let nextNausea = meta.nausea;
  let nextPendingCal = meta.pendingCalories + profile.calories;
  let nextPendingPro = meta.pendingProtein + profile.protein;
  let nextPendingVit = meta.pendingVitaminC + profile.vitaminC;

  // Overstuffing stomach triggers nausea
  if (meta.stomachFill + profile.stomachFill > 92) {
    nextNausea = clamp(nextNausea + 38, 0, 100);
  }
  // Spoiled / tainted food risks acute nausea
  if (profile.spoilageRisk > 0 && rng() * 100 < profile.spoilageRisk) {
    nextNausea = clamp(nextNausea + Math.round(profile.spoilageRisk * 0.85), 0, 100);
  }

  let vomited = false;
  let nextNeeds: PhysiologyNeeds = { ...needs };
  let finalMeta: MetabolismState = {
    ...meta,
    stomachFill: nextFill,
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
  const summary = vomited
    ? `Vomited after consuming ${item.name}! Stomach emptied, Thirst +18, Fatigue +12.`
    : `Ate ${item.name} (Stomach ${Math.round(finalMeta.stomachFill)}% · +${profile.calories} Cal / +${profile.protein} Pro / +${profile.vitaminC} VitC queued).`;

  return { needs: nextNeeds, vomited, profile, summary };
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
