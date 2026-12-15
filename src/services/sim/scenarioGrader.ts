import type {
  NutritionStats,
  RuleCondition,
  WorldSchema,
} from '../../types/rpg';
import { classifyFoodNutrientsLocal } from './metabolism';

export type ScenarioScoreGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface ScenarioScorePillar {
  id: 'story' | 'meters' | 'rules' | 'cast' | 'character' | 'economy' | 'flavor' | 'cleanliness';
  label: string;
  score: number;
  max: number;
  status: 'rich' | 'partial' | 'missing';
  gaps: string[];
}

export interface ScenarioDepthReport {
  total: number;
  max: number;
  grade: ScenarioScoreGrade;
  pillars: ScenarioScorePillar[];
  topGaps: string[];
}

const BUILTIN_WEATHER_IDS = new Set([
  'clear',
  'overcast',
  'rain',
  'storm',
  'fog',
  'snow',
  'heatwave',
]);

function hasNestedOrShelterCondition(conds: RuleCondition[]): boolean {
  for (const c of conds) {
    if (
      c.kind === 'group' ||
      c.kind === 'room_shelter' ||
      c.kind === 'room_roof_intact' ||
      c.kind === 'room_windows_broken' ||
      c.kind === 'weather' ||
      c.kind === 'has_flag' ||
      c.kind === 'day'
    ) {
      return true;
    }
  }
  return false;
}

function collectRuleConditionRefs(
  conds: RuleCondition[],
  out: { meterIds: string[]; weatherIds: string[] }
): void {
  for (const c of conds) {
    if (c.kind === 'meter' && c.meterId) out.meterIds.push(c.meterId);
    if (c.kind === 'weather' && c.weatherId) out.weatherIds.push(c.weatherId);
    if (c.kind === 'group' && Array.isArray(c.conditions)) {
      collectRuleConditionRefs(c.conditions, out);
    }
  }
}

// 1. Story & Goals (15 pts)
function auditStoryPillar(
  schema: WorldSchema,
  worldText?: { title?: string; setting?: string; openingScene?: string; location?: string }
): ScenarioScorePillar {
  let s = 0;
  const gaps: string[] = [];
  const hasSetting = Boolean(worldText?.setting && worldText.setting.trim().length >= 35);
  const hasOpening = Boolean(worldText?.openingScene && worldText.openingScene.trim().length >= 40);
  if (hasSetting && hasOpening) s += 4;
  else if (hasSetting && !hasOpening) {
    s += 2;
    gaps.push('Add a vivid openingScene (40+ chars) so the campaign starts with an immediate hook');
  } else if (!hasSetting && hasOpening) {
    s += 2;
    gaps.push('Flesh out the world setting premise (35+ chars)');
  } else {
    gaps.push('Add both a rich world setting and openingScene prose');
  }

  const hasGeo =
    Boolean(schema.geography?.regionAnchor?.trim()) &&
    (schema.geography?.allowedPlaceTypes?.length ?? 0) >= 3;
  if (hasGeo) s += 3;
  else if (schema.geography?.regionAnchor?.trim()) {
    s += 1;
    gaps.push('Add 3+ allowedPlaceTypes in geography to prevent biome drift');
  } else {
    gaps.push('Set geography.regionAnchor and 3+ allowedPlaceTypes');
  }
  if (!schema.geography?.worldBorder?.kind) {
    gaps.push('Define geography.worldBorder (ocean_island, mountain_ring, quarantine_wall, etc.) for natural Overworld edges');
  }
  if (!schema.geography?.interiorTheme?.wallStyle) {
    gaps.push('Define geography.interiorTheme (wallStyle, wallColor, floorColor) for cohesive auto-tiled indoor rooms');
  }
  if (!schema.geography?.startingShelter) {
    gaps.push('Set geography.startingShelter (outdoor, camp_shelter, underground_cave, or indoor_sealed) so arrival matches your setting');
  }
  if (schema.geography?.diurnalSwingC === undefined) {
    gaps.push('Set geography.diurnalSwingC (e.g. 6..18 °C) for dynamic day/night temperature & sleep comfort');
  }

  if (schema.lootLore && schema.lootLore.trim().length >= 20) s += 3;
  else gaps.push('Add lootLore (era/material palette guide for grounded scavenging)');

  if (schema.gmPersona && schema.gmPersona.name && schema.gmPersona.demeanor) s += 3;
  else gaps.push('Pick a GM pacing persona (gmPersona.name, style & demeanor)');

  const goals = schema.goals ?? [];
  if (goals.length >= 2) s += 2;
  else if (goals.length === 1) {
    s += 1;
    gaps.push('Add 2+ sandbox/expedition goals[] (e.g. survive_days, reach_location, explore_nodes, clear_nodes, npc_relation, collect_items)');
  } else {
    gaps.push('Add declarative goals[] so the world tracks real objectives & contracts');
  }

  // Cross-reference NPC names inside goals against inhabitants[]
  const castNames = new Set((schema.inhabitants ?? []).map((i) => i.name.trim().toLowerCase()));
  for (const g of goals) {
    for (const c of g.conditions ?? []) {
      if (
        (c.kind === 'npc_has_item' || c.kind === 'npc_survive_days' || c.kind === 'npc_relation') &&
        c.npcName &&
        castNames.size > 0
      ) {
        const needle = c.npcName.trim().toLowerCase();
        const found = Array.from(castNames).some((n) => n === needle || n.includes(needle) || needle.includes(n));
        if (!found) {
          s = Math.max(0, s - 1);
          gaps.push(`Goal "${g.title}" references NPC "${c.npcName}" not found in inhabitants[]`);
        }
      }
    }
  }

  const score = Math.min(15, s);
  return {
    id: 'story',
    label: 'Story & Goals',
    score,
    max: 15,
    status: score >= 12 ? 'rich' : score >= 6 ? 'partial' : 'missing',
    gaps,
  };
}

