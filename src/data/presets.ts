import type {
  DecisionSettings,
  ImageSettings,
  LlmSettings,
  RagSettings,
  UiSettings,
  WorldConfig,
} from '../types/rpg';

export const DEFAULT_GM_INSTRUCTIONS = `You are the Game Master & Scene Director of a multiplayer tabletop RPG with human players.
- Narrative craft & direction: Write 2 tight, vivid in-world paragraphs (~120-180 words total) that move the story forward with clear cause-and-effect: (1) resolve every player's attempted move and dice result concretely inside the current location, and (2) advance or complicate the active room Objective ending on an immediate decision point. Never control player characters, never teleport abruptly, and never invent unowned weapons or magic.
- Honor dice results strictly: MISS backfires with concrete danger, MIXED succeeds with a cost, STRONG HIT succeeds cleanly, and CRITICAL yields extraordinary momentum.
- Agentic pacing: Declare special rounds when the story earns them — loot_round (unlocked cache or salvage), bonus_round (high momentum streak), breather (brief safe regroup), ambush (sudden peril), or climax (decisive showdown).
- Immediately after the 2 story paragraphs, output CHOICES: with 3 numbered moves tagged with your Nd6 difficulty gauge (1d6 Easy, 2d6 Standard, 3d6 Hard, 4d6 Brutal, 5d6-6d6 Extreme; more d6 = harder because it dilutes Called Number odds):
  1. [ROLL: 3d6 | Category] Bold high-stakes move grounded in the current room (1d6..6d6)
  2. [ROLL: 2d6 | Category] Alternative tactical, stealth, or investigative move (or [SAFE])
  3. [SAFE] Open-ended: short creative hook inviting any custom move
- After CHOICES:, end with a compact DIRECTOR: block:
  DIRECTOR:
  PHASE: standard|loot_round|bonus_round|breather|ambush|climax
  (Add PROGRESS: +1, ROOM_CLEARED: yes, NOTE:, REWARD:, LOCATION:, OBJECTIVE:, THREAT:, or TARGETS: only when changed or earned.)`;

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
  >;
  openingChoices: {
    concrete: [string, string];
    openEndedHint: string;
  };
}

