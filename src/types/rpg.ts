export type Role = 'host' | 'guest';

export type GameMode = 'round_robin' | 'freeform';

export type EntryKind =
  | 'action'
  | 'risky_action'
  | 'dialogue'
  | 'pass'
  | 'ooc'
  | 'gm'
  | 'system';

export type SubmitEntryKind = 'action' | 'dialogue' | 'pass' | 'ooc';

export type GmTriggerMode = 'manual' | 'all_acted' | 'every_turn';

export type LlmProviderKind = 'horde' | 'openai-compat' | 'onnx';

export type OnnxDtype = 'q4f16' | 'q4' | 'q8';

export type ImageProviderKind = 'horde' | 'openai-compat';

export type RagProviderKind = 'onnx' | 'openai-compat' | 'bm25';

export type DecisionProviderKind = 'onnx' | 'systemone-api' | 'heuristic';

export type MissConsequenceKind =
  | 'hp_damage'
  | 'threat_spike'
  | 'condition_only'
  | 'resource_drain'
  | 'social_fallout';

export type ComputeRole = 'llm' | 'image' | 'rag';

export type BalancingMode = 'auto' | 'manual';

export type RollBand = 'miss' | 'mixed' | 'hit' | 'crit';

export type DicePresetId = '1d6' | '2d6' | '3d6' | '4d6' | '5d6' | '6d6';

export type DifficultyTier = 'easy' | 'standard' | 'hard' | 'brutal' | 'extreme' | 'nightmare';

export interface DiceSpec {
  id: DicePresetId;
  count: number;
  sides: 6;
  min: number;
  max: number;
  difficulty: DifficultyTier;
  difficultyLabel: string;
  label: string;
}

export type CallMatchKind = 'exact' | 'close' | 'none';

export interface DiceSweetSpot {
  x: number;      // normalized 0..1 inside tray
  y: number;      // normalized 0..1 inside tray
  radius: number; // normalized radius relative to tray height
}

export interface DiceThrowVector {
  startX: number; // normalized 0..1 inside tray
  startY: number; // normalized 0..1 inside tray
  vx: number;     // normalized velocity per second (-3..3)
  vy: number;     // normalized velocity per second (-3..3)
  spin: number;   // radians/sec impulse
}

export interface RollModifierItem {
  label: string;
  value: number;
}

export interface DiceRoll {
  diceId?: DicePresetId;
  sides?: number;
  diceCount?: number;
  dice: number[];
  /** Sum of raw rolled die faces before modifiers. */
  rawTotal?: number;
  /** Sum of Stat + Trait + Gear/Ability + Precision bonuses. */
  modifierTotal?: number;
  modifiers?: RollModifierItem[];
  precisionBonus?: boolean;
  /** Final effective total (rawTotal + modifierTotal). */
  total: number;
  band: RollBand;
  label: string;
  explanation?: string;
  category?: string;
  calledNumber?: number;
  callMatch?: CallMatchKind;
}

export interface DiceBroadcastEvent {
  rollId: string;
  actorAccountId: string;
  actorName: string;
  actorColor: string;
  actorAvatarUrl?: string;
  actionContent: string;
  category: string;
  diceId: DicePresetId;
  diceCount?: number;
  calledNumber: number;
  seed: number;
  sweetSpot?: DiceSweetSpot;
  throwVector: DiceThrowVector;
  roll: DiceRoll;
  createdAt: number;
}

export interface RiskAssessment {
  requiresRoll: boolean;
  category: string | null;
  reason: string;
}

export interface SuggestedChoice {
  id: string;
  text: string;
  openEnded: boolean;
  autoRoll: boolean;
  rollCategory?: string | null;
  /** Optional dice pool explicitly requested by the LLM's agentic schema (e.g. [ROLL: 3d6 | Scavenge]). */
  diceId?: DicePresetId;
  diceCount?: number;
  /** True when the LLM schema explicitly marked this choice as [ROLL: ...] or [SAFE]. */
  llmDirected?: boolean;
}

export type RoundPhase = 'collecting' | 'resolving';

