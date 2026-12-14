import type {
  DecisionSettings,
  ImageSettings,
  LlmSettings,
  RagSettings,
  UiSettings,
  WorldConfig,
} from '../types/rpg';
import { createDefaultWorldSchema, guessMeterStyleLocal } from '../services/sim/worldSchema';

export const DEFAULT_GM_INSTRUCTIONS = `You are the Game Master of a grounded, realistic multiplayer tabletop simulation.
- Realism & causality: Write 2 tight, vivid in-world paragraphs (~120-180 words total) driven by concrete physical reality — time of day, weather, temperature, light/darkness, worn clothing, hunger/fatigue/boredom, and specific anatomical injuries. Never control player characters, never invent unowned items/magic, and NEVER mention or unlock hidden exits not listed in LIVE WORLD TRUTH.
- Split-party continuity: If players are in different rooms, narrate one concise paragraph per occupied room so every player's scene stays grounded and distinct.
- Honor settled facts & dice strictly: MISS causes concrete setbacks (wounds, noise, broken tools, hostile pressure), MIXED succeeds at a tangible cost, STRONG HIT succeeds cleanly, and CRITICAL creates decisive leverage.
- Immediately after the story paragraphs, output CHOICES: with 3 numbered moves scaled by your Nd6 difficulty gauge (1d6 Easy, 2d6 Standard, 3d6 Hard, 4d6 Brutal, 5d6-6d6 Extreme; or [SAFE]):
  1. [ROLL: 3d6 | Category] Bold physical, combat, or risky move grounded in the current room
  2. [ROLL: 2d6 | Category] Investigative, stealth, medical, or practical move (or [SAFE])
  3. [SAFE] Open-ended: short grounded hook inviting any custom move
- After CHOICES:, emit a compact DIRECTOR: block ONLY if state changed or was earned:
  DIRECTOR:
  PHASE: standard|breather|ambush|climax
  (Optional tags ONLY when applicable: WOUND_DETAIL: PartId | Vivid Wound Name | lodged object or none; CRAFT: OutputName | Ing1 + Ing2; TIME_MINS: N; NPC_STANCE: Name | hostile/wary/neutral/allied | note; PROGRESS: +1; ROOM_CLEARED: yes)`;

export interface WorldPreset {
  id: string;
  label: string;
  tagline: string;
  isCustom?: boolean;
  idea?: string;
  createdAt?: number;
  world: Pick<
    WorldConfig,
    | 'title'
    | 'setting'
    | 'openingScene'
    | 'gmInstructions'
    | 'memoryNotes'
    | 'location'
    | 'sceneThreat'
    | 'ruleset'
    | 'schema'
  >;
  openingChoices: {
    concrete: [string, string];
    openEndedHint: string;
  };
}

