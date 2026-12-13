import type { BodyPartId, CharacterSkills, GearItem } from '../../types/rpg';

export function getItemWeightKg(item: GearItem): number {
  if (typeof item.weightKg === 'number' && Number.isFinite(item.weightKg)) {
    const qty = item.uses !== undefined && item.kind !== 'tool' && item.kind !== 'weapon'
      ? Math.max(1, item.uses)
      : 1;
    // Worn clothing feels lighter on carry burden (PZ 0.3x worn weight)
    const wornMult = item.equipped && item.clothing ? 0.35 : 1.0;
    return Number((item.weightKg * qty * wornMult).toFixed(2));
  }
  if (item.kind === 'weapon') return 1.8;
  if (item.kind === 'clothing') return item.equipped ? 0.45 : 1.2;
  if (item.kind === 'tool') return 1.1;
  if (item.kind === 'water') return 1.0;
  if (item.kind === 'food' || item.kind === 'medical') return 0.35;
  if (item.kind === 'key') return 0.05;
  return 0.5;
}

export function getTotalCarryWeightKg(gear: GearItem[]): number {
  let total = 0;
  for (const item of gear) {
    total += getItemWeightKg(item);
  }
  return Number(total.toFixed(1));
}

export function getCarryCapacityKg(
  gear: GearItem[],
  skills?: CharacterSkills | null
): number {
  const endurance = skills?.endurance?.level ?? 0;
  let bonus = 0;
  for (const item of gear) {
    if (item.equipped && item.clothing?.carryBonusKg) {
      bonus += item.clothing.carryBonusKg;
    }
  }
  return Number((10 + endurance * 2 + bonus).toFixed(1));
}

/**
 * Returns aggregated physical protection (0..95) and highest-protection garment covering `partId`.
 */
export function getPartClothingProtection(
  gear: GearItem[],
  partId: BodyPartId
): { protection: number; item: GearItem | null } {
  let total = 0;
  let bestItem: GearItem | null = null;
  let bestVal = -1;

  for (const item of gear) {
    if (!item.equipped || !item.clothing) continue;
    if (!item.clothing.covers.includes(partId)) continue;
    const condScale = Math.max(0.25, (item.condition ?? 100) / 100);
    const eff = item.clothing.protection * condScale;
    total += eff;
    if (eff > bestVal) {
      bestVal = eff;
      bestItem = item;
    }
  }

  return {
    protection: Math.min(95, Math.round(total)),
    item: bestItem,
  };
}

/**
 * Returns aggregated thermal insulation (0..100) and waterproof rating (0..100) on `partId`.
 */
export function getPartThermalGear(
  gear: GearItem[],
  partId: BodyPartId
): { insulation: number; waterproof: number } {
  let ins = 0;
  let wp = 0;
  for (const item of gear) {
    if (!item.equipped || !item.clothing) continue;
    if (!item.clothing.covers.includes(partId)) continue;
    const condScale = Math.max(0.3, (item.condition ?? 100) / 100);
    ins += item.clothing.insulation * condScale;
    wp = Math.max(wp, item.clothing.waterproof * condScale);
  }
  return {
    insulation: Math.min(100, Math.round(ins)),
    waterproof: Math.min(100, Math.round(wp)),
  };
}

/**
 * Equips a clothing/backpack/light item, automatically unequipping any conflicting item on the same slot.
 */
export function toggleEquipItem(gear: GearItem[], itemId: string): {
  gear: GearItem[];
  toggledItem: GearItem | null;
  nowEquipped: boolean;
} {
  const target = gear.find((g) => g.id === itemId);
  if (!target || (!target.clothing && target.kind !== 'light')) {
    return { gear, toggledItem: null, nowEquipped: false };
  }

  const nextEquipped = !target.equipped;
  const targetSlot = target.clothing?.slot;

  const updated = gear.map((g) => {
    if (g.id === itemId) {
      return { ...g, equipped: nextEquipped };
    }
    if (nextEquipped && targetSlot && g.equipped && g.clothing?.slot === targetSlot) {
      return { ...g, equipped: false };
    }
    return g;
  });

  return {
    gear: updated,
    toggledItem: { ...target, equipped: nextEquipped },
    nowEquipped: nextEquipped,
  };
}

/**
 * Degrades a garment covering `partId` when it absorbs a blow, snag, or laceration.
 */
export function damageClothingOnPart(
  gear: GearItem[],
  itemId: string,
  wearDelta = 18
): GearItem[] {
  return gear.map((g) => {
    if (g.id !== itemId) return g;
    const nextCond = Math.max(0, (g.condition ?? 100) - wearDelta);
    return { ...g, condition: nextCond };
  });
}

/**
 * Tears a fabric garment into usable Ripped Sheets (makeshift bandages).
 */
export function tearClothingToRags(gear: GearItem[], itemId: string): {
  gear: GearItem[];
  createdItem: GearItem | null;
} {
  const idx = gear.findIndex((g) => g.id === itemId);
  if (idx < 0) return { gear, createdItem: null };
  const target = gear[idx];
  if (!target.clothing || target.clothing.slot === 'feet' || target.clothing.slot === 'back') {
    return { gear, createdItem: null };
  }

  const remaining = gear.filter((_, i) => i !== idx);
  const existingRagsIdx = remaining.findIndex((g) => g.name.toLowerCase() === 'ripped sheets');
  const ragCount = target.clothing.slot === 'torso' || target.clothing.slot === 'legs' ? 3 : 2;

  if (existingRagsIdx >= 0) {
    const existing = remaining[existingRagsIdx];
    const merged: GearItem = {
      ...existing,
      uses: (existing.uses ?? 1) + ragCount,
    };
    remaining[existingRagsIdx] = merged;
    return { gear: remaining, createdItem: merged };
  }

  const rags: GearItem = {
    id: `craft-rags-${Date.now().toString(36).slice(-4)}`,
    name: 'Ripped Sheets',
    kind: 'medical',
    effect: 'heal',
    medicalAction: 'bandage',
    uses: ragCount,
    weightKg: 0.1,
    tags: ['bandage', 'rag', 'cloth', 'medical', 'sheet'],
  };

  return {
    gear: [...remaining, rags],
    createdItem: rags,
  };
}