export interface RoundState {
  roundNumber: number;
  phase: RoundPhase;
  /** Ordered accountIds for Round-Robin turns. */
  turnOrder: string[];
  /** Currently active accountId when gameMode === 'round_robin' and phase === 'collecting'. */
  activeTurnAccountId: string | null;
  /** accountIds that already submitted an IC intent or passed in the current round. */
  actedAccountIds: string[];
  /** True once at least one player submitted a non-timeout action in the current round. */
  hasHumanAction?: boolean;
  /** Set when all online players auto-passed via timeout so the GM doesn't loop while AFK. */
  pausedReason?: string | null;
  turnStartedAt: number | null;
  turnDeadlineAt: number | null;
}

export interface LocalAccount {
  id: string;
  handle: string;
  /** Optional legacy/display name; login uses `handle` + color/avatar while characters are built per session. */
  characterName?: string;
  persona?: string;
  color: string;
  avatarDataUrl?: string;
  createdAt: number;
}

export type WishRollMode = 'refinement' | 'random';

export interface WishRollOutcome {
  mode: WishRollMode;
  wishes: string[];
  roll: DiceRoll;
  seed: number;
  throwVector: DiceThrowVector;
  grantedStats?: CharacterStats;
  grantedTraits?: CharacterTrait[];
  grantedGear: GearItem[];
  grantedAbilities: CharacterAbility[];
  rejectedNotes: string[];
  summary: string;
}

export interface SessionCharacterDraft {
  name: string;
  persona: string;
  wishText: string;
  wishMode: WishRollMode;
  diceId: DicePresetId;
  calledNumber: number;
  selectedAbilityIds: string[];
}

export type WorldGenre = 'survival' | 'fantasy' | 'scifi' | 'horror' | (string & {});

export interface WorldRuleset {
  genre: WorldGenre;
  resourceLabel: string; // e.g., "Stamina", "Mana", "Charge", "Resolve", "Qi", "Steam"
  magicAllowed: boolean;
  statLabels: {
    body: string;
    mind: string;
    craft: string;
  };
}

export interface AuditedWishItem {
  raw: string;
  legal: boolean;
  tier: 'common' | 'uncommon' | 'rare' | 'impossible';
  kind: GearKind;
  effect: GearEffect;
  bonus: number;
  uses?: number;
  critName: string;
  hitName: string;
  mixedName: string;
  tags: string[];
  note?: string;
}

export interface CharacterAuditResult {
  source: 'ai' | 'local';
  model?: string;
  strength: CharacterTrait;
  flaw: CharacterTrait;
  traitWarnings: string[];
  auditedWishes: AuditedWishItem[];
  suggestedAbilities: CharacterAbility[];
}

export type GearKind =
  | 'tool'
  | 'weapon'
  | 'consumable'
  | 'key'
  | 'food'
  | 'water'
  | 'medical'
  | 'clothing'
  | 'material'
  | 'light';

export type GearEffect = 'heal' | 'boost' | 'calm_threat' | 'progress' | 'damage' | 'utility';

export type Gender = 'male' | 'female';

export type BodyPartId =
  | 'Head'
  | 'Neck'
  | 'Torso_Upper'
  | 'Torso_Lower'
  | 'Groin'
  | 'UpperArm_L'
  | 'UpperArm_R'
  | 'ForeArm_L'
  | 'ForeArm_R'
  | 'Hand_L'
  | 'Hand_R'
  | 'UpperLeg_L'
  | 'UpperLeg_R'
  | 'LowerLeg_L'
  | 'LowerLeg_R'
  | 'Foot_L'
  | 'Foot_R';

export type BodyRegionKey =
  | 'head_neck'
  | 'torso'
  | 'pelvis_groin'
  | 'upper_limb'
  | 'lower_limb';

export type ClothingSlot =
  | 'head'
  | 'neck'
  | 'torso'
  | 'hands'
  | 'waist'
  | 'legs'
  | 'feet'
  | 'back';

export type WoundArchetype =
  | 'scratch'
  | 'laceration'
  | 'deep_wound'
  | 'bite'
  | 'fracture'
  | 'burn'
  | 'embedded'
  | 'projectile'
  | 'blunt';

export type MedicalActionKind =
  | 'bandage'
  | 'disinfect'
  | 'extract'
  | 'stitch'
  | 'splint'
  | 'painkiller';