export const WORLD_PRESETS: WorldPreset[] = [
  {
    id: 'frostfall-outpost',
    label: 'Frostfall Outpost',
    tagline: 'Arctic blackout survival — hypothermia, fur layers, darkness & scavenged supplies.',
    world: {
      title: 'Frostfall Outpost',
      location: 'Shuttered Ranger Supply Depot',
      sceneThreat: 'Whiteout blizzard rolling in; generator fuel nearly dry; tracks outside the bay door',
      setting:
        'A remote Alaskan coastal research district cut off by a week-long whiteout and grid failure. Every hour outdoors drains core heat, darkness swallows unlit corridors, and neighboring shelters trade fuel, warm coats, and trauma kits.',
      openingScene:
        'Ice rime creeps across the inside of the Ranger Supply Depot windows while wind batters the corrugated roof. Beside the sputtering kerosene heater sit two half-empty jerrycans and a torn district map marking the coastal radio tower ten blocks north. Beyond the frost-caked glass, fresh bootprints lead away from a stalled snowcat.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Goal: Restore power or reach the coastal radio tower before the deep freeze locks the bay.\n- Conditions: Severe cold outdoors (-16°C); kerosene heater inside provides warmth.',
      schema: createDefaultWorldSchema({
        gmPersona: {
          id: 'iron-warden',
          name: 'The Frost Warden',
          icon: { kind: 'emoji', value: '❄️' },
          style: 'balanced',
          demeanor: 'Stark, atmospheric arctic survival referee — tracks cold, darkness, and fuel with crisp realism.',
        },
        contentTone: 'gritty',
        lootLore:
          'Alaskan coastal research gear — kerosene cans, thermal parkas, flare guns, snowshoes, MREs, hand warmers, and field radios. NO medieval weapons, NO sci-fi lasers.',
        fateToken: {
          name: 'Fate Tokens',
          icon: { kind: 'emoji', value: '🍀' },
          startingCount: 3,
          maxCount: 5,
        },
        coreNeeds: {
          hunger: true,
          thirst: true,
          fatigue: true,
          boredom: true,
          temperature: true,
          lethalMode: true,
        },
        uiTheme: {
          accentHex: '#38bdf8',
          heartIcon: { kind: 'emoji', value: '❄️' },
        },
        geography: {
          regionAnchor: 'Remote Alaskan Coastal Research District (Winter Blackout)',
          allowedPlaceTypes: [
            'Frozen Pier Warehouse',
            'Diesel Generator Shed',
            'Snowed-In Clinic',
            'Harbor Fuel Dock',
            'Coastal Radio Tower',
            'Icebreaker Drydock',
          ],
          forbiddenMotifs: ['No tropical jungles', 'No deserts', 'No medieval castles'],
          mapRoomCount: 10,
          mapMode: 'expedition',
        },
        currency: { name: 'Scrip', symbol: '§', icon: { kind: 'emoji', value: '🎟️' }, startingBalance: 45 },
        inhabitants: [
          {
            id: 'ff-trader-mara',
            name: 'Station Quartermaster Mara',
            faction: 'friendly',
            role: 'Fuel & Medical Trader',
            description: 'Bundled in an orange survival parka, rationing kerosene and trauma kits.',
            icon: { kind: 'emoji', value: '🧑‍🔧' },
          },
          {
            id: 'ff-frost-wolves',
            name: 'Frostbite Wolf Pack',
            faction: 'enemy',
            role: 'Pack Hunter',
            description: 'Gaunt white-furred wolves stalking the blizzard drifts.',
            icon: { kind: 'emoji', value: '🐺' },
            vitality: 3,
            threatLevel: 2,
            signatureMoves: ['Lunging Frostbite · Heavy', 'Circling Snow Flank · Quick'],
          },
          {
            id: 'ff-rime-bear',
            name: 'Apex Rime-Bear',
            faction: 'boss',
            role: 'Apex Predator',
            description: 'Massive ice-crusted grizzly guarding the northern radio ridge.',
            icon: { kind: 'emoji', value: '🐻‍❄️' },
            vitality: 6,
            threatLevel: 3,
            signatureMoves: ['Crushing Maul · Lethal', 'Blizzard Charge · Disrupt'],
          },
        ],
        statProfiles: [
          { id: 'icebreaker', label: 'Icebreaker (+2/0/+1)', stats: { body: 2, mind: 0, craft: 1 } },
          { id: 'field-medic', label: 'Field Medic (0/+2/+1)', stats: { body: 0, mind: 2, craft: 1 } },
          { id: 'trail-scout', label: 'Trail Scout (+1/+1/+1)', stats: { body: 1, mind: 1, craft: 1 } },
          { id: 'polar-tech', label: 'Polar Tech (-1/+1/+3)', stats: { body: -1, mind: 1, craft: 3 } },
        ],
        meters: [
          {
            ...guessMeterStyleLocal('Light'),
            id: 'light',
            label: 'Lantern Fuel',
            colorHex: '#fbbf24',
            icon: { kind: 'emoji', value: '🏮' },
            initial: 75,
            driftPerHour: -8,
            onZero: 'drain_hp',
            hpDrainPerHour: 18,
            onZeroLabel: 'Plunged into freezing pitch darkness!',
          },
        ],
        weathers: [
          {
            id: 'whiteout_blizzard',
            label: 'Whiteout Blizzard',
            description: 'Blinding snow and sub-zero gale winds outdoors.',
            accentHex: '#38bdf8',
            icon: { kind: 'emoji', value: '🌨️' },
            tempOffsetC: -22,
            wind: 80,
            wetnessPerHour: 14,
            ambienceStyle: 'storm',
          },
          {
            id: 'freezing_fog',
            label: 'Freezing Fog',
            description: 'Still, bitter sea mist coating metal in black ice.',
            accentHex: '#94a3b8',
            icon: { kind: 'emoji', value: '🌫️' },
            tempOffsetC: -12,
            wind: 22,
            wetnessPerHour: 8,
            ambienceStyle: 'wind',
          },
        ],
      }),
    },
    openingChoices: {
      concrete: [
        'Inspect the depot lockers and workbench to uncover routes and spare winter gear',
        'Step outside in your coat to follow the fresh bootprints toward the stalled snowcat',
      ],
      openEndedHint: 'Or talk to the scout warming by the heater, trade supplies, or check your layers',
    },
  },
  {
    id: 'ashen-arcana',
    label: 'Ashen Arcana',
    tagline: 'Low-magic dark fantasy with Mana, Blight, Mana Drain Mist, and warded relics.',
    world: {
      title: 'Ashen Arcana',
      location: 'Crossroads Tavern (Iron Marches)',
      sceneThreat: 'Moonrise deadline to retrieve the Bellwatch Abbey reliquary; Mana Drain Mist creeping in',
      setting:
        'The Iron Marches sit between the shattered Empire of Valen and the Ash Wastes. Ash falls like grey snow, ancient wards bleed Mana into the fog, and desperate guildmasters pay silver to clear cursed ruins.',
      openingScene:
        'Violet mist curls beneath the oak door of the Crossroads Tavern as grey ash patters against the shutters. A wax-sealed writ lies pinned to your table with a rusted dagger: *"Retrieve the reliquary from Bellwatch Abbey before moonrise. Two hundred silver, split as you please."* Behind the bar, the innkeeper watches the lantern flame flicker blue.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Contract: Retrieve the reliquary from Bellwatch Abbey before moonrise (200 silver).\n- Hazard: Mana Drain Mist siphons arcane energy outdoors.',
      schema: createDefaultWorldSchema({
        gmPersona: {
          id: 'ashen-chronicler',
          name: 'The Ashen Chronicler',
          icon: { kind: 'emoji', value: '🔮' },
          style: 'balanced',
          demeanor: 'Somber dark-fantasy storyteller — dwells on candlelight, ash, ancient oaths, and the price of magic.',
        },
        contentTone: 'gritty',
        lootLore:
          'Late-medieval borderland relics — silver coinage, iron blades, beeswax candles, salted rations, herbal salves, oil-cloaks, and warded charms. NO modern guns or electronics.',
        fateToken: {
          name: 'Fate Threads',
          icon: { kind: 'emoji', value: '🧵' },
          startingCount: 3,
          maxCount: 5,
        },
        coreNeeds: {
          hunger: true,
          thirst: true,
          fatigue: true,
          boredom: false,
          temperature: true,
          lethalMode: true,
        },
        uiTheme: {
          accentHex: '#818cf8',
          heartIcon: { kind: 'emoji', value: '🔮' },
        },
        afflictions: {
          toneHint: 'gritty medieval blades, arcane burns, and creeping blight corruption',
          archetypeLabels: {
            burn: 'Arcane Sear',
            bite: 'Blight Mark',
            deep_wound: 'Sundered Flesh',
          },
          treatmentLabels: {
            bandage: 'Apply Ward Wrap',
            disinfect: 'Cleanse Blight',
          },
        },
        geography: {
          regionAnchor: 'Iron Marches Borderlands — Ash-Choked Medieval Province',
          allowedPlaceTypes: [
            'Ruined Watchtower',
            'Flooded Crypt',
            'Apothecary Cart',
            'Bellwatch Cloister',
            'Bellwatch Abbey Sanctum',
          ],
          forbiddenMotifs: ['No modern highways', 'No skyscrapers', 'No sci-fi terminals'],
          mapRoomCount: 10,
          mapMode: 'expedition',
        },
        currency: { name: 'Silver', symbol: 'Ag ', icon: { kind: 'emoji', value: '🪙' }, startingBalance: 55 },
        meters: [
          guessMeterStyleLocal('Mana'),
          {
            ...guessMeterStyleLocal('Blight'),
            id: 'blight',
            label: 'Blight',
            colorHex: '#a3e635',
            icon: { kind: 'emoji', value: '☣️' },
            initial: 0,
            driftPerHour: -1,
            onMax: 'drain_hp',
            hpDrainPerHour: 12,
            onMaxLabel: 'Ash Blight Sapping Life',
          },
        ],
        inhabitants: [
          {
            id: 'inh-innkeeper-bram',
            name: 'Innkeeper Bram',
            faction: 'friendly',
            role: 'Crossroads tavern keeper & rumor broker',
            description: 'Keeps salt wards under the bar and knows which Abbey roads are flooded.',
            icon: { kind: 'emoji', value: '🍺' },
          },
          {
            id: 'inh-ash-ghoul',
            name: 'Ash-Caked Ghoul',
            faction: 'enemy',
            role: 'Crypt scavenger',
            description: 'Hunched, cinder-skinned prowler that lunges from damp stonework.',
            icon: { kind: 'emoji', value: '🧟' },
            vitality: 3,
            threatLevel: 2,
            signatureMoves: ['Cinder Claw', 'Grave Lunge', 'Choking Ash Spit'],
          },
          {
            id: 'inh-ward-wraith',
            name: 'Bellwatch Wraith',
            faction: 'boss',
            role: 'Sanctum guardian',
            description: 'Tattered relic-bound spirit wreathed in violet mana mist.',
            icon: { kind: 'emoji', value: '👻' },
            vitality: 5,
            threatLevel: 3,
            signatureMoves: ['Soul Siphon', 'Spectral Bell Toll', 'Arcane Rend'],
          },
        ],
        occupations: [
          {
            id: 'occ-hedge-mage',
            label: 'Hedge Arcanist',
            tagline: 'Wards, mist-reading & salvaged sigils.',
            startingSkills: { perception: 2, mechanics: 1, persuasion: 1 },
            starterGearNames: ['Charred Spell-Slate', 'Blue Mana Tonic'],
            icon: { kind: 'emoji', value: '🔮' },
          },
          {
            id: 'occ-iron-mercenary',
            label: 'Iron Marches Sellsword',
            tagline: 'Steel blades, shield work & road grit.',
            startingSkills: { combat: 2, endurance: 2 },
            starterGearNames: ['Notched Shortsword', 'Tarnished Heater Shield'],
            icon: { kind: 'emoji', value: '⚔️' },
          },
          {
            id: 'occ-plague-apothecary',
            label: 'Blight Apothecary',
            tagline: 'Herbal salves, triage & crypt lore.',
            startingSkills: { firstAid: 2, scavenging: 1, perception: 1 },
            starterGearNames: ['Silverleaf Purge Vial', 'Waxed Herb Satchel'],
            icon: { kind: 'emoji', value: '🧪' },
          },
          {
            id: 'occ-grave-scout',
            label: 'Relic Outrider',
            tagline: 'Quiet footsteps, lockpicks & ruin scouting.',
            startingSkills: { stealth: 2, scouting: 1, scavenging: 1 },
            starterGearNames: ['Iron Lockpick Roll', 'Hooded Oil-Cloak'],
            icon: { kind: 'emoji', value: '🗝️' },
          },
        ],
        statProfiles: [
          { id: 'prof-spellsword', label: 'Spellsword (+2/+1/0)', stats: { body: 2, mind: 1, craft: 0 } },
          { id: 'prof-arcanist', label: 'Arcanist (0/+2/+1)', stats: { body: 0, mind: 2, craft: 1 } },
          { id: 'prof-wanderer', label: 'Balanced (+1/+1/+1)', stats: { body: 1, mind: 1, craft: 1 } },
          { id: 'prof-bloodmage', label: 'Glass Cannon (-1/+3/+1)', stats: { body: -1, mind: 3, craft: 1 } },
        ],
        weathers: [
          {
            id: 'mana_drain_mist',
            label: 'Mana Drain Mist',
            description: 'Violet fog that steadily siphons Mana from anyone outdoors.',
            accentHex: '#a78bfa',
            icon: { kind: 'emoji', value: '🌫️' },
            tempOffsetC: -4,
            wind: 25,
            wetnessPerHour: 10,
            ambienceStyle: 'eerie',
            meterEffects: [{ meterId: 'mana', deltaPerHour: -16 }],
          },
          {
            id: 'ashfall',
            label: 'Grey Ashfall',
            description: 'Warm cinders drifting from the Ash Wastes.',
            accentHex: '#94a3b8',
            icon: { kind: 'emoji', value: '🌋' },
            tempOffsetC: 1,
            wind: 30,
            wetnessPerHour: 0,
            ambienceStyle: 'wind',
          },
        ],
        customItems: [
          {
            id: 'aa-mana-tonic',
            name: 'Blue Mana Tonic',
            kind: 'consumable',
            effect: 'utility',
            uses: 2,
            weightKg: 0.3,
            meterDeltas: { mana: 42 },
            baseValue: 22,
            tags: ['mana', 'tonic', 'potion', 'drink'],
          },
          {
            id: 'aa-blight-salve',
            name: 'Silverleaf Purge Vial',
            kind: 'consumable',
            effect: 'utility',
            uses: 2,
            weightKg: 0.25,
            meterDeltas: { blight: -35 },
            baseValue: 26,
            tags: ['blight', 'cure', 'medical', 'vial'],
          },
        ],
      }),
    },
    openingChoices: {
      concrete: [
        'Inspect the tavern noticeboard and cellar hatch for leads before stepping into the mist',
        'Press the nervous innkeeper about the blue lantern flame and what lies along the Abbey road',
      ],
      openEndedHint: 'Or trade with the road scout, drink a tonic, or head straight into the mist',
    },
  },
  {
    id: 'neon-syndicate',
    label: 'Neon Syndicate',
    tagline: 'Open-district cyberpunk sandbox — Heat, Street Cred, Acid Drizzle & black-market traders.',
    world: {
      title: 'Neon Syndicate',
      location: 'Helix Tower Rooftop Overlook',
      sceneThreat: 'Security shift rotates in 4 minutes; drone net active; Acid Drizzle corroding gear',
      setting:
        'New Manila Sprawl, 2089. Megacorps own the skyways while fixers run the flooded lower tiers. Live off the grid across interconnected neon alleys, clinics, and black-market stalls while juggling Heat and Street Cred.',
      openingScene:
        'Sodium streetlamps bleed orange across the wet rooftop overlooking Helix Bio-Logistics Tower. Acid drizzle hisses against your collar as your fixer crackles over comms: *"Security rotates in four minutes. Sub-level 3 holds the cold-storage courier drive—grab it, kill the tracker, or cut a deal with the street dealers downstairs."* Below, an armored delivery van reverses into the bay.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- District: New Manila Sprawl (Open Living Sandbox — 12 interconnected blocks).\n- Lead: Cold-storage courier drive inside Helix Tower Sub-level 3.',
      schema: createDefaultWorldSchema({
        gmPersona: {
          id: 'sprawl-gremlin',
          name: 'Neon Gremlin',
          icon: { kind: 'emoji', value: '🎲' },
          style: 'chaotic',
          demeanor: 'Slick, dry-witted cyberpunk noir narrator — loves sudden fixer twists, street deals, and high-voltage chases.',
        },
        contentTone: 'gritty',
        lootLore:
          '2089 cyberpunk sprawl tech — encrypted datashards, signal scramblers, shock batons, bio-foam injectors, kevlar rain-shells, and noodle rations. NO medieval magic or swords.',
        fateToken: {
          name: 'Glitch Charges',
          icon: { kind: 'emoji', value: '⚡' },
          startingCount: 3,
          maxCount: 5,
        },
        coreNeeds: {
          hunger: false,
          thirst: false,
          fatigue: true,
          boredom: false,
          temperature: true,
          lethalMode: false,
        },
        uiTheme: {
          accentHex: '#22d3ee',
          heartIcon: { kind: 'emoji', value: '⚡' },
          incapacitatedLabel: 'Flatlined (Trauma)',
          terminalLabel: 'Blacked Out',
        },
        geography: {
          regionAnchor: 'New Manila Sprawl 2089 — Neon Megacity & Flooded Lower Tiers',
          allowedPlaceTypes: [
            'Night Market Noodle Alley',
            'Back-Alley Ripper Clinic',
            'Flooded Transit Concourse',
            'Server Vault Corridor',
            'Black-Market Pawn Shop',
          ],
          forbiddenMotifs: ['No forests', 'No medieval villages', 'No snowy mountains'],
          mapRoomCount: 12,
          mapMode: 'sandbox',
        },
        currency: { name: 'Credits', symbol: '¤', icon: { kind: 'emoji', value: '💳' }, startingBalance: 80 },
        meters: [
          guessMeterStyleLocal('Heat'),
          guessMeterStyleLocal('Street Cred'),
        ],
        inhabitants: [
          {
            id: 'inh-fixer-kiko',
            name: 'Fixer Kiko',
            faction: 'friendly',
            role: 'Lower-tier broker & drone jammer',
            description: 'Runs a noodle-stall dead drop and trades bypass keys for clean intel.',
            icon: { kind: 'emoji', value: '🕶️' },
          },
          {
            id: 'inh-helix-drone',
            name: 'Helix Patrol Drone',
            faction: 'enemy',
            role: 'Automated rooftop sweeper',
            description: 'Quad-rotor security unit with a blinding stun-beam and flechette pod.',
            icon: { kind: 'emoji', value: '🤖' },
            vitality: 3,
            threatLevel: 2,
            signatureMoves: ['Stun-Beam Sweep', 'Flechette Burst', 'Heat-Tag Ping'],
          },
          {
            id: 'inh-chrome-enforcer',
            name: 'Syndicate Chrome Enforcer',
            faction: 'boss',
            role: 'Vault heavy',
            description: 'Sub-dermal plated merc carrying a shock baton and smart-pistol.',
            icon: { kind: 'emoji', value: '🦾' },
            vitality: 5,
            threatLevel: 3,
            signatureMoves: ['Shock-Baton Slam', 'Smart-Pistol Lock', 'Flashbang Breach'],
          },
        ],
        occupations: [
          {
            id: 'occ-netrunner',
            label: 'Sprawl Netrunner',
            tagline: 'Signal spoofing, cams & ICE cracking.',
            startingSkills: { mechanics: 2, stealth: 1, perception: 1 },
            starterGearNames: ['Signal Scrambler', 'Optic Bypass Cable'],
            icon: { kind: 'emoji', value: '💻' },
          },
          {
            id: 'occ-street-samurai',
            label: 'Chrome Merc',
            tagline: 'Close-quarters reflexes & heavy armor.',
            startingSkills: { combat: 2, endurance: 2 },
            starterGearNames: ['Collapsible Shock Baton', 'Kevlar Rain-Shell'],
            icon: { kind: 'emoji', value: '🦾' },
          },
          {
            id: 'occ-ripper-med',
            label: 'Back-Alley Ripper',
            tagline: 'Trauma patching, stims & cyberware triage.',
            startingSkills: { firstAid: 2, persuasion: 1, mechanics: 1 },
            starterGearNames: ['Bio-Foam Injector', 'Diagnostic Multitool'],
            icon: { kind: 'emoji', value: '💉' },
          },
          {
            id: 'occ-alley-broker',
            label: 'Night-Market Fixer',
            tagline: 'Street cred, negotiation & backdoor routes.',
            startingSkills: { persuasion: 2, scavenging: 1, scouting: 1 },
            starterGearNames: ['Encrypted Rep Chip', 'Burner Commlink'],
            icon: { kind: 'emoji', value: '🕶️' },
          },
        ],
        statProfiles: [
          { id: 'prof-runner', label: 'Ghost Runner (0/+1/+2)', stats: { body: 0, mind: 1, craft: 2 } },
          { id: 'prof-enforcer', label: 'Heavy Chrome (+2/0/+1)', stats: { body: 2, mind: 0, craft: 1 } },
          { id: 'prof-operator', label: 'All-Rounder (+1/+1/+1)', stats: { body: 1, mind: 1, craft: 1 } },
          { id: 'prof-overclock', label: 'Overclocked (-1/+1/+3)', stats: { body: -1, mind: 1, craft: 3 } },
        ],
        weathers: [
          {
            id: 'acid_drizzle',
            label: 'Acid Drizzle',
            description: 'Stinging industrial rain that slowly corrodes exposed outerwear.',
            accentHex: '#a3e635',
            icon: { kind: 'emoji', value: '🌧️' },
            tempOffsetC: 2,
            wind: 35,
            wetnessPerHour: 24,
            ambienceStyle: 'rain',
            garmentWearPerHour: 8,
          },
          {
            id: 'neon_smog',
            label: 'Neon Smog',
            description: 'Dense warm haze diffusing holo-billboards across the towers.',
            accentHex: '#22d3ee',
            icon: { kind: 'emoji', value: '🌆' },
            tempOffsetC: 4,
            wind: 15,
            wetnessPerHour: 0,
            ambienceStyle: 'scifi',
          },
        ],
        customItems: [
          {
            id: 'ns-scrambler',
            name: 'Signal Scrambler',
            kind: 'consumable',
            effect: 'utility',
            uses: 2,
            weightKg: 0.35,
            meterDeltas: { heat: -30 },
            baseValue: 28,
            tags: ['tech', 'scrambler', 'stealth'],
          },
          {
            id: 'ns-credchip',
            name: 'Encrypted Rep Chip',
            kind: 'consumable',
            effect: 'utility',
            uses: 1,
            weightKg: 0.05,
            meterDeltas: { street_cred: 25 },
            baseValue: 30,
            tags: ['cred', 'social', 'chip'],
          },
        ],
      }),
    },
    openingChoices: {
      concrete: [
        'Inspect the rooftop relay box to map access hatches and disable local drone sweeps',
        'Drop down toward the night-market alley to trade gear or hire a local runner',
      ],
      openEndedHint: 'Or improvise your own angle — spoof a badge, scavenge tech parts, or contact your fixer',
    },
  },
  {
    id: 'ash-and-rad',
    label: 'Ash & Rad',
    tagline: 'Nuclear winter wasteland — Radiation, Morale, reactive ☢️ Heart rule & bunker key puzzles.',
    world: {
      title: 'Ash & Rad',
      location: 'Shuttered Pharmacy (Sector 4)',
      sceneThreat: 'Nuclear Winter fallout outside; Geiger counter clicking; footsteps upstairs',
      setting:
        'Three winters after the grid burned. Radioactive snow coats the avenues, unmasked travel spikes Radiation fast, and scattered survivors trade clean boiled water, rad-meds, and salvaged coats.',
      openingScene:
        'Grey sleet taps against the boarded pharmacy storefront while your pocket dosimeter clicks twice a second. Inside, the air smells of damp plaster and bleach. A faded civil-defense map pins a working shortwave bunker six blocks north—and somewhere above the ceiling tiles, a heavy boot shifts.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Goal: Reach the civil-defense shortwave bunker six blocks north.\n- Hazard: Nuclear Winter outdoors raises Radiation (+14/hr) unless wearing a gas mask.',
      schema: createDefaultWorldSchema({
        gmPersona: {
          id: 'rad-warden',
          name: 'The Wasteland Warden',
          icon: { kind: 'emoji', value: '💀' },
          style: 'brutal',
          demeanor: 'Terse, unforgiving post-collapse realist — tracks Geiger clicks, clean water, and brutal scavenging odds.',
        },
        contentTone: 'gritty',
        lootLore:
          'Post-nuclear civil-defense salvage — iodine rad-tabs, gas mask filters, rebar clubs, canned soup, shortwave parts, and heavy wool coats. NO fantasy magic or sci-fi lasers.',
        fateToken: {
          name: 'Lucky Caps',
          icon: { kind: 'emoji', value: '🍀' },
          startingCount: 3,
          maxCount: 5,
        },
        coreNeeds: {
          hunger: true,
          thirst: true,
          fatigue: true,
          boredom: true,
          temperature: true,
          lethalMode: true,
        },
        uiTheme: {
          accentHex: '#84cc16',
          heartIcon: { kind: 'emoji', value: '💚' },
        },
        geography: {
          regionAnchor: 'Post-Collapse Coastal Metro District (Nuclear Winter)',
          allowedPlaceTypes: [
            'Flooded Metro Underpass',
            'Collapsed Hardware Store',
            'Boiler Room Shelter',
            'Civil-Defense Checkpoint',
            'Shortwave Bunker',
          ],
          forbiddenMotifs: ['No fantasy castles', 'No tropical islands', 'No space stations'],
          mapRoomCount: 12,
          mapMode: 'expedition',
        },
        currency: { name: 'Caps', symbol: '¢', icon: { kind: 'emoji', value: '🍾' }, startingBalance: 40 },
        meters: [
          {
            ...guessMeterStyleLocal('Radiation'),
            onMax: 'drain_hp',
            hpDrainPerHour: 10,
            onMaxLabel: 'Acute Radiation Sickness',
          },
          {
            ...guessMeterStyleLocal('Morale'),
            id: 'morale',
            label: 'Morale',
            colorHex: '#f59e0b',
            icon: { kind: 'emoji', value: '🔥' },
            initial: 70,
          },
        ],
        inhabitants: [
          {
            id: 'inh-doc-reyes',
            name: 'Doc Reyes',
            faction: 'friendly',
            role: 'Bunker medic & barter contact',
            description: 'Trades clean water and rad-tabs for copper wire and sealed food.',
            icon: { kind: 'emoji', value: '🩺' },
          },
          {
            id: 'inh-ash-raider',
            name: 'Maskless Ash-Raider',
            faction: 'enemy',
            role: 'Desperate scavenger',
            description: 'Coughing drifter armed with a rebar club looking for clean filters.',
            icon: { kind: 'emoji', value: '🪓' },
            vitality: 3,
            threatLevel: 2,
            signatureMoves: ['Rebar Swing', 'Ash-Blinding Kick', 'Desperate Tackle'],
          },
          {
            id: 'inh-irradiated-hound',
            name: 'Glowing Stalker Hound',
            faction: 'boss',
            role: 'Metro apex predator',
            description: 'Hairless, pale-eyed pack leader whose howl rattles the ceiling tiles.',
            icon: { kind: 'emoji', value: '🐺' },
            vitality: 5,
            threatLevel: 3,
            signatureMoves: ['Irradiated Bite', 'Pounce Pin', 'Feral Howl'],
          },
        ],
        statProfiles: [
          { id: 'prof-survivor', label: 'Hardy Survivor (+2/+1/0)', stats: { body: 2, mind: 1, craft: 0 } },
          { id: 'prof-scavenger', label: 'Ruins Scavenger (0/+1/+2)', stats: { body: 0, mind: 1, craft: 2 } },
          { id: 'prof-balanced', label: 'Balanced (+1/+1/+1)', stats: { body: 1, mind: 1, craft: 1 } },
        ],
        weathers: [
          {
            id: 'nuclear_winter',
            label: 'Nuclear Winter',
            description: 'Freezing radioactive ashfall spiking Radiation outdoors.',
            accentHex: '#84cc16',
            icon: { kind: 'emoji', value: '☢️' },
            tempOffsetC: -18,
            wind: 60,
            wetnessPerHour: 12,
            ambienceStyle: 'storm',
            meterEffects: [{ meterId: 'radiation', deltaPerHour: 14 }],
          },
          {
            id: 'grey_thaw',
            label: 'Grey Thaw',
            description: 'Cold overcast lull with lighter fallout.',
            accentHex: '#94a3b8',
            icon: { kind: 'emoji', value: '☁️' },
            tempOffsetC: -6,
            wind: 25,
            wetnessPerHour: 6,
            ambienceStyle: 'wind',
          },
        ],
        customItems: [
          {
            id: 'ar-radaway',
            name: 'Iodine Rad-Tabs',
            kind: 'consumable',
            effect: 'utility',
            uses: 2,
            weightKg: 0.1,
            meterDeltas: { radiation: -35 },
            baseValue: 24,
            tags: ['medical', 'rad', 'pills'],
          },
          {
            id: 'ar-gasmask',
            name: 'Filter Gas Mask',
            kind: 'clothing',
            effect: 'utility',
            weightKg: 0.6,
            condition: 90,
            equipped: false,
            clothing: {
              slot: 'head',
              covers: ['Head'],
              insulation: 35,
              waterproof: 80,
              protection: 25,
            },
            baseValue: 42,
            tags: ['gas_mask', 'mask', 'clothing', 'filter'],
          },
        ],
        rules: [
          {
            id: 'rule-rad-heart',
            name: 'Radiation Warning UI',
            enabled: true,
            trigger: 'on_tick',
            logic: 'ALL',
            conditions: [{ kind: 'meter', meterId: 'radiation', op: '>=', value: 65 }],
            actions: [
              { kind: 'set_ui_icon', target: 'heart', icon: { kind: 'emoji', value: '☢️' } },
              { kind: 'set_accent', colorHex: '#84cc16' },
            ],
          },
        ],
      }),
    },
    openingChoices: {
      concrete: [
        'Inspect the pharmacy storage cabinet and back stairwell before moving out',
        'Scavenge the behind-the-counter shelves for iodine tabs, bandages, or clean water',
      ],
      openEndedHint: 'Or call out to whoever is upstairs, check the scout trader, or barricade the glass',
    },
  },
  {
    id: 'blank-sandbox',
    label: 'Blank World Mold',
    tagline: 'Clean customizable canvas — add custom meters, rules, UI icons, weather & paste AI recipes.',
    world: {
      title: 'Untitled World',
      location: 'Starting Area',
      sceneThreat: 'Open exploration',
      setting: 'Describe your world, tone, geography, and rules here — or open World Mold Studio below.',
      openingScene: 'Set the opening scene where the players arrive and the story begins.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes: '',
      schema: createDefaultWorldSchema({
        geography: {
          regionAnchor: '',
          allowedPlaceTypes: [],
          forbiddenMotifs: [],
          mapRoomCount: 10,
          mapMode: 'sandbox',
        },
      }),
    },
    openingChoices: {
      concrete: [
        'Inspect the surrounding room for exits, clues, and usable supplies',
        'Speak with the nearest person or investigate the main landmark',
      ],
      openEndedHint: 'Or describe any custom action, dialogue, or crafting attempt',
    },
  },
];

