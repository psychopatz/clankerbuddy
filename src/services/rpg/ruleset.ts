import type {
  CharacterAbility,
  GearItem,
  WorldConfig,
  WorldGenre,
  WorldRuleset,
} from '../../types/rpg';

type CoreGenreKey = 'survival' | 'fantasy' | 'scifi' | 'horror';

const CORE_RULESETS: Record<CoreGenreKey, WorldRuleset> = {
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

export function toCoreGenreKey(genre: WorldGenre): CoreGenreKey {
  const g = String(genre || '').toLowerCase();
  if (/(fantasy|magic|wuxia|myth|arcane|medieval|sword|fae|alchem)/.test(g)) return 'fantasy';
  if (/(sci-?fi|cyber|space|mecha|punk|futur|orbital|neon|steam)/.test(g)) return 'scifi';
  if (/(horror|occult|eldritch|gothic|noir|mystery|thriller|victor)/.test(g)) return 'horror';
  return 'survival';
}

export function buildWorldRuleset(genre: WorldGenre): WorldRuleset {
  const core = CORE_RULESETS[toCoreGenreKey(genre)];
  return {
    ...core,
    genre: genre || core.genre,
    statLabels: { ...core.statLabels },
  };
}

export function inferWorldGenre(
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat' | 'schema'>
): WorldGenre {
  const rawHay = `${world.title} ${world.setting} ${world.location} ${world.sceneThreat}`.toLowerCase();
  // Strip negated motifs like "no-magic", "no magic", "no supernatural", "no sci-fi" BEFORE matching!
  const hay = rawHay
    .replace(/\bno[-\s]+(?:magic|supernatural|fantasy|sci[-\s]?fi|spells?|wizards?)\b/g, ' ')
    .replace(/\bwithout\s+(?:magic|supernatural|spells?)\b/g, ' ');

  if (/\b(zombie|outbreak|quarantine|infected|apocalypse|post-apocalyptic|wasteland|plague|virus|pandemic)\b/.test(hay)) {
    return 'survival';
  }
  if (/\b(steampunk|airship|skyship|clockwork|brass casino|steam engine|aether)\b/.test(hay)) {
    return 'steampunk';
  }
  if (/\b(wuxia|martial arts|qi|cultivation|sect|jianghu|monastery)\b/.test(hay)) {
    return 'wuxia';
  }
  if (/\b(noir|detective|syndicate|speakeasy|gumshoe|case file)\b/.test(hay)) {
    return 'noir';
  }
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
    /\b(lighthouse|victorian|haunted|ghost|exorcise|ritual|cult|asylum|occult|eldritch|whisper|nightmare|mystery)\b/.test(
      hay
    )
  ) {
    return 'horror';
  }
  return 'survival';
}

export function inferAdaptiveRuleset(
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat'>
): WorldRuleset {
  const genre = inferWorldGenre(world);
  if (genre === 'steampunk') {
    return {
      genre: 'steampunk',
      resourceLabel: 'Steam',
      magicAllowed: false,
      statLabels: { body: 'Brawn', mind: 'Aether', craft: 'Clockwork' },
    };
  }
  if (genre === 'wuxia') {
    return {
      genre: 'wuxia',
      resourceLabel: 'Qi',
      magicAllowed: true,
      statLabels: { body: 'Form', mind: 'Inner Qi', craft: 'Footwork' },
    };
  }
  if (genre === 'noir') {
    return {
      genre: 'noir',
      resourceLabel: 'Nerve',
      magicAllowed: false,
      statLabels: { body: 'Muscle', mind: 'Deduction', craft: 'Streetwise' },
    };
  }
  return buildWorldRuleset(genre);
}