export interface ClothingStats {
  slot: ClothingSlot;
  /** Body parts covered by this garment (drives protection & local thermal insulation). */
  covers: BodyPartId[];
  /** 0..100 cold insulation (e.g., T-Shirt 15, Fur Jacket 88). */
  insulation: number;
  /** 0..100 rain/wetness resistance. */
  waterproof: number;
  /** 0..100 scratch/slash/impact absorption before skin. */
  protection: number;
  /** Extra kg carry capacity when worn (e.g., Backpack on `back` slot). */
  carryBonusKg?: number;
}

export interface NutritionStats {
  /** Negative reduces hunger (e.g., -30 reduces Hunger by 30). */
  hungerDelta: number;
  /** Negative reduces thirst (e.g., -35 reduces Thirst by 35). */
  thirstDelta: number;
  /** Negative reduces boredom/stress slightly (e.g., warm meal or book). */
  boredomDelta?: number;
  /** True if unsafe/unboiled water (risks nausea/illness). */
  tainted?: boolean;
}

export interface GearItem {
  id: string;
  name: string;
  kind: GearKind;
  effect: GearEffect;
  /** Undefined = durable item; number = remaining charges (removed at 0). */
  uses?: number;
  bonus?: number;
  tags: string[];
  /** Realistic item weight in kilograms (default ~0.5 kg). */
  weightKg?: number;
  /** 0..100 physical integrity (torn jackets / dulled tools lose effectiveness). */
  condition?: number;
  /** Whether a clothing/container/light item is currently worn or active. */
  equipped?: boolean;
  clothing?: ClothingStats;
  nutrition?: NutritionStats;
  medicalAction?: MedicalActionKind;
  /** Canonical puzzle/door key identifier matched by the World Graph engine. */
  keyId?: string;
  /** Remaining operating minutes for flashlights/lanterns/torches. */
  lightMinutes?: number;
}

export interface BodyWound {
  id: string;
  partId: BodyPartId;
  baseType: WoundArchetype;
  /** Grounded clinical or LLM-authored wound title (e.g., "Rusted Rebar Gash"). */
  displayName: string;
  cause: string;
  /** Embedded foreign body (e.g., "amber glass shard", "9mm slug") blocking full healing until extracted. */
  lodgedObject?: string | null;
  /** Contamination vector (e.g., "rust", "sewage", "saliva") accelerating infection. */
  contamination?: string | null;
  severity: 1 | 2 | 3 | 4;
  /** Health lost per simulated hour while unbandaged. */
  bleedingRate: number;
  /** 0..100 local pain contribution. */
  painLevel: number;
  /** 0..100 infection severity. */
  infectionLevel: number;
  bandaged: boolean;
  bandageDirty: boolean;
  /** Simulated hours elapsed since current bandage was applied (turns dirty around 6h). */
  bandageHours: number;
  disinfected: boolean;
  stitched: boolean;
  splinted: boolean;
  /** Remaining simulated hours to heal once properly treated. */
  hoursToHeal: number;
  createdAtMinute: number;
}

export interface BodyPartState {
  partId: BodyPartId;
  /** 0..100 part integrity. */
  health: number;
  /** Local skin temperature (°C, target 37.0). */
  tempC: number;
  /** 0..100 local wetness. */
  wetness: number;
  wounds: BodyWound[];
  /** Archived severe healed scars for long-campaign character history. */
  scars?: string[];
}

export interface BodyState {
  /** 0..100 derived aggregate health across all 17 parts. */
  overallHealth: number;
  /** Current total bleeding rate (health/hour across open wounds). */
  bleedingRate: number;
  openWoundCount: number;
  bandagedWoundCount: number;
  incapacitated: boolean;
  deceased: boolean;
  deathCause?: string;
  parts: Record<BodyPartId, BodyPartState>;
}

export interface PhysiologyNeeds {
  /** 0 (sated) .. 100 (starving). */
  hunger: number;
  /** 0 (hydrated) .. 100 (dehydrated). */
  thirst: number;
  /** 0 (rested) .. 100 (collapsing sleepy). */
  fatigue: number;
  /** 0 (fresh) .. 100 (winded/exhausted). */
  exertion: number;
  /** 0 (engaged) .. 100 (severely bored). */
  boredom: number;
  /** 0 (calm) .. 100 (panicked/stressed). */
  stress: number;
  /** 0 (none) .. 100 (agony, derived from wounds). */
  pain: number;
  /** 0 (dry) .. 100 (soaked). */
  wetness: number;
  /** 0 (healthy) .. 100 (fever/illness from infections or tainted water). */
  sickness: number;
}

