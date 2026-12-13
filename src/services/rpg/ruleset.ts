import type {
  CharacterAbility,
  GearItem,
  WorldConfig,
  WorldGenre,
  WorldRuleset,
} from '../../types/rpg';

const GENRE_RULESETS: Record<WorldGenre, WorldRuleset> = {
  survival: {
    genre: 'survival',
    resourceLabel: 'Stamina',
    magicAllowed: false,
    statLabels: { body: 'Grit', mind: 'Scavenge', craft: 'Tech' },
  },
  fantasy: {
    genre: 'fantasy',
    resourceLabel: 'Mana',
    magicAllowed: true,
    statLabels: { body: 'Might', mind: 'Arcana', craft: 'Guile' },
  },
  scifi: {
    genre: 'scifi',
    resourceLabel: 'Charge',
    magicAllowed: false,
    statLabels: { body: 'Body', mind: 'Systems', craft: 'Tactics' },
  },
  horror: {
    genre: 'horror',
    resourceLabel: 'Resolve',
    magicAllowed: false,
    statLabels: { body: 'Nerve', mind: 'Insight', craft: 'Resourceful' },
  },
};

export function buildWorldRuleset(genre: WorldGenre): WorldRuleset {
  return {
    ...GENRE_RULESETS[genre],
    statLabels: { ...GENRE_RULESETS[genre].statLabels },
  };
}

export function inferWorldGenre(
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat'>
): WorldGenre {
  const hay = `${world.title} ${world.setting} ${world.location} ${world.sceneThreat}`.toLowerCase();

  if (
    /\b(magic|mage|wizard|spell|dragon|goblin|vampire|elf|dwarf|abbey|reliquary|kingdom|empire|sword|dagger|tavern|mana|arcane|cursed|citadel|alchemy|alchemist|fantasy|guild)\b/.test(
      hay
    )
  ) {
    return 'fantasy';
  }
  if (
    /\b(cyberpunk|megacorp|drone|netrunner|hacker|starship|orbital|space station|zero-g|saturn|hyperspace|airlock|mecha|android|laser|neon|2089|sprawl|fixer|sub-level|intercom|ai)\b/.test(
      hay
    )
  ) {
    return 'scifi';
  }
  if (
    /\b(lighthouse|victorian|haunted|ghost|exorcise|ritual|cult|asylum|occult|eldritch|whisper|nightmare|detective|mystery)\b/.test(
      hay
    )
  ) {
    return 'horror';
  }
  return 'survival';
}

export function resolveWorldRuleset(
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat' | 'ruleset'>
): WorldRuleset {
  if (world.ruleset && world.ruleset.genre && world.ruleset.resourceLabel) {
    return world.ruleset;
  }
  return buildWorldRuleset(inferWorldGenre(world));
}

const STARTER_GEAR_POOLS: Record<WorldGenre, GearItem[]> = {
  survival: [
    {
      id: 'gear-medkit',
      name: 'Field Bandages',
      kind: 'consumable',
      effect: 'heal',
      uses: 2,
      tags: ['heal', 'medkit', 'bandage', 'medical'],
    },
    {
      id: 'gear-multitool',
      name: 'Repair Kit',
      kind: 'tool',
      effect: 'boost',
      bonus: 1,
      tags: ['craft', 'repair', 'tool', 'wrench', 'wire', 'solder', 'lockpick'],
    },
    {
      id: 'gear-flare',
      name: 'Road Flare',
      kind: 'consumable',
      effect: 'calm_threat',
      uses: 2,
      tags: ['flare', 'light', 'distract', 'fire'],
    },
    {
      id: 'gear-crowbar',
      name: 'Heavy Crowbar',
      kind: 'weapon',
      effect: 'boost',
      bonus: 1,
      tags: ['weapon', 'melee', 'pry', 'combat', 'force'],
    },
  ],
  fantasy: [
    {
      id: 'gear-potion',
      name: 'Healing Draught',
      kind: 'consumable',
      effect: 'heal',
      uses: 2,
      tags: ['heal', 'potion', 'elixir', 'vial'],
    },
    {
      id: 'gear-blade',
      name: 'Iron Shortblade',
      kind: 'weapon',
      effect: 'boost',
      bonus: 1,
      tags: ['weapon', 'sword', 'dagger', 'blade', 'melee', 'combat'],
    },
    {
      id: 'gear-lantern',
      name: 'Warded Lantern',
      kind: 'tool',
      effect: 'calm_threat',
      uses: 2,
      tags: ['light', 'lantern', 'ward', 'torch', 'search'],
    },
    {
      id: 'gear-focus',
      name: 'Runed Focus',
      kind: 'tool',
      effect: 'boost',
      bonus: 1,
      tags: ['magic', 'arcane', 'staff', 'wand', 'spell'],
    },
  ],
  scifi: [
    {
      id: 'gear-stim',
      name: 'Nano-Stim Patch',
      kind: 'consumable',
      effect: 'heal',
      uses: 2,
      tags: ['heal', 'medkit', 'stim', 'medical'],
    },
    {
      id: 'gear-deck',
      name: 'Bypass Deck',
      kind: 'tool',
      effect: 'boost',
      bonus: 1,
      tags: ['hack', 'tech', 'cyber', 'bypass', 'override', 'terminal', 'tool'],
    },
    {
      id: 'gear-emp',
      name: 'Micro-EMP Charge',
      kind: 'consumable',
      effect: 'calm_threat',
      uses: 2,
      tags: ['emp', 'jam', 'drone', 'tech', 'distract'],
    },
    {
      id: 'gear-sidearm',
      name: 'Stun Sidearm',
      kind: 'weapon',
      effect: 'boost',
      bonus: 1,
      tags: ['weapon', 'pistol', 'gun', 'sidearm', 'ranged', 'combat'],
    },
  ],
  horror: [
    {
      id: 'gear-firstaid',
      name: 'First-Aid Pouch',
      kind: 'consumable',
      effect: 'heal',
      uses: 2,
      tags: ['heal', 'bandage', 'medkit', 'medical'],
    },
    {
      id: 'gear-flashlight',
      name: 'Brass Flashlight',
      kind: 'tool',
      effect: 'boost',
      bonus: 1,
      tags: ['light', 'lantern', 'search', 'investigate', 'tool'],
    },
    {
      id: 'gear-salt',
      name: 'Chalk & Salt Vial',
      kind: 'consumable',
      effect: 'calm_threat',
      uses: 2,
      tags: ['ward', 'salt', 'occult', 'protect'],
    },
  ],
};

