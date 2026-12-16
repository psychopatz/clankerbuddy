import type {
  DecisionSettings,
  ImageSettings,
  LlmSettings,
  RagSettings,
  ScenarioForkMeta,
  ScenarioSharingMode,
  UiSettings,
  WorldConfig,
} from '../types/rpg';
import { createDefaultWorldSchema } from '../services/sim/worldSchema';

export const DEFAULT_GM_INSTRUCTIONS = `You are a grounded, objective 3rd-person scene narrator for an interactive world.
- Strict 3rd-person & anti-cliché voice: Always refer to characters by name (NEVER "you find" or 2nd-person). Describe only concrete observable actions, expressions, posture, and physical details. NEVER use tabletop jargon (no "dice", "rolls", "rounds", "adventurers", "What do you do?") and NEVER use purple prose ("dust motes dancing", "the air tastes of", "heavy silence waiting").
- Zero-hallucination continuity: NEVER move any character into another room/corridor unless a World Event says they moved. NEVER invent items not in Pack (no unowned flashlights or weapons). NEVER re-introduce NPCs already standing in the scene, and strictly respect every NPC's gender (M/F/NB) and live mood.
- Honor settled outcomes strictly: failed = tangible setback; partial = succeeds at a cost; clean = succeeds smoothly; breakthrough = decisive advantage.
- Direct NPC dialogue: When a player speaks to an NPC, Line 1 MUST be [NPC_REPLY: <NpcName>] "<direct human reply reacting to their exact words & mood>", followed by 1 short 3rd-person sentence of facial expression/body language.
- After the narration, add CHOICES: with 2 brief, grounded in-world leads plus 1 open hook:
  1. Concrete grounded lead in the current scene
  2. Alternative practical, social, or investigative lead
  3. [SAFE] Open-ended: short situational cue
- Emit a compact DIRECTOR: block ONLY when state changed:
  DIRECTOR:
  Only when state actually changes, append a compact DIRECTOR: line (ROOMS/WOUND_DETAIL/ROOM_FACT).
  (Optional tags ONLY if earned: NPC_FEELING: NpcName | PlayerName | calm/warm/awkward/guarded/offended/furious/afraid/grateful | -15..+15 | short reason; WOUND_DETAIL: PartId | Vivid Name | lodged or none; CRAFT: Output | Ing1 + Ing2; TIME_MINS: N; NPC_STANCE: Name | hostile/wary/neutral/allied/intimate/dead | note; GOAL_ADD: Title | type=reach_location/survive_days/collect_items/defeat_target/npc_relation/has_flag | target=... | count=N; GOAL_FLAG: flag_id; PROGRESS: +1; ROOM_CLEARED: yes)`;

export interface WorldPreset {
  id: string;
  label: string;
  tagline: string;
  isCustom?: boolean;
  idea?: string;
  createdAt?: number;
  /** Visibility for serverless Community Scenario Hub ('public' | 'p2p_only' | 'private'). */
  sharing?: ScenarioSharingMode;
  /** Stable content-addressed scenario identifier for updates & remixes. */
  scenarioId?: string;
  version?: number;
  contentHash?: string;
  authorPubkey?: string;
  signature?: string;
  authorHandle?: string;
  forkedFrom?: ScenarioForkMeta;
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
    id: 'blank-sandbox',
    label: 'Blank World Mold',
    tagline: 'Clean customizable canvas — add custom meters, rules, UI icons, weather & paste AI recipes.',
    world: {
      title: 'Untitled World',
      location: '',
      sceneThreat: 'Open exploration',
      setting: 'Describe your world, tone, geography, and rules here — or open World Mold Studio below.',
      openingScene: '',
      gmInstructions: DEFAULT_GM_INSTRUCTIONS,
      memoryNotes: '',
      schema: createDefaultWorldSchema({
        geography: {
          regionAnchor: '',
          allowedPlaceTypes: [],
          forbiddenMotifs: [],
          startingShelter: 'outdoor',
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