// 2. Stat Modules & Core Needs (15 pts)
function auditMetersPillar(schema: WorldSchema): ScenarioScorePillar {
  let s = 0;
  const gaps: string[] = [];
  const meters = schema.meters ?? [];
  const redundantHp = meters.some((m) =>
    ['hp', 'health', 'overall_health', 'base_hp', 'hit_points', 'stamina', 'exertion'].includes(
      m.id.toLowerCase()
    )
  );

  if (meters.length >= 2) s += 5;
  else if (meters.length === 1) {
    s += 3;
    gaps.push('Add a second setting-specific stat module (e.g. Infection, Radiation, Sanity, Fuel)');
  } else {
    gaps.push('Add 2–4 setting-specific stat meters (meters[])');
  }

  const withThresholds = meters.filter((m) => (m.thresholds?.length ?? 0) > 0).length;
  if (withThresholds >= 1) s += 4;
  else if (meters.length > 0) gaps.push('Add thresholds (rollMod/warnings) on custom meters');

  const withConsequence = meters.filter(
    (m) =>
      (m.onZero && m.onZero !== 'none') ||
      (m.onMax && m.onMax !== 'none') ||
      Boolean(m.hiddenUntilTriggered)
  ).length;
  if (withConsequence >= 1) s += 3;
  else if (meters.length > 0) {
    gaps.push('Wire onZero/onMax (e.g. drain_hp) or hiddenUntilTriggered on critical meters');
  }

  const withCustomIcon = meters.filter(
    (m) => m.icon && (m.icon.kind !== 'emoji' || m.icon.value !== '📊')
  ).length;
  const customSvgCount = [
    ...meters.map((m) => m.icon),
    ...(schema.weathers ?? []).map((w) => w.icon),
    ...(schema.inhabitants ?? []).map((i) => i.icon),
    ...(schema.facilities ?? []).map((f) => f.icon),
  ].filter((ic) => ic?.kind === 'svg' && ic.svg.includes('<svg')).length;
  if (meters.length === 0 || withCustomIcon === meters.length) s += 3;
  else {
    s += 1;
    const missingIconNames = meters
      .filter((m) => !m.icon || (m.icon.kind === 'emoji' && m.icon.value === '📊'))
      .map((m) => m.label)
      .slice(0, 3)
      .join(', ');
    gaps.push(`Give distinct SVG or emoji icons to meters: ${missingIconNames}`);
  }
  if (customSvgCount === 0 && (meters.length > 0 || (schema.inhabitants ?? []).length > 0)) {
    gaps.push('Optional visual polish: upgrade key inhabitant/meter icons to compact 24x24 inline SVGs for crisp 2D stage rendering');
  }

  // Semantic check: detect inverted polarity (e.g. Infection/Stress/Noise marked higher_good while onMax = drain_hp)
  const invertedMeters = meters.filter(
    (m) =>
      (m.polarity === 'higher_good' && m.onMax === 'drain_hp') ||
      (m.polarity === 'lower_good' && m.onZero === 'drain_hp')
  );
  if (invertedMeters.length > 0) {
    s = Math.max(0, s - Math.min(3, invertedMeters.length));
    const names = invertedMeters
      .slice(0, 3)
      .map((m) => `"${m.label}" (${m.id}: ${m.polarity === 'higher_good' ? 'use lower_good' : 'use higher_good'})`)
      .join(', ');
    gaps.push(`Inverted meter polarity on ${names}`);
  }

  if (redundantHp) {
    s = Math.max(0, s - 4);
    gaps.unshift('Remove redundant Health/HP meter (Overall Health 0–100 is always built-in)');
  }

  const score = Math.min(15, s);
  return {
    id: 'meters',
    label: 'Stat Modules',
    score,
    max: 15,
    status: score >= 12 ? 'rich' : score >= 6 ? 'partial' : 'missing',
    gaps,
  };
}

