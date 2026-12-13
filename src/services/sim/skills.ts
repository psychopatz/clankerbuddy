import type {
  CharacterSkills,
  GearItem,
  OccupationId,
  SkillId,
  WorldGenre,
} from '../../types/rpg';
import { toCoreGenreKey } from '../rpg/ruleset';

export interface SkillDefinition {
  id: SkillId;
  label: string;
  shortLabel: string;
  description: string;
}

export const SKILL_ORDER: SkillId[] = [
  'firstAid',
  'combat',
  'stealth',
  'scavenging',
  'mechanics',
  'endurance',
  'perception',
  'persuasion',
  'scouting',
];

export const SKILL_CATALOG: Record<SkillId, SkillDefinition> = {
  firstAid: {
    id: 'firstAid',
    label: 'First Aid',
    shortLabel: 'First Aid',
    description: 'Bandaging, disinfection, extracting glass/bullets, stitching & splinting.',
  },
  combat: {
    id: 'combat',
    label: 'Combat',
    shortLabel: 'Combat',
    description: 'Melee strikes, defense, grappling, and weapon handling under pressure.',
  },
  stealth: {
    id: 'stealth',
    label: 'Stealth & Footwork',
    shortLabel: 'Stealth',
    description: 'Moving quietly, avoiding encounters, climbing, and escaping hazards.',
  },
  scavenging: {
    id: 'scavenging',
    label: 'Scavenging',
    shortLabel: 'Scavenge',
    description: 'Finding usable supplies, hidden keys, and avoiding rummaging injuries.',
  },
  mechanics: {
    id: 'mechanics',
    label: 'Mechanics & Craft',
    shortLabel: 'Craft',
    description: 'Crafting gear, lockpicking, repairs, wiring, and jury-rigging tools.',
  },
  endurance: {
    id: 'endurance',
    label: 'Endurance',
    shortLabel: 'Endurance',
    description: 'Carry weight capacity, stamina management, and resisting cold/fatigue.',
  },
  perception: {
    id: 'perception',
    label: 'Perception',
    shortLabel: 'Percept.',
    description: 'Inspecting rooms, spotting hidden exits, traps, and solving physical puzzles.',
  },
  persuasion: {
    id: 'persuasion',
    label: 'Persuasion',
    shortLabel: 'Social',
    description: 'Negotiating with NPCs, calming panic, and bartering without violence.',
  },
  scouting: {
    id: 'scouting',
    label: 'Scouting',
    shortLabel: 'Scout',
    description: 'Very Hard reconnaissance — reading tracks, sounds, and threats beyond unentered passages.',
  },
};

const GENRE_OCCUPATION_LABELS: Record<'survival' | 'fantasy' | 'scifi' | 'horror', Record<OccupationId, string>> = {
  survival: {
    paramedic: 'Paramedic',
    ranger: 'Park Ranger',
    mechanic: 'Mechanic',
    security: 'Security Officer',
    archivist: 'Archivist / Investigator',
    drifter: 'Scavenger / Drifter',
  },
  fantasy: {
    paramedic: 'Field Apothecary',
    ranger: 'Wilds Ranger',
    mechanic: 'Artificer / Tinker',
    security: 'City Warden',
    archivist: 'Arcane Archivist',
    drifter: 'Wandering Drifter',
  },
  scifi: {
    paramedic: 'Bio-Med Tech',
    ranger: 'Frontier Pathfinder',
    mechanic: 'Systems Engineer',
    security: 'Tactical Enforcer',
    archivist: 'Data Investigator',
    drifter: 'Scrap Runner',
  },
  horror: {
    paramedic: 'Country Physician',
    ranger: 'Gamekeeper',
    mechanic: 'Clockmaker / Tinker',
    security: 'Constable',
    archivist: 'Occult Investigator',
    drifter: 'Vagrant',
  },
};