export interface OpenAiEndpointPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  note: string;
}

export const OPENAI_ENDPOINT_PRESETS: OpenAiEndpointPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    note: 'Browser CORS supported. Great for free & paid RP models.',
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    note: 'Fast inference with OpenAI-compatible API.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    note: 'Official OpenAI Chat Completions endpoint.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    note: 'DeepSeek OpenAI-compatible API.',
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.2',
    note: 'Local Ollama (set OLLAMA_ORIGINS=* when hosted on Vercel).',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (Local)',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: '',
    note: 'Enable CORS in LM Studio local server settings.',
  },
  {
    id: 'koboldcpp',
    label: 'KoboldCpp (Local)',
    baseUrl: 'http://localhost:5001/v1',
    defaultModel: 'koboldcpp',
    note: 'Works locally or through a Cloudflare Tunnel URL.',
  },
];

export interface OnnxLlmModelPreset {
  id: string;
  label: string;
  sizeLabel: string;
  tier: 'Tiny' | 'Small' | 'Medium' | 'Large';
  recommendedDtype: 'q4f16' | 'q4' | 'q8';
  note: string;
}

export const ONNX_LLM_MODEL_PRESETS: OnnxLlmModelPreset[] = [
  {
    id: 'HuggingFaceTB/SmolLM2-135M-Instruct',
    label: 'SmolLM2 135M Instruct',
    sizeLabel: '~105 MB',
    tier: 'Tiny',
    recommendedDtype: 'q4',
    note: 'Fastest tiny model for CPU/WASM laptops & instant testing.',
  },
  {
    id: 'HuggingFaceTB/SmolLM2-360M-Instruct',
    label: 'SmolLM2 360M Instruct',
    sizeLabel: '~260 MB',
    tier: 'Tiny',
    recommendedDtype: 'q4',
    note: 'Ultra-lightweight fallback that runs smoothly on CPU/WASM.',
  },
  {
    id: 'onnx-community/LFM2-350M-ONNX',
    label: 'Liquid LFM2 350M',
    sizeLabel: '~250 MB',
    tier: 'Tiny',
    recommendedDtype: 'q4',
    note: 'Liquid AI hybrid model — very fast decoding on CPU/WASM.',
  },
  {
    id: 'onnx-community/Qwen2.5-0.5B-Instruct',
    label: 'Qwen2.5 0.5B Instruct',
    sizeLabel: '~380 MB',
    tier: 'Small',
    recommendedDtype: 'q4f16',
    note: 'Fast browser-native instruct model; great default for quick testing.',
  },
  {
    id: 'onnx-community/Qwen3-0.6B-ONNX',
    label: 'Qwen3 0.6B',
    sizeLabel: '~420 MB',
    tier: 'Small',
    recommendedDtype: 'q4f16',
    note: 'Newer Qwen3 0.6B architecture with crisp instruction following.',
  },
  {
    id: 'onnx-community/LFM2-700M-ONNX',
    label: 'Liquid LFM2 700M',
    sizeLabel: '~480 MB',
    tier: 'Small',
    recommendedDtype: 'q4f16',
    note: 'Fast storytelling & low memory usage on laptops and desktops.',
  },
  {
    id: 'onnx-community/Llama-3.2-1B-Instruct-ONNX',
    label: 'Llama 3.2 1B Instruct',
    sizeLabel: '~750 MB',
    tier: 'Medium',
    recommendedDtype: 'q4f16',
    note: 'Solid RP narration quality for WebGPU PCs acting as Server Manager.',
  },
  {
    id: 'onnx-community/gemma-3-1b-it-ONNX',
    label: 'Gemma 3 1B Instruct',
    sizeLabel: '~720 MB',
    tier: 'Medium',
    recommendedDtype: 'q4f16',
    note: 'Expressive creative prose from Google Gemma 3 (WebGPU recommended).',
  },
  {
    id: 'onnx-community/LFM2-1.2B-ONNX',
    label: 'Liquid LFM2 1.2B',
    sizeLabel: '~820 MB',
    tier: 'Medium',
    recommendedDtype: 'q4f16',
    note: 'Balanced 1.2B hybrid model with fast long-context throughput.',
  },
  {
    id: 'onnx-community/Qwen2.5-1.5B-Instruct',
    label: 'Qwen2.5 1.5B Instruct',
    sizeLabel: '~1.0 GB',
    tier: 'Medium',
    recommendedDtype: 'q4f16',
    note: 'Strong local coherence for desktop GPUs (WebGPU).',
  },
  {
    id: 'onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX',
    label: 'DeepSeek-R1 Distill 1.5B',
    sizeLabel: '~1.2 GB',
    tier: 'Medium',
    recommendedDtype: 'q4',
    note: 'Reasoning-distilled 1.5B model for tactical RPG plots (WebGPU).',
  },
  {
    id: 'onnx-community/Qwen3-1.7B-ONNX',
    label: 'Qwen3 1.7B',
    sizeLabel: '~1.2 GB',
    tier: 'Medium',
    recommendedDtype: 'q4f16',
    note: 'Upgraded Qwen3 1.7B with strong roleplay & multi-character tracking.',
  },
  {
    id: 'HuggingFaceTB/SmolLM2-1.7B-Instruct',
    label: 'SmolLM2 1.7B Instruct',
    sizeLabel: '~1.1 GB',
    tier: 'Medium',
    recommendedDtype: 'q4f16',
    note: 'Largest SmolLM2 instruct model for WebGPU desktops.',
  },
  {
    id: 'onnx-community/Llama-3.2-3B-Instruct-ONNX',
    label: 'Llama 3.2 3B Instruct',
    sizeLabel: '~1.9 GB',
    tier: 'Large',
    recommendedDtype: 'q4f16',
    note: 'High-quality 3B Game Master for dedicated WebGPU Server Managers.',
  },
  {
    id: 'onnx-community/Phi-3.5-mini-instruct-onnx-web',
    label: 'Phi-3.5 Mini 3.8B',
    sizeLabel: '~2.1 GB',
    tier: 'Large',
    recommendedDtype: 'q4f16',
    note: 'Microsoft 3.8B web-optimized model with crisp logic & dialogue (WebGPU).',
  },
  {
    id: 'onnx-community/Phi-4-mini-instruct-ONNX-GQA',
    label: 'Phi-4 Mini 3.8B (GQA)',
    sizeLabel: '~2.4 GB',
    tier: 'Large',
    recommendedDtype: 'q4f16',
    note: 'Next-gen Phi-4 Mini 3.8B — strong memory & rules following (8GB+ GPU).',
  },
  {
    id: 'onnx-community/Qwen3-4B-ONNX',
    label: 'Qwen3 4B',
    sizeLabel: '~2.8 GB',
    tier: 'Large',
    recommendedDtype: 'q4f16',
    note: 'Heavyweight 4B browser GM for powerful WebGPU desktops (8GB+ VRAM).',
  },
  {
    id: 'onnx-community/gemma-3-4b-it-ONNX',
    label: 'Gemma 3 4B Instruct',
    sizeLabel: '~2.9 GB',
    tier: 'Large',
    recommendedDtype: 'q4f16',
    note: 'Rich literary storytelling from Google Gemma 3 4B (8GB+ VRAM WebGPU).',
  },
];