const STARTER_ABILITY_POOLS: Record<WorldGenre, CharacterAbility[]> = {
  survival: [
    {
      id: 'ab-juryrig',
      name: 'Jury-Rig',
      kind: 'skill',
      cost: 1,
      category: 'Survival & Craft',
      bonus: 1,
      effect: 'progress',
      tags: ['craft', 'repair', 'fix', 'build', 'wire', 'tech'],
    },
    {
      id: 'ab-triage',
      name: 'Field Triage',
      kind: 'skill',
      cost: 1,
      category: 'Support',
      bonus: 1,
      effect: 'heal',
      tags: ['heal', 'stabilize', 'medic', 'patch', 'treat'],
    },
    {
      id: 'ab-scramble',
      name: 'Adrenaline Dash',
      kind: 'skill',
      cost: 1,
      category: 'Athletics',
      bonus: 1,
      effect: 'boost',
      tags: ['run', 'dodge', 'climb', 'dive', 'sprint', 'escape'],
    },
  ],
  fantasy: [
    {
      id: 'ab-emberbolt',
      name: 'Ember Bolt',
      kind: 'spell',
      cost: 1,
      category: 'Combat',
      bonus: 2,
      effect: 'boost',
      tags: ['magic', 'spell', 'fire', 'bolt', 'blast', 'attack', 'cast'],
    },
    {
      id: 'ab-mend',
      name: 'Soothing Mend',
      kind: 'spell',
      cost: 1,
      category: 'Support',
      bonus: 1,
      effect: 'heal',
      tags: ['magic', 'spell', 'heal', 'mend', 'cure', 'cast'],
    },
    {
      id: 'ab-feint',
      name: 'Shadow Feint',
      kind: 'skill',
      cost: 1,
      category: 'Stealth',
      bonus: 1,
      effect: 'calm_threat',
      tags: ['stealth', 'sneak', 'dodge', 'distract', 'parry'],
    },
  ],
  scifi: [
    {
      id: 'ab-breach',
      name: 'Signal Breach',
      kind: 'skill',
      cost: 1,
      category: 'Breach & Tech',
      bonus: 2,
      effect: 'progress',
      tags: ['hack', 'breach', 'override', 'jam', 'system', 'terminal'],
    },
    {
      id: 'ab-triage-tech',
      name: 'Trauma Stabilize',
      kind: 'skill',
      cost: 1,
      category: 'Support',
      bonus: 1,
      effect: 'heal',
      tags: ['heal', 'stabilize', 'medic', 'patch'],
    },
    {
      id: 'ab-overwatch',
      name: 'Tactical Cover',
      kind: 'skill',
      cost: 1,
      category: 'Combat',
      bonus: 1,
      effect: 'calm_threat',
      tags: ['cover', 'suppress', 'shoot', 'defend', 'shield'],
    },
  ],
  horror: [
    {
      id: 'ab-keeneye',
      name: 'Cold Deduction',
      kind: 'skill',
      cost: 1,
      category: 'Investigation',
      bonus: 2,
      effect: 'progress',
      tags: ['clue', 'inspect', 'search', 'deduce', 'investigate'],
    },
    {
      id: 'ab-steady',
      name: 'Steady Nerves',
      kind: 'perk',
      cost: 1,
      category: 'Support',
      bonus: 1,
      effect: 'calm_threat',
      tags: ['calm', 'brace', 'resist', 'rally', 'focus'],
    },
  ],
};