export type MoodleId =
  | 'hunger'
  | 'thirst'
  | 'tired'
  | 'exertion'
  | 'bored'
  | 'stress'
  | 'pain'
  | 'bleeding'
  | 'injured'
  | 'cold'
  | 'hot'
  | 'wet'
  | 'heavy_load'
  | 'sick'
  | 'dead';

export interface ActiveMoodle {
  id: MoodleId;
  label: string;
  /** 1 (mild) .. 4 (critical/lethal). */
  severity: 1 | 2 | 3 | 4;
  iconPath: string;
  effect: string;
  tone: 'warning' | 'danger' | 'info';
}

export type SkillId =
  | 'firstAid'
  | 'combat'
  | 'stealth'
  | 'scavenging'
  | 'mechanics'
  | 'endurance'
  | 'perception'
  | 'persuasion';

export interface SkillProgress {
  /** 0..5 grounded proficiency tier. */
  level: number;
  /** XP accrued toward next level (100 XP per level). */
  xp: number;
}

export type CharacterSkills = Record<SkillId, SkillProgress>;

export type OccupationId =
  | 'paramedic'
  | 'mechanic'
  | 'ranger'
  | 'security'
  | 'archivist'
  | 'drifter';

export type WeatherKind =
  | 'clear'
  | 'overcast'
  | 'rain'
  | 'storm'
  | 'snow'
  | 'fog'
  | 'heatwave';

export type DaylightPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface WorldClock {
  /** Elapsed minutes since Day 1 00:00 (e.g., 480 = Day 1 08:00 AM). */
  totalMinutes: number;
  day: number;
  hour: number;
  minute: number;
}

export interface WorldWeather {
  kind: WeatherKind;
  /** Baseline midday outdoor temperature (°C) for this campaign's climate. */
  baseTempC: number;
  /** Live outdoor ambient temperature (°C) including time-of-day curve & weather offset. */
  ambientTempC: number;
  /** 0..100 wind strength (amplifies windchill outdoors). */
  wind: number;
}

export type AbilityKind = 'skill' | 'spell' | 'perk';
export type AbilityEffect = 'boost' | 'heal' | 'calm_threat' | 'progress' | 'utility';

export interface CharacterAbility {
  id: string;
  name: string;
  kind: AbilityKind;
  cost: number;
  category: string;
  bonus: number;
  effect: AbilityEffect;
  tags: string[];
}

export interface SceneEntity {
  id: string;
  name: string;
  kind: 'objective' | 'hazard' | 'lead' | 'npc';
}

export type SceneBeatPhase =
  | 'standard'
  | 'loot_round'
  | 'bonus_round'
  | 'breather'
  | 'ambush'
  | 'climax';

export type MapNodeKind =
  | 'start'
  | 'monster'
  | 'incident'
  | 'loot'
  | 'camp'
  | 'mystery'
  | 'boss';

export type RoomLockType = 'key' | 'code' | 'barricade' | 'power';

export interface RoomExit {
  toNodeId: string;
  label: string;
  /** Undiscovered forward exits stay hidden until players inspect/search the room! */
  discovered: boolean;
  locked?: boolean;
  lockType?: RoomLockType;
  requiredKeyId?: string;
  requiredKeyName?: string;
  puzzleHint?: string;
  unlocked?: boolean;
}

export interface RoomFeature {
  id: string;
  name: string;
  kind: 'container' | 'door' | 'clue' | 'hazard' | 'fixture';
  inspected: boolean;
  /** Deterministically planted puzzle key found when this feature is inspected. */
  containsKeyId?: string;
  containsKeyName?: string;
  /** Hidden exit revealed upon inspecting this feature. */
  revealsExitTo?: string;
  clueText?: string;
}

export interface RoomCorpse {
  id: string;
  characterName: string;
  occupation?: OccupationId;
  gender?: Gender;
  diedAtMinute: number;
  cause: string;
  loot: GearItem[];
}

export interface RoomEnemy {
  id: string;
  name: string;
  threatLevel: 1 | 2 | 3;
  vitality: number;
  maxVitality: number;
  defeated?: boolean;
}