export interface OnnxRagModelPreset {
  id: string;
  label: string;
  sizeLabel: string;
  dims: number;
  note: string;
}

export const ONNX_RAG_MODEL_PRESETS: OnnxRagModelPreset[] = [
  {
    id: 'TaylorAI/bge-micro-v2',
    label: 'BGE Micro v2 (Ultra-Light)',
    sizeLabel: '~17 MB',
    dims: 384,
    note: 'Fastest browser download & inference; great default for laptops and mobile.',
  },
  {
    id: 'Xenova/all-MiniLM-L6-v2',
    label: 'MiniLM L6 v2 (Balanced)',
    sizeLabel: '~23 MB',
    dims: 384,
    note: 'Battle-tested general English semantic retrieval.',
  },
  {
    id: 'Xenova/bge-small-en-v1.5',
    label: 'BGE Small EN v1.5 (Accurate)',
    sizeLabel: '~33 MB',
    dims: 384,
    note: 'Stronger long-story semantic recall for stronger PCs hosting RAG.',
  },
  {
    id: 'Xenova/gte-small',
    label: 'GTE Small (Narrative)',
    sizeLabel: '~33 MB',
    dims: 384,
    note: 'Clean general-purpose embeddings with reliable scene matching.',
  },
  {
    id: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
    label: 'Multilingual MiniLM L12',
    sizeLabel: '~118 MB',
    dims: 384,
    note: 'Supports 50+ languages (great for English + Tagalog/Bisaya parties).',
  },
  {
    id: 'Xenova/bge-base-en-v1.5',
    label: 'BGE Base EN v1.5 (Pro)',
    sizeLabel: '~110 MB',
    dims: 768,
    note: '768-dim high-precision recall for dedicated desktop Server Managers.',
  },
  {
    id: 'nomic-ai/nomic-embed-text-v1.5',
    label: 'Nomic Embed v1.5 (Long Context)',
    sizeLabel: '~137 MB',
    dims: 768,
    note: '768-dim long-context embedder ideal for dense story beats & lorebooks.',
  },
  {
    id: 'onnx-community/embeddinggemma-300m-ONNX',
    label: 'EmbeddingGemma 300M (Heavy)',
    sizeLabel: '~190 MB',
    dims: 768,
    note: 'Google 300M multilingual embedder for high-accuracy desktop RAG.',
  },
];

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
  provider: 'horde',
  hordeApiKey: '00000',
  hordeModels: [],
  hordeFastMode: false,
  openaiBaseUrl: 'https://openrouter.ai/api/v1',
  openaiApiKey: '',
  openaiModel: 'meta-llama/llama-3.3-70b-instruct:free',
  onnxModel: 'onnx-community/Qwen2.5-0.5B-Instruct',
  onnxDtype: 'q4f16',
  maxLength: 1536,
  maxContextLength: 8192,
  temperature: 0.78,
  repPen: 1.08,
  topP: 0.92,
};