// 3. Living Rules & Automation (20 pts)
function auditRulesPillar(schema: WorldSchema): ScenarioScorePillar {
  let s = 0;
  const gaps: string[] = [];
  const rules = (schema.rules ?? []).filter((r) => r.enabled !== false);
  const meterIds = new Set((schema.meters ?? []).map((m) => m.id));
  const weatherIds = new Set((schema.weathers ?? []).map((w) => w.id));

  if (rules.length >= 3) s += 7;
  else if (rules.length >= 1) {
    s += 3;
    gaps.push(`Add more living rules (${rules.length} found; 3–6 creates rich emergent events)`);
  } else {
    gaps.push('Add 3+ living rules (rules[]) so the world reacts automatically');
  }

  const triggers = new Set(rules.map((r) => r.trigger));
  if (triggers.size >= 2) s += 5;
  else if (rules.length > 0) {
    s += 2;
    gaps.push('Use multiple rule triggers (e.g. on_tick + on_wound_inflicted / on_combat_round / on_enter_room)');
  }

  const hasAdvancedConds = rules.some((r) => hasNestedOrShelterCondition(r.conditions));
  if (hasAdvancedConds) s += 4;
  else if (rules.length > 0) {
    gaps.push('Use shelter/weather/day/flag or nested group conditions in rules');
  }

  const hasHintsOrToasts = rules.some(
    (r) => Boolean(r.narrativeHint) || r.actions.some((a) => a.kind === 'toast' || a.kind === 'set_flag')
  );
  if (hasHintsOrToasts) s += 4;
  else if (rules.length > 0) {
    gaps.push('Add toast() alerts, set_flag() milestones, or narrativeHint to rules');
  }

  // Pinpoint cross-reference & logic checks
  for (const r of rules) {
    if (r.trigger === 'on_tick' && (r.conditions?.length ?? 0) === 0) {
      s = Math.max(0, s - 2);
      gaps.push(`Rule "${r.name}" uses on_tick with empty conditions[] (fires unconditionally every tick)`);
    }
    const refs = { meterIds: [] as string[], weatherIds: [] as string[] };
    collectRuleConditionRefs(r.conditions ?? [], refs);
    for (const a of r.actions ?? []) {
      if (a.kind === 'adjust_meter' && a.meterId) refs.meterIds.push(a.meterId);
      if (a.kind === 'shift_weather' && a.weatherId) refs.weatherIds.push(a.weatherId);
    }
    for (const mid of refs.meterIds) {
      if (meterIds.size > 0 && !meterIds.has(mid)) {
        s = Math.max(0, s - 1);
        gaps.push(`Rule "${r.name}" references unknown meterId "${mid}"`);
      }
    }
    for (const wid of refs.weatherIds) {
      if (weatherIds.size > 0 && !weatherIds.has(wid) && !BUILTIN_WEATHER_IDS.has(wid)) {
        s = Math.max(0, s - 1);
        gaps.push(`Rule "${r.name}" references unknown weatherId "${wid}"`);
      }
    }
  }

  const score = Math.min(20, s);
  return {
    id: 'rules',
    label: 'Living Rules',
    score,
    max: 20,
    status: score >= 15 ? 'rich' : score >= 8 ? 'partial' : 'missing',
    gaps,
  };
}

