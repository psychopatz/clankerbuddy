export type Role = 'host' | 'guest';

export type GameMode = 'adventure';

/** Lightweight 2D spatial position for `adventure` mode (Overworld ↔ Zoomed Interior). */
export interface SpatialPosition {
  mode: 'overworld' | 'interior';
  nodeId: string;
  x: number;
  y: number;
  /** Last facing direction for sprite orientation & interaction checks. */
  facing?: 'up' | 'down' | 'left' | 'right';
  /** Active conversation thread ID while this player has a Dialogue window open (synced over P2P). */
  activeConversationId?: string | null;
  /** Entity ID (NPC id or peer accountId) this player is currently conversing with. */
  talkingTargetId?: string | null;
}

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

export type LlmProviderKind = 'horde' | 'openai-compat' | 'onnx' | 'engine-only';

export type SemanticActionIntent =
  | 'normal'
  | 'search_loot'
  | 'inspect_room'
  | 'consume_supply'
  | 'medical_care'
  | 'rest_sleep'
  | 'self_harm'
  | 'pvp_harm'
  | 'mutual_harm';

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
  /** Final effective total (after proximity correction toward calledNumber). */
  total: number;
  /** Final distance |total - calledNumber| under the proximity-guessing dice system. */
  proximityDistance?: number;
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
  calledNumber?: number;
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

export interface EntryAffliction {
  id: string;
  label: string;
  description: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  primitivePenalties: Partial<CharacterPrimitives>;
}

export interface WishRollOutcome {
  mode: WishRollMode;
  wishes: string[];
  roll: DiceRoll;
  seed: number;
  throwVector: DiceThrowVector;
  grantedStats?: CharacterStats;
  grantedPrimitives?: CharacterPrimitives;
  /** Bonus primitive point earned on an Exact / Critical Greed Roll. */
  bonusPrimitive?: PrimitiveId;
  /** Minor starting setback inflicted when a high-Greed startup roll busts. */
  entryAffliction?: EntryAffliction;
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
  calledNumber?: number;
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
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  /** Optional generated portrait image data URL for the split-pane NPC Dialogue GUI. */
  avatarDataUrl?: string;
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
  /** Optional DinoSystem-style detailed macronutrient & stomach payload (0..100 scale). */
  calories?: number;
  protein?: number;
  vitaminC?: number;
  stomachFill?: number;
  /** 0..100 spoilage/nausea risk (spoiled/raw food spikes nausea & can trigger vomiting). */
  spoilageRisk?: number;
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
  /** Optional custom meter mutations when this item is consumed/used (e.g., { mana: +40 }). */
  meterDeltas?: Record<string, number>;
  /** Optional world/status flags cleared when this item is used (e.g., ['infected', 'poisoned']). */
  clearFlags?: string[];
  /** Baseline trade value in world currency (auto-estimated if omitted). */
  baseValue?: number;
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
  /** 0..100 derived aggregate health across all 17 parts minus systemic physiological damage. */
  overallHealth: number;
  /** Persistent 0..100 systemic damage from dehydration, starvation, hypothermia, heatstroke, or severe sickness. */
  systemicDamage?: number;
  /** Current total bleeding rate (health/hour across open wounds). */
  bleedingRate: number;
  openWoundCount: number;
  bandagedWoundCount: number;
  incapacitated: boolean;
  deceased: boolean;
  deathCause?: string;
  parts: Record<BodyPartId, BodyPartState>;
}