export const DEFAULT_IMAGE_SETTINGS: ImageSettings = {
  provider: 'horde',
  hordeModel: '',
  hordeSteps: 20,
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiApiKey: '',
  openaiModel: 'gpt-image-1',
};

export const DEFAULT_RAG_SETTINGS: RagSettings = {
  provider: 'onnx',
  onnxModel: 'TaylorAI/bge-micro-v2',
  openaiBaseUrl: 'http://localhost:1234/v1',
  openaiApiKey: '',
  openaiModel: 'text-embedding-nomic-embed-text-v1.5',
  topK: 3,
  recentWindowEntries: 10,
  shareCompute: true,
  volunteerServerManager: false,
};

export interface OnnxDecisionModelPreset {
  id: string;
  label: string;
  sizeLabel: string;
  note: string;
}

export const ONNX_DECISION_MODEL_PRESETS: OnnxDecisionModelPreset[] = [
  {
    id: 'Xenova/mobilebert-uncased-mnli',
    label: 'MobileBERT MNLI (Fastest)',
    sizeLabel: '~25 MB',
    note: 'Ultra-light default — ~200ms CPU/WASM decision judge, matches bge-micro footprint.',
  },
  {
    id: 'Xenova/nli-deberta-v3-xsmall',
    label: 'DeBERTa-v3 XSmall NLI (Balanced)',
    sizeLabel: '~85 MB',
    note: 'Sharper difficulty, consequence, and contradiction reasoning while still lightweight.',
  },
  {
    id: 'Xenova/nli-deberta-v3-small',
    label: 'DeBERTa-v3 Small NLI (Quality)',
    sizeLabel: '~145 MB',
    note: 'Highest local NLI accuracy for desktop WebGPU / multi-core WASM.',
  },
];