// 4. Cast & Bestiary (15 pts)
function auditCastPillar(schema: WorldSchema): ScenarioScorePillar {
  let s = 0;
  const gaps: string[] = [];
  const cast = schema.inhabitants ?? [];
  const enemies = cast.filter((i) => i.faction === 'enemy' || i.faction === 'boss');
  const nonEnemies = cast.filter((i) => i.faction !== 'enemy' && i.faction !== 'boss');

  if (enemies.length >= 2) s += 4;
  else if (enemies.length === 1) {
    s += 2;
    gaps.push('Add at least 2 distinct enemy archetypes in inhabitants[]');
  } else {
    gaps.push('Add enemies to inhabitants[] so combat encounters feel bespoke');
  }

  if (nonEnemies.length >= 1) s += 3;
  else gaps.push('Add at least 1 friendly/merchant/neutral NPC in inhabitants[]');

  const missingAttackEffects = enemies.filter((e) => (e.attackEffects?.length ?? 0) === 0);
  if (enemies.length > 0 && missingAttackEffects.length === 0) s += 3;
  else if (enemies.length > 0 && missingAttackEffects.length < enemies.length) {
    s += 2;
    gaps.push(`Add attackEffects to enemies: ${missingAttackEffects.map((e) => e.name).slice(0, 3).join(', ')}`);
  } else if (enemies.length > 0) {
    gaps.push('Add attackEffects (e.g. bite/bleed/meter drain/flag) to enemies');
  }

  const missingDrops = enemies.filter((e) => (e.drops?.length ?? 0) === 0);
  if (enemies.length > 0 && missingDrops.length === 0) s += 3;
  else if (enemies.length > 0 && missingDrops.length < enemies.length) {
    s += 1;
    gaps.push(`Enemies missing defeat drops[]: ${missingDrops.map((e) => e.name).slice(0, 3).join(', ')}`);
  } else if (enemies.length > 0) {
    gaps.push(
      `Enemies missing defeat drops[] (itemName, chancePercent, moneyMin/Max): ${missingDrops
        .map((e) => e.name)
        .slice(0, 3)
        .join(', ')}`
    );
  }

  const withMovesOrDesc = cast.filter(
    (c) =>
      Boolean(c.description && c.description.length >= 15) &&
      (c.faction !== 'enemy' || (c.signatureMoves?.length ?? 0) > 0)
  ).length;
  if (cast.length > 0 && withMovesOrDesc >= Math.ceil(cast.length / 2)) s += 2;
  else if (cast.length > 0) gaps.push('Add signatureMoves and vivid descriptions on cast members');

  const score = Math.min(15, s);
  return {
    id: 'cast',
    label: 'Cast & Bestiary',
    score,
    max: 15,
    status: score >= 12 ? 'rich' : score >= 6 ? 'partial' : 'missing',
    gaps,
  };
}