export type ScavengeLootTag =
  | 'medical'
  | 'food'
  | 'water'
  | 'clothing'
  | 'tools'
  | 'materials'
  | 'light';

export interface CampaignMapNode {
  id: string;
  layer: number; // 0 (Start) .. 3 (Final Goal / Boss)
  lane: number;  // 0..2 vertical/horizontal visual lane
  nextNodeIds: string[];
  kind: MapNodeKind;
  title: string;
  summary: string;
  objectiveLabel: string;
  threatLabel: string;
  entities: SceneEntity[];
  progressMax: number;
  rewardHint?: string;
  visited: boolean;
  cleared: boolean;
  /** Room-specific generated scene illustration bound strictly to this map node. */
  imageDataUrl?: string;
  /** Grounded simulation properties for Phase R2 World Graph. */
  indoor?: boolean;
  heatSource?: boolean;
  lightLevel?: 'bright' | 'dim' | 'dark';
  /** 0..100 acoustic disturbance; high noise risks drawing wandering encounters. */
  noiseLevel?: number;
  /** Hidden 0..100 scavengeable resource pool that slowly regenerates over simulated hours. */
  scavengeResource?: number;
  scavengeMax?: number;
  scavengeLootTags?: ScavengeLootTag[];
  /** Inspection-gated & backtrackable connections. */
  exits?: RoomExit[];
  /** Inspectable physical features (containers, desks, doors, fuse boxes). */
  features?: RoomFeature[];
  /** Persisted deceased characters & their recoverable gear/keys. */
  corpses?: RoomCorpse[];
  /** Active hostiles inside this room (co-op allies in same room gain flanking advantage). */
  enemies?: RoomEnemy[];
  /** Dropped/leftover items sitting in this room. */
  floorItems?: GearItem[];
}

export type NpcStance = 'hostile' | 'wary' | 'neutral' | 'allied';

export interface CampaignNpc {
  id: string;
  name: string;
  role: string;
  stance: NpcStance;
  alive: boolean;
  lastSeenNodeId?: string;
  note?: string;
}

export interface CampaignMap {
  source: 'ai' | 'procedural';
  model?: string;
  /** Escalating multi-sector counter (1, 2, 3...). */
  sectorNumber?: number;
  goalSummary: string;
  activeNodeId: string;
  nodes: CampaignMapNode[];
  /** Multiplayer branch path votes: accountId -> target nodeId (cleared on travel). */
  pathVotes?: Record<string, string>;
  generating?: boolean;
  completed?: boolean;
}

export interface SceneState {
  sceneNumber: number;
  objectiveLabel: string;
  objectiveProgress: number;
  objectiveMax: number;
  threatLabel: string;
  threatProgress: number;
  threatMax: number;
  entities: SceneEntity[];
  lastEvent?: string | null;
  /** Active LLM-directed special round beat (standard, loot_round, bonus_round, breather, ambush, climax). */
  phase?: SceneBeatPhase;
  /** Short 1-line spotlight banner describing why this special beat is happening. */
  phaseNote?: string | null;
  /** Rounds spent in the current map node (used for organic environmental pacing nudges). */
  turnsInRoom?: number;
  /** True on the round immediately following a scene clear so the GM shifts location/objective/targets cleanly. */
  pendingTransition?: boolean;
}

export type CapabilityCheckStatus = 'ok' | 'auto_linked' | 'unowned_improvised' | 'no_magic';

export interface MechanicalDelta {
  actorAccountId?: string;
  actorName: string;
  summary: string;
  hpDelta?: number;
  energyDelta?: number;
  conditionSet?: string;
  itemUsed?: string;
  itemGained?: string;
  abilityUsed?: string;
  objectiveDelta?: number;
  threatDelta?: number;
  sceneEvent?: string;
  capabilityStatus?: CapabilityCheckStatus;
}

export interface CharacterStats {
  body: number;
  mind: number;
  craft: number;
}

export interface CharacterTrait {
  id: string;
  name: string;
  kind: 'strength' | 'flaw';
  description: string;
  tags: string[];
}