export interface MetabolismState {
  /** 0 (empty) .. 100 (stuffed; >92% risks nausea/vomiting). */
  stomachFill: number;
  /** 0 (starved/sluggish) .. 100 (energized) bloodstream calories. */
  calories: number;
  /** 0 (weak/slow healing) .. 100 (strong) bloodstream protein. */
  protein: number;
  /** 0 (scurvy/bleeding gums) .. 100 (healthy) Vitamin C reserve. */
  vitaminC: number;
  /** 0 (calm) .. 100 (vomiting threshold >= 80). */
  nausea: number;
  /** Undigested nutrients currently sitting in the stomach, absorbed over simulated minutes. */
  pendingCalories: number;
  pendingProtein: number;
  pendingVitaminC: number;
  /** Total simulated minutes at last vomiting event (for sensory/UI feedback). */
  lastVomitedMinute?: number;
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
  /** Optional modular DinoSystem-style stomach & macronutrient state (active when coreNeeds.detailedMetabolism is ON). */
  metabolism?: MetabolismState;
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

export type UiIconSpec =
  | { kind: 'pz'; sprite: string }
  | { kind: 'emoji'; value: string }
  | { kind: 'svg'; svg: string; colorHex?: string };

export interface ActiveMoodle {
  id: MoodleId | (string & {});
  label: string;
  /** 1 (mild) .. 4 (critical/lethal). */
  severity: 1 | 2 | 3 | 4;
  iconPath: string;
  /** Optional custom emoji/SVG override (takes precedence over iconPath). */
  icon?: UiIconSpec;
  accentHex?: string;
  effect: string;
  tone: 'warning' | 'danger' | 'info';
}

export type PrimitiveId = 'vitality' | 'speed' | 'charisma' | 'perception';

export type CharacterPrimitives = Record<PrimitiveId, number>;

export interface CustomSkillDef {
  id: string;
  label: string;
  shortLabel?: string;
  icon?: UiIconSpec;
  description: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  linkedPrimitive: PrimitiveId;
  keywords: string[];
  synergyWith?: string[];
}

export type SkillId =
  | 'firstAid'
  | 'combat'
  | 'stealth'
  | 'scavenging'
  | 'mechanics'
  | 'endurance'
  | 'perception'
  | 'persuasion'
  | 'scouting';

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

export type TimeFormat = '12h' | '24h';

export type DarknessMode = 'forgiving' | 'standard' | 'hardcore';

export type LunarPhase =
  | 'new_moon'
  | 'waxing_crescent'
  | 'first_quarter'
  | 'waxing_gibbous'
  | 'full_moon'
  | 'waning_gibbous'
  | 'last_quarter'
  | 'waning_crescent';

export type WeatherKind =
  | 'clear'
  | 'overcast'
  | 'rain'
  | 'storm'
  | 'snow'
  | 'fog'
  | 'heatwave';

export type DaylightPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface PendingTimeSkip {
  id: string;
  proposerAccountId: string;
  proposerName: string;
  minutes: number;
  reason: string;
  /** Account IDs that have clicked Ready. */
  readyAccountIds: string[];
  createdAt: number;
}

export interface WorldClock {
  /** Elapsed minutes since Day 1 00:00 (e.g., 480 = Day 1 08:00 AM). */
  totalMinutes: number;
  day: number;
  hour: number;
  minute: number;
}

export interface WorldWeather {
  kind: WeatherKind;
  /** Optional custom weather ID from `world.schema.weathers` (e.g., 'nuclear_winter', 'mana_drain'). */
  customId?: string;
  /** Optional custom display label for HUD & narrator. */
  customLabel?: string;
  /** Baseline midday outdoor temperature (°C) for this campaign's climate. */
  baseTempC: number;
  /** Live outdoor ambient temperature (°C) including time-of-day curve & weather offset. */
  ambientTempC: number;
  /** 0..100 wind strength (amplifies windchill outdoors). */
  wind: number;
  /** Intertwined lunar cycle phase derived from world.clock.day. */
  lunarPhase?: LunarPhase;
  /** 0..1 effective outdoor moonlight after weather cloud-cover attenuation. */
  moonlightFactor?: number;
}

export type MeterBoundaryBehavior =
  | 'none'
  | 'drain_hp'
  | 'terminal'
  | 'incapacitate'
  | 'inflict_wound'
  | 'peak_reset'
  | 'spawn_enemy';

export interface ScenarioMeterThreshold {
  at: number;
  label: string;
  rollMod?: number;
}

export interface ScenarioMeterDef {
  id: string;
  label: string;
  description: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  colorHex: string;
  icon?: UiIconSpec;
  min: number;
  max: number;
  initial: number;
  polarity: 'higher_good' | 'lower_good' | 'fill_peak';
  /** Passive change per simulated hour (e.g., +8 Mana/hr, -4 Light/hr). */
  driftPerHour: number;
  thresholds: ScenarioMeterThreshold[];
  /** Action triggered when reaching `min` (e.g., 'drain_hp' drains the base HP buffer over time). */
  onZero?: MeterBoundaryBehavior;
  onZeroLabel?: string;
  /** Action triggered when reaching `max` (e.g., 'drain_hp' or 'peak_reset'). */
  onMax?: MeterBoundaryBehavior;
  onMaxLabel?: string;
  /** HP drained per simulated hour when sitting at a `drain_hp` boundary (default 18). */
  hpDrainPerHour?: number;
  /** Reset value used when `peak_reset` fires (defaults to `min`). */
  resetTo?: number;
  /** When true, bar stays hidden from HUD & LLM until triggered by a rule/attack (e.g., Infection countdown). */
  hiddenUntilTriggered?: boolean;
}

export interface ScenarioWeatherDef {
  id: string;
  label: string;
  description: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  accentHex: string;
  icon?: UiIconSpec;
  tempOffsetC: number;
  wind: number;
  wetnessPerHour: number;
  ambienceStyle: 'wind' | 'rain' | 'storm' | 'eerie' | 'scifi' | 'calm';
  /** Direct hourly effects on custom meters or core needs when outdoors. */
  meterEffects?: { meterId: string; deltaPerHour: number }[];
  garmentWearPerHour?: number;
}

export interface ScenarioAfflictionSkin {
  /** Overrides default clinical titles per canonical wound archetype. */
  archetypeLabels?: Partial<Record<WoundArchetype, string>>;
  /** Overrides default medical care labels (e.g., 'bandage' -> 'Aftercare Wrap'). */
  treatmentLabels?: Partial<Record<MedicalActionKind, string>>;
  /** Hint for GM wound naming tone (e.g., "clinical trauma", "arcane curses", "sensual marks"). */
  toneHint?: string;
}

export interface WorldCoreNeedsConfig {
  hunger: boolean;
  thirst: boolean;
  fatigue: boolean;
  boredom: boolean;
  temperature: boolean;
  /** When false, hitting terminal state triggers non-lethal recovery/aftercare instead of permadeath corpse drop. */
  lethalMode: boolean;
  /** Optional modular DinoSystem-style Stomach Fill, Digestion, Vomiting, Calories, Protein & Vitamin C system. */
  detailedMetabolism?: boolean;
}

export interface WorldOddsConfig {
  /** 0.25..2.5 multiplier on needs, bleeding, and passive meter drift. */
  needsPace: number;
  /** 10..95 base % chance to find useful loot while scavenging. */
  scavengeFindChance: number;
  /** 0..100 % chance a botched scavenge inflicts a wound (vs attracting an encounter). */
  scavengeWoundChance: number;
  /** 0..100 % chance noisy misses or bad scavenges spawn a room encounter. */
  encounterChance: number;
  /** 0..1.5 multiplier on worn clothing protection absorption. */
  clothingProtectionScale: number;
  /** 0..100 % chance weather shifts every >=2 simulated hours. */
  weatherShiftChance: number;
}

export interface WorldUiTheme {
  accentHex?: string;
  bodyTabLabel?: string;
  /** Primary vertical body bar override (e.g., "Overall Health" -> "Jizz Meter" / "Composure"). */
  primaryBarLabel?: string;
  primaryBarPolarity?: 'drain_to_zero' | 'fill_to_peak';
  primaryBarHighHex?: string;
  primaryBarMidHex?: string;
  primaryBarLowHex?: string;
  /** Custom Heart icon (emoji or sanitized inline SVG) replacing PZ Heart_On. */
  heartIcon?: UiIconSpec;
  /** Optional tint applied to the 17-part silhouette (e.g., hologram cyan). */
  silhouetteTintHex?: string;
  /** Custom label for Incapacitated state (e.g., "Exhausted", "Overstimulated"). */
  incapacitatedLabel?: string;
  /** Custom label for Terminal/Dead state (e.g., "Deceased", "Passed Out", "Spent"). */
  terminalLabel?: string;
  /** Per-moodle custom label and/or emoji/SVG override. */
  moodleOverrides?: Partial<Record<MoodleId, { label?: string; icon?: UiIconSpec }>>;
}

export type WorldBorderKind =
  | 'ocean_island'
  | 'mountain_ring'
  | 'quarantine_wall'
  | 'canyon_chasm'
  | 'wasteland_storm'
  | 'dense_wilderness';

export interface WorldBorderConfig {
  /** Natural/narrative impassable boundary surrounding the Overworld region. */
  kind: WorldBorderKind;
  /** Human-readable name (e.g. "Blackwater Reef", "Jagged Alpine Peaks", "Military Containment Wall"). */
  label: string;
  /** Playable radius in 16x16 chunks from world origin (1..4, default 2 -> ~64x64 tiles). */
  radiusChunks?: number;
  /** Short flavor message when a player bumps into the world boundary. */
  impassableReason?: string;
}

export interface OverworldEntity {
  id: string;
  kind: 'hostile' | 'trader' | 'survivor' | 'wildlife';
  name: string;
  role: string;
  /** Global Overworld tile coordinates (unbounded integer grid). */
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  behavior: 'patrol' | 'stalker' | 'wander' | 'camp';
  homeX: number;
  homeY: number;
  /** Chunk key (`"cx,cy"`) where this entity spawned so defeated entities never phantom-respawn. */
  spawnChunk: string;
  accent?: string;
  defeated?: boolean;
}

export type InteriorWallStyle = 'brick' | 'stone' | 'wood' | 'metal' | 'cave' | 'bamboo';

export type InteriorFloorStyle =
  | 'wood_planks'
  | 'stone_slab'
  | 'concrete'
  | 'ceramic_tile'
  | 'metal_grate'
  | 'cave_earth';

export type FloorAmbientProp =
  | 'moss'
  | 'cracks'
  | 'clutter'
  | 'puddles'
  | 'ash'
  | 'cobwebs'
  | 'rugs';

export interface InteriorThemeConfig {
  /** Modular SVG material style for interior walls. */
  wallStyle?: InteriorWallStyle;
  /** Modular SVG material style for interior floors (overrides default sub-room material). */
  floorStyle?: InteriorFloorStyle;
  /** Primary wall fill hex color (e.g. "#475569", "#5c3d2e"). */
  wallColor?: string;
  /** Wall trim / coping / mortar highlight hex color. */
  wallAccentColor?: string;
  /** Primary indoor floor hex color. */
  floorColor?: string;
  /** Secondary indoor floor tint hex color. */
  floorAltColor?: string;
  /** Optional sparse ambient floor storytelling details (moss, cracks, clutter, puddles, ash, cobwebs, rugs). */
  ambientProps?: FloorAmbientProp[];
  /** Optional custom accent tint hex for ambient details (e.g. glowing moss "#34d399", volcanic ash "#fb923c"). */
  ambientColor?: string;
}

export interface WorldGeography {
  /** Concrete region anchor preventing biome drift (e.g., "San Francisco — Foggy Coastal Metropolis"). */
  regionAnchor: string;
  /** Comma-separated allowed local place types. */
  allowedPlaceTypes: string[];
  /** Optional list of place types/keywords that renew loot spots over time (e.g. ["Forest", "Riverbank", "Orchard"]). */
  renewablePlaceTypes?: string[];
  /** Explicit negative constraints (e.g., "No alpine peaks / Mt. Everest, no deserts"). */
  forbiddenMotifs: string[];
  /** Configurable total room count on the World Graph (5..24, default 7). */
  mapRoomCount: number;
  /** 'expedition' has a final boss/goal room; 'sandbox' creates interconnected living loops. */
  mapMode: 'expedition' | 'sandbox';
  /** Scenario-defined natural boundary surrounding the chunked Overworld (island, mountains, wall, etc.). */
  worldBorder?: WorldBorderConfig;
  /** Optional LLM-authored interior wall material and color palette for indoor rooms. */
  interiorTheme?: InteriorThemeConfig;
  /** Optional starting shelter tier (defaults to 'outdoor' / Overworld arrival — never forced into a house!). */
  startingShelter?: RoomShelterKind;
  /** Optional genre-authentic name pool for procedural Overworld encounters (replaces any default names). */
  npcNamePool?: string[];
  /** DinoSystem-style day/night outdoor temperature swing in °C (default 7°C: coldest pre-dawn, warmest afternoon). */
  diurnalSwingC?: number;
  /** Comfortable sleeping temperature range [minC, maxC] before thermal penalties or sleep prevention (default [14, 27]). */
  sleepComfortRangeC?: [number, number];
  /** Per-scenario loot regeneration & abstracted scavengeResource point-to-spot replenishment policy. */
  lootRegen?: {
    mode: 'none' | 'renewable_only' | 'all_rooms';
    /** Abstracted loot points recovered per 24h (0..50, default 16). */
    regenPerDay?: number;
    /** Abstracted loot points spent to replenish/respawn 1 searched container (15..40, default 25). */
    spotRespawnCost?: number;
    /** Minimum hours before a searched container can be replenished (default 8h). */
    cooldownHours?: number;
  };
}

export interface ScenarioCurrency {
  name: string;
  symbol: string;
  icon?: UiIconSpec;
  startingBalance: number;
  barterOnly?: boolean;
}

export interface ScenarioCustomRecipe {
  id: string;
  name: string;
  description: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  minutesSpent: number;
  requiresHeat?: boolean;
  requiredSkill?: SkillId;
  ingredientTags: string[];
  outputItem: GearItem;
}

export type RuleTriggerKind =
  | 'on_tick'
  | 'on_turn_end'
  | 'on_roll_miss'
  | 'on_roll_crit'
  | 'on_enter_room'
  | 'on_scavenge'
  | 'on_item_used'
  | 'on_combat_start'
  | 'on_combat_round'
  | 'on_weather_change'
  | 'on_wound_inflicted'
  | 'on_custom_action'
  | 'on_craft'
  | 'on_sleep'
  | 'on_barricade_hit'
  | 'on_facility_built';

export type RuleComparator = '<' | '<=' | '==' | '!=' | '>=' | '>';

export type RuleCondition =
  | { kind: 'meter'; meterId: string; op: RuleComparator; value: number }
  | { kind: 'body_health'; op: RuleComparator; value: number }
  | { kind: 'body_bleeding'; op: RuleComparator; value: number }
  | { kind: 'body_temp'; op: RuleComparator; value: number }
  | { kind: 'need'; needId: keyof PhysiologyNeeds; op: RuleComparator; value: number }
  | { kind: 'room_dark'; value: boolean }
  | { kind: 'room_indoor'; value: boolean }
  | { kind: 'room_heated'; value: boolean }
  | { kind: 'room_noise'; op: RuleComparator; value: number }
  | { kind: 'weather'; weatherId: string; negate?: boolean }
  | { kind: 'is_night'; value: boolean }
  | { kind: 'party_alone'; value: boolean }
  | { kind: 'has_item_tag'; tag: string; negate?: boolean }
  | { kind: 'wearing_tag'; tag: string; negate?: boolean }
  | { kind: 'chance'; percent: number }
  | { kind: 'day'; op: RuleComparator; value: number }
  | { kind: 'has_flag'; flag: string; negate?: boolean }
  | { kind: 'in_combat'; value: boolean }
  | { kind: 'wound_archetype'; archetype: WoundArchetype; negate?: boolean }
  | { kind: 'action_id'; actionId: string }
  | { kind: 'room_shelter'; shelter: RoomShelterKind; negate?: boolean }
  | { kind: 'room_windows_broken'; value: boolean }
  | { kind: 'room_roof_intact'; value: boolean }
  | { kind: 'hour'; op: RuleComparator; value: number }
  | { kind: 'room_is_safehouse'; value: boolean }
  | { kind: 'room_has_facility'; facilityId: string; minLevel?: number; negate?: boolean }
  | { kind: 'room_barricade'; op: RuleComparator; value: number }
  | { kind: 'room_condition'; op: RuleComparator; value: number }
  | { kind: 'group'; logic: 'ALL' | 'ANY'; negate?: boolean; conditions: RuleCondition[] };

export type RuleAction =
  | { kind: 'adjust_meter'; meterId: string; delta: number; perHour?: boolean }
  | { kind: 'set_meter'; meterId: string; value: number }
  | { kind: 'trigger_terminal'; cause: string; forceLethal?: boolean }
  | { kind: 'incapacitate'; reason: string }
  | { kind: 'inflict_wound'; archetype: WoundArchetype; severity: 1 | 2 | 3 | 4; label?: string }
  | { kind: 'roll_difficulty_mod'; delta: -2 | -1 | 1 | 2; category?: string }
  | { kind: 'spawn_enemy'; name: string; vitality: number }
  | { kind: 'shift_weather'; weatherId: string }
  | { kind: 'adjust_money'; delta: number }
  | { kind: 'set_ui_icon'; target: 'heart'; icon: UiIconSpec }
  | { kind: 'set_accent'; colorHex: string }
  | { kind: 'log_event'; text: string }
  | { kind: 'set_flag'; flag: string }
  | { kind: 'clear_flag'; flag: string }
  | { kind: 'toast'; text: string; tone?: 'info' | 'warning' | 'error' | 'success' }
  | { kind: 'adjust_hp'; delta: number }
  | { kind: 'grant_item'; itemName: string }
  | { kind: 'consume_item'; itemNameOrTag: string }
  | { kind: 'damage_pursuer'; amount: number }
  | { kind: 'adjust_barricade'; delta: number }
  | { kind: 'adjust_room_condition'; delta: number }
  | { kind: 'adjust_room_noise'; delta: number }
  | { kind: 'unlock_goal'; goalId: string }
  | { kind: 'complete_goal'; goalId: string }
  | { kind: 'fail_goal'; goalId: string }
  | { kind: 'apply_status'; statusId: string; durationMinutes?: number }
  | { kind: 'clear_status'; statusId: string };

export interface WorldRuleBlock {
  id: string;
  name: string;
  enabled: boolean;
  trigger: RuleTriggerKind;
  logic: 'ALL' | 'ANY';
  conditions: RuleCondition[];
  actions: RuleAction[];
  cooldownMinutes?: number;
  narrativeHint?: string;
}

export interface RuleTraceEntry {
  timestamp: number;
  ruleId: string;
  ruleName: string;
  actorName: string;
  trigger: RuleTriggerKind;
  summary: string;
}

export type InhabitantFaction = 'friendly' | 'neutral' | 'enemy' | 'boss';

export interface EnemyAttackEffect {
  /** Move label substring or '*' for any attack by this enemy. */
  moveLabel?: string;
  woundType?: WoundArchetype;
  meterDeltas?: Record<string, number>;
  setFlag?: string;
  /** Optional custom scenario status ID from `schema.customStatuses[]` applied on hit. */
  applyStatusId?: string;
  /** 1..100 probability on hit (default 100). */
  chancePercent?: number;
}

export type NpcRelationshipStage =
  | 'stranger'
  | 'acquaintance'
  | 'friend'
  | 'dating'
  | 'partner'
  | 'married'
  | 'rival';

export interface NpcScheduleSlot {
  startHour: number; // 0..23
  endHour: number;   // 1..24
  /** Room title or place-type keyword (e.g. "Bakery", "Apartment", "Clinic"). */
  locationHint: string;
  activity: string;
}

export interface WorldJobDef {
  id: string;
  title: string;
  icon?: UiIconSpec;
  /** Place keyword where this job can be worked (or empty for anywhere). */
  locationHint?: string;
  payPerShift: number;
  hoursSpent: number;
  skill?: SkillId;
  fatigueCost?: number;
}

export interface WorldRecurringBillDef {
  id: string;
  label: string;
  icon?: UiIconSpec;
  amount: number;
  everyNDays: number;
  lastPaidDay?: number;
  /** World flag set if the player cannot afford the bill when due (e.g. 'rent_overdue'). */
  onUnpaidFlag?: string;
}

export type ScenarioSharingMode = 'public' | 'p2p_only' | 'private';

export interface ScenarioForkMeta {
  scenarioId: string;
  title: string;
  authorHandle: string;
}

export interface CommunityScenarioManifest {
  scenarioId: string;
  version: number;
  contentHash: string;
  authorPubkey: string;
  signature: string;
  title: string;
  summary: string;
  authorHandle: string;
  genre?: string;
  contentTone?: WorldContentTone;
  mapMode?: 'expedition' | 'sandbox';
  tags: string[];
  gradeLetter?: 'S' | 'A' | 'B' | 'C' | 'D';
  gradeScore?: number;
  sizeKb: number;
  updatedAt: number;
  forkedFrom?: ScenarioForkMeta;
  seederCount?: number;
  source?: 'p2p' | 'nostr' | 'both';
}

export interface CommunityHubPrivacySettings {
  /** Master toggle for browsing/connecting to the serverless Community Scenario Hub. */
  enabled: boolean;
  /** Co-seed imported public community scenarios while online (BitTorrent swarm). */
  autoSeedImported: boolean;
  /** Default visibility when creating a new custom mold ('public' by default; opt-out to 'private'). */
  defaultSharing: ScenarioSharingMode;
  /** Publish under "Anonymous" instead of account handle. */
  anonymousPublish: boolean;
  /** Hide scenarios marked contentTone === 'mature_18'. */
  hideMature: boolean;
}

export interface PublicRoomBeacon {
  roomId: string;
  title: string;
  hostHandle: string;
  playerCount: number;
  maxPlayers: number;
  contentTone?: WorldContentTone;
  mapMode?: 'expedition' | 'sandbox';
  hasPassphrase: boolean;
  updatedAt: number;
}

export interface EnemyLootDrop {
  itemName: string;
  kind?: GearKind;
  effect?: GearEffect;
  tags?: string[];
  /** 1..100 probability of dropping on defeat. */
  chancePercent: number;
  /** Optional currency reward range dropped alongside/instead of items. */
  moneyMin?: number;
  moneyMax?: number;
}

export interface NpcPersonalityProfile {
  temperament: string;
  speechStyle: string;
  moralLine: string;
  motivation: string;
}

export interface WorldInhabitantDef {
  id: string;
  name: string;
  faction: InhabitantFaction;
  role: string;
  description: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  /** Emoji or sanitized 24x24 SVG sprite (0 LLM tokens). */
  icon?: UiIconSpec;
  /** Optional AI-generated enemy/NPC portrait or sprite data URL. */
  spriteDataUrl?: string;
  /** Enemy/Boss starting vitality (2..8). */
  vitality?: number;
  threatLevel?: 1 | 2 | 3;
  /** Bespoke telegraphed JRPG combat intents (e.g., "Lunging Frostbite · Heavy"). */
  signatureMoves?: string[];
  /** Deterministic mechanical payloads on enemy hit (e.g., Zombie Bite -> bite wound + infection +25). */
  attackEffects?: EnemyAttackEffect[];
  /** Deterministic loot/currency drops rolled when this enemy is defeated. */
  drops?: EnemyLootDrop[];
  /** Whether this enemy can continuously respawn in encounters (default true for regular enemies, false for bosses). */
  respawnable?: boolean;
  /** Optional world flag required for this enemy to spawn/respawn (e.g., 'outbreak_active'). */
  requiresFlag?: string;
  /** Simulated minutes needed for this enemy to traverse 1 map hop when chasing a player (e.g. 10 = sprinter, 25 = shambler). */
  pursuitSpeedMinutes?: number;
  /** Daily time-of-day routine for living ecosystem simulation. */
  schedule?: NpcScheduleSlot[];
  /** Item names or tags this NPC loves as gifts (+trust / romance). */
  likes?: string[];
  /** Item names or tags this NPC dislikes as gifts (-trust). */
  dislikes?: string[];
  /** Visible strength/behavioral traits (e.g. ["Steady Nerves", "Empathetic"]). */
  traits?: string[];
  /** Hidden personal flaw masked by Fog-of-War until rapport/discovery (e.g. "Clumsy", "Suspicious"). */
  flaw?: string;
  /** Compact skill levels (1..5) driving follower assist & room services. */
  skills?: Partial<Record<SkillId, number>>;
  /** Explicit grounded capabilities (e.g. ["Field Surgery", "Gear Repair"]). */
  capabilities?: string[];
  /** Optional initiative Speed rating (1..5; drives Darkest Dungeon turn-order placement). */
  speed?: number;
  /** If true, spawns directly in the starting room already met & following the player from Turn 1. */
  startsWithPlayer?: boolean;
  /** Optional starting bond tier when spawning (e.g. "spouse" = Wife/Husband, "partner", "friend"). */
  initialRelationship?: 'stranger' | 'acquaintance' | 'friend' | 'partner' | 'spouse';
  /** Custom relationship title displayed on the companion card (e.g., "Wife", "Bodyguard", "Squadmate"). */
  relationLabel?: string;
  /** Structured voice, moral boundary & personal drive for grounded LLM roleplay. */
  personalityProfile?: NpcPersonalityProfile;
}

export type GmStorytellerStyle = 'balanced' | 'chaotic' | 'merciful' | 'brutal';
export type WorldContentTone = 'grounded' | 'gritty' | 'cozy' | 'mature_18';

export interface WorldGmPersona {
  id: string;
  name: string;
  icon?: UiIconSpec;
  style: GmStorytellerStyle;
  /** 1-line GM voice & demeanor injected into static system context. */
  demeanor: string;
}

export interface WorldFateTokenConfig {
  name: string;
  icon?: UiIconSpec;
  startingCount: number;
  maxCount?: number;
}

export interface WorldTraitOption {
  id: string;
  name: string;
  description: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  icon?: UiIconSpec;
  category?: string;
}

export interface WorldTraitPool {
  strengths: WorldTraitOption[];
  flaws: WorldTraitOption[];
}

export interface WorldStarterItemOption {
  id: string;
  name: string;
  icon?: UiIconSpec;
  tier: 'common' | 'uncommon' | 'rare';
  kind?: GearKind;
  effect?: GearEffect;
  tags?: string[];
}

export interface WorldActionVerbDef {
  id: string;
  label: string;
  icon?: UiIconSpec;
  keywords: string[];
  skill?: SkillId;
  difficultyDice?: 1 | 2 | 3 | 4;
  onSuccessMeters?: Record<string, number>;
  onFailMeters?: Record<string, number>;
  narrativeHint?: string;
}

export interface WorldOccupationDef {
  id: string;
  label: string;
  tagline: string;
  icon?: UiIconSpec;
  /** Strictly gated by Engine Law: max 2 per skill, max 4 total points. */
  startingSkills: Partial<Record<SkillId, number>>;
  /** Up to 3 balanced starter item names (auto-converted to GearItem). */
  starterGearNames?: string[];
}

export interface WorldStatProfileDef {
  id: string;
  label: string;
  /** Strictly gated by clampCharacterStats ([-1..3], sum <= 3). */
  stats: CharacterStats;
}

export type GoalKind = 'main' | 'side' | 'personal' | 'hidden';
export type GoalScope = 'party' | 'personal';
export type GoalStatus = 'locked' | 'active' | 'completed' | 'failed';

export type GoalCondition =
  | { kind: 'reach_location'; location: string; requireCleared?: boolean }
  | { kind: 'survive_days'; days: number }
  | { kind: 'npc_survive_days'; npcName: string; days: number }
  | { kind: 'collect_items'; itemNameOrTag: string; count?: number }
  | { kind: 'npc_has_item'; npcName: string; itemNameOrTag: string; count?: number }
  | { kind: 'defeat_target'; targetName: string; count?: number }
  | {
      kind: 'npc_relation';
      npcName: string;
      stance?: NpcStance;
      stage?: NpcRelationshipStage;
      minTrust?: number;
      flag?: string;
    }
  | { kind: 'has_flag'; flag: string }
  | { kind: 'reach_meter'; meterId: string; op: RuleComparator; value: number }
  | { kind: 'reach_currency'; amount: number }
  | { kind: 'explore_nodes'; count: number }
  | { kind: 'clear_nodes'; count: number };

export interface GoalReward {
  money?: number;
  fateTokens?: number;
  setFlag?: string;
  meterDeltas?: Record<string, number>;
  itemName?: string;
  toast?: string;
}

export interface WorldGoalDef {
  id: string;
  title: string;
  description: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  icon?: UiIconSpec;
  kind: GoalKind;
  scope?: GoalScope;
  /** Optional owner accountId for personal co-op goals. */
  ownerAccountId?: string;
  status: GoalStatus;
  /** Optional world flag required before this goal unlocks from 'locked' -> 'active'. */
  requiresFlag?: string;
  /** Optional day deadline — if world clock passes deadlineDay while incomplete, goal fails. */
  deadlineDay?: number;
  /** If true, completing this goal declares Campaign Victory (default false in Sandbox). */
  endsCampaign?: boolean;
  logic?: 'ALL' | 'ANY';
  conditions: GoalCondition[];
  rewards?: GoalReward;
  /** Compact progress text computed dynamically by the engine (e.g. "Day 3/7 · Dr. Evelyn Alive"). */
  progressLabel?: string;
  /** Marks emergent goals dynamically spawned mid-game by the GM via DIRECTOR: GOAL_ADD. */
  source?: 'schema' | 'gm' | 'player';
}

export type CustomStatusCategory = 'buff' | 'debuff' | 'ailment' | 'mental' | 'social';

export interface CustomStatusDef {
  id: string;
  name: string;
  category: CustomStatusCategory;
  icon?: UiIconSpec;
  color?: string;
  /** Default duration in simulated minutes (omit or 0 = persists until cured). */
  durationMinutes?: number;
  /** Flat % bonus/penalty on unified RPG skill checks (-25..+25). */
  skillCheckDelta?: number;
  /** Multiplier on Stamina cap (0.35..1.25). */
  staminaCapMult?: number;
  /** Passive HP delta per simulated hour (-12..+12). */
  hpDeltaPerHour?: number;
  /** Passive custom meter deltas per simulated hour. */
  meterDeltasPerHour?: Record<string, number>;
  /** Item/action tags that cure this status when consumed/used (e.g. ["antidote", "medical", "rest"]). */
  curesWithTags?: string[];
  /** 1-line sensory cue injected into LLM narration & NPC prompts while active. */
  narrativeCue?: string;
}

export interface ActiveStatusEffect {
  statusId: string;
  name: string;
  category: CustomStatusCategory;
  color?: string;
  icon?: UiIconSpec;
  /** Remaining simulated minutes (undefined = persists until cured). */
  remainingMinutes?: number;
  appliedAtMinute: number;
  source?: string;
}

export interface WorldSchema {
  schemaVersion: 1;
  coreNeeds: WorldCoreNeedsConfig;
  odds: WorldOddsConfig;
  uiTheme: WorldUiTheme;
  afflictions: ScenarioAfflictionSkin;
  meters: ScenarioMeterDef[];
  weathers: ScenarioWeatherDef[];
  geography: WorldGeography;
  currency: ScenarioCurrency;
  customItems: GearItem[];
  customRecipes: ScenarioCustomRecipe[];
  /** Darkness & light-source strictness for this scenario (default 'standard'). */
  darknessMode?: DarknessMode;
  rules: WorldRuleBlock[];
  /** RimWorld-style GM Storyteller persona controlling event pacing & prose voice. */
  gmPersona?: WorldGmPersona;
  /** Explicit tone boundary (e.g., grounded, gritty, cozy, mature_18). */
  contentTone?: WorldContentTone;
  /** Era & material culture guide for coherent emergent item generation (0 bloat, prevents drift). */
  lootLore?: string;
  /** Strategic reroll meta-token config (defaults to 3 🍀 Fate Tokens). */
  fateToken?: WorldFateTokenConfig;
  /** Curated scenario trait pool feeding the Greed-to-Dice startup & Pure RNG draft. */
  traitPool?: WorldTraitPool;
  /** Curated tiered starter items feeding the Greed-to-Dice startup & Pure RNG draft. */
  starterItemPool?: WorldStarterItemOption[];
  /** Scenario-specific custom verbs/capabilities (e.g., Disinfect Bite, Jack In, Channel Ward, Flirt). */
  customActions?: WorldActionVerbDef[];
  /** Grounded regional cast (Friendlies, Neutrals, Enemies, Bosses) with sprites & moves. */
  inhabitants?: WorldInhabitantDef[];
  /** Gated custom scenario occupations (up to 6, max 4 skill pts each). */
  occupations?: WorldOccupationDef[];
  /** Gated catered starting stat builds (up to 4, sum <= 3). */
  statProfiles?: WorldStatProfileDef[];
  /** Declarative sandbox/expedition goals & contracts (main, side, personal, hidden chains). */
  goals?: WorldGoalDef[];
  /** Schema-driven custom status effects, ailments, buffs, curses & social moods. */
  customStatuses?: CustomStatusDef[];
  /** Repeatable shift jobs for day-to-day life-sim / sandbox economies. */
  jobs?: WorldJobDef[];
  /** Recurring bills/rent/upkeep obligations checked automatically on day rollover. */
  recurringBills?: WorldRecurringBillDef[];
  /** Scenario-agnostic buildable & upgradeable safehouse/building facilities with declarative modifiers & MacGuffin parts. */
  facilities?: WorldFacilityDef[];
  /** Dedicated Narrator Voice / Persona slot controlling prose tone & anti-cliché voice (strict 3rd-person). */
  narratorVoice?: {
    presetId: 'dry_camera' | 'gritty_realism' | 'slice_of_life' | 'noir_minimal' | 'custom';
    customPrompt?: string;
  };
  /** Scenario-agnostic weather/foresight access rule (e.g. Radio, Clairvoyance spell with Mana cost, Met-Sat). */
  forecastAccess?: WorldForecastAccessConfig;
  /** Schema-driven escalating world events / calendar arcs (e.g. Day 3 Power Grid Failure, Blood Moon, Market Caravan). */
  worldEvents?: WorldEventArcDef[];
  /** Scenario-authored custom skills tailored to the setting, linked to universal primitives. */
  skills?: CustomSkillDef[];
  /** Scenario-packaged character creation rules (free primitive points, cap, and dice gambling). */
  characterCreation?: WorldCharacterCreationConfig;
}

export interface WorldCharacterCreationConfig {
  /** Base unallocated primitive points granted by this scenario (default 4, range 2..12). */
  startingPrimitivePoints: number;
  /** Maximum value any single primitive can start at during creation (default 4, range 3..5). */
  maxPrimitiveAtStart?: number;
  /** Whether players can take a 1-shot 3D Dice Gamble to increase their primitive point pool (default true). */
  allowPrimitiveGamble?: boolean;
}

export interface WorldForecastAccessConfig {
  /** Label shown in the Forecast UI (e.g. "Emergency Weather Radio", "Clairvoyance Spell"). */
  label: string;
  /** How many hours ahead are revealed when unlocked (4..48, e.g. 10h for Clairvoyance, 24h for Radio). */
  horizonHours: number;
  /** Optional item name/tag that unlocks forecasting (e.g. "radio", "scrying_orb", "barometer"). */
  requiredItemTag?: string;
  /** Optional safehouse facility ID or category that unlocks forecasting (e.g. "comms", "power_rig"). */
  requiredFacilityId?: string;
  /** Optional world flag or character ability/skill that unlocks forecasting (e.g. "clairvoyance", "radio_online"). */
  requiredFlagOrAbility?: string;
  /** Optional resource constraint paid to check/cast the forecast (e.g. { meterId: "mana", cost: 10 }). */
  meterCost?: { meterId: string; cost: number };
  /** Grounded lock hint shown when requirements are not met. */
  lockedHint: string;
}

export type FacilityCategory =
  | 'rest'
  | 'heat'
  | 'craft'
  | 'storage'
  | 'water'
  | 'power'
  | 'medical'
  | 'defense'
  | 'comms'
  | 'food'
  | 'custom';

export interface FacilityModifiers {
  /** Reduces ambush/encounter chance in this room (per level, e.g. -25 for Turret/Alarm). */
  encounterChanceMod?: number;
  /** Reduces barricade breach damage AND deals auto counter-damage to attacking pursuers (per level). */
  barricadeDefenseBonus?: number;
  /** Multiplier bonus to sleep fatigue recovery & overnight healing (per level, e.g. 0.25). */
  restRecoveryBonus?: number;
  /** Skill check correctiveness bonus inside this room (e.g. { firstAid: 1, mechanics: 1 }). */
  skillRollBonus?: Partial<Record<SkillId, number>>;
  /** Extra safehouse stash item slots (per level). */
  stashCapacityBonus?: number;
  /** Passive hourly meter deltas while resting/staying inside this room. */
  hourlyMeterDeltas?: Record<string, number>;
  /** Passive item deposited into safehouse stash every N hours (optionally gated by weatherId). */
  producesItemName?: string;
  producesEveryHours?: number;
  producesRequiresWeather?: string;
  /** Automatically provides room heat / bright lighting while intact. */
  providesHeat?: boolean;
  providesLight?: boolean;
  /** Acoustic noise added per hour while active (e.g. Gas Generator +6, Solar 0). */
  noisePerHour?: number;
  /** World flag asserted while this facility is built & intact so rules[] & goals[] can react. */
  grantsFlag?: string;
}

export interface FacilityUpgradePart {
  level: 2 | 3;
  /** Setting-flavored MacGuffin item name (e.g. "Deep-Cycle Marine Battery", "Runed Bellows"). */
  itemName: string;
  icon?: UiIconSpec;
  /** Grounded exploration hint (e.g. "Likely found in garages or warehouses"). */
  searchHint: string;
  /** Optional place keyword used to plant this part in a matching distant room. */
  placeTag?: string;
}

export interface WorldFacilityDef {
  id: string;
  name: string;
  description: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  icon: UiIconSpec;
  category: FacilityCategory;
  maxLevel: 1 | 2 | 3;
  /** Cash/Gold cost to build Lv1 (supports modern/life-sim purchasing). */
  buildCostMoney: number;
  /** Optional material/item tags to build Lv1 via scavenging instead of Cash. */
  buildIngredientTags?: string[];
  /** Optional MacGuffin Key Parts required for Lv2 / Lv3 upgrades (planted on the map to promote exploration!). */
  upgradeParts?: FacilityUpgradePart[];
  /** Declarative, scenario-agnostic mechanical modifiers scaled by facility level. */
  modifiers?: FacilityModifiers;
}

export interface RoomFacilityInstance {
  facilityId: string;
  name: string;
  level: 1 | 2 | 3;
  /** 0..100 wear & tear condition; degrades slowly over days/storms. */
  condition: number;
  /** Accumulated simulated minutes toward next passive production cycle. */
  productionAccumMinutes?: number;
}

export interface RoomBaseState {
  ownership: 'claimed' | 'rented' | 'owned';
  claimedByAccountId?: string;
  claimedByName?: string;
  /** Optional custom name for the safehouse/outpost. */
  label?: string;
  /** 0..100 structural integrity (decays in storms; <40 re-opens leaks/drafts). */
  condition: number;
  /** 0..100 entry fortification (absorbs pursuer breaches before enemies enter!). */
  barricade: number;
  /** Persistent safehouse storage locker (shared by party). */
  stash: GearItem[];
  /** Built/upgraded functional facilities inside this building. */
  facilities: RoomFacilityInstance[];
  /** Tracked MacGuffin part keys already planted on the map for this base so they are never double-planted. */
  plantedPartKeys?: string[];
  /** Linked recurringBill id if this home is rented (unpaid rent warns/locks). */
  linkedBillId?: string;
  /** Last simulated day wear-and-tear was applied. */
  lastUpkeepDay?: number;
}

export type AbilityKind = 'skill' | 'spell' | 'perk';
export type AbilityEffect = 'boost' | 'heal' | 'calm_threat' | 'progress' | 'utility';

export type CombatMoveEffectKind =
  | 'damage'
  | 'heavy'
  | 'stagger'
  | 'aoe'
  | 'drain'
  | 'guard_buff';

export interface CharacterAbility {
  id: string;
  name: string;
  kind: AbilityKind;
  cost: number;
  category: string;
  bonus: number;
  effect: AbilityEffect;
  tags: string[];
  /** Optional custom scenario meter spent when casting (e.g. 'mana', 'battery', 'ki', 'sanity'). */
  meterId?: string;
  /** Amount spent from `meterId` (positive number deducted on cast). */
  meterCost?: number;
  /** Tactical combat behavior (single-target, heavy, stagger, AoE pack hit, drain/heal, or guard buff). */
  combatEffectKind?: CombatMoveEffectKind;
  /** Optional anatomical wound archetype inflicted (e.g. 'burn', 'laceration', 'fracture'). */
  woundType?: WoundArchetype;
  /** Optional custom SVG/emoji icon for the battle deck. */
  icon?: UiIconSpec;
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

export type RoomShelterKind =
  | 'indoor_sealed'
  | 'underground_cave'
  | 'covered_open'
  | 'camp_shelter'
  | 'outdoor';

export interface RoomExit {
  toNodeId: string;
  label: string;
  /** Spoiler-free directional passage lead shown before the target room is visited or scouted. */
  passageLabel?: string;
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
  /** Pre-baked atmospheric LLM vignette describing the physical object before inspecting. */
  vignette?: string;
  /** Pre-baked atmospheric LLM reveal describing what close inspection uncovers. */
  inspectVignette?: string;
}

export type CorpseDecayStage = 'fresh' | 'stale' | 'rotten' | 'bones';

export interface RoomCorpse {
  id: string;
  characterName: string;
  occupation?: OccupationId;
  gender?: Gender;
  diedAtMinute: number;
  cause: string;
  loot: GearItem[];
  money?: number;
  disposed?: boolean;
  /** Time-driven decay lifecycle: fresh -> stale -> rotten -> bones -> auto-GC. */
  decayStage?: CorpseDecayStage;
}

export type EnemyIntentKind = 'heavy' | 'quick' | 'prowl' | 'debuff';
export type EnemyStance = 'aggressive' | 'guarding' | 'staggered';
export type EnemyStatusKind = 'staggered' | 'blinded' | 'pinned' | 'burning' | 'exposed' | 'panicked';
export type CombatActionKind = 'strike' | 'tactical' | 'guard' | 'item' | 'flee' | 'prop' | 'parley' | 'stunt';
export type TerrainTag = 'smoke_cover' | 'slick_ground' | 'burning_floor' | 'broken_cover' | 'pitch_dark';

export interface CombatProp {
  id: string;
  label: string;
  verb: string;
  effectKind: 'cover' | 'topple' | 'hazard' | 'escape' | 'light';
  used: boolean;
  hint: string;
}

export interface EnemyIntent {
  label: string;
  kind: EnemyIntentKind;
  dangerDice: 2 | 3 | 4;
}

export interface RoomEnemy {
  id: string;
  /** Links back to `WorldInhabitantDef.id` so generated sprites are reused across rooms! */
  inhabitantId?: string;
  name: string;
  threatLevel: 1 | 2 | 3;
  /** Optional initiative Speed rating (1..5; defaults from threatLevel/name). */
  speed?: number;
  vitality: number;
  maxVitality: number;
  defeated?: boolean;
  /** Emoji or sanitized 24x24 SVG sprite for JRPG CombatStageBanner. */
  icon?: UiIconSpec;
  /** Optional AI-generated sprite/portrait data URL. */
  spriteDataUrl?: string;
  /** Bespoke telegraphed JRPG combat intents drawn from WorldInhabitantDef. */
  signatureMoves?: string[];
  /** Deterministic mechanical payloads on enemy hit (e.g., bite -> infection). */
  attackEffects?: EnemyAttackEffect[];
  /** Loot & currency drops rolled onto a RoomCorpse when this enemy is defeated. */
  drops?: EnemyLootDrop[];
  /** Whether this enemy can continuously respawn in encounters. */
  respawnable?: boolean;
  /** Optional world flag required to spawn/respawn this enemy. */
  requiresFlag?: string;
  /** Simulated minutes required to move 1 hop along BFS when chasing a player. */
  pursuitSpeedMinutes?: number;
  /** AccountId of the player this enemy is actively pursuing across rooms. */
  chasingAccountId?: string | null;
  /** Accumulated simulated minutes toward this enemy's next pursuit hop. */
  pursuitAccumMinutes?: number;
  /** Telegraphed next move displayed in the JRPG Combat Stage Banner. */
  intent?: EnemyIntent;
  /** Current tactical posture (staggered enemies deal reduced damage and lose heavy windups). */
  stance?: EnemyStance;
  /** Live morale (0..100). At 0, non-mindless enemies break, flee, or surrender! */
  morale?: number;
  maxMorale?: number;
  /** Active tactical status chips (staggered, blinded, pinned, burning, exposed, panicked). */
  statuses?: EnemyStatusKind[];
  /** Short 1-line in-character bark displayed above the enemy sprite. */
  lastBark?: string;
  /** True when the enemy broke morale and surrendered/disengaged peacefully. */
  surrendered?: boolean;
}

export interface CombatEncounter {
  active: boolean;
  nodeId: string;
  /** True when this battle takes place on the seamless Overworld against persistent OverworldEntity hostiles. */
  isOverworld?: boolean;
  /** Active Overworld combatants mapped to RoomEnemy so the unified Battle Arena & resolver handle both seamlessly. */
  overworldEnemies?: RoomEnemy[];
  round: number;
  /** Who triggered the battle — grants Round-1 Initiative Speed advantage (+2) to the initiator! */
  initiator?: 'player' | 'enemy_ambush' | 'mutual';
  enemyIds: string[];
  /** Account IDs currently bracing/guarding this combat round. */
  guardingAccountIds: string[];
  /** Per-account tactical momentum (+1 next strike from Guard/Tactical setup). */
  momentumByAccount: Record<string, number>;
  /** Short tactical recap of the last combat exchange. */
  lastExchangeSummary?: string;
  /** Rolling 3rd-person log of exchanges from THIS battle only (max 6 lines). */
  combatLog?: string[];
  /** Interactive physical props derived from the real room/weather for tactical combat moves. */
  props?: CombatProp[];
  /** Active battlefield terrain conditions (smoke_cover, slick_ground, burning_floor, pitch_dark). */
  terrainTags?: TerrainTag[];
  /** Enemy ID currently vulnerable to a Follow-Up Combo (+18% odds & +1 dmg) for the party. */
  comboWindowTargetId?: string | null;
  startedAt: number;
}

export type ScavengeLootTag =
  | 'medical'
  | 'food'
  | 'water'
  | 'clothing'
  | 'tools'
  | 'materials'
  | 'light';

export interface RoomLootSpot {
  id: string;
  name: string;
  /** Semantic loot hint (food, medical, tools, materials, gear). */
  category: 'food' | 'medical' | 'tools' | 'materials' | 'gear';
  searched: boolean;
  foundItemNames?: string[];
  pickedClean?: boolean;
  /** Deterministically pre-rolled loot stored in this container so LLM pre-bake can ground visual hints. */
  plannedLoot?: GearItem[];
  /** Pre-baked atmospheric LLM vignette describing the physical container before opening. */
  vignette?: string;
  /** Pre-baked atmospheric LLM reveal describing opening the container and finding its contents. */
  searchVignette?: string;
}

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
  /** True once a successful Very Hard Scouting check has revealed this unvisited room's identity. */
  scouted?: boolean;
  cleared: boolean;
  /** True once AI frontier charting has authored this room's bespoke title/summary. */
  aiCharted?: boolean;
  /** Room-specific generated scene illustration bound strictly to this map node. */
  imageDataUrl?: string;
  /** Pre-baked atmospheric LLM arrival story shown once on a player's first visit to this area. */
  entryVignette?: string;
  /** Account IDs that have already viewed this node's first-visit Scene Card. */
  entrySeenByAccountIds?: string[];
  /** Grounded simulation properties for Phase R2 World Graph. */
  indoor?: boolean;
  /** Playful/atmospheric silhouette label shown on the Overworld before visited (e.g. "Mossy Cave Mouth", "Boarded-Up Shack"). */
  unexploredHint?: string;
  /** 5-tier physical shelter: indoor_sealed, underground_cave, covered_open, camp_shelter, or outdoor. */
  shelter?: RoomShelterKind;
  /** True when overhead roof/canopy is intact (false = rain leaks/drips through). */
  roofIntact?: boolean;
  /**
   * Explicit lighting flag for this room:
   * - 'lit': has working built-in light (powered lamp, hearth, skylight)
   * - 'unlit': relies on daylight/moonlight or player light source
   * - 'none': explicitly pitch-dark (never procedurally spawns a light source)
   */
  lightSource?: 'lit' | 'unlit' | 'none';
  /** Host-authoritative live 2D grid coordinates for room enemies & NPCs (synced in multiplayer). */
  entityGridPos?: Record<string, { x: number; y: number }>;
  /** True when windows/shutters are broken (cold drafts / rain spray near openings). */
  windowsBroken?: boolean;
  /** Bounded list (max 4) of settled physical continuity facts inside this room. */
  roomFacts?: string[];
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
  /** Abstracted searchable containers/spots (Kitchen Cabinets, Med Chest, Tool Drawer) for grounded looting. */
  spots?: RoomLootSpot[];
  /** True for natural/renewable biomes (Forest, River, Farm) whose spots regrow over simulated hours; false for finite indoor rooms. */
  renewable?: boolean;
  /** Hours of simulated time before searched spots in a renewable room refresh (default 24h). */
  renewHours?: number;
  /** Accumulated simulated minutes since last spot renewal in a renewable room. */
  renewAccumMinutes?: number;
  /** Persisted deceased characters & their recoverable gear/keys. */
  corpses?: RoomCorpse[];
  /** Optional claimed/rented safehouse & upgradeable building state (0 overhead on normal rooms). */
  base?: RoomBaseState;
  /** Active hostiles inside this room (co-op allies in same room gain flanking advantage). */
  enemies?: RoomEnemy[];
  /** Dropped/leftover items sitting in this room. */
  floorItems?: GearItem[];
}

export type NpcStance = 'hostile' | 'wary' | 'neutral' | 'allied' | 'intimate';

export interface NpcStockItem {
  item: GearItem;
  basePrice: number;
  qty: number;
  maxQty: number;
  /** Minimum trust required before the trader offers this item. */
  minTrust?: number;
}

export type NpcMoodKind =
  | 'calm'
  | 'warm'
  | 'flattered'
  | 'amused'
  | 'awkward'
  | 'guarded'
  | 'offended'
  | 'furious'
  | 'afraid'
  | 'grateful';

export interface NpcMoodState {
  mood: NpcMoodKind;
  /** Short grounded reason (e.g. "insulted by Bob", "thanked for bandages"). */
  reason?: string;
  /** Simulated world clock totalMinutes when this mood was set (for gradual cooldown). */
  updatedAtMinute?: number;
}

export type NpcConversationPhase =
  | 'first_contact'
  | 'guarded_talk'
  | 'open_rapport'
  | 'strained'
  | 'close_bond';

export interface NpcRelationshipAxes {
  /** -100..+100 reliability & trust. */
  trust: number;
  /** 0..100 friendliness & emotional warmth. */
  warmth: number;
  /** 0..100 regard & competence respect. */
  respect: number;
  /** 0..100 social friction / awkwardness / hostility tension. */
  tension: number;
  phase: NpcConversationPhase;
  /** Compact memory of discussed topics (e.g. "asked_name", "apologized", "helped"). */
  topics?: string[];
}

export interface CampaignNpc {
  id: string;
  name: string;
  role: string;
  gender?: Gender;
  personality?: string;
  stance: NpcStance;
  /** Numeric trust (-100..+100) driving stance, trade prices, and follower loyalty. */
  trust?: number;
  alive: boolean;
  homeNodeId?: string;
  currentNodeId?: string;
  lastSeenNodeId?: string;
  note?: string;
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
  /** Optional generated portrait image data URL for the split-pane NPC Dialogue GUI. */
  avatarDataUrl?: string;
  /** Trader / Economy fields (zero-hallucination finite stock & wallet). */
  isTrader?: boolean;
  wallet?: number;
  maxWallet?: number;
  wantedTags?: string[];
  stock?: NpcStockItem[];
  lastRestockMinute?: number;
  /** Follower / Companion fields. */
  followingAccountId?: string | null;
  /** Living NPC/Companion vitals & survival needs (unified with player physiology). */
  hp?: number;
  maxHp?: number;
  stamina?: number;
  needs?: {
    hunger: number;
    thirst: number;
    fatigue: number;
  };
  recruitCost?: number;
  health?: number; // 0..100
  bleeding?: boolean;
  pack?: GearItem[];
  /** Living ecosystem fields: daily schedule, gift tastes & relationship progression. */
  schedule?: NpcScheduleSlot[];
  likes?: string[];
  dislikes?: string[];
  relationshipStage?: NpcRelationshipStage;
  /** Rolling last 3 concrete interactions with players so NPCs remember favors, threats & chats. */
  memory?: string[];
  /** Live current emotional state (global fallback). */
  mood?: NpcMoodState;
  /** Per-player trust map (-100..+100) so Player 1 insulting an NPC does NOT ruin Player 2's standing! */
  trustByAccount?: Record<string, number>;
  /** Per-player emotional reaction map so an NPC can be furious at Bob while staying warm toward Alice. */
  moodByAccount?: Record<string, NpcMoodState>;
  /** Project Hoomans-style 4-axis per-player relationship state (trust/warmth/respect/tension + phase). */
  relByAccount?: Record<string, NpcRelationshipAxes>;
  /** Fog-of-war: true once this player has physically met/seen this NPC (unmet NPCs are hidden!). */
  metByAccount?: Record<string, boolean>;
  /** Identity reveal: true once this player has asked/learned this NPC's real name (otherwise shown as Stranger). */
  nameKnownByAccount?: Record<string, boolean>;
  /** Fog-of-war for deeper secrets (flaw, moralLine, motivation) unlocked at open_rapport or via personal conversation. */
  secretsKnownByAccount?: Record<string, boolean>;
  /** Visible strength/behavioral traits (e.g. ["Steady Nerves", "Handy"]). */
  traits?: string[];
  /** Hidden personal flaw masked until secrets are unlocked (can backfire on follower checks). */
  flaw?: string;
  /** Grounded skill levels (1..5) driving capped +1 follower assist and room services. */
  skills?: Partial<Record<SkillId, number>>;
  /** Explicit grounded capabilities (e.g. ["Field Surgery", "Gear Repair"]). */
  capabilities?: string[];
  /** Structured voice, moral line & personal motivation. */
  personalityProfile?: NpcPersonalityProfile;
  /** Optional initiative Speed rating (1..5) for Darkest Dungeon Turn-Order Ribbon. */
  speed?: number;
  /** Custom relationship label (e.g. "Wife", "Bodyguard", "Childhood Friend"). */
  relationLabel?: string;
  /** World-clock totalMinutes timestamp until which this NPC's major service (surgery/repair) is on cooldown. */
  serviceCooldownUntilMinute?: number;
}

export interface CampaignMap {
  source: 'ai' | 'procedural';
  model?: string;
  /** Escalating multi-sector counter (1, 2, 3...). */
  sectorNumber?: number;
  /** 'expedition' converges on a final boss/goal room; 'sandbox' creates interconnected living loops. */
  mapMode?: 'expedition' | 'sandbox';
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
  /** Visual appearance cue for LLM narration & on-demand NPC Portrait generation. */
  appearance?: string;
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
  /** Dynamic scenario-defined meter values keyed by `ScenarioMeterDef.id`. */
  customMeters?: Record<string, number>;
  /** Active scenario-defined custom status effects, buffs, ailments & moods. */
  activeStatuses?: ActiveStatusEffect[];
  /** Per-rule last-fired world minute (prevents cooldown spam in WorldRuleBlock engine). */
  ruleCooldowns?: Record<string, number>;
  /** Character's grounded currency balance (used by Phase S3 NPC trading). */
  wallet?: number;
  /** 9 learn-by-doing practical skills (0..5 + XP). */
  skills?: CharacterSkills;
  /** Scenario-authored custom skill progression (0..5 + XP, keyed by CustomSkillDef.id). */
  customSkills?: Record<string, SkillProgress>;
  /** 4 universal primitive attributes (Vitality, Speed, Charisma, Perception; 0..5). */
  primitives?: CharacterPrimitives;
  /** Minor starting afflictions from high-Greed roll busts (e.g., Twisted Ankle -1 Speed). */
  entryAfflictions?: EntryAffliction[];
  stats?: CharacterStats;
  traits?: CharacterTrait[];
  /** Strategic reroll meta-tokens (default 3 🍀 Fate Tokens, rare scavenge find). */
  fateTokens?: number;
  /** Explicit flag marking that this character has completed session setup (prevents false modal re-triggers on Resume). */
  setupComplete?: boolean;
  /** Optional 2D tile coordinate in `adventure` mode (Overworld or zoomed-in Interior). */
  spatialPos?: SpatialPosition;
  /** True when the player has toggled dynamic Sleep mode (auto-skips turns & recovers until Wake Up). */
  isSleeping?: boolean;
  /** Display names kept in sync with `gear` for backward compatibility. */
  inventory: string[];
  gear: GearItem[];
  abilities: CharacterAbility[];
}

export type StorybookCardType = 'travel' | 'event' | 'action_beat';

export type TravelMode =
  | 'walk'
  | 'limp'
  | 'crawl'
  | 'run'
  | 'sneak'
  | 'bike'
  | 'motorcycle'
  | 'car'
  | 'horse'
  | 'boat'
  | 'fly';

export type ActionBeatCategory =
  | 'combat'
  | 'intimate'
  | 'medical'
  | 'craft'
  | 'gift'
  | 'work'
  | 'stealth'
  | 'social'
  | 'action';

export interface StorybookCardMeta {
  cardType: StorybookCardType;
  emoji?: string;
  /** Short card headline (e.g. "AMBUSH — Residential Neighborhood" or "Bob walks to Sunlit Bakery"). */
  headline?: string;
  /** Travel-specific metadata. */
  travelMode?: TravelMode;
  travelVerb?: string;
  origin?: string;
  destination?: string;
  travelMinutes?: number;
  weatherLabel?: string;
  /** World-event metadata. */
  eventKind?: 'ambush' | 'weather' | 'goal' | 'bill' | 'day' | 'npc' | 'hazard' | 'discovery';
  /** Unified action/combat/intimate beat metadata. */
  actionCategory?: ActionBeatCategory;
  targetName?: string;
}

export interface ConversationThread {
  id: string;
  nodeId: string;
  /** In-game day number; threads scope cleanly to the active day and archive into RAG afterward. */
  day: number;
  /** Actor-agnostic participant IDs (e.g. `acc:<accountId>` or `npc:<npcId>`). */
  participantIds: string[];
  title: string;
  updatedAt: number;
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
  /** Optional spatial conversation thread ID (isolates Player↔NPC and Player↔Player chats per day). */
  threadId?: string;
  /** In-game day number when this entry occurred. */
  dayNumber?: number;
  /** Formatted in-game simulation time when this entry occurred (e.g. "Day 1 · 10:50"). */
  worldClockLabel?: string;
  /** Simulated in-game minutes elapsed by this action/round (e.g. 12 => "+12m"). */
  elapsedMinutes?: number;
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
  /** Unified Storybook bubble metadata (Travel, World Event, or Action/Combat/Intimate Beat). */
  cardMeta?: StorybookCardMeta;
  /** IndexedDB media key when imageDataUrl has been offloaded from RAM for long-session performance. */
  imageMediaKey?: string;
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
  /** Fully editable scenario mold (custom meters, weather, UI icons/SVGs, odds, geography, currency, rules). */
  schema?: WorldSchema;
  scene?: SceneState;
  campaignMap?: CampaignMap;
  /** Activity-driven world simulation clock (Day / Hour / Minute). */
  clock?: WorldClock;
  /** Live world climate & weather driving ambient temperature and wetness. */
  weather?: WorldWeather;
  /** Deterministic meteorological seed so multi-day forecasts always match actual weather. */
  weatherSeed?: number;
  /** Deterministic 32-bit Overworld terrain seed so all P2P clients generate identical chunks without transferring maps. */
  overworldSeed?: number;
  /** Shared party Fog of War: chunk key `"cx,cy"` -> 16-bit bitmask of explored 4×4 tile cells (0..65535). */
  overworldFog?: Record<string, number>;
  /** Chunks whose lazy Overworld encounter roll has already been resolved by the Host. */
  overworldSpawnedChunks?: string[];
  /** Persistent, host-authoritative roaming Overworld encounters/entities synced lightly across all clients. */
  overworldEntities?: OverworldEntity[];
  /** Persistent recurring NPCs & factions tracked across rooms. */
  npcs?: CampaignNpc[];
  /** Active JRPG-style tactical combat encounter (synced to all peers). */
  combat?: CombatEncounter | null;
  /** Host-authoritative world/story milestone flags (e.g., 'power_out', 'bitten', 'helicopter_done'). */
  worldFlags?: string[];
  /** Bounded continuity ledger of recent canonical world facts (last 12) fed to NPCs & Chronicle. */
  worldFacts?: string[];
  /** Live sandbox/expedition goals & contracts (seeded from schema.goals + emergent GM GOAL_ADD). */
  goals?: WorldGoalDef[];
  /** Live recurring bills/rent state (seeded from schema.recurringBills). */
  recurringBills?: WorldRecurringBillDef[];
  /** Whether this host room is publicly advertised in the serverless Nostr Lobby Browser. */
  publicListing?: boolean;
  /** Cumulative enemy defeat counts keyed by lowercased enemy name for defeat_target goals. */
  defeatedTargets?: Record<string, number>;
  /** Storyteller pacing counter tracking quiet turns since the last major event. */
  turnsSinceLastEvent?: number;
  /** Compact offscreen world transitions queued since the last narration (max 3, auto-cleared after narration). */
  pendingWorldCues?: string[];
  /** Co-op Party Rest/Wait ready check for long time skips (>=30m) when multiple players are online. */
  pendingTimeSkip?: PendingTimeSkip | null;
  /** Player-deployed world stations (campfires, barricades, workbenches, beacons) synced over P2P. */
  stations?: WorldStation[];
  /** IDs of WorldEventArcDef entries that have already fired in this campaign. */
  firedEventIds?: string[];
  /** Faction standing (-100..+100) keyed by canonical faction name; ripples from per-NPC trust changes. */
  factionStanding?: Record<string, number>;
  /** Active same-day actor-agnostic spatial conversation threads (Player↔NPC & Player↔Player). */
  activeThreads?: ConversationThread[];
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
  /** Preferred in-game clock display format ('12h' AM/PM default, or '24h'). */
  timeFormat?: TimeFormat;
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
  /** Enable procedural Web Audio JRPG battle music when CombatEncounter is active. */
  battleMusicEnabled?: boolean;
  /** 0..100 — dedicated volume level for procedural battle music (default 55). */
  battleMusicVolume?: number;
  /** Enable procedural Web Audio soundtrack in both Main Menu and In-Game Exploration. */
  musicEnabled?: boolean;
  /** 0..100 — dedicated volume level for menu & exploration soundtrack (default 45). */
  musicVolume?: number;
  /** 0..100 — volume level for tabletop & combat SFX (default 80). */
  sfxVolume?: number;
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
  /** Compact 240x120 WebP preview thumbnail stored in IndexedDB (`idb://...` ref, ~24 bytes in localStorage). */
  previewThumb?: string;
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

export type WorldStationKind = 'campfire' | 'barricade' | 'workbench' | 'beacon';

export interface WorldStation {
  id: string;
  kind: WorldStationKind;
  label: string;
  scope: 'overworld' | 'interior';
  nodeId?: string;
  x: number;
  y: number;
  placedByAccountId: string;
  placedByName: string;
  placedAtMin: number;
  /** Remaining fuel in simulated minutes (campfires burn down cleanly over time). */
  fuelMinutes?: number;
  providesLight?: boolean;
  warmthBonusC?: number;
  blocksHostiles?: boolean;
  enablesCrafting?: boolean;
}

export interface WorldEventArcDef {
  id: string;
  title: string;
  summary: string;
  /** Fires once world.clock.day >= triggerDay. */
  triggerDay?: number;
  /** Fires once this flag appears in world.worldFlags. */
  triggerFlag?: string;
  /** Optional weather kind/customId override when the event hits. */
  weatherOverride?: string;
  /** Flags to stamp onto world.worldFlags when triggered. */
  setFlags?: string[];
  /** Threat delta applied to active scene. */
  threatDelta?: number;
  /** If true, cuts grid power across buildings (requires portable lights / generators). */
  blackoutPower?: boolean;
}

export type StagePingKind = 'loot' | 'danger' | 'regroup';

export interface StagePing {
  id: string;
  accountId: string;
  senderName: string;
  kind: StagePingKind;
  scope: 'overworld' | 'interior';
  nodeId?: string;
  x: number;
  y: number;
  createdAt: number;
}