// 5. Character Setup (15 pts)
function auditCharacterPillar(schema: WorldSchema): ScenarioScorePillar {
  let s = 0;
  const gaps: string[] = [];
  const occs = schema.occupations ?? [];
  if (occs.length >= 3) s += 4;
  else if (occs.length >= 1) {
    s += 2;
    gaps.push(`Add more custom occupations (${occs.length} found; 3–6 gives great variety)`);
  } else {
    gaps.push('Add 3–6 setting-specific occupations[]');
  }

  const profiles = schema.statProfiles ?? [];
  if (profiles.length >= 2) s += 3;
  else if (profiles.length === 1) {
    s += 1;
    gaps.push('Add at least 2 statProfiles[] presets');
  } else {
    gaps.push('Add 2–4 statProfiles[] (e.g. Bruiser, Scout, Specialist)');
  }

  const strengths = schema.traitPool?.strengths?.length ?? 0;
  const flaws = schema.traitPool?.flaws?.length ?? 0;
  if (strengths >= 3 && flaws >= 3) s += 4;
  else if (strengths > 0 || flaws > 0) {
    s += 2;
    gaps.push(`Expand traitPool (${strengths} strengths, ${flaws} flaws — aim for 3+ each)`);
  } else {
    gaps.push('Add curated traitPool (strengths & flaws) to prevent off-theme traits');
  }

  const starters = schema.starterItemPool ?? [];
  if (starters.length >= 6) {
    const uncommonCount = starters.filter((i) => i.tier === 'uncommon').length;
    const rareCount = starters.filter((i) => i.tier === 'rare').length;
    if (uncommonCount >= 1 && rareCount >= 1) {
      s += 4;
    } else {
      s += 2;
      gaps.push(
        `starterItemPool has ${starters.length - uncommonCount - rareCount} common, ${uncommonCount} uncommon, ${rareCount} rare — add uncommon & rare tiers for Greed-to-Dice`
      );
    }
  } else if (starters.length >= 1) {
    s += 2;
    gaps.push(`Expand starterItemPool (${starters.length} found; 6–12 across common/uncommon/rare powers Greed-to-Dice)`);
  } else {
    gaps.push('Add starterItemPool (6–12 common/uncommon/rare items for Greed-to-Dice startup)');
  }

  const score = Math.min(15, s);
  return {
    id: 'character',
    label: 'Character Setup',
    score,
    max: 15,
    status: score >= 12 ? 'rich' : score >= 6 ? 'partial' : 'missing',
    gaps,
  };
}

// 6. Weather, Economy & Loot (10 pts)
function auditEconomyPillar(schema: WorldSchema): ScenarioScorePillar {
  let s = 0;
  const gaps: string[] = [];
  const weathers = schema.weathers ?? [];
  if (weathers.length >= 3) s += 3;
  else if (weathers.length >= 1) {
    s += 1;
    gaps.push(`Add 3+ custom weathers[] (${weathers.length} found) with distinct temperatures/wetness`);
  } else {
    gaps.push('Add custom weathers[] tailored to this world');
  }

  const items = schema.customItems ?? [];
  if (items.length >= 3) s += 3;
  else if (items.length >= 1) {
    s += 1;
    gaps.push(`Add 3+ customItems[] (${items.length} found — ideally with meterDeltas to counter custom meters)`);
  } else {
    gaps.push('Add customItems[] for scavenging and traders');
  }

  const recipes = schema.customRecipes ?? [];
  if (recipes.length >= 2) s += 3;
  else if (recipes.length === 1) {
    s += 1;
    gaps.push('Add 2+ customRecipes[] for setting-flavored crafting');
  } else {
    gaps.push('Add customRecipes[] so players can craft bespoke gear/remedies');
  }

  if (schema.currency?.name && schema.currency?.icon) s += 1;
  else gaps.push('Set currency name and emoji icon');

  // Food-Balance Doctor: when Stomach/Nutrients or Hydration is enabled, verify the scenario includes balanced food & drink sources
  const needsHunger = schema.coreNeeds?.hunger !== false;
  const needsThirst = schema.coreNeeds?.thirst !== false;
  if (needsHunger || needsThirst) {
    const allConsumables = [
      ...(schema.customItems ?? []),
      ...(schema.starterItemPool ?? []).map((st) => ({
        name: st.name,
        kind: st.kind ?? ('consumable' as const),
        tags: st.tags ?? [],
      })),
      ...(schema.customRecipes ?? []).map((r) => r.outputItem),
    ];
    if (allConsumables.length > 0) {
      let hasHydration = false;
      let hasCalories = false;
      let hasProtein = false;
      let hasVitaminC = false;

      for (const item of allConsumables) {
        const hay = `${item.name} ${(item.tags ?? []).join(' ')}`.toLowerCase();
        const nut: NutritionStats | undefined =
          'nutrition' in item ? (item.nutrition as NutritionStats | undefined) : undefined;
        if (
          item.kind === 'water' ||
          (nut && nut.thirstDelta < 0) ||
          /\b(water|drink|juice|tea|coffee|broth|soup|milk|soda|electrolyte|flask|bottle)\b/.test(hay)
        ) {
          hasHydration = true;
        }
        const prof = classifyFoodNutrientsLocal({
          name: item.name,
          kind: item.kind ?? 'consumable',
          tags: item.tags ?? [],
          nutrition: nut,
        });
        if (prof.calories >= 15) hasCalories = true;
        if (prof.protein >= 15) hasProtein = true;
        if (prof.vitaminC >= 15) hasVitaminC = true;
      }

      const missingNutrients: string[] = [];
      if (needsThirst && !hasHydration) missingNutrients.push('Hydration (water/drinks)');
      if (needsHunger && !hasCalories) missingNutrients.push('Calories (grains/rations/meals)');
      if (needsHunger && !hasProtein) missingNutrients.push('Protein (meat/jerky/beans/eggs)');
      if (needsHunger && !hasVitaminC) missingNutrients.push('Vitamin C (citrus/berries/greens/multivitamins)');

      if (missingNutrients.length > 0) {
        s = Math.max(0, s - Math.min(2, missingNutrients.length));
        gaps.push(
          `Incomplete food/nutrition balance — missing: ${missingNutrients.join(', ')}. Add balanced food/drink items in customItems[], starterItemPool[], or customRecipes[].`
        );
      }
    }
  }

  const score = Math.min(10, s);
  return {
    id: 'economy',
    label: 'Weather & Loot',
    score,
    max: 10,
    status: score >= 8 ? 'rich' : score >= 4 ? 'partial' : 'missing',
    gaps,
  };
}