/**
 * Generates a balanced starter kit (2 gear items + 2 abilities) adapted to the scenario's
 * genre ruleset and lightly tailored to the player's persona keywords.
 */
export function createStarterLoadout(
  ruleset: WorldRuleset,
  persona = '',
  seedIndex = 0
): { gear: GearItem[]; abilities: CharacterAbility[] } {
  const gearPool = STARTER_GEAR_POOLS[ruleset.genre] || STARTER_GEAR_POOLS.survival;
  const abilityPool = STARTER_ABILITY_POOLS[ruleset.genre] || STARTER_ABILITY_POOLS.survival;
  const bio = persona.toLowerCase();

  // Always include 1 healing/survival consumable + 1 role tool/weapon
  const healItem = gearPool[0];
  const secondaryCandidates = gearPool.slice(1);
  let pickedSecondary = secondaryCandidates[seedIndex % secondaryCandidates.length];

  if (/\b(mage|wizard|witch|arcane|sorcerer)\b/.test(bio)) {
    pickedSecondary =
      secondaryCandidates.find((g) => g.tags.includes('magic')) ?? pickedSecondary;
  } else if (/\b(hack|tech|engineer|mechanic|deck|fixer)\b/.test(bio)) {
    pickedSecondary =
      secondaryCandidates.find((g) => g.tags.includes('tech') || g.tags.includes('craft')) ??
      pickedSecondary;
  } else if (/\b(soldier|gunner|knight|fighter|mercenary|guard)\b/.test(bio)) {
    pickedSecondary =
      secondaryCandidates.find((g) => g.kind === 'weapon') ?? pickedSecondary;
  }

  const gear: GearItem[] = [
    { ...healItem, tags: [...healItem.tags] },
    { ...pickedSecondary, tags: [...pickedSecondary.tags] },
  ];

  // Pick 2 distinct abilities
  const a1 = abilityPool[seedIndex % abilityPool.length];
  const a2 = abilityPool[(seedIndex + 1) % abilityPool.length];
  const abilities: CharacterAbility[] =
    a1.id === a2.id
      ? [{ ...a1, tags: [...a1.tags] }]
      : [
          { ...a1, tags: [...a1.tags] },
          { ...a2, tags: [...a2.tags] },
        ];

  return { gear, abilities };
}

/** Converts legacy string inventory entries into structured GearItems. */
export function upgradeLegacyInventory(items: string[]): GearItem[] {
  return items
    .map((raw, idx): GearItem | null => {
      const name = raw.trim();
      if (!name) return null;
      const lower = name.toLowerCase();
      const isHeal = /\b(medkit|bandage|potion|elixir|stim|heal|first-aid|herb|ration|food)\b/.test(
        lower
      );
      const isCalm = /\b(flare|smoke|emp|salt|ward|lantern|torch)\b/.test(lower);
      const isWeapon = /\b(gun|pistol|rifle|ak|sword|blade|dagger|knife|bow|crowbar|axe|spear)\b/.test(
        lower
      );
      return {
        id: `gear-legacy-${idx}-${lower.replace(/[^a-z0-9]+/g, '').slice(0, 12)}`,
        name,
        kind: isHeal ? 'consumable' : isWeapon ? 'weapon' : isCalm ? 'consumable' : 'tool',
        effect: isHeal ? 'heal' : isCalm ? 'calm_threat' : 'boost',
        ...(isHeal || isCalm ? { uses: 2 } : { bonus: 1 }),
        tags: lower.split(/[^a-z0-9]+/).filter((t) => t.length >= 2),
      };
    })
    .filter((x): x is GearItem => Boolean(x));
}

export function drawSceneRewardItem(ruleset: WorldRuleset, sceneNumber: number): GearItem {
  const pool = STARTER_GEAR_POOLS[ruleset.genre] || STARTER_GEAR_POOLS.survival;
  const base = pool[sceneNumber % pool.length];
  return {
    ...base,
    id: `${base.id}-s${sceneNumber}-${Date.now().toString(36).slice(-4)}`,
    tags: [...base.tags],
  };
}