export interface CharacterProfile {
  /** Canonical stable player identity across reconnects/refreshes. */
  accountId: string;
  /** Latest live transport peerId. */
  peerId: string;
  handle: string;
  name: string;
  persona: string;
  gender?: Gender;
  occupation?: OccupationId;
  /** Split-party room node ID on the World Graph (defaults to node-start). */
  currentNodeId?: string;
  role: Role;
  color: string;
  avatarDataUrl?: string;
  /** Derived 0..100 overall health synced from `body.overallHealth` (legacy fields kept aligned during cutover). */
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  condition: string;
  /** 0..3 bleed-out pressure ticks while Downed (0 HP); reset to 0 when stabilized/healed. */
  bleedOutTicks?: number;
  /** Name of an ally who assisted this character's next roll (+1 Assist bonus, consumed on roll). */
  assistFrom?: string | null;
  /** Grounded 17-part PZ anatomical body & wound state. */
  body?: BodyState;
  /** Survival physiology needs (0..100 each). */
  needs?: PhysiologyNeeds;
  /** Core body temperature (°C, healthy target 37.0°C). */
  bodyTempC?: number;
  /** 8 learn-by-doing practical skills (0..5 + XP). */
  skills?: CharacterSkills;
  stats?: CharacterStats;
  traits?: CharacterTrait[];
  /** Explicit flag marking that this character has completed session setup (prevents false modal re-triggers on Resume). */
  setupComplete?: boolean;
  /** Display names kept in sync with `gear` for backward compatibility. */
  inventory: string[];
  gear: GearItem[];
  abilities: CharacterAbility[];
}

export interface StoryEntry {
  id: string;
  seq: number;
  kind: EntryKind;
  authorPeerId: string;
  authorAccountId?: string;
  authorHandle?: string;
  authorName: string;
  content: string;
  timestamp: number;
  editedAt?: number;
  model?: string;
  roundNumber?: number;
  roll?: DiceRoll;
  usedItemId?: string;
  usedItemName?: string;
  usedAbilityId?: string;
  usedAbilityName?: string;
  targetLabel?: string;
  targetAccountId?: string;
  deltas?: MechanicalDelta[];
  choices?: SuggestedChoice[];
  imageDataUrl?: string;
  imagePrompt?: string;
  imageModel?: string;
}

export interface WorldConfig {
  title: string;
  setting: string;
  openingScene: string;
  gmInstructions: string;
  memoryNotes: string;
  gameMode: GameMode;
  triggerMode: GmTriggerMode;
  turnTimerSec: number;
  maxTurnChars: number;
  roomLocked: boolean;
  location: string;
  sceneThreat: string;
  dicePreset?: DicePresetId;
  ruleset?: WorldRuleset;
  scene?: SceneState;
  campaignMap?: CampaignMap;
  /** Activity-driven world simulation clock (Day / Hour / Minute). */
  clock?: WorldClock;
  /** Live world climate & weather driving ambient temperature and wetness. */
  weather?: WorldWeather;
  /** Persistent recurring NPCs & factions tracked across rooms. */
  npcs?: CampaignNpc[];
  activeModelLabel?: string;
}

export interface LlmSettings {
  provider: LlmProviderKind;
  // AI Horde v2 settings (00000 / 0000000000 = anonymous free tier)
  hordeApiKey: string;
  hordeModels: string[];
  /** Allow <7B / small models on AI Horde Auto when larger workers are congested. */
  hordeFastMode: boolean;
  // OpenAI-compatible API settings (OpenRouter, OpenAI, Groq, Ollama, LM Studio, KoboldCpp, etc.)
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  // Local Browser ONNX Text LLM (WebGPU / WASM Web Worker)
  onnxModel: string;
  onnxDtype: OnnxDtype;
  // Shared generation parameters
  maxLength: number;
  maxContextLength: number;
  temperature: number;
  repPen: number;
  topP: number;
}

export interface ImageSettings {
  provider: ImageProviderKind;
  // AI Horde Image v2 settings (uses llmSettings.hordeApiKey)
  hordeModel: string;
  hordeSteps: number;
  // OpenAI-compatible /images/generations endpoint
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
}

export interface UiSettings {
  /** 0..100 — controls Adventure Backdrop visibility/transparency (default 68). */
  backdropVisibility: number;
  /** 0..10 px — optional soft backdrop blur (default 1px). */
  backdropBlurPx: number;
  /** Showcase saved adventure artwork across Main UI & generation screens. */
  backdropShowcase: boolean;
  /** Automatically illustrate unillustrated rooms when entering a new FTL Sector Map node. */
  autoIllustrateRooms: boolean;
  /** Enable procedural Web Audio ambient soundscapes tailored to active room type & genre. */
  ambientAudioEnabled: boolean;
  /** 0..100 — volume level for procedural room ambience (default 35). */
  ambientVolume: number;
}

