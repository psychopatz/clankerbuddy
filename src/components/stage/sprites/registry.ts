/**
 * Modular Sprite Registry & Semantic Resolver for the Adventure 2D Stage.
 * Designed for easy extension and direct LLM scenario consumption:
 * scenarios can pass an explicit `spriteId` OR let `resolveObjectSpriteId()`
 * infer the exact vector asset from the object's label and category.
 */

export const OBJECT_SPRITE_IDS = [
  'debris',
  'pack',
  'medical_cabinet',
  'workbench',
  'locker',
  'console',
  'altar',
  'corpse',
  'vehicle',
  'crate',
] as const;

export type ObjectSpriteId = (typeof OBJECT_SPRITE_IDS)[number];

export function resolveObjectSpriteId(
  label: string,
  category?: string,
  explicitSpriteId?: string
): ObjectSpriteId {
  if (
    explicitSpriteId &&
    (OBJECT_SPRITE_IDS as readonly string[]).includes(explicitSpriteId)
  ) {
    return explicitSpriteId as ObjectSpriteId;
  }

  const text = `${label} ${category ?? ''}`.toLowerCase();

  if (/(debris|rubble|alcove|pile|wreck|collapse|trash|junk|scrap|ruin)/.test(text)) {
    return 'debris';
  }
  if (/(med|clinic|first\s*aid|pharm|drug|bandage|hospital|infirmary)/.test(text)) {
    return 'medical_cabinet';
  }
  if (/(pack|bag|satchel|duffel|pouch|knapsack|rucksack|luggage|suitcase)/.test(text)) {
    return 'pack';
  }
  if (/(locker|closet|wardrobe|safe|vault|cabinet|cupboard|fridge|refrigerator)/.test(text)) {
    return 'locker';
  }
  if (/(terminal|console|radio|computer|generator|server|panel|machine|battery|tech)/.test(text)) {
    return 'console';
  }
  if (/(altar|shrine|tome|pedestal|relic|rune|grimoire|statue|obelisk|cauldron)/.test(text)) {
    return 'altar';
  }
  if (/(corpse|body|skeleton|fallen|remains|bones|dead)/.test(text)) {
    return 'corpse';
  }
  if (/(car|van|truck|vehicle|jeep|ambulance|sedan|wagon|cart)/.test(text)) {
    return 'vehicle';
  }
  if (/(desk|bench|table|shelf|shelves|counter|drawer|rack|bookshelf|bar)/.test(text)) {
    return 'workbench';
  }
  return 'crate';
}