export const SYSTEMONE_DECISION_PRESETS = [
  {
    id: 'openrouter-kev-4b',
    label: 'OpenRouter · Kev-4B',
    baseUrl: 'https://openrouter.ai/api/alpha/decisions',
    model: 'jaredpalmer/kev-4b',
    note: 'Fast Apache 2.0 System One model (~$0.042/1M input, $0 output).',
  },
  {
    id: 'openrouter-jev',
    label: 'OpenRouter · Jev 1.14',
    baseUrl: 'https://openrouter.ai/api/alpha/decisions',
    model: 'typesafe/jev-1.14',
    note: 'TypeSafe hosted Jev System One decision model on OpenRouter.',
  },
  {
    id: 'local-kev',
    label: 'Self-Hosted Kev (/v1/systemone)',
    baseUrl: 'http://localhost:8000/v1/systemone',
    model: 'jaredpalmer/kev-4b',
    note: 'Local or Modal self-hosted System One server.',
  },
] as const;

export const DEFAULT_DECISION_SETTINGS: DecisionSettings = {
  provider: 'onnx',
  onnxModel: 'Xenova/mobilebert-uncased-mnli',
  apiBaseUrl: 'https://openrouter.ai/api/alpha/decisions',
  apiKey: '',
  apiModel: 'jaredpalmer/kev-4b',
  driftGateEnabled: true,
};

export const DEFAULT_UI_SETTINGS: UiSettings = {
  backdropVisibility: 68,
  backdropBlurPx: 1,
  backdropShowcase: true,
  autoIllustrateRooms: false,
  ambientAudioEnabled: false,
  ambientVolume: 35,
};

export const PLAYER_COLORS = [
  '#38bdf8', // sky
  '#a78bfa', // violet
  '#34d399', // emerald
  '#fb7185', // rose
  '#facc15', // yellow
  '#fb923c', // orange
];
