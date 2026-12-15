import type {
  CampaignMapNode,
  CharacterSkills,
  GearItem,
  SkillId,
  WorldSchema,
} from '../../types/rpg';

export interface CraftIngredientSpec {
  label: string;
  /** Matches an item's name or tags (case-insensitive). */
  matchTags: string[];
  /** Optional minimum item condition or damaged clothing filter. */
  damagedClothingOnly?: boolean;
  /** If true, keeps the item (e.g., repairing a damaged garment in place instead of destroying it). */
  preserveAndRepair?: boolean;
}

export interface CraftRecipe {
  id: string;
  name: string;
  description: string;
  minutesSpent: number;
  xpSkill: SkillId;
  xpReward: number;
  minSkillLevel?: number;
  requiresHeat?: boolean;
  ingredients: CraftIngredientSpec[];
  buildOutput?: () => GearItem;
}

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).slice(-4)}-${Math.floor(Math.random() * 9999).toString(36)}`;
}

export const CRAFT_RECIPES: CraftRecipe[] = [
  {
    id: 'sterilized-bandage',
    name: 'Sterilized Bandage',
    description: 'Soak clean cloth or bandages in alcohol/antiseptic for sterile wound dressing.',
    minutesSpent: 6,
    xpSkill: 'firstAid',
    xpReward: 16,
    ingredients: [
      { label: 'Bandage / Ripped Sheets', matchTags: ['bandage', 'rag', 'sheet', 'gauze', 'cloth'] },
      { label: 'Alcohol / Antiseptic', matchTags: ['alcohol', 'antiseptic', 'disinfect', 'wipe'] },
    ],
    buildOutput: () => ({
      id: makeUid('craft-sband'),
      name: 'Sterilized Bandage',
      kind: 'medical',
      effect: 'heal',
      medicalAction: 'bandage',
      uses: 2,
      weightKg: 0.15,
      tags: ['medical', 'bandage', 'sterile', 'heal'],
    }),
  },
  {
    id: 'makeshift-splint',
    name: 'Makeshift Splint',
    description: 'Bind a rigid wood plank or pipe with cloth/tape to immobilize a fractured limb.',
    minutesSpent: 12,
    xpSkill: 'firstAid',
    xpReward: 20,
    ingredients: [
      { label: 'Wood Plank / Pipe', matchTags: ['wood', 'plank', 'pipe', 'branch', 'stick'] },
      { label: 'Ripped Sheets / Tape', matchTags: ['rag', 'sheet', 'bandage', 'tape', 'cloth'] },
    ],
    buildOutput: () => ({
      id: makeUid('craft-splint'),
      name: 'Makeshift Splint',
      kind: 'medical',
      effect: 'heal',
      medicalAction: 'splint',
      uses: 1,
      weightKg: 0.7,
      tags: ['medical', 'splint', 'brace', 'fracture'],
    }),
  },
  {
    id: 'improvised-prybar',
    name: 'Improvised Prybar',
    description: 'Wrap a scrap metal pipe with grip tape/cloth for prying locks and self-defense.',
    minutesSpent: 18,
    xpSkill: 'mechanics',
    xpReward: 24,
    ingredients: [
      { label: 'Scrap Metal / Pipe', matchTags: ['metal', 'pipe', 'scrap'] },
      { label: 'Duct Tape / Cloth', matchTags: ['tape', 'rag', 'sheet', 'cloth'] },
    ],
    buildOutput: () => ({
      id: makeUid('craft-pry'),
      name: 'Improvised Prybar',
      kind: 'weapon',
      effect: 'boost',
      bonus: 1,
      weightKg: 1.6,
      condition: 85,
      tags: ['crowbar', 'pry', 'weapon', 'tool', 'melee'],
    }),
  },
  {
    id: 'improvised-torch',
    name: 'Improvised Torch',
    description: 'Bind soaked rags around a wooden shaft for 2 hours of portable light & warmth.',
    minutesSpent: 10,
    xpSkill: 'mechanics',
    xpReward: 18,
    ingredients: [
      { label: 'Wood Plank / Stick', matchTags: ['wood', 'plank', 'stick', 'branch'] },
      { label: 'Ripped Sheets / Cloth', matchTags: ['rag', 'sheet', 'cloth', 'bandage'] },
      { label: 'Alcohol / Oil', matchTags: ['alcohol', 'antiseptic', 'oil', 'fuel'] },
    ],
    buildOutput: () => ({
      id: makeUid('craft-torch'),
      name: 'Improvised Torch',
      kind: 'light',
      effect: 'utility',
      weightKg: 0.6,
      condition: 100,
      equipped: false,
      lightMinutes: 120,
      tags: ['torch', 'light', 'fire', 'tool'],
    }),
  },
  {
    id: 'clean-boiled-water',
    name: 'Clean Boiled Water',
    description: 'Boil water at a heat source to make it safe to drink without risking illness.',
    minutesSpent: 15,
    xpSkill: 'mechanics',
    xpReward: 14,
    requiresHeat: true,
    ingredients: [{ label: 'Water Container', matchTags: ['water', 'canteen', 'bottle'] }],
    buildOutput: () => ({
      id: makeUid('craft-water'),
      name: 'Clean Boiled Water',
      kind: 'water',
      effect: 'utility',
      uses: 2,
      weightKg: 0.5,
      nutrition: { hungerDelta: 0, thirstDelta: -44, tainted: false },
      tags: ['water', 'drink', 'clean', 'boiled'],
    }),
  },
  {
    id: 'patch-clothing',
    name: 'Patch Damaged Clothing',
    description: 'Reinforce torn insulation & protection (+35% condition) using tape or cloth.',
    minutesSpent: 14,
    xpSkill: 'mechanics',
    xpReward: 18,
    ingredients: [
      {
        label: 'Damaged Clothing (<95%)',
        matchTags: ['clothing', 'jacket', 'coat', 'pants', 'jeans', 'hoodie', 'gloves'],
        damagedClothingOnly: true,
        preserveAndRepair: true,
      },
      { label: 'Duct Tape / Ripped Sheets', matchTags: ['tape', 'rag', 'sheet', 'cloth'] },
    ],
  },
];

function itemMatchesIngredient(item: GearItem, spec: CraftIngredientSpec): boolean {
  if (item.uses !== undefined && item.uses <= 0) return false;
  if (spec.damagedClothingOnly) {
    if (!item.clothing) return false;
    return (item.condition ?? 100) < 95;
  }
  // Never accidentally consume worn clothing as raw "cloth" ingredient
  if (item.clothing && item.equipped && !spec.preserveAndRepair) return false;

  const hay = `${item.name} ${item.tags.join(' ')}`.toLowerCase();
  return spec.matchTags.some((tok) => hay.includes(tok.toLowerCase()));
}

export interface RecipeEvaluation {
  recipe: CraftRecipe;
  canCraft: boolean;
  matchedItemIds: string[];
  missingReasons: string[];
}

export function evaluateCraftRecipe(
  recipe: CraftRecipe,
  gear: GearItem[],
  skills?: CharacterSkills | null,
  room?: Pick<CampaignMapNode, 'heatSource'> | null
): RecipeEvaluation {
  const missingReasons: string[] = [];
  const matchedItemIds: string[] = [];
  const usedIds = new Set<string>();

  if (recipe.requiresHeat && !room?.heatSource) {
    missingReasons.push('Needs heat source / camp fire');
  }

  const skillLevel = skills?.[recipe.xpSkill]?.level ?? 0;
  if (recipe.minSkillLevel && skillLevel < recipe.minSkillLevel) {
    missingReasons.push(`Requires ${recipe.xpSkill} Lv ${recipe.minSkillLevel}`);
  }

  for (const ing of recipe.ingredients) {
    const match = gear.find(
      (g) => !usedIds.has(g.id) && itemMatchesIngredient(g, ing)
    );
    if (match) {
      usedIds.add(match.id);
      matchedItemIds.push(match.id);
    } else {
      missingReasons.push(`Missing: ${ing.label}`);
    }
  }

  return {
    recipe,
    canCraft: missingReasons.length === 0,
    matchedItemIds,
    missingReasons,
  };
}

export function getAllCraftRecipes(schema?: WorldSchema | null): CraftRecipe[] {
  const custom = (schema?.customRecipes ?? []).map<CraftRecipe>((cr) => ({
    id: cr.id,
    name: cr.name,
    description: cr.description || `Craft ${cr.outputItem.name}.`,
    minutesSpent: cr.minutesSpent ?? 10,
    xpSkill: 'mechanics',
    xpReward: 16,
    requiresHeat: Boolean(cr.requiresHeat),
    ingredients: (cr.ingredientTags ?? []).map((tag) => ({
      label: tag.charAt(0).toUpperCase() + tag.slice(1).replace(/[-_]/g, ' '),
      matchTags: [tag],
    })),
    buildOutput: () => ({
      id: makeUid(`craft-${cr.id.slice(0, 8)}`),
      name: cr.outputItem.name,
      kind: cr.outputItem.kind,
      effect: cr.outputItem.effect,
      uses: cr.outputItem.uses,
      weightKg: cr.outputItem.weightKg ?? 0.3,
      tags: [...(cr.outputItem.tags ?? [])],
      ...(cr.outputItem.meterDeltas ? { meterDeltas: { ...cr.outputItem.meterDeltas } } : {}),
    }),
  }));
  const seen = new Set(custom.map((c) => c.id));
  return [...custom, ...CRAFT_RECIPES.filter((r) => !seen.has(r.id))];
}

export function listCraftableRecipes(
  gear: GearItem[],
  skills?: CharacterSkills | null,
  room?: Pick<CampaignMapNode, 'heatSource'> | null,
  schema?: WorldSchema | null
): RecipeEvaluation[] {
  return getAllCraftRecipes(schema).map((r) => evaluateCraftRecipe(r, gear, skills, room));
}

export interface CraftExecutionResult {
  ok: boolean;
  gear: GearItem[];
  craftedItem?: GearItem;
  repairedItemName?: string;
  consumedNames: string[];
  minutesSpent: number;
  xpSkill: SkillId;
  xpGained: number;
  summary: string;
  error?: string;
}

/**
 * Atomically executes a grounded crafting recipe, consuming 1 charge (or 1 durable material)
 * from each matched ingredient and producing the crafted item or garment repair.
 */
export function executeCraftRecipe(params: {
  recipeId: string;
  gear: GearItem[];
  skills?: CharacterSkills | null;
  room?: Pick<CampaignMapNode, 'heatSource'> | null;
  schema?: WorldSchema | null;
}): CraftExecutionResult {
  const recipe = getAllCraftRecipes(params.schema).find((r) => r.id === params.recipeId);
  if (!recipe) {
    return {
      ok: false,
      gear: params.gear,
      consumedNames: [],
      minutesSpent: 0,
      xpSkill: 'mechanics',
      xpGained: 0,
      summary: '',
      error: 'Recipe not found.',
    };
  }

  const evalRes = evaluateCraftRecipe(recipe, params.gear, params.skills, params.room);
  if (!evalRes.canCraft) {
    return {
      ok: false,
      gear: params.gear,
      consumedNames: [],
      minutesSpent: 0,
      xpSkill: recipe.xpSkill,
      xpGained: 0,
      summary: '',
      error: evalRes.missingReasons.join(' · '),
    };
  }

  const consumedNames: string[] = [];
  let repairedItemName: string | undefined;
  let nextGear = params.gear.map((g) => ({ ...g }));

  recipe.ingredients.forEach((ing, idx) => {
    const itemId = evalRes.matchedItemIds[idx];
    const targetIdx = nextGear.findIndex((g) => g.id === itemId);
    if (targetIdx < 0) return;
    const item = nextGear[targetIdx];

    if (ing.preserveAndRepair) {
      nextGear[targetIdx] = {
        ...item,
        condition: Math.min(100, (item.condition ?? 80) + 35),
      };
      repairedItemName = item.name;
      return;
    }

    consumedNames.push(item.name);
    if (item.uses !== undefined) {
      const rem = Math.max(0, item.uses - 1);
      if (rem <= 0) {
        nextGear.splice(targetIdx, 1);
      } else {
        nextGear[targetIdx] = { ...item, uses: rem };
      }
    } else {
      nextGear.splice(targetIdx, 1);
    }
  });

  let craftedItem: GearItem | undefined;
  if (recipe.buildOutput) {
    craftedItem = recipe.buildOutput();
    nextGear = [...nextGear, craftedItem];
  }

  const summary = repairedItemName
    ? `Patched ${repairedItemName} (+35% condition) using ${consumedNames.join(', ')}.`
    : `Crafted ${craftedItem?.name || recipe.name} from ${consumedNames.join(' + ')}.`;

  return {
    ok: true,
    gear: nextGear,
    craftedItem,
    repairedItemName,
    consumedNames,
    minutesSpent: recipe.minutesSpent,
    xpSkill: recipe.xpSkill,
    xpGained: recipe.xpReward,
    summary,
  };
}

/**
 * Engine-Law verifier for LLM-adjudicated improvised crafting (`CRAFT: OutputName | Ing1 + Ing2`).
 * Guarantees every listed ingredient actually exists in `gear` before consuming it atomically.
 */
export function applyImprovisedCraft(params: {
  gear: GearItem[];
  outputName: string;
  ingredientNames: string[];
}): { ok: boolean; gear: GearItem[]; craftedItem?: GearItem; summary: string } {
  const cleanOut = params.outputName.trim().slice(0, 38);
  if (cleanOut.length < 3 || params.ingredientNames.length === 0) {
    return { ok: false, gear: params.gear, summary: '' };
  }

  const nextGear = params.gear.map((g) => ({ ...g }));
  const matchedIndices: number[] = [];

  for (const rawIng of params.ingredientNames.slice(0, 3)) {
    const q = rawIng.trim().toLowerCase();
    if (q.length < 2) continue;
    const idx = nextGear.findIndex(
      (g, i) =>
        !matchedIndices.includes(i) &&
        !(g.clothing && g.equipped) &&
        (g.name.toLowerCase().includes(q) || g.tags.some((t) => q.includes(t.toLowerCase())))
    );
    if (idx < 0) {
      return { ok: false, gear: params.gear, summary: '' };
    }
    matchedIndices.push(idx);
  }

  if (matchedIndices.length === 0) {
    return { ok: false, gear: params.gear, summary: '' };
  }

  const usedNames: string[] = [];
  // Process in descending index order so splice never shifts earlier indices
  for (const idx of [...matchedIndices].sort((a, b) => b - a)) {
    const item = nextGear[idx];
    usedNames.push(item.name);
    if (item.uses !== undefined && item.uses > 1) {
      nextGear[idx] = { ...item, uses: item.uses - 1 };
    } else {
      nextGear.splice(idx, 1);
    }
  }

  const lowerOut = cleanOut.toLowerCase();
  const isLight = /\b(torch|lamp|lantern|flare)\b/.test(lowerOut);
  const isMedical = /\b(bandage|splint|tourniquet|poultice|salve|compress)\b/.test(lowerOut);
  const craftedItem: GearItem = {
    id: makeUid('imp-craft'),
    name: cleanOut,
    kind: isLight ? 'light' : isMedical ? 'medical' : 'tool',
    effect: isMedical ? 'heal' : 'boost',
    ...(isMedical
      ? { medicalAction: /splint/.test(lowerOut) ? 'splint' : 'bandage', uses: 1 }
      : isLight
        ? { lightMinutes: 90, equipped: false }
        : { bonus: 1, condition: 80 }),
    weightKg: 0.8,
    tags: cleanOut
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
      .slice(0, 5),
  };

  nextGear.push(craftedItem);
  return {
    ok: true,
    gear: nextGear,
    craftedItem,
    summary: `Improvised ${craftedItem.name} from ${usedNames.reverse().join(' + ')}.`,
  };
}