export function resolveWorldRuleset(
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat' | 'ruleset' | 'schema'>
): WorldRuleset {
  const forbiddenText = [
    world.setting || '',
    ...(world.schema?.geography?.forbiddenMotifs ?? []),
  ]
    .join(' ')
    .toLowerCase();
  const magicForbidden = /\bno[-\s]+magic\b|\bno\s+supernatural\b|\bwithout\s+magic\b/.test(
    forbiddenText
  );

  if (
    world.ruleset &&
    typeof world.ruleset.genre === 'string' &&
    world.ruleset.genre.trim() &&
    typeof world.ruleset.resourceLabel === 'string' &&
    world.ruleset.resourceLabel.trim() &&
    world.ruleset.statLabels?.body &&
    world.ruleset.statLabels?.mind &&
    world.ruleset.statLabels?.craft
  ) {
    if (magicForbidden && world.ruleset.magicAllowed) {
      return buildWorldRuleset('survival');
    }
    return world.ruleset;
  }
  const inferred = inferAdaptiveRuleset(world);
  if (magicForbidden && inferred.magicAllowed) {
    return buildWorldRuleset('survival');
  }
  return inferred;
}

/** Baseline offline/fallback gear templates (only used when AI procedural generation is unavailable). */
const FALLBACK_GEAR_POOLS: Record<CoreGenreKey, GearItem[]> = {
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

const FALLBACK_ABILITY_POOLS: Record<CoreGenreKey, CharacterAbility[]> = {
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
 * Generates a balanced baseline kit adapted to the scenario's ruleset and persona keywords.
 */
export function createStarterLoadout(
  ruleset: WorldRuleset,
  persona = '',
  seedIndex = 0
): { gear: GearItem[]; abilities: CharacterAbility[] } {
  const coreKey = toCoreGenreKey(ruleset.genre);
  const gearPool = FALLBACK_GEAR_POOLS[coreKey] || FALLBACK_GEAR_POOLS.survival;
  const abilityPool = FALLBACK_ABILITY_POOLS[coreKey] || FALLBACK_ABILITY_POOLS.survival;
  const bio = persona.toLowerCase();

  const healItem = gearPool[0];
  const secondaryCandidates = gearPool.slice(1);
  let pickedSecondary = secondaryCandidates[Math.abs(seedIndex) % secondaryCandidates.length];

  if (/\b(mage|wizard|witch|arcane|sorcerer|qi|monk)\b/.test(bio)) {
    pickedSecondary =
      secondaryCandidates.find((g) => g.tags.includes('magic')) ?? pickedSecondary;
  } else if (/\b(hack|tech|engineer|mechanic|deck|fixer|clockwork|steam)\b/.test(bio)) {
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

  const a1 = abilityPool[Math.abs(seedIndex) % abilityPool.length];
  const a2 = abilityPool[Math.abs(seedIndex + 1) % abilityPool.length];
  const abilities: CharacterAbility[] = (a1.id === a2.id ? [a1] : [a1, a2]).map((a) => ({
    ...a,
    kind: a.kind === 'spell' && !ruleset.magicAllowed ? 'skill' : a.kind,
    tags: [...a.tags],
  }));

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

/**
 * Generates a context-flavored scene reward item grounded in the active location/scene
 * rather than repeating the exact same 3 names on long sessions.
 */
export function drawSceneRewardItem(
  ruleset: WorldRuleset,
  sceneNumber: number,
  locationHint = ''
): GearItem {
  const coreKey = toCoreGenreKey(ruleset.genre);
  const pool = FALLBACK_GEAR_POOLS[coreKey] || FALLBACK_GEAR_POOLS.survival;
  const base = pool[Math.abs(sceneNumber) % pool.length];
  const locWord = locationHint
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .find((w) => w.length >= 4 && !/^(the|from|near|with|this|that|area|zone|town)$/i.test(w));

  const flavorPrefixes = ['Salvaged', 'Stashed', 'Reinforced', 'Hidden', 'Fine'];
  const prefix = locWord && sceneNumber % 2 === 0 ? locWord : flavorPrefixes[sceneNumber % flavorPrefixes.length];
  const name = base.name.toLowerCase().includes(prefix.toLowerCase())
    ? base.name
    : `${prefix} ${base.name}`.slice(0, 32);

  return {
    ...base,
    id: `${base.id}-s${sceneNumber}-${Date.now().toString(36).slice(-4)}`,
    name,
    tags: [...base.tags],
  };
}