// 7. Action Verbs & Tone (5 pts)
function auditFlavorPillar(schema: WorldSchema): ScenarioScorePillar {
  let s = 0;
  const gaps: string[] = [];
  if ((schema.customActions?.length ?? 0) >= 2) s += 3;
  else if ((schema.customActions?.length ?? 0) === 1) {
    s += 1;
    gaps.push('Add 2+ customActions[] verbs unique to this world');
  } else {
    gaps.push('Add customActions[] (setting-specific action verbs)');
  }

  if (schema.contentTone) s += 1;
  else gaps.push('Set contentTone (e.g. "grounded" | "gritty" | "cinematic" | "mature_18")');

  if (schema.fateToken?.name && schema.fateToken?.icon) s += 1;
  else gaps.push('Set fateToken name and emoji icon (e.g. "Fate Token" 🍀 or "Last Breath" 🕯️)');

  const score = Math.min(5, s);
  return {
    id: 'flavor',
    label: 'Verbs & Tone',
    score,
    max: 5,
    status: score >= 4 ? 'rich' : score >= 2 ? 'partial' : 'missing',
    gaps,
  };
}

// 8. Cleanliness & Validity (5 pts)
function auditHygienePillar(lintMeta?: { warnings?: string[]; repairs?: string[] }): ScenarioScorePillar {
  const warnCount = lintMeta?.warnings?.length ?? 0;
  const repairCount = lintMeta?.repairs?.length ?? 0;
  const penalty = Math.min(5, warnCount * 2 + Math.floor(repairCount / 2));
  const score = Math.max(0, 5 - penalty);
  const gaps: string[] = [];
  if (warnCount > 0) gaps.push(`Resolve ${warnCount} schema lint warning${warnCount === 1 ? '' : 's'}`);
  if (repairCount > 0) gaps.push(`${repairCount} auto-repair${repairCount === 1 ? '' : 's'} applied on paste`);

  return {
    id: 'cleanliness',
    label: 'Schema Hygiene',
    score,
    max: 5,
    status: score >= 4 ? 'rich' : score >= 2 ? 'partial' : 'missing',
    gaps,
  };
}

/**
 * Deterministic 100-point pinpoint scenario grader.
 * Guarantees Zero Silent Deductions: every pillar with `score < max` emits at least one concrete diagnostic.
 */