export interface RagSettings {
  provider: RagProviderKind;
  onnxModel: string;
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  topK: number;
  recentWindowEntries: number;
  /** Opt in to share this client's LLM, Image, and ONNX RAG compute for party load balancing. */
  shareCompute: boolean;
  /** Volunteer this machine as the party's dedicated Server Manager (preferred primary compute host). */
  volunteerServerManager: boolean;
}

export interface DecisionSettings {
  provider: DecisionProviderKind;
  /** HuggingFace ONNX zero-shot NLI model (default: Xenova/mobilebert-uncased-mnli ~25 MB). */
  onnxModel: string;
  /** System One / OpenRouter Decisions endpoint (e.g. https://openrouter.ai/api/alpha/decisions). */
  apiBaseUrl: string;
  apiKey: string;
  apiModel: string;
  /** Enable post-narration drift check before committing GM prose. */
  driftGateEnabled: boolean;
}

export interface DecisionWorkerStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  model?: string;
  progress?: number;
  backend?: string;
  error?: string;
}

export interface DebugDecisionExchange {
  id: string;
  timestamp: number;
  stage: 'pre_roll' | 'post_narration';
  provider: DecisionProviderKind;
  model: string;
  latencyMs: number;
  stateSummary: Record<string, unknown>;
  questions: {
    key: string;
    type: 'noul' | 'choice' | 'score';
    question: string;
    options?: string[];
  }[];
  answers: Record<
    string,
    {
      value: string | number | boolean;
      confidence: number;
      probabilities?: Record<string, number>;
    }
  >;
  verdict: Record<string, unknown>;
  fallbackUsed?: boolean;
  error?: string;
}

export interface HordeAccountStatus {
  username: string;
  kudos: number;
  anonymous: boolean;
  trusted: boolean;
  checkedAt: number;
}

export interface LocalHardwareInfo {
  hasWebGpu: boolean;
  cpuCores: number;
  deviceMemoryGb?: number;
}

export interface PeerCapabilities {
  accountId: string;
  peerId: string;
  shareCompute: boolean;
  volunteerServerManager: boolean;
  hasWebGpu: boolean;
  cpuCores: number;
  deviceMemoryGb?: number;
  llmProvider: LlmProviderKind;
  llmModelLabel: string;
  hasCustomLlm: boolean;
  onnxLlmReady: boolean;
  hasHordeKey: boolean;
  hordeUsername?: string;
  hordeKudos?: number;
  imageProvider: ImageProviderKind;
  imageModelLabel: string;
  hasCustomImage: boolean;
  ragProvider: RagProviderKind;
  ragModel: string;
  ragReady: boolean;
  decisionProvider?: DecisionProviderKind;
  decisionModel?: string;
  decisionReady?: boolean;
  textJobs: number;
  imageJobs: number;
  ragJobs: number;
  decisionJobs?: number;
  recentFailures: number;
  updatedAt: number;
}

export interface ComputePolicy {
  balancingMode: BalancingMode;
  pinnedLlmAccountId: string | null;
  pinnedImageAccountId: string | null;
  pinnedRagAccountId: string | null;
}

export interface RecalledMemory {
  beatId: string;
  roundNumber?: number;
  score: number;
  text: string;
  preview: string;
}

export interface RagRecallMeta {
  method: 'onnx+bm25' | 'openai+bm25' | 'bm25';
  model: string;
  runnerName: string;
  recalledCount: number;
  poolSize: number;
  estimatedTokens: number;
  recalledExcerpts: {
    roundNumber?: number;
    score: number;
    preview: string;
  }[];
  updatedAt: number;
}

export interface RagWorkerStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  model?: string;
  progress?: number;
  backend?: string;
  error?: string;
}

export interface OnnxLlmWorkerStatus {
  state: 'idle' | 'loading' | 'ready' | 'generating' | 'error';
  model?: string;
  progress?: number;
  backend?: string;
  dtype?: string;
  error?: string;
}

