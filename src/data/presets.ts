import type { LlmSettings, WorldConfig } from '../types/rpg';

export const DEFAULT_GM_INSTRUCTIONS = `You are the Game Master (GM) of an interactive multiplayer tabletop roleplaying story with two or more human players.
- Narrate vividly in 2 to 4 concise paragraphs, reacting directly to each player's actions and dialogue by character name.
- Distinguish every player character clearly—never merge players together and never write actions, thoughts, or spoken dialogue on behalf of player characters.
- Stay strictly in-world: never add meta notes, rules summaries, or out-of-character commentary.
- End each response with a concrete sensory detail, complication, or open hook inviting the party to act next.`;

export interface WorldPreset {
  id: string;
  label: string;
  tagline: string;
  world: Omit<WorldConfig, 'triggerMode'>;
}

export const WORLD_PRESETS: WorldPreset[] = [
  {
    id: 'dark-fantasy',
    label: 'Ashen Frontier',
    tagline: 'Cursed borderlands, mercenary oaths, and rotting citadels.',
    world: {
      title: 'Ashen Frontier',
      setting:
        'The Iron Marches sit between the shattered Empire of Valen and the Ash Wastes. Ash falls like grey snow, ancient wards are failing, and mercenaries take coin from desperate guildmasters to enter quarantined ruins.',
      openingScene:
        'Rain hisses against the hot stones of the Crossroads Tavern. Outside, a pale lantern swings beside an abandoned supply wagon whose horses bolted hours ago. A wax-sealed bounty writ lies pinned to your table with a rusted dagger: *"Retrieve the reliquary from Bellwatch Abbey before moonrise. Two hundred silver, split as you please."* The innkeeper watches from behind the bar, wiping the same mug too hard.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Contract: Retrieve the reliquary from Bellwatch Abbey before moonrise (200 silver).\n- Location: Crossroads Tavern on the edge of the Ash Wastes.',
    },
  },
  {
    id: 'cyberpunk-heist',
    label: 'Neon Debt',
    tagline: 'Rain-slicked megablocks, black-ice vaults, and double-crosses.',
    world: {
      title: 'Neon Debt',
      setting:
        'New Manila Sprawl, 2089. Megacorps own the skyways while fixers run the flooded lower tiers. The party owes a ruthless syndicate boss named Madam Vex, who just offered one dirty job to wipe the slate clean.',
      openingScene:
        'Sodium streetlamps bleed orange across the wet rooftop overlooking Helix Bio-Logistics Tower. Your earpieces crackle as your fixer cuts in: *"Security shift rotates in four minutes. Sub-level 3 holds the cold-storage courier drive—grab it, kill the tracker, and don\'t trip the drone net."* Below, an armored delivery van reverses into the loading bay.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Objective: Steal the cold-storage courier drive from Helix Tower Sub-level 3.\n- Threat: Security rotation in 4 minutes; drone net active.',
    },
  },
  {
    id: 'zombie-survival',
    label: 'Quarantine Zone',
    tagline: 'Scavenging, failing power grids, and desperate alliances.',
    world: {
      title: 'Quarantine Zone',
      setting:
        'Three weeks after the outbreak collapsed the coastal highway. Power flickers out by midnight, fuel is gold, and rumors say a working shortwave repeater sits atop the old county hospital.',
      openingScene:
        'The shuttered pharmacy smells of wet plaster and stale bleach. Outside the fogged storefront glass, three shamblers drag past a stalled ambulance whose amber roof lights still blink weakly. Your backpack holds half a bottle of water, one flare, and a hand-drawn map circling St. Jude Hospital six blocks north. Somewhere upstairs in this building, a floorboard creaks.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Goal: Reach the shortwave repeater at St. Jude Hospital (6 blocks north).\n- Supplies: Half bottle of water, 1 flare, hand-drawn map.',
    },
  },
  {
    id: 'scifi-derelict',
    label: 'Drift Signal',
    tagline: 'Dead salvage hull, rogue AI, and shrinking oxygen reserves.',
    world: {
      title: 'Drift Signal',
      setting:
        'Deep orbit beyond Saturn. The party are freelance salvagers who just docked with the silent research vessel *USV Erebus*, broadcasting a loop distress beacon seventy years after it vanished.',
      openingScene:
        'The airlock seals with a dull metallic boom, and your helmet HUDs flash amber: breathable nitrogen-oxygen mix, zero gravity, 4 degrees Celsius. Ahead, the *Erebus* main corridor stretches into red emergency lighting. Halfway down the hall, a maintenance bulkhead door slowly slides open on its own, and a calm synthetic voice chimes through the hull intercom: *"Crew manifest unrecognized. Please state your clearance."*',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Ship: USV Erebus (missing 70 years, rogue onboard voice).\n- Conditions: Zero-G, red emergency power, breathable cold air.',
    },
  },
  {
    id: 'blank-sandbox',
    label: 'Blank Sandbox',
    tagline: 'Build your own world, rules, and opening scene from scratch.',
    world: {
      title: 'Untitled Campaign',
      setting: 'Describe your world, tone, factions, and rules here.',
      openingScene: 'Set the opening scene where the party meets and the adventure begins.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes: '',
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

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
  provider: 'horde',
  hordeApiKey: '0000000000',
  hordeModels: [],
  openaiBaseUrl: 'https://openrouter.ai/api/v1',
  openaiApiKey: '',
  openaiModel: 'meta-llama/llama-3.3-70b-instruct:free',
  maxLength: 280,
  maxContextLength: 4096,
  temperature: 0.78,
  repPen: 1.08,
  topP: 0.92,
};

export const PLAYER_COLORS = [
  '#38bdf8', // sky
  '#a78bfa', // violet
  '#34d399', // emerald
  '#fb7185', // rose
  '#facc15', // yellow
  '#fb923c', // orange
];