export function evaluateScenarioDepth(
  schema: WorldSchema,
  worldText?: {
    title?: string;
    setting?: string;
    openingScene?: string;
    location?: string;
  },
  lintMeta?: { warnings?: string[]; repairs?: string[] }
): ScenarioDepthReport {
  const pillars: ScenarioScorePillar[] = [
    auditStoryPillar(schema, worldText),
    auditMetersPillar(schema),
    auditRulesPillar(schema),
    auditCastPillar(schema),
    auditCharacterPillar(schema),
    auditEconomyPillar(schema),
    auditFlavorPillar(schema),
    auditHygienePillar(lintMeta),
  ].map((p) => {
    // Zero Silent Deductions invariant: never dock points without an actionable diagnostic
    if (p.score < p.max && p.gaps.length === 0) {
      return {
        ...p,
        gaps: [`Polish ${p.label} to reach ${p.max}/${p.max}`],
      };
    }
    return p;
  });

  const total = pillars.reduce((sum, p) => sum + p.score, 0);
  const grade: ScenarioScoreGrade =
    total >= 90 ? 'S' : total >= 80 ? 'A' : total >= 65 ? 'B' : total >= 50 ? 'C' : 'D';

  const topGaps = [
    ...pillars.filter((p) => p.status !== 'rich' && p.gaps.length > 0),
    ...pillars.filter((p) => p.status === 'rich' && p.score < p.max && p.gaps.length > 0),
  ]
    .flatMap((p) => p.gaps.map((g) => `[${p.label} ${p.score}/${p.max}] ${g}`))
    .slice(0, 8);

  return {
    total,
    max: 100,
    grade,
    pillars,
    topGaps,
  };
}

/**
 * Generates a concise, creative follow-up prompt that asks the external LLM to pitch
 * setting-fitting ideas/hints and output an additive `{ "schema": { ... } }` merge patch
 * for any remaining pinpoint gaps (or expansion twists when already at 100/100).
 */
export function buildScoreUpgradePrompt(report: ScenarioDepthReport, worldTitle?: string): string {
  const imperfectPillars = [
    ...report.pillars.filter((p) => p.status !== 'rich' && p.gaps.length > 0),
    ...report.pillars.filter((p) => p.status === 'rich' && p.score < p.max && p.gaps.length > 0),
  ];
  const titleLabel = worldTitle?.trim() ? `"${worldTitle.trim()}"` : 'our ClankersRealm scenario';
  if (imperfectPillars.length === 0) {
    return `Our ClankersRealm scenario ${titleLabel} scored ${report.total}/100 (Rank ${report.grade})!
First, pitch 2–3 fun, setting-fitting expansion ideas (e.g., a new recurring NPC with a daily schedule & gift tastes, a chasing predator with \`pursuitSpeedMinutes\` + \`drops[]\`, a secret side goal, or a dramatic weather rule).
Then ask which idea I want — or if I say "add them", output a small additive \`\`\`json\`\`\` patch (\`{ "schema": { ... } }\`) so I can Merge it cleanly without overwriting anything we already built!`;
  }

  const bullets = imperfectPillars
    .flatMap((p) => p.gaps.slice(0, 2).map((g) => `- (${p.label} ${p.score}/${p.max}) ${g}`))
    .slice(0, 10)
    .join('\n');

  return `Great foundation for ${titleLabel}! ClankersRealm scored it ${report.total}/100 (Rank ${report.grade}).
Here are the exact pinpoint gaps to fix to reach 100/100:
${bullets}

First, suggest 2–3 quick, thematic ideas/hints for how to fill these gaps in ${titleLabel}, and then provide a small **additive** fenced \`\`\`json\`\`\` patch (\`{ "schema": { ... } }\`) I can **Merge** straight into my current World Mold (you only need to include the new/updated fields — ClankersRealm merges additively by \`id\` without deleting existing NPCs, traits, or rules!).

Reminders:
- Overall Health / Base HP (0–100) is already built-in — NEVER add a custom "Health" or "HP" meter.
- Use \`"polarity": "lower_good"\` for meters that hurt/kill at 100 (Infection, Stress, Radiation, Noise) and \`"polarity": "higher_good"\` for fuel/resources that hurt at 0.
- Include an emoji \`"icon": {"kind":"emoji","value":"..."}\` on every meter, weather, inhabitant, occupation, trait, customAction, and starterItem.`;
}