export const WORLD_PRESETS: WorldPreset[] = [
  {
    id: 'dark-fantasy',
    label: 'Ashen Frontier',
    tagline: 'Cursed borderlands, mercenary oaths, and rotting citadels.',
    world: {
      title: 'Ashen Frontier',
      location: 'Crossroads Tavern (Iron Marches)',
      sceneThreat: 'Moonrise deadline to retrieve the Bellwatch Abbey reliquary; nervous innkeeper watching',
      setting:
        'The Iron Marches sit between the shattered Empire of Valen and the Ash Wastes. Ash falls like grey snow, ancient wards are failing, and mercenaries take coin from desperate guildmasters to enter quarantined ruins.',
      openingScene:
        'Rain hisses against the hot stones of the Crossroads Tavern. Outside, a pale lantern swings beside an abandoned supply wagon whose horses bolted hours ago. A wax-sealed bounty writ lies pinned to your table with a rusted dagger: *"Retrieve the reliquary from Bellwatch Abbey before moonrise. Two hundred silver, split as you please."* The innkeeper watches from behind the bar, wiping the same mug too hard.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Contract: Retrieve the reliquary from Bellwatch Abbey before moonrise (200 silver).\n- Location: Crossroads Tavern on the edge of the Ash Wastes.',
    },
    openingChoices: {
      concrete: [
        'Press the nervous innkeeper to intimidate or persuade him into sharing what scared the horses',
        'Slip outside to inspect the abandoned supply wagon for clues or salvageable gear',
      ],
      openEndedHint: 'Or take your own route — examine the bounty dagger, talk to your partner, or head out immediately',
    },
  },
  {
    id: 'cyberpunk-heist',
    label: 'Neon Debt',
    tagline: 'Rain-slicked megablocks, black-ice vaults, and double-crosses.',
    world: {
      title: 'Neon Debt',
      location: 'Rooftop overlooking Helix Bio-Logistics Tower',
      sceneThreat: 'Security shift rotates in 4 minutes; active drone net over loading bay',
      setting:
        'New Manila Sprawl, 2089. Megacorps own the skyways while fixers run the flooded lower tiers. The party owes a ruthless syndicate boss named Madam Vex, who just offered one dirty job to wipe the slate clean.',
      openingScene:
        'Sodium streetlamps bleed orange across the wet rooftop overlooking Helix Bio-Logistics Tower. Your earpieces crackle as your fixer cuts in: *"Security shift rotates in four minutes. Sub-level 3 holds the cold-storage courier drive—grab it, kill the tracker, and don\'t trip the drone net."* Below, an armored delivery van reverses into the loading bay.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Objective: Steal the cold-storage courier drive from Helix Tower Sub-level 3.\n- Threat: Security rotation in 4 minutes; drone net active.',
    },
    openingChoices: {
      concrete: [
        'Hack the rooftop relay box to blind the loading bay drone net for sixty seconds',
        'Sneak down the fire escape to stow away behind the reversing armored delivery van',
      ],
      openEndedHint: 'Or improvise your own entry — spoof a badge, create a street diversion, or scout the vents',
    },
  },
  {
    id: 'zombie-survival',
    label: 'Quarantine Zone',
    tagline: 'Scavenging, failing power grids, and desperate alliances.',
    world: {
      title: 'Quarantine Zone',
      location: 'Shuttered Pharmacy (6 blocks south of St. Jude Hospital)',
      sceneThreat: 'Three shamblers outside the glass; heavy footsteps creaking upstairs',
      setting:
        'Three weeks after the outbreak collapsed the coastal highway. Power flickers out by midnight, fuel is gold, and rumors say a working shortwave repeater sits atop the old county hospital.',
      openingScene:
        'The shuttered pharmacy smells of wet plaster and stale bleach. Outside the fogged storefront glass, three shamblers drag past a stalled ambulance whose amber roof lights still blink weakly. Your backpack holds half a bottle of water, one flare, and a hand-drawn map circling St. Jude Hospital six blocks north. Somewhere upstairs in this building, a floorboard creaks.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Goal: Reach the shortwave repeater at St. Jude Hospital (6 blocks north).\n- Supplies: Half bottle of water, 1 flare, hand-drawn map.',
    },
    openingChoices: {
      concrete: [
        'Creep quietly toward the back staircase to investigate whatever moved upstairs',
        'Throw the flare down the street to lure the shamblers away from the stalled ambulance',
      ],
      openEndedHint: 'Or do something else — barricade the pharmacy door, scavenge the shelves, or call out upstairs',
    },
  },
  {
    id: 'scifi-derelict',
    label: 'Drift Signal',
    tagline: 'Dead salvage hull, rogue AI, and shrinking oxygen reserves.',
    world: {
      title: 'Drift Signal',
      location: 'USV Erebus — Main Corridor (Zero-G)',
      sceneThreat: 'Unrecognized clearance challenge from rogue ship AI; bulkhead opening ahead',
      setting:
        'Deep orbit beyond Saturn. The party are freelance salvagers who just docked with the silent research vessel *USV Erebus*, broadcasting a loop distress beacon seventy years after it vanished.',
      openingScene:
        'The airlock seals with a dull metallic boom, and your helmet HUDs flash amber: breathable nitrogen-oxygen mix, zero gravity, 4 degrees Celsius. Ahead, the *Erebus* main corridor stretches into red emergency lighting. Halfway down the hall, a maintenance bulkhead door slowly slides open on its own, and a calm synthetic voice chimes through the hull intercom: *"Crew manifest unrecognized. Please state your clearance."*',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes:
        '- Ship: USV Erebus (missing 70 years, rogue onboard voice).\n- Conditions: Zero-G, red emergency power, breathable cold air.',
    },
    openingChoices: {
      concrete: [
        'Bluff the ship AI over the intercom as an emergency Colonial rescue inspection crew',
        'Bypass the nearest corridor wall panel to cut local intercom sensors before drifting forward',
      ],
      openEndedHint: 'Or take another approach — push off into the open maintenance bulkhead or seal the airlock behind you',
    },
  },
  {
    id: 'blank-sandbox',
    label: 'Blank Sandbox',
    tagline: 'Build your own world, rules, and opening scene from scratch.',
    world: {
      title: 'Untitled Campaign',
      location: 'Starting Area',
      sceneThreat: 'Open exploration',
      setting: 'Describe your world, tone, factions, and rules here.',
      openingScene: 'Set the opening scene where the party meets and the adventure begins.',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes: '',
    },
    openingChoices: {
      concrete: [
        'Survey the area and look for the most immediate lead or landmark',
        'Approach the nearest person or object of interest to spark the first encounter',
      ],
      openEndedHint: 'Or describe your own custom opening move or dialogue',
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