export interface GenerationTelemetry {
  kind: 'llm' | 'image';
  runnerAccountId?: string;
  runnerName: string;
  provider: string;
  model: string;
  durationMs: number;
  estimatedTokens?: number;
  recalledCount?: number;
  timestamp: number;
}

export interface PeerNetworkStats {
  peerId: string;
  connectionState: string;
  iceConnectionState: string;
  remoteIp?: string;
  remotePort?: number;
  remoteCandidateType?: string;
  localIp?: string;
  localPort?: number;
  localCandidateType?: string;
  protocol?: string;
  rttMs?: number;
  bytesSent: number;
  bytesReceived: number;
}

export interface RelaySocketDetail {
  url: string;
  state: 'CONNECTING' | 'OPEN' | 'CLOSING' | 'CLOSED';
}

export interface DebugWireEvent {
  id: string;
  direction: 'in' | 'out';
  type: string;
  peerId?: string;
  bytes: number;
  timestamp: number;
}

export interface DebugLlmExchange {
  id: string;
  timestamp: number;
  mode: 'respond' | 'continue' | 'digest';
  provider: string;
  model: string;
  runnerName: string;
  compactMode: boolean;
  estimatedTokens: number;
  includedEntries: number;
  recalledCount: number;
  /** Full sanitized request payload sent to the backend (never includes API keys). */
  requestPayload: {
    prompt: string;
    messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
    stopSequences: string[];
    params: Record<string, unknown>;
  };
  /** Verbatim raw output returned by the LLM before sanitization or stripping. */
  rawResponse?: string;
  /** Extracted `<think>` / `reasoning_content` trace (if produced by a reasoning model). */
  reasoning?: string;
  /** Parsed narrative & agentic director/choices schema produced from rawResponse. */
  parsedResult?: {
    valid: boolean;
    validationReason?: string;
    prose?: string;
    director?: Record<string, unknown> | null;
    choices?: SuggestedChoice[];
  };
  durationMs?: number;
  error?: string;
}

export interface ModelOption {
  id: string;
  label: string;
  provider: LlmProviderKind;
  meta?: string;
}

export interface AiJobStatus {
  state: 'idle' | 'queued' | 'generating' | 'error';
  jobId?: string;
  queuePosition?: number;
  waitTime?: number;
  progress?: number;
  phaseLabel?: string;
  partialText?: string;
  tokensGenerated?: number;
  maxTokens?: number;
  tokensPerSec?: number;
  model?: string;
  provider?: string;
  runnerName?: string;
  runnerAccountId?: string;
  startedAt?: number;
  timeoutMs?: number;
  error?: string;
}

export interface ImageJobStatus {
  state: 'idle' | 'queued' | 'generating' | 'error';
  jobId?: string;
  targetEntryId?: string;
  queuePosition?: number;
  waitTime?: number;
  model?: string;
  provider?: string;
  runnerName?: string;
  runnerAccountId?: string;
  startedAt?: number;
  error?: string;
}

export interface InterruptedGeneration {
  id: string;
  roomId: string;
  kind: 'llm' | 'image';
  mode?: 'respond' | 'continue' | 'digest';
  provider: string;
  model: string;
  runnerName?: string;
  hordeJobId?: string;
  partialText?: string;
  targetEntryId?: string;
  imagePrompt?: string;
  roundNumber?: number;
  startedAt: number;
  interruptedAt: number;
  reason: string;
}

export type PeerEventKind = 'connected' | 'reconnected' | 'disconnected';

export type ToastVariant =
  | 'connected'
  | 'reconnected'
  | 'disconnected'
  | 'success'
  | 'info'
  | 'warning'
  | 'error';

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  createdAt: number;
}

export interface RoomRecord {
  roomId: string;
  role: Role;
  /** Stored strictly in local browser storage so page refresh can auto-resume encrypted rooms seamlessly. Stripped on JSON export. */
  passphrase?: string;
  createdAt: number;
  updatedAt: number;
  world: WorldConfig;
  /** Keyed by canonical accountId. */
  participants: Record<string, CharacterProfile>;
  entries: StoryEntry[];
  lastSeq: number;
  roundState?: RoundState;
}

export type TypingChannel = 'ic' | 'ooc';

export interface TypingPeerInfo {
  accountId: string;
  name: string;
  channel: TypingChannel;
  updatedAt: number;
}

export interface RelayHealth {
  connected: number;
  total: number;
}