export function getGenreOccupationLabel(id: OccupationId, genre?: WorldGenre): string {
  const core = toCoreGenreKey(genre || 'survival');
  return GENRE_OCCUPATION_LABELS[core]?.[id] ?? OCCUPATION_PRESETS.find((o) => o.id === id)?.label ?? id;
}

export interface OccupationPreset {
  id: OccupationId;
  label: string;
  tagline: string;
  startingSkills: Partial<Record<SkillId, number>>;
  starterGear: () => GearItem[];
}

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).slice(-4)}-${Math.floor(Math.random() * 999).toString(36)}`;
}

function commonBaseClothes(): GearItem[] {
  return [
    {
      id: makeUid('cloth-jeans'),
      name: 'Denim Jeans',
      kind: 'clothing',
      effect: 'utility',
      weightKg: 0.9,
      condition: 100,
      equipped: true,
      clothing: {
        slot: 'legs',
        covers: ['Groin', 'UpperLeg_L', 'UpperLeg_R', 'LowerLeg_L', 'LowerLeg_R'],
        insulation: 42,
        waterproof: 20,
        protection: 28,
      },
      tags: ['clothing', 'pants', 'jeans', 'cloth'],
    },
    {
      id: makeUid('cloth-boots'),
      name: 'Leather Boots',
      kind: 'clothing',
      effect: 'utility',
      weightKg: 1.1,
      condition: 100,
      equipped: true,
      clothing: {
        slot: 'feet',
        covers: ['Foot_L', 'Foot_R'],
        insulation: 55,
        waterproof: 65,
        protection: 45,
      },
      tags: ['clothing', 'boots', 'shoes'],
    },
  ];
}

function commonWaterAndFood(): GearItem[] {
  return [
    {
      id: makeUid('water'),
      name: 'Water Canteen',
      kind: 'water',
      effect: 'utility',
      uses: 3,
      weightKg: 0.4,
      nutrition: { hungerDelta: 0, thirstDelta: -36 },
      tags: ['water', 'drink', 'canteen'],
    },
    {
      id: makeUid('food'),
      name: 'Dry Rations',
      kind: 'food',
      effect: 'utility',
      uses: 2,
      weightKg: 0.3,
      nutrition: { hungerDelta: -32, thirstDelta: 5, boredomDelta: -4 },
      tags: ['food', 'rations', 'eat'],
    },
  ];
}

export const OCCUPATION_PRESETS: OccupationPreset[] = [
  {
    id: 'paramedic',
    label: 'Paramedic',
    tagline: 'Trained in field trauma, triage, and calm crisis response.',
    startingSkills: { firstAid: 2, perception: 1, persuasion: 1 },
    starterGear: () => [
      {
        id: makeUid('cloth-emt'),
        name: 'EMT Windbreaker',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 1.0,
        condition: 100,
        equipped: true,
        clothing: {
          slot: 'torso',
          covers: ['Torso_Upper', 'Torso_Lower', 'UpperArm_L', 'UpperArm_R', 'ForeArm_L', 'ForeArm_R'],
          insulation: 52,
          waterproof: 72,
          protection: 24,
        },
        tags: ['clothing', 'jacket', 'cloth'],
      },
      ...commonBaseClothes(),
      {
        id: makeUid('med-band'),
        name: 'Sterile Bandages',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'bandage',
        uses: 3,
        weightKg: 0.15,
        tags: ['medical', 'bandage', 'sterile', 'heal'],
      },
      {
        id: makeUid('med-alc'),
        name: 'Antiseptic Wipes',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'disinfect',
        uses: 3,
        weightKg: 0.1,
        tags: ['medical', 'alcohol', 'disinfect', 'antiseptic'],
      },
      {
        id: makeUid('med-twz'),
        name: 'Surgical Tweezers',
        kind: 'medical',
        effect: 'utility',
        medicalAction: 'extract',
        weightKg: 0.1,
        tags: ['medical', 'tweezers', 'extract', 'tool'],
      },
      ...commonWaterAndFood(),
    ],
  },
  {
    id: 'ranger',
    label: 'Park Ranger',
    tagline: 'Cold-weather endurance, foraging, and wilderness navigation.',
    startingSkills: { endurance: 2, scavenging: 1, stealth: 1, scouting: 2 },
    starterGear: () => [
      {
        id: makeUid('cloth-fur'),
        name: 'Heavy Fur Jacket',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 2.1,
        condition: 100,
        equipped: true,
        clothing: {
          slot: 'torso',
          covers: ['Neck', 'Torso_Upper', 'Torso_Lower', 'UpperArm_L', 'UpperArm_R', 'ForeArm_L', 'ForeArm_R'],
          insulation: 88,
          waterproof: 58,
          protection: 42,
        },
        tags: ['clothing', 'jacket', 'fur', 'warm', 'coat'],
      },
      {
        id: makeUid('cloth-pack'),
        name: 'Hiking Backpack',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 0.8,
        condition: 100,
        equipped: true,
        clothing: {
          slot: 'back',
          covers: [],
          insulation: 6,
          waterproof: 40,
          protection: 8,
          carryBonusKg: 8,
        },
        tags: ['backpack', 'bag', 'container'],
      },
      ...commonBaseClothes(),
      {
        id: makeUid('light-flash'),
        name: 'Hand Flashlight',
        kind: 'light',
        effect: 'utility',
        weightKg: 0.4,
        condition: 100,
        equipped: false,
        lightMinutes: 180,
        tags: ['flashlight', 'light', 'tool'],
      },
      {
        id: makeUid('med-band'),
        name: 'Clean Bandages',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'bandage',
        uses: 2,
        weightKg: 0.15,
        tags: ['medical', 'bandage', 'heal'],
      },
      ...commonWaterAndFood(),
    ],
  },
  {
    id: 'mechanic',
    label: 'Mechanic',
    tagline: 'Hands-on fabrication, lock bypass, and rugged workwear.',
    startingSkills: { mechanics: 2, scavenging: 1, endurance: 1 },
    starterGear: () => [
      {
        id: makeUid('cloth-work'),
        name: 'Canvas Work Jacket',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 1.5,
        condition: 100,
        equipped: true,
        clothing: {
          slot: 'torso',
          covers: ['Torso_Upper', 'Torso_Lower', 'UpperArm_L', 'UpperArm_R', 'ForeArm_L', 'ForeArm_R'],
          insulation: 56,
          waterproof: 38,
          protection: 46,
        },
        tags: ['clothing', 'jacket', 'canvas'],
      },
      {
        id: makeUid('cloth-gloves'),
        name: 'Leather Work Gloves',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 0.3,
        condition: 100,
        equipped: true,
        clothing: {
          slot: 'hands',
          covers: ['Hand_L', 'Hand_R'],
          insulation: 48,
          waterproof: 35,
          protection: 55,
        },
        tags: ['clothing', 'gloves', 'hands'],
      },
      ...commonBaseClothes(),
      {
        id: makeUid('tool-crow'),
        name: 'Steel Crowbar',
        kind: 'weapon',
        effect: 'boost',
        bonus: 1,
        weightKg: 2.0,
        condition: 100,
        tags: ['crowbar', 'pry', 'weapon', 'tool', 'melee'],
      },
      {
        id: makeUid('mat-tape'),
        name: 'Duct Tape',
        kind: 'material',
        effect: 'utility',
        uses: 3,
        weightKg: 0.25,
        tags: ['tape', 'craft', 'material', 'repair'],
      },
      ...commonWaterAndFood(),
    ],
  },
  {
    id: 'security',
    label: 'Security Officer',
    tagline: 'Close-quarters composure, defensive gear, and vigilance.',
    startingSkills: { combat: 2, perception: 1, endurance: 1 },
    starterGear: () => [
      {
        id: makeUid('cloth-vest'),
        name: 'Padded Patrol Jacket',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 1.8,
        condition: 100,
        equipped: true,
        clothing: {
          slot: 'torso',
          covers: ['Torso_Upper', 'Torso_Lower', 'UpperArm_L', 'UpperArm_R'],
          insulation: 54,
          waterproof: 55,
          protection: 58,
        },
        tags: ['clothing', 'jacket', 'vest', 'armor'],
      },
      ...commonBaseClothes(),
      {
        id: makeUid('wpn-baton'),
        name: 'Steel Baton',
        kind: 'weapon',
        effect: 'boost',
        bonus: 1,
        weightKg: 1.2,
        condition: 100,
        tags: ['baton', 'weapon', 'melee', 'combat'],
      },
      {
        id: makeUid('light-tac'),
        name: 'Duty Flashlight',
        kind: 'light',
        effect: 'utility',
        weightKg: 0.45,
        condition: 100,
        equipped: false,
        lightMinutes: 210,
        tags: ['flashlight', 'light', 'tool'],
      },
      {
        id: makeUid('med-band'),
        name: 'Trauma Bandage',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'bandage',
        uses: 2,
        weightKg: 0.15,
        tags: ['medical', 'bandage', 'heal'],
      },
      ...commonWaterAndFood(),
    ],
  },
  {
    id: 'archivist',
    label: 'Archivist / Investigator',
    tagline: 'Sharp eye for hidden clues, codes, and human motives.',
    startingSkills: { perception: 2, persuasion: 1, stealth: 1 },
    starterGear: () => [
      {
        id: makeUid('cloth-coat'),
        name: 'Wool Overcoat',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 1.7,
        condition: 100,
        equipped: true,
        clothing: {
          slot: 'torso',
          covers: ['Neck', 'Torso_Upper', 'Torso_Lower', 'UpperArm_L', 'UpperArm_R', 'ForeArm_L', 'ForeArm_R'],
          insulation: 74,
          waterproof: 35,
          protection: 28,
        },
        tags: ['clothing', 'coat', 'wool', 'warm'],
      },
      ...commonBaseClothes(),
      {
        id: makeUid('light-lantern'),
        name: 'Pocket Torchlight',
        kind: 'light',
        effect: 'utility',
        weightKg: 0.35,
        condition: 100,
        equipped: false,
        lightMinutes: 160,
        tags: ['flashlight', 'torch', 'light'],
      },
      {
        id: makeUid('misc-book'),
        name: 'Field Notebook',
        kind: 'misc' as GearItem['kind'] extends never ? never : 'tool',
        effect: 'utility',
        weightKg: 0.25,
        tags: ['book', 'read', 'journal', 'notes'],
      },
      {
        id: makeUid('med-band'),
        name: 'Clean Bandages',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'bandage',
        uses: 2,
        weightKg: 0.15,
        tags: ['medical', 'bandage', 'heal'],
      },
      ...commonWaterAndFood(),
    ],
  },
  {
    id: 'drifter',
    label: 'Scavenger / Drifter',
    tagline: 'Resourceful improviser who travels light and spots salvage.',
    startingSkills: { scavenging: 2, stealth: 1, mechanics: 1, scouting: 1 },
    starterGear: () => [
      {
        id: makeUid('cloth-hoodie'),
        name: 'Layered Hoodie',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 1.1,
        condition: 100,
        equipped: true,
        clothing: {
          slot: 'torso',
          covers: ['Head', 'Torso_Upper', 'Torso_Lower', 'UpperArm_L', 'UpperArm_R', 'ForeArm_L', 'ForeArm_R'],
          insulation: 58,
          waterproof: 25,
          protection: 22,
        },
        tags: ['clothing', 'hoodie', 'cloth'],
      },
      {
        id: makeUid('cloth-satchel'),
        name: 'Canvas Satchel',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 0.5,
        condition: 100,
        equipped: true,
        clothing: {
          slot: 'back',
          covers: [],
          insulation: 0,
          waterproof: 25,
          protection: 5,
          carryBonusKg: 5,
        },
        tags: ['bag', 'satchel', 'backpack'],
      },
      ...commonBaseClothes(),
      {
        id: makeUid('wpn-knife'),
        name: 'Pocket Knife',
        kind: 'weapon',
        effect: 'boost',
        bonus: 1,
        weightKg: 0.25,
        condition: 100,
        tags: ['knife', 'blade', 'tool', 'weapon', 'extract'],
      },
      {
        id: makeUid('med-rags'),
        name: 'Ripped Sheets',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'bandage',
        uses: 3,
        weightKg: 0.1,
        tags: ['medical', 'bandage', 'rag', 'sheet'],
      },
      ...commonWaterAndFood(),
    ],
  },
];

export function createInitialSkills(occupation?: OccupationId): CharacterSkills {
  const skills = {} as CharacterSkills;
  for (const id of SKILL_ORDER) {
    skills[id] = { level: 0, xp: 0 };
  }
  const preset = OCCUPATION_PRESETS.find((o) => o.id === occupation);
  if (preset) {
    for (const [k, lvl] of Object.entries(preset.startingSkills)) {
      const id = k as SkillId;
      if (skills[id] && typeof lvl === 'number') {
        skills[id] = { level: Math.max(0, Math.min(5, lvl)), xp: 0 };
      }
    }
  }
  return skills;
}

export function ensureCharacterSkills(
  skills: CharacterSkills | undefined | null,
  occupation?: OccupationId
): CharacterSkills {
  const base = createInitialSkills(occupation);
  if (!skills) return base;
  const out = {} as CharacterSkills;
  for (const id of SKILL_ORDER) {
    const cur = skills[id];
    out[id] = cur
      ? {
          level: Math.max(0, Math.min(5, Math.round(cur.level || 0))),
          xp: Math.max(0, Math.min(99, Math.round(cur.xp || 0))),
        }
      : base[id];
  }
  return out;
}

export function mapCategoryToSkill(category?: string | null): SkillId {
  const c = (category || '').toLowerCase();
  if (/(scout|recon|peek|survey)/.test(c)) return 'scouting';
  if (/(first|med|heal|triage|bandage|stitch|splint)/.test(c)) return 'firstAid';
  if (/(combat|fight|attack|strike|shoot|melee)/.test(c)) return 'combat';
  if (/(stealth|sneak|hide|athlet|climb|dodge|escape|flee)/.test(c)) return 'stealth';
  if (/(scavenge|loot|forage|search)/.test(c)) return 'scavenging';
  if (/(craft|tech|breach|mech|lock|repair|wire|hack)/.test(c)) return 'mechanics';
  if (/(social|persuad|bluff|negoti|intimidat|talk)/.test(c)) return 'persuasion';
  if (/(inspect|investigat|percept|clue|puzzle)/.test(c)) return 'perception';
  return 'endurance';
}

/**
 * Learn-by-doing XP award (100 XP per level, max level 5).
 */
export function awardSkillXp(
  skills: CharacterSkills,
  skillId: SkillId,
  xpGain: number
): { skills: CharacterSkills; leveledUp: boolean; newLevel: number } {
  const next = ensureCharacterSkills(skills);
  const cur = next[skillId];
  if (cur.level >= 5 || xpGain <= 0) {
    return { skills: next, leveledUp: false, newLevel: cur.level };
  }

  let totalXp = cur.xp + Math.round(xpGain);
  let level = cur.level;
  let leveledUp = false;

  while (totalXp >= 100 && level < 5) {
    totalXp -= 100;
    level += 1;
    leveledUp = true;
  }

  next[skillId] = {
    level,
    xp: level >= 5 ? 0 : totalXp,
  };
  return { skills: next, leveledUp, newLevel: level };
}
