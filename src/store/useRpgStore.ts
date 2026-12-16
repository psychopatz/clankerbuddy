import { create } from 'zustand';
import { DEFAULT_GM_INSTRUCTIONS, PLAYER_COLORS, WORLD_PRESETS } from '../data/presets';
import { playSoundEffect, primeAudioContext } from '../services/audio/sfx';
import { selectComputeCandidates } from '../services/compute/balancer';
import { detectLocalHardware } from '../services/compute/hardware';
import { isDebugModeEnabled, patchLlmExchange, upsertLlmExchange } from '../services/debug/debugMode';
import { fetchHordeUserInfo, isAnonymousHordeKey } from '../services/horde/auth';
import {
  buildSceneImagePrompt,
  fetchAvailableImageModels,
  generateImage,
} from '../services/image/client';
import {
  fetchAvailableModels,
  generateGmResponse,
  getActiveModelLabel,
  isSmallOrDebugHordeModel,
  resumeHordeTextJob,
} from '../services/llm/client';
import {
  getOnnxLlmStatus,
  subscribeOnnxLlmStatus,
  warmupOnnxLlmModel,
} from '../services/llm/onnxClient';
import { buildDigestPrompt, buildRpgPrompt } from '../services/llm/promptBuilder';
import {
  buildNpcPortraitPrompt,
  checkActorSleepEligibility,
  ensureOverworldNpcInRoster,
} from './slices/adventureHelpers';
import {
  buildRoomPrebakePrompt,
  nodeNeedsPrebake,
  parseRoomPrebakeJson,
} from './slices/prebakeHelpers';
import { buildRagQueryText, splitRecentAndArchive } from '../services/rag/chunker';
import {
  auditNarrationConsistencyFast,
  getDecisionWorkerStatus,
  judgePostNarration,
  subscribeDecisionWorkerStatus,
  warmupDecisionModel as warmupOnnxDecisionModel,
} from '../services/decision/client';
import {
  getRagWorkerStatus,
  retrieveRelevantMemories,
  subscribeRagWorkerStatus,
  warmupOnnxRagModel,
} from '../services/rag/ragEngine';
import {
  advanceTurnQueue,
  assessActionRisk,
  computeCharacterRollModifiers,
  createInitialRoundState,
  detectDeliberateHarmIntent,
  evaluateDiceOutcome,
  generateRollSeed,
  getDiceSpec,
  mergeContinuedProse,
  parseGmResponseWithChoices,
  syncRoundQueue,
} from '../services/rpg/mechanics';
import { createSweetSpot, simulateDiceToRest } from '../services/rpg/dicePhysics';
import {
  attachImageToActiveNode,
  buildNextSectorMap,
  generateCampaignMapWithAi,
  getActiveMapNode,
  getFrontierNodesToChart,
  mapNodeKindToPhase,
  markActiveNodeCleared,
} from '../services/rpg/campaignMap';
import {
  buildContextualChoices,
  extractGmSceneUpdate,
  resolveTurnConsequences,
  sanitizeAndGroundChoices,
  upsertCampaignNpc,
} from '../services/rpg/director';
import { clampCharacterStats } from '../services/rpg/aiAdjudicator';
import { inspectActionCapabilities } from '../services/rpg/loadout';
import { resolveWorldRuleset, upgradeLegacyInventory } from '../services/rpg/ruleset';
import { validateGmOutput } from '../services/rpg/validator';
import {
  applyEnemyTacticianDirective,
  enterCombat,
  enterOverworldCombat,
  getActiveRoomEnemies,
  inferCombatActionKind,
  resolveCombatTurn,
} from '../services/sim/combat';
import {
  buildDeterministicStuntPlan,
  runAgenticEnemyTactician,
} from '../services/sim/combatAgent';
import { resolveSkillCheck, skillCheckToRollResult } from '../services/sim/skillCheck';
import {
  collectWorldTransitionToasts,
  evaluateWorldMicroEvent,
} from '../services/sim/eventDirector';
import { hydrateRoomMediaFromStorage } from '../services/storage/mediaDb';
import {
  clearPendingJob,
  deleteRoomRecord,
  getPendingJobsForRoom,
  loadAccounts,
  loadActiveAccountId,
  loadDecisionSettings,
  loadImageSettings,
  loadLlmSettings,
  loadRagSettings,
  loadRoomsMap,
  loadSoundEnabled,
  loadUiSettings,
  normalizeParticipantsMap,
  normalizeWorldConfig,
  parseImportedRoomJson,
  purgeAllSavedImagesFromStorage,
  purgeImagesFromRoomRecord,
  saveAccounts,
  saveActiveAccountId,
  saveDecisionSettings,
  saveImageSettings,
  saveLlmSettings,
  savePendingJob,
  saveRagSettings,
  saveRoomRecord,
  saveSoundEnabled,
  saveUiSettings,
} from '../services/storage/localStore';
import { applyRuleGoalActions, evaluateWorldGoals } from '../services/sim/goals';
import {
  buildStorybookImagePrompt,
  classifyActionBeat,
  cleanRoomTitleForDisplay,
  inferTravelMode,
} from '../services/rpg/storybook';
import { extractNpcRepliesFromGmText } from '../services/rpg/targetResolver';
import { putMediaDataUrl } from '../services/storage/mediaDb';
import {
  giveGiftToNpc,
  tickNpcSchedules,
  workJobShift,
} from '../services/sim/ecosystem';
import { TrysteroAdapter } from '../services/transport/trysteroAdapter';
import type { WireMessage } from '../types/protocol';
import type {
  AiJobStatus,
  BalancingMode,
  BodyPartId,
  CharacterAbility,
  CharacterPrimitives,
  CharacterProfile,
  CharacterStats,
  CharacterTrait,
  EntryAffliction,
  ComputePolicy,
  ComputeRole,
  DecisionProviderKind,
  DecisionSettings,
  DecisionWorkerStatus,
  DiceBroadcastEvent,
  DicePresetId,
  DiceRoll,
  DiceSweetSpot,
  DiceThrowVector,
  GearItem,
  Gender,
  GenerationTelemetry,
  HordeAccountStatus,
  ImageJobStatus,
  ImageSettings,
  InterruptedGeneration,
  LlmSettings,
  LocalAccount,
  MechanicalDelta,
  MedicalActionKind,
  MissConsequenceKind,
  ModelOption,
  OccupationId,
  OnnxLlmWorkerStatus,
  PeerCapabilities,
  PeerEventKind,
  PeerNetworkStats,
  RagRecallMeta,
  RagSettings,
  RagWorkerStatus,
  RecalledMemory,
  RelayHealth,
  RelaySocketDetail,
  Role,
  RoomRecord,
  RoundState,
  SceneBeatPhase,
  SceneState,
  SemanticActionIntent,
  SpatialPosition,
  StagePing,
  StagePingKind,
  StoryEntry,
  SubmitEntryKind,
  ToastItem,
  ToastVariant,
  TypingChannel,
  TypingPeerInfo,
  UiSettings,
  WorldConfig,
  WorldStationKind,
} from '../types/rpg';
import { deployWorldStation } from '../services/sim/worldStations';
import { clearUrlHash, roomRuntime } from '../services/room/runtime';
import {
  computeFreeformTurnTracker,
  createId,
  findAutoResumeRoomId,
  makeRoomRecord,
  sanitizeInitialInvite,
  stripHeavyMedia,
} from '../services/room/helpers';
import { extractReasoningAndContent } from '../services/llm/reasoning';
import {
  applyWoundFlavor,
  createHealthyBody,
  ensureBodyState,
  inflictWound,
  selectContextualBodyPart,
  treatBodyWound,
} from '../services/sim/body';
import {
  advanceWorldClock,
  formatWorldClock,
  deriveWeatherSeed,
  getDaylightPhase,
  parseActionDurationMinutes,
  shiftWeatherToCustomId,
  tickCharacterSimulation,
} from '../services/sim/clock';
import { applyImprovisedCraft, executeCraftRecipe } from '../services/sim/crafting';
import { findOrJoinConversationThread, makeActorKey } from '../services/sim/conversations';
import { stepRoomEntitiesAi } from '../services/sim/entityAi';
import { generateInteriorLayout } from '../services/sim/spatialWorld';
import {
  damageClothingOnPart,
  getPartClothingProtection,
  tearClothingToRags,
  toggleEquipItem,
} from '../services/sim/equipment';
import { compileAndExecuteTextIntents } from '../services/sim/intentCompiler';
import {
  adjustNpcTrustByName,
  computeFollowerSkillAssist,
  tickNpcLifecycle,
  executeNpcRoomService,
  executeNpcTrade,
  healFollowerNpc,
  moveFollowersWithLeader,
  recordNpcMemory,
  recruitOrDismissFollower,
  restockNpcsOverMinutes,
  type NpcRoomServiceKind,
} from '../services/sim/npcs';
import { advanceSimulationTime } from '../services/sim/simTick';
import {
  buildOrUpgradeFacility,
  claimSafehouse,
  computeRoomFacilityModifiers,
  getActiveFacilityCatalog,
  repairSafehouse,
  stashDepositAllMaterials,
  stashDepositItem,
  stashWithdrawItem,
  trackUpgradeMacGuffin,
} from '../services/sim/safehouse';
import {
  createInitialNeeds,
  ensurePhysiologyNeeds,
  evaluateSleepEligibility,
} from '../services/sim/physiology';
import {
  executeConsumableItemEffect,
  isAntibioticItem,
  isFoodOrDrinkItem,
  isPainkillerItem,
} from '../services/sim/metabolism';
import {
  applyNpcSocialReaction,
  extractFallbackNpcSpeech,
  getNpcDisplayNameForActor,
  markRoomNpcsMet,
  revealNpcNameForActor,
  revealNpcSecretsForActor,
} from '../services/sim/socialFeelings';
import { applyRuleSpawnedEnemies, evaluateWorldRules } from '../services/sim/rules';
import {
  awardCustomSkillXp,
  clampCharacterPrimitives,
  deriveLegacyStatsFromPrimitives,
  derivePrimitivesFromLegacyStats,
  getActorBasePrimitives,
  matchCustomSkillForAction,
  getActorStaminaState,
  recoverActorStamina,
  spendActorStamina,
} from '../services/sim/primitives';
import {
  awardSkillXp,
  createInitialSkills,
  ensureCharacterSkills,
  mapCategoryToSkill,
  SKILL_CATALOG,
} from '../services/sim/skills';
import {
  deriveOverworldSeed,
  maybeSpawnChunkEntities,
  revealFogRadius,
  tickOverworldEntities,
} from '../services/sim/overworldChunks';
import {
  computeCoopRoomBonus,
  dropCorpseInRoom,
  ensureWorldGraph,
  getPlayerNode,
  getPlayerNodeId,
  hasActiveLightInRoom,
  inspectRoomFeature,
  lootCorpseInRoom,
  movePlayerToRoom,
  resolvePlayerEffectiveShelter,
  regenWorldGraphOverMinutes,
  scavengeCurrentRoom,
  tickEnemyPursuitOverMinutes,
  unlockRoomExit,
} from '../services/sim/worldGraph';
import {
  adjustCharacterMeter,
  ensureCharacterMeters,
  resolveAfflictionDisplayName,
} from '../services/sim/worldSchema';
import {
  buildInviteUrl,
  generateRoomId,
  parseInviteFromHash,
  type ParsedInvite,
} from '../utils/invite';

export { computeFreeformTurnTracker };
export type { TurnTrackerInfo } from '../services/room/helpers';

const IDLE_AI: AiJobStatus = { state: 'idle' };
const IDLE_IMAGE: ImageJobStatus = { state: 'idle' };
const DEFAULT_COMPUTE_POLICY: ComputePolicy = {
  balancingMode: 'auto',
  pinnedLlmAccountId: null,
  pinnedImageAccountId: null,
  pinnedRagAccountId: null,
};

export function getTransportDebugSnapshot(): Promise<{
  relays: RelaySocketDetail[];
  peers: PeerNetworkStats[];
}> {
  return roomRuntime.getDebugSnapshot();
}

const TYPING_TTL_MS = 5500;
const TYPING_THROTTLE_MS = 1100;

function makeRoomRecordFromState(state: RpgState): RoomRecord | null {
  return makeRoomRecord(state);
}

export function getActiveAccount(
  state: Pick<RpgState, 'accounts' | 'activeAccountId'>
): LocalAccount | null {
  if (!state.activeAccountId) return null;
  return state.accounts.find((a) => a.id === state.activeAccountId) ?? null;
}

export function isLocalAiRunner(
  state: Pick<RpgState, 'roomId' | 'role' | 'selfPeerId' | 'aiRunnerPeerId'>
): boolean {
  if (!state.roomId || !state.selfPeerId) return false;
  if (state.aiRunnerPeerId) {
    return state.aiRunnerPeerId === state.selfPeerId;
  }
  return state.role === 'host';
}

interface CreateAccountInput {
  handle: string;
  characterName?: string;
  persona?: string;
  color: string;
  avatarDataUrl?: string;
}

interface CreateRoomParams {
  roomId?: string;
  passphrase?: string;
  world: WorldConfig;
  openingChoices?: {
    concrete: [string, string];
    openEndedHint: string;
  };
}

interface JoinRoomParams {
  roomId: string;
  passphrase?: string;
}

export interface PendingLocalRoll {
  kind: SubmitEntryKind;
  content: string;
  category: string;
  forceRoll?: boolean;
  diceId: DicePresetId;
  diceCount?: number;
  missConsequence?: MissConsequenceKind;
  semanticHarmHint?: 'none' | 'self' | 'pvp' | 'mutual';
  semanticActionIntent?: SemanticActionIntent;
  usedItemId?: string;
  usedAbilityId?: string;
  targetLabel?: string;
  targetAccountId?: string;
}

interface PushToastInput {
  variant: ToastVariant;
  title: string;
  description?: string;
  durationMs?: number;
}

interface RpgState {
  // Local-only client accounts (strictly localStorage)
  accounts: LocalAccount[];
  activeAccountId: string | null;
  pendingInvite: ParsedInvite | null;
  autoResumeRoomId: string | null;

  // Audio, UI Appearance & notifications
  soundEnabled: boolean;
  uiSettings: UiSettings;
  toasts: ToastItem[];

  // Local LLM, Image & RAG settings + fetched model caches (every client can configure!)
  llmSettings: LlmSettings;
  availableModels: ModelOption[];
  loadingModels: boolean;
  modelLoadError: string | null;
  hordeAccountStatus: HordeAccountStatus | null;
  checkingHordeAccount: boolean;

  imageSettings: ImageSettings;
  availableImageModels: ModelOption[];
  loadingImageModels: boolean;
  imageModelLoadError: string | null;

  ragSettings: RagSettings;
  ragWorkerStatus: RagWorkerStatus;
  decisionSettings: DecisionSettings;
  decisionWorkerStatus: DecisionWorkerStatus;
  onnxLlmStatus: OnnxLlmWorkerStatus;

  // Persisted campaigns
  savedRooms: Record<string, RoomRecord>;

  // Active room session
  roomId: string | null;
  passphrase: string;
  role: Role | null;
  selfPeerId: string;
  hostPeerId: string | null;
  aiRunnerPeerId: string | null;
  roomCreatedAt: number;
  connectionState: 'disconnected' | 'connecting' | 'connected';
  synced: boolean;
  hostDisconnected: boolean;
  connectedPeerIds: string[];
  onlineAccountIds: string[];
  relayHealth: RelayHealth;
  typingPeers: Record<string, TypingPeerInfo>;
  transportError: string | null;
  storageWarning: string | null;

  // Dynamic Compute Balancing, RAG Recall & Generation Telemetry
  computePolicy: ComputePolicy;
  peerCapabilities: Record<string, PeerCapabilities>;
  lastRagMeta: RagRecallMeta | null;
  lastLlmTelemetry: GenerationTelemetry | null;
  lastImageTelemetry: GenerationTelemetry | null;

  // Canonical RPG state (participants keyed by accountId!)
  world: WorldConfig | null;
  participants: Record<string, CharacterProfile>;
  roundState: RoundState;
  entries: StoryEntry[];
  lastSeq: number;
  aiStatus: AiJobStatus;
  imageStatus: ImageJobStatus;
  interruptedLlm: InterruptedGeneration | null;
  interruptedImage: InterruptedGeneration | null;
  pendingLocalRoll: PendingLocalRoll | null;
  activeDiceEvent: DiceBroadcastEvent | null;

  // Audio, UI Appearance & Toast actions
  toggleSound: () => void;
  updateUiSettings: (patch: Partial<UiSettings>) => void;
  pushToast: (input: PushToastInput) => void;
  dismissToast: (id: string) => void;

  // Local account actions
  createLocalAccount: (input: CreateAccountInput) => LocalAccount;
  selectLocalAccount: (accountId: string) => void;
  updateActiveAccount: (patch: Partial<Omit<LocalAccount, 'id' | 'createdAt'>>) => void;
  deleteLocalAccount: (accountId: string) => void;
  signOutLocalAccount: () => void;
  dismissPendingInvite: () => void;
  completeSessionCharacter: (input: {
    name: string;
    gender?: Gender;
    occupation?: OccupationId;
    persona: string;
    stats: CharacterStats;
    primitives?: CharacterPrimitives;
    entryAfflictions?: EntryAffliction[];
    traits: CharacterTrait[];
    gear: GearItem[];
    abilities: CharacterAbility[];
    wishSummary?: string;
    fateTokens?: number;
  }) => void;
  spendFateToken: () => boolean;
  updateSelfSessionProfile: (
    patch: Partial<Pick<CharacterProfile, 'name' | 'persona' | 'color' | 'avatarDataUrl'>>
  ) => void;

  // LLM, Image, Horde Key, ONNX & RAG actions
  updateLlmSettings: (patch: Partial<LlmSettings>) => void;
  refreshModels: () => Promise<void>;
  checkHordeAccount: () => Promise<void>;
  warmupOnnxLlm: () => Promise<void>;
  updateImageSettings: (patch: Partial<ImageSettings>) => void;
  refreshImageModels: () => Promise<void>;
  updateRagSettings: (patch: Partial<RagSettings>) => void;
  warmupRagModel: () => Promise<void>;
  updateDecisionSettings: (patch: Partial<DecisionSettings>) => void;
  warmupDecisionModel: () => Promise<void>;

  // Compute balancing & role pinning actions (Host)
  setBalancingMode: (mode: BalancingMode) => void;
  pinComputeRole: (role: ComputeRole, accountId: string | null) => void;
  assignAiRunner: (accountId: string) => void;

  // Room lifecycle actions
  createRoom: (params: CreateRoomParams) => void;
  resumeSavedRoom: (roomId: string, passphrase?: string) => void;
  joinRoomAsGuest: (params: JoinRoomParams) => void;
  takeOverAsHost: () => void;
  leaveRoom: () => Promise<void>;
  deleteSavedRoom: (roomId: string) => void;
  importSavedRoom: (rawJson: string) => RoomRecord;
  purgeRoomImages: () => void;
  purgeAllSavedImages: () => void;

  // In-room RPG, Image & moderation actions
  kickParticipant: (accountId: string) => void;
  updateMySpatialPos: (pos: SpatialPosition) => void;
  spendAdventureStep: (staminaCost: number, minutes: number, noiseDelta?: number) => boolean;
  triggerTouchCombat: (
    enemyName?: string,
    options?: { overworldEntityId?: string; initiator?: 'player' | 'enemy_ambush' | 'mutual' }
  ) => void;
  activeThreadId: string | null;
  setActiveThreadId: (threadId: string | null) => void;
  /** On-demand AI Portrait generation for any NPC (persists `avatarDataUrl` & syncs to peers). */
  generateNpcPortrait: (npcId: string) => Promise<void>;
  openOrJoinConversation: (
    targetKind: 'npc' | 'player',
    targetId: string,
    targetLabel: string
  ) => string | null;
  activeStagePings: StagePing[];
  showResumeRecap: boolean;
  dismissResumeRecap: () => void;
  deployStation: (kind: WorldStationKind) => void;
  sendStagePing: (
    kind: StagePingKind,
    coords?: { x: number; y: number; scope: 'overworld' | 'interior'; nodeId?: string }
  ) => void;
  giveItemToPlayer: (targetAccountId: string, itemId: string) => void;
  proposeTimeSkip: (minutes: number, reason?: string) => void;
  voteTimeSkip: (action: 'ready' | 'cancel' | 'force') => void;
  updateCharacterSheet: (
    accountId: string,
    patch: Partial<
      Pick<
        CharacterProfile,
        'hp' | 'maxHp' | 'energy' | 'maxEnergy' | 'condition' | 'inventory' | 'gear' | 'abilities'
      >
    >
  ) => void;
  summarizeStoryToMemory: () => Promise<void>;
  submitEntry: (
    kind: SubmitEntryKind,
    content: string,
    options?: {
      forceRoll?: boolean;
      diceId?: DicePresetId;
      diceCount?: number;
      calledNumber?: number;
      sweetSpot?: DiceSweetSpot;
      throwVector?: DiceThrowVector;
      missConsequence?: MissConsequenceKind;
      semanticHarmHint?: 'none' | 'self' | 'pvp' | 'mutual';
      semanticActionIntent?: SemanticActionIntent;
      usedItemId?: string;
      usedAbilityId?: string;
      targetLabel?: string;
      targetAccountId?: string;
    }
  ) => void;
  openRollTray: (roll: PendingLocalRoll) => void;
  closeRollTray: () => void;
  clearActiveDiceEvent: () => void;
  editEntry: (id: string, content: string) => void;
  rewindFromSeq: (fromSeq: number) => void;
  updateWorld: (patch: Partial<WorldConfig>) => void;
  travelToMapNode: (nodeId: string) => void;
  assistAlly: (targetAccountId: string) => void;
  transferItemToAlly: (itemId: string, targetAccountId: string) => void;
  treatBodyWoundAction: (params: {
    targetAccountId: string;
    partId: BodyPartId;
    action: MedicalActionKind;
    itemId?: string;
  }) => void;
  toggleEquipItemAction: (itemId: string) => void;
  consumeItemAction: (itemId: string) => void;
  tearClothingAction: (itemId: string) => void;
  craftRecipeAction: (recipeId: string) => void;
  inspectRoomAction: (featureId?: string) => void;
  scavengeRoomAction: () => void;
  unlockExitAction: (toNodeId: string, keyItemId?: string) => void;
  lootCorpseAction: (corpseId: string, itemId?: string) => void;
  respawnNewSurvivorAction: () => void;
  tradeWithNpcAction: (npcId: string, mode: 'buy' | 'sell', itemId: string) => void;
  recruitNpcAction: (npcId: string, dismiss?: boolean) => void;
  healNpcAction: (npcId: string) => void;
  giveGiftToNpcAction: (npcId: string, itemId: string) => void;
  /** Requests a balanced NPC room service (medical treatment or gear repair) with time/cost/cooldown. */
  requestNpcServiceAction: (npcId: string, serviceKind: NpcRoomServiceKind) => void;
  /** Spends the active scenario's forecastAccess.meterCost (e.g. Clairvoyance Mana) if affordable. */
  spendForecastMeterCostAction: () => boolean;
  /** Short 15-30m breather that recovers Stamina (up to Tiredness cap) without clearing sleep debt. */
  catchBreathAction: (minutes?: number) => void;
  workJobShiftAction: (jobId: string) => void;
  claimSafehouseAction: (nodeId: string) => void;
  repairSafehouseAction: (nodeId: string, target: 'condition' | 'barricade', paymentMode: 'materials' | 'money') => void;
  buildFacilityAction: (nodeId: string, facilityId: string, paymentMode: 'materials' | 'money') => void;
  trackFacilityPartAction: (nodeId: string, facilityId: string, targetLevel: 2 | 3) => void;
  stashDepositAction: (nodeId: string, itemId: string) => void;
  stashWithdrawAction: (nodeId: string, itemId: string) => void;
  stashAllMaterialsAction: (nodeId: string) => void;
  /** Dynamic non-blocking Sleep / Wake Up toggle (auto-skips turns in co-op, auto-ticks when all online players sleep). */
  toggleSleepAction: (forceWake?: boolean) => void;
  /** Host-authoritative +30m continuous sleep pulse when Solo or all online players are sleeping. */
  advanceSleepingTick: (minutes?: number) => void;
  sleepInSafehouseAction: (hours: 2 | 4 | 8) => void;
  advanceToNextSector: () => void;
  retreatToCamp: () => void;
  triggerGm: (mode?: 'respond' | 'continue') => Promise<void>;
  regenerateLastGm: () => Promise<void>;
  cancelGmGeneration: () => void;
  requestSceneImage: (customPrompt: string, targetEntryId?: string) => Promise<void>;
  /** Background batched LLM pre-baker for room arrival story & object/container vignettes. */
  prebakeRoomVignettes: (nodeId: string) => void;
  /** Marks a map node's first-visit arrival Scene Card as seen by the active player. */
  markRoomEntrySeen: (nodeId: string) => void;
  illustrateEntry: (entryId: string) => Promise<void>;
  cancelImageGeneration: () => void;
  commitInterruptedLlmDraft: () => void;
  continueInterruptedLlmDraft: () => Promise<void>;
  retryInterruptedLlm: () => Promise<void>;
  dismissInterruptedLlm: () => void;
  retryInterruptedImage: () => Promise<void>;
  dismissInterruptedImage: () => void;
  setTyping: (isTyping: boolean, channel?: TypingChannel) => void;
  clearTransportError: () => void;
}

const initialAccounts = loadAccounts();
const storedActiveId = loadActiveAccountId();
const initialSavedRooms = loadRoomsMap();
const rawUrlInvite =
  typeof window !== 'undefined' ? parseInviteFromHash(window.location.hash) : null;
const initialAutoResumeRoomId = findAutoResumeRoomId(rawUrlInvite, initialSavedRooms);
// Start on the AccountGate login/landing screen on fresh visits; only auto-sign-in when resuming an active #room URL!
const initialActiveAccountId =
  initialAutoResumeRoomId && storedActiveId && initialAccounts.some((a) => a.id === storedActiveId)
    ? storedActiveId
    : null;
const initialPendingInvite = initialAutoResumeRoomId
  ? null
  : sanitizeInitialInvite(rawUrlInvite, initialSavedRooms);

const EMPTY_ROUND: RoundState = {
  roundNumber: 1,
  phase: 'collecting',
  turnOrder: [],
  activeTurnAccountId: null,
  actedAccountIds: [],
  turnStartedAt: null,
  turnDeadlineAt: null,
};

primeAudioContext();

export const useRpgStore = create<RpgState>((set, get) => {
  const stopTimers = () => {
    roomRuntime.stopTimers();
  };

  const broadcast = (message: WireMessage, targetPeerId?: string) => {
    if (!roomRuntime.transport) return;
    void roomRuntime.transport.send(message, targetPeerId).catch(() => {
      // Transient disconnect send errors are non-fatal
    });
  };

  const buildSelfCapabilities = (peerIdOverride?: string): PeerCapabilities => {
    const state = get();
    const acctId = getActiveAccount(state)?.id || peerIdOverride || state.selfPeerId || 'local';
    const existing = state.peerCapabilities[acctId];
    const hw = detectLocalHardware();
    const hasCustomLlm =
      state.llmSettings.provider === 'openai-compat' &&
      Boolean(state.llmSettings.openaiBaseUrl.trim()) &&
      Boolean(state.llmSettings.openaiModel.trim());
    const onnxModelId = state.llmSettings.onnxModel.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';
    const onnxLlmReady =
      state.llmSettings.provider === 'onnx' &&
      (state.onnxLlmStatus.state === 'ready' || state.onnxLlmStatus.state === 'generating') &&
      state.onnxLlmStatus.model === onnxModelId;
    const hasCustomImage =
      state.imageSettings.provider === 'openai-compat' &&
      Boolean(state.imageSettings.openaiBaseUrl.trim()) &&
      Boolean(state.imageSettings.openaiModel.trim());
    const hasHordeKey = !isAnonymousHordeKey(state.llmSettings.hordeApiKey);
    const ragModel =
      state.ragSettings.provider === 'onnx'
        ? state.ragSettings.onnxModel.trim() || 'TaylorAI/bge-micro-v2'
        : state.ragSettings.provider === 'openai-compat'
          ? state.ragSettings.openaiModel.trim() || 'Embeddings API'
          : 'BM25 Instant';
    const ragReady =
      state.ragSettings.provider === 'bm25' ||
      state.ragSettings.provider === 'openai-compat' ||
      (state.ragWorkerStatus.state === 'ready' && state.ragWorkerStatus.model === ragModel);
    const decisionModel =
      state.decisionSettings.provider === 'onnx'
        ? state.decisionSettings.onnxModel.trim() || 'Xenova/mobilebert-uncased-mnli'
        : state.decisionSettings.provider === 'systemone-api'
          ? state.decisionSettings.apiModel.trim() || 'jaredpalmer/kev-4b'
          : 'Heuristic';
    const decisionReady =
      state.decisionSettings.provider === 'systemone-api'
        ? Boolean(state.decisionSettings.apiBaseUrl.trim())
        : state.decisionSettings.provider === 'onnx'
          ? state.decisionWorkerStatus.state === 'ready' &&
            state.decisionWorkerStatus.model === decisionModel
          : false;

    return {
      accountId: acctId,
      peerId: peerIdOverride || state.selfPeerId || '',
      shareCompute:
        state.role === 'host'
          ? true
          : state.ragSettings.shareCompute || state.ragSettings.volunteerServerManager,
      volunteerServerManager: state.ragSettings.volunteerServerManager,
      hasWebGpu: hw.hasWebGpu,
      cpuCores: hw.cpuCores,
      deviceMemoryGb: hw.deviceMemoryGb,
      llmProvider: state.llmSettings.provider,
      llmModelLabel: getActiveModelLabel(state.llmSettings),
      hasCustomLlm,
      onnxLlmReady,
      hasHordeKey,
      hordeUsername: state.hordeAccountStatus?.username,
      hordeKudos: state.hordeAccountStatus?.kudos,
      imageProvider: state.imageSettings.provider,
      imageModelLabel:
        state.imageSettings.provider === 'openai-compat'
          ? state.imageSettings.openaiModel.trim() || 'Custom Image API'
          : state.imageSettings.hordeModel.trim() || 'Multi-Lane Auto',
      hasCustomImage,
      ragProvider: state.ragSettings.provider,
      ragModel,
      ragReady,
      decisionProvider: state.decisionSettings.provider,
      decisionModel,
      decisionReady,
      textJobs: existing?.textJobs ?? 0,
      imageJobs: existing?.imageJobs ?? 0,
      ragJobs: existing?.ragJobs ?? 0,
      decisionJobs: existing?.decisionJobs ?? 0,
      recentFailures: existing?.recentFailures ?? 0,
      updatedAt: Date.now(),
    };
  };

  const broadcastComputeStateAsHost = () => {
    const state = get();
    if (state.role !== 'host') return;
    broadcast({
      type: 'COMPUTE_STATE_SYNC',
      computePolicy: state.computePolicy,
      peerCapabilities: state.peerCapabilities,
      lastRagMeta: state.lastRagMeta,
      lastLlmTelemetry: state.lastLlmTelemetry,
      lastImageTelemetry: state.lastImageTelemetry,
    });
  };

  const syncSelfCapabilities = () => {
    const state = get();
    if (!state.roomId || !state.selfPeerId) return;
    const cap = buildSelfCapabilities(state.selfPeerId);
    set((s) => ({
      peerCapabilities: {
        ...s.peerCapabilities,
        [cap.accountId]: cap,
      },
    }));
    if (state.role === 'host') {
      broadcastComputeStateAsHost();
    } else if (state.hostPeerId) {
      broadcast({ type: 'CAPABILITY_ANNOUNCE', capabilities: cap }, state.hostPeerId);
    }
  };

  const recordPeerJobOutcome = (
    accountId: string,
    role: ComputeRole,
    ok: boolean
  ) => {
    if (get().role !== 'host') return;
    set((s) => {
      const prev = s.peerCapabilities[accountId];
      if (!prev) return s;
      const updated: PeerCapabilities = {
        ...prev,
        textJobs: role === 'llm' && ok ? prev.textJobs + 1 : prev.textJobs,
        imageJobs: role === 'image' && ok ? prev.imageJobs + 1 : prev.imageJobs,
        ragJobs: role === 'rag' && ok ? prev.ragJobs + 1 : prev.ragJobs,
        recentFailures: ok ? Math.max(0, prev.recentFailures - 1) : prev.recentFailures + 1,
        updatedAt: Date.now(),
      };
      return {
        peerCapabilities: {
          ...s.peerCapabilities,
          [accountId]: updated,
        },
      };
    });
    broadcastComputeStateAsHost();
  };

  const notifyPeerEvent = (event: PeerEventKind, name: string, handle?: string) => {
    const label = handle ? `${name} (@${handle})` : name;
    playSoundEffect(event, get().soundEnabled);

    if (event === 'connected') {
      get().pushToast({
        variant: 'connected',
        title: `${name} connected`,
        description: `${label} joined the party.`,
      });
    } else if (event === 'reconnected') {
      get().pushToast({
        variant: 'reconnected',
        title: `${name} reconnected`,
        description: `${label} is back online and synced.`,
      });
    } else {
      get().pushToast({
        variant: 'disconnected',
        title: `${name} disconnected`,
        description: `${label} left or lost connection.`,
      });
    }
  };

  const persistCurrentRoom = () => {
    const record = makeRoomRecordFromState(get());
    if (!record) return;
    const ok = saveRoomRecord(record);
    set((s) => ({
      savedRooms: { ...s.savedRooms, [record.roomId]: record },
      storageWarning: ok
        ? null
        : 'Browser localStorage is nearly full. Export this campaign JSON to back it up.',
    }));
  };

  const checkpointActiveLlmAsHost = (status: AiJobStatus, force = false) => {
    const state = get();
    if (state.role !== 'host' || !state.roomId) return;
    if (status.state !== 'queued' && status.state !== 'generating') return;
    const now = Date.now();
    if (!force && now - roomRuntime.lastLlmCheckpointAt < 1100) return;
    roomRuntime.lastLlmCheckpointAt = now;
    savePendingJob({
      id: status.jobId || createId(),
      roomId: state.roomId,
      kind: 'llm',
      mode: roomRuntime.activeLlmAttempt?.mode || 'respond',
      provider: status.provider || state.llmSettings.provider,
      model: status.model || getActiveModelLabel(state.llmSettings),
      runnerName: status.runnerName,
      hordeJobId: status.provider === 'horde' ? status.jobId : undefined,
      partialText: status.partialText,
      roundNumber: undefined,
      startedAt: status.startedAt || now,
      interruptedAt: now,
      reason: 'Browser reloaded or closed mid-generation.',
    });
  };

  const updateAndBroadcastAiStatus = (status: AiJobStatus) => {
    set({ aiStatus: status });
    if (get().role === 'host') {
      const now = Date.now();
      const stateChanged = status.state !== roomRuntime.lastAiStatusBroadcastState;
      const isStreamingUpdate = status.state === 'generating' && Boolean(status.partialText);
      if (status.state === 'queued' || status.state === 'generating') {
        checkpointActiveLlmAsHost(status, stateChanged || Boolean(status.jobId && status.provider === 'horde'));
      }
      if (stateChanged || !isStreamingUpdate || now - roomRuntime.lastAiStatusBroadcastAt >= 320) {
        roomRuntime.lastAiStatusBroadcastAt = now;
        roomRuntime.lastAiStatusBroadcastState = status.state;
        broadcast({ type: 'AI_STATUS', status });
      }
    }
  };

  const updateAndBroadcastImageStatus = (status: ImageJobStatus) => {
    set({ imageStatus: status });
    if (get().role === 'host') {
      broadcast({ type: 'IMAGE_STATUS', status });
    }
  };

  const setAndBroadcastRoundState = (roundState: RoundState) => {
    const prevActive = get().roundState.activeTurnAccountId;
    const myAccountId = getActiveAccount(get())?.id;
    set({ roundState });
    persistCurrentRoom();
    if (get().role === 'host') {
      broadcast({ type: 'ROUND_STATE_UPDATE', roundState });
    }
    if (
      roundState.phase === 'collecting' &&
      roundState.activeTurnAccountId &&
      roundState.activeTurnAccountId === myAccountId &&
      prevActive !== myAccountId &&
      roundState.turnOrder.length > 1
    ) {
      playSoundEffect('turn', get().soundEnabled);
    }
  };

  const buildSelfCharacter = (peerId: string, role: Role): CharacterProfile => {
    const state = get();
    const acct = getActiveAccount(state);
    const accountId = acct?.id || peerId;
    const existing = state.participants[accountId];

    // New session characters start with an empty loadout until the player completes
    // the per-room Session Character Setup & Loadout Roll for this campaign.
    const gear = existing?.gear ?? [];
    const abilities = existing?.abilities ?? [];

    return {
      ...(existing ?? {}),
      accountId,
      peerId,
      handle: acct?.handle.trim() || (role === 'host' ? 'host' : 'player'),
      name: existing?.name && existing.name !== 'Adventurer' ? existing.name : 'Adventurer',
      persona: existing?.persona ?? '',
      role,
      color: acct?.color || PLAYER_COLORS[0],
      avatarDataUrl: acct?.avatarDataUrl,
      hp: existing?.hp ?? 6,
      maxHp: existing?.maxHp ?? 6,
      energy: existing?.energy ?? 4,
      maxEnergy: existing?.maxEnergy ?? 4,
      condition: existing?.condition || 'Healthy',
      stats: existing?.stats,
      traits: existing?.traits,
      setupComplete: existing?.setupComplete,
      inventory: gear.length > 0 ? gear.map((g) => g.name) : existing?.inventory ?? [],
      gear,
      abilities,
    };
  };

  const computeHostOnlineAccounts = (): string[] => {
    const state = get();
    const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
    const setIds = new Set<string>();
    if (selfAccountId) setIds.add(selfAccountId);
    for (const peerId of state.connectedPeerIds) {
      const mapped = roomRuntime.peerToAccountMap.get(peerId);
      if (mapped && !roomRuntime.kickedAccountIds.has(mapped)) {
        setIds.add(mapped);
      }
    }
    return Array.from(setIds);
  };

  const syncHostPresenceAndQueue = (_autoResolveIfReady = true) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;

    const onlineAccountIds = computeHostOnlineAccounts();
    set({ onlineAccountIds });
    broadcast({ type: 'PRESENCE_SYNC', onlineAccountIds });
  };

  const notifyOocMessageIfFromOther = (entry: StoryEntry) => {
    if (entry.kind !== 'ooc') return;
    const state = get();
    const myAccountId = getActiveAccount(state)?.id || state.selfPeerId;
    const isFromSelf =
      (entry.authorAccountId && entry.authorAccountId === myAccountId) ||
      entry.authorPeerId === state.selfPeerId;
    if (isFromSelf) return;

    const preview = entry.content.trim().slice(0, 120);
    playSoundEffect('turn', state.soundEnabled);
    get().pushToast({
      variant: 'info',
      title: `OOC · ${entry.authorName || 'Player'}`,
      description: preview.length < entry.content.trim().length ? `${preview}…` : preview,
      durationMs: 4200,
    });
  };

  /**
   * Emits color-coded player-mutation toasts (positive=success/emerald, negative=error/rose,
   * warning=amber, neutral=info/sky) on both Host and Guests whenever a committed entry mutates
   * HP, Resource, Conditions, Gear/Items, or Room Progress.
   */
  const notifyMechanicalDeltas = (entry: StoryEntry) => {
    const deltas = entry.deltas;
    if (!deltas || deltas.length === 0) return;
    const state = get();
    const resLabel = state.world ? resolveWorldRuleset(state.world).resourceLabel : 'Energy';

    for (const d of deltas) {
      const negatives: string[] = [];
      const warnings: string[] = [];
      const positives: string[] = [];

      if (typeof d.hpDelta === 'number' && d.hpDelta < 0) {
        negatives.push(`${d.hpDelta} HP`);
      } else if (typeof d.hpDelta === 'number' && d.hpDelta > 0) {
        positives.push(`+${d.hpDelta} HP`);
      }

      if (typeof d.energyDelta === 'number' && d.energyDelta < 0) {
        warnings.push(`${d.energyDelta} ${resLabel}`);
      } else if (typeof d.energyDelta === 'number' && d.energyDelta > 0) {
        positives.push(`+${d.energyDelta} ${resLabel}`);
      }

      if (d.conditionSet) {
        const condLow = d.conditionSet.toLowerCase();
        const actorNow = d.actorAccountId ? get().participants[d.actorAccountId] : undefined;
        const actuallyHealthy =
          (actorNow?.body?.bleedingRate ?? 0) <= 0 &&
          (actorNow?.body?.overallHealth ?? actorNow?.hp ?? 100) >= 80;
        if (condLow === 'healthy' && actuallyHealthy) {
          positives.push('Recovered (Healthy)');
        } else if (condLow === 'downed') {
          negatives.push('DOWNED (0 HP)');
        } else if (condLow === 'exposed') {
          warnings.push('Exposed');
        } else if (condLow !== 'healthy') {
          negatives.push(d.conditionSet);
        }
      }

      if (d.itemUsed) {
        warnings.push(`Used ${d.itemUsed}`);
      }
      if (d.abilityUsed) {
        warnings.push(`Cast ${d.abilityUsed}`);
      }
      if (d.itemGained) {
        positives.push(`Gained ${d.itemGained}`);
      }

      if (typeof d.threatDelta === 'number' && d.threatDelta > 0) {
        warnings.push(`+${d.threatDelta} Threat`);
      } else if (typeof d.threatDelta === 'number' && d.threatDelta < 0) {
        positives.push(`${d.threatDelta} Threat`);
      }

      if (d.capabilityStatus === 'no_magic' || d.capabilityStatus === 'unowned_improvised') {
        warnings.push(
          d.capabilityStatus === 'no_magic' ? 'Magic blocked' : 'Improvised (unowned gear)'
        );
      }

      const actor = d.actorName || 'Party';
      const hasClearedRoom = Boolean(
        d.sceneEvent && /room cleared|campaign complete|objective cleared/i.test(d.sceneEvent)
      );

      // Emit crisp, color-coded toast(s) without spamming duplicates
      if (negatives.length > 0) {
        get().pushToast({
          variant: 'error',
          title: `${actor} · ${negatives.join(' · ')}`,
          description: [...warnings, ...positives].join(' · ') || d.summary,
          durationMs: 4400,
        });
      } else if (positives.length > 0 && warnings.length === 0) {
        get().pushToast({
          variant: 'success',
          title: `${actor} · ${positives.join(' · ')}`,
          description: d.summary,
          durationMs: 3800,
        });
      } else if (warnings.length > 0 && positives.length === 0) {
        get().pushToast({
          variant: 'warning',
          title: `${actor} · ${warnings.join(' · ')}`,
          description: d.summary,
          durationMs: 3800,
        });
      } else if (positives.length > 0 && warnings.length > 0) {
        // Mixed mutation (e.g., consumed a bandage to heal +2 HP): highlight positive result with usage detail
        const healedOrLooted =
          (typeof d.hpDelta === 'number' && d.hpDelta > 0) || Boolean(d.itemGained);
        get().pushToast({
          variant: healedOrLooted ? 'success' : 'warning',
          title: `${actor} · ${(healedOrLooted ? positives : warnings).join(' · ')}`,
          description: (healedOrLooted ? warnings : positives).join(' · '),
          durationMs: 4000,
        });
      }

      if (hasClearedRoom && d.sceneEvent) {
        get().pushToast({
          variant: 'success',
          title: /campaign complete/i.test(d.sceneEvent) ? 'Campaign Complete!' : 'Room Cleared!',
          description: d.sceneEvent,
          durationMs: 5200,
        });
      } else if (d.sceneEvent && /crisis|escalation/i.test(d.sceneEvent)) {
        get().pushToast({
          variant: /crisis/i.test(d.sceneEvent) ? 'error' : 'warning',
          title: /crisis/i.test(d.sceneEvent) ? 'Scene Crisis!' : 'Threat Escalation',
          description: d.sceneEvent,
          durationMs: 4800,
        });
      }
    }
  };

  const commitEntryAsHost = (entry: StoryEntry) => {
    const curState = get();
    const stampedWorldClock =
      entry.worldClockLabel ??
      (curState.world?.clock ? formatWorldClock(curState.world.clock) : undefined);
    const stampedDay = entry.dayNumber ?? curState.world?.clock?.day ?? 1;
    const stampedThreadId = entry.threadId ?? curState.activeThreadId ?? undefined;
    const baseEntry: StoryEntry = {
      ...entry,
      ...(stampedWorldClock ? { worldClockLabel: stampedWorldClock } : {}),
      dayNumber: stampedDay,
      ...(stampedThreadId ? { threadId: stampedThreadId } : {}),
    };
    const enrichedEntry: StoryEntry =
      baseEntry.kind === 'action' && !baseEntry.cardMeta
        ? {
            ...baseEntry,
            cardMeta: classifyActionBeat({
              text: baseEntry.content,
              decisionCategory: baseEntry.roll?.category,
              inCombat: Boolean(curState.world?.combat?.active),
              usedItemName: baseEntry.usedItemName,
              targetLabel: baseEntry.targetLabel,
              worldTone: curState.world?.schema?.contentTone,
            }),
          }
        : baseEntry;

    set((s) => {
      const nextTyping = { ...s.typingPeers };
      if (enrichedEntry.authorAccountId) delete nextTyping[enrichedEntry.authorAccountId];
      if (enrichedEntry.authorPeerId) delete nextTyping[enrichedEntry.authorPeerId];
      const combined = [...s.entries, enrichedEntry];
      // Memory safeguard: keep at most 10 live base64 images in RAM; offload older ones to IndexedDB
      let hydratedImages = 0;
      const memorySafeEntries = combined.map((e, idx) => {
        const fromEndIdx = combined.length - 1 - idx;
        if (!e.imageDataUrl) return e;
        // Count from the end in a second pass below
        void fromEndIdx;
        return e;
      });
      for (let i = memorySafeEntries.length - 1; i >= 0; i -= 1) {
        const e = memorySafeEntries[i];
        if (e.imageDataUrl) {
          hydratedImages += 1;
          if (hydratedImages > 10) {
            const mediaKey = e.imageMediaKey || putMediaDataUrl(e.imageDataUrl);
            memorySafeEntries[i] = { ...e, imageMediaKey: mediaKey, imageDataUrl: undefined };
          }
        }
      }
      return {
        entries: memorySafeEntries,
        lastSeq: Math.max(s.lastSeq, enrichedEntry.seq),
        typingPeers: nextTyping,
      };
    });
    persistCurrentRoom();
    broadcast({ type: 'ENTRY_COMMIT', entry: enrichedEntry });
    notifyOocMessageIfFromOther(enrichedEntry);
    notifyMechanicalDeltas(enrichedEntry);
  };

  /** Host-authoritative multiplayer branch voting (auto-travels on majority or Host tie-break). */
  const recordMapVoteAsHost = (voterAccountId: string, nodeId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world?.campaignMap) return;
    const map = state.world.campaignMap;
    const current = getActiveMapNode(map);
    if (!current || (!current.cleared && current.kind !== 'camp')) return;
    if (!current.nextNodeIds.includes(nodeId)) return;

    const onlineCount = Math.max(1, state.onlineAccountIds.length);
    // Solo play travels immediately without extra clicks
    if (onlineCount <= 1) {
      get().travelToMapNode(nodeId);
      return;
    }

    const nextVotes = { ...(map.pathVotes ?? {}), [voterAccountId]: nodeId };
    const nextWorld: WorldConfig = {
      ...state.world,
      campaignMap: { ...map, pathVotes: nextVotes },
    };
    set({ world: nextWorld });
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });

    const voterName = state.participants[voterAccountId]?.name || 'Player';
    const targetNode = map.nodes.find((n) => n.id === nodeId);
    let votesForTarget = 0;
    for (const acctId of state.onlineAccountIds) {
      if (nextVotes[acctId] === nodeId) votesForTarget += 1;
    }

    if (votesForTarget > onlineCount / 2 || votesForTarget >= onlineCount) {
      get().travelToMapNode(nodeId);
    } else {
      get().pushToast({
        variant: 'info',
        title: `Route Vote · ${voterName}`,
        description: `Voted for ${targetNode?.title || nodeId} (${votesForTarget}/${onlineCount} online).`,
        durationMs: 3200,
      });
    }
  };

  /** Host-authoritative Party Assist (+1 bonus on ally's next roll, costs 1 Energy). */
  const applyAssistAsHost = (helperAccountId: string, targetAccountId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;
    if (helperAccountId === targetAccountId) return;
    const helper = state.participants[helperAccountId];
    const target = state.participants[targetAccountId];
    if (!helper || !target) return;

    if (helper.hp <= 0 || helper.condition.toLowerCase() === 'downed') {
      get().pushToast({
        variant: 'warning',
        title: 'Cannot assist while Downed',
        description: `${helper.name} must be stabilized first.`,
      });
      return;
    }
    if ((helper.energy ?? 0) < 1) {
      const resLabel = resolveWorldRuleset(state.world).resourceLabel;
      get().pushToast({
        variant: 'warning',
        title: `Not enough ${resLabel}`,
        description: `${helper.name} needs 1 ${resLabel} to assist an ally.`,
      });
      return;
    }
    if (target.assistFrom) {
      get().pushToast({
        variant: 'info',
        title: `${target.name} is already assisted`,
        description: `Already bolstered by ${target.assistFrom} (+1 on next roll).`,
      });
      return;
    }

    const resLabel = resolveWorldRuleset(state.world).resourceLabel;
    const nextHelper: CharacterProfile = {
      ...helper,
      energy: Math.max(0, (helper.energy ?? 1) - 1),
    };
    const nextTarget: CharacterProfile = {
      ...target,
      assistFrom: helper.name,
    };

    set((s) => ({
      participants: {
        ...s.participants,
        [helper.accountId]: nextHelper,
        [target.accountId]: nextTarget,
      },
    }));
    persistCurrentRoom();
    broadcast({ type: 'PROFILE_UPDATE', profile: nextHelper });
    broadcast({ type: 'PROFILE_UPDATE', profile: nextTarget });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: helper.peerId || 'host',
      authorAccountId: helper.accountId,
      authorName: helper.name,
      content: `${helper.name} sets up ${target.name} with a tactical assist (+1 on ${target.name}'s next roll).`,
      timestamp: Date.now(),
      roundNumber:
        undefined,
      deltas: [
        {
          actorAccountId: helper.accountId,
          actorName: helper.name,
          summary: `Assisted ${target.name} (-1 ${resLabel}, +1 on ${target.name}'s next roll)`,
          energyDelta: -1,
        },
      ],
    });
  };

  /** Host-authoritative atomic item transfer between party members (zero duplication). */
  const applyItemTransferAsHost = (
    senderAccountId: string,
    itemId: string,
    targetAccountId: string
  ) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;
    if (senderAccountId === targetAccountId) return;
    const sender = state.participants[senderAccountId];
    const target = state.participants[targetAccountId];
    if (!sender || !target) return;

    const itemIdx = sender.gear.findIndex((g) => g.id === itemId);
    if (itemIdx < 0) return;
    if (target.gear.length >= 6) {
      get().pushToast({
        variant: 'warning',
        title: `${target.name}'s pack is full`,
        description: 'Characters can carry up to 6 items at a time.',
      });
      return;
    }

    const item = sender.gear[itemIdx];
    const nextSenderGear = sender.gear.filter((_, idx) => idx !== itemIdx);
    const nextTargetGear = [...target.gear, { ...item }];

    const nextSender: CharacterProfile = {
      ...sender,
      gear: nextSenderGear,
      inventory: nextSenderGear.map((g) => g.name),
    };
    const nextTarget: CharacterProfile = {
      ...target,
      gear: nextTargetGear,
      inventory: nextTargetGear.map((g) => g.name),
    };

    set((s) => ({
      participants: {
        ...s.participants,
        [sender.accountId]: nextSender,
        [target.accountId]: nextTarget,
      },
    }));
    persistCurrentRoom();
    broadcast({ type: 'PROFILE_UPDATE', profile: nextSender });
    broadcast({ type: 'PROFILE_UPDATE', profile: nextTarget });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: sender.peerId || 'host',
      authorAccountId: sender.accountId,
      authorName: sender.name,
      content: `${sender.name} passed ${item.name} to ${target.name}.`,
      timestamp: Date.now(),
      roundNumber:
        undefined,
      deltas: [
        {
          actorAccountId: target.accountId,
          actorName: target.name,
          summary: `Received ${item.name} from ${sender.name}`,
          itemGained: item.name,
        },
      ],
    });
  };

  /** Host-authoritative PZ medical treatment on self or teammate in the same room. */
  const applyTreatWoundAsHost = (
    actorAccountId: string,
    targetAccountId: string,
    partId: BodyPartId,
    action: MedicalActionKind,
    itemId?: string
  ) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;
    const actor = state.participants[actorAccountId];
    const target = state.participants[targetAccountId];
    if (!actor || !target) return;

    const actorNode = actor.currentNodeId || state.world.campaignMap?.activeNodeId || 'node-start';
    const targetNode = target.currentNodeId || state.world.campaignMap?.activeNodeId || 'node-start';
    if (actorNode !== targetNode) {
      get().pushToast({
        variant: 'warning',
        title: 'Out of reach',
        description: `${target.name} is in a different room.`,
      });
      return;
    }

    const item = itemId ? actor.gear.find((g) => g.id === itemId) ?? null : null;
    const actorSkills = ensureCharacterSkills(actor.skills, actor.occupation);
    const res = treatBodyWound({
      body: ensureBodyState(target.body),
      partId,
      action,
      item,
      firstAidLevel: actorSkills.firstAid.level,
    });
    if (!res.ok) {
      get().pushToast({
        variant: 'warning',
        title: 'Medical care unavailable',
        description: res.error || 'Cannot apply that treatment right now.',
      });
      return;
    }

    // Consume 1 charge if item is consumable
    let nextActorGear = actor.gear;
    if (item && item.uses !== undefined) {
      nextActorGear = actor.gear
        .map((g) => (g.id === item.id ? { ...g, uses: Math.max(0, (g.uses ?? 1) - 1) } : g))
        .filter((g) => g.uses === undefined || g.uses > 0);
    }

    const xpRes = awardSkillXp(actorSkills, 'firstAid', 22);
    const { clock: nextClock, weather: nextWeather } = advanceWorldClock(
      state.world.clock,
      state.world.weather,
      res.minutesSpent,
      Math.random,
      state.world.schema,
      deriveWeatherSeed(state.world)
    );

    const samePerson = actor.accountId === target.accountId;
    const updatedTarget: CharacterProfile = {
      ...(samePerson ? actor : target),
      body: res.body,
      hp: Math.round(res.body.overallHealth),
      maxHp: 100,
      condition: res.body.deceased
        ? 'Deceased'
        : res.body.incapacitated
          ? 'Downed'
          : res.body.bleedingRate > 0
            ? 'Bleeding'
            : res.body.openWoundCount > 0 || res.body.bandagedWoundCount > 0
              ? 'Injured'
              : 'Healthy',
      ...(samePerson
        ? {
            gear: nextActorGear,
            inventory: nextActorGear.map((g) => g.name),
            skills: xpRes.skills,
          }
        : {}),
    };

    const updatedActor: CharacterProfile = samePerson
      ? updatedTarget
      : {
          ...actor,
          gear: nextActorGear,
          inventory: nextActorGear.map((g) => g.name),
          skills: xpRes.skills,
        };

    const nextWorld: WorldConfig = {
      ...state.world,
      clock: nextClock,
      weather: nextWeather,
    };

    set((s) => ({
      world: nextWorld,
      participants: {
        ...s.participants,
        [updatedActor.accountId]: updatedActor,
        [updatedTarget.accountId]: updatedTarget,
      },
    }));
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: updatedActor });
    if (!samePerson) {
      broadcast({ type: 'PROFILE_UPDATE', profile: updatedTarget });
    }

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${samePerson ? actor.name : `${actor.name} treated ${target.name}`}: ${res.summary} (+${res.minutesSpent}m)`,
      timestamp: Date.now(),
      deltas: [
        {
          actorAccountId: target.accountId,
          actorName: target.name,
          summary: res.summary,
          ...(item ? { itemUsed: item.name } : {}),
        },
      ],
    });

    if (xpRes.leveledUp) {
      get().pushToast({
        variant: 'success',
        title: `${actor.name} · First Aid Lv ${xpRes.newLevel}!`,
        description: 'Field triage improved your First Aid skill.',
      });
    }
  };

  /** Host-authoritative wear/remove clothing or toggle flashlight/lantern. */
  const applyToggleEquipAsHost = (actorAccountId: string, itemId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;
    const actor = state.participants[actorAccountId];
    if (!actor) return;

    const { gear: nextGear, toggledItem, nowEquipped } = toggleEquipItem(actor.gear, itemId);
    if (!toggledItem) return;

    const updated: CharacterProfile = {
      ...actor,
      gear: nextGear,
      inventory: nextGear.map((g) => g.name),
    };
    set((s) => ({
      participants: { ...s.participants, [actor.accountId]: updated },
    }));
    persistCurrentRoom();
    broadcast({ type: 'PROFILE_UPDATE', profile: updated });
    get().pushToast({
      variant: 'info',
      title: `${actor.name} · ${nowEquipped ? 'Equipped' : 'Removed'} ${toggledItem.name}`,
      description: toggledItem.clothing
        ? `Insulation ${toggledItem.clothing.insulation}% · Protection ${toggledItem.clothing.protection}%`
        : toggledItem.kind === 'light'
          ? nowEquipped
            ? 'Light source switched ON.'
            : 'Light source switched OFF.'
          : undefined,
      durationMs: 2800,
    });
  };

  /** Host-authoritative food/water/painkiller/antibiotic/meter item consumption (Unified Canonical Engine). */
  const applyConsumeItemAsHost = (actorAccountId: string, itemId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;
    const actor = state.participants[actorAccountId];
    if (!actor) return;
    const item = actor.gear.find((g) => g.id === itemId);
    if (
      !item ||
      (!isFoodOrDrinkItem(item) &&
        !isPainkillerItem(item) &&
        !isAntibioticItem(item) &&
        !item.meterDeltas)
    ) {
      return;
    }

    const res = executeConsumableItemEffect({
      actor,
      item,
      schema: state.world.schema,
      clockTotalMinutes: state.world.clock?.totalMinutes ?? 0,
    });
    if (res.vomited) {
      get().pushToast({
        variant: 'error',
        title: `${actor.name} Vomited! 🤢`,
        description: res.summary,
        durationMs: 4800,
      });
    }
    for (const bev of res.boundaryEvents) {
      get().pushToast({
        variant: bev.behavior === 'terminal' ? 'error' : 'info',
        title: bev.meterLabel,
        description: bev.message,
        durationMs: 4200,
      });
    }

    const summary = res.summary;
    const updated: CharacterProfile = res.actor;
    const sim = advanceSimulationTime({
      world: state.world,
      participants: { ...state.participants, [actor.accountId]: updated },
      minutes: 6,
    });
    const nextWorld = sim.world;
    for (const t of sim.toasts) get().pushToast(t);

    set({
      world: nextWorld,
      participants: sim.participants,
    });
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: sim.participants[actor.accountId] ?? updated });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${actor.name}: ${summary} (+6m)`,
      timestamp: Date.now(),
      deltas: [
        {
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary,
          itemUsed: item.name,
        },
      ],
    });
    get().pushToast({
      variant: 'success',
      title: `✨ Used ${item.name}`,
      description: summary,
      durationMs: 3200,
    });
  };

  /** Host-authoritative tear fabric clothing into Ripped Sheets (bandages). */
  const applyTearClothingAsHost = (actorAccountId: string, itemId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;
    const actor = state.participants[actorAccountId];
    if (!actor) return;
    const sourceItem = actor.gear.find((g) => g.id === itemId);
    const { gear: nextGear, createdItem } = tearClothingToRags(actor.gear, itemId);
    if (!createdItem) return;

    const updated: CharacterProfile = {
      ...actor,
      gear: nextGear,
      inventory: nextGear.map((g) => g.name),
    };
    set((s) => ({
      participants: { ...s.participants, [actor.accountId]: updated },
    }));
    persistCurrentRoom();
    broadcast({ type: 'PROFILE_UPDATE', profile: updated });
    get().pushToast({
      variant: 'success',
      title: `Tore ${sourceItem?.name || 'clothing'} -> Ripped Sheets`,
      description: 'Ready to use as makeshift bandages in the Body Panel.',
      durationMs: 3600,
    });
  };

  /**
   * Single host-authoritative Goal & World-Fact Continuity synchronizer.
   * Evaluates all live goals, applies money/fate/meter/item/flag rewards,
   * records bounded continuity facts (`worldFacts`, max 12), and broadcasts updates.
   */
  const syncWorldGoalsAsHost = (extraFact?: string) => {
    const cur = get();
    if (cur.role !== 'host' || !cur.world) return;
    const rawGoals = cur.world.goals ?? cur.world.schema?.goals ?? [];
    const curDay = cur.world.clock?.day ?? 1;
    let nextFacts = [...(cur.world.worldFacts ?? [])];
    if (extraFact && extraFact.trim()) {
      const tagged = `Day ${curDay}: ${extraFact.trim().slice(0, 140)}`;
      if (nextFacts[nextFacts.length - 1] !== tagged) {
        nextFacts = [...nextFacts, tagged].slice(-12);
      }
    }

    if (rawGoals.length === 0) {
      if (nextFacts.length !== (cur.world.worldFacts?.length ?? 0)) {
        const w = { ...cur.world, worldFacts: nextFacts };
        set({ world: w });
        persistCurrentRoom();
        broadcast({ type: 'WORLD_UPDATE', world: w });
      }
      return;
    }

    const evalRes = evaluateWorldGoals({
      goals: rawGoals,
      world: cur.world,
      participants: Object.values(cur.participants),
      clock: cur.world.clock,
    });

    const goalsChanged =
      evalRes.newlyCompleted.length > 0 ||
      evalRes.newlyUnlocked.length > 0 ||
      evalRes.newlyFailed.length > 0 ||
      evalRes.goals.some((g, i) => g.progressLabel !== rawGoals[i]?.progressLabel);

    for (const c of evalRes.newlyCompleted) {
      nextFacts = [...nextFacts, `Day ${curDay}: Completed goal "${c.title}"`].slice(-12);
    }
    for (const f of evalRes.newlyFailed) {
      nextFacts = [...nextFacts, `Day ${curDay}: Failed goal "${f.title}"`].slice(-12);
    }

    const factsChanged = nextFacts.length !== (cur.world.worldFacts?.length ?? 0);
    if (!goalsChanged && !factsChanged) return;

    const mergedFlags = Array.from(
      new Set([...(cur.world.worldFlags ?? []), ...evalRes.addedFlags])
    );

    let nextParticipants = cur.participants;
    const hasParticipantRewards =
      evalRes.rewardMoneyDelta !== 0 ||
      evalRes.rewardFateTokensDelta !== 0 ||
      Object.keys(evalRes.rewardMeterDeltas).length > 0 ||
      evalRes.rewardItemNames.length > 0;

    if (hasParticipantRewards) {
      const updatedMap: Record<string, CharacterProfile> = {};
      for (const [acctId, p] of Object.entries(cur.participants)) {
        if (p.body?.deceased) {
          updatedMap[acctId] = p;
          continue;
        }
        const nextGear = [...p.gear];
        for (const itemName of evalRes.rewardItemNames) {
          const customMatch = (cur.world.schema?.customItems ?? []).find(
            (ci) => ci.name.toLowerCase() === itemName.toLowerCase()
          );
          const rewardItem: GearItem = customMatch
            ? { ...customMatch, id: createId(), equipped: false }
            : {
                id: createId(),
                name: itemName,
                kind: 'tool',
                effect: 'utility',
                bonus: 1,
                tags: ['quest_reward'],
                equipped: false,
              };
          nextGear.push(rewardItem);
        }
        const nextMeters = { ...(p.customMeters ?? {}) };
        for (const [mId, delta] of Object.entries(evalRes.rewardMeterDeltas)) {
          nextMeters[mId] = Math.max(0, Math.min(100, (nextMeters[mId] ?? 0) + delta));
        }
        const updatedProfile: CharacterProfile = {
          ...p,
          wallet: Math.max(0, (p.wallet ?? 0) + evalRes.rewardMoneyDelta),
          fateTokens: Math.min(
            cur.world.schema?.fateToken?.maxCount ?? 5,
            (p.fateTokens ?? 3) + evalRes.rewardFateTokensDelta
          ),
          gear: nextGear,
          inventory: nextGear.map((g) => g.name),
          ...(Object.keys(evalRes.rewardMeterDeltas).length > 0 ? { customMeters: nextMeters } : {}),
        };
        updatedMap[acctId] = updatedProfile;
        broadcast({ type: 'PROFILE_UPDATE', profile: updatedProfile });
      }
      nextParticipants = updatedMap;
    }

    const nextWorld: WorldConfig = {
      ...cur.world,
      goals: evalRes.goals,
      worldFlags: mergedFlags,
      worldFacts: nextFacts,
    };

    set({ world: nextWorld, participants: nextParticipants });
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    for (const t of evalRes.toasts) {
      get().pushToast({
        variant: t.variant,
        title: t.title,
        description: t.description,
        durationMs: 5200,
      });
    }
  };

  /** Host-authoritative grounded crafting execution (consumes real pack ingredients, advances clock & awards XP). */
  const applyCraftRecipeAsHost = (actorAccountId: string, recipeId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;
    const actor = state.participants[actorAccountId];
    if (!actor || actor.body?.deceased) return;

    const myNode = getPlayerNode(state.world.campaignMap, actor);
    const res = executeCraftRecipe({
      recipeId,
      gear: actor.gear,
      skills: actor.skills,
      room: myNode,
      schema: state.world.schema,
    });
    if (!res.ok) {
      get().pushToast({
        variant: 'warning',
        title: 'Cannot craft item',
        description: res.error || 'Missing required ingredients or conditions.',
        durationMs: 3800,
      });
      return;
    }

    const { clock: nextClock, weather: nextWeather } = advanceWorldClock(
      state.world.clock,
      state.world.weather,
      res.minutesSpent,
      Math.random,
      state.world.schema,
      deriveWeatherSeed(state.world)
    );
    const xpRes = awardSkillXp(
      ensureCharacterSkills(actor.skills, actor.occupation),
      res.xpSkill,
      res.xpGained
    );
    const baseActor: CharacterProfile = {
      ...actor,
      gear: res.gear,
      inventory: res.gear.map((g) => g.name),
      skills: xpRes.skills,
    };
    const ticked = tickCharacterSimulation({
      profile: baseActor,
      minutes: res.minutesSpent,
      thermal: {
        ambientTempC: nextWeather.ambientTempC,
        weather: nextWeather.kind,
        wind: nextWeather.wind,
        indoor: myNode?.indoor ?? true,
        heatSource: myNode?.heatSource,
        activity: 'light',
      },
    });
    let finalActor = ticked.profile;
    let nextMap = state.world.campaignMap
      ? regenWorldGraphOverMinutes(state.world.campaignMap, res.minutesSpent, state.world.schema)
      : state.world.campaignMap;

    const deathCheck = handleCharacterDeathIfNeeded(
      actor,
      finalActor,
      nextMap,
      nextClock.totalMinutes
    );
    finalActor = deathCheck.actor;
    nextMap = deathCheck.map;

    const nextWorld: WorldConfig = {
      ...state.world,
      clock: nextClock,
      weather: nextWeather,
      ...(nextMap ? { campaignMap: nextMap } : {}),
    };

    set((s) => ({
      world: nextWorld,
      participants: { ...s.participants, [finalActor.accountId]: finalActor },
    }));
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: finalActor });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${actor.name}: ${res.summary} (+${res.minutesSpent}m)`,
      timestamp: Date.now(),
      deltas: [
        {
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: res.summary,
          ...(res.craftedItem ? { itemGained: res.craftedItem.name } : {}),
        },
      ],
    });

    if (xpRes.leveledUp) {
      get().pushToast({
        variant: 'success',
        title: `${actor.name} · ${SKILL_CATALOG[res.xpSkill].label} Lv ${xpRes.newLevel}!`,
        description: 'Field crafting sharpened your practical skill.',
      });
    }
  };

  /** Helper: if a character transitions to Deceased, drop their corpse + gear in their room atomically. */
  const handleCharacterDeathIfNeeded = (
    prevActor: CharacterProfile,
    nextActor: CharacterProfile,
    map: WorldConfig['campaignMap'],
    currentMinute: number
  ): { actor: CharacterProfile; map: WorldConfig['campaignMap'] } => {
    const justDied = Boolean(nextActor.body?.deceased && !prevActor.body?.deceased);
    if (!justDied || !map) return { actor: nextActor, map };
    const updatedMap = dropCorpseInRoom(map, nextActor, currentMinute);
    return {
      map: updatedMap,
      actor: {
        ...nextActor,
        gear: [],
        inventory: [],
        condition: 'Deceased',
        hp: 0,
      },
    };
  };

  /** Host-authoritative room/feature inspection (uncovers hidden exits & planted puzzle keys). */
  const applyInspectRoomAsHost = (actorAccountId: string, featureId?: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world?.campaignMap) return;
    const actor = state.participants[actorAccountId];
    if (!actor || actor.body?.deceased) return;

    const baseMap = ensureWorldGraph(state.world.campaignMap, state.world);
    const res = inspectRoomFeature({ map: baseMap, actor, featureId });
    const { clock: nextClock, weather: nextWeather } = advanceWorldClock(
      state.world.clock,
      state.world.weather,
      res.minutesSpent,
      Math.random,
      state.world.schema,
      deriveWeatherSeed(state.world)
    );

    const activeNode = getPlayerNode(res.map, res.actor);
    const ticked = tickCharacterSimulation({
      profile: res.actor,
      minutes: res.minutesSpent,
      thermal: {
        ambientTempC: nextWeather.ambientTempC,
        weather: nextWeather.kind,
        wind: nextWeather.wind,
        indoor: activeNode?.indoor ?? true,
        heatSource: activeNode?.heatSource,
        activity: 'light',
      },
    });
    const xpRes = awardSkillXp(
      ensureCharacterSkills(ticked.profile.skills, ticked.profile.occupation),
      'perception',
      res.xpGained
    );
    let finalActor: CharacterProfile = { ...ticked.profile, skills: xpRes.skills };
    let finalMap = regenWorldGraphOverMinutes(res.map, res.minutesSpent, state.world.schema);

    const deathCheck = handleCharacterDeathIfNeeded(
      actor,
      finalActor,
      finalMap,
      nextClock.totalMinutes
    );
    finalActor = deathCheck.actor;
    finalMap = deathCheck.map ?? finalMap;

    const nextWorld: WorldConfig = {
      ...state.world,
      clock: nextClock,
      weather: nextWeather,
      campaignMap: finalMap,
    };

    set((s) => ({
      world: nextWorld,
      participants: { ...s.participants, [finalActor.accountId]: finalActor },
    }));
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: finalActor });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${actor.name}: ${res.summary} (+${res.minutesSpent}m)`,
      timestamp: Date.now(),
      deltas: [
        {
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: res.summary,
          ...(res.foundKey ? { itemGained: res.foundKey.name } : {}),
        },
      ],
    });

    if (xpRes.leveledUp) {
      get().pushToast({
        variant: 'success',
        title: `${actor.name} · Perception Lv ${xpRes.newLevel}!`,
        description: 'Keen observation sharpened your Perception skill.',
      });
    }
  };

  /** Host-authoritative risky Nd6 room scavenging against hidden regenerating room pools. */
  const applyScavengeRoomAsHost = (actorAccountId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world?.campaignMap) return;
    const actor = state.participants[actorAccountId];
    if (!actor || actor.body?.deceased) return;

    const baseMap = ensureWorldGraph(state.world.campaignMap, state.world);
    const daylight = getDaylightPhase(state.world.clock);
    const res = scavengeCurrentRoom({
      map: baseMap,
      actor,
      participants: state.participants,
      daylight,
      currentMinute: state.world.clock?.totalMinutes ?? 510,
      schema: state.world.schema,
    });

    const { clock: nextClock, weather: nextWeather } = advanceWorldClock(
      state.world.clock,
      state.world.weather,
      res.minutesSpent,
      Math.random,
      state.world.schema,
      deriveWeatherSeed(state.world)
    );
    const activeNode = getPlayerNode(res.map, res.actor);
    const lightInfo = hasActiveLightInRoom(state.participants, activeNode, getDaylightPhase(nextClock));
    const roomPlayers = Object.values(state.participants).filter(
      (p) => !p.body?.deceased && getPlayerNodeId(res.map, p) === activeNode?.id
    );
    const ticked = tickCharacterSimulation({
      profile: res.actor,
      minutes: res.minutesSpent,
      thermal: {
        ambientTempC: nextWeather.ambientTempC,
        weather: nextWeather.kind,
        wind: nextWeather.wind,
        indoor: activeNode?.indoor ?? true,
        heatSource: activeNode?.heatSource,
        activity: 'moderate',
      },
      schema: state.world.schema,
      room: activeNode,
      clock: state.world.clock,
      weather: nextWeather,
      aloneInRoom: roomPlayers.length <= 1,
      isDarkRoom: lightInfo.isDark && !lightInfo.hasLight,
    });
    const xpRes = awardSkillXp(
      ensureCharacterSkills(ticked.profile.skills, ticked.profile.occupation),
      'scavenging',
      res.xpGained
    );
    let finalActor: CharacterProfile = { ...ticked.profile, skills: xpRes.skills };
    let finalMap = regenWorldGraphOverMinutes(res.map, res.minutesSpent, state.world.schema);

    const deathCheck = handleCharacterDeathIfNeeded(
      actor,
      finalActor,
      finalMap,
      nextClock.totalMinutes
    );
    finalActor = deathCheck.actor;
    finalMap = deathCheck.map ?? finalMap;

    const nextWorld: WorldConfig = {
      ...state.world,
      clock: nextClock,
      weather: nextWeather,
      campaignMap: finalMap,
    };

    set((s) => ({
      world: nextWorld,
      participants: { ...s.participants, [finalActor.accountId]: finalActor },
    }));
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: finalActor });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${actor.name}: ${res.summary} (+${res.minutesSpent}m)`,
      timestamp: Date.now(),
      roll: res.roll,
      deltas: [
        {
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: res.summary,
          ...(res.foundItem ? { itemGained: res.foundItem.name } : {}),
          ...(res.woundSummary ? { conditionSet: 'Injured' } : {}),
        },
      ],
    });
    syncWorldGoalsAsHost(res.foundItem ? `${actor.name} found ${res.foundItem.name}` : undefined);

    if (res.spawnedEnemy) {
      get().pushToast({
        variant: 'error',
        title: 'Random Encounter!',
        description: `${res.spawnedEnemy.name} was drawn by the scavenging noise!`,
        durationMs: 4800,
      });
    } else if (res.woundSummary) {
      get().pushToast({
        variant: 'error',
        title: 'Scavenge Mishap',
        description: res.woundSummary,
        durationMs: 4600,
      });
    } else if (res.foundItem) {
      get().pushToast({
        variant: 'success',
        title: `Scavenged: ${res.foundItem.name}`,
        description: res.summary,
        durationMs: 3600,
      });
    }

    if (xpRes.leveledUp) {
      get().pushToast({
        variant: 'success',
        title: `${actor.name} · Scavenging Lv ${xpRes.newLevel}!`,
        description: 'Better odds of clean finds and fewer cuts while rummaging.',
      });
    }
  };

  /** Host-authoritative door/lock puzzle unlock via planted key or Mechanics bypass. */
  const applyUnlockExitAsHost = (
    actorAccountId: string,
    toNodeId: string,
    keyItemId?: string
  ) => {
    const state = get();
    if (state.role !== 'host' || !state.world?.campaignMap) return;
    const actor = state.participants[actorAccountId];
    if (!actor || actor.body?.deceased) return;

    const baseMap = ensureWorldGraph(state.world.campaignMap, state.world);
    const res = unlockRoomExit({ map: baseMap, actor, toNodeId, keyItemId });
    if (!res.ok) {
      get().pushToast({
        variant: 'warning',
        title: 'Passage Locked',
        description: res.error || 'Missing key or bypass tool.',
        durationMs: 4200,
      });
      return;
    }

    const sim = advanceSimulationTime({
      world: { ...state.world, campaignMap: res.map },
      participants: state.participants,
      minutes: res.minutesSpent,
    });
    const nextWorld = sim.world;
    for (const t of sim.toasts) get().pushToast(t);
    set({ world: nextWorld, participants: sim.participants });
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${actor.name}: ${res.summary}`,
      timestamp: Date.now(),
    });
    get().pushToast({
      variant: 'success',
      title: 'Passage Unlocked',
      description: res.summary,
      durationMs: 3800,
    });
  };

  /** Host-authoritative corpse gear recovery (recovers planted keys & survival supplies). */
  const applyLootCorpseAsHost = (
    actorAccountId: string,
    corpseId: string,
    itemId?: string
  ) => {
    const state = get();
    if (state.role !== 'host' || !state.world?.campaignMap) return;
    const actor = state.participants[actorAccountId];
    if (!actor || actor.body?.deceased) return;

    const baseMap = ensureWorldGraph(state.world.campaignMap, state.world);
    const res = lootCorpseInRoom({ map: baseMap, actor, corpseId, itemId });
    if (!res.ok) return;

    const nextWorld: WorldConfig = { ...state.world, campaignMap: res.map };
    set((s) => ({
      world: nextWorld,
      participants: { ...s.participants, [res.actor.accountId]: res.actor },
    }));
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: res.actor });

    const names = res.taken.map((g) => g.name).join(', ');
    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${actor.name} recovered gear from fallen survivor: ${names}.`,
      timestamp: Date.now(),
      deltas: [
        {
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: `Recovered ${names}`,
          itemGained: names,
        },
      ],
    });
    get().pushToast({
      variant: 'success',
      title: `🎒 Looted ${names}`,
      description: `${actor.name} recovered items from the remains.`,
      durationMs: 3400,
    });
  };

  /** Host-authoritative permadeath respawn: drops corpse if needed, resets player to create a new survivor at node-start. */
  const applyRespawnSurvivorAsHost = (actorAccountId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world?.campaignMap) return;
    const dead = state.participants[actorAccountId];
    if (!dead || !dead.body?.deceased) return;

    let nextMap = ensureWorldGraph(state.world.campaignMap, state.world);
    const alreadyHasCorpse = nextMap.nodes.some((n) =>
      (n.corpses ?? []).some((c) => c.characterName === dead.name && !c.disposed)
    );
    if (!alreadyHasCorpse) {
      nextMap = dropCorpseInRoom(nextMap, dead, state.world.clock?.totalMinutes ?? 510);
    }

    const startNodeId = nextMap.nodes[0]?.id || 'node-start';
    const resetProfile: CharacterProfile = {
      ...dead,
      name: 'Adventurer',
      persona: '',
      currentNodeId: startNodeId,
      hp: 100,
      maxHp: 100,
      energy: 100,
      maxEnergy: 100,
      condition: 'Healthy',
      bleedOutTicks: 0,
      assistFrom: null,
      body: createHealthyBody(),
      needs: createInitialNeeds(),
      bodyTempC: 37.0,
      skills: createInitialSkills(),
      stats: undefined,
      traits: undefined,
      setupComplete: false,
      gear: [],
      inventory: [],
      abilities: [],
    };

    const nextWorld: WorldConfig = { ...state.world, campaignMap: nextMap };
    set((s) => ({
      world: nextWorld,
      participants: { ...s.participants, [actorAccountId]: resetProfile },
    }));
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: resetProfile });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: 'gm',
      authorName: 'World Chronicle',
      content: `${dead.name}'s story has ended. A new survivor is preparing to enter at ${
        nextMap.nodes[0]?.title || 'the start of the map'
      }...`,
      timestamp: Date.now(),
    });
  };

  /** Host-authoritative per-player split-party travel across discovered & backtrackable World Graph exits. */
  const applyPlayerTravelAsHost = (actorAccountId: string, nodeId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.roomId || !state.world?.campaignMap) return;
    const actor = state.participants[actorAccountId];
    if (!actor || actor.body?.deceased) return;

    const baseMap = ensureWorldGraph(state.world.campaignMap, state.world);
    const moved = movePlayerToRoom({
      map: baseMap,
      actor,
      toNodeId: nodeId,
      allowDirectOverworldEntry: state.world.gameMode === 'adventure',
    });

    if (!moved.ok || !moved.enteredNode) {
      get().pushToast({
        variant: 'warning',
        title: 'Cannot travel yet',
        description:
          moved.error || 'Inspect the current room to uncover exits or unlock the barrier first.',
        durationMs: 4200,
      });
      return;
    }

    const { clock: nextClock, weather: nextWeather } = advanceWorldClock(
      state.world.clock,
      state.world.weather,
      moved.minutesSpent,
      Math.random,
      state.world.schema,
      deriveWeatherSeed(state.world)
    );
    const ticked = tickCharacterSimulation({
      profile: moved.actor,
      minutes: moved.minutesSpent,
      thermal: {
        ambientTempC: nextWeather.ambientTempC,
        weather: nextWeather.kind,
        wind: nextWeather.wind,
        indoor: moved.enteredNode.indoor ?? true,
        shelter: moved.enteredNode.shelter,
        roofIntact: moved.enteredNode.roofIntact,
        heatSource: moved.enteredNode.heatSource,
        activity: 'moderate',
      },
    });
    let finalActor = ticked.profile;
    let finalMap = regenWorldGraphOverMinutes(moved.map, moved.minutesSpent, state.world.schema);

    // Time-driven BFS enemy pursuit: enemies chasing players step closer based on elapsed minutes!
    const pursuitTick = tickEnemyPursuitOverMinutes({
      map: finalMap,
      participants: { ...state.participants, [finalActor.accountId]: finalActor },
      minutes: moved.minutesSpent,
    });
    if (pursuitTick.map) {
      finalMap = pursuitTick.map;
    }

    const deathCheck = handleCharacterDeathIfNeeded(
      actor,
      finalActor,
      finalMap,
      nextClock.totalMinutes
    );
    finalActor = deathCheck.actor;
    finalMap = deathCheck.map ?? finalMap;

    const enteredPhase = mapNodeKindToPhase(moved.enteredNode.kind);
    const nextSceneForRoom: SceneState = {
      sceneNumber: (state.world.scene?.sceneNumber ?? 1) + 1,
      objectiveLabel: moved.enteredNode.objectiveLabel,
      objectiveProgress: moved.enteredNode.cleared ? moved.enteredNode.progressMax : 0,
      objectiveMax: moved.enteredNode.progressMax,
      threatLabel: moved.enteredNode.threatLabel,
      threatProgress: moved.enteredNode.kind === 'monster' || moved.enteredNode.kind === 'boss' ? 1 : 0,
      threatMax: state.world.scene?.threatMax ?? 6,
      entities: moved.enteredNode.entities.map((e) => ({ ...e })),
      lastEvent: null,
      phase: enteredPhase,
      phaseNote:
        enteredPhase === 'breather'
          ? 'Safe shelter — catch your breath, tend wounds, or craft.'
          : enteredPhase === 'loot_round'
            ? 'Unsearched supplies nearby — scavenge carefully.'
            : enteredPhase === 'ambush' || enteredPhase === 'climax'
              ? moved.enteredNode.threatLabel
              : null,
      turnsInRoom: 0,
      pendingTransition: false,
    };

    const npcSchedTick = state.world.npcs
      ? tickNpcSchedules(
          restockNpcsOverMinutes(
            moveFollowersWithLeader(state.world.npcs, actor.accountId, moved.enteredNode.id),
            nextClock.totalMinutes
          ),
          finalMap,
          nextClock.hour
        )
      : null;

    const metNpcs = markRoomNpcsMet(
      npcSchedTick ? npcSchedTick.npcs : state.world.npcs,
      moved.enteredNode.id,
      actor.accountId
    );
    let nextWorld: WorldConfig = {
      ...state.world,
      location: moved.enteredNode.title,
      sceneThreat: moved.enteredNode.threatLabel,
      clock: nextClock,
      weather: nextWeather,
      scene: nextSceneForRoom,
      campaignMap: finalMap,
      combat: null,
      ...(metNpcs ? { npcs: metNpcs } : {}),
    };

    const combatEntry = enterCombat(nextWorld, moved.enteredNode.id);
    if (combatEntry.entered) {
      nextWorld = combatEntry.world;
      playSoundEffect('combat_start', get().soundEnabled);
      queueBackgroundEnemySpriteAsHost(nextWorld, moved.enteredNode.id);
    }

    for (const t of collectWorldTransitionToasts({
      prevWorld: state.world,
      nextWorld,
      prevActor: actor,
      nextActor: finalActor,
    })) {
      get().pushToast(t);
    }

    set((s) => ({
      world: nextWorld,
      participants: { ...s.participants, [finalActor.accountId]: finalActor },
    }));
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: finalActor });

    const travelInfo = inferTravelMode({ actor: finalActor });
    const cleanDest = cleanRoomTitleForDisplay(moved.enteredNode.title);
    const weatherLabel = nextWorld.weather
      ? `${nextWorld.weather.customLabel || nextWorld.weather.kind} ${Math.round(nextWorld.weather.ambientTempC)}°C`
      : undefined;
    const hopsCount = moved.pathTitles ? Math.max(1, moved.pathTitles.length - 1) : 1;
    const routeSummary =
      moved.pathTitles && moved.pathTitles.length > 2
        ? `Route (${hopsCount} hops): ${moved.pathTitles.map((t) => cleanRoomTitleForDisplay(t)).join(' → ')}.`
        : '';
    const travelHeadline = `${actor.name} ${travelInfo.verb} to ${cleanDest}`;

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'gm',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: [moved.haltedReason, routeSummary, moved.enteredNode.summary]
        .filter(Boolean)
        .join(' ') || `${travelHeadline} (+${moved.minutesSpent} min).`,
      timestamp: Date.now(),
      elapsedMinutes: moved.minutesSpent,
      roundNumber:
        undefined,
      cardMeta: {
        cardType: 'travel',
        emoji: travelInfo.emoji,
        headline: travelHeadline,
        travelMode: travelInfo.mode,
        travelVerb: travelInfo.verb,
        destination: cleanDest,
        travelMinutes: moved.minutesSpent,
        ...(weatherLabel ? { weatherLabel } : {}),
      },
    });

    if (moved.haltedReason) {
      get().pushToast({
        variant: 'warning',
        title: 'Route Interrupted',
        description: moved.haltedReason,
        durationMs: 4500,
      });
    }

    if (pursuitTick.events.length > 0) {
      for (const pev of pursuitTick.events) {
        const cleanPNode = cleanRoomTitleForDisplay(pev.toNodeTitle);
        if (pev.caughtUp) {
          get().pushToast({
            variant: 'error',
            title: `${pev.enemyName} Caught Up!`,
            description: `Tracked ${pev.targetName} into ${cleanPNode}!`,
            durationMs: 5200,
          });
          commitEntryAsHost({
            id: createId(),
            seq: get().lastSeq + 1,
            kind: 'system',
            authorPeerId: 'gm',
            authorName: 'Pursuit',
            content: `${pev.enemyName} tracked ${pev.targetName} down and burst into ${cleanPNode}!`,
            timestamp: Date.now(),
            roundNumber:
              undefined,
            cardMeta: {
              cardType: 'event',
              eventKind: 'ambush',
              emoji: '⚠️',
              headline: `CAUGHT UP — ${pev.enemyName}`,
              destination: cleanPNode,
            },
          });
        } else {
          get().pushToast({
            variant: 'warning',
            title: `Pursuit: ${pev.enemyName}`,
            description: `Moved into ${cleanPNode} (${pev.hopsRemaining} room${pev.hopsRemaining === 1 ? '' : 's'} away from ${pev.targetName}).`,
            durationMs: 4200,
          });
        }
      }
    }

    // Emit compact World Event cards for autonomous NPC schedule relocations
    if (npcSchedTick && npcSchedTick.movedSummaries.length > 0) {
      commitEntryAsHost({
        id: createId(),
        seq: get().lastSeq + 1,
        kind: 'system',
        authorPeerId: 'gm',
        authorName: 'World Pulse',
        content: npcSchedTick.movedSummaries.slice(0, 3).join(' · '),
        timestamp: Date.now(),
        roundNumber:
          undefined,
        cardMeta: {
          cardType: 'event',
          eventKind: 'npc',
          emoji: '🤝',
          headline: 'Locals on the Move',
          destination: cleanDest,
        },
      });
    }

    if (
      moved.enteredNode.kind === 'monster' ||
      moved.enteredNode.kind === 'boss' ||
      moved.enteredNode.kind === 'incident'
    ) {
      const isHostile = moved.enteredNode.kind === 'monster' || moved.enteredNode.kind === 'boss';
      commitEntryAsHost({
        id: createId(),
        seq: get().lastSeq + 1,
        kind: 'system',
        authorPeerId: 'gm',
        authorName: 'World Event',
        content: `${moved.enteredNode.threatLabel || moved.enteredNode.summary || `Entering ${cleanDest}`}`,
        timestamp: Date.now(),
        roundNumber:
          undefined,
        cardMeta: {
          cardType: 'event',
          eventKind: isHostile ? 'ambush' : 'discovery',
          emoji: isHostile ? '⚠️' : '🧭',
          headline: `${isHostile ? 'AMBUSH' : 'EVENT'} — ${cleanDest}`,
          destination: cleanDest,
          ...(weatherLabel ? { weatherLabel } : {}),
        },
      });
    }

    get().pushToast({
      variant: 'info',
      title: `${travelInfo.emoji} ${travelHeadline}`,
      description: `${moved.enteredNode.indoor ? 'Indoors' : 'Outdoors'} · +${moved.minutesSpent} min`,
      durationMs: 3600,
    });

    void get().triggerGm('continue');

    // Just-in-Time Frontier Charting: on large 10..24 room maps, chart Layer L+1..L+2
    // silently in the background anchored strictly to visited neighbors & geography rules!
    const curRoomId = state.roomId;
    const frontierNodes = getFrontierNodesToChart(finalMap, moved.enteredNode.layer, 4);
    if (frontierNodes.length > 0 && !finalMap.generating) {
      const targetNodeIds = frontierNodes.map((n) => n.id);
      void generateCampaignMapWithAi({
        world: nextWorld,
        baseMap: finalMap,
        settings: get().llmSettings,
        targetNodeIds,
      })
        .then((chartedMap) => {
          const cur = get();
          if (cur.roomId !== curRoomId || !cur.world?.campaignMap) return;
          const liveById = new Map(cur.world.campaignMap.nodes.map((n) => [n.id, n]));
          const mergedNodes = chartedMap.nodes.map((n) => {
            const live = liveById.get(n.id);
            if (!live) return n;
            return live.visited || live.cleared || live.imageDataUrl ? live : n;
          });
          const patchedWorld: WorldConfig = {
            ...cur.world,
            campaignMap: {
              ...cur.world.campaignMap,
              source: chartedMap.source,
              model: chartedMap.model ?? cur.world.campaignMap.model,
              generating: false,
              nodes: mergedNodes,
            },
          };
          set({ world: patchedWorld });
          persistCurrentRoom();
          broadcast({ type: 'WORLD_UPDATE', world: patchedWorld });
        })
        .catch(() => {
          // Non-fatal: procedural geography-anchored names remain valid
        });
    }

    const afterTravel = get();
    syncWorldGoalsAsHost(`${actor.name} arrived at ${moved.enteredNode.title}`);
    afterTravel.prebakeRoomVignettes(moved.enteredNode.id);
    if (
      afterTravel.uiSettings.autoIllustrateRooms &&
      !moved.enteredNode.imageDataUrl &&
      afterTravel.imageStatus.state === 'idle'
    ) {
      const genre = resolveWorldRuleset(nextWorld).genre;
      const autoPrompt = `${moved.enteredNode.title}, ${moved.enteredNode.summary}, ${moved.enteredNode.threatLabel}, ${genre} grounded environment, atmospheric wide shot`;
      void afterTravel.requestSceneImage(autoPrompt);
    }
  };

  /** Host-authoritative atomic NPC Buy/Sell trading (finite stock & wallet). */
  const applyNpcTradeAsHost = (
    actorAccountId: string,
    npcId: string,
    mode: 'buy' | 'sell',
    itemId: string
  ) => {
    const state = get();
    if (state.role !== 'host' || !state.world || !state.world.npcs) return;
    const actor = state.participants[actorAccountId];
    if (!actor || actor.body?.deceased) return;
    const myNodeId = getPlayerNodeId(state.world.campaignMap, actor);

    const preTradeNpcs = restockNpcsOverMinutes(
      state.world.npcs,
      state.world.clock?.totalMinutes ?? 600
    ) ?? state.world.npcs;

    const res = executeNpcTrade({
      actor,
      npcs: preTradeNpcs,
      npcId,
      mode,
      itemId,
      currency: state.world.schema?.currency,
      playerNodeId: myNodeId,
    });
    if (!res.ok) {
      get().pushToast({
        variant: 'warning',
        title: 'Trade unavailable',
        description: res.error || 'Could not complete trade.',
        durationMs: 3600,
      });
      return;
    }

    const sim = advanceSimulationTime({
      world: { ...state.world, npcs: res.npcs },
      participants: { ...state.participants, [res.actor.accountId]: res.actor },
      minutes: 5,
    });
    const tradedNpcs = revealNpcNameForActor(
      recordNpcMemory(
        sim.world.npcs,
        npcId,
        `${actor.name}: ${res.summary.slice(0, 48)}`
      ),
      npcId,
      actor.accountId
    ).npcs;
    const nextWorld: WorldConfig = {
      ...sim.world,
      npcs: tradedNpcs,
    };
    for (const t of sim.toasts) get().pushToast(t);
    set({
      world: nextWorld,
      participants: sim.participants,
    });
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: sim.participants[res.actor.accountId] ?? res.actor });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${actor.name}: ${res.summary}`,
      timestamp: Date.now(),
      deltas: [
        {
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: res.summary,
        },
      ],
    });
    syncWorldGoalsAsHost(`${actor.name}: ${res.summary}`);
  };

  /** Host-authoritative Follower recruit/hire or dismiss. */
  const applyNpcRecruitAsHost = (
    actorAccountId: string,
    npcId: string,
    dismiss = false
  ) => {
    const state = get();
    if (state.role !== 'host' || !state.world || !state.world.npcs) return;
    const actor = state.participants[actorAccountId];
    if (!actor || actor.body?.deceased) return;
    const myNodeId = getPlayerNodeId(state.world.campaignMap, actor);

    const res = recruitOrDismissFollower({
      actor,
      npcs: state.world.npcs,
      npcId,
      dismiss,
      currency: state.world.schema?.currency,
      playerNodeId: myNodeId,
    });
    if (!res.ok) {
      get().pushToast({
        variant: 'warning',
        title: 'Follower request declined',
        description: res.error || 'Cannot recruit right now.',
        durationMs: 3800,
      });
      return;
    }

    const nextWorld: WorldConfig = {
      ...state.world,
      npcs: revealNpcNameForActor(res.npcs, npcId, actor.accountId).npcs,
    };
    set((s) => ({
      world: nextWorld,
      participants: { ...s.participants, [res.actor.accountId]: res.actor },
    }));
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: res.actor });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${actor.name}: ${res.summary}`,
      timestamp: Date.now(),
    });
    get().pushToast({
      variant: 'success',
      title: dismiss ? 'Follower Dismissed' : 'Follower Joined!',
      description: res.summary,
      durationMs: 3800,
    });
  };

  /** Host-authoritative bandaging of a wounded NPC/follower in the same room. */
  const applyNpcHealAsHost = (actorAccountId: string, npcId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.world || !state.world.npcs) return;
    const actor = state.participants[actorAccountId];
    if (!actor || actor.body?.deceased) return;
    const myNodeId = getPlayerNodeId(state.world.campaignMap, actor);

    const res = healFollowerNpc({
      actor,
      npcs: state.world.npcs,
      npcId,
      playerNodeId: myNodeId,
    });
    if (!res.ok) {
      get().pushToast({
        variant: 'warning',
        title: 'Cannot treat NPC',
        description: res.error || 'Requires bandage.',
      });
      return;
    }

    const nextWorld: WorldConfig = {
      ...state.world,
      npcs: revealNpcNameForActor(res.npcs, npcId, actor.accountId).npcs,
    };
    set((s) => ({
      world: nextWorld,
      participants: { ...s.participants, [res.actor.accountId]: res.actor },
    }));
    persistCurrentRoom();
    broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    broadcast({ type: 'PROFILE_UPDATE', profile: res.actor });

    commitEntryAsHost({
      id: createId(),
      seq: get().lastSeq + 1,
      kind: 'system',
      authorPeerId: actor.peerId || 'host',
      authorAccountId: actor.accountId,
      authorName: actor.name,
      content: `${actor.name}: ${res.summary}`,
      timestamp: Date.now(),
    });
  };

  let lastSpatialBroadcastAt = 0;

  const executeApprovedTimeSkip = (minutes: number, reason: string) => {
    const state = get();
    if (!state.world) return;
    const clampedMins = Math.max(5, Math.min(720, Math.round(minutes)));
    // Route Rest 1h & End Turn through the unified simulation tick so Bleeding, Metabolism, Tiredness & Vitals Stamina ALL advance together!
    const sim = advanceSimulationTime({
      world: state.world,
      participants: state.participants,
      minutes: clampedMins,
    });
    const nextClock = sim.world.clock!;
    const nextWeather = sim.world.weather!;
    const isSleepSkip = /^sleep/i.test(reason);
    const hrs = clampedMins / 60;
    const staminaGain = isSleepSkip
      ? 100
      : Math.max(12, Math.round(hrs * 24 + (clampedMins <= 20 ? 18 : 0)));
    const nextParticipants: Record<string, CharacterProfile> = {};
    for (const [id, p] of Object.entries(sim.participants)) {
      const capState = getActorStaminaState(p);
      const starvingHalve = (p.needs?.hunger ?? 0) >= 85 ? 0.5 : 1;
      const effectiveGain = Math.round(staminaGain * starvingHalve);
      const nextEnergy = Math.min(capState.effectiveCap, p.energy + effectiveGain);
      const nextExertion = Math.max(
        0,
        Math.min(100, Math.round(100 - (nextEnergy / Math.max(1, capState.max)) * 100))
      );
      if (isSleepSkip && p.needs) {
        const pNodeId = p.currentNodeId || sim.world.campaignMap?.activeNodeId;
        const pNode = sim.world.campaignMap?.nodes.find((n) => n.id === pNodeId);
        const effShelter = resolvePlayerEffectiveShelter(sim.world, p, pNode);
        const sleepRes = evaluateSleepEligibility({
          ambientTempC: nextWeather.ambientTempC,
          shelter: effShelter.shelter,
          heatSource: effShelter.heatSource,
          hasSafehouse: Boolean(pNode?.base),
          gear: p.gear,
          wetness: p.needs.wetness ?? 0,
          sleepComfortRangeC: sim.world.schema?.geography?.sleepComfortRangeC,
        });
        const sleepMult = sleepRes.allowed ? sleepRes.qualityMult : 0.25;
        const nextFatigue = Math.max(0, Math.round(p.needs.fatigue - 16 * hrs * sleepMult));
        nextParticipants[id] = {
          ...p,
          energy: nextEnergy,
          needs: { ...p.needs, fatigue: nextFatigue, exertion: nextExertion },
        };
      } else {
        nextParticipants[id] = {
          ...p,
          energy: nextEnergy,
          ...(p.needs ? { needs: { ...p.needs, exertion: nextExertion } } : {}),
        };
      }
    }
    // Decay room noise slightly on each world turn / rest AND step Host-authoritative Entity AI!
    let autoCombatNodeId: string | null = null;
    const nextMap = state.world.campaignMap
      ? {
          ...state.world.campaignMap,
          nodes: state.world.campaignMap.nodes.map((n) => {
            let nextEntityGridPos = n.entityGridPos;
            const roomPlayers = Object.values(nextParticipants).filter(
              (p) => !p.body?.deceased && (p.currentNodeId || state.world!.campaignMap!.activeNodeId) === n.id
            );
            if (state.world!.gameMode === 'adventure' && roomPlayers.length > 0) {
              const layout = generateInteriorLayout(n, state.world!);
              const targetPlayer = roomPlayers[0];
              const pPos =
                targetPlayer.spatialPos?.nodeId === n.id
                  ? { x: targetPlayer.spatialPos.x, y: targetPlayer.spatialPos.y }
                  : { x: layout.spawnX, y: layout.spawnY };
              const dl = getDaylightPhase(nextClock);
              const lt = hasActiveLightInRoom(nextParticipants, n, dl, {
                moonlightFactor: nextWeather.moonlightFactor,
                darknessMode: state.world!.schema?.darknessMode,
              });
              const aiRes = stepRoomEntitiesAi({
                layout,
                entities: layout.entities,
                currentPositions: n.entityGridPos ?? {},
                playerPos: pPos,
                playerSneaking: false,
                isDarkUnlit: lt.isDark && !lt.hasLight && !lt.moonlightLit,
                lastNoisePos: (n.noiseLevel ?? 0) >= 25 ? pPos : null,
                tickSeed: nextClock.totalMinutes,
              });
              nextEntityGridPos = aiRes.nextPositions;
              // If any hostile reached adjacent to a player in this room, queue unified Combat!
              for (const ent of layout.entities) {
                if (ent.kind !== 'enemy') continue;
                const ep = aiRes.nextPositions[ent.id] ?? { x: ent.x, y: ent.y };
                if (Math.abs(ep.x - pPos.x) + Math.abs(ep.y - pPos.y) <= 1) {
                  autoCombatNodeId = n.id;
                  break;
                }
              }
            }
            return {
              ...n,
              noiseLevel: Math.max(0, (n.noiseLevel ?? 0) - 10),
              entityGridPos: nextEntityGridPos,
            };
          }),
        }
      : undefined;
    const npcTick = tickNpcLifecycle(state.world.npcs, clampedMins, nextClock.hour);
    let nextWorld: WorldConfig = {
      ...state.world,
      clock: nextClock,
      weather: nextWeather,
      npcs: npcTick.npcs,
      campaignMap: nextMap,
      pendingTimeSkip: null,
    };
    if (autoCombatNodeId && !nextWorld.combat?.active) {
      const entered = enterCombat(nextWorld, autoCombatNodeId);
      if (entered.entered) {
        nextWorld = entered.world;
        get().pushToast({
          title: 'Hostile Contact — Combat Started!',
          description: 'An enemy closed in on your position!',
          variant: 'warning',
        });
      }
    }
    set({ world: nextWorld, participants: nextParticipants });
    if (state.role === 'host') {
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      for (const p of Object.values(nextParticipants)) {
        broadcast({ type: 'PROFILE_UPDATE', profile: p });
      }
      persistCurrentRoom();
    }
    get().pushToast({
      title: `Passed ${clampedMins >= 60 ? `${(clampedMins / 60).toFixed(clampedMins % 60 === 0 ? 0 : 1)}h` : `${clampedMins}m`} (${reason})`,
      description: `+${staminaGain} Stamina`,
      variant: 'success',
    });
  };

  const applyHostTimeSkipVote = (
    voterId: string,
    skipId: string,
    action: 'ready' | 'cancel' | 'force'
  ) => {
    const state = get();
    const pending = state.world?.pendingTimeSkip;
    if (!state.world || !pending || pending.id !== skipId) return;
    if (action === 'cancel') {
      const nextWorld: WorldConfig = { ...state.world, pendingTimeSkip: null };
      set({ world: nextWorld });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      persistCurrentRoom();
      get().pushToast({ title: 'Party rest/wait cancelled.', variant: 'info' });
      return;
    }
    if (action === 'force') {
      executeApprovedTimeSkip(pending.minutes, pending.reason);
      return;
    }
    const nextReady = Array.from(new Set([...pending.readyAccountIds, voterId]));
    const onlineIds = state.onlineAccountIds.filter(
      (id) => Boolean(state.participants[id]) && !state.participants[id]?.isSleeping
    );
    const allReady = onlineIds.length === 0 || onlineIds.every((id) => nextReady.includes(id));
    if (allReady) {
      executeApprovedTimeSkip(pending.minutes, pending.reason);
    } else {
      const nextWorld: WorldConfig = {
        ...state.world,
        pendingTimeSkip: {
          ...pending,
          readyAccountIds: nextReady,
        },
      };
      set({ world: nextWorld });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    }
  };

  const maybeAutoTriggerFreeformGm = () => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;
    if (state.aiStatus.state === 'queued' || state.aiStatus.state === 'generating') return;

    const mode = state.world.triggerMode;
    if (mode === 'manual') return;

    if (mode === 'every_turn') {
      void get().triggerGm('respond');
      return;
    }

    if (mode === 'all_acted') {
      const tracker = computeFreeformTurnTracker(
        state.entries,
        state.participants,
        state.onlineAccountIds
      );
      if (tracker.totalPlayers >= 1 && tracker.waitingNames.length === 0) {
        void get().triggerGm('respond');
      }
    }
  };

  const processSubmissionAsHost = (params: {
    accountId: string;
    peerId: string;
    kind: SubmitEntryKind;
    content: string;
    forceRoll?: boolean;
    diceId?: DicePresetId;
    diceCount?: number;
    calledNumber?: number;
    sweetSpot?: DiceSweetSpot;
    throwVector?: DiceThrowVector;
    missConsequence?: MissConsequenceKind;
    semanticHarmHint?: 'none' | 'self' | 'pvp' | 'mutual';
    semanticActionIntent?: SemanticActionIntent;
    usedItemId?: string;
    usedAbilityId?: string;
    targetLabel?: string;
    targetAccountId?: string;
    isTimeout?: boolean;
    clientMsgId?: string;
    rejectPeerId?: string;
  }) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;

    const reject = (reason: string) => {
      if (params.rejectPeerId && params.clientMsgId) {
        broadcast(
          { type: 'ENTRY_REJECTED', clientMsgId: params.clientMsgId, reason },
          params.rejectPeerId
        );
      } else {
        get().pushToast({ variant: 'warning', title: 'Action blocked', description: reason });
      }
    };

    const isOoc = params.kind === 'ooc';
    const isPass = params.kind === 'pass';
    const rawClean = params.content.trim();
    const clean = isPass ? rawClean || 'Holds position and observes.' : rawClean;

    if (!clean) return;

    if (
      !isOoc &&
      !isPass &&
      state.world.maxTurnChars > 0 &&
      clean.length > state.world.maxTurnChars
    ) {
      reject(`Turn exceeds the ${state.world.maxTurnChars}-character limit (${clean.length} chars).`);
      return;
    }

    const sender = state.participants[params.accountId];
    const targetActor =
      params.targetAccountId && params.targetAccountId !== params.accountId
        ? state.participants[params.targetAccountId] ?? null
        : null;

    // Inspect owned gear/abilities & check for free-text phantom claims
    const inspection =
      !isOoc && !isPass && sender
        ? inspectActionCapabilities({
            content: clean,
            player: sender,
            world: state.world,
            usedItemId: params.usedItemId,
            usedAbilityId: params.usedAbilityId,
          })
        : {
            status: 'ok' as const,
            warning: null,
            linkedItem: null,
            linkedAbility: null,
            rollModifier: 0,
          };

    // Downed characters (0 HP) cannot attempt solo risky actions unless healing themselves, speaking, or passing
    const isDowned = Boolean(
      sender && (sender.hp <= 0 || sender.condition.toLowerCase() === 'downed')
    );
    const isSelfHeal =
      inspection.linkedItem?.effect === 'heal' || inspection.linkedAbility?.effect === 'heal';
    if (!isOoc && !isPass && params.kind === 'action' && isDowned && !isSelfHeal) {
      reject(
        'You are Downed (0 HP)! Use a healing item/skill on yourself, speak in dialogue, or Pass while a teammate stabilizes you.'
      );
      return;
    }

    const nextSeq = get().lastSeq + 1;
    const risk = assessActionRisk(params.kind, clean, { forceRoll: params.forceRoll });
    const diceId = params.diceId || state.world.dicePreset || '2d6';
    const spec = getDiceSpec(diceId, params.diceCount);
    const effectiveCall =
      typeof params.calledNumber === 'number' && Number.isFinite(params.calledNumber)
        ? Math.max(spec.min, Math.min(spec.max, Math.round(params.calledNumber)))
        : undefined;
    const needsRoll =
      !state.world.combat?.active &&
      !isOoc &&
      !isPass &&
      (risk.requiresRoll ||
        inspection.status === 'no_magic' ||
        inspection.status === 'unowned_improvised');

    const rollCategory = risk.category || inspection.linkedAbility?.category || 'Check';
    const rollSeed = generateRollSeed();
    const throwVector: DiceThrowVector = params.throwVector ?? {
      startX: 0.2,
      startY: 0.68,
      vx: 1.55,
      vy: -1.05,
      spin: 17,
    };
    const effectiveSweetSpot = params.sweetSpot ?? createSweetSpot(rollSeed);

    let roll: DiceRoll | undefined;
    if (needsRoll) {
      // Simulate the EXACT deterministic 3D physics from the player's throw vector + Host crypto seed!
      const phys = simulateDiceToRest({
        sides: spec.sides,
        diceCount: spec.count,
        seed: rollSeed,
        sweetSpot: effectiveSweetSpot,
        throwVector,
      });
      const ruleset = resolveWorldRuleset(state.world);
      const modifiers = computeCharacterRollModifiers({
        player: sender,
        ruleset,
        schema: state.world.schema,
        category: rollCategory,
        actionText: clean,
        linkedItem: inspection.linkedItem,
        linkedAbility: inspection.linkedAbility,
        precisionBonus: phys.precisionHit,
        capabilityPenalty: inspection.rollModifier < 0 ? inspection.rollModifier : 0,
      });
      // Balanced Follower Skill Assist (+1 strict cap for Lv2+ matching skill, or -1 flaw backfire)
      if (sender && state.world.npcs && state.world.npcs.length > 0) {
        const assist = computeFollowerSkillAssist({
          npcs: state.world.npcs,
          actor: sender,
          nodeId: getPlayerNodeId(state.world.campaignMap, sender),
          skillId: mapCategoryToSkill(rollCategory),
        });
        if (assist.modifier !== 0) {
          modifiers.push({
            label: assist.note || 'Follower Assist',
            value: assist.modifier,
          });
        }
      }
      roll = evaluateDiceOutcome({
        dice: phys.faces,
        diceId,
        sides: spec.sides,
        category: rollCategory,
        calledNumber: effectiveCall,
        modifiers,
        precisionBonus: phys.precisionHit,
      });
    }

    // Unified Natural-Language Intent Compiler (runs BEFORE narration so typed actions
    // like "I give Bob my apple", "I bandage Bob's hand", "I eat rations", "I wear fur jacket",
    // "I craft a splint", "I inspect the desk" mutate canonical engine state atomically!)
    const compiledIntent =
      !isOoc && !isPass && sender
        ? compileAndExecuteTextIntents({
            text: clean,
            kind: params.kind,
            actor: sender,
            participants: state.participants,
            world: state.world,
            targetAccountId: params.targetAccountId,
            semanticHarmHint: params.semanticHarmHint,
            semanticActionIntent: params.semanticActionIntent,
          })
        : null;

    const effectiveActorForTurn = compiledIntent ? compiledIntent.actor : sender;
    let effectiveWorldForTurn = compiledIntent ? compiledIntent.world : state.world;
    const effectiveTargetForTurn =
      targetActor && compiledIntent?.updatedPeers[targetActor.accountId]
        ? compiledIntent.updatedPeers[targetActor.accountId]
        : targetActor;

    // Deterministic Pre-LLM Social Feelings Reaction when speaking to OR physically acting upon an NPC
    const socialDeltas: MechanicalDelta[] = [];
    let targetedFriendlyNpc = false;
    // Auto-bind active Dialogue NPC target when acting inside an open NPC conversation
    let resolvedTargetLabel = params.targetLabel;
    if (!resolvedTargetLabel && !params.targetAccountId && state.activeThreadId) {
      const thread = (effectiveWorldForTurn.activeThreads ?? []).find(
        (t) => t.id === state.activeThreadId
      );
      const npcKey = thread?.participantIds.find((k) => k.startsWith('npc:'));
      if (npcKey) {
        const npcIdFromThread = npcKey.slice(4);
        const npcFromThread = (effectiveWorldForTurn.npcs ?? []).find(
          (n) => n.id === npcIdFromThread && n.alive
        );
        if (npcFromThread) {
          resolvedTargetLabel = npcFromThread.name;
        }
      }
    }

    if (
      !isOoc &&
      !isPass &&
      (params.kind === 'dialogue' || params.kind === 'action') &&
      resolvedTargetLabel &&
      !params.targetAccountId &&
      effectiveActorForTurn &&
      effectiveWorldForTurn.npcs &&
      effectiveWorldForTurn.npcs.length > 0
    ) {
      const socialRes = applyNpcSocialReaction({
        npcs: effectiveWorldForTurn.npcs,
        targetNameOrId: resolvedTargetLabel,
        actor: effectiveActorForTurn,
        text: clean,
        clockTotalMinutes: effectiveWorldForTurn.clock?.totalMinutes ?? 0,
        contentTone: effectiveWorldForTurn.schema?.contentTone,
      });
      if (socialRes.matchedNpc && socialRes.sentiment) {
        const isPhysicalAssault =
          params.kind !== 'dialogue' &&
          (socialRes.sentiment.category === 'threat' ||
            roll?.category === 'Combat' ||
            /\b(punch|hit|strike|attack|kick|stab|shoot|slash|kill|choke|assault|shove)\b/i.test(
              clean
            ));

        let nextNpcs = socialRes.npcs;
        let matchedNpcNow = socialRes.matchedNpc;
        if (isPhysicalAssault && matchedNpcNow.alive) {
          // Unified NPC Hostility -> Combat pipeline: physical assault turns NPC immediately hostile & combat-eligible!
          const curTrust = matchedNpcNow.trust ?? 0;
          const nextTrust = Math.min(curTrust - 35, -45);
          matchedNpcNow = {
            ...matchedNpcNow,
            stance: 'hostile',
            trust: nextTrust,
            followingAccountId: null,
          };
          nextNpcs = nextNpcs.map((n) => (n.id === matchedNpcNow.id ? matchedNpcNow : n));

          const activeNodeIdForHostile =
            effectiveActorForTurn.currentNodeId || effectiveWorldForTurn.campaignMap?.activeNodeId;
          if (effectiveWorldForTurn.campaignMap && activeNodeIdForHostile) {
            const hostileEnemyId = `npc-hostile-${matchedNpcNow.id}`;
            const displayHostileName = getNpcDisplayNameForActor(
              matchedNpcNow,
              effectiveActorForTurn.accountId
            );
            effectiveWorldForTurn = {
              ...effectiveWorldForTurn,
              campaignMap: {
                ...effectiveWorldForTurn.campaignMap,
                nodes: effectiveWorldForTurn.campaignMap.nodes.map((n) => {
                  if (n.id !== activeNodeIdForHostile) return n;
                  const existingEnemies = n.enemies ?? [];
                  if (existingEnemies.some((e) => e.id === hostileEnemyId && !e.defeated)) return n;
                  return {
                    ...n,
                    enemies: [
                      ...existingEnemies.filter((e) => e.id !== hostileEnemyId),
                      {
                        id: hostileEnemyId,
                        name: displayHostileName,
                        threatLevel: 2,
                        vitality: 4,
                        maxVitality: 4,
                        defeated: false,
                      },
                    ],
                  };
                }),
              },
            };
          }
        }

        targetedFriendlyNpc = matchedNpcNow.stance !== 'hostile';
        effectiveWorldForTurn = { ...effectiveWorldForTurn, npcs: nextNpcs };
        const npcShownName = getNpcDisplayNameForActor(
          matchedNpcNow,
          effectiveActorForTurn.accountId
        );
        if (socialRes.nameRevealed) {
          socialDeltas.push({
            actorAccountId: effectiveActorForTurn.accountId,
            actorName: matchedNpcNow.name,
            summary: `Introduced themselves as ${matchedNpcNow.name} (${matchedNpcNow.role}).`,
          });
        }
        if (isPhysicalAssault) {
          socialDeltas.push({
            actorAccountId: effectiveActorForTurn.accountId,
            actorName: npcShownName,
            summary: `TURNED HOSTILE against ${effectiveActorForTurn.name}! Draws weapon and enters combat.`,
          });
        } else if (socialRes.sentiment.category !== 'neutral') {
          const dStr =
            socialRes.sentiment.trustDelta >= 0
              ? `+${socialRes.sentiment.trustDelta}`
              : `${socialRes.sentiment.trustDelta}`;
          socialDeltas.push({
            actorAccountId: effectiveActorForTurn.accountId,
            actorName: npcShownName,
            summary: `${socialRes.sentiment.mood.toUpperCase()} toward ${effectiveActorForTurn.name} (Trust ${dStr} → ${matchedNpcNow.stance}) — ${socialRes.sentiment.reactionDirective}`,
          });
        }
      }
    }

    // Deterministic Engine-First Consequence Resolution (HP, Energy, Conditions, Items, Clocks)
    const consequence =
      !isOoc && effectiveActorForTurn
        ? resolveTurnConsequences({
            actor: effectiveActorForTurn,
            targetActor: effectiveTargetForTurn,
            world: effectiveWorldForTurn,
            actionContent: clean,
            roll,
            missConsequence: params.missConsequence,
            inspection,
            isPass,
            isDialogue: params.kind === 'dialogue',
            blockObjectiveProgress:
              Boolean(compiledIntent?.blockObjectiveProgress) ||
              (targetedFriendlyNpc && !roll && !compiledIntent?.mutated),
            alreadyConsumedItemId: compiledIntent?.consumedItemId,
          })
        : null;

    const combinedDeltas: MechanicalDelta[] = [
      ...socialDeltas,
      ...(compiledIntent?.deltas ?? []),
      ...(consequence?.deltas ?? []),
    ];

    const entry: StoryEntry = {
      id: createId(),
      seq: nextSeq,
      kind: params.kind,
      authorPeerId: params.peerId,
      authorAccountId: params.accountId,
      authorHandle: sender?.handle,
      authorName: sender?.name || 'Adventurer',
      content: clean,
      timestamp: Date.now(),
      roundNumber:
        false && !isOoc
          ? state.roundState.roundNumber
          : undefined,
      roll,
      ...(inspection.linkedItem
        ? { usedItemId: inspection.linkedItem.id, usedItemName: inspection.linkedItem.name }
        : {}),
      ...(inspection.linkedAbility
        ? {
            usedAbilityId: inspection.linkedAbility.id,
            usedAbilityName: inspection.linkedAbility.name,
          }
        : {}),
      ...(params.targetLabel ? { targetLabel: params.targetLabel } : {}),
      ...(params.targetAccountId ? { targetAccountId: params.targetAccountId } : {}),
      ...(combinedDeltas.length > 0 ? { deltas: combinedDeltas } : {}),
    };

    const applyConsequencesAndCommit = () => {
      if (!get().roomId) return;

      if (compiledIntent && compiledIntent.warnings.length > 0) {
        for (const w of compiledIntent.warnings.slice(0, 2)) {
          get().pushToast({
            variant: 'warning',
            title: 'Action Constraint',
            description: w,
            durationMs: 4200,
          });
        }
      }

      if (consequence && get().world) {
        const curWorld =
          compiledIntent?.mutated || effectiveWorldForTurn !== state.world
            ? effectiveWorldForTurn
            : get().world!;
        const actTime = parseActionDurationMinutes(clean, params.kind, curWorld.clock);
        const totalMinutesSpent = Math.max(actTime.minutes, compiledIntent?.extraMinutes ?? 0);
        const { clock: nextClock, weather: nextWeather } = advanceWorldClock(
          curWorld.clock,
          curWorld.weather,
          totalMinutesSpent,
          Math.random,
          curWorld.schema,
          deriveWeatherSeed(curWorld)
        );

        // Apply grounded 17-part wound when a risky roll deals physical damage
        let simActor = consequence.updatedActor;
        if (roll && roll.band === 'miss' && consequence.deltas.some((d) => (d.hpDelta ?? 0) < 0)) {
          const hitPart = selectContextualBodyPart(clean);
          const prot = getPartClothingProtection(simActor.gear, hitPart);
          const woundType = /glass|shatter|shard|window|bottle|scavenge|rummage/i.test(clean)
            ? 'embedded'
            : /shoot|gun|bullet|rifle|shot/i.test(clean)
              ? 'projectile'
              : /fire|burn|flame|steam|electric|arc/i.test(clean)
                ? 'burn'
                : /fall|climb|leap|jump|crush|collapse/i.test(clean)
                  ? 'fracture'
                  : /bite|fang|claw|hound|beast/i.test(clean)
                    ? 'bite'
                    : 'laceration';
          const protScale = curWorld.schema?.odds?.clothingProtectionScale ?? 1.0;
          const customLabel = resolveAfflictionDisplayName(woundType, curWorld.schema);
          const inflicted = inflictWound({
            body: ensureBodyState(simActor.body),
            partId: hitPart,
            baseType: woundType,
            severity: roll.total <= 4 ? 3 : 2,
            cause: clean.slice(0, 80),
            displayName: customLabel,
            clothingProtection: Math.round(prot.protection * protScale),
            clothingItemName: prot.item?.name,
            vitalityLevel: getActorBasePrimitives(simActor).vitality,
            currentMinute: nextClock.totalMinutes,
          });
          const nextGear =
            inflicted.absorbedByClothing && prot.item
              ? damageClothingOnPart(simActor.gear, prot.item.id, 18)
              : simActor.gear;
          simActor = {
            ...simActor,
            body: inflicted.body,
            hp: Math.round(inflicted.body.overallHealth),
            maxHp: 100,
            gear: nextGear,
            inventory: nextGear.map((g) => g.name),
          };
          get().pushToast({
            variant: inflicted.wound ? 'error' : 'info',
            title: inflicted.wound ? `Wound: ${inflicted.wound.displayName}` : 'Clothing Absorbed Hit',
            description: inflicted.summary,
            durationMs: 4600,
          });
        }

        // Learn-by-doing Skill XP + Stamina spend on active rolled turns
        if (roll && !isPass) {
          const staminaCost = curWorld.combat?.active ? 16 : 10;
          simActor = spendActorStamina(simActor, staminaCost).actor;
          const skillId = mapCategoryToSkill(roll.category);
          const xpGain = roll.band === 'crit' ? 28 : roll.band === 'hit' ? 18 : roll.band === 'mixed' ? 14 : 8;
          const xpRes = awardSkillXp(
            ensureCharacterSkills(simActor.skills, simActor.occupation),
            skillId,
            xpGain
          );
          simActor = { ...simActor, skills: xpRes.skills };
          if (xpRes.leveledUp) {
            get().pushToast({
              variant: 'success',
              title: `${simActor.name} · ${SKILL_CATALOG[skillId].label} Lv ${xpRes.newLevel}!`,
              description: 'Practical experience improved your skill proficiency.',
              durationMs: 4200,
            });
          }
          // Also award learn-by-doing XP to any matching scenario-authored custom skill
          const matchedCustom = matchCustomSkillForAction(clean, roll.category, curWorld.schema);
          if (matchedCustom) {
            const cXp = awardCustomSkillXp(simActor.customSkills, matchedCustom.id, xpGain);
            simActor = { ...simActor, customSkills: cXp.customSkills };
            if (cXp.leveledUp) {
              get().pushToast({
                variant: 'success',
                title: `${simActor.name} · ${matchedCustom.label} Lv ${cXp.newLevel}!`,
                description: 'Scenario skill leveled up from field practice.',
                durationMs: 4200,
              });
            }
          }
        }

        // Advance biological needs, local/core temperature, custom meters, and declarative WorldRuleBlocks
        const mapBeforeTick = consequence.updatedMap ?? curWorld.campaignMap;
        const activeNode = getPlayerNode(mapBeforeTick, simActor) ?? getActiveMapNode(mapBeforeTick);
        const isIndoor = activeNode
          ? activeNode.indoor ??
            (activeNode.kind !== 'start' ||
              /indoor|room|pharmacy|cellar|shelter|lighthouse|vault|bay/i.test(activeNode.title))
          : true;
        const hasHeat = activeNode?.heatSource ?? activeNode?.kind === 'camp';
        const lightInfo = hasActiveLightInRoom(
          get().participants,
          activeNode,
          getDaylightPhase(nextClock)
        );
        const roomStandingCount = Object.values(get().participants).filter(
          (p) => !p.body?.deceased && getPlayerNodeId(mapBeforeTick, p) === activeNode?.id
        ).length;

        const ticked = tickCharacterSimulation({
          profile: simActor,
          minutes: totalMinutesSpent,
          thermal: {
            ambientTempC: nextWeather.ambientTempC,
            weather: nextWeather.kind,
            wind: nextWeather.wind,
            indoor: isIndoor,
            shelter: activeNode?.shelter,
            roofIntact: activeNode?.roofIntact,
            heatSource: hasHeat,
            activity: actTime.activity,
          },
          schema: curWorld.schema,
          room: activeNode,
          clock: curWorld.clock,
          weather: nextWeather,
          aloneInRoom: roomStandingCount <= 1,
          isDarkRoom: lightInfo.isDark && !lightInfo.hasLight,
        });
        simActor = ticked.profile;
        for (const ev of ticked.events.slice(0, 3)) {
          get().pushToast({
            variant: /DECEASED|TERMINAL|Interrupted/i.test(ev) ? 'error' : /dirty/i.test(ev) ? 'warning' : 'info',
            title: simActor.name,
            description: ev,
            durationMs: 4200,
          });
        }

        let finalWeather = nextWeather;
        if (ticked.weatherShiftTo && curWorld.schema) {
          finalWeather =
            shiftWeatherToCustomId(nextWeather, nextClock, curWorld.schema, ticked.weatherShiftTo) ??
            nextWeather;
        }

        let updatedMap = consequence.updatedMap ?? curWorld.campaignMap;
        if (updatedMap) {
          if (ticked.spawnedEnemies.length > 0 && activeNode) {
            updatedMap = applyRuleSpawnedEnemies(updatedMap, activeNode.id, ticked.spawnedEnemies);
          }
          const deathCheck = handleCharacterDeathIfNeeded(
            consequence.updatedActor,
            simActor,
            updatedMap,
            nextClock.totalMinutes
          );
          simActor = deathCheck.actor;
          updatedMap = deathCheck.map;
        }

        // Unified Master Simulation Tick for turn resolution (clock, weather, graph regen, NPC schedules, bills, pursuit & world cues)
        const turnSim = advanceSimulationTime({
          world: {
            ...curWorld,
            scene: consequence.updatedScene,
            ...(updatedMap ? { campaignMap: updatedMap } : {}),
          },
          participants: { ...get().participants, [simActor.accountId]: simActor },
          minutes: totalMinutesSpent,
        });
        simActor = turnSim.participants[simActor.accountId] ?? simActor;
        for (const t of turnSim.toasts) {
          get().pushToast(t);
        }

        let nextWorld: WorldConfig = {
          ...turnSim.world,
          ...(ticked.weatherShiftTo ? { weather: finalWeather } : {}),
        };

        // JRPG Tactical Combat Pipeline: auto-enter combat when engaging room hostiles, or resolve active battle turn
        // Pure 'dialogue' (Say) turns NEVER auto-strike or kill enemies without an explicit combat action!
        if (!isPass && params.kind !== 'dialogue' && activeNode) {
          const roomHasEnemies = getActiveRoomEnemies(nextWorld, activeNode.id).length > 0;
          const isCombatTrigger =
            roomHasEnemies &&
            (nextWorld.combat?.active ||
              roll?.category === 'Combat' ||
              /\b(attack|strike|slash|shoot|fight|charge|ambush|tactical|stagger)\b/i.test(clean));

          if (isCombatTrigger) {
            if (!nextWorld.combat?.active) {
              const entered = enterCombat(nextWorld, activeNode.id);
              nextWorld = entered.world;
              if (entered.entered) {
                playSoundEffect('combat_start', get().soundEnabled);
                queueBackgroundEnemySpriteAsHost(nextWorld, activeNode.id);
              }
            }
            if (nextWorld.combat?.active) {
              const coop = computeCoopRoomBonus(get().participants, activeNode.id, nextWorld.npcs);
              const actionKind = inferCombatActionKind(
                clean,
                inspection.linkedItem?.effect === 'heal'
              );
              const propMatch = clean.match(/^@prop:([^\s]+)/i);
              const propId = propMatch?.[1];
              const stuntText = clean.replace(/^@stunt\s*/i, '').trim();
              const activeCombatEnemies = getActiveRoomEnemies(nextWorld, nextWorld.combat.nodeId);
              const stuntPlan =
                actionKind === 'stunt'
                  ? buildDeterministicStuntPlan(stuntText || clean, nextWorld.combat, simActor, activeCombatEnemies)
                  : null;
              const checkSkill =
                actionKind === 'parley'
                  ? 'persuasion'
                  : actionKind === 'flee'
                    ? 'stealth'
                    : actionKind === 'prop'
                      ? 'perception'
                      : actionKind === 'stunt' && stuntPlan
                        ? stuntPlan.skill
                        : 'combat';
              const targetLead = activeCombatEnemies[0];
              const targetVulnerable = Boolean(
                targetLead?.stance === 'staggered' ||
                  targetLead?.statuses?.some((st) => st === 'staggered' || st === 'blinded' || st === 'exposed' || st === 'pinned')
              );
              const extraCheckMods = [
                ...(inspection.linkedItem?.bonus ? [{ label: inspection.linkedItem.name, delta: inspection.linkedItem.bonus * 7 }] : []),
                ...(coop.bonus > 0 ? [{ label: 'Co-op Synergy', delta: coop.bonus * 8 }] : []),
                ...(targetVulnerable && actionKind === 'strike' ? [{ label: 'Follow-Up Combo', delta: 18 }] : []),
                ...(/target:\s*head/i.test(clean) ? [{ label: 'Head Precision', delta: -12 }] : []),
              ];
              const rpgCheck = resolveSkillCheck({
                actor: simActor,
                skillId: checkSkill,
                difficulty: stuntPlan?.difficulty ?? (actionKind === 'parley' ? 'normal' : 'normal'),
                schema: nextWorld.schema,
                isDarkNoLight: !nextWorld.combat.isOverworld && activeNode.lightLevel === 'dark',
                extraMods: extraCheckMods,
              });
              const combatRoll = skillCheckToRollResult(rpgCheck, checkSkill);
              entry.roll = combatRoll;
              const xpOut = awardSkillXp(
                ensureCharacterSkills(simActor.skills, simActor.occupation),
                checkSkill,
                rpgCheck.xpGained
              );
              simActor = { ...simActor, skills: xpOut.skills };
              const combatRes = resolveCombatTurn({
                world: nextWorld,
                actor: simActor,
                actionKind,
                roll: combatRoll,
                coopBonus: coop.bonus,
                weaponBonus: inspection.linkedItem?.bonus ?? 0,
                itemName: inspection.linkedItem?.name,
                usedAbility: inspection.linkedAbility,
                actionText: stuntText || clean,
                propId,
                stuntPlan,
              });
              nextWorld = combatRes.world;
              simActor = combatRes.actor;
              // Tier-2 Async Agentic Enemy Tactician: adapts next intent + emits live in-character bark!
              if (nextWorld.combat?.active) {
                const tactRoomId = get().roomId;
                const tactWorld = nextWorld;
                const tactCombat = nextWorld.combat;
                const tactActor = simActor;
                const tactEnemies = getActiveRoomEnemies(tactWorld, tactCombat.nodeId);
                void runAgenticEnemyTactician({
                  world: tactWorld,
                  combat: tactCombat,
                  actor: tactActor,
                  enemies: tactEnemies,
                  settings: get().llmSettings,
                }).then((directive) => {
                  if (!directive) return;
                  const live = get();
                  if (live.roomId !== tactRoomId || !live.world?.combat?.active) return;
                  const patched = applyEnemyTacticianDirective(live.world, directive);
                  set({ world: patched });
                  persistCurrentRoom();
                  broadcast({ type: 'WORLD_UPDATE', world: patched });
                });
              }
              // Sync defeated hostile NPCs back to `world.npcs` so killed NPCs are truly dead & removed from the room
              const defeatedNpcIds = new Set(
                (nextWorld.campaignMap?.nodes ?? [])
                  .flatMap((n) => n.enemies ?? [])
                  .filter((e) => e.defeated && e.id.startsWith('npc-hostile-'))
                  .map((e) => e.id.slice('npc-hostile-'.length))
              );
              if (defeatedNpcIds.size > 0 && nextWorld.npcs) {
                nextWorld = {
                  ...nextWorld,
                  npcs: nextWorld.npcs.map((n) =>
                    defeatedNpcIds.has(n.id) ? { ...n, alive: false, followingAccountId: null } : n
                  ),
                };
              }
              if (combatRes.flagsAdded && combatRes.flagsAdded.length > 0) {
                const flagSet = new Set(nextWorld.worldFlags ?? []);
                for (const fl of combatRes.flagsAdded) flagSet.add(fl);
                nextWorld = { ...nextWorld, worldFlags: Array.from(flagSet) };
              }
              if (nextWorld.schema && nextWorld.schema.rules.length > 0) {
                const triggerToRun = combatRes.inflictedWoundType ? 'on_wound_inflicted' : 'on_combat_round';
                const ruleRes = evaluateWorldRules({
                  trigger: triggerToRun,
                  actor: simActor,
                  schema: nextWorld.schema,
                  room: activeNode,
                  clock: nextWorld.clock,
                  weather: nextWorld.weather,
                  aloneInRoom: coop.allyNames.length === 0,
                  isDarkRoom: activeNode.lightLevel === 'dark',
                  minutesElapsed: 5,
                  worldFlags: nextWorld.worldFlags,
                  inCombat: Boolean(nextWorld.combat?.active),
                  woundArchetype: combatRes.inflictedWoundType,
                });
                simActor = ruleRes.actor;
                if (ruleRes.flagsAdded || ruleRes.flagsRemoved) {
                  const flagSet = new Set(nextWorld.worldFlags ?? []);
                  for (const fl of ruleRes.flagsAdded ?? []) flagSet.add(fl);
                  for (const fl of ruleRes.flagsRemoved ?? []) flagSet.delete(fl);
                  nextWorld = { ...nextWorld, worldFlags: Array.from(flagSet) };
                }
                if (ruleRes.goalActions && ruleRes.goalActions.length > 0 && nextWorld.goals) {
                  const gRes = applyRuleGoalActions(nextWorld.goals, ruleRes.goalActions);
                  nextWorld = { ...nextWorld, goals: gRes.goals };
                  for (const gt of gRes.toasts) {
                    get().pushToast({
                      variant: gt.variant,
                      title: gt.title,
                      description: gt.description,
                      durationMs: 4800,
                    });
                  }
                }
                for (const t of ruleRes.toasts ?? []) {
                  get().pushToast({
                    variant: t.tone,
                    title: 'World Law Triggered',
                    description: t.text,
                    durationMs: 4400,
                  });
                }
                if (ruleRes.events.length > 0) {
                  entry.deltas = [
                    ...(entry.deltas ?? []),
                    {
                      actorAccountId: simActor.accountId,
                      actorName: simActor.name,
                      summary: ruleRes.events.join(' | '),
                    },
                  ];
                }
              }
              playSoundEffect(combatRes.sfxKind, get().soundEnabled);
              entry.deltas = [...(entry.deltas ?? []), combatRes.delta];
              if (combatRes.victory) {
                get().pushToast({
                  variant: 'success',
                  title: 'Battle Victory!',
                  description: combatRes.delta.summary,
                  durationMs: 4600,
                });
              } else if (combatRes.fled) {
                get().pushToast({
                  variant: 'info',
                  title: 'Disengaged from Combat',
                  description: combatRes.delta.summary,
                  durationMs: 3800,
                });
              }
            }
          }
        }
        // Non-combat wound trigger (self-harm / trap / PvP wounds must also fire scenario on_wound_inflicted rules!)
        const prevOpenWounds = sender?.body?.openWoundCount ?? 0;
        const nowOpenWounds = simActor.body?.openWoundCount ?? 0;
        if (
          !isPass &&
          nowOpenWounds > prevOpenWounds &&
          !nextWorld.combat?.active &&
          nextWorld.schema &&
          nextWorld.schema.rules.length > 0
        ) {
          const ruleRes = evaluateWorldRules({
            trigger: 'on_wound_inflicted',
            actor: simActor,
            schema: nextWorld.schema,
            room: activeNode,
            clock: nextWorld.clock,
            weather: nextWorld.weather,
            aloneInRoom: activeNode
              ? computeCoopRoomBonus(get().participants, activeNode.id, nextWorld.npcs).allyNames.length === 0
              : true,
            isDarkRoom: activeNode?.lightLevel === 'dark',
            minutesElapsed: 5,
            worldFlags: nextWorld.worldFlags,
            inCombat: false,
            woundArchetype: 'laceration',
          });
          simActor = ruleRes.actor;
          if (ruleRes.flagsAdded || ruleRes.flagsRemoved) {
            const flagSet = new Set(nextWorld.worldFlags ?? []);
            for (const fl of ruleRes.flagsAdded ?? []) flagSet.add(fl);
            for (const fl of ruleRes.flagsRemoved ?? []) flagSet.delete(fl);
            nextWorld = { ...nextWorld, worldFlags: Array.from(flagSet) };
          }
          for (const t of ruleRes.toasts ?? []) {
            get().pushToast({
              variant: t.tone,
              title: 'World Law Triggered',
              description: t.text,
              durationMs: 4400,
            });
          }
          if (ruleRes.events.length > 0) {
            entry.deltas = [
              ...(entry.deltas ?? []),
              {
                actorAccountId: simActor.accountId,
                actorName: simActor.name,
                summary: ruleRes.events.join(' | '),
              },
            ];
          }
        }

        // World Event Director: grounded, shelter-aware stat micro-events (skip dialogue/pass/self-care/sleep turns!)
        if (!isPass && params.kind !== 'dialogue' && !compiledIntent?.skipMicroEvent && activeNode) {
          const micro = evaluateWorldMicroEvent({
            world: nextWorld,
            actor: simActor,
            node: activeNode,
            rollBand: roll?.band,
            turnsInRoom: nextWorld.scene?.turnsInRoom ?? 0,
          });
          if (micro.triggered) {
            simActor = micro.actor;
            if (micro.delta) {
              entry.deltas = [...(entry.deltas ?? []), micro.delta];
            }
            if (micro.toast) {
              get().pushToast(micro.toast);
            }
          }
        }

        // Centralized World Transition Toast Hooks (Weather shift, Daylight/New Day, Encounter, Module thresholds)
        for (const t of collectWorldTransitionToasts({
          prevWorld: curWorld,
          nextWorld,
          prevActor: consequence.updatedActor,
          nextActor: simActor,
        })) {
          get().pushToast(t);
        }

        const mergedPeerUpdates: Record<string, CharacterProfile> = {
          ...(compiledIntent?.updatedPeers ?? {}),
          ...(consequence.updatedTargetActor
            ? { [consequence.updatedTargetActor.accountId]: consequence.updatedTargetActor }
            : {}),
        };
        set((s) => ({
          world: nextWorld,
          participants: {
            ...s.participants,
            ...mergedPeerUpdates,
            [simActor.accountId]: simActor,
          },
        }));
        broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
        broadcast({ type: 'PROFILE_UPDATE', profile: simActor });
        for (const updatedPeer of Object.values(mergedPeerUpdates)) {
          if (updatedPeer.accountId !== simActor.accountId) {
            broadcast({ type: 'PROFILE_UPDATE', profile: updatedPeer });
          }
        }
      }

      if (!isOoc && false) {
        const fresh = get();
        const { roundState, pausedForAfk } = advanceTurnQueue(
          fresh.roundState,
          params.accountId,
          fresh.onlineAccountIds,
          fresh.world!.turnTimerSec,
          Date.now(),
          { isTimeout: params.isTimeout }
        );

        // If every player timed out with zero real actions, pause cleanly without spamming AFK passes or firing the GM
        if (pausedForAfk) {
          setAndBroadcastRoundState(roundState);
          get().pushToast({
            variant: 'info',
            title: `Round ${roundState.roundNumber} paused (AFK)`,
            description: 'Turn timer paused until a player submits an action.',
          });
          return;
        }

        commitEntryAsHost(entry);
        setAndBroadcastRoundState(roundState);
        // Immediate per-turn GM spotlight (P1 -> GM -> P2 -> GM): every real player beat
        // gets an immediate room-locked GM narration; AFK timeouts advance cleanly without GM spam.
        if (!params.isTimeout) {
          void get().triggerGm('respond');
        }
        return;
      }

      commitEntryAsHost(entry);

      if (isOoc) return;
      maybeAutoTriggerFreeformGm();
    };

    // If this turn involves a dice roll, broadcast the physics throw to ALL players first
    // so everyone watches the exact same seeded dice roll settle before the GM starts narrating!
    if (roll) {
      const event: DiceBroadcastEvent = {
        rollId: createId(),
        actorAccountId: params.accountId,
        actorName: sender?.name || 'Adventurer',
        actorColor: sender?.color || PLAYER_COLORS[0],
        actorAvatarUrl: sender?.avatarDataUrl,
        actionContent: clean,
        category: rollCategory,
        diceId,
        diceCount: spec.count,
        calledNumber: effectiveCall,
        seed: rollSeed,
        sweetSpot: effectiveSweetSpot,
        throwVector,
        roll,
        createdAt: Date.now(),
      };
      set({ activeDiceEvent: event, pendingLocalRoll: null });
      broadcast({ type: 'DICE_BROADCAST', event });
      if (typeof window !== 'undefined') {
        window.setTimeout(applyConsequencesAndCommit, 2200);
      } else {
        applyConsequencesAndCommit();
      }
      return;
    }

    applyConsequencesAndCommit();
  };

  const finalizeAiOutputAsHost = (params: {
    jobId?: string;
    mode: 'respond' | 'continue' | 'digest';
    rawText: string;
    reasoning?: string;
    model: string;
    runnerAccountId?: string;
    skipValidation?: boolean;
  }) => {
    const fresh = get();
    if (!fresh.roomId || !fresh.world) return;

    const startedAt = roomRuntime.activeLlmAttempt?.startedAt ?? Date.now();
    const durationMs = Math.max(1, Date.now() - startedAt);
    const runnerCap = params.runnerAccountId ? fresh.peerCapabilities[params.runnerAccountId] : undefined;
    const runnerName =
      (params.runnerAccountId && fresh.participants[params.runnerAccountId]?.name) ||
      fresh.aiStatus.runnerName ||
      'Host';
    const activeProvider = runnerCap?.llmProvider || fresh.aiStatus.provider || fresh.llmSettings.provider;

    if (params.mode === 'digest') {
      if (params.runnerAccountId) {
        recordPeerJobOutcome(params.runnerAccountId, 'llm', true);
      }
      clearPendingJob(fresh.roomId, 'llm');
      roomRuntime.activeLlmAttempt = null;
      roomRuntime.remoteLlmPeerId = null;

      const cleanedDigest = params.rawText.trim();
      const normalizedBullets = cleanedDigest.startsWith('-')
        ? cleanedDigest
        : `- ${cleanedDigest}`;
      get().updateWorld({ memoryNotes: normalizedBullets });
      updateAndBroadcastAiStatus(IDLE_AI);
      get().pushToast({
        variant: 'success',
        title: 'Story Memory updated',
        description: 'Compressed earlier rounds into pinned lorebook bullets.',
      });
      return;
    }

    const participantNames = Object.values(fresh.participants).map((p) => p.name);
    const extractedThink = extractReasoningAndContent(params.rawText, params.reasoning || '');
    const combinedReasoning = extractedThink.reasoning || params.reasoning || undefined;
    const validation = validateGmOutput({
      rawText: params.rawText,
      participantNames,
      fallbackContext: {
        location: fresh.world.location,
        sceneThreat: fresh.world.sceneThreat,
      },
      minWords: params.mode === 'continue' ? 6 : 18,
    });

    if (!params.skipValidation && !validation.valid) {
      if (params.jobId) {
        patchLlmExchange(params.jobId, {
          model: params.model,
          rawResponse: params.rawText,
          ...(combinedReasoning ? { reasoning: combinedReasoning } : {}),
          durationMs,
          parsedResult: {
            valid: false,
            validationReason: validation.reason,
          },
        });
      }
      const badModel = params.model.trim();
      const isHordeWorker =
        activeProvider === 'horde' &&
        badModel &&
        badModel !== 'AI Horde' &&
        !badModel.includes('(Recovered)');

      if (isHordeWorker) {
        roomRuntime.excludedHordeModels.add(badModel);
        if (roomRuntime.stickyHordeModel === badModel) {
          roomRuntime.stickyHordeModel = null;
        }
      }

      if (roomRuntime.activeLlmAttempt && roomRuntime.activeLlmAttempt.validationRetries < 1) {
        roomRuntime.activeLlmAttempt.validationRetries += 1;
        const selfAccountId = getActiveAccount(fresh)?.id || fresh.selfPeerId;
        const nextAcct =
          roomRuntime.activeLlmAttempt.remainingCandidateAccountIds.shift() ||
          params.runnerAccountId ||
          selfAccountId;
        get().pushToast({
          variant: 'warning',
          title: 'Filtered broken GM output',
          description: `${validation.reason || 'Incoherent output'} Retrying with another worker...`,
        });
        void launchLlmOnCandidateAsHost(nextAcct);
        return;
      }

      if (params.runnerAccountId) {
        recordPeerJobOutcome(params.runnerAccountId, 'llm', false);
      }
      clearPendingJob(fresh.roomId, 'llm');
      roomRuntime.activeLlmAttempt = null;
      roomRuntime.remoteLlmPeerId = null;
      updateAndBroadcastAiStatus({
        state: 'error',
        error: `Blocked incoherent output from ${params.model || 'worker'} (${
          validation.reason || 'invalid reply'
        }). Click Retry to try another model.`,
      });
      return;
    }

    // 0ms Pre-Commit Consistency Guard (catches indoor rain, phantom weapons, phantom ailments, failed Crits BEFORE commit!)
    if (!params.skipValidation && validation.valid && validation.parsed.content) {
      let lastGmIdxPre = -1;
      for (let i = fresh.entries.length - 1; i >= 0; i -= 1) {
        if (fresh.entries[i].kind === 'gm') {
          lastGmIdxPre = i;
          break;
        }
      }
      const preDeltas = fresh.entries.slice(lastGmIdxPre + 1).flatMap((e) => e.deltas ?? []);
      const fastAudit = auditNarrationConsistencyFast({
        world: fresh.world,
        participants: Object.values(fresh.participants),
        recentDeltas: preDeltas,
        gmProse: validation.parsed.content,
      });
      if (
        fastAudit.hasDrift &&
        roomRuntime.activeLlmAttempt &&
        roomRuntime.activeLlmAttempt.validationRetries < 1
      ) {
        roomRuntime.activeLlmAttempt.validationRetries += 1;
        roomRuntime.activeLlmAttempt.correctionNote = fastAudit.correctionNote;
        const selfAccountId = getActiveAccount(fresh)?.id || fresh.selfPeerId;
        const nextAcct =
          roomRuntime.activeLlmAttempt.remainingCandidateAccountIds.shift() ||
          params.runnerAccountId ||
          selfAccountId;
        get().pushToast({
          variant: 'warning',
          title: 'Caught GM Consistency Drift',
          description: `${fastAudit.reasons[0]} Auto-retrying with grounded correction...`,
        });
        void launchLlmOnCandidateAsHost(nextAcct);
        return;
      }
    }

    // Lock sticky Horde model on first valid response so voice/coherence stay consistent across rounds
    if (
      activeProvider === 'horde' &&
      params.model &&
      params.model !== 'AI Horde' &&
      !params.model.includes('(Recovered)') &&
      (fresh.llmSettings.hordeFastMode || !isSmallOrDebugHordeModel(params.model))
    ) {
      roomRuntime.stickyHordeModel = params.model;
    }

    if (params.runnerAccountId) {
      recordPeerJobOutcome(params.runnerAccountId, 'llm', true);
    }
    clearPendingJob(fresh.roomId, 'llm');

    const telemetry: GenerationTelemetry = {
      kind: 'llm',
      runnerAccountId: params.runnerAccountId,
      runnerName,
      provider: activeProvider,
      model: params.model,
      durationMs,
      estimatedTokens: fresh.lastRagMeta?.estimatedTokens,
      recalledCount: fresh.lastRagMeta?.recalledCount,
      timestamp: Date.now(),
    };
    set({ lastLlmTelemetry: telemetry, interruptedLlm: null });
    broadcastComputeStateAsHost();

    roomRuntime.activeLlmAttempt = null;
    roomRuntime.remoteLlmPeerId = null;

    const rawParsed = validation.parsed.content
      ? validation.parsed
      : parseGmResponseWithChoices(params.rawText, participantNames, {
          location: fresh.world.location,
          sceneThreat: fresh.world.sceneThreat,
        });

    // Apply optional dynamic DIRECTOR: / SCENE_UPDATE: block from GM + increment turnsInRoom pacing tracker
    const sceneEvo = extractGmSceneUpdate(rawParsed.content);
    let activeWorld = fresh.world;
    const currentNodeBefore = getActiveMapNode(activeWorld.campaignMap);

    if (activeWorld.scene) {
      const nextTurnsInRoom = (activeWorld.scene.turnsInRoom ?? 0) + 1;
      const lastHumanEntry = [...fresh.entries]
        .reverse()
        .find((e) => e.kind === 'action' || e.kind === 'dialogue' || e.kind === 'pass');
      const lastActionWasSelfHarm = Boolean(
        lastHumanEntry?.kind === 'action' &&
          detectDeliberateHarmIntent({ text: lastHumanEntry.content }).kind !== 'none'
      );
      const objGain = lastActionWasSelfHarm ? 0 : (sceneEvo.progressDelta ?? 0);
      const allowDirectorClear = !lastActionWasSelfHarm && Boolean(sceneEvo.roomCleared);
      const nextObjProgress = allowDirectorClear
        ? activeWorld.scene.objectiveMax
        : Math.min(activeWorld.scene.objectiveMax, activeWorld.scene.objectiveProgress + objGain);

      let nextMap = activeWorld.campaignMap;
      let justClearedByDirector = false;
      if (
        nextMap &&
        currentNodeBefore &&
        !currentNodeBefore.cleared &&
        (allowDirectorClear || (!lastActionWasSelfHarm && nextObjProgress >= activeWorld.scene.objectiveMax))
      ) {
        nextMap = markActiveNodeCleared(nextMap);
        justClearedByDirector = true;
      }

      const nextScene = {
        ...activeWorld.scene,
        turnsInRoom: nextTurnsInRoom,
        objectiveProgress: nextObjProgress,
        ...(sceneEvo.phase ? { phase: sceneEvo.phase } : {}),
        ...(sceneEvo.phaseNote !== undefined
          ? { phaseNote: sceneEvo.phaseNote }
          : sceneEvo.phase === 'standard'
            ? { phaseNote: null }
            : {}),
        ...(sceneEvo.objectiveLabel ? { objectiveLabel: sceneEvo.objectiveLabel } : {}),
        ...(sceneEvo.threatLabel ? { threatLabel: sceneEvo.threatLabel } : {}),
        ...(sceneEvo.entities ? { entities: sceneEvo.entities } : {}),
        pendingTransition: false,
      };

      let updatedNpcs = activeWorld.npcs;
      if (sceneEvo.npcUpdates && sceneEvo.npcUpdates.length > 0) {
        for (const u of sceneEvo.npcUpdates) {
          updatedNpcs = upsertCampaignNpc(updatedNpcs, u, currentNodeBefore?.id);
        }
      }
      if (sceneEvo.npcTrustUpdates && sceneEvo.npcTrustUpdates.length > 0) {
        for (const tu of sceneEvo.npcTrustUpdates) {
          updatedNpcs = adjustNpcTrustByName(
            updatedNpcs,
            tu.name,
            tu.delta,
            tu.note,
            currentNodeBefore?.id
          );
        }
      }
      if (sceneEvo.npcIntroduced && sceneEvo.npcIntroduced.length > 0 && updatedNpcs) {
        const roomAccIds = Object.values(get().participants)
          .filter(
            (p) =>
              !currentNodeBefore?.id ||
              (p.currentNodeId || activeWorld.campaignMap?.activeNodeId) === currentNodeBefore.id
          )
          .map((p) => p.accountId);
        for (const introName of sceneEvo.npcIntroduced) {
          for (const accId of roomAccIds) {
            updatedNpcs = revealNpcNameForActor(updatedNpcs, introName, accId).npcs;
          }
        }
      }
      if (sceneEvo.npcSecretsRevealed && sceneEvo.npcSecretsRevealed.length > 0 && updatedNpcs) {
        const roomAccIds = Object.values(get().participants)
          .filter(
            (p) =>
              !currentNodeBefore?.id ||
              (p.currentNodeId || activeWorld.campaignMap?.activeNodeId) === currentNodeBefore.id
          )
          .map((p) => p.accountId);
        for (const secName of sceneEvo.npcSecretsRevealed) {
          for (const accId of roomAccIds) {
            updatedNpcs = revealNpcSecretsForActor(updatedNpcs, secName, accId).npcs;
          }
        }
      }

      // Record rolling NPC memory when a player spoke directly to an NPC before this reply
      const recentEntriesBeforeGm = get().entries.slice(-4);
      const lastDirectTalk = [...recentEntriesBeforeGm]
        .reverse()
        .find((e) => e.kind === 'dialogue' && e.targetLabel && !e.targetAccountId);
      if (lastDirectTalk?.targetLabel && updatedNpcs) {
        const snippet = lastDirectTalk.content.replace(/\s+/g, ' ').trim().slice(0, 42);
        updatedNpcs = recordNpcMemory(
          updatedNpcs,
          lastDirectTalk.targetLabel,
          `${lastDirectTalk.authorName} said: "${snippet}"`
        );
      }

      // Apply clamped LLM TIME_MINS & WEATHER adjustments via unified advanceSimulationTime
      let activeWorldDraft: WorldConfig = {
        ...activeWorld,
        // Never allow LLM DIRECTOR: LOCATION: to silently teleport/desync away from an active CampaignMap node!
        ...(!activeWorld.campaignMap && sceneEvo.location ? { location: sceneEvo.location } : {}),
        ...(sceneEvo.threatLabel ? { sceneThreat: sceneEvo.threatLabel } : {}),
        scene: nextScene,
        ...(nextMap ? { campaignMap: nextMap } : {}),
        ...(updatedNpcs ? { npcs: updatedNpcs } : {}),
        // Clear pendingWorldCues that were just narrated; any fresh cues from TIME_MINS below will be appended cleanly
        pendingWorldCues: [],
      };

      if (sceneEvo.timeMinutes && sceneEvo.timeMinutes >= 2) {
        // Prevent LLM from accidentally jumping 2+ hours on short non-sleep/non-travel beats!
        const lastActionText = lastHumanEntry?.content || '';
        const isExplicitLongAct = /\b(sleep|nap|rest|hours?|travel|hike|march|camp|wait|craft|repair|build)\b/i.test(
          lastActionText
        );
        const maxGmTimeJump = isExplicitLongAct ? 180 : 20;
        const simAdv = advanceSimulationTime({
          world: activeWorldDraft,
          participants: get().participants,
          minutes: Math.min(sceneEvo.timeMinutes, maxGmTimeJump),
        });
        activeWorldDraft = simAdv.world;
        if (simAdv.participants !== get().participants) {
          set({ participants: simAdv.participants });
        }
        for (const t of simAdv.toasts) {
          get().pushToast(t);
        }
      }

      if (sceneEvo.weatherId && activeWorldDraft.schema && activeWorldDraft.weather && activeWorldDraft.clock) {
        const shifted = shiftWeatherToCustomId(
          activeWorldDraft.weather,
          activeWorldDraft.clock,
          activeWorldDraft.schema,
          sceneEvo.weatherId
        );
        if (shifted) {
          activeWorldDraft = { ...activeWorldDraft, weather: shifted };
          get().pushToast({
            variant: 'info',
            title: `Weather Shifted: ${shifted.customLabel || shifted.kind}`,
            description: `${Math.round(shifted.ambientTempC)}°C outdoors`,
            durationMs: 3600,
          });
        }
      }

      // Merge GM-created emergent goals (GOAL_ADD, capped at 6 active GM goals) & milestone flags (GOAL_FLAG)
      let mergedFlags = [...(activeWorldDraft.worldFlags ?? [])];
      if (sceneEvo.goalFlags && sceneEvo.goalFlags.length > 0) {
        for (const f of sceneEvo.goalFlags) {
          if (!mergedFlags.includes(f)) mergedFlags.push(f);
        }
      }
      let mergedGoals = [...(activeWorldDraft.goals ?? activeWorldDraft.schema?.goals ?? [])];
      if (sceneEvo.goalAdds && sceneEvo.goalAdds.length > 0) {
        const activeGmCount = mergedGoals.filter((g) => g.source === 'gm' && g.status === 'active').length;
        let addedNow = 0;
        for (const g of sceneEvo.goalAdds) {
          if (activeGmCount + addedNow >= 6) break;
          if (mergedGoals.some((x) => x.title.toLowerCase() === g.title.toLowerCase())) continue;
          mergedGoals.push(g);
          addedNow += 1;
          get().pushToast({
            variant: 'info',
            title: `New Goal: ${g.title}`,
            description: g.description,
            durationMs: 4200,
          });
        }
      }

      activeWorld = {
        ...activeWorldDraft,
        ...(mergedFlags.length > 0 ? { worldFlags: mergedFlags } : {}),
        ...(mergedGoals.length > 0 ? { goals: mergedGoals } : {}),
      };

      // Deterministically evaluate all active/locked goals against live world, clock, NPC & inventory state
      if (mergedGoals.length > 0) {
        const curParticipantsList = Object.values(get().participants);
        const goalEval = evaluateWorldGoals({
          goals: mergedGoals,
          world: activeWorld,
          participants: curParticipantsList,
          clock: activeWorld.clock,
        });
        if (goalEval.addedFlags.length > 0) {
          for (const f of goalEval.addedFlags) {
            if (!mergedFlags.includes(f)) mergedFlags.push(f);
          }
        }
        activeWorld = {
          ...activeWorld,
          goals: goalEval.goals,
          ...(mergedFlags.length > 0 ? { worldFlags: mergedFlags } : {}),
          ...(goalEval.triggeredCampaignVictory && activeWorld.campaignMap
            ? { campaignMap: { ...activeWorld.campaignMap, completed: true } }
            : {}),
        };
        for (const t of goalEval.toasts) {
          get().pushToast({ variant: t.variant, title: t.title, description: t.description, durationMs: 4800 });
        }
        if (goalEval.rewardMoneyDelta !== 0 || goalEval.rewardFateTokensDelta !== 0) {
          const curP = { ...get().participants };
          for (const [pid, p] of Object.entries(curP)) {
            curP[pid] = {
              ...p,
              wallet: Math.max(0, (p.wallet ?? 0) + goalEval.rewardMoneyDelta),
              fateTokens: Math.min(8, (p.fateTokens ?? 3) + goalEval.rewardFateTokensDelta),
            };
          }
          set({ participants: curP });
        }
      }

      set({ world: activeWorld });
      broadcast({ type: 'WORLD_UPDATE', world: activeWorld });

      // Apply Engine-Law-clamped LLM METER: mutations onto matching characters
      if (sceneEvo.meterChanges && sceneEvo.meterChanges.length > 0 && activeWorld.schema) {
        const curState = get();
        const patchedParticipants = { ...curState.participants };
        const changedIds = new Set<string>();
        for (const mc of sceneEvo.meterChanges) {
          const target = Object.values(patchedParticipants).find(
            (p) =>
              p.name.trim().toLowerCase() === mc.actorName.trim().toLowerCase() ||
              p.name.trim().toLowerCase().includes(mc.actorName.trim().toLowerCase())
          );
          if (!target) continue;
          const res = adjustCharacterMeter({
            meters: target.customMeters ?? {},
            schema: activeWorld.schema,
            meterId: mc.meterId,
            delta: mc.delta,
          });
          patchedParticipants[target.accountId] = {
            ...target,
            customMeters: res.meters,
          };
          changedIds.add(target.accountId);
          if (res.boundaryEvent) {
            get().pushToast({
              variant: res.boundaryEvent.behavior === 'terminal' ? 'error' : 'info',
              title: `${target.name} · ${res.boundaryEvent.meterLabel}`,
              description: res.boundaryEvent.message,
              durationMs: 4200,
            });
          }
        }
        if (changedIds.size > 0) {
          set({ participants: patchedParticipants });
          for (const id of changedIds) {
            broadcast({ type: 'PROFILE_UPDATE', profile: patchedParticipants[id] });
          }
        }
      }

      // Apply LLM-authored WOUND_DETAIL flavor onto matching active wounds (engine keeps severity/bleeding authority)
      if (sceneEvo.woundDetails && sceneEvo.woundDetails.length > 0) {
        const curState = get();
        const patchedParticipants = { ...curState.participants };
        const changedIds = new Set<string>();
        for (const wd of sceneEvo.woundDetails) {
          for (const acctId of curState.onlineAccountIds) {
            const p = patchedParticipants[acctId];
            if (!p?.body) continue;
            const part = p.body.parts[wd.partId];
            if (part && part.wounds.length > 0) {
              patchedParticipants[acctId] = {
                ...p,
                body: applyWoundFlavor(p.body, wd.partId, wd.displayName, wd.lodgedObject),
              };
              changedIds.add(acctId);
              break;
            }
          }
        }
        if (changedIds.size > 0) {
          set({ participants: patchedParticipants });
          for (const id of changedIds) {
            broadcast({ type: 'PROFILE_UPDATE', profile: patchedParticipants[id] });
          }
        }
      }

      // Apply Engine-Law-verified improvised CRAFT requests (only succeeds if ingredients truly exist in pack!)
      if (sceneEvo.craftRequests && sceneEvo.craftRequests.length > 0) {
        const curState = get();
        const actorId =
          curState.roundState.actedAccountIds[curState.roundState.actedAccountIds.length - 1] ||
          curState.onlineAccountIds[0];
        const crafter = actorId ? curState.participants[actorId] : undefined;
        if (crafter) {
          let gearNow = crafter.gear;
          const craftedNotes: string[] = [];
          for (const cr of sceneEvo.craftRequests) {
            const res = applyImprovisedCraft({
              gear: gearNow,
              outputName: cr.outputName,
              ingredientNames: cr.ingredientNames,
            });
            if (res.ok && res.craftedItem) {
              gearNow = res.gear;
              craftedNotes.push(res.summary);
            }
          }
          if (craftedNotes.length > 0) {
            const updatedCrafter: CharacterProfile = {
              ...crafter,
              gear: gearNow,
              inventory: gearNow.map((g) => g.name),
            };
            set((s) => ({
              participants: { ...s.participants, [crafter.accountId]: updatedCrafter },
            }));
            broadcast({ type: 'PROFILE_UPDATE', profile: updatedCrafter });
            get().pushToast({
              variant: 'success',
              title: `${crafter.name} · Improvised Craft`,
              description: craftedNotes.join(' · '),
              durationMs: 4200,
            });
          }
        }
      }

      if (justClearedByDirector && currentNodeBefore) {
        const isBoss = currentNodeBefore.kind === 'boss' || currentNodeBefore.nextNodeIds.length === 0;
        get().pushToast({
          variant: 'success',
          title: isBoss ? 'Campaign Complete!' : `Area Secured: ${currentNodeBefore.title}`,
          description: isBoss
            ? 'Final campaign goal achieved!'
            : 'Location secured — explore the Overworld or check your Goals tab.',
          durationMs: 4200,
        });
      }
    }

    const hasDirectorChange = Boolean(
      sceneEvo.phase ||
        sceneEvo.phaseNote ||
        sceneEvo.progressDelta ||
        sceneEvo.roomCleared ||
        sceneEvo.location ||
        sceneEvo.objectiveLabel ||
        sceneEvo.threatLabel ||
        sceneEvo.entities
    );

    // Apply Engine-Law-capped REWARD item from DIRECTOR: (if any, max 6 items per character)
    let directorRewardSummary: string | null = null;
    if (sceneEvo.rewardItem) {
      const converted = upgradeLegacyInventory([sceneEvo.rewardItem])[0];
      if (converted) {
        const latestState = get();
        const recipientId =
          latestState.roundState.actedAccountIds[latestState.roundState.actedAccountIds.length - 1] ||
          latestState.onlineAccountIds[0] ||
          Object.keys(latestState.participants)[0];
        const recipient = recipientId ? latestState.participants[recipientId] : undefined;
        const nonClothingCount = recipient
          ? recipient.gear.filter((g) => !(g.equipped && g.clothing)).length
          : 99;
        if (recipient && nonClothingCount < 8) {
          const updatedRecipient: CharacterProfile = {
            ...recipient,
            gear: [...recipient.gear, converted],
            inventory: [...recipient.gear.map((g) => g.name), converted.name],
          };
          set((s) => ({
            participants: {
              ...s.participants,
              [recipient.accountId]: updatedRecipient,
            },
          }));
          broadcast({ type: 'PROFILE_UPDATE', profile: updatedRecipient });
          directorRewardSummary = `${recipient.name} gained ${converted.name}`;
        }
      }
    }

    const liveParticipantsList = Object.values(get().participants);
    const activeNodeNow = getActiveMapNode(activeWorld.campaignMap);
    const useEngineChoices =
      Boolean(fresh.llmSettings.hordeFastMode) ||
      !rawParsed.hasModelChoices ||
      rawParsed.choices.filter((c) => !c.openEnded).length < 2;
    const finalChoices = useEngineChoices
      ? buildContextualChoices(activeWorld.scene, liveParticipantsList, {
          location: activeWorld.location,
          sceneThreat: activeWorld.sceneThreat,
          activeNode: activeNodeNow,
        })
      : sanitizeAndGroundChoices({
          rawChoices: rawParsed.choices,
          world: activeWorld,
          participants: liveParticipantsList,
          activeNode: activeNodeNow,
        });

    const rawCleanNarrative = sceneEvo.cleanedProse || rawParsed.content;
    let npcSpeechSplit = extractNpcRepliesFromGmText(rawCleanNarrative);
    // Auto-Bubble Recovery: if the LLM forgot [NPC_REPLY: Name] during a direct Say turn, extract the NPC's spoken quote cleanly!
    if (npcSpeechSplit.npcReplies.length === 0) {
      const latestPlayerTalk = [...get().entries.slice(-4)]
        .reverse()
        .find((e) => e.kind === 'dialogue' && e.targetLabel && !e.targetAccountId);
      if (latestPlayerTalk?.targetLabel) {
        const recovered = extractFallbackNpcSpeech(rawCleanNarrative, latestPlayerTalk.targetLabel);
        if (recovered) {
          npcSpeechSplit = {
            npcReplies: [{ npcName: latestPlayerTalk.targetLabel, text: recovered.npcLine }],
            cleanedNarrative: recovered.remainingProse,
          };
        }
      }
    }
    if (npcSpeechSplit.npcReplies.length > 0) {
      const latestPlayerTalkForThread = [...get().entries.slice(-6)]
        .reverse()
        .find((e) => e.kind === 'dialogue' && e.threadId);
      const replyThreadId = latestPlayerTalkForThread?.threadId ?? get().activeThreadId ?? undefined;
      const replyDay = fresh.world?.clock?.day ?? 1;
      for (const reply of npcSpeechSplit.npcReplies) {
        commitEntryAsHost({
          id: `npc-say-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          seq: get().lastSeq + 1,
          kind: 'dialogue',
          authorPeerId: 'npc',
          authorName: reply.npcName,
          content: reply.text,
          timestamp: Date.now(),
          roundNumber: fresh.roundState.roundNumber,
          dayNumber: replyDay,
          ...(replyThreadId ? { threadId: replyThreadId } : {}),
          cardMeta: {
            cardType: 'action_beat',
            actionCategory: 'social',
            emoji: '💬',
          },
        });
      }
    }
    // Never fall back to rawCleanNarrative when NPC speech was extracted (prevents raw [NPC_REPLY:] leak + duplication!)
    const cleanNarrative =
      npcSpeechSplit.npcReplies.length > 0
        ? npcSpeechSplit.cleanedNarrative
        : npcSpeechSplit.cleanedNarrative || rawCleanNarrative;

    // Non-blocking Post-Narration Drift & Beat Gatekeeper
    // Supports WebRTC peer offloading when a sharing peer runs Kev/Jev API or ready ONNX Decision!
    const decSettings = fresh.decisionSettings;
    if (decSettings.driftGateEnabled) {
      let lastGmIdx = -1;
      for (let i = fresh.entries.length - 1; i >= 0; i -= 1) {
        if (fresh.entries[i].kind === 'gm') {
          lastGmIdx = i;
          break;
        }
      }
      const recentDeltas = fresh.entries
        .slice(lastGmIdx + 1)
        .flatMap((e) => e.deltas ?? []);

      const selfAcctId = getActiveAccount(fresh)?.id || fresh.selfPeerId;
      const selfCap = fresh.peerCapabilities[selfAcctId];
      const selfDecisionScore =
        selfCap?.decisionProvider === 'systemone-api' && selfCap.decisionReady
          ? 60
          : selfCap?.decisionProvider === 'onnx' && selfCap.decisionReady
            ? 40
            : 0;

      // Find best eligible online sharing peer for Decision offloading (API keys never leave peer!)
      let remotePeer: PeerCapabilities | null = null;
      let bestRemoteScore = selfDecisionScore;
      for (const acctId of fresh.onlineAccountIds) {
        if (acctId === selfAcctId) continue;
        const cap = fresh.peerCapabilities[acctId];
        if (!cap || !cap.peerId || !cap.decisionReady) continue;
        if (!cap.shareCompute && !cap.volunteerServerManager) continue;
        const score =
          (cap.decisionProvider === 'systemone-api' ? 65 : 42) +
          (cap.volunteerServerManager ? 15 : 0) +
          (cap.hasWebGpu ? 5 : 0) -
          cap.recentFailures * 20;
        if (score > bestRemoteScore) {
          bestRemoteScore = score;
          remotePeer = cap;
        }
      }

      const runDecisionAudit = async () => {
        if (remotePeer) {
          const decJobId = createId();
          try {
            const remoteRes = await new Promise<{
              contradictsLedger: boolean;
              contradictionConfidence: number;
              nodeCleared: boolean;
              suggestedPhase?: SceneBeatPhase;
              source: DecisionProviderKind;
              model: string;
              latencyMs: number;
            }>((resolve, reject) => {
              const timer = window.setTimeout(() => {
                roomRuntime.pendingRemoteDecisionJobs.delete(decJobId);
                reject(new Error('Remote decision check timed out'));
              }, 8000);
              roomRuntime.pendingRemoteDecisionJobs.set(decJobId, { resolve, reject, timer });
              broadcast(
                {
                  type: 'DECISION_JOB_START',
                  jobId: decJobId,
                  world: activeWorld,
                  recentDeltas,
                  gmProse: cleanNarrative,
                  parsedPhase: sceneEvo.phase,
                },
                remotePeer!.peerId
              );
            });
            set((s) => {
              const prev = s.peerCapabilities[remotePeer!.accountId];
              if (!prev) return s;
              return {
                peerCapabilities: {
                  ...s.peerCapabilities,
                  [remotePeer!.accountId]: {
                    ...prev,
                    decisionJobs: (prev.decisionJobs ?? 0) + 1,
                    updatedAt: Date.now(),
                  },
                },
              };
            });
            broadcastComputeStateAsHost();
            return remoteRes;
          } catch {
            // Fall through seamlessly to local Decision Engine
          }
        }
        return judgePostNarration({
          world: activeWorld,
          recentDeltas,
          gmProse: cleanNarrative,
          parsedPhase: sceneEvo.phase,
          settings: decSettings,
        });
      };

      if (remotePeer || decSettings.provider !== 'heuristic') {
        void runDecisionAudit()
          .then((postCheck) => {
            const cur = get();
            if (!cur.roomId || !cur.world?.scene) return;
            let worldPatched = cur.world;
            let changed = false;

            if (!sceneEvo.phase && postCheck.suggestedPhase && postCheck.suggestedPhase !== 'standard') {
              worldPatched = {
                ...worldPatched,
                scene: {
                  ...worldPatched.scene!,
                  phase: postCheck.suggestedPhase,
                  phaseNote:
                    worldPatched.scene!.phaseNote ||
                    `Decision Engine shifted beat to ${postCheck.suggestedPhase.replace('_', ' ')}.`,
                },
              };
              changed = true;
            }

            const curNode = getActiveMapNode(worldPatched.campaignMap);
            const turnsHere = worldPatched.scene!.turnsInRoom ?? 0;
            if (
              postCheck.nodeCleared &&
              worldPatched.campaignMap &&
              curNode &&
              !curNode.cleared &&
              (turnsHere >= 1 ||
                worldPatched.scene!.objectiveProgress >=
                  Math.max(1, worldPatched.scene!.objectiveMax - 1))
            ) {
              worldPatched = {
                ...worldPatched,
                scene: {
                  ...worldPatched.scene!,
                  objectiveProgress: worldPatched.scene!.objectiveMax,
                },
                campaignMap: markActiveNodeCleared(worldPatched.campaignMap),
              };
              changed = true;
              get().pushToast({
                variant: 'success',
                title: `Area Secured: ${curNode.title}`,
                description: 'Location secured — explore the Overworld or check your Goals tab.',
                durationMs: 4200,
              });
            }

            if (changed) {
              set({ world: worldPatched });
              persistCurrentRoom();
              broadcast({ type: 'WORLD_UPDATE', world: worldPatched });
            }
            if (postCheck.contradictsLedger) {
              get().pushToast({
                variant: 'warning',
                title: 'Potential GM Drift Detected',
                description: `Decision Engine flagged a ledger contradiction (${Math.round(
                  postCheck.contradictionConfidence * 100
                )}%). Click Regenerate if the GM ignored your roll.`,
                durationMs: 5200,
              });
            }
          })
          .catch(() => {});
      }
    }

    if (params.jobId) {
      patchLlmExchange(params.jobId, {
        model: params.model,
        rawResponse: params.rawText,
        ...(combinedReasoning ? { reasoning: combinedReasoning } : {}),
        durationMs,
        parsedResult: {
          valid: true,
          prose: cleanNarrative,
          director:
            hasDirectorChange || sceneEvo.rewardItem
              ? {
                  phase: sceneEvo.phase,
                  phaseNote: sceneEvo.phaseNote,
                  rewardItem: sceneEvo.rewardItem,
                  location: sceneEvo.location,
                  objectiveLabel: sceneEvo.objectiveLabel,
                  threatLabel: sceneEvo.threatLabel,
                  entities: sceneEvo.entities?.map((e) => e.name),
                }
              : null,
          choices: finalChoices,
        },
      });
    }

    // Seamless in-place Continue GM: if continuing directly after a GM entry (e.g. cut-off sentence),
    // merge onto that existing GM card instead of creating a duplicate card or advancing the round!
    const latestNonOoc = [...fresh.entries].reverse().find((e) => e.kind !== 'ooc');
    const shouldMergeIntoLastGm =
      params.mode === 'continue' && Boolean(latestNonOoc && latestNonOoc.kind === 'gm');

    if (shouldMergeIntoLastGm && latestNonOoc) {
      const mergedContent = mergeContinuedProse(latestNonOoc.content, cleanNarrative);
      const editedAt = Date.now();
      const extraDelta: MechanicalDelta[] = directorRewardSummary
        ? [
            {
              actorName: 'Chronicle',
              summary: directorRewardSummary,
              itemGained: sceneEvo.rewardItem,
            },
          ]
        : [];
      set((s) => ({
        entries: s.entries.map((e) =>
          e.id === latestNonOoc.id
            ? {
                ...e,
                content: mergedContent,
                editedAt,
                model: params.model || e.model,
                choices: finalChoices,
                ...(extraDelta.length > 0
                  ? { deltas: [...(e.deltas ?? []), ...extraDelta] }
                  : {}),
              }
            : e
        ),
      }));
      persistCurrentRoom();
      broadcast({
        type: 'ENTRY_UPDATE',
        id: latestNonOoc.id,
        content: mergedContent,
        editedAt,
        choices: finalChoices,
        model: params.model,
      });
      if (extraDelta.length > 0) {
        notifyMechanicalDeltas({ ...latestNonOoc, deltas: extraDelta });
      }
      updateAndBroadcastAiStatus(IDLE_AI);
      return;
    }

    const nextSeq = fresh.lastSeq + 1;
    const gmEntry: StoryEntry = {
      id: createId(),
      seq: nextSeq,
      kind: 'gm',
      authorPeerId: 'gm',
      authorName: 'Game Master',
      content: cleanNarrative,
      timestamp: Date.now(),
      model: params.model,
      roundNumber:
        undefined,
      ...(directorRewardSummary
        ? {
            deltas: [
              {
                actorName: 'Chronicle',
                summary: directorRewardSummary,
                itemGained: sceneEvo.rewardItem,
              },
            ],
          }
        : {}),
      choices: finalChoices,
    };

    if (cleanNarrative.trim().length > 0) {
      commitEntryAsHost(gmEntry);
    }
    updateAndBroadcastAiStatus(IDLE_AI);

    // If another player finished their turn while this GM narration was running, immediately flush the queued GM response!
    if (pendingGmRespondAfterFinish) {
      pendingGmRespondAfterFinish = false;
      void get().triggerGm('respond');
      return;
    }
  };

  const finalizeImageOutputAsHost = (params: {
    targetEntryId?: string;
    imageDataUrl: string;
    imagePrompt: string;
    model: string;
    runnerAccountId?: string;
  }) => {
    const fresh = get();
    if (!fresh.roomId) return;

    const startedAt = roomRuntime.activeImageAttempt?.startedAt ?? Date.now();
    const durationMs = Math.max(1, Date.now() - startedAt);
    const runnerCap = params.runnerAccountId ? fresh.peerCapabilities[params.runnerAccountId] : undefined;
    const runnerName =
      (params.runnerAccountId && fresh.participants[params.runnerAccountId]?.name) ||
      fresh.imageStatus.runnerName ||
      'Host';

    if (params.runnerAccountId) {
      recordPeerJobOutcome(params.runnerAccountId, 'image', true);
    }
    clearPendingJob(fresh.roomId, 'image');

    const telemetry: GenerationTelemetry = {
      kind: 'image',
      runnerAccountId: params.runnerAccountId,
      runnerName,
      provider: runnerCap?.imageProvider || fresh.imageStatus.provider || 'horde',
      model: params.model,
      durationMs,
      timestamp: Date.now(),
    };
    set({ lastImageTelemetry: telemetry, interruptedImage: null });
    broadcastComputeStateAsHost();

    roomRuntime.activeImageAttempt = null;
    roomRuntime.remoteImagePeerId = null;

    if (params.targetEntryId?.startsWith('asset:enemy:')) {
      const [, , nodeId, enemyId] = params.targetEntryId.split(':');
      const curWorld = get().world;
      if (curWorld && curWorld.campaignMap && nodeId && enemyId) {
        let matchedInhId: string | undefined;
        const nextNodes = curWorld.campaignMap.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          return {
            ...n,
            enemies: (n.enemies ?? []).map((e) => {
              if (e.id !== enemyId) return e;
              matchedInhId = e.inhabitantId;
              return { ...e, spriteDataUrl: params.imageDataUrl };
            }),
          };
        });
        const nextSchema =
          curWorld.schema && matchedInhId
            ? {
                ...curWorld.schema,
                inhabitants: (curWorld.schema.inhabitants ?? []).map((inh) =>
                  inh.id === matchedInhId ? { ...inh, spriteDataUrl: params.imageDataUrl } : inh
                ),
              }
            : curWorld.schema;
        const updatedWorld: WorldConfig = {
          ...curWorld,
          ...(nextSchema ? { schema: nextSchema } : {}),
          campaignMap: { ...curWorld.campaignMap, nodes: nextNodes },
        };
        set({ world: updatedWorld });
        persistCurrentRoom();
        broadcast({ type: 'WORLD_UPDATE', world: updatedWorld });
      }
    } else if (params.targetEntryId?.startsWith('asset:avatar:')) {
      const targetAccountId = params.targetEntryId.slice('asset:avatar:'.length);
      const targetProfile = get().participants[targetAccountId];
      if (targetProfile) {
        const updatedProfile: CharacterProfile = {
          ...targetProfile,
          avatarDataUrl: params.imageDataUrl,
        };
        set((s) => ({
          participants: {
            ...s.participants,
            [targetAccountId]: updatedProfile,
          },
        }));
        persistCurrentRoom();
        broadcast({ type: 'PROFILE_UPDATE', profile: updatedProfile });
      }
    } else if (params.targetEntryId && fresh.entries.some((e) => e.id === params.targetEntryId)) {
      set((s) => ({
        entries: s.entries.map((e) =>
          e.id === params.targetEntryId
            ? {
                ...e,
                imageDataUrl: params.imageDataUrl,
                imagePrompt: params.imagePrompt,
                imageModel: params.model,
              }
            : e
        ),
      }));
      persistCurrentRoom();
      broadcast({
        type: 'ENTRY_IMAGE_UPDATE',
        id: params.targetEntryId,
        imageDataUrl: params.imageDataUrl,
        imagePrompt: params.imagePrompt,
        imageModel: params.model,
      });
    } else {
      const nextSeq = fresh.lastSeq + 1;
      const entry: StoryEntry = {
        id: createId(),
        seq: nextSeq,
        kind: 'system',
        authorPeerId: 'gm',
        authorName: 'Scene Illustration',
        content: params.imagePrompt,
        timestamp: Date.now(),
        model: params.model,
        imageDataUrl: params.imageDataUrl,
        imagePrompt: params.imagePrompt,
        imageModel: params.model,
        roundNumber:
          undefined,
      };
      commitEntryAsHost(entry);
    }

    // Bind generated artwork strictly onto the active FTL Campaign Map node so room backdrops stay room-scoped!
    const latestAfterImg = get();
    if (latestAfterImg.world?.campaignMap) {
      const updatedMap = attachImageToActiveNode(
        latestAfterImg.world.campaignMap,
        params.imageDataUrl
      );
      const nextWorld: WorldConfig = {
        ...latestAfterImg.world,
        campaignMap: updatedMap,
      };
      set({ world: nextWorld });
      persistCurrentRoom();
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    }

    updateAndBroadcastImageStatus(IDLE_IMAGE);
    playSoundEffect('image_ready', get().soundEnabled);
    get().pushToast({
      variant: 'success',
      title: 'Scene illustration ready',
      description: `Rendered via ${params.model} and synced to the party.`,
    });
  };

  /**
   * Runs semantic RAG retrieval on the strongest eligible online peer (Host or remote ONNX host),
   * falling back seamlessly to local retrieval if the remote peer times out.
   */
  const runRagRetrievalAsHost = async (
    world: WorldConfig,
    participants: Record<string, CharacterProfile>,
    entries: StoryEntry[]
  ): Promise<{
    memories: RecalledMemory[];
    recentWindowEntries: number;
  }> => {
    const state = get();
    const recentWindowEntries = state.ragSettings.recentWindowEntries || 10;
    const { archiveEntries, recentEntries } = splitRecentAndArchive(entries, recentWindowEntries);
    const participantList = Object.values(participants);

    if (archiveEntries.length === 0) {
      const meta: RagRecallMeta = {
        method:
          state.ragSettings.provider === 'onnx' && state.ragWorkerStatus.state === 'ready'
            ? 'onnx+bm25'
            : state.ragSettings.provider === 'openai-compat'
              ? 'openai+bm25'
              : 'bm25',
        model:
          state.ragSettings.provider === 'onnx'
            ? state.ragSettings.onnxModel
            : state.ragSettings.provider === 'openai-compat'
              ? state.ragSettings.openaiModel
              : 'BM25',
        runnerName: getActiveAccount(state)?.characterName || 'Host',
        recalledCount: 0,
        poolSize: 0,
        estimatedTokens: 0,
        recalledExcerpts: [],
        updatedAt: Date.now(),
      };
      set({ lastRagMeta: meta });
      return { memories: [], recentWindowEntries };
    }

    const queryText = buildRagQueryText(world, recentEntries, participantList);
    const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
    const candidates = selectComputeCandidates({
      role: 'rag',
      policy: state.computePolicy,
      capabilitiesMap: state.peerCapabilities,
      onlineAccountIds: state.onlineAccountIds,
      hostAccountId: selfAccountId,
      hostPeerId: state.selfPeerId,
    });

    const primary = candidates[0];
    const topK = state.ragSettings.topK || 3;

    // Try delegated remote RAG if a stronger PC is selected
    if (
      primary &&
      primary.peerId &&
      primary.peerId !== state.selfPeerId &&
      state.connectedPeerIds.includes(primary.peerId)
    ) {
      const ragJobId = createId();
      const { lightEntries, lightParticipants } = stripHeavyMedia(archiveEntries, participants);
      try {
        const remoteRes = await new Promise<{
          memories: RecalledMemory[];
          method: 'onnx+bm25' | 'openai+bm25' | 'bm25';
          model: string;
          poolSize: number;
        }>((resolve, reject) => {
          const timer = window.setTimeout(() => {
            roomRuntime.pendingRemoteRagJobs.delete(ragJobId);
            reject(new Error('Remote RAG timed out'));
          }, 12_000);
          roomRuntime.pendingRemoteRagJobs.set(ragJobId, { resolve, reject, timer });
          broadcast(
            {
              type: 'RAG_JOB_START',
              jobId: ragJobId,
              queryText,
              archiveEntries: lightEntries,
              participants: lightParticipants,
              topK,
            },
            primary.peerId
          );
        });

        recordPeerJobOutcome(primary.accountId, 'rag', true);
        const runnerName = state.participants[primary.accountId]?.name || 'Remote PC';
        set({
          lastRagMeta: {
            method: remoteRes.method,
            model: remoteRes.model,
            runnerName,
            recalledCount: remoteRes.memories.length,
            poolSize: remoteRes.poolSize,
            estimatedTokens: 0,
            recalledExcerpts: remoteRes.memories.map((m) => ({
              roundNumber: m.roundNumber,
              score: m.score,
              preview: m.preview,
            })),
            updatedAt: Date.now(),
          },
        });
        broadcastComputeStateAsHost();
        return { memories: remoteRes.memories, recentWindowEntries };
      } catch {
        recordPeerJobOutcome(primary.accountId, 'rag', false);
        // Fall through seamlessly to local RAG retrieval
      }
    }

    // Build entity/location boost terms (active room + present NPCs) so revisiting a room/NPC recalls its history
    const activeNode = getActiveMapNode(world.campaignMap);
    const activeRoomNpcs = (world.npcs ?? [])
      .filter((n) => n.alive && (!activeNode || (n.currentNodeId || n.homeNodeId) === activeNode.id))
      .map((n) => n.name);
    const boostTerms = [activeNode?.title || world.location, ...activeRoomNpcs].filter(Boolean);

    // Local retrieval (ONNX Web Worker / OpenAI-compat / BM25)
    const localRes = await retrieveRelevantMemories({
      queryText,
      archiveEntries,
      participants: participantList,
      settings: state.ragSettings,
      topK,
      boostTerms,
    });
    recordPeerJobOutcome(selfAccountId, 'rag', true);
    const hostName = state.participants[selfAccountId]?.name || 'Host';
    set({
      lastRagMeta: {
        method: localRes.method,
        model: localRes.model,
        runnerName: hostName,
        recalledCount: localRes.memories.length,
        poolSize: localRes.poolSize,
        estimatedTokens: 0,
        recalledExcerpts: localRes.memories.map((m) => ({
          roundNumber: m.roundNumber,
          score: m.score,
          preview: m.preview,
        })),
        updatedAt: Date.now(),
      },
    });
    broadcastComputeStateAsHost();
    return { memories: localRes.memories, recentWindowEntries };
  };

  const executeLocalLlmJob = async (params: {
    jobId: string;
    mode: 'respond' | 'continue' | 'digest';
    world: WorldConfig;
    participants: Record<string, CharacterProfile>;
    entries: StoryEntry[];
    roundState: RoundState;
    recalledMemories?: RecalledMemory[];
    recentWindowEntries?: number;
    replyToHostPeerId?: string;
    runnerAccountId?: string;
  }) => {
    if (roomRuntime.llmAbortController) {
      roomRuntime.llmAbortController.abort();
      roomRuntime.llmAbortController = null;
    }

    const abortController = new AbortController();
    roomRuntime.llmAbortController = abortController;
    roomRuntime.localLlmJobId = params.jobId;

    const settings = get().llmSettings;
    const compactMode =
      (settings.provider === 'horde' && Boolean(settings.hordeFastMode)) ||
      (settings.provider === 'onnx' && isSmallOrDebugHordeModel(settings.onnxModel));
    const modelLabelForBudget = (
      roomRuntime.stickyHordeModel ||
      settings.openaiModel ||
      settings.onnxModel ||
      ''
    ).toLowerCase();
    const isReasoningModel = /\b(r1|qwq|thinking|reasoner|o1|o3|deepseek-r)\b/i.test(
      modelLabelForBudget
    );
    const effectiveSettings: LlmSettings = compactMode
      ? {
          ...settings,
          maxLength: Math.max(512, Math.min(settings.maxLength, 512)),
        }
      : isReasoningModel || settings.maxContextLength >= 8192
        ? {
            ...settings,
            maxLength: Math.max(1536, settings.maxLength),
          }
        : {
            ...settings,
            maxLength: Math.max(640, Math.min(settings.maxLength, 768)),
          };

    const participantList = Object.values(params.participants);
    const runnerName =
      (params.runnerAccountId && params.participants[params.runnerAccountId]?.name) ||
      getActiveAccount(get())?.characterName ||
      'Host';

    let prompt: string;
    let messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
    let stopSequences: string[];
    let estimatedTokens = 0;
    let includedEntries = 0;
    let recalledCount = params.recalledMemories?.length ?? 0;

    if (params.mode === 'digest') {
      const digest = buildDigestPrompt(params.world, participantList, params.entries);
      prompt = digest.prompt;
      messages = digest.messages;
      stopSequences = ['\n###', '\nCHRONICLE:'];
      estimatedTokens = Math.ceil(prompt.length / 3.5);
    } else {
      const built = buildRpgPrompt({
        world: params.world,
        participants: participantList,
        entries: params.entries,
        roundState: params.roundState,
        recalledMemories: params.recalledMemories ?? [],
        recentWindowEntries: params.recentWindowEntries,
        compactMode,
        mode: params.mode,
        maxContextLength: effectiveSettings.maxContextLength,
        maxLength: effectiveSettings.maxLength,
        correctionNote: roomRuntime.activeLlmAttempt?.correctionNote,
      });
      prompt = built.prompt;
      messages = built.messages;
      stopSequences = built.stopSequences;
      estimatedTokens = built.estimatedTokens;
      includedEntries = built.includedEntries;
      recalledCount = built.recalledCount;

      if (!params.replyToHostPeerId) {
        set((s) => ({
          lastRagMeta: s.lastRagMeta
            ? { ...s.lastRagMeta, estimatedTokens: built.estimatedTokens }
            : null,
        }));
        broadcastComputeStateAsHost();
      }
    }

    const jobStartedAt = Date.now();
    // Record full sanitized prompt payload for the Debug Inspector (zero API keys)
    upsertLlmExchange({
      id: params.jobId,
      timestamp: jobStartedAt,
      mode: params.mode,
      provider: effectiveSettings.provider,
      model: roomRuntime.stickyHordeModel || getActiveModelLabel(effectiveSettings),
      runnerName,
      compactMode,
      estimatedTokens,
      includedEntries,
      recalledCount,
      requestPayload: {
        prompt,
        messages,
        stopSequences,
        params: {
          maxContextLength: effectiveSettings.maxContextLength,
          maxLength: effectiveSettings.maxLength,
          temperature: effectiveSettings.temperature,
          repPen: effectiveSettings.repPen,
          topP: effectiveSettings.topP,
          hordeFastMode: effectiveSettings.hordeFastMode,
          hordeModels: effectiveSettings.hordeModels,
          stickyModel: roomRuntime.stickyHordeModel,
          excludedModels: Array.from(roomRuntime.excludedHordeModels),
        },
      },
    });
    let lastRemoteStatusSentAt = 0;
    let lastRemoteState: AiJobStatus['state'] = 'idle';
    const reportStatus = (status: AiJobStatus) => {
      const enriched: AiJobStatus = {
        ...status,
        jobId: params.jobId,
        runnerName,
        runnerAccountId: params.runnerAccountId,
        provider: status.provider || settings.provider,
        startedAt: status.startedAt ?? jobStartedAt,
      };
      if (params.replyToHostPeerId) {
        set({ aiStatus: enriched });
        const now = Date.now();
        const stateChanged = enriched.state !== lastRemoteState;
        const isStreamingUpdate = enriched.state === 'generating' && Boolean(enriched.partialText);
        if (stateChanged || !isStreamingUpdate || now - lastRemoteStatusSentAt >= 320) {
          lastRemoteStatusSentAt = now;
          lastRemoteState = enriched.state;
          broadcast(
            { type: 'AI_JOB_STATUS', jobId: params.jobId, status: enriched },
            params.replyToHostPeerId
          );
        }
      } else {
        updateAndBroadcastAiStatus(enriched);
      }
    };

    try {
      const result = await generateGmResponse({
        prompt,
        messages,
        stopSequences,
        settings: effectiveSettings,
        preferredModel: roomRuntime.stickyHordeModel,
        excludedModels: Array.from(roomRuntime.excludedHordeModels),
        signal: abortController.signal,
        onStatus: reportStatus,
      });

      const fresh = get();
      if (!fresh.roomId || roomRuntime.localLlmJobId !== params.jobId) return;

      if (params.replyToHostPeerId) {
        patchLlmExchange(params.jobId, {
          model: result.model,
          rawResponse: result.text,
          ...(result.reasoning ? { reasoning: result.reasoning } : {}),
          durationMs: Date.now() - jobStartedAt,
        });
        broadcast(
          {
            type: 'AI_JOB_RESULT',
            jobId: params.jobId,
            mode: params.mode,
            text: result.text,
            model: result.model,
          },
          params.replyToHostPeerId
        );
      } else {
        finalizeAiOutputAsHost({
          jobId: params.jobId,
          mode: params.mode,
          rawText: result.text,
          reasoning: result.reasoning,
          model: result.model,
          runnerAccountId: params.runnerAccountId,
        });
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      patchLlmExchange(params.jobId, {
        durationMs: Date.now() - jobStartedAt,
        error: isAbort
          ? 'Cancelled'
          : err instanceof Error
            ? err.message
            : 'LLM generation failed.',
      });
      if (params.replyToHostPeerId) {
        broadcast(
          {
            type: 'AI_JOB_ERROR',
            jobId: params.jobId,
            error: isAbort
              ? 'Cancelled'
              : err instanceof Error
                ? err.message
                : 'LLM generation failed.',
            cancelled: isAbort,
          },
          params.replyToHostPeerId
        );
        if (isAbort) {
          set({ aiStatus: IDLE_AI });
        }
      } else if (isAbort) {
        const curStatus = get().aiStatus;
        const partial = curStatus.partialText?.trim();
        const curRoomId = get().roomId;
        if (curRoomId && partial && partial.length >= 40 && params.mode !== 'digest') {
          const recovered: InterruptedGeneration = {
            id: params.jobId,
            roomId: curRoomId,
            kind: 'llm',
            mode: params.mode,
            provider: curStatus.provider || settings.provider,
            model: curStatus.model || getActiveModelLabel(settings),
            runnerName,
            partialText: partial,
            roundNumber: undefined,
            startedAt: curStatus.startedAt || Date.now(),
            interruptedAt: Date.now(),
            reason: 'Cancelled mid-stream — partial narration preserved.',
          };
          savePendingJob(recovered);
          set({ interruptedLlm: recovered });
        } else if (curRoomId) {
          clearPendingJob(curRoomId, 'llm');
        }
        roomRuntime.activeLlmAttempt = null;
        updateAndBroadcastAiStatus(IDLE_AI);
      } else {
        if (params.runnerAccountId) {
          recordPeerJobOutcome(params.runnerAccountId, 'llm', false);
        }
        const message = err instanceof Error ? err.message : 'LLM generation failed.';
        const curStatus = get().aiStatus;
        const partial = curStatus.partialText?.trim();
        const curRoomId = get().roomId;

        // Attempt automatic failover to another online contributing peer if available
        if (roomRuntime.activeLlmAttempt && roomRuntime.activeLlmAttempt.remainingCandidateAccountIds.length > 0) {
          const nextAcct = roomRuntime.activeLlmAttempt.remainingCandidateAccountIds.shift()!;
          get().pushToast({
            variant: 'warning',
            title: 'Auto-balancing failover',
            description: `Switching GM turn to next available player after error: ${message}`,
          });
          void launchLlmOnCandidateAsHost(nextAcct);
        } else {
          if (curRoomId && partial && partial.length >= 40 && params.mode !== 'digest') {
            const recovered: InterruptedGeneration = {
              id: params.jobId,
              roomId: curRoomId,
              kind: 'llm',
              mode: params.mode,
              provider: curStatus.provider || settings.provider,
              model: curStatus.model || getActiveModelLabel(settings),
              runnerName,
              partialText: partial,
              roundNumber: undefined,
              startedAt: curStatus.startedAt || Date.now(),
              interruptedAt: Date.now(),
              reason: message,
            };
            savePendingJob(recovered);
            set({ interruptedLlm: recovered });
            updateAndBroadcastAiStatus(IDLE_AI);
          } else {
            if (curRoomId) clearPendingJob(curRoomId, 'llm');
            updateAndBroadcastAiStatus({ state: 'error', error: message });
          }
          roomRuntime.activeLlmAttempt = null;
        }
      }
    } finally {
      if (roomRuntime.llmAbortController === abortController) {
        roomRuntime.llmAbortController = null;
      }
      if (roomRuntime.localLlmJobId === params.jobId) {
        roomRuntime.localLlmJobId = null;
      }
    }
  };

  const launchLlmOnCandidateAsHost = async (targetAccountId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.roomId || !state.world || !roomRuntime.activeLlmAttempt) return;

    const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
    const targetCap = state.peerCapabilities[targetAccountId];
    const targetPeerId = targetCap?.peerId || state.participants[targetAccountId]?.peerId;
    const jobId = createId();

    if (
      targetAccountId !== selfAccountId &&
      targetPeerId &&
      state.connectedPeerIds.includes(targetPeerId)
    ) {
      roomRuntime.remoteLlmJobId = jobId;
      roomRuntime.remoteLlmPeerId = targetPeerId;
      const runnerName = state.participants[targetAccountId]?.name || 'AI Runner';
      updateAndBroadcastAiStatus({
        state: 'queued',
        jobId,
        runnerName,
        runnerAccountId: targetAccountId,
        provider: targetCap?.llmProvider || 'horde',
        startedAt: Date.now(),
        model: targetCap?.llmModelLabel || `${runnerName}'s LLM`,
      });
      const { lightEntries, lightParticipants } = stripHeavyMedia(
        state.entries,
        state.participants
      );
      broadcast(
        {
          type: 'AI_JOB_START',
          jobId,
          mode: roomRuntime.activeLlmAttempt.mode,
          world: state.world,
          participants: lightParticipants,
          entries: lightEntries,
          roundState: state.roundState,
          recalledMemories: roomRuntime.activeLlmAttempt.recalledMemories,
          recentWindowEntries: roomRuntime.activeLlmAttempt.recentWindowEntries,
        },
        targetPeerId
      );
      return;
    }

    await executeLocalLlmJob({
      jobId,
      mode: roomRuntime.activeLlmAttempt.mode,
      world: state.world,
      participants: state.participants,
      entries: state.entries,
      roundState: state.roundState,
      recalledMemories: roomRuntime.activeLlmAttempt.recalledMemories,
      recentWindowEntries: roomRuntime.activeLlmAttempt.recentWindowEntries,
      runnerAccountId: selfAccountId,
    });
  };

  const executeLocalImageJob = async (params: {
    jobId: string;
    prompt: string;
    displayPrompt: string;
    targetEntryId?: string;
    replyToHostPeerId?: string;
    runnerAccountId?: string;
  }) => {
    if (roomRuntime.imageAbortController) {
      roomRuntime.imageAbortController.abort();
      roomRuntime.imageAbortController = null;
    }

    const abortController = new AbortController();
    roomRuntime.imageAbortController = abortController;
    roomRuntime.localImageJobId = params.jobId;

    const { imageSettings, llmSettings } = get();
    const runnerName =
      (params.runnerAccountId && get().participants[params.runnerAccountId]?.name) ||
      getActiveAccount(get())?.characterName ||
      'Host';

    const imgStartedAt = Date.now();
    const reportStatus = (status: ImageJobStatus) => {
      const enriched: ImageJobStatus = {
        ...status,
        jobId: params.jobId,
        targetEntryId: params.targetEntryId,
        runnerName,
        runnerAccountId: params.runnerAccountId,
        provider: status.provider || imageSettings.provider,
        startedAt: imgStartedAt,
      };
      if (params.replyToHostPeerId) {
        set({ imageStatus: enriched });
        broadcast(
          { type: 'IMAGE_JOB_STATUS', jobId: params.jobId, status: enriched },
          params.replyToHostPeerId
        );
      } else {
        updateAndBroadcastImageStatus(enriched);
      }
    };

    try {
      const result = await generateImage({
        prompt: params.prompt,
        aspect: params.targetEntryId?.startsWith('asset:') ? 'avatar' : 'scene',
        imageSettings,
        hordeApiKey: llmSettings.hordeApiKey,
        signal: abortController.signal,
        onStatus: reportStatus,
      });

      const fresh = get();
      if (!fresh.roomId || roomRuntime.localImageJobId !== params.jobId) return;

      if (params.replyToHostPeerId) {
        broadcast(
          {
            type: 'IMAGE_JOB_RESULT',
            jobId: params.jobId,
            targetEntryId: params.targetEntryId,
            imageDataUrl: result.imageDataUrl,
            imagePrompt: params.displayPrompt,
            model: result.model,
          },
          params.replyToHostPeerId
        );
      } else {
        finalizeImageOutputAsHost({
          targetEntryId: params.targetEntryId,
          imageDataUrl: result.imageDataUrl,
          imagePrompt: params.displayPrompt,
          model: result.model,
          runnerAccountId: params.runnerAccountId,
        });
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (params.replyToHostPeerId) {
        broadcast(
          {
            type: 'IMAGE_JOB_ERROR',
            jobId: params.jobId,
            error: isAbort
              ? 'Cancelled'
              : err instanceof Error
                ? err.message
                : 'Image generation failed.',
            cancelled: isAbort,
          },
          params.replyToHostPeerId
        );
        if (isAbort) {
          set({ imageStatus: IDLE_IMAGE });
        }
      } else if (isAbort) {
        roomRuntime.activeImageAttempt = null;
        updateAndBroadcastImageStatus(IDLE_IMAGE);
      } else {
        if (params.runnerAccountId) {
          recordPeerJobOutcome(params.runnerAccountId, 'image', false);
        }
        const message = err instanceof Error ? err.message : 'Image generation failed.';
        if (roomRuntime.activeImageAttempt && roomRuntime.activeImageAttempt.remainingCandidateAccountIds.length > 0) {
          const nextAcct = roomRuntime.activeImageAttempt.remainingCandidateAccountIds.shift()!;
          get().pushToast({
            variant: 'warning',
            title: 'Image failover',
            description: 'Retrying scene render on another connected client...',
          });
          void launchImageOnCandidateAsHost(nextAcct);
        } else {
          roomRuntime.activeImageAttempt = null;
          updateAndBroadcastImageStatus({ state: 'error', error: message });
          get().pushToast({
            variant: 'error',
            title: 'Image generation failed',
            description: message,
          });
        }
      }
    } finally {
      if (roomRuntime.imageAbortController === abortController) {
        roomRuntime.imageAbortController = null;
      }
      if (roomRuntime.localImageJobId === params.jobId) {
        roomRuntime.localImageJobId = null;
      }
    }
  };

  const launchImageOnCandidateAsHost = async (targetAccountId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.roomId || !roomRuntime.activeImageAttempt) return;

    const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
    const targetCap = state.peerCapabilities[targetAccountId];
    const targetPeerId = targetCap?.peerId || state.participants[targetAccountId]?.peerId;
    const jobId = createId();

    if (
      targetAccountId !== selfAccountId &&
      targetPeerId &&
      state.connectedPeerIds.includes(targetPeerId)
    ) {
      roomRuntime.remoteImageJobId = jobId;
      roomRuntime.remoteImagePeerId = targetPeerId;
      const runnerName = state.participants[targetAccountId]?.name || 'AI Runner';
      updateAndBroadcastImageStatus({
        state: 'queued',
        jobId,
        targetEntryId: roomRuntime.activeImageAttempt.targetEntryId,
        runnerName,
        runnerAccountId: targetAccountId,
        provider: targetCap?.imageProvider || 'horde',
        startedAt: Date.now(),
        model: targetCap?.imageModelLabel || `${runnerName}'s Image Gen`,
      });
      broadcast(
        {
          type: 'IMAGE_JOB_START',
          jobId,
          prompt: roomRuntime.activeImageAttempt.renderPrompt,
          targetEntryId: roomRuntime.activeImageAttempt.targetEntryId,
        },
        targetPeerId
      );
      return;
    }

    await executeLocalImageJob({
      jobId,
      prompt: roomRuntime.activeImageAttempt.renderPrompt,
      displayPrompt: roomRuntime.activeImageAttempt.displayPrompt,
      targetEntryId: roomRuntime.activeImageAttempt.targetEntryId,
      runnerAccountId: selfAccountId,
    });
  };

  let pendingGmRespondAfterFinish = false;

  const dispatchAiJobAsHost = async (mode: 'respond' | 'continue' | 'digest') => {
    const state = get();
    if (state.role !== 'host' || !state.roomId || !state.world) return;
    if (state.aiStatus.state === 'queued' || state.aiStatus.state === 'generating') {
      if (mode === 'respond') {
        pendingGmRespondAfterFinish = true;
      }
      return;
    }

    const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;

    // Step 1: Retrieve relevant older memories via Semantic RAG (off-thread ONNX or remote PC)
    let recalledMemories: RecalledMemory[] = [];
    let recentWindowEntries = state.ragSettings.recentWindowEntries || 10;

    if (mode !== 'digest') {
      const ragOut = await runRagRetrievalAsHost(
        state.world,
        state.participants,
        state.entries
      );
      recalledMemories = ragOut.memories;
      recentWindowEntries = ragOut.recentWindowEntries;
    }

    // Step 2: Dynamically pick best Text LLM candidate + failover chain
    const fresh = get();
    const candidates = selectComputeCandidates({
      role: 'llm',
      policy: fresh.computePolicy,
      capabilitiesMap: fresh.peerCapabilities,
      onlineAccountIds: fresh.onlineAccountIds,
      hostAccountId: selfAccountId,
      hostPeerId: fresh.selfPeerId,
    });

    const [primary, ...fallbacks] = candidates.map((c) => c.accountId);
    roomRuntime.activeLlmAttempt = {
      mode,
      recalledMemories,
      recentWindowEntries,
      remainingCandidateAccountIds: fallbacks.slice(0, 2),
      startedAt: Date.now(),
      validationRetries: 0,
    };

    await launchLlmOnCandidateAsHost(primary || selfAccountId);
  };

  const dispatchImageJobAsHost = async (
    renderPrompt: string,
    displayPrompt: string,
    targetEntryId?: string
  ) => {
    const state = get();
    if (state.role !== 'host' || !state.roomId || !state.world) return;
    if (state.imageStatus.state === 'queued' || state.imageStatus.state === 'generating') return;

    const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
    const candidates = selectComputeCandidates({
      role: 'image',
      policy: state.computePolicy,
      capabilitiesMap: state.peerCapabilities,
      onlineAccountIds: state.onlineAccountIds,
      hostAccountId: selfAccountId,
      hostPeerId: state.selfPeerId,
    });

    const [primary, ...fallbacks] = candidates.map((c) => c.accountId);
    const imgStartedAt = Date.now();
    roomRuntime.activeImageAttempt = {
      renderPrompt,
      displayPrompt,
      targetEntryId,
      remainingCandidateAccountIds: fallbacks.slice(0, 2),
      startedAt: imgStartedAt,
    };

    savePendingJob({
      id: createId(),
      roomId: state.roomId,
      kind: 'image',
      provider: state.imageSettings.provider,
      model:
        state.imageSettings.provider === 'openai-compat'
          ? state.imageSettings.openaiModel || 'OpenAI-Compat Image'
          : state.imageSettings.hordeModel || 'AI Horde Multi-Lane',
      targetEntryId,
      imagePrompt: displayPrompt,
      startedAt: imgStartedAt,
      interruptedAt: imgStartedAt,
      reason: 'Browser reloaded or closed while rendering scene illustration.',
    });
    set({ interruptedImage: null });

    await launchImageOnCandidateAsHost(primary || selfAccountId);
  };

  const queueBackgroundEnemySpriteAsHost = (world: WorldConfig, nodeId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.uiSettings.autoIllustrateRooms) return;
    if (state.imageStatus.state === 'queued' || state.imageStatus.state === 'generating') return;
    const node = world.campaignMap?.nodes.find((n) => n.id === nodeId);
    const enemy = (node?.enemies ?? []).find((e) => !e.defeated && e.vitality > 0 && !e.spriteDataUrl);
    if (!enemy) return;
    const prompt = `JRPG tactical enemy portrait sprite, centered bust on dark dramatic vignette background, painterly tabletop RPG art, ${enemy.name}, setting: ${world.setting.slice(0, 120)}`;
    void dispatchImageJobAsHost(prompt, `Enemy sprite: ${enemy.name}`, `asset:enemy:${nodeId}:${enemy.id}`);
  };

  const queueBackgroundCharacterPortraitAsHost = (profile: CharacterProfile, world: WorldConfig) => {
    const state = get();
    if (state.role !== 'host' || !state.uiSettings.autoIllustrateRooms) return;
    if (profile.avatarDataUrl) return;
    if (state.imageStatus.state === 'queued' || state.imageStatus.state === 'generating') return;
    const genderLabel = profile.gender === 'female' ? 'female' : 'male';
    const occLabel = profile.occupation || 'adventurer';
    const look = profile.persona.trim().slice(0, 180) || 'weathered practical outfit';
    const prompt = `Tabletop RPG character portrait bust, expressive painterly illustration on moody dark background, ${genderLabel} ${occLabel} named ${profile.name}, appearance: ${look}, world: ${world.setting.slice(0, 110)}`;
    void dispatchImageJobAsHost(prompt, `Portrait: ${profile.name}`, `asset:avatar:${profile.accountId}`);
  };

  const handleIncomingMessage = (message: WireMessage, fromPeerId: string) => {
    const state = get();

    switch (message.type) {
      case 'HELLO': {
        const accountId = message.profile.accountId || fromPeerId;

        if (state.role === 'host' && state.world) {
          if (roomRuntime.kickedAccountIds.has(accountId)) {
            broadcast(
              { type: 'ROOM_REJECTED', reason: 'You were removed from this room by the Host.' },
              fromPeerId
            );
            return;
          }

          const alreadySeated = Boolean(state.participants[accountId]);
          if (state.world.roomLocked && !alreadySeated) {
            broadcast(
              {
                type: 'ROOM_REJECTED',
                reason: 'This room is locked by the Host and is not accepting new players.',
              },
              fromPeerId
            );
            return;
          }
        }

        const existedBefore = Boolean(state.participants[accountId]);
        const wasAlreadyOnline = state.onlineAccountIds.includes(accountId);
        roomRuntime.peerToAccountMap.set(fromPeerId, accountId);

        const existing = state.participants[accountId];
        const incomingGear = Array.isArray(message.profile.gear) ? message.profile.gear : [];
        const incomingAbilities = Array.isArray(message.profile.abilities)
          ? message.profile.abilities
          : [];
        const resolvedGear = existing?.gear?.length ? existing.gear : incomingGear;
        const resolvedAbilities = existing?.abilities?.length
          ? existing.abilities
          : incomingAbilities;

        const mergedProfile: CharacterProfile = {
          ...message.profile,
          accountId,
          peerId: fromPeerId,
          hp: existing?.hp ?? message.profile.hp ?? 6,
          maxHp: existing?.maxHp ?? message.profile.maxHp ?? 6,
          energy: existing?.energy ?? message.profile.energy ?? 4,
          maxEnergy: existing?.maxEnergy ?? message.profile.maxEnergy ?? 4,
          condition: existing?.condition ?? message.profile.condition ?? 'Healthy',
          inventory:
            resolvedGear.length > 0
              ? resolvedGear.map((g) => g.name)
              : existing?.inventory ?? message.profile.inventory ?? [],
          gear: resolvedGear,
          abilities: resolvedAbilities,
        };

        set((s) => {
          const prevCap = s.peerCapabilities[accountId];
          const incomingCap = message.capabilities
            ? {
                ...message.capabilities,
                accountId,
                peerId: fromPeerId,
                textJobs: prevCap?.textJobs ?? 0,
                imageJobs: prevCap?.imageJobs ?? 0,
                ragJobs: prevCap?.ragJobs ?? 0,
                recentFailures: prevCap?.recentFailures ?? 0,
              }
            : prevCap
              ? { ...prevCap, peerId: fromPeerId }
              : undefined;

          return {
            participants: {
              ...s.participants,
              [accountId]: mergedProfile,
            },
            ...(incomingCap
              ? {
                  peerCapabilities: {
                    ...s.peerCapabilities,
                    [accountId]: incomingCap,
                  },
                }
              : {}),
          };
        });

        if (state.role === 'host' && state.world) {
          syncHostPresenceAndQueue(false);
          persistCurrentRoom();
          const fresh = get();
          broadcast(
            {
              type: 'SYNC_SNAPSHOT',
              hostPeerId: fresh.selfPeerId,
              aiRunnerPeerId: fresh.aiRunnerPeerId || fresh.selfPeerId,
              world: fresh.world!,
              participants: fresh.participants,
              onlineAccountIds: fresh.onlineAccountIds,
              roundState: fresh.roundState,
              entries: fresh.entries,
              lastSeq: fresh.lastSeq,
              aiStatus: fresh.aiStatus,
              imageStatus: fresh.imageStatus,
              computePolicy: fresh.computePolicy,
              peerCapabilities: fresh.peerCapabilities,
              lastRagMeta: fresh.lastRagMeta,
              lastLlmTelemetry: fresh.lastLlmTelemetry,
              lastImageTelemetry: fresh.lastImageTelemetry,
            },
            fromPeerId
          );
          broadcast({ type: 'PROFILE_UPDATE', profile: mergedProfile });
          broadcastComputeStateAsHost();

          if (!wasAlreadyOnline) {
            const eventKind: PeerEventKind = existedBefore ? 'reconnected' : 'connected';
            notifyPeerEvent(eventKind, mergedProfile.name, mergedProfile.handle);
            broadcast({
              type: 'PEER_EVENT',
              event: eventKind,
              accountId,
              name: mergedProfile.name,
              handle: mergedProfile.handle,
            });
          }
        }
        break;
      }

      case 'CAPABILITY_ANNOUNCE': {
        if (state.role !== 'host') return;
        const accountId = roomRuntime.peerToAccountMap.get(fromPeerId) || message.capabilities.accountId;
        if (!accountId) return;
        set((s) => {
          const prev = s.peerCapabilities[accountId];
          return {
            peerCapabilities: {
              ...s.peerCapabilities,
              [accountId]: {
                ...message.capabilities,
                accountId,
                peerId: fromPeerId,
                textJobs: prev?.textJobs ?? 0,
                imageJobs: prev?.imageJobs ?? 0,
                ragJobs: prev?.ragJobs ?? 0,
                recentFailures: prev?.recentFailures ?? 0,
                updatedAt: Date.now(),
              },
            },
          };
        });
        broadcastComputeStateAsHost();
        break;
      }

      case 'COMPUTE_STATE_SYNC': {
        if (state.role === 'guest') {
          set({
            computePolicy: message.computePolicy,
            peerCapabilities: message.peerCapabilities,
            ...(message.lastRagMeta !== undefined ? { lastRagMeta: message.lastRagMeta } : {}),
            ...(message.lastLlmTelemetry !== undefined
              ? { lastLlmTelemetry: message.lastLlmTelemetry }
              : {}),
            ...(message.lastImageTelemetry !== undefined
              ? { lastImageTelemetry: message.lastImageTelemetry }
              : {}),
          });
        }
        break;
      }

      case 'PEER_EVENT': {
        if (state.role === 'guest') {
          const myAccountId = getActiveAccount(state)?.id;
          if (message.accountId !== myAccountId) {
            notifyPeerEvent(message.event, message.name, message.handle);
          }
        }
        break;
      }

      case 'ROOM_REJECTED': {
        if (state.role === 'guest') {
          const reason = message.reason || 'Connection rejected by Host.';
          playSoundEffect('disconnected', get().soundEnabled);
          get().pushToast({ variant: 'error', title: 'Removed from room', description: reason });
          void get()
            .leaveRoom()
            .then(() => {
              set({ transportError: reason });
            });
        }
        break;
      }

      case 'SYNC_REQUEST': {
        if (state.role === 'host' && state.world) {
          broadcast(
            {
              type: 'SYNC_SNAPSHOT',
              hostPeerId: state.selfPeerId,
              aiRunnerPeerId: state.aiRunnerPeerId || state.selfPeerId,
              world: state.world,
              participants: state.participants,
              onlineAccountIds: state.onlineAccountIds,
              roundState: state.roundState,
              entries: state.entries,
              lastSeq: state.lastSeq,
              aiStatus: state.aiStatus,
              imageStatus: state.imageStatus,
              computePolicy: state.computePolicy,
              peerCapabilities: state.peerCapabilities,
              lastRagMeta: state.lastRagMeta,
              lastLlmTelemetry: state.lastLlmTelemetry,
              lastImageTelemetry: state.lastImageTelemetry,
            },
            fromPeerId
          );
        }
        break;
      }

      case 'SYNC_SNAPSHOT': {
        if (state.role === 'guest') {
          const normalizedWorld = normalizeWorldConfig(message.world);
          const normalizedParticipants = normalizeParticipantsMap(message.participants);
          const isReconnect = roomRuntime.guestHadSynced || roomRuntime.guestLostHost;
          roomRuntime.guestHadSynced = true;
          roomRuntime.guestLostHost = false;

          set((s) => {
            const selfChar = buildSelfCharacter(s.selfPeerId, 'guest');
            const serverSelf = normalizedParticipants[selfChar.accountId];
            return {
              hostPeerId: message.hostPeerId || fromPeerId,
              aiRunnerPeerId: message.aiRunnerPeerId || message.hostPeerId || fromPeerId,
              world: normalizedWorld,
              participants: {
                ...normalizedParticipants,
                [selfChar.accountId]: serverSelf
                  ? {
                      ...serverSelf,
                      peerId: s.selfPeerId,
                      avatarDataUrl: selfChar.avatarDataUrl ?? serverSelf.avatarDataUrl,
                    }
                  : selfChar,
              },
              onlineAccountIds: message.onlineAccountIds || [],
              roundState: message.roundState || EMPTY_ROUND,
              entries: message.entries,
              lastSeq: message.lastSeq,
              aiStatus: message.aiStatus,
              imageStatus: message.imageStatus || IDLE_IMAGE,
              computePolicy: message.computePolicy || DEFAULT_COMPUTE_POLICY,
              peerCapabilities: message.peerCapabilities || {},
              lastRagMeta: message.lastRagMeta ?? null,
              lastLlmTelemetry: message.lastLlmTelemetry ?? null,
              lastImageTelemetry: message.lastImageTelemetry ?? null,
              synced: true,
              hostDisconnected: false,
              connectionState: 'connected',
            };
          });
          persistCurrentRoom();
          syncSelfCapabilities();

          if (isReconnect) {
            playSoundEffect('reconnected', get().soundEnabled);
            get().pushToast({
              variant: 'reconnected',
              title: 'Reconnected to Host',
              description: `Synced with "${normalizedWorld.title}".`,
            });
          } else {
            playSoundEffect('connected', get().soundEnabled);
            get().pushToast({
              variant: 'connected',
              title: 'Connected to Host',
              description: `Joined "${normalizedWorld.title}".`,
            });
          }
        }
        break;
      }

      case 'PRESENCE_SYNC': {
        if (state.role === 'guest') {
          set({ onlineAccountIds: message.onlineAccountIds });
        }
        break;
      }

      case 'ROUND_STATE_UPDATE': {
        if (state.role === 'guest') {
          const prevActive = state.roundState.activeTurnAccountId;
          const myAccountId = getActiveAccount(state)?.id;
          set({ roundState: message.roundState });
          persistCurrentRoom();
          if (
            message.roundState.phase === 'collecting' &&
            message.roundState.activeTurnAccountId === myAccountId &&
            prevActive !== myAccountId
          ) {
            playSoundEffect('turn', get().soundEnabled);
            get().pushToast({
              variant: 'info',
              title: "It's your turn!",
              description: `Round ${message.roundState.roundNumber} — choose a move or improvise.`,
            });
          }
        }
        break;
      }

      case 'AI_RUNNER_ASSIGN': {
        if (state.role === 'guest') {
          const promotedSelf = message.aiRunnerPeerId === state.selfPeerId;
          set({ aiRunnerPeerId: message.aiRunnerPeerId });
          if (promotedSelf) {
            playSoundEffect('reconnected', get().soundEnabled);
            get().pushToast({
              variant: 'success',
              title: 'Assigned as AI Runner',
              description: 'Your browser is now pinned for GM generation.',
            });
          }
        }
        break;
      }

      case 'AI_MODEL_ANNOUNCE': {
        if (state.role === 'host' && state.world) {
          const cleanLabel = message.modelLabel.trim() || 'Remote LLM';
          if (state.world.activeModelLabel !== cleanLabel) {
            get().updateWorld({ activeModelLabel: cleanLabel });
          }
        }
        break;
      }

      case 'RAG_JOB_START': {
        if (state.role !== 'guest') return;
        const replyHost = state.hostPeerId || fromPeerId;
        void retrieveRelevantMemories({
          queryText: message.queryText,
          archiveEntries: message.archiveEntries,
          participants: Object.values(message.participants),
          settings: get().ragSettings,
          topK: message.topK,
        })
          .then((res) => {
            broadcast(
              {
                type: 'RAG_JOB_RESULT',
                jobId: message.jobId,
                memories: res.memories,
                method: res.method,
                model: res.model,
                poolSize: res.poolSize,
              },
              replyHost
            );
          })
          .catch((err) => {
            broadcast(
              {
                type: 'RAG_JOB_ERROR',
                jobId: message.jobId,
                error: err instanceof Error ? err.message : 'Remote RAG failed.',
              },
              replyHost
            );
          });
        break;
      }

      case 'RAG_JOB_RESULT': {
        if (state.role !== 'host') return;
        const pending = roomRuntime.pendingRemoteRagJobs.get(message.jobId);
        if (!pending) return;
        window.clearTimeout(pending.timer);
        roomRuntime.pendingRemoteRagJobs.delete(message.jobId);
        pending.resolve({
          memories: message.memories,
          method: message.method,
          model: message.model,
          poolSize: message.poolSize,
        });
        break;
      }

      case 'RAG_JOB_ERROR': {
        if (state.role !== 'host') return;
        const pending = roomRuntime.pendingRemoteRagJobs.get(message.jobId);
        if (!pending) return;
        window.clearTimeout(pending.timer);
        roomRuntime.pendingRemoteRagJobs.delete(message.jobId);
        pending.reject(new Error(message.error));
        break;
      }

      case 'DECISION_JOB_START': {
        if (state.role !== 'guest') return;
        const replyHost = state.hostPeerId || fromPeerId;
        void judgePostNarration({
          world: message.world,
          recentDeltas: message.recentDeltas,
          gmProse: message.gmProse,
          parsedPhase: message.parsedPhase,
          settings: get().decisionSettings,
        })
          .then((res) => {
            broadcast(
              {
                type: 'DECISION_JOB_RESULT',
                jobId: message.jobId,
                contradictsLedger: res.contradictsLedger,
                contradictionConfidence: res.contradictionConfidence,
                nodeCleared: res.nodeCleared,
                suggestedPhase: res.suggestedPhase,
                source: res.source,
                model: res.model,
                latencyMs: res.latencyMs,
              },
              replyHost
            );
          })
          .catch((err) => {
            broadcast(
              {
                type: 'DECISION_JOB_ERROR',
                jobId: message.jobId,
                error: err instanceof Error ? err.message : 'Remote decision check failed.',
              },
              replyHost
            );
          });
        break;
      }

      case 'DECISION_JOB_RESULT': {
        if (state.role !== 'host') return;
        const pending = roomRuntime.pendingRemoteDecisionJobs.get(message.jobId);
        if (!pending) return;
        window.clearTimeout(pending.timer);
        roomRuntime.pendingRemoteDecisionJobs.delete(message.jobId);
        pending.resolve({
          contradictsLedger: message.contradictsLedger,
          contradictionConfidence: message.contradictionConfidence,
          nodeCleared: message.nodeCleared,
          suggestedPhase: message.suggestedPhase,
          source: message.source,
          model: message.model,
          latencyMs: message.latencyMs,
        });
        break;
      }

      case 'DECISION_JOB_ERROR': {
        if (state.role !== 'host') return;
        const pending = roomRuntime.pendingRemoteDecisionJobs.get(message.jobId);
        if (!pending) return;
        window.clearTimeout(pending.timer);
        roomRuntime.pendingRemoteDecisionJobs.delete(message.jobId);
        pending.reject(new Error(message.error));
        break;
      }

      case 'AI_JOB_START': {
        if (state.role !== 'guest') return;
        const replyHost = state.hostPeerId || fromPeerId;
        void executeLocalLlmJob({
          jobId: message.jobId,
          mode: message.mode,
          world: normalizeWorldConfig(message.world),
          participants: normalizeParticipantsMap(message.participants),
          entries: message.entries,
          roundState: message.roundState || state.roundState,
          recalledMemories: message.recalledMemories,
          recentWindowEntries: message.recentWindowEntries,
          replyToHostPeerId: replyHost,
          runnerAccountId: getActiveAccount(state)?.id,
        });
        break;
      }

      case 'AI_JOB_STATUS': {
        if (state.role !== 'host') return;
        if (!roomRuntime.remoteLlmJobId || message.jobId !== roomRuntime.remoteLlmJobId) return;
        updateAndBroadcastAiStatus(message.status);
        break;
      }

      case 'AI_JOB_RESULT': {
        if (state.role !== 'host') return;
        if (!roomRuntime.remoteLlmJobId || message.jobId !== roomRuntime.remoteLlmJobId) return;
        roomRuntime.remoteLlmJobId = null;
        const runnerAcctId = roomRuntime.peerToAccountMap.get(fromPeerId);
        finalizeAiOutputAsHost({
          mode: message.mode,
          rawText: message.text,
          model: message.model,
          runnerAccountId: runnerAcctId,
        });
        break;
      }

      case 'AI_JOB_ERROR': {
        if (state.role !== 'host') return;
        if (!roomRuntime.remoteLlmJobId || message.jobId !== roomRuntime.remoteLlmJobId) return;
        roomRuntime.remoteLlmJobId = null;
        roomRuntime.remoteLlmPeerId = null;

        const runnerAcctId = roomRuntime.peerToAccountMap.get(fromPeerId);
        if (message.cancelled) {
          roomRuntime.activeLlmAttempt = null;
          updateAndBroadcastAiStatus(IDLE_AI);
          return;
        }

        if (runnerAcctId) {
          recordPeerJobOutcome(runnerAcctId, 'llm', false);
        }

        if (roomRuntime.activeLlmAttempt && roomRuntime.activeLlmAttempt.remainingCandidateAccountIds.length > 0) {
          const nextAcct = roomRuntime.activeLlmAttempt.remainingCandidateAccountIds.shift()!;
          get().pushToast({
            variant: 'warning',
            title: 'Auto-balance failover',
            description: `Peer LLM failed (${message.error}); shifting turn to next available client.`,
          });
          void launchLlmOnCandidateAsHost(nextAcct);
        } else {
          roomRuntime.activeLlmAttempt = null;
          const runnerName = (runnerAcctId && state.participants[runnerAcctId]?.name) || 'AI Runner';
          updateAndBroadcastAiStatus({
            state: 'error',
            error: `[${runnerName}] ${message.error}`,
          });
        }
        break;
      }

      case 'AI_JOB_CANCEL': {
        if (state.role !== 'guest') return;
        if (roomRuntime.localLlmJobId && message.jobId === roomRuntime.localLlmJobId && roomRuntime.llmAbortController) {
          roomRuntime.llmAbortController.abort();
          roomRuntime.llmAbortController = null;
          roomRuntime.localLlmJobId = null;
        }
        set({ aiStatus: IDLE_AI });
        break;
      }

      case 'IMAGE_REQUEST': {
        if (state.role === 'host' && state.world) {
          const renderPrompt = buildSceneImagePrompt(state.world, '', message.prompt);
          void dispatchImageJobAsHost(renderPrompt, message.prompt, message.targetEntryId);
        }
        break;
      }

      case 'IMAGE_STATUS': {
        if (state.role === 'guest') {
          set({ imageStatus: message.status });
        }
        break;
      }

      case 'IMAGE_JOB_START': {
        if (state.role !== 'guest') return;
        const replyHost = state.hostPeerId || fromPeerId;
        void executeLocalImageJob({
          jobId: message.jobId,
          prompt: message.prompt,
          displayPrompt: message.prompt,
          targetEntryId: message.targetEntryId,
          replyToHostPeerId: replyHost,
          runnerAccountId: getActiveAccount(state)?.id,
        });
        break;
      }

      case 'IMAGE_JOB_STATUS': {
        if (state.role !== 'host') return;
        if (!roomRuntime.remoteImageJobId || message.jobId !== roomRuntime.remoteImageJobId) return;
        updateAndBroadcastImageStatus(message.status);
        break;
      }

      case 'IMAGE_JOB_RESULT': {
        if (state.role !== 'host') return;
        if (!roomRuntime.remoteImageJobId || message.jobId !== roomRuntime.remoteImageJobId) return;
        roomRuntime.remoteImageJobId = null;
        const runnerAcctId = roomRuntime.peerToAccountMap.get(fromPeerId);
        finalizeImageOutputAsHost({
          targetEntryId: message.targetEntryId,
          imageDataUrl: message.imageDataUrl,
          imagePrompt: message.imagePrompt,
          model: message.model,
          runnerAccountId: runnerAcctId,
        });
        break;
      }

      case 'IMAGE_JOB_ERROR': {
        if (state.role !== 'host') return;
        if (!roomRuntime.remoteImageJobId || message.jobId !== roomRuntime.remoteImageJobId) return;
        roomRuntime.remoteImageJobId = null;
        roomRuntime.remoteImagePeerId = null;

        const runnerAcctId = roomRuntime.peerToAccountMap.get(fromPeerId);
        if (message.cancelled) {
          roomRuntime.activeImageAttempt = null;
          updateAndBroadcastImageStatus(IDLE_IMAGE);
          return;
        }

        if (runnerAcctId) {
          recordPeerJobOutcome(runnerAcctId, 'image', false);
        }

        if (roomRuntime.activeImageAttempt && roomRuntime.activeImageAttempt.remainingCandidateAccountIds.length > 0) {
          const nextAcct = roomRuntime.activeImageAttempt.remainingCandidateAccountIds.shift()!;
          get().pushToast({
            variant: 'warning',
            title: 'Image failover',
            description: 'Retrying scene illustration on next available client...',
          });
          void launchImageOnCandidateAsHost(nextAcct);
        } else {
          roomRuntime.activeImageAttempt = null;
          updateAndBroadcastImageStatus({ state: 'error', error: message.error });
          get().pushToast({
            variant: 'error',
            title: 'Image generation failed',
            description: message.error,
          });
        }
        break;
      }

      case 'IMAGE_JOB_CANCEL': {
        if (state.role !== 'guest') return;
        if (
          roomRuntime.localImageJobId &&
          message.jobId === roomRuntime.localImageJobId &&
          roomRuntime.imageAbortController
        ) {
          roomRuntime.imageAbortController.abort();
          roomRuntime.imageAbortController = null;
          roomRuntime.localImageJobId = null;
        }
        set({ imageStatus: IDLE_IMAGE });
        break;
      }

      case 'ENTRY_SUBMIT': {
        if (state.role !== 'host') return;
        if (roomRuntime.processedClientMsgIds.has(message.clientMsgId)) return;
        roomRuntime.processedClientMsgIds.add(message.clientMsgId);

        const accountId = roomRuntime.peerToAccountMap.get(fromPeerId);
        if (!accountId || roomRuntime.kickedAccountIds.has(accountId)) return;

        processSubmissionAsHost({
          accountId,
          peerId: fromPeerId,
          kind: message.kind,
          content: message.content,
          forceRoll: message.forceRoll,
          diceId: message.diceId,
          diceCount: message.diceCount,
          calledNumber: message.calledNumber,
          sweetSpot: message.sweetSpot,
          throwVector: message.throwVector,
          missConsequence: message.missConsequence,
          semanticHarmHint: message.semanticHarmHint,
          semanticActionIntent: message.semanticActionIntent,
          usedItemId: message.usedItemId,
          usedAbilityId: message.usedAbilityId,
          targetLabel: message.targetLabel,
          targetAccountId: message.targetAccountId,
          clientMsgId: message.clientMsgId,
          rejectPeerId: fromPeerId,
        });
        break;
      }

      case 'DICE_BROADCAST': {
        if (state.role === 'guest') {
          set({ activeDiceEvent: message.event, pendingLocalRoll: null });
        }
        break;
      }

      case 'ENTRY_REJECTED': {
        if (state.role === 'guest') {
          get().pushToast({
            variant: 'warning',
            title: 'Turn not accepted',
            description: message.reason,
          });
        }
        break;
      }

      case 'ENTRY_COMMIT': {
        if (state.role === 'host') return;
        set((s) => {
          if (s.entries.some((e) => e.id === message.entry.id || e.seq === message.entry.seq)) {
            return s;
          }
          const nextTyping = { ...s.typingPeers };
          if (message.entry.authorAccountId) delete nextTyping[message.entry.authorAccountId];
          if (message.entry.authorPeerId) delete nextTyping[message.entry.authorPeerId];
          const merged = [...s.entries, message.entry].sort((a, b) => a.seq - b.seq);
          return {
            entries: merged,
            lastSeq: Math.max(s.lastSeq, message.entry.seq),
            typingPeers: nextTyping,
          };
        });
        if (message.entry.imageDataUrl) {
          playSoundEffect('image_ready', get().soundEnabled);
        }
        notifyOocMessageIfFromOther(message.entry);
        notifyMechanicalDeltas(message.entry);
        persistCurrentRoom();
        break;
      }

      case 'ENTRY_UPDATE': {
        if (state.role === 'host') return;
        set((s) => ({
          entries: s.entries.map((e) =>
            e.id === message.id
              ? {
                  ...e,
                  content: message.content,
                  editedAt: message.editedAt,
                  ...(message.choices ? { choices: message.choices } : {}),
                  ...(message.model ? { model: message.model } : {}),
                }
              : e
          ),
        }));
        persistCurrentRoom();
        break;
      }

      case 'ENTRY_IMAGE_UPDATE': {
        if (state.role === 'host') return;
        set((s) => ({
          entries: s.entries.map((e) =>
            e.id === message.id
              ? {
                  ...e,
                  imageDataUrl: message.imageDataUrl,
                  imagePrompt: message.imagePrompt,
                  imageModel: message.imageModel,
                }
              : e
          ),
        }));
        playSoundEffect('image_ready', get().soundEnabled);
        get().pushToast({
          variant: 'success',
          title: 'Scene illustrated',
          description: `New illustration added (${message.imageModel}).`,
        });
        persistCurrentRoom();
        break;
      }

      case 'ENTRY_DELETE_FROM': {
        if (state.role === 'host') return;
        set((s) => {
          const kept = s.entries.filter((e) => e.seq < message.fromSeq);
          const lastSeq = kept.reduce((max, e) => Math.max(max, e.seq), 0);
          return { entries: kept, lastSeq };
        });
        persistCurrentRoom();
        break;
      }

      case 'WORLD_UPDATE': {
        if (state.role === 'host') return;
        set({ world: normalizeWorldConfig(message.world) });
        persistCurrentRoom();
        break;
      }

      case 'MAP_TRAVEL_REQUEST': {
        if (state.role === 'host') {
          const moverId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (moverId) {
            applyPlayerTravelAsHost(moverId, message.nodeId);
          }
        }
        break;
      }

      case 'MAP_VOTE_REQUEST': {
        if (state.role === 'host') {
          const voterId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (voterId) {
            recordMapVoteAsHost(voterId, message.nodeId);
          }
        }
        break;
      }

      case 'ASSIST_ALLY_REQUEST': {
        if (state.role === 'host') {
          const helperId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (helperId) {
            applyAssistAsHost(helperId, message.targetAccountId);
          }
        }
        break;
      }

      case 'ITEM_TRANSFER_REQUEST': {
        if (state.role === 'host') {
          const senderId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (senderId) {
            applyItemTransferAsHost(senderId, message.itemId, message.targetAccountId);
          }
        }
        break;
      }

      case 'TREAT_WOUND_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyTreatWoundAsHost(
              actorId,
              message.targetAccountId,
              message.partId,
              message.action,
              message.itemId
            );
          }
        }
        break;
      }

      case 'TOGGLE_EQUIP_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyToggleEquipAsHost(actorId, message.itemId);
          }
        }
        break;
      }

      case 'CONSUME_ITEM_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyConsumeItemAsHost(actorId, message.itemId);
          }
        }
        break;
      }

      case 'TEAR_CLOTHING_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyTearClothingAsHost(actorId, message.itemId);
          }
        }
        break;
      }

      case 'INSPECT_ROOM_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyInspectRoomAsHost(actorId, message.featureId);
          }
        }
        break;
      }

      case 'SCAVENGE_ROOM_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyScavengeRoomAsHost(actorId);
          }
        }
        break;
      }

      case 'UNLOCK_EXIT_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyUnlockExitAsHost(actorId, message.toNodeId, message.keyItemId);
          }
        }
        break;
      }

      case 'LOOT_CORPSE_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyLootCorpseAsHost(actorId, message.corpseId, message.itemId);
          }
        }
        break;
      }

      case 'RESPAWN_SURVIVOR_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyRespawnSurvivorAsHost(actorId);
          }
        }
        break;
      }

      case 'CRAFT_RECIPE_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyCraftRecipeAsHost(actorId, message.recipeId);
          }
        }
        break;
      }

      case 'NPC_TRADE_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyNpcTradeAsHost(actorId, message.npcId, message.mode, message.itemId);
          }
        }
        break;
      }

      case 'NPC_RECRUIT_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyNpcRecruitAsHost(actorId, message.npcId, message.dismiss);
          }
        }
        break;
      }

      case 'NPC_HEAL_REQUEST': {
        if (state.role === 'host') {
          const actorId = roomRuntime.peerToAccountMap.get(fromPeerId);
          if (actorId) {
            applyNpcHealAsHost(actorId, message.npcId);
          }
        }
        break;
      }

      case 'PROFILE_UPDATE': {
        const accountId = message.profile.accountId || fromPeerId;
        const existing = state.participants[accountId];
        const updated: CharacterProfile =
          state.role === 'host'
            ? {
                ...message.profile,
                accountId,
                peerId: existing?.peerId || fromPeerId,
                hp: existing?.hp ?? message.profile.hp ?? 6,
                maxHp: existing?.maxHp ?? message.profile.maxHp ?? 6,
                condition: existing?.condition ?? message.profile.condition ?? 'Healthy',
                inventory: existing?.inventory ?? message.profile.inventory ?? [],
              }
            : {
                ...message.profile,
                accountId,
              };

        set((s) => ({
          participants: {
            ...s.participants,
            [accountId]: updated,
          },
        }));
        persistCurrentRoom();
        if (state.role === 'host') {
          broadcast({ type: 'PROFILE_UPDATE', profile: updated });
        }
        break;
      }

      case 'GM_REQUEST': {
        if (state.role === 'host') {
          void get().triggerGm(message.mode);
        }
        break;
      }

      case 'AI_STATUS': {
        if (state.role === 'guest') {
          set({ aiStatus: message.status });
        }
        break;
      }

      case 'TYPING': {
        set((s) => {
          const next = { ...s.typingPeers };
          const key = message.accountId || fromPeerId;
          if (message.isTyping) {
            next[key] = {
              accountId: key,
              name: message.name,
              channel: message.channel || 'ic',
              updatedAt: Date.now(),
            };
          } else {
            delete next[key];
          }
          return { typingPeers: next };
        });
        break;
      }

      case 'SPATIAL_POS': {
        const key = message.accountId || fromPeerId;
        set((s) => {
          const target = s.participants[key];
          if (!target) return s;
          return {
            participants: {
              ...s.participants,
              [key]: {
                ...target,
                spatialPos: message.pos,
              },
            },
          };
        });
        // Host merges shared party Overworld Fog of War & lazy chunk encounter spawns when any peer explores!
        if (get().role === 'host' && message.pos.mode === 'overworld') {
          const curWorld = get().world;
          if (curWorld) {
            const daylight = getDaylightPhase(curWorld.clock);
            const vision = daylight === 'night' ? 3 : 5;
            const fogRes = revealFogRadius(curWorld.overworldFog, message.pos.x, message.pos.y, vision);
            if (fogRes.changed) {
              let nextEnts = curWorld.overworldEntities ?? [];
              for (const ck of fogRes.newlyRevealedChunks) {
                nextEnts = maybeSpawnChunkEntities(curWorld, ck, nextEnts);
              }
              const nextWorld: WorldConfig = {
                ...curWorld,
                overworldSeed: deriveOverworldSeed(curWorld),
                overworldFog: fogRes.nextFog,
                overworldEntities: nextEnts,
              };
              set({ world: nextWorld });
              broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
            }
          }
        }
        break;
      }

      case 'TIME_SKIP_VOTE': {
        if (get().role !== 'host') break;
        const voterId = message.accountId || fromPeerId;
        applyHostTimeSkipVote(voterId, message.skipId, message.action);
        break;
      }

      case 'OPEN_CONVERSATION_REQUEST': {
        if (get().role !== 'host') break;
        get().openOrJoinConversation(message.targetKind, message.targetId, message.targetLabel);
        break;
      }

      case 'NPC_PORTRAIT_UPDATE': {
        if (get().role !== 'host') break;
        const curWorld = get().world;
        if (!curWorld || !message.avatarDataUrl.startsWith('data:image/')) break;
        const nextWorld: WorldConfig = {
          ...curWorld,
          npcs: (curWorld.npcs ?? []).map((n) =>
            n.id === message.npcId ? { ...n, avatarDataUrl: message.avatarDataUrl } : n
          ),
        };
        set({ world: nextWorld });
        broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
        persistCurrentRoom();
        break;
      }

      case 'TRIGGER_COMBAT_REQUEST': {
        if (get().role !== 'host') break;
        get().triggerTouchCombat(message.enemyName, {
          overworldEntityId: message.overworldEntityId,
          initiator: message.initiator,
        });
        break;
      }

      case 'SLEEP_TOGGLE': {
        const key = message.accountId || fromPeerId;
        set((s) => {
          const target = s.participants[key];
          if (!target) return s;
          return {
            participants: {
              ...s.participants,
              [key]: { ...target, isSleeping: message.isSleeping },
            },
          };
        });
        if (get().role === 'host') {
          const updated = get().participants[key];
          if (updated) {
            broadcast({ type: 'PROFILE_UPDATE', profile: updated });
            persistCurrentRoom();
          }
        }
        break;
      }

      case 'DEPLOY_STATION': {
        const curState = get();
        if (!curState.world) break;
        if (curState.role === 'host') {
          const actor = curState.participants[message.accountId || fromPeerId];
          if (!actor || actor.body?.deceased) break;
          const res = deployWorldStation({
            world: curState.world,
            player: actor,
            accountId: actor.accountId,
            kind: message.kind,
          });
          const nextWorld = { ...curState.world, stations: res.nextStations };
          set({ world: nextWorld });
          broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
          persistCurrentRoom();
        } else if (message.station) {
          set((s) => {
            if (!s.world) return s;
            const prev = s.world.stations ?? [];
            if (prev.some((st) => st.id === message.station!.id)) return s;
            return {
              world: { ...s.world, stations: [...prev, message.station!].slice(-24) },
            };
          });
        }
        break;
      }

      case 'STAGE_PING': {
        const ping = message.ping;
        if (!ping?.id) break;
        const now = Date.now();
        set((s) => ({
          activeStagePings: [
            ...s.activeStagePings.filter((p) => now - p.createdAt < 12_000 && p.id !== ping.id),
            ping,
          ].slice(-8),
        }));
        if (get().role === 'host') {
          broadcast({ type: 'STAGE_PING', ping });
        }
        break;
      }
    }
  };

  const connectTransport = (roomId: string, passphrase: string, role: Role) => {
    stopTimers();
    if (roomRuntime.transport) {
      void roomRuntime.transport.disconnect();
    }
    roomRuntime.processedClientMsgIds.clear();
    roomRuntime.peerToAccountMap.clear();
    roomRuntime.kickedAccountIds.clear();
    roomRuntime.remoteLlmJobId = null;
    roomRuntime.localLlmJobId = null;
    roomRuntime.remoteLlmPeerId = null;
    roomRuntime.activeLlmAttempt = null;
    roomRuntime.remoteImageJobId = null;
    roomRuntime.localImageJobId = null;
    roomRuntime.remoteImagePeerId = null;
    roomRuntime.activeImageAttempt = null;
    roomRuntime.guestHadSynced = false;
    roomRuntime.guestLostHost = false;

    const transport = new TrysteroAdapter();
    roomRuntime.transport = transport;
    const selfPeerId = transport.getSelfId();
    const selfChar = buildSelfCharacter(selfPeerId, role);
    roomRuntime.peerToAccountMap.set(selfPeerId, selfChar.accountId);

    const selfCap = buildSelfCapabilities(selfPeerId);
    const existingWorld = get().world;
    const existingRound = get().roundState;
    const initialRound =
      role === 'host'
        ? existingRound.roundNumber > 1 || existingRound.actedAccountIds.length > 0
          ? syncRoundQueue(
              existingRound,
              [selfChar.accountId],
              existingWorld?.turnTimerSec ?? 90
            ).roundState
          : createInitialRoundState([selfChar.accountId], existingWorld?.turnTimerSec ?? 90)
        : EMPTY_ROUND;

    set((s) => ({
      selfPeerId,
      hostPeerId: role === 'host' ? selfPeerId : null,
      aiRunnerPeerId: role === 'host' ? selfPeerId : null,
      participants: {
        ...s.participants,
        [selfChar.accountId]: selfChar,
      },
      peerCapabilities: {
        ...(role === 'host' ? s.peerCapabilities : {}),
        [selfChar.accountId]: selfCap,
      },
      computePolicy: role === 'host' ? DEFAULT_COMPUTE_POLICY : s.computePolicy,
      onlineAccountIds: role === 'host' ? [selfChar.accountId] : [],
      roundState: initialRound,
      connectionState: role === 'host' ? 'connected' : 'connecting',
      connectedPeerIds: [],
      relayHealth: { connected: 0, total: 0 },
      typingPeers: {},
      transportError: null,
    }));

    transport.connect(
      { roomId, passphrase },
      {
        onPeerJoin: (peerId) => {
          set((s) => ({
            connectedPeerIds: s.connectedPeerIds.includes(peerId)
              ? s.connectedPeerIds
              : [...s.connectedPeerIds, peerId],
            connectionState: 'connected',
            transportError: null,
          }));

          const fresh = get();
          const myChar = buildSelfCharacter(fresh.selfPeerId, role);
          const myCap = buildSelfCapabilities(fresh.selfPeerId);
          broadcast(
            { type: 'HELLO', profile: myChar, capabilities: myCap, lastSeq: fresh.lastSeq },
            peerId
          );
        },
        onPeerLeave: (peerId) => {
          const prev = get();
          const leftAccountId = roomRuntime.peerToAccountMap.get(peerId);
          roomRuntime.peerToAccountMap.delete(peerId);

          const lostActiveLlmPeer = role === 'host' && roomRuntime.remoteLlmPeerId === peerId;
          const lostActiveImgPeer = role === 'host' && roomRuntime.remoteImagePeerId === peerId;

          if (lostActiveLlmPeer) {
            roomRuntime.remoteLlmJobId = null;
            roomRuntime.remoteLlmPeerId = null;
          }
          if (lostActiveImgPeer) {
            roomRuntime.remoteImageJobId = null;
            roomRuntime.remoteImagePeerId = null;
          }

          set((s) => {
            const nextTyping = { ...s.typingPeers };
            if (leftAccountId) delete nextTyping[leftAccountId];
            delete nextTyping[peerId];
            const remaining = s.connectedPeerIds.filter((id) => id !== peerId);
            return {
              connectedPeerIds: remaining,
              typingPeers: nextTyping,
              connectionState:
                role === 'host' ? 'connected' : remaining.length > 0 ? 'connected' : 'connecting',
            };
          });

          if (role === 'host') {
            syncHostPresenceAndQueue(true);

            if (leftAccountId && !roomRuntime.kickedAccountIds.has(leftAccountId)) {
              const stillOnline = get().onlineAccountIds.includes(leftAccountId);
              if (!stillOnline) {
                const profile = prev.participants[leftAccountId];
                const name = profile?.name || 'Player';
                notifyPeerEvent('disconnected', name, profile?.handle);
                broadcast({
                  type: 'PEER_EVENT',
                  event: 'disconnected',
                  accountId: leftAccountId,
                  name,
                  handle: profile?.handle,
                });
              }
            }

            if (lostActiveLlmPeer && roomRuntime.activeLlmAttempt) {
              const nextAcct =
                roomRuntime.activeLlmAttempt.remainingCandidateAccountIds.shift() ||
                getActiveAccount(get())?.id ||
                get().selfPeerId;
              void launchLlmOnCandidateAsHost(nextAcct);
            }
            if (lostActiveImgPeer && roomRuntime.activeImageAttempt) {
              const nextAcct =
                roomRuntime.activeImageAttempt.remainingCandidateAccountIds.shift() ||
                getActiveAccount(get())?.id ||
                get().selfPeerId;
              void launchImageOnCandidateAsHost(nextAcct);
            }
          } else if (prev.hostPeerId === peerId) {
            roomRuntime.guestLostHost = true;
            set({ hostDisconnected: true });
            playSoundEffect('disconnected', get().soundEnabled);
            get().pushToast({
              variant: 'disconnected',
              title: 'Disconnected from Host',
              description: 'Waiting to reconnect — or click Take Over as Host to continue playing.',
            });
          }
        },
        onMessage: handleIncomingMessage,
        onError: (err) => {
          set({ transportError: err });
        },
      }
    );

    if (typeof window !== 'undefined') {
      const hashUrl = buildInviteUrl(roomId, passphrase, false);
      const hashOnly = hashUrl.slice(hashUrl.indexOf('#'));
      if (window.location.hash !== hashOnly) {
        window.history.replaceState(null, '', hashOnly);
      }

      roomRuntime.relayPollTimer = window.setInterval(() => {
        if (!roomRuntime.transport) return;
        const nextHealth = roomRuntime.transport.getRelayHealth();
        const stateNow = get();
        const prev = stateNow.relayHealth;
        if (nextHealth.connected !== prev.connected || nextHealth.total !== prev.total) {
          set({ relayHealth: nextHealth });
        }

        const nowTs = Date.now();
        const typingEntries = Object.entries(stateNow.typingPeers);
        if (typingEntries.some(([, info]) => nowTs - info.updatedAt > TYPING_TTL_MS)) {
          const pruned: Record<string, TypingPeerInfo> = {};
          for (const [k, info] of typingEntries) {
            if (nowTs - info.updatedAt <= TYPING_TTL_MS) {
              pruned[k] = info;
            }
          }
          set({ typingPeers: pruned });
        }
      }, 1500);

      if (role === 'host') {
      }
    }
  };

  // Subscribe to ONNX RAG & ONNX LLM Web Worker progress/ready events
  subscribeRagWorkerStatus((status) => {
    set({ ragWorkerStatus: status });
    if (status.state === 'ready') {
      syncSelfCapabilities();
    }
  });

  subscribeOnnxLlmStatus((status) => {
    set({ onnxLlmStatus: status });
    if (status.state === 'ready') {
      syncSelfCapabilities();
    }
  });

  subscribeDecisionWorkerStatus((status) => {
    set({ decisionWorkerStatus: status });
    if (status.state === 'ready') {
      syncSelfCapabilities();
    }
  });

  // Hydrate any IndexedDB-offloaded scene artwork across saved campaigns in the background
  if (typeof window !== 'undefined' && Object.keys(initialSavedRooms).length > 0) {
    void Promise.all(
      Object.entries(initialSavedRooms).map(async ([id, rec]) => {
        const hydrated = await hydrateRoomMediaFromStorage(rec);
        return [id, hydrated] as const;
      })
    )
      .then((pairs) => {
        const hydratedMap: Record<string, RoomRecord> = {};
        for (const [id, rec] of pairs) hydratedMap[id] = rec;
        set((s) => {
          const activeHydrated = s.roomId ? hydratedMap[s.roomId] : undefined;
          return {
            savedRooms: { ...hydratedMap, ...s.savedRooms },
            ...(activeHydrated && s.world
              ? {
                  entries: s.entries.map((e) => {
                    if (!e.imageDataUrl?.startsWith('idb://')) return e;
                    const match = activeHydrated.entries.find((he) => he.id === e.id);
                    return match?.imageDataUrl ? { ...e, imageDataUrl: match.imageDataUrl } : e;
                  }),
                  world:
                    s.world.campaignMap && activeHydrated.world.campaignMap
                      ? {
                          ...s.world,
                          campaignMap: {
                            ...s.world.campaignMap,
                            nodes: s.world.campaignMap.nodes.map((n) => {
                              if (!n.imageDataUrl?.startsWith('idb://')) return n;
                              const match = activeHydrated.world.campaignMap?.nodes.find(
                                (hn) => hn.id === n.id
                              );
                              return match?.imageDataUrl
                                ? { ...n, imageDataUrl: match.imageDataUrl }
                                : n;
                            }),
                          },
                        }
                      : s.world,
                }
              : {}),
          };
        });
      })
      .catch(() => {});
  }

  return {
    accounts: initialAccounts,
    activeAccountId: initialActiveAccountId,
    pendingInvite: initialPendingInvite,
    autoResumeRoomId: initialAutoResumeRoomId,

    soundEnabled: loadSoundEnabled(),
    uiSettings: loadUiSettings(),
    toasts: [],

    llmSettings: (() => {
      const loaded = loadLlmSettings();
      if (loaded.provider === 'engine-only' && !isDebugModeEnabled()) {
        const healed: LlmSettings = { ...loaded, provider: 'horde' };
        saveLlmSettings(healed);
        return healed;
      }
      return loaded;
    })(),
    availableModels: [],
    loadingModels: false,
    modelLoadError: null,
    hordeAccountStatus: null,
    checkingHordeAccount: false,

    imageSettings: loadImageSettings(),
    availableImageModels: [],
    loadingImageModels: false,
    imageModelLoadError: null,

    ragSettings: loadRagSettings(),
    ragWorkerStatus: getRagWorkerStatus(),
    decisionSettings: loadDecisionSettings(),
    decisionWorkerStatus: getDecisionWorkerStatus(),
    onnxLlmStatus: getOnnxLlmStatus(),

    savedRooms: initialSavedRooms,

    roomId: null,
    passphrase: '',
    role: null,
    selfPeerId: '',
    hostPeerId: null,
    aiRunnerPeerId: null,
    roomCreatedAt: 0,
    connectionState: 'disconnected',
    synced: false,
    hostDisconnected: false,
    connectedPeerIds: [],
    onlineAccountIds: [],
    relayHealth: { connected: 0, total: 0 },
    typingPeers: {},
    transportError: null,
    storageWarning: null,

    computePolicy: DEFAULT_COMPUTE_POLICY,
    peerCapabilities: {},
    lastRagMeta: null,
    lastLlmTelemetry: null,
    lastImageTelemetry: null,

    world: null,
    participants: {},
    roundState: EMPTY_ROUND,
    entries: [],
    lastSeq: 0,
    aiStatus: IDLE_AI,
    imageStatus: IDLE_IMAGE,
    interruptedLlm: null,
    interruptedImage: null,
    pendingLocalRoll: null,
    activeDiceEvent: null,

    toggleSound: () => {
      const next = !get().soundEnabled;
      saveSoundEnabled(next);
      set({ soundEnabled: next });
      if (next) {
        playSoundEffect('turn', true);
      }
      get().pushToast({
        variant: 'info',
        title: next ? 'Sound effects enabled' : 'Sound effects muted',
        durationMs: 2200,
      });
    },

    updateUiSettings: (patch) => {
      const next: UiSettings = { ...get().uiSettings, ...patch };
      saveUiSettings(next);
      set({ uiSettings: next });
    },

    pushToast: ({ variant, title, description, durationMs = 4500 }) => {
      const now = Date.now();
      const existingDup = get().toasts.find(
        (t) => t.title === title && t.description === description && now - t.createdAt < 3500
      );
      if (existingDup) return;
      const id = createId();
      const toast: ToastItem = {
        id,
        variant,
        title,
        description,
        createdAt: now,
      };
      set((s) => ({
        toasts: [...s.toasts.slice(-4), toast],
      }));
      if (typeof window !== 'undefined' && durationMs > 0) {
        const timer = window.setTimeout(() => {
          roomRuntime.toastTimers.delete(id);
          get().dismissToast(id);
        }, durationMs);
        roomRuntime.toastTimers.set(id, timer);
      }
    },

    dismissToast: (id) => {
      const timer = roomRuntime.toastTimers.get(id);
      if (timer !== undefined && typeof window !== 'undefined') {
        window.clearTimeout(timer);
        roomRuntime.toastTimers.delete(id);
      }
      set((s) => ({
        toasts: s.toasts.filter((t) => t.id !== id),
      }));
    },

    createLocalAccount: ({ handle, characterName, persona, color, avatarDataUrl }) => {
      const cleanHandle = handle.trim().replace(/^@+/, '');
      const cleanChar = characterName?.trim();
      const cleanPersona = persona?.trim();
      const account: LocalAccount = {
        id: createId(),
        handle: cleanHandle,
        ...(cleanChar ? { characterName: cleanChar } : {}),
        ...(cleanPersona ? { persona: cleanPersona } : {}),
        color: color || PLAYER_COLORS[0],
        ...(avatarDataUrl ? { avatarDataUrl } : {}),
        createdAt: Date.now(),
      };
      const nextAccounts = [...get().accounts, account];
      saveAccounts(nextAccounts);
      saveActiveAccountId(account.id);
      set({ accounts: nextAccounts, activeAccountId: account.id });
      return account;
    },

    selectLocalAccount: (accountId) => {
      if (!get().accounts.some((a) => a.id === accountId)) return;
      saveActiveAccountId(accountId);
      set({ activeAccountId: accountId });
    },

    updateActiveAccount: (patch) => {
      const state = get();
      if (!state.activeAccountId) return;
      const nextAccounts = state.accounts.map((a) =>
        a.id === state.activeAccountId
          ? {
              ...a,
              ...patch,
              handle:
                patch.handle !== undefined ? patch.handle.trim().replace(/^@+/, '') : a.handle,
            }
          : a
      );
      saveAccounts(nextAccounts);
      set({ accounts: nextAccounts });

      const fresh = get();
      if (fresh.roomId && fresh.role && fresh.selfPeerId) {
        const updatedChar = buildSelfCharacter(fresh.selfPeerId, fresh.role);
        set((s) => ({
          participants: {
            ...s.participants,
            [updatedChar.accountId]: updatedChar,
          },
        }));
        persistCurrentRoom();
        broadcast({ type: 'PROFILE_UPDATE', profile: updatedChar });
      }
    },

    deleteLocalAccount: (accountId) => {
      const nextAccounts = get().accounts.filter((a) => a.id !== accountId);
      const nextActive =
        get().activeAccountId === accountId ? (nextAccounts[0]?.id ?? null) : get().activeAccountId;
      saveAccounts(nextAccounts);
      saveActiveAccountId(nextActive);
      set({ accounts: nextAccounts, activeAccountId: nextActive });
    },

    signOutLocalAccount: () => {
      saveActiveAccountId(null);
      clearUrlHash();
      set({ activeAccountId: null, pendingInvite: null, autoResumeRoomId: null });
    },

    dismissPendingInvite: () => {
      clearUrlHash();
      set({ pendingInvite: null });
    },

    completeSessionCharacter: ({
      name,
      gender = 'male',
      occupation = 'ranger',
      persona,
      stats,
      primitives,
      entryAfflictions,
      traits,
      gear,
      abilities,
      wishSummary,
      fateTokens,
    }) => {
      const state = get();
      if (!state.roomId || !state.role) return;
      const acct = getActiveAccount(state);
      const accountId = acct?.id || state.selfPeerId;
      if (!accountId) return;

      const cleanName = name.trim() || acct?.handle || 'Adventurer';
      const cleanPersona = persona.trim();
      const safePrimitives = primitives
        ? clampCharacterPrimitives(primitives, 16)
        : derivePrimitivesFromLegacyStats(clampCharacterStats(stats));
      const safeStats = primitives
        ? deriveLegacyStatsFromPrimitives(safePrimitives)
        : clampCharacterStats(stats);
      const existing = state.participants[accountId];
      const freshBody = createHealthyBody();
      const freshNeeds = createInitialNeeds();
      const freshSkills = createInitialSkills(occupation);
      const startNodeId = state.world?.campaignMap?.nodes[0]?.id || 'node-start';

      const profile: CharacterProfile = {
        accountId,
        peerId: existing?.peerId || state.selfPeerId || '',
        handle: acct?.handle || existing?.handle || 'player',
        name: cleanName,
        gender,
        occupation,
        currentNodeId: startNodeId,
        persona: cleanPersona,
        role: state.role,
        color: acct?.color || existing?.color || PLAYER_COLORS[0],
        avatarDataUrl: acct?.avatarDataUrl ?? existing?.avatarDataUrl,
        // PZ-style 0..100% body integrity derived from the 17 anatomical parts (never flat fantasy HP)
        hp: Math.round(freshBody.overallHealth),
        maxHp: 100,
        energy: 100,
        maxEnergy: 100,
        condition: 'Healthy',
        body: freshBody,
        needs: freshNeeds,
        bodyTempC: 37.0,
        customMeters: ensureCharacterMeters(undefined, state.world?.schema),
        wallet: state.world?.schema?.currency?.startingBalance ?? 40,
        skills: freshSkills,
        primitives: safePrimitives,
        ...(entryAfflictions && entryAfflictions.length > 0 ? { entryAfflictions } : {}),
        stats: safeStats,
        traits,
        fateTokens:
          typeof fateTokens === 'number'
            ? Math.max(0, Math.round(fateTokens))
            : state.world?.schema?.fateToken?.startingCount ?? 3,
        setupComplete: true,
        inventory: gear.map((g) => g.name),
        gear,
        abilities,
      };

      const isAlreadyOnline = state.onlineAccountIds.includes(accountId);
      const nextOnline =
        state.role === 'host' && !isAlreadyOnline
          ? [...state.onlineAccountIds, accountId]
          : state.onlineAccountIds;

      // Bind any `startsWithPlayer` starting companions (seeded with '__host__') to the host's real accountId
      let boundWorld = state.world;
      if (state.role === 'host' && boundWorld?.npcs?.some((n) => n.followingAccountId === '__host__')) {
        boundWorld = {
          ...boundWorld,
          npcs: boundWorld.npcs.map((n) =>
            n.followingAccountId === '__host__'
              ? {
                  ...n,
                  followingAccountId: accountId,
                  metByAccount: { ...(n.metByAccount ?? {}), [accountId]: true },
                  nameKnownByAccount: { ...(n.nameKnownByAccount ?? {}), [accountId]: true },
                  trustByAccount: { ...(n.trustByAccount ?? {}), [accountId]: n.trust ?? 50 },
                }
              : n
          ),
        };
      }

      set((s) => ({
        ...(boundWorld !== state.world ? { world: boundWorld } : {}),
        participants: {
          ...s.participants,
          [accountId]: profile,
        },
        onlineAccountIds: nextOnline,
      }));

      if (state.role === 'host') {
        persistCurrentRoom();
        if (boundWorld && boundWorld !== state.world) {
          broadcast({ type: 'WORLD_UPDATE', world: boundWorld });
        }
        broadcast({ type: 'PROFILE_UPDATE', profile });
        syncHostPresenceAndQueue(false);
        if (wishSummary) {
          const isMidCampaignRespawn = state.entries.length > 2;
          const startTitle =
            state.world?.campaignMap?.nodes[0]?.title || state.world?.location || 'the starting area';
          commitEntryAsHost({
            id: createId(),
            seq: get().lastSeq + 1,
            kind: 'system',
            authorPeerId: state.selfPeerId || 'host',
            authorAccountId: accountId,
            authorHandle: profile.handle,
            authorName: profile.name,
            content: isMidCampaignRespawn
              ? `NEW SURVIVOR ARRIVAL at ${startTitle}: ${profile.name} (${profile.occupation || 'survivor'}) just arrived here — weave a grounded 2-sentence entrance explaining why they are passing through or taking shelter here. (${wishSummary})`
              : `${profile.name} entered the session — ${wishSummary}`,
            timestamp: Date.now(),
          });
        }
        if (state.world && !profile.avatarDataUrl) {
          queueBackgroundCharacterPortraitAsHost(profile, state.world);
        }
      } else if (state.hostPeerId) {
        broadcast(
          {
            type: 'HELLO',
            profile,
            lastSeq: get().lastSeq,
          },
          state.hostPeerId
        );
      }
    },

    spendFateToken: () => {
      const state = get();
      if (!state.roomId || !state.role) return false;
      const acct = getActiveAccount(state);
      const accountId = acct?.id || state.selfPeerId;
      if (!accountId) return false;
      const existing = state.participants[accountId];
      if (!existing) return false;
      const current = existing.fateTokens ?? state.world?.schema?.fateToken?.startingCount ?? 3;
      if (current <= 0) return false;
      const updated: CharacterProfile = {
        ...existing,
        fateTokens: current - 1,
      };
      set((s) => ({
        participants: {
          ...s.participants,
          [accountId]: updated,
        },
      }));
      if (state.role === 'host') {
        persistCurrentRoom();
        broadcast({ type: 'PROFILE_UPDATE', profile: updated });
      } else if (state.hostPeerId) {
        broadcast({ type: 'PROFILE_UPDATE', profile: updated }, state.hostPeerId);
      }
      return true;
    },

    updateSelfSessionProfile: (patch) => {
      const state = get();
      if (!state.roomId || !state.role) return;
      const acct = getActiveAccount(state);
      const accountId = acct?.id || state.selfPeerId;
      if (!accountId) return;
      const existing = state.participants[accountId];
      if (!existing) return;

      const updated: CharacterProfile = {
        ...existing,
        ...patch,
      };

      set((s) => ({
        participants: {
          ...s.participants,
          [accountId]: updated,
        },
      }));

      // Keep account-level color/avatar in sync when edited without leaking session name/persona onto account
      if (state.activeAccountId && (patch.color !== undefined || patch.avatarDataUrl !== undefined)) {
        const nextAccounts = state.accounts.map((a) =>
          a.id === state.activeAccountId
            ? {
                ...a,
                ...(patch.color !== undefined ? { color: patch.color } : {}),
                ...(patch.avatarDataUrl !== undefined ? { avatarDataUrl: patch.avatarDataUrl } : {}),
              }
            : a
        );
        saveAccounts(nextAccounts);
        set({ accounts: nextAccounts });
      }

      if (state.role === 'host') {
        persistCurrentRoom();
      }
      broadcast({ type: 'PROFILE_UPDATE', profile: updated });
    },

    updateLlmSettings: (patch) => {
      const prev = get().llmSettings;
      const safePatch: Partial<LlmSettings> =
        patch.provider === 'engine-only' && !isDebugModeEnabled()
          ? { ...patch, provider: prev.provider === 'engine-only' ? 'horde' : prev.provider }
          : patch;
      const next: LlmSettings = { ...prev, ...safePatch };
      saveLlmSettings(next);

      const providerChanged = prev.provider !== next.provider;
      const baseChanged = prev.openaiBaseUrl !== next.openaiBaseUrl;
      const keyChanged = prev.hordeApiKey !== next.hordeApiKey;
      if (
        providerChanged ||
        prev.hordeFastMode !== next.hordeFastMode ||
        JSON.stringify(prev.hordeModels) !== JSON.stringify(next.hordeModels)
      ) {
        roomRuntime.stickyHordeModel = null;
      }
      set({
        llmSettings: next,
        ...(providerChanged || baseChanged ? { availableModels: [], modelLoadError: null } : {}),
        ...(keyChanged ? { hordeAccountStatus: null } : {}),
      });

      const state = get();
      if (state.roomId) {
        syncSelfCapabilities();
        if (state.role === 'host' && state.world) {
          const label = getActiveModelLabel(next);
          if (state.world.activeModelLabel !== label) {
            get().updateWorld({ activeModelLabel: label });
          }
        }
      }
    },

    refreshModels: async () => {
      if (get().loadingModels) return;
      set({ loadingModels: true, modelLoadError: null });
      try {
        const models = await fetchAvailableModels(get().llmSettings);
        set({ availableModels: models, loadingModels: false });
      } catch (err) {
        set({
          loadingModels: false,
          modelLoadError: err instanceof Error ? err.message : 'Failed to load models.',
        });
      }
    },

    checkHordeAccount: async () => {
      if (get().checkingHordeAccount) return;
      set({ checkingHordeAccount: true });
      try {
        const info = await fetchHordeUserInfo(get().llmSettings.hordeApiKey);
        set({ hordeAccountStatus: info, checkingHordeAccount: false });
        syncSelfCapabilities();
        get().pushToast({
          variant: 'success',
          title: `AI Horde: ${info.username}`,
          description: info.anonymous
            ? 'Using free anonymous tier (00000).'
            : `${info.kudos.toLocaleString()} kudos available.`,
        });
      } catch (err) {
        set({ checkingHordeAccount: false });
        get().pushToast({
          variant: 'error',
          title: 'Horde key check failed',
          description: err instanceof Error ? err.message : 'Could not verify key.',
        });
      }
    },

    warmupOnnxLlm: async () => {
      const { onnxModel, onnxDtype } = get().llmSettings;
      const modelId = onnxModel.trim() || 'onnx-community/Qwen2.5-0.5B-Instruct';
      try {
        await warmupOnnxLlmModel(modelId, onnxDtype || 'q4f16');
        syncSelfCapabilities();
        get().pushToast({
          variant: 'success',
          title: 'Local ONNX LLM ready',
          description: `${modelId} loaded in Web Worker and ready to serve the party.`,
        });
      } catch (err) {
        get().pushToast({
          variant: 'error',
          title: 'ONNX LLM failed to load',
          description: err instanceof Error ? err.message : 'Check model ID or browser memory.',
        });
      }
    },

    updateImageSettings: (patch) => {
      const prev = get().imageSettings;
      const next: ImageSettings = { ...prev, ...patch };
      saveImageSettings(next);

      const providerChanged = prev.provider !== next.provider;
      const baseChanged = prev.openaiBaseUrl !== next.openaiBaseUrl;
      set({
        imageSettings: next,
        ...(providerChanged || baseChanged
          ? { availableImageModels: [], imageModelLoadError: null }
          : {}),
      });
      syncSelfCapabilities();
    },

    refreshImageModels: async () => {
      if (get().loadingImageModels) return;
      set({ loadingImageModels: true, imageModelLoadError: null });
      try {
        const models = await fetchAvailableImageModels(get().imageSettings);
        set({ availableImageModels: models, loadingImageModels: false });
      } catch (err) {
        set({
          loadingImageModels: false,
          imageModelLoadError: err instanceof Error ? err.message : 'Failed to load image models.',
        });
      }
    },

    updateRagSettings: (patch) => {
      const next: RagSettings = { ...get().ragSettings, ...patch };
      saveRagSettings(next);
      set({ ragSettings: next });
      syncSelfCapabilities();
    },

    warmupRagModel: async () => {
      const modelId = get().ragSettings.onnxModel.trim() || 'TaylorAI/bge-micro-v2';
      try {
        await warmupOnnxRagModel(modelId);
        syncSelfCapabilities();
        get().pushToast({
          variant: 'success',
          title: 'ONNX RAG model ready',
          description: `${modelId} loaded in background Web Worker and cached locally.`,
        });
      } catch (err) {
        get().pushToast({
          variant: 'error',
          title: 'ONNX model failed to load',
          description: err instanceof Error ? err.message : 'Falling back to instant BM25.',
        });
      }
    },

    updateDecisionSettings: (patch) => {
      const next: DecisionSettings = { ...get().decisionSettings, ...patch };
      saveDecisionSettings(next);
      set({ decisionSettings: next });
      syncSelfCapabilities();
    },

    warmupDecisionModel: async () => {
      const modelId =
        get().decisionSettings.onnxModel.trim() || 'Xenova/mobilebert-uncased-mnli';
      try {
        await warmupOnnxDecisionModel(modelId);
        get().pushToast({
          variant: 'success',
          title: 'ONNX Decision model ready',
          description: `${modelId} loaded in background Web Worker and cached locally.`,
        });
      } catch (err) {
        get().pushToast({
          variant: 'error',
          title: 'ONNX Decision model failed to load',
          description: err instanceof Error ? err.message : 'Falling back to instant heuristics.',
        });
      }
    },

    setBalancingMode: (mode) => {
      const state = get();
      if (state.role !== 'host') return;
      const nextPolicy: ComputePolicy = {
        ...state.computePolicy,
        balancingMode: mode,
      };
      set({ computePolicy: nextPolicy });
      broadcastComputeStateAsHost();
      get().pushToast({
        variant: 'info',
        title: mode === 'auto' ? 'Auto-Balance enabled' : 'Manual Pin mode enabled',
        description:
          mode === 'auto'
            ? 'Text, Image, and RAG jobs dynamically balance across sharing players.'
            : 'Host pins specific players to Text, Image, and RAG roles.',
      });
    },

    pinComputeRole: (computeRole, accountId) => {
      const state = get();
      if (state.role !== 'host') return;
      const nextPolicy: ComputePolicy = {
        ...state.computePolicy,
        balancingMode: 'manual',
        ...(computeRole === 'llm' ? { pinnedLlmAccountId: accountId } : {}),
        ...(computeRole === 'image' ? { pinnedImageAccountId: accountId } : {}),
        ...(computeRole === 'rag' ? { pinnedRagAccountId: accountId } : {}),
      };
      set({ computePolicy: nextPolicy });
      broadcastComputeStateAsHost();
      const targetName = (accountId && state.participants[accountId]?.name) || 'Auto';
      get().pushToast({
        variant: 'success',
        title: `${computeRole.toUpperCase()} pinned to ${targetName}`,
      });
    },

    assignAiRunner: (accountId) => {
      const state = get();
      if (state.role !== 'host') return;
      const nextPolicy: ComputePolicy = {
        balancingMode: 'manual',
        pinnedLlmAccountId: accountId,
        pinnedImageAccountId: accountId,
        pinnedRagAccountId: accountId,
      };
      const target = state.participants[accountId];
      set({
        computePolicy: nextPolicy,
        aiRunnerPeerId: target?.peerId || state.selfPeerId,
      });
      broadcastComputeStateAsHost();
      if (target?.peerId) {
        broadcast({ type: 'AI_RUNNER_ASSIGN', aiRunnerPeerId: target.peerId });
      }
      get().pushToast({
        variant: 'success',
        title: `${target?.name || 'Player'} pinned as primary AI + RAG host`,
      });
    },

    createRoom: ({ roomId, passphrase = '', world }) => {
      const finalRoomId = (roomId?.trim() || generateRoomId()).toLowerCase();
      const now = Date.now();
      const opening = world.openingScene.trim();
      const initialEntries: StoryEntry[] = opening
        ? [
            {
              id: createId(),
              seq: 1,
              kind: 'gm',
              authorPeerId: 'gm',
              authorName: 'Chronicle',
              content: opening,
              timestamp: now,
              model: 'Opening Scene',
              roundNumber: undefined,
            },
          ]
        : [];

      const normalizedWorld = normalizeWorldConfig({
        ...world,
        goals: world.goals ?? world.schema?.goals ?? [],
        recurringBills: world.recurringBills ?? world.schema?.recurringBills ?? [],
        gmInstructions: world.gmInstructions.trim() || DEFAULT_GM_INSTRUCTIONS,
        activeModelLabel: getActiveModelLabel(get().llmSettings),
      });

      set({
        roomId: finalRoomId,
        passphrase: passphrase.trim(),
        role: 'host',
        pendingInvite: null,
        autoResumeRoomId: null,
        roomCreatedAt: now,
        synced: true,
        world: normalizedWorld,
        participants: {},
        roundState: EMPTY_ROUND,
        entries: initialEntries,
        lastSeq: initialEntries.length,
        aiStatus: IDLE_AI,
        imageStatus: IDLE_IMAGE,
        activeStagePings: [],
        showResumeRecap: false,
        lastRagMeta: null,
        transportError: null,
      });

      connectTransport(finalRoomId, passphrase.trim(), 'host');
      persistCurrentRoom();
      get().pushToast({
        variant: 'success',
        title: `Hosting "${normalizedWorld.title}"`,
        description: `Room ${finalRoomId} is live — ready to explore the Overworld.`,
      });

      // Non-blocking agentic AI Sector Map blueprint generation for Layers 1..3 (instant procedural map is already live!)
      if (normalizedWorld.campaignMap) {
        const baseMap = normalizedWorld.campaignMap;
        set((s) =>
          s.roomId === finalRoomId && s.world?.campaignMap
            ? {
                world: {
                  ...s.world,
                  campaignMap: { ...s.world.campaignMap, generating: true },
                },
              }
            : s
        );

        void generateCampaignMapWithAi({
          world: normalizedWorld,
          baseMap,
          settings: get().llmSettings,
        })
          .then((aiMap) => {
            const cur = get();
            if (cur.roomId !== finalRoomId || !cur.world?.campaignMap) return;
            // Preserve live visited/cleared/artwork flags on any node that players already interacted with
            const liveById = new Map(cur.world.campaignMap.nodes.map((n) => [n.id, n]));
            const mergedNodes = aiMap.nodes.map((n) => {
              const live = liveById.get(n.id);
              if (!live) return n;
              if (live.visited || live.cleared || live.imageDataUrl) {
                return { ...live };
              }
              return n;
            });
            const nextWorld: WorldConfig = {
              ...cur.world,
              campaignMap: {
                ...aiMap,
                activeNodeId: cur.world.campaignMap.activeNodeId,
                completed: cur.world.campaignMap.completed,
                generating: false,
                nodes: mergedNodes,
              },
            };
            set({ world: nextWorld });
            persistCurrentRoom();
            broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
          })
          .catch(() => {
            const cur = get();
            if (cur.roomId !== finalRoomId || !cur.world?.campaignMap) return;
            const nextWorld: WorldConfig = {
              ...cur.world,
              campaignMap: { ...cur.world.campaignMap, generating: false },
            };
            set({ world: nextWorld });
            persistCurrentRoom();
          });
      }
    },

    resumeSavedRoom: (roomId, passphrase = '') => {
      const stateBefore = get();
      const record = stateBefore.savedRooms[roomId];
      if (!record) return;

      const resolvedPassphrase = passphrase.trim() || record.passphrase?.trim() || '';
      const normalizedWorld = normalizeWorldConfig({
        ...record.world,
        activeModelLabel: getActiveModelLabel(stateBefore.llmSettings),
      });
      const normalizedParticipants = normalizeParticipantsMap(
        record.participants,
        normalizedWorld.ruleset
      );

      // Reconcile the active local account with their saved host character so Resume NEVER falsely re-opens SessionCharacterModal
      const activeAcct = getActiveAccount(stateBefore);
      if (activeAcct && !normalizedParticipants[activeAcct.id]) {
        const handleLower = activeAcct.handle.trim().toLowerCase();
        const matchedSaved =
          Object.values(normalizedParticipants).find(
            (p) => p.handle.trim().toLowerCase() === handleLower
          ) ??
          Object.values(normalizedParticipants).find((p) => p.role === 'host');

        if (matchedSaved) {
          delete normalizedParticipants[matchedSaved.accountId];
          normalizedParticipants[activeAcct.id] = {
            ...matchedSaved,
            accountId: activeAcct.id,
            handle: activeAcct.handle,
            setupComplete: true,
          };
        }
      } else if (activeAcct && normalizedParticipants[activeAcct.id]) {
        const curHost = normalizedParticipants[activeAcct.id];
        if (
          curHost.gear.length > 0 ||
          curHost.abilities.length > 0 ||
          Boolean(curHost.stats) ||
          (curHost.name.trim() && curHost.name.trim() !== 'Adventurer')
        ) {
          normalizedParticipants[activeAcct.id] = {
            ...curHost,
            setupComplete: true,
          };
        }
      }

      const pending = getPendingJobsForRoom(record.roomId);
      let recoveredLlm = pending.llm;
      const recoveredImage = pending.image;

      set({
        roomId: record.roomId,
        passphrase: resolvedPassphrase,
        role: 'host',
        pendingInvite: null,
        autoResumeRoomId: null,
        roomCreatedAt: record.createdAt,
        synced: true,
        world: normalizedWorld,
        participants: normalizedParticipants,
        roundState: record.roundState || EMPTY_ROUND,
        entries: record.entries || [],
        lastSeq: record.lastSeq || 0,
        aiStatus: IDLE_AI,
        imageStatus: IDLE_IMAGE,
        interruptedLlm: recoveredLlm,
        interruptedImage: recoveredImage,
        activeStagePings: [],
        showResumeRecap: (record.entries?.length ?? 0) >= 6,
        lastRagMeta: null,
        transportError: null,
      });

      connectTransport(record.roomId, resolvedPassphrase, 'host');
      persistCurrentRoom();

      // Ensure any IndexedDB-stored room artwork hydrates cleanly into live memory
      void hydrateRoomMediaFromStorage(record)
        .then((hydrated) => {
          const cur = get();
          if (cur.roomId !== record.roomId || !cur.world) return;
          const entryArtChanged = cur.entries.some((e) => e.imageDataUrl?.startsWith('idb://'));
          const nodeArtChanged = Boolean(
            cur.world.campaignMap?.nodes.some((n) => n.imageDataUrl?.startsWith('idb://'))
          );
          if (!entryArtChanged && !nodeArtChanged) return;
          set({
            entries: cur.entries.map((e) => {
              if (!e.imageDataUrl?.startsWith('idb://')) return e;
              const match = hydrated.entries.find((he) => he.id === e.id);
              return match?.imageDataUrl ? { ...e, imageDataUrl: match.imageDataUrl } : e;
            }),
            world:
              cur.world.campaignMap && hydrated.world.campaignMap
                ? {
                    ...cur.world,
                    campaignMap: {
                      ...cur.world.campaignMap,
                      nodes: cur.world.campaignMap.nodes.map((n) => {
                        if (!n.imageDataUrl?.startsWith('idb://')) return n;
                        const match = hydrated.world.campaignMap?.nodes.find(
                          (hn) => hn.id === n.id
                        );
                        return match?.imageDataUrl
                          ? { ...n, imageDataUrl: match.imageDataUrl }
                          : n;
                      }),
                    },
                  }
                : cur.world,
          });
        })
        .catch(() => {});

      // If an AI Horde text job was in flight within the last 15 min, try resuming it live!
      const canAutoResumeHorde =
        recoveredLlm &&
        recoveredLlm.provider === 'horde' &&
        recoveredLlm.hordeJobId &&
        Date.now() - recoveredLlm.startedAt < 15 * 60 * 1000;

      if (canAutoResumeHorde && recoveredLlm?.hordeJobId) {
        const hordeJobId = recoveredLlm.hordeJobId;
        const mode = recoveredLlm.mode || 'respond';
        const modelLabel = recoveredLlm.model || 'AI Horde';
        const selfAccountId = getActiveAccount(get())?.id || get().selfPeerId;

        get().pushToast({
          variant: 'info',
          title: `Resumed "${record.world.title}"`,
          description: 'Re-attaching to your in-flight AI Horde generation automatically...',
        });

        const abortController = new AbortController();
        roomRuntime.llmAbortController = abortController;
        roomRuntime.localLlmJobId = hordeJobId;
        set({ interruptedLlm: null });

        void resumeHordeTextJob({
          jobId: hordeJobId,
          hordeApiKey: get().llmSettings.hordeApiKey,
          modelLabel,
          signal: abortController.signal,
          onStatus: (st) => updateAndBroadcastAiStatus({ ...st, runnerName: 'Host (Resumed)' }),
        })
          .then((res) => {
            if (get().roomId !== record.roomId || roomRuntime.localLlmJobId !== hordeJobId) return;
            finalizeAiOutputAsHost({
              mode,
              rawText: res.text,
              model: res.model,
              runnerAccountId: selfAccountId,
            });
          })
          .catch((err) => {
            if (err instanceof DOMException && err.name === 'AbortError') {
              clearPendingJob(record.roomId, 'llm');
              updateAndBroadcastAiStatus(IDLE_AI);
              return;
            }
            const msg = err instanceof Error ? err.message : 'Previous AI Horde job could not be resumed.';
            updateAndBroadcastAiStatus(IDLE_AI);
            set({
              interruptedLlm: {
                ...recoveredLlm!,
                hordeJobId: undefined,
                reason: msg,
              },
            });
          })
          .finally(() => {
            if (roomRuntime.llmAbortController === abortController) roomRuntime.llmAbortController = null;
            if (roomRuntime.localLlmJobId === hordeJobId) roomRuntime.localLlmJobId = null;
          });
      } else if (recoveredLlm || recoveredImage) {
        get().pushToast({
          variant: 'warning',
          title: 'Interrupted generation detected',
          description: recoveredLlm?.partialText
            ? 'Partial GM output was recovered — keep, continue, or retry below.'
            : 'You can resume or dismiss the interrupted job below.',
        });
      } else {
        get().pushToast({
          variant: 'success',
          title: `Resumed "${record.world.title}"`,
          description: `Room ${record.roomId} is ready for players to reconnect.`,
        });
      }
    },

    joinRoomAsGuest: ({ roomId, passphrase = '' }) => {
      const cleanId = roomId.trim().toLowerCase();
      if (!cleanId) return;

      const existing = get().savedRooms[cleanId];
      const fallbackWorld = existing?.world
        ? normalizeWorldConfig(existing.world)
        : normalizeWorldConfig({
            ...WORLD_PRESETS[0].world,
            title: 'Connecting to Host...',
            gameMode: 'adventure',
            triggerMode: 'all_acted',
          });

      set({
        roomId: cleanId,
        passphrase: passphrase.trim(),
        role: 'guest',
        pendingInvite: null,
        autoResumeRoomId: null,
        roomCreatedAt: existing?.createdAt ?? Date.now(),
        synced: false,
        world: fallbackWorld,
        participants: normalizeParticipantsMap(existing?.participants),
        roundState: existing?.roundState || EMPTY_ROUND,
        entries: existing?.entries ?? [],
        lastSeq: existing?.lastSeq ?? 0,
        aiStatus: IDLE_AI,
        imageStatus: IDLE_IMAGE,
        activeStagePings: [],
        showResumeRecap: false,
        lastRagMeta: null,
        transportError: null,
      });

      connectTransport(cleanId, passphrase.trim(), 'guest');
    },

    takeOverAsHost: () => {
      const state = get();
      if (state.role !== 'guest' || !state.roomId || !state.world) return;
      const acct = getActiveAccount(state);
      const selfAccountId = acct?.id || state.selfPeerId;
      if (!selfAccountId) return;

      const updatedParticipants: Record<string, CharacterProfile> = {};
      for (const [id, p] of Object.entries(state.participants)) {
        updatedParticipants[id] = {
          ...p,
          role: id === selfAccountId ? 'host' : 'guest',
        };
      }
      if (!updatedParticipants[selfAccountId]) {
        updatedParticipants[selfAccountId] = buildSelfCharacter(state.selfPeerId, 'host');
      }

      roomRuntime.guestLostHost = false;
      roomRuntime.guestHadSynced = false;
      set({
        role: 'host',
        hostPeerId: state.selfPeerId,
        aiRunnerPeerId: state.selfPeerId,
        synced: true,
        hostDisconnected: false,
        connectionState: 'connected',
        participants: updatedParticipants,
        aiStatus: IDLE_AI,
        imageStatus: IDLE_IMAGE,
      });

      syncHostPresenceAndQueue(false);
      syncSelfCapabilities();
      persistCurrentRoom();

      // Start Host turn timer if needed
      if (typeof window !== 'undefined' && !roomRuntime.turnTimerInterval) {
      }

      // Broadcast authoritative SYNC_SNAPSHOT to any remaining connected peers
      const fresh = get();
      broadcast({
        type: 'SYNC_SNAPSHOT',
        hostPeerId: fresh.selfPeerId,
        aiRunnerPeerId: fresh.selfPeerId,
        world: fresh.world!,
        participants: fresh.participants,
        onlineAccountIds: fresh.onlineAccountIds,
        roundState: fresh.roundState,
        entries: fresh.entries,
        lastSeq: fresh.lastSeq,
        aiStatus: fresh.aiStatus,
        imageStatus: fresh.imageStatus,
        computePolicy: fresh.computePolicy,
        peerCapabilities: fresh.peerCapabilities,
        lastRagMeta: fresh.lastRagMeta,
        lastLlmTelemetry: fresh.lastLlmTelemetry,
        lastImageTelemetry: fresh.lastImageTelemetry,
      });

      commitEntryAsHost({
        id: createId(),
        seq: get().lastSeq + 1,
        kind: 'system',
        authorPeerId: fresh.selfPeerId,
        authorAccountId: selfAccountId,
        authorName: updatedParticipants[selfAccountId]?.name || 'Host',
        content: `${updatedParticipants[selfAccountId]?.name || 'A party member'} took over as Room Host — the campaign continues seamlessly!`,
        timestamp: Date.now(),
      });

      playSoundEffect('reconnected', get().soundEnabled);
      get().pushToast({
        variant: 'success',
        title: 'You are now the Room Host',
        description: `Campaign "${fresh.world!.title}" saved locally and synced to remaining peers.`,
        durationMs: 4800,
      });
    },

    leaveRoom: async () => {
      // Capture a compact 240x120 WebP preview thumbnail into IndexedDB before leaving
      const curState = get();
      if (curState.roomId && curState.savedRooms[curState.roomId]) {
        try {
          const {
            compressImageToCompactThumb,
            findSavedCampaignImageRef,
            renderRoomSnapshotThumb,
          } = await import('../services/storage/savePreview');
          const rec = curState.savedRooms[curState.roomId];
          const existingImg = findSavedCampaignImageRef(rec);
          const thumbRef = existingImg
            ? (await compressImageToCompactThumb(existingImg)) ?? renderRoomSnapshotThumb(rec)
            : renderRoomSnapshotThumb(rec);
          if (thumbRef) {
            const updatedRec = { ...rec, previewThumb: thumbRef };
            saveRoomRecord(updatedRec);
            set((s) => ({
              savedRooms: { ...s.savedRooms, [rec.roomId]: updatedRec },
            }));
          }
        } catch {
          // Non-fatal
        }
      }
      get().cancelGmGeneration();
      get().cancelImageGeneration();
      await roomRuntime.resetSession();
      clearUrlHash();
      set({
        roomId: null,
        passphrase: '',
        role: null,
        pendingInvite: null,
        autoResumeRoomId: null,
        hostPeerId: null,
        aiRunnerPeerId: null,
        connectionState: 'disconnected',
        synced: false,
        hostDisconnected: false,
        connectedPeerIds: [],
        onlineAccountIds: [],
        roundState: EMPTY_ROUND,
        relayHealth: { connected: 0, total: 0 },
        typingPeers: {},
        computePolicy: DEFAULT_COMPUTE_POLICY,
        peerCapabilities: {},
        lastRagMeta: null,
        lastLlmTelemetry: null,
        lastImageTelemetry: null,
        world: null,
        participants: {},
        entries: [],
        lastSeq: 0,
        aiStatus: IDLE_AI,
        imageStatus: IDLE_IMAGE,
        interruptedLlm: null,
        interruptedImage: null,
        pendingLocalRoll: null,
        activeDiceEvent: null,
        activeStagePings: [],
        showResumeRecap: false,
        transportError: null,
      });
    },

    deleteSavedRoom: (roomId) => {
      deleteRoomRecord(roomId);
      set((s) => {
        const next = { ...s.savedRooms };
        delete next[roomId];
        return { savedRooms: next };
      });
    },

    importSavedRoom: (rawJson) => {
      const record = parseImportedRoomJson(rawJson);
      saveRoomRecord(record);
      set((s) => ({
        savedRooms: { ...s.savedRooms, [record.roomId]: record },
      }));
      get().pushToast({
        variant: 'success',
        title: 'Campaign imported',
        description: `"${record.world.title}" added to your saved rooms.`,
      });
      return record;
    },

    purgeRoomImages: () => {
      const state = get();
      const record = makeRoomRecordFromState(state);
      if (!record || !state.world) return;
      const { record: cleaned, purgedCount, freedBytes } = purgeImagesFromRoomRecord(record);
      if (purgedCount === 0) return;

      set({
        world: cleaned.world,
        entries: cleaned.entries,
      });
      persistCurrentRoom();
      if (state.role === 'host') {
        broadcast({ type: 'WORLD_UPDATE', world: cleaned.world });
      }
      const freedKb = Math.max(1, Math.round(freedBytes / 1024));
      get().pushToast({
        variant: 'success',
        title: `Purged ${purgedCount} room image${purgedCount === 1 ? '' : 's'}`,
        description: `Freed ~${freedKb} KB while keeping all story prose, sheets, and map progress.`,
        durationMs: 4000,
      });
    },

    purgeAllSavedImages: () => {
      const state = get();
      const { rooms, purgedCount, freedBytes } = purgeAllSavedImagesFromStorage();
      let totalPurged = purgedCount;
      let totalFreed = freedBytes;

      // Also strip from live in-memory room state if currently inside a room
      const liveRecord = makeRoomRecordFromState(state);
      if (liveRecord && state.world) {
        const cleanedLive = purgeImagesFromRoomRecord(liveRecord);
        if (cleanedLive.purgedCount > 0) {
          if (totalPurged === 0) {
            totalPurged = cleanedLive.purgedCount;
            totalFreed = cleanedLive.freedBytes;
          }
          set({
            world: cleanedLive.record.world,
            entries: cleanedLive.record.entries,
            savedRooms: { ...rooms, [cleanedLive.record.roomId]: cleanedLive.record },
          });
          saveRoomRecord(cleanedLive.record);
          if (state.role === 'host') {
            broadcast({ type: 'WORLD_UPDATE', world: cleanedLive.record.world });
          }
        } else {
          set({ savedRooms: rooms });
        }
      } else {
        set({ savedRooms: rooms });
      }

      if (totalPurged > 0) {
        const freedKb = Math.max(1, Math.round(totalFreed / 1024));
        get().pushToast({
          variant: 'success',
          title: `Purged ${totalPurged} saved scene image${totalPurged === 1 ? '' : 's'}`,
          description: `Freed ~${freedKb} KB across localStorage. All text chronicles remain intact.`,
          durationMs: 4200,
        });
      }
    },

    kickParticipant: (accountId) => {
      const state = get();
      if (state.role !== 'host' || !state.roomId) return;
      const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
      if (accountId === selfAccountId) return;

      const target = state.participants[accountId];
      roomRuntime.kickedAccountIds.add(accountId);

      if (target?.peerId) {
        broadcast(
          { type: 'ROOM_REJECTED', reason: 'You were removed from this room by the Host.' },
          target.peerId
        );
        roomRuntime.peerToAccountMap.delete(target.peerId);
      }

      set((s) => ({
        connectedPeerIds: target?.peerId
          ? s.connectedPeerIds.filter((id) => id !== target.peerId)
          : s.connectedPeerIds,
      }));
      syncHostPresenceAndQueue(true);
      get().pushToast({
        variant: 'warning',
        title: `${target?.name || 'Player'} kicked`,
        description: 'Removed from the session and blocked from rejoining.',
      });
    },

    updateCharacterSheet: (accountId, patch) => {
      const state = get();
      if (state.role !== 'host') return;
      const existing = state.participants[accountId];
      if (!existing) return;

      const maxHp =
        patch.maxHp !== undefined ? Math.max(1, Math.min(99, patch.maxHp)) : existing.maxHp;
      const hp =
        patch.hp !== undefined
          ? Math.max(0, Math.min(maxHp, patch.hp))
          : Math.min(existing.hp, maxHp);
      const maxEnergy =
        patch.maxEnergy !== undefined
          ? Math.max(1, Math.min(20, patch.maxEnergy))
          : existing.maxEnergy;
      const energy =
        patch.energy !== undefined
          ? Math.max(0, Math.min(maxEnergy, patch.energy))
          : Math.min(existing.energy, maxEnergy);

      let nextGear = patch.gear ?? existing.gear;
      let nextInventory = patch.inventory ?? existing.inventory;
      if (patch.gear && !patch.inventory) {
        nextInventory = patch.gear.map((g) => g.name);
      } else if (patch.inventory && !patch.gear) {
        nextGear = upgradeLegacyInventory(patch.inventory);
      }

      const updated: CharacterProfile = {
        ...existing,
        ...patch,
        maxHp,
        hp,
        maxEnergy,
        energy,
        gear: nextGear,
        inventory: nextInventory,
      };

      set((s) => ({
        participants: {
          ...s.participants,
          [accountId]: updated,
        },
      }));
      persistCurrentRoom();
      broadcast({ type: 'PROFILE_UPDATE', profile: updated });
    },

    summarizeStoryToMemory: async () => {
      const state = get();
      if (state.role !== 'host' || !state.roomId || !state.world) return;
      await dispatchAiJobAsHost('digest');
    },

    submitEntry: (kind, content, options) => {
      const clean = content.trim();
      if (kind !== 'pass' && !clean) return;
      const state = get();
      if (!state.roomId || !state.role) return;

      if (clean.toLowerCase() === '/gm') {
        void get().triggerGm('respond');
        return;
      }

      if (state.role === 'host') {
        const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
        processSubmissionAsHost({
          accountId: selfAccountId,
          peerId: state.selfPeerId,
          kind,
          content: clean,
          forceRoll: options?.forceRoll,
          diceId: options?.diceId,
          diceCount: options?.diceCount,
          calledNumber: options?.calledNumber,
          sweetSpot: options?.sweetSpot,
          throwVector: options?.throwVector,
          missConsequence: options?.missConsequence,
          semanticHarmHint: options?.semanticHarmHint,
          semanticActionIntent: options?.semanticActionIntent,
          usedItemId: options?.usedItemId,
          usedAbilityId: options?.usedAbilityId,
          targetLabel: options?.targetLabel,
          targetAccountId: options?.targetAccountId,
        });
      } else {
        broadcast(
          {
            type: 'ENTRY_SUBMIT',
            clientMsgId: createId(),
            kind,
            content: clean,
            ...(options?.forceRoll ? { forceRoll: true } : {}),
            ...(options?.diceId ? { diceId: options.diceId } : {}),
            ...(options?.diceCount ? { diceCount: options.diceCount } : {}),
            ...(options?.calledNumber !== undefined ? { calledNumber: options.calledNumber } : {}),
            ...(options?.sweetSpot ? { sweetSpot: options.sweetSpot } : {}),
            ...(options?.throwVector ? { throwVector: options.throwVector } : {}),
            ...(options?.missConsequence ? { missConsequence: options.missConsequence } : {}),
            ...(options?.semanticHarmHint ? { semanticHarmHint: options.semanticHarmHint } : {}),
            ...(options?.semanticActionIntent
              ? { semanticActionIntent: options.semanticActionIntent }
              : {}),
            ...(options?.usedItemId ? { usedItemId: options.usedItemId } : {}),
            ...(options?.usedAbilityId ? { usedAbilityId: options.usedAbilityId } : {}),
            ...(options?.targetLabel ? { targetLabel: options.targetLabel } : {}),
            ...(options?.targetAccountId ? { targetAccountId: options.targetAccountId } : {}),
          },
          state.hostPeerId ?? undefined
        );
      }
    },

    openRollTray: (roll) => set({ pendingLocalRoll: roll }),
    closeRollTray: () => set({ pendingLocalRoll: null }),
    clearActiveDiceEvent: () => set({ activeDiceEvent: null }),

    editEntry: (id, content) => {
      const state = get();
      if (state.role !== 'host') return;
      const clean = content.trim();
      if (!clean) return;
      const editedAt = Date.now();

      set((s) => ({
        entries: s.entries.map((e) => (e.id === id ? { ...e, content: clean, editedAt } : e)),
      }));
      persistCurrentRoom();
      broadcast({ type: 'ENTRY_UPDATE', id, content: clean, editedAt });
    },

    rewindFromSeq: (fromSeq) => {
      const state = get();
      if (state.role !== 'host') return;

      // Abort any in-flight GM generation so it cannot land on top of the rewound timeline
      if (state.aiStatus.state === 'queued' || state.aiStatus.state === 'generating') {
        pendingGmRespondAfterFinish = false;
        roomRuntime.activeLlmAttempt = null;
        if (roomRuntime.llmAbortController) {
          roomRuntime.llmAbortController.abort();
          roomRuntime.llmAbortController = null;
        }
        updateAndBroadcastAiStatus(IDLE_AI);
      }

      const kept = state.entries.filter((e) => e.seq < fromSeq);
      const lastSeq = kept.reduce((max, e) => Math.max(max, e.seq), 0);
      set({ entries: kept, lastSeq });
      persistCurrentRoom();
      broadcast({ type: 'ENTRY_DELETE_FROM', fromSeq });
    },

    updateWorld: (patch) => {
      const state = get();
      if (state.role !== 'host' || !state.world) return;
      const updated = normalizeWorldConfig({ ...state.world, ...patch });

      set({ world: updated });
      persistCurrentRoom();
      broadcast({ type: 'WORLD_UPDATE', world: updated });
    },

    travelToMapNode: (nodeId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      const aiBusy = state.aiStatus.state === 'queued' || state.aiStatus.state === 'generating';
      if (aiBusy) return;

      if (state.role === 'guest') {
        broadcast({ type: 'MAP_TRAVEL_REQUEST', nodeId }, state.hostPeerId ?? undefined);
        return;
      }

      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyPlayerTravelAsHost(myAcctId, nodeId);
    },

    assistAlly: (targetAccountId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'ASSIST_ALLY_REQUEST', targetAccountId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyAssistAsHost(myAcctId, targetAccountId);
    },

    transferItemToAlly: (itemId, targetAccountId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast(
          { type: 'ITEM_TRANSFER_REQUEST', itemId, targetAccountId },
          state.hostPeerId ?? undefined
        );
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyItemTransferAsHost(myAcctId, itemId, targetAccountId);
    },

    treatBodyWoundAction: ({ targetAccountId, partId, action, itemId }) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast(
          { type: 'TREAT_WOUND_REQUEST', targetAccountId, partId, action, itemId },
          state.hostPeerId ?? undefined
        );
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyTreatWoundAsHost(myAcctId, targetAccountId, partId, action, itemId);
    },

    toggleEquipItemAction: (itemId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'TOGGLE_EQUIP_REQUEST', itemId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyToggleEquipAsHost(myAcctId, itemId);
    },

    consumeItemAction: (itemId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'CONSUME_ITEM_REQUEST', itemId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyConsumeItemAsHost(myAcctId, itemId);
    },

    tearClothingAction: (itemId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'TEAR_CLOTHING_REQUEST', itemId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyTearClothingAsHost(myAcctId, itemId);
    },

    craftRecipeAction: (recipeId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'CRAFT_RECIPE_REQUEST', recipeId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyCraftRecipeAsHost(myAcctId, recipeId);
    },

    inspectRoomAction: (featureId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'INSPECT_ROOM_REQUEST', featureId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyInspectRoomAsHost(myAcctId, featureId);
    },

    scavengeRoomAction: () => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'SCAVENGE_ROOM_REQUEST' }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyScavengeRoomAsHost(myAcctId);
    },

    unlockExitAction: (toNodeId, keyItemId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'UNLOCK_EXIT_REQUEST', toNodeId, keyItemId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyUnlockExitAsHost(myAcctId, toNodeId, keyItemId);
    },

    lootCorpseAction: (corpseId, itemId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'LOOT_CORPSE_REQUEST', corpseId, itemId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyLootCorpseAsHost(myAcctId, corpseId, itemId);
    },

    respawnNewSurvivorAction: () => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'RESPAWN_SURVIVOR_REQUEST' }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyRespawnSurvivorAsHost(myAcctId);
    },

    tradeWithNpcAction: (npcId, mode, itemId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'NPC_TRADE_REQUEST', npcId, mode, itemId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyNpcTradeAsHost(myAcctId, npcId, mode, itemId);
    },

    recruitNpcAction: (npcId, dismiss = false) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'NPC_RECRUIT_REQUEST', npcId, dismiss }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyNpcRecruitAsHost(myAcctId, npcId, dismiss);
    },

    giveGiftToNpcAction: (npcId, itemId) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world || !actor) return;
      const npc = (state.world.npcs ?? []).find((n) => n.id === npcId);
      if (!npc) return;

      const res = giveGiftToNpc({ actor, npc, itemId });
      if (!res.ok) {
        get().pushToast({ variant: 'error', title: 'Gift failed', description: res.error || '' });
        return;
      }

      const nextNpcs = revealNpcNameForActor(
        (state.world.npcs ?? []).map((n) => (n.id === npcId ? res.updatedNpc : n)),
        npcId,
        actor.accountId
      ).npcs;
      const nextParticipants = { ...state.participants, [actor.accountId]: res.updatedActor };
      let nextWorld: WorldConfig = { ...state.world, npcs: nextNpcs };

      // Re-evaluate goals immediately so gift/delivery/marriage goals trigger right away!
      const curGoals = nextWorld.goals ?? nextWorld.schema?.goals ?? [];
      if (curGoals.length > 0) {
        const goalEval = evaluateWorldGoals({
          goals: curGoals,
          world: nextWorld,
          participants: Object.values(nextParticipants),
          clock: nextWorld.clock,
        });
        nextWorld = { ...nextWorld, goals: goalEval.goals };
        for (const t of goalEval.toasts) {
          get().pushToast({ variant: t.variant, title: t.title, description: t.description, durationMs: 4800 });
        }
      }

      set({ participants: nextParticipants, world: nextWorld });
      broadcast({ type: 'PROFILE_UPDATE', profile: res.updatedActor });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      persistCurrentRoom();
      get().pushToast({
        variant: res.reaction === 'disliked' ? 'warning' : 'success',
        title: res.reaction === 'proposal' ? `💍 Married ${npc.name}!` : `Gift to ${npc.name}`,
        description: res.summary,
        durationMs: 4500,
      });
      if (state.role === 'host') {
        commitEntryAsHost({
          id: createId(),
          seq: get().lastSeq + 1,
          kind: 'action',
          authorPeerId: actor.peerId || 'gm',
          authorAccountId: actor.accountId,
          authorName: actor.name,
          content: res.summary,
          timestamp: Date.now(),
          roundNumber: undefined,
          cardMeta: {
            cardType: 'action_beat',
            actionCategory: res.reaction === 'proposal' ? 'intimate' : 'gift',
            emoji: res.reaction === 'proposal' ? '💍' : '🎁',
            targetName: npc.name,
          },
        });
      }
    },

    requestNpcServiceAction: (npcId, serviceKind) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world || !actor || actor.body?.deceased || !state.world.npcs) return;

      const myNodeId = getPlayerNodeId(state.world.campaignMap, actor);
      const clockTotal = state.world.clock?.totalMinutes ?? 600;
      const res = executeNpcRoomService({
        actor,
        npcs: state.world.npcs,
        npcId,
        serviceKind,
        playerNodeId: myNodeId,
        clockTotalMinutes: clockTotal,
        currency: state.world.schema?.currency,
      });
      if (!res.ok) {
        get().pushToast({
          variant: 'warning',
          title: serviceKind === 'medical' ? 'Medical service unavailable' : 'Repair unavailable',
          description: res.error || 'Cannot perform service right now.',
          durationMs: 3800,
        });
        return;
      }

      const namedNpcs = revealNpcNameForActor(res.npcs, npcId, actor.accountId).npcs;
      let worldWithNoise: WorldConfig = { ...state.world, npcs: namedNpcs };
      if (res.noiseAdded > 0 && worldWithNoise.campaignMap) {
        worldWithNoise = {
          ...worldWithNoise,
          campaignMap: {
            ...worldWithNoise.campaignMap,
            nodes: worldWithNoise.campaignMap.nodes.map((n) =>
              n.id === myNodeId
                ? { ...n, noiseLevel: Math.min(100, (n.noiseLevel ?? 0) + res.noiseAdded) }
                : n
            ),
          },
        };
      }

      const sim = advanceSimulationTime({
        world: worldWithNoise,
        participants: { ...state.participants, [res.actor.accountId]: res.actor },
        minutes: res.minutesSpent,
      });
      for (const t of sim.toasts) get().pushToast(t);

      set({ participants: sim.participants, world: sim.world });
      broadcast({ type: 'PROFILE_UPDATE', profile: sim.participants[res.actor.accountId] });
      broadcast({ type: 'WORLD_UPDATE', world: sim.world });
      persistCurrentRoom();
      get().pushToast({
        variant: 'success',
        title: serviceKind === 'medical' ? '🩹 Field Treatment Complete' : '🔧 Gear Repaired',
        description: res.summary,
        durationMs: 4200,
      });
      if (state.role === 'host') {
        commitEntryAsHost({
          id: createId(),
          seq: get().lastSeq + 1,
          kind: 'action',
          authorPeerId: actor.peerId || 'gm',
          authorAccountId: actor.accountId,
          authorName: actor.name,
          content: res.summary,
          timestamp: Date.now(),
          elapsedMinutes: res.minutesSpent,
          roundNumber:
            undefined,
        });
      }
    },

    spendForecastMeterCostAction: () => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      const costDef = state.world?.schema?.forecastAccess?.meterCost;
      if (!state.world || !actor || !costDef || costDef.cost <= 0) return true;
      const meterDef = state.world.schema?.meters?.find((m) => m.id === costDef.meterId);
      if (!meterDef) return true;
      const cur = actor.customMeters?.[meterDef.id] ?? meterDef.initial;
      if (cur < costDef.cost) {
        get().pushToast({
          variant: 'warning',
          title: `Not enough ${meterDef.label}`,
          description: `Needs ${costDef.cost} ${meterDef.label} (have ${Math.round(cur)}).`,
          durationMs: 3600,
        });
        return false;
      }
      const nextVal = Math.max(meterDef.min, cur - costDef.cost);
      const updatedActor: CharacterProfile = {
        ...actor,
        customMeters: { ...(actor.customMeters ?? {}), [meterDef.id]: nextVal },
      };
      set((s) => ({
        participants: { ...s.participants, [actor.accountId]: updatedActor },
      }));
      broadcast({ type: 'PROFILE_UPDATE', profile: updatedActor });
      persistCurrentRoom();
      return true;
    },

    workJobShiftAction: (jobId) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world || !actor) return;
      const job = (state.world.schema?.jobs ?? []).find((j) => j.id === jobId);
      if (!job) return;
      const clock = state.world.clock ?? { totalMinutes: 600, day: 1, hour: 10, minute: 0 };
      const res = workJobShift({ actor, job, clock, schema: state.world.schema });

      const shiftMinutes = Math.max(1, res.updatedClock.totalMinutes - clock.totalMinutes);
      const sim = advanceSimulationTime({
        world: state.world,
        participants: { ...state.participants, [actor.accountId]: res.updatedActor },
        minutes: shiftMinutes,
      });
      const nextParticipants = sim.participants;
      let nextWorld: WorldConfig = sim.world;
      for (const t of sim.toasts) {
        get().pushToast(t);
      }

      const curGoals = nextWorld.goals ?? nextWorld.schema?.goals ?? [];
      if (curGoals.length > 0) {
        const goalEval = evaluateWorldGoals({
          goals: curGoals,
          world: nextWorld,
          participants: Object.values(nextParticipants),
          clock: res.updatedClock,
        });
        nextWorld = { ...nextWorld, goals: goalEval.goals };
        for (const t of goalEval.toasts) {
          get().pushToast({ variant: t.variant, title: t.title, description: t.description, durationMs: 4800 });
        }
      }

      set({ participants: nextParticipants, world: nextWorld });
      broadcast({ type: 'PROFILE_UPDATE', profile: nextParticipants[actor.accountId] });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      persistCurrentRoom();
      get().pushToast({
        variant: 'success',
        title: `Shift Complete: ${job.title}`,
        description: res.summary,
        durationMs: 4200,
      });
      if (state.role === 'host') {
        commitEntryAsHost({
          id: createId(),
          seq: get().lastSeq + 1,
          kind: 'action',
          authorPeerId: actor.peerId || 'gm',
          authorAccountId: actor.accountId,
          authorName: actor.name,
          content: res.summary,
          timestamp: Date.now(),
          roundNumber: undefined,
          cardMeta: {
            cardType: 'action_beat',
            actionCategory: 'work',
            emoji: job.icon?.kind === 'emoji' ? job.icon.value : '💼',
            targetName: job.title,
          },
        });
      }
    },

    claimSafehouseAction: (nodeId) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world?.campaignMap || !actor) return;
      const res = claimSafehouse({ map: state.world.campaignMap, nodeId, actor });
      if (!res.ok) {
        get().pushToast({ variant: 'warning', title: 'Cannot Claim Safehouse', description: res.error || '', durationMs: 3600 });
        return;
      }
      const claimedNode = res.map.nodes.find((n) => n.id === nodeId);
      const completesBaseObj = Boolean(
        state.world.scene &&
          (/base|shelter|camp|establish|fortify/i.test(state.world.scene.objectiveLabel) ||
            claimedNode?.kind === 'camp')
      );
      const finalMap = completesBaseObj
        ? {
            ...res.map,
            nodes: res.map.nodes.map((n) => (n.id === nodeId ? { ...n, cleared: true } : n)),
          }
        : res.map;
      const nextWorld: WorldConfig = {
        ...state.world,
        campaignMap: finalMap,
        ...(completesBaseObj && state.world.scene
          ? {
              scene: {
                ...state.world.scene,
                objectiveProgress: state.world.scene.objectiveMax,
              },
            }
          : {}),
      };
      set({ world: nextWorld });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      persistCurrentRoom();
      get().pushToast({ variant: 'success', title: 'Safehouse Claimed 🏠', description: res.summary, durationMs: 4200 });
      if (state.role === 'host') {
        commitEntryAsHost({
          id: createId(),
          seq: get().lastSeq + 1,
          kind: 'system',
          authorPeerId: actor.peerId || 'host',
          authorAccountId: actor.accountId,
          authorName: actor.name,
          content: res.summary,
          timestamp: Date.now(),
          cardMeta: { cardType: 'event', eventKind: 'discovery', emoji: '🏠', headline: 'Safehouse Claimed' },
        });
      }
    },

    repairSafehouseAction: (nodeId, target, paymentMode) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world?.campaignMap || !actor) return;
      const res = repairSafehouse({ map: state.world.campaignMap, nodeId, actor, target, paymentMode });
      if (!res.ok) {
        get().pushToast({ variant: 'warning', title: 'Repair Unavailable', description: res.error || '', durationMs: 3600 });
        return;
      }
      const sim = advanceSimulationTime({
        world: { ...state.world, campaignMap: res.map },
        participants: { ...state.participants, [actor.accountId]: res.actor },
        minutes: res.minutesSpent,
      });
      for (const t of sim.toasts) get().pushToast(t);
      set({ world: sim.world, participants: sim.participants });
      broadcast({ type: 'WORLD_UPDATE', world: sim.world });
      broadcast({ type: 'PROFILE_UPDATE', profile: sim.participants[actor.accountId] ?? res.actor });
      persistCurrentRoom();
      get().pushToast({ variant: 'success', title: target === 'barricade' ? 'Barricade Reinforced' : 'Structure Repaired', description: res.summary, durationMs: 3800 });
    },

    buildFacilityAction: (nodeId, facilityId, paymentMode) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world?.campaignMap || !actor) return;
      const catalog = getActiveFacilityCatalog(state.world.schema);
      const facilityDef = catalog.find((f) => f.id === facilityId);
      if (!facilityDef) return;
      const res = buildOrUpgradeFacility({
        map: state.world.campaignMap,
        nodeId,
        actor,
        facilityDef,
        paymentMode,
        catalog,
      });
      if (!res.ok) {
        get().pushToast({ variant: 'warning', title: 'Cannot Build / Upgrade', description: res.error || '', durationMs: 4200 });
        return;
      }
      let nextParticipants = { ...state.participants, [actor.accountId]: res.actor };
      let nextWorld: WorldConfig = { ...state.world, campaignMap: res.map };
      // Fire on_facility_built Mod-Script rules if schema has any
      const builtNode = res.map.nodes.find((n) => n.id === nodeId);
      if (state.world.schema && builtNode) {
        const modRes = evaluateWorldRules({
          trigger: 'on_facility_built',
          schema: state.world.schema,
          actor: res.actor,
          room: builtNode,
          clock: state.world.clock,
          weather: state.world.weather,
          minutesElapsed: res.minutesSpent,
          isDarkRoom: builtNode.lightLevel === 'dark',
          aloneInRoom: Object.keys(state.participants).length <= 1,
          worldFlags: state.world.worldFlags,
        });
        nextParticipants = { ...nextParticipants, [actor.accountId]: modRes.actor };
        for (const mt of modRes.toasts ?? []) {
          get().pushToast({ variant: mt.tone, title: facilityDef.name, description: mt.text, durationMs: 4200 });
        }
      }
      const sim = advanceSimulationTime({
        world: nextWorld,
        participants: nextParticipants,
        minutes: res.minutesSpent,
      });
      for (const t of sim.toasts) get().pushToast(t);
      nextWorld = sim.world;
      set({ world: nextWorld, participants: sim.participants });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      broadcast({ type: 'PROFILE_UPDATE', profile: sim.participants[actor.accountId] ?? res.actor });
      persistCurrentRoom();
      get().pushToast({ variant: 'success', title: `${facilityDef.name} Lv${res.builtLevel ?? 1}`, description: res.summary, durationMs: 4200 });
      if (state.role === 'host') {
        commitEntryAsHost({
          id: createId(),
          seq: get().lastSeq + 1,
          kind: 'system',
          authorPeerId: actor.peerId || 'host',
          authorAccountId: actor.accountId,
          authorName: actor.name,
          content: res.summary,
          timestamp: Date.now(),
          cardMeta: { cardType: 'action_beat', actionCategory: 'craft', emoji: facilityDef.icon.kind === 'emoji' ? facilityDef.icon.value : '🏗️', targetName: facilityDef.name },
        });
      }
    },

    trackFacilityPartAction: (nodeId, facilityId, targetLevel) => {
      const state = get();
      if (!state.world?.campaignMap) return;
      const catalog = getActiveFacilityCatalog(state.world.schema);
      const facilityDef = catalog.find((f) => f.id === facilityId);
      if (!facilityDef) return;
      const res = trackUpgradeMacGuffin({
        map: state.world.campaignMap,
        world: state.world,
        nodeId,
        facilityDef,
        targetLevel,
      });
      if (!res.ok) {
        get().pushToast({ variant: 'warning', title: 'Part Unavailable', description: res.error || '', durationMs: 3600 });
        return;
      }
      const existingGoals = [...(state.world.goals ?? state.world.schema?.goals ?? [])];
      if (res.newGoal && !existingGoals.some((g) => g.id === res.newGoal!.id)) {
        existingGoals.push(res.newGoal);
      }
      const nextWorld: WorldConfig = {
        ...state.world,
        campaignMap: res.map,
        goals: existingGoals,
      };
      set({ world: nextWorld });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      persistCurrentRoom();
      get().pushToast({
        variant: 'info',
        title: `Tracking: ${res.partName}`,
        description: res.hint || 'Planted on the map — check Goals for the lead!',
        durationMs: 5200,
      });
    },

    stashDepositAction: (nodeId, itemId) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world?.campaignMap || !actor) return;
      const catalog = getActiveFacilityCatalog(state.world.schema);
      const res = stashDepositItem({ map: state.world.campaignMap, nodeId, actor, itemId, catalog });
      if (!res.ok) {
        get().pushToast({ variant: 'warning', title: 'Cannot Stash', description: res.error || '', durationMs: 3200 });
        return;
      }
      const nextWorld: WorldConfig = { ...state.world, campaignMap: res.map };
      set({ world: nextWorld, participants: { ...state.participants, [actor.accountId]: res.actor } });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      broadcast({ type: 'PROFILE_UPDATE', profile: res.actor });
      persistCurrentRoom();
    },

    stashWithdrawAction: (nodeId, itemId) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world?.campaignMap || !actor) return;
      const res = stashWithdrawItem({ map: state.world.campaignMap, nodeId, actor, itemId });
      if (!res.ok) {
        get().pushToast({ variant: 'warning', title: 'Cannot Withdraw', description: res.error || '', durationMs: 3200 });
        return;
      }
      const nextWorld: WorldConfig = { ...state.world, campaignMap: res.map };
      set({ world: nextWorld, participants: { ...state.participants, [actor.accountId]: res.actor } });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      broadcast({ type: 'PROFILE_UPDATE', profile: res.actor });
      persistCurrentRoom();
    },

    stashAllMaterialsAction: (nodeId) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world?.campaignMap || !actor) return;
      const catalog = getActiveFacilityCatalog(state.world.schema);
      const res = stashDepositAllMaterials({ map: state.world.campaignMap, nodeId, actor, catalog });
      if (!res.ok || res.movedCount === 0) {
        get().pushToast({ variant: 'info', title: 'Stash Materials', description: res.summary || 'No materials to stash.', durationMs: 2800 });
        return;
      }
      const nextWorld: WorldConfig = { ...state.world, campaignMap: res.map };
      set({ world: nextWorld, participants: { ...state.participants, [actor.accountId]: res.actor } });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      broadcast({ type: 'PROFILE_UPDATE', profile: res.actor });
      persistCurrentRoom();
      get().pushToast({ variant: 'success', title: 'Materials Stashed 📦', description: res.summary, durationMs: 3200 });
    },

    catchBreathAction: (minutes = 20) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world || !actor) return;
      const mins = Math.max(10, Math.min(60, Math.round(minutes)));
      const starvingHalve = (actor.needs?.hunger ?? 0) >= 85 ? 0.5 : 1;
      const staminaGain = Math.round(mins * 2.2 * starvingHalve); // ~44 Stamina per 20m breather (halved if starving)
      const rec = recoverActorStamina(actor, staminaGain);
      const sim = advanceSimulationTime({
        world: state.world,
        participants: { ...state.participants, [actor.accountId]: rec.actor },
        minutes: mins,
      });
      const finalActor = sim.participants[actor.accountId] ?? rec.actor;
      set({
        world: sim.world,
        participants: { ...sim.participants, [actor.accountId]: finalActor },
      });
      for (const t of sim.toasts.slice(0, 3)) {
        get().pushToast(t);
      }
      broadcast({ type: 'WORLD_UPDATE', world: sim.world });
      broadcast({ type: 'PROFILE_UPDATE', profile: finalActor });
      persistCurrentRoom();
      const capHint =
        rec.stamina.tiredCapPct < 100
          ? ` (capped at ${rec.stamina.tiredCapPct}% by ${rec.stamina.capReason || 'condition'})`
          : '';
      get().pushToast({
        variant: 'success',
        title: `Caught Breath (${mins}m)`,
        description: `⚡ Stamina ${rec.stamina.current}/${rec.stamina.max}${capHint}.`,
        durationMs: 3200,
      });
    },

    toggleSleepAction: (forceWake = false) => {
      const state = get();
      if (!state.world) return;
      const myAccId = getActiveAccount(state)?.id || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!myAccId || !actor || actor.body?.deceased) return;

      const currentlySleeping = Boolean(actor.isSleeping);
      const nextSleeping = forceWake ? false : !currentlySleeping;

      if (nextSleeping) {
        const sleepCheck = checkActorSleepEligibility(state.world, actor);
        if (!sleepCheck.allowed) {
          get().pushToast({
            variant: 'warning',
            title: 'Cannot Sleep Here',
            description: sleepCheck.reason || 'Find indoor shelter and manageable temperature first.',
            durationMs: 4200,
          });
          return;
        }
        get().pushToast({
          variant: 'info',
          title: 'Sleeping 💤',
          description: `${sleepCheck.qualityLabel} — recovering automatically until you click Wake Up.`,
          durationMs: 3200,
        });
      }

      const nextProfile: CharacterProfile = { ...actor, isSleeping: nextSleeping };
      set((s) => ({
        participants: {
          ...s.participants,
          [myAccId]: nextProfile,
        },
      }));
      broadcast({ type: 'SLEEP_TOGGLE', accountId: myAccId, isSleeping: nextSleeping });
      if (state.role === 'host') {
        broadcast({ type: 'PROFILE_UPDATE', profile: nextProfile });
        persistCurrentRoom();
      }
    },

    dismissResumeRecap: () => set({ showResumeRecap: false }),

    deployStation: (kind) => {
      const state = get();
      if (!state.world) return;
      const acct = getActiveAccount(state);
      const myAccId = acct?.id || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!actor || actor.body?.deceased) {
        get().pushToast({
          variant: 'error',
          title: 'Cannot Deploy',
          description: 'You must be alive to deploy field stations.',
          durationMs: 2800,
        });
        return;
      }

      const res = deployWorldStation({
        world: state.world,
        player: actor,
        accountId: myAccId,
        kind,
      });

      const curStam = actor.energy ?? 100;
      if (curStam < res.staminaCost) {
        get().pushToast({
          variant: 'warning',
          title: 'Not Enough Stamina',
          description: `Deploying ${res.station.label} requires ${res.staminaCost} Stamina.`,
          durationMs: 3000,
        });
        return;
      }

      const updatedActor: CharacterProfile = {
        ...actor,
        energy: Math.max(0, curStam - res.staminaCost),
      };
      const nextWorld: WorldConfig = {
        ...state.world,
        stations: res.nextStations,
      };

      set((s) => ({
        world: nextWorld,
        participants: {
          ...s.participants,
          [myAccId]: updatedActor,
        },
      }));

      broadcast({ type: 'DEPLOY_STATION', accountId: myAccId, kind, station: res.station });
      if (state.role === 'host') {
        broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
        broadcast({ type: 'PROFILE_UPDATE', profile: updatedActor });
        persistCurrentRoom();
      }

      get().pushToast({
        variant: 'success',
        title: `${res.station.label} Deployed`,
        description:
          kind === 'campfire'
            ? 'Casts warm light (+14°C) and dries wetness nearby.'
            : kind === 'barricade'
              ? 'Fortifies this tile against approaching hostiles.'
              : `${res.station.label} placed at your current position.`,
        durationMs: 3400,
      });
    },

    sendStagePing: (kind, coords) => {
      const state = get();
      if (!state.world) return;
      const acct = getActiveAccount(state);
      const myAccId = acct?.id || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      const scope =
        coords?.scope ?? (actor?.spatialPos?.mode === 'overworld' ? 'overworld' : 'interior');
      const x = coords?.x ?? actor?.spatialPos?.x ?? 0;
      const y = coords?.y ?? actor?.spatialPos?.y ?? 0;
      const nodeId =
        coords?.nodeId ??
        (scope === 'interior'
          ? actor?.currentNodeId || state.world.campaignMap?.activeNodeId
          : undefined);

      const ping: StagePing = {
        id: `ping-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        accountId: myAccId,
        senderName: actor?.name || acct?.handle || 'Ally',
        kind,
        scope,
        ...(nodeId ? { nodeId } : {}),
        x,
        y,
        createdAt: Date.now(),
      };
      const now = Date.now();
      set((s) => ({
        activeStagePings: [
          ...s.activeStagePings.filter((p) => now - p.createdAt < 12_000),
          ping,
        ].slice(-8),
      }));
      broadcast({ type: 'STAGE_PING', ping });
    },

    advanceSleepingTick: (minutes = 30) => {
      const state = get();
      if (state.role !== 'host' || !state.world || state.world.combat?.active) return;
      const onlineIds = state.onlineAccountIds.filter((id) => Boolean(state.participants[id]));
      const activeIds = onlineIds.length > 0 ? onlineIds : Object.keys(state.participants);
      const anySleeping = activeIds.some((id) => Boolean(state.participants[id]?.isSleeping));
      const allSleeping = activeIds.length > 0 && activeIds.every((id) => Boolean(state.participants[id]?.isSleeping));
      if (!anySleeping || !allSleeping) return;

      const sim = advanceSimulationTime({
        world: state.world,
        participants: state.participants,
        minutes: Math.max(10, Math.min(60, Math.round(minutes))),
      });
      let nextParticipants = sim.participants;
      if (sim.interruptedByAmbush) {
        // Wake everyone immediately if an ambush occurs!
        const woken: Record<string, CharacterProfile> = {};
        for (const [id, p] of Object.entries(nextParticipants)) {
          woken[id] = p.isSleeping ? { ...p, isSleeping: false } : p;
        }
        nextParticipants = woken;
      }
      set({ world: sim.world, participants: nextParticipants });
      broadcast({ type: 'WORLD_UPDATE', world: sim.world });
      for (const p of Object.values(nextParticipants)) {
        broadcast({ type: 'PROFILE_UPDATE', profile: p });
      }
      persistCurrentRoom();
      for (const t of sim.toasts.slice(0, 2)) {
        get().pushToast(t);
      }
    },

    sleepInSafehouseAction: (hours) => {
      const state = get();
      const myAccId = state.activeAccountId || state.selfPeerId;
      const actor = myAccId ? state.participants[myAccId] : undefined;
      if (!state.world?.campaignMap || !actor) return;
      const nodeId = actor.currentNodeId || state.world.campaignMap.activeNodeId;
      const node = state.world.campaignMap.nodes.find((n) => n.id === nodeId);
      if (!node) return;

      // DinoSystem-style Indoor & Thermal Sleep Gate (prevents sleeping exposed outdoors or in freezing/scorching conditions)
      const initialShelter = resolvePlayerEffectiveShelter(state.world, actor, node);
      const sleepCheck = evaluateSleepEligibility({
        ambientTempC: state.world.weather?.ambientTempC ?? 17,
        shelter: initialShelter.shelter,
        heatSource: initialShelter.heatSource,
        hasSafehouse: Boolean(node.base),
        gear: actor.gear,
        wetness: actor.needs?.wetness ?? 0,
        sleepComfortRangeC: state.world.schema?.geography?.sleepComfortRangeC,
      });
      if (!sleepCheck.allowed) {
        get().pushToast({
          variant: 'warning',
          title: 'Cannot Sleep Here',
          description: sleepCheck.reason || 'Find indoor shelter and manageable temperature first.',
          durationMs: 4200,
        });
        return;
      }

      // Multiplayer-safe co-op sleep: when Guest or 2+ players are online, route through Host-authoritative Ready Check!
      const onlinePlayersCount = state.onlineAccountIds.filter((id) =>
        Boolean(state.participants[id])
      ).length;
      if (state.role === 'guest' || onlinePlayersCount > 1) {
        get().proposeTimeSkip(hours * 60, `Sleep (${hours}h)`);
        return;
      }

      const catalog = getActiveFacilityCatalog(state.world.schema);
      let curWorld = state.world;
      let curParticipants = { ...state.participants };
      let sleptHours = 0;
      let wokeReason = '';
      const sleepNotes: string[] = [];

      // Advance in safe 1-hour slices so pursuers, bleeding, or lethal rules wake you up immediately!
      for (let h = 0; h < hours; h += 1) {
        const curActor = curParticipants[actor.accountId] ?? actor;
        const curNode = curWorld.campaignMap?.nodes.find((n) => n.id === nodeId);
        const mods = computeRoomFacilityModifiers(curNode, catalog);
        const effShelter = resolvePlayerEffectiveShelter(curWorld, curActor, curNode);
        const hrSleep = evaluateSleepEligibility({
          ambientTempC: curWorld.weather?.ambientTempC ?? 17,
          shelter: effShelter.shelter,
          heatSource: effShelter.heatSource,
          hasSafehouse: Boolean(curNode?.base),
          gear: curActor.gear,
          wetness: curActor.needs?.wetness ?? 0,
          sleepComfortRangeC: curWorld.schema?.geography?.sleepComfortRangeC,
        });
        if (!hrSleep.allowed && h > 0) {
          wokeReason = hrSleep.reason || 'Temperature became unbearable during sleep!';
          break;
        }
        const shelterSleepMult = hrSleep.qualityMult + (curNode?.base ? mods.restRecoveryBonus : 0);

        // Recover Tiredness (sleep debt), Stamina (exertion -> 0), + light HP if not starving/dehydrated/bleeding
        const prevNeeds = ensurePhysiologyNeeds(curActor.needs);
        const nextFatigue = Math.max(0, Math.round(prevNeeds.fatigue - 16 * shelterSleepMult));
        const nextExertion = Math.max(0, Math.round(prevNeeds.exertion - 55 * shelterSleepMult));
        const canRegenHp =
          prevNeeds.thirst < 88 &&
          prevNeeds.hunger < 90 &&
          (curActor.body?.bleedingRate ?? 0) <= 0;
        const lowNutrients =
          (prevNeeds.metabolism?.protein ?? 100) < 20 ||
          (prevNeeds.metabolism?.vitaminC ?? 100) < 20;
        const hpRegen = canRegenHp ? Math.round((lowNutrients ? 1.5 : 3.5) * shelterSleepMult) : 0;
        const curBody = curActor.body
          ? {
              ...curActor.body,
              overallHealth: Math.min(100, curActor.body.overallHealth + hpRegen),
            }
          : curActor.body;
        const nextHp = curBody
          ? Math.round(curBody.overallHealth)
          : Math.min(curActor.maxHp, curActor.hp + hpRegen);
        let updatedActor: CharacterProfile = {
          ...curActor,
          ...(curBody ? { body: curBody } : {}),
          hp: nextHp,
          energy: Math.max(0, Math.round(100 - nextExertion)),
          needs: { ...prevNeeds, fatigue: nextFatigue, exertion: nextExertion },
        };

        // Run custom on_sleep Mod-Script rules
        if (curWorld.schema && curNode) {
          const sleepMod = evaluateWorldRules({
            trigger: 'on_sleep',
            schema: curWorld.schema,
            actor: updatedActor,
            room: curNode,
            clock: curWorld.clock,
            weather: curWorld.weather,
            minutesElapsed: 60,
            isDarkRoom: curNode.lightLevel === 'dark',
            aloneInRoom: Object.keys(curParticipants).length <= 1,
            worldFlags: curWorld.worldFlags,
          });
          updatedActor = sleepMod.actor;
          for (const mt of sleepMod.toasts ?? []) {
            sleepNotes.push(mt.text);
          }
          if (sleepMod.interruptSleep) {
            curParticipants = { ...curParticipants, [actor.accountId]: updatedActor };
            wokeReason = sleepMod.events[0] || 'Disturbed during sleep!';
            sleptHours += 1;
            break;
          }
        }

        const sim = advanceSimulationTime({
          world: curWorld,
          participants: { ...curParticipants, [actor.accountId]: updatedActor },
          minutes: 60,
        });
        curWorld = sim.world;
        curParticipants = sim.participants;
        sleptHours += 1;
        for (const c of sim.worldCues) sleepNotes.push(c);

        if (sim.interruptedByAmbush) {
          wokeReason = sim.worldCues[sim.worldCues.length - 1] || 'Woken by commotion at the barricade!';
          break;
        }
      }

      set({ world: curWorld, participants: curParticipants });
      broadcast({ type: 'WORLD_UPDATE', world: curWorld });
      broadcast({ type: 'PROFILE_UPDATE', profile: curParticipants[actor.accountId] ?? actor });
      persistCurrentRoom();

      const finalNode = curWorld.campaignMap?.nodes.find((n) => n.id === nodeId);
      const baseSummary = finalNode?.base
        ? ` · Cond ${finalNode.base.condition}% · Barricade ${finalNode.base.barricade}%`
        : '';
      const wakeHeadline = wokeReason
        ? `Woken after ${sleptHours}h: ${wokeReason}`
        : `Slept ${sleptHours}h in ${node.title}${baseSummary}`;
      get().pushToast({
        variant: wokeReason ? 'warning' : 'success',
        title: wokeReason ? 'Sleep Interrupted!' : `Rested ${sleptHours}h 🌅`,
        description: sleepNotes.slice(0, 2).join(' · ') || wakeHeadline,
        durationMs: 4800,
      });

      if (state.role === 'host') {
        commitEntryAsHost({
          id: createId(),
          seq: get().lastSeq + 1,
          kind: 'system',
          authorPeerId: actor.peerId || 'host',
          authorAccountId: actor.accountId,
          authorName: actor.name,
          content: `${wakeHeadline}${sleepNotes.length > 0 ? ` — ${sleepNotes.slice(0, 2).join('; ')}` : ''}`,
          timestamp: Date.now(),
          cardMeta: {
            cardType: 'event',
            eventKind: wokeReason ? 'ambush' : 'day',
            emoji: wokeReason ? '🚨' : '🌅',
            headline: wokeReason ? 'Woken by Threat' : `Rested ${sleptHours}h`,
          },
        });
      }
    },

    healNpcAction: (npcId) => {
      const state = get();
      if (!state.roomId || !state.world) return;
      if (state.role === 'guest') {
        broadcast({ type: 'NPC_HEAL_REQUEST', npcId }, state.hostPeerId ?? undefined);
        return;
      }
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!myAcctId) return;
      applyNpcHealAsHost(myAcctId, npcId);
    },

    advanceToNextSector: () => {
      const state = get();
      if (state.role !== 'host' || !state.roomId || !state.world) return;
      const aiBusy = state.aiStatus.state === 'queued' || state.aiStatus.state === 'generating';
      if (aiBusy) return;

      const { world: builtNext, sectorNumber } = buildNextSectorMap(state.world);
      const nextWorld: WorldConfig = {
        ...builtNext,
        ...(builtNext.campaignMap
          ? { campaignMap: ensureWorldGraph(builtNext.campaignMap, builtNext) }
          : {}),
      };
      const startNodeId = nextWorld.campaignMap?.nodes[0]?.id || 'node-start';
      // Between sectors, standing players move to the new sector staging point and catch a breather
      const nextParticipants: Record<string, CharacterProfile> = { ...state.participants };
      for (const [acctId, p] of Object.entries(nextParticipants)) {
        nextParticipants[acctId] = {
          ...p,
          currentNodeId: startNodeId,
          hp: Math.min(p.maxHp, Math.max(25, p.hp + 15)),
          energy: p.maxEnergy,
          condition: p.body?.deceased ? 'Deceased' : 'Healthy',
          bleedOutTicks: 0,
        };
      }

      set({ world: nextWorld, participants: nextParticipants });
      persistCurrentRoom();
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      for (const p of Object.values(nextParticipants)) {
        broadcast({ type: 'PROFILE_UPDATE', profile: p });
      }

      commitEntryAsHost({
        id: createId(),
        seq: get().lastSeq + 1,
        kind: 'system',
        authorPeerId: 'gm',
        authorName: 'Sector Map',
        content: `SECTOR ${sectorNumber} BEGINS! The party regroups (+2 HP, full Energy) and charts a deeper, more dangerous route toward "${nextWorld.campaignMap?.goalSummary}".`,
        timestamp: Date.now(),
        roundNumber:
          undefined,
      });

      get().pushToast({
        variant: 'success',
        title: `Entered Sector ${sectorNumber}!`,
        description: 'Escalated difficulty — charting fresh AI room blueprints...',
        durationMs: 4500,
      });

      // Background AI charting for the new sector's Layers 1..3
      const curRoomId = state.roomId;
      if (nextWorld.campaignMap) {
        const baseMap = nextWorld.campaignMap;
        set((s) =>
          s.roomId === curRoomId && s.world?.campaignMap
            ? {
                world: {
                  ...s.world,
                  campaignMap: { ...s.world.campaignMap, generating: true },
                },
              }
            : s
        );
        void generateCampaignMapWithAi({
          world: nextWorld,
          baseMap,
          settings: get().llmSettings,
        })
          .then((aiMap) => {
            const cur = get();
            if (cur.roomId !== curRoomId || !cur.world?.campaignMap) return;
            const liveById = new Map(cur.world.campaignMap.nodes.map((n) => [n.id, n]));
            const mergedNodes = aiMap.nodes.map((n) => {
              const live = liveById.get(n.id);
              return live && (live.visited || live.cleared || live.imageDataUrl) ? live : n;
            });
            const patchedWorld: WorldConfig = {
              ...cur.world,
              campaignMap: {
                ...aiMap,
                sectorNumber: cur.world.campaignMap.sectorNumber ?? sectorNumber,
                activeNodeId: cur.world.campaignMap.activeNodeId,
                generating: false,
                nodes: mergedNodes,
              },
            };
            set({ world: patchedWorld });
            persistCurrentRoom();
            broadcast({ type: 'WORLD_UPDATE', world: patchedWorld });
          })
          .catch(() => {
            const cur = get();
            if (cur.roomId !== curRoomId || !cur.world?.campaignMap) return;
            const patchedWorld: WorldConfig = {
              ...cur.world,
              campaignMap: { ...cur.world.campaignMap, generating: false },
            };
            set({ world: patchedWorld });
            persistCurrentRoom();
          });
      }

      void get().triggerGm('continue');
    },

    retreatToCamp: () => {
      const state = get();
      if (state.role !== 'host' || !state.roomId || !state.world) return;
      const nextParticipants: Record<string, CharacterProfile> = { ...state.participants };
      for (const [acctId, p] of Object.entries(nextParticipants)) {
        nextParticipants[acctId] = {
          ...p,
          hp: Math.max(2, Math.min(p.maxHp, p.hp + 2)),
          energy: Math.min(p.maxEnergy, (p.energy ?? 0) + 2),
          condition: 'Rattled',
          bleedOutTicks: 0,
        };
      }

      const prevScene = state.world.scene;
      const nextScene = prevScene
        ? {
            ...prevScene,
            objectiveProgress: Math.max(0, prevScene.objectiveProgress - 1),
            threatProgress: Math.max(1, prevScene.threatProgress - 2),
            phase: 'breather' as const,
            phaseNote: 'Emergency tactical retreat — regroup, stabilize, and plan a fresh push.',
          }
        : undefined;

      const nextWorld: WorldConfig = {
        ...state.world,
        ...(nextScene ? { scene: nextScene } : {}),
      };

      set({ world: nextWorld, participants: nextParticipants });
      persistCurrentRoom();
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      for (const p of Object.values(nextParticipants)) {
        broadcast({ type: 'PROFILE_UPDATE', profile: p });
      }

      commitEntryAsHost({
        id: createId(),
        seq: get().lastSeq + 1,
        kind: 'system',
        authorPeerId: 'gm',
        authorName: 'Emergency Retreat',
        content:
          'The party executes a desperate tactical retreat to a defensible alcove — downed teammates are stabilized (min 2 HP), Threat eases (-2), but room momentum slips (-1 Objective).',
        timestamp: Date.now(),
        roundNumber:
          undefined,
      });

      get().pushToast({
        variant: 'warning',
        title: 'Emergency Retreat to Shelter',
        description: 'Party stabilized at safe alcove (-1 Objective, -2 Threat).',
        durationMs: 4500,
      });
    },

    triggerGm: async (mode = 'respond') => {
      const state = get();
      if (!state.roomId || !state.role || !state.world) return;

      if (state.role === 'guest') {
        broadcast({ type: 'GM_REQUEST', mode }, state.hostPeerId ?? undefined);
        return;
      }

      await dispatchAiJobAsHost(mode);
    },

    regenerateLastGm: async () => {
      const state = get();
      if (state.role !== 'host' || state.entries.length === 0) return;
      const last = state.entries[state.entries.length - 1];
      if (last.kind === 'gm') {
        get().rewindFromSeq(last.seq);
      }
      await get().triggerGm('respond');
    },

    cancelGmGeneration: () => {
      const state = get();
      pendingGmRespondAfterFinish = false;
      roomRuntime.activeLlmAttempt = null;

      if (roomRuntime.llmAbortController) {
        roomRuntime.llmAbortController.abort();
        roomRuntime.llmAbortController = null;
      }

      if (state.role === 'host') {
        if (roomRuntime.remoteLlmJobId && roomRuntime.remoteLlmPeerId) {
          broadcast({ type: 'AI_JOB_CANCEL', jobId: roomRuntime.remoteLlmJobId }, roomRuntime.remoteLlmPeerId);
        }
        roomRuntime.remoteLlmJobId = null;
        roomRuntime.remoteLlmPeerId = null;
        roomRuntime.localLlmJobId = null;
        if (state.aiStatus.state !== 'idle') {
          updateAndBroadcastAiStatus(IDLE_AI);
        }
      } else if (roomRuntime.localLlmJobId && state.hostPeerId) {
        const jobToCancel = roomRuntime.localLlmJobId;
        roomRuntime.localLlmJobId = null;
        broadcast(
          {
            type: 'AI_JOB_ERROR',
            jobId: jobToCancel,
            error: 'Cancelled',
            cancelled: true,
          },
          state.hostPeerId
        );
        set({ aiStatus: IDLE_AI });
      }
    },

    requestSceneImage: async (customPrompt, targetEntryId) => {
      const state = get();
      if (!state.roomId || !state.role || !state.world) return;
      const clean = customPrompt.trim();
      if (!clean) return;

      if (state.role === 'guest') {
        broadcast(
          { type: 'IMAGE_REQUEST', prompt: clean, targetEntryId },
          state.hostPeerId ?? undefined
        );
        get().pushToast({
          variant: 'info',
          title: 'Image request sent',
          description: 'Dispatched to the party compute pool.',
        });
        return;
      }

      const renderPrompt = buildSceneImagePrompt(state.world, '', clean);
      await dispatchImageJobAsHost(renderPrompt, clean, targetEntryId);
    },

    prebakeRoomVignettes: (nodeId) => {
      const state = get();
      if (state.role !== 'host' || !state.roomId || !state.world?.campaignMap) return;
      if (state.llmSettings.provider === 'engine-only') return;
      // Yield priority whenever an active Dialogue/Combat LLM turn is running
      if (state.aiStatus.state !== 'idle') return;
      const node = state.world.campaignMap.nodes.find((n) => n.id === nodeId);
      if (!node || !nodeNeedsPrebake(node)) return;
      if (roomRuntime.prebakingNodeIds.has(nodeId)) return;

      roomRuntime.prebakingNodeIds.add(nodeId);
      const curRoomId = state.roomId;
      const { system, user } = buildRoomPrebakePrompt(state.world, node);
      const prebakeSettings = {
        ...state.llmSettings,
        maxLength: Math.max(420, Math.min(state.llmSettings.maxLength || 480, 520)),
      };

      void generateGmResponse({
        prompt: `${system}\n\n${user}`,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        stopSequences: [],
        settings: prebakeSettings,
        onStatus: () => {
          // Silent background pre-bake; never blocks or flickers foreground aiStatus
        },
      })
        .then((res) => {
          const payload = parseRoomPrebakeJson(res.text);
          if (!payload) return;
          const fresh = get();
          if (fresh.roomId !== curRoomId || !fresh.world?.campaignMap) return;
          let changed = false;
          const nextNodes = fresh.world.campaignMap.nodes.map((n) => {
            if (n.id !== nodeId) return n;
            const nextEntry = !n.entryVignette && payload.entry ? payload.entry : n.entryVignette;
            if (nextEntry !== n.entryVignette) changed = true;
            const nextSpots = (n.spots ?? []).map((s) => {
              const copy = payload.spots[s.id];
              if (!copy) return s;
              const nextName = copy.label && !s.vignette ? copy.label : s.name;
              const nextVignette = !s.vignette && copy.look ? copy.look : s.vignette;
              const nextSearchVignette = !s.searchVignette && copy.reveal ? copy.reveal : s.searchVignette;
              if (
                nextName !== s.name ||
                nextVignette !== s.vignette ||
                nextSearchVignette !== s.searchVignette
              ) {
                changed = true;
                return {
                  ...s,
                  name: nextName,
                  vignette: nextVignette,
                  searchVignette: nextSearchVignette,
                };
              }
              return s;
            });
            const nextFeatures = (n.features ?? []).map((f) => {
              const copy = payload.features[f.id];
              if (!copy) return f;
              const nextName = copy.label && !f.vignette ? copy.label : f.name;
              const nextVignette = !f.vignette && copy.look ? copy.look : f.vignette;
              const nextInspectVignette =
                !f.inspectVignette && copy.reveal ? copy.reveal : f.inspectVignette;
              if (
                nextName !== f.name ||
                nextVignette !== f.vignette ||
                nextInspectVignette !== f.inspectVignette
              ) {
                changed = true;
                return {
                  ...f,
                  name: nextName,
                  vignette: nextVignette,
                  inspectVignette: nextInspectVignette,
                };
              }
              return f;
            });
            return {
              ...n,
              entryVignette: nextEntry,
              spots: nextSpots,
              features: nextFeatures,
            };
          });
          if (!changed) return;
          const patchedWorld: WorldConfig = {
            ...fresh.world,
            campaignMap: {
              ...fresh.world.campaignMap,
              nodes: nextNodes,
            },
          };
          set({ world: patchedWorld });
          persistCurrentRoom();
          broadcast({ type: 'WORLD_UPDATE', world: patchedWorld });
        })
        .catch(() => {
          // Non-fatal: grounded fallback summaries remain valid
        })
        .finally(() => {
          roomRuntime.prebakingNodeIds.delete(nodeId);
        });
    },

    markRoomEntrySeen: (nodeId) => {
      const state = get();
      if (!state.world?.campaignMap) return;
      const myAcctId = getActiveAccount(state)?.id || state.selfPeerId;
      let changed = false;
      const nextNodes = state.world.campaignMap.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        const existing = n.entrySeenByAccountIds ?? [];
        if (existing.includes(myAcctId)) return n;
        changed = true;
        return { ...n, entrySeenByAccountIds: [...existing, myAcctId] };
      });
      if (!changed) return;
      const patchedWorld: WorldConfig = {
        ...state.world,
        campaignMap: {
          ...state.world.campaignMap,
          nodes: nextNodes,
        },
      };
      set({ world: patchedWorld });
      persistCurrentRoom();
      if (state.role === 'host') {
        broadcast({ type: 'WORLD_UPDATE', world: patchedWorld });
      }
    },

    illustrateEntry: async (entryId) => {
      const state = get();
      if (!state.roomId || !state.role || !state.world) return;
      const entry = state.entries.find((e) => e.id === entryId);
      if (!entry) return;

      const renderPrompt = entry.cardMeta
        ? buildStorybookImagePrompt(entry, state.world)
        : buildSceneImagePrompt(state.world, entry.content);
      const displayPrompt = (entry.cardMeta?.headline || entry.content).replace(/\s+/g, ' ').slice(0, 140);

      if (state.role === 'guest') {
        broadcast(
          { type: 'IMAGE_REQUEST', prompt: displayPrompt, targetEntryId: entryId },
          state.hostPeerId ?? undefined
        );
        get().pushToast({
          variant: 'info',
          title: 'Illustration requested',
          description: 'Dispatched to the party compute pool.',
        });
        return;
      }

      await dispatchImageJobAsHost(renderPrompt, displayPrompt, entryId);
    },

    cancelImageGeneration: () => {
      const state = get();
      roomRuntime.activeImageAttempt = null;

      if (roomRuntime.imageAbortController) {
        roomRuntime.imageAbortController.abort();
        roomRuntime.imageAbortController = null;
      }

      if (state.role === 'host') {
        if (roomRuntime.remoteImageJobId && roomRuntime.remoteImagePeerId) {
          broadcast(
            { type: 'IMAGE_JOB_CANCEL', jobId: roomRuntime.remoteImageJobId },
            roomRuntime.remoteImagePeerId
          );
        }
        roomRuntime.remoteImageJobId = null;
        roomRuntime.remoteImagePeerId = null;
        roomRuntime.localImageJobId = null;
        if (state.roomId) clearPendingJob(state.roomId, 'image');
        if (state.imageStatus.state !== 'idle') {
          updateAndBroadcastImageStatus(IDLE_IMAGE);
        }
      } else if (roomRuntime.localImageJobId && state.hostPeerId) {
        const jobToCancel = roomRuntime.localImageJobId;
        roomRuntime.localImageJobId = null;
        broadcast(
          {
            type: 'IMAGE_JOB_ERROR',
            jobId: jobToCancel,
            error: 'Cancelled',
            cancelled: true,
          },
          state.hostPeerId
        );
        set({ imageStatus: IDLE_IMAGE });
      }
    },

    commitInterruptedLlmDraft: () => {
      const state = get();
      if (state.role !== 'host' || !state.roomId || !state.interruptedLlm?.partialText?.trim()) {
        return;
      }
      const recovered = state.interruptedLlm;
      finalizeAiOutputAsHost({
        mode: recovered.mode || 'respond',
        rawText: recovered.partialText!,
        model: `${recovered.model} (Recovered)`,
        runnerAccountId: getActiveAccount(state)?.id || state.selfPeerId,
        skipValidation: true,
      });
      get().pushToast({
        variant: 'success',
        title: 'Recovered draft committed',
        description: 'Partial GM narration saved to the chronicle and synced to all players.',
      });
    },

    continueInterruptedLlmDraft: async () => {
      const state = get();
      if (state.role !== 'host' || !state.roomId || !state.interruptedLlm?.partialText?.trim()) {
        return;
      }
      const recovered = state.interruptedLlm;
      const participantNames = Object.values(state.participants).map((p) => p.name);
      const parsed = parseGmResponseWithChoices(recovered.partialText!, participantNames, {
        location: state.world?.location,
        sceneThreat: state.world?.sceneThreat,
      });
      const nextSeq = state.lastSeq + 1;
      const gmEntry: StoryEntry = {
        id: createId(),
        seq: nextSeq,
        kind: 'gm',
        authorPeerId: 'gm',
        authorName: 'Game Master',
        content: parsed.content,
        timestamp: Date.now(),
        model: `${recovered.model} (Recovered)`,
        roundNumber:
          undefined,
        choices: parsed.choices,
      };
      commitEntryAsHost(gmEntry);
      clearPendingJob(state.roomId, 'llm');
      set({ interruptedLlm: null });
      await get().triggerGm('continue');
    },

    retryInterruptedLlm: async () => {
      const state = get();
      if (state.role !== 'host' || !state.roomId) return;
      const mode = state.interruptedLlm?.mode || 'respond';
      clearPendingJob(state.roomId, 'llm');
      set({ interruptedLlm: null });
      if (mode === 'digest') {
        await get().summarizeStoryToMemory();
      } else {
        await get().triggerGm(mode);
      }
    },

    dismissInterruptedLlm: () => {
      const state = get();
      if (!state.roomId) return;
      clearPendingJob(state.roomId, 'llm');
      set({ interruptedLlm: null });
    },

    retryInterruptedImage: async () => {
      const state = get();
      if (!state.roomId || !state.interruptedImage) return;
      const pending = state.interruptedImage;
      clearPendingJob(state.roomId, 'image');
      set({ interruptedImage: null });
      if (pending.targetEntryId) {
        await get().illustrateEntry(pending.targetEntryId);
      } else if (pending.imagePrompt) {
        await get().requestSceneImage(pending.imagePrompt);
      }
    },

    dismissInterruptedImage: () => {
      const state = get();
      if (!state.roomId) return;
      clearPendingJob(state.roomId, 'image');
      set({ interruptedImage: null });
    },

    setTyping: (isTyping, channel = 'ic') => {
      const state = get();
      if (!state.roomId || !state.selfPeerId) return;

      const now = Date.now();
      if (
        isTyping &&
        roomRuntime.lastTypingBroadcastState &&
        roomRuntime.lastTypingBroadcastChannel === channel &&
        now - roomRuntime.lastTypingBroadcastAt < TYPING_THROTTLE_MS
      ) {
        return;
      }
      if (!isTyping && !roomRuntime.lastTypingBroadcastState) {
        return;
      }

      roomRuntime.lastTypingBroadcastAt = now;
      roomRuntime.lastTypingBroadcastState = isTyping;
      roomRuntime.lastTypingBroadcastChannel = channel;

      const acctId = getActiveAccount(state)?.id || state.selfPeerId;
      const myName = state.participants[acctId]?.name || 'Player';
      broadcast({
        type: 'TYPING',
        accountId: acctId,
        name: myName,
        isTyping,
        channel,
      });
    },

    updateMySpatialPos: (pos) => {
      const state = get();
      const acctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!acctId || !state.participants[acctId]) return;
      const cur = state.participants[acctId];
      if (
        cur.spatialPos &&
        cur.spatialPos.mode === pos.mode &&
        cur.spatialPos.nodeId === pos.nodeId &&
        cur.spatialPos.x === pos.x &&
        cur.spatialPos.y === pos.y &&
        cur.spatialPos.facing === pos.facing &&
        (cur.spatialPos.activeConversationId ?? null) === (pos.activeConversationId ?? null) &&
        (cur.spatialPos.talkingTargetId ?? null) === (pos.talkingTargetId ?? null)
      ) {
        return;
      }
      set({
        participants: {
          ...state.participants,
          [acctId]: {
            ...cur,
            spatialPos: pos,
          },
        },
      });
      // Host reveals shared party Fog of War & lazily spawns chunk roaming encounters on Overworld movement
      if (state.role === 'host' && pos.mode === 'overworld' && state.world) {
        const daylight = getDaylightPhase(state.world.clock);
        const vision = daylight === 'night' ? 3 : 5;
        const fogRes = revealFogRadius(state.world.overworldFog, pos.x, pos.y, vision);
        if (fogRes.changed || state.world.overworldSeed === undefined) {
          let nextEnts = state.world.overworldEntities ?? [];
          for (const ck of fogRes.newlyRevealedChunks) {
            nextEnts = maybeSpawnChunkEntities(state.world, ck, nextEnts);
          }
          const nextWorld: WorldConfig = {
            ...state.world,
            overworldSeed: deriveOverworldSeed(state.world),
            overworldFog: fogRes.nextFog,
            overworldEntities: nextEnts,
          };
          // Exploring new Overworld chunks clears Boredom (-12)!
          const curP = get().participants[acctId];
          const updatedParticipants =
            fogRes.newlyRevealedChunks.length > 0 && curP?.needs
              ? {
                  ...get().participants,
                  [acctId]: {
                    ...curP,
                    needs: {
                      ...curP.needs,
                      boredom: Math.max(0, Math.round(curP.needs.boredom - 12)),
                    },
                  },
                }
              : get().participants;
          set({ world: nextWorld, participants: updatedParticipants });
          persistCurrentRoom();
          broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
        }
      }
      // Lightweight throttled P2P broadcast + local persistence so reloading restores exact tile & Overworld/Interior view!
      const now = Date.now();
      const modeOrNodeChanged =
        !cur.spatialPos ||
        cur.spatialPos.mode !== pos.mode ||
        cur.spatialPos.nodeId !== pos.nodeId;
      if (modeOrNodeChanged || now - lastSpatialBroadcastAt >= 90) {
        persistCurrentRoom();
      }
      if (state.roomId && (modeOrNodeChanged || now - lastSpatialBroadcastAt >= 90)) {
        lastSpatialBroadcastAt = now;
        broadcast({
          type: 'SPATIAL_POS',
          accountId: acctId,
          pos,
        });
      }
    },

    spendAdventureStep: (staminaCost, minutes, noiseDelta = 0) => {
      const state = get();
      if (!state.world) return false;
      const acctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!acctId || !state.participants[acctId]) return false;
      const actor = state.participants[acctId];
      const cost = Math.max(0, Math.round(staminaCost));
      if (actor.energy < cost) {
        get().pushToast({
          title: 'Low Stamina — Press [Space] to End Turn',
          description: `Need ${cost} Stamina to move (have ${actor.energy}/${actor.maxEnergy}).`,
          variant: 'warning',
        });
        return false;
      }

      const nextEnergy = Math.max(0, actor.energy - cost);
      const syncedExertion = Math.max(
        0,
        Math.min(100, Math.round(100 - (nextEnergy / Math.max(1, actor.maxEnergy)) * 100))
      );
      let nextActor: CharacterProfile = {
        ...actor,
        energy: nextEnergy,
        ...(actor.needs ? { needs: { ...actor.needs, exertion: syncedExertion } } : {}),
      };
      const mins = Math.max(0, Math.round(minutes));
      let nextWorld = state.world;
      // Only Host advances authoritative world clock & simulation; Guests update stamina/profile cleanly!
      if (state.role === 'host') {
        if (mins >= 5) {
          const simStep = advanceSimulationTime({
            world: state.world,
            participants: { [acctId]: nextActor },
            minutes: mins,
          });
          nextWorld = simStep.world;
          for (const t of simStep.toasts.slice(0, 3)) {
            get().pushToast(t);
          }
          nextActor = {
            ...(simStep.participants[acctId] ?? nextActor),
            energy: nextEnergy,
            ...(simStep.participants[acctId]?.needs
              ? {
                  needs: {
                    ...simStep.participants[acctId].needs!,
                    exertion: syncedExertion,
                  },
                }
              : {}),
          };
        } else if (mins > 0) {
          const { clock: nextClock, weather: nextWeather } = advanceWorldClock(
            state.world.clock,
            state.world.weather,
            mins,
            Math.random,
            state.world.schema,
            deriveWeatherSeed(state.world)
          );
          nextWorld = { ...nextWorld, clock: nextClock, weather: nextWeather };
        }
      }
      if (noiseDelta > 0 && nextWorld.campaignMap) {
        const curNodeId = actor.currentNodeId || nextWorld.campaignMap.activeNodeId;
        nextWorld = {
          ...nextWorld,
          campaignMap: {
            ...nextWorld.campaignMap,
            nodes: nextWorld.campaignMap.nodes.map((n) =>
              n.id === curNodeId
                ? { ...n, noiseLevel: Math.min(100, (n.noiseLevel ?? 0) + noiseDelta) }
                : n
            ),
          },
        };
      }

      let engagedOverworldHostile: { name: string; id: string } | null = null;
      if (state.role === 'host' && mins > 0 && (nextWorld.overworldEntities?.length ?? 0) > 0) {
        const owPlayers = Object.values(state.participants)
          .filter((p) => p.spatialPos?.mode === 'overworld')
          .map((p) => ({ accountId: p.accountId, x: p.spatialPos!.x, y: p.spatialPos!.y }));
        const ticked = tickOverworldEntities(nextWorld, owPlayers);
        nextWorld = { ...nextWorld, overworldEntities: ticked.nextEntities };
        if (ticked.engagedHostile) {
          engagedOverworldHostile = {
            name: ticked.engagedHostile.entity.name,
            id: ticked.engagedHostile.entity.id,
          };
        }
      }

      set({
        world: nextWorld,
        participants: {
          ...state.participants,
          [acctId]: nextActor,
        },
      });
      if (state.role === 'host') {
        broadcast({ type: 'PROFILE_UPDATE', profile: nextActor });
        if (mins > 0) {
          broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
        }
      }
      if (engagedOverworldHostile) {
        get().triggerTouchCombat(engagedOverworldHostile.name, {
          overworldEntityId: engagedOverworldHostile.id,
          initiator: 'enemy_ambush',
        });
      }
      return true;
    },

    activeThreadId: null,
    activeStagePings: [],
    showResumeRecap: false,

    setActiveThreadId: (threadId) => set({ activeThreadId: threadId }),

    openOrJoinConversation: (targetKind, targetId, targetLabel) => {
      const state = get();
      if (!state.world) return null;
      const acctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!acctId) return null;
      const nodeId =
        state.participants[acctId]?.currentNodeId ||
        state.world.campaignMap?.activeNodeId ||
        'node-start';
      const day = state.world.clock?.day ?? 1;
      let workingNpcs = state.world.npcs ?? [];
      let resolvedTitle = targetLabel;
      if (targetKind === 'npc') {
        const reg = ensureOverworldNpcInRoster(state.world, targetId, nodeId);
        workingNpcs = reg.npcs;
        if (reg.matched) {
          resolvedTitle = getNpcDisplayNameForActor(reg.matched, acctId);
        }
      }

      const res = findOrJoinConversationThread({
        threads: state.world.activeThreads,
        nodeId,
        day,
        initiatorKey: makeActorKey('player', acctId),
        targetKey: makeActorKey(targetKind, targetId),
        title: resolvedTitle,
      });
      const nextWorld: WorldConfig = {
        ...state.world,
        npcs: workingNpcs,
        activeThreads: res.threads,
      };
      // Talking with NPCs or teammates relieves Boredom (-15)!
      const talkingActor = state.participants[acctId];
      const nextParticipants =
        talkingActor?.needs && talkingActor.needs.boredom > 0
          ? {
              ...state.participants,
              [acctId]: {
                ...talkingActor,
                needs: {
                  ...talkingActor.needs,
                  boredom: Math.max(0, Math.round(talkingActor.needs.boredom - 15)),
                },
              },
            }
          : state.participants;
      set({ world: nextWorld, participants: nextParticipants, activeThreadId: res.thread.id });

      // LLM-First Daily NPC Greeting: generate 1 natural contextual spoken greeting via the active LLM once per day
      // (zero hardcoded canned phrases!).
      if (targetKind === 'npc' && state.role === 'host') {
        const hasTodayEntries = state.entries.some(
          (e) => e.threadId === res.thread.id && (e.dayNumber === undefined || e.dayNumber === day)
        );
        if (!hasTodayEntries) {
          const npcObj = workingNpcs.find((n) => n.id === targetId);
          const threadIdNow = res.thread.id;
          const roomIdNow = state.roomId;
          const llmCfg = state.llmSettings;
          if (llmCfg.provider !== 'engine-only' && npcObj) {
            const wLabel = state.world.weather?.customLabel || state.world.weather?.kind || 'overcast';
            const tempC = Math.round(state.world.weather?.ambientTempC ?? 17);
            const daylight = getDaylightPhase(state.world.clock);
            const actorName = state.participants[acctId]?.name || 'a traveler';
            const knownName = resolvedTitle.startsWith('Stranger') ? 'an unnamed stranger' : npcObj.name;
            const greetSys = `You are ${knownName} (${npcObj.role}, stance: ${npcObj.stance}, trust: ${npcObj.trust ?? 0}) in "${state.world.title}" (${state.world.setting.slice(0, 180)}). Weather: ${wLabel}, ${tempC}°C, ${daylight}. Reply with ONLY 1 short natural in-character spoken greeting line (max 22 words, no narration, no quotes wrapper, no meta labels).`;
            const greetUsr = `${actorName} approaches you for the first time today. Greet them naturally in character.`;
            void generateGmResponse({
              prompt: `${greetSys}\n\n${greetUsr}`,
              messages: [
                { role: 'system', content: greetSys },
                { role: 'user', content: greetUsr },
              ],
              stopSequences: ['\n'],
              settings: { ...llmCfg, maxLength: 64 },
              onStatus: () => {},
            })
              .then((resLlm) => {
                const cur = get();
                if (cur.roomId !== roomIdNow || !resLlm?.text?.trim()) return;
                const cleanLine = resLlm.text
                  .replace(/^\[NPC_REPLY:[^\]]*\]\s*/i, '')
                  .replace(/^["“]+|["”]+$/g, '')
                  .trim()
                  .slice(0, 180);
                if (!cleanLine) return;
                commitEntryAsHost({
                  id: `npc-greet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  seq: get().lastSeq + 1,
                  kind: 'dialogue',
                  authorPeerId: 'npc',
                  authorName: resolvedTitle,
                  content: cleanLine,
                  timestamp: Date.now(),
                  dayNumber: day,
                  threadId: threadIdNow,
                  worldClockLabel: formatWorldClock(cur.world?.clock),
                  cardMeta: {
                    cardType: 'action_beat',
                    actionCategory: 'social',
                    emoji: '💬',
                  },
                });
              })
              .catch(() => {
                // Silent fallback if LLM unavailable
              });
          }
        }
      }

      persistCurrentRoom();
      if (state.role === 'host') {
        broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
      } else {
        broadcast(
          {
            type: 'OPEN_CONVERSATION_REQUEST',
            accountId: acctId,
            targetKind,
            targetId,
            targetLabel: resolvedTitle,
          },
          state.hostPeerId ?? undefined
        );
      }
      return res.thread.id;
    },

    generateNpcPortrait: async (npcId) => {
      const state = get();
      if (!state.world) return;
      const npc = (state.world.npcs ?? []).find((n) => n.id === npcId);
      if (!npc) return;
      if (state.imageStatus.state === 'queued' || state.imageStatus.state === 'generating') {
        get().pushToast({
          variant: 'info',
          title: 'Image Generator Busy',
          description: 'Wait for the current image generation to finish.',
          durationMs: 2600,
        });
        return;
      }
      const prompt = buildNpcPortraitPrompt(npc, state.world);
      set({
        imageStatus: { state: 'generating' },
      });
      try {
        const res = await generateImage({
          prompt,
          aspect: 'avatar',
          imageSettings: state.imageSettings,
          hordeApiKey: state.llmSettings.hordeApiKey,
          onStatus: (st) => set({ imageStatus: st }),
        });
        const cur = get();
        if (!cur.world || !res?.imageDataUrl) {
          set({ imageStatus: IDLE_IMAGE });
          return;
        }
        const nextWorld: WorldConfig = {
          ...cur.world,
          npcs: (cur.world.npcs ?? []).map((n) =>
            n.id === npcId ? { ...n, avatarDataUrl: res.imageDataUrl } : n
          ),
        };
        set({ world: nextWorld, imageStatus: IDLE_IMAGE });
        if (cur.role === 'host') {
          broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
        } else {
          broadcast(
            { type: 'NPC_PORTRAIT_UPDATE', npcId, avatarDataUrl: res.imageDataUrl },
            cur.hostPeerId ?? undefined
          );
        }
        persistCurrentRoom();
        get().pushToast({
          variant: 'success',
          title: 'Portrait Generated',
          description: `Saved character portrait for ${npc.role}.`,
          durationMs: 3000,
        });
      } catch (err) {
        set({ imageStatus: IDLE_IMAGE });
        get().pushToast({
          variant: 'warning',
          title: 'Portrait Generation Failed',
          description:
            err instanceof Error ? err.message : 'Configure an image provider in Settings.',
          durationMs: 4200,
        });
      }
    },

    giveItemToPlayer: (targetAccountId, itemId) => {
      const state = get();
      const acctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!acctId || !state.world) return;
      const sender = state.participants[acctId];
      const recipient = state.participants[targetAccountId];
      if (!sender || !recipient || sender.accountId === recipient.accountId) return;
      const idx = sender.gear.findIndex((g) => g.id === itemId);
      if (idx < 0) return;
      const item = sender.gear[idx];
      const nextSenderGear = [...sender.gear];
      if ((item.uses ?? 1) > 1) {
        nextSenderGear[idx] = { ...item, uses: (item.uses ?? 1) - 1 };
      } else {
        nextSenderGear.splice(idx, 1);
      }
      const nextRecipientGear = [...recipient.gear];
      const existingRecIdx = nextRecipientGear.findIndex(
        (g) => g.name.toLowerCase() === item.name.toLowerCase() && g.kind === item.kind
      );
      if (existingRecIdx >= 0 && nextRecipientGear[existingRecIdx].uses !== undefined) {
        nextRecipientGear[existingRecIdx] = {
          ...nextRecipientGear[existingRecIdx],
          uses: (nextRecipientGear[existingRecIdx].uses ?? 1) + 1,
        };
      } else {
        nextRecipientGear.push({
          ...item,
          id: createId(),
          ...(item.uses !== undefined ? { uses: 1 } : {}),
          equipped: false,
        });
      }

      const updatedSender: CharacterProfile = { ...sender, gear: nextSenderGear };
      const updatedRecipient: CharacterProfile = { ...recipient, gear: nextRecipientGear };
      set({
        participants: {
          ...state.participants,
          [updatedSender.accountId]: updatedSender,
          [updatedRecipient.accountId]: updatedRecipient,
        },
      });
      if (state.role === 'host') {
        broadcast({ type: 'PROFILE_UPDATE', profile: updatedSender });
        broadcast({ type: 'PROFILE_UPDATE', profile: updatedRecipient });
        commitEntryAsHost({
          id: createId(),
          seq: get().lastSeq + 1,
          kind: 'system',
          authorPeerId: 'host',
          authorName: 'Trade',
          content: `${sender.name} handed ${item.name} to ${recipient.name}.`,
          timestamp: Date.now(),
        });
        persistCurrentRoom();
      }
      get().pushToast({
        title: `Gave ${item.name} to ${recipient.name}`,
        variant: 'success',
      });
    },

    triggerTouchCombat: (enemyName, options) => {
      const state = get();
      if (!state.world?.campaignMap || state.world.combat?.active) return;
      const acctId = getActiveAccount(state)?.id || state.selfPeerId;
      const actor = acctId ? state.participants[acctId] : undefined;
      const initiator = options?.initiator ?? 'mutual';

      // Guests delegate combat start to Host so every online peer enters the exact same encounter!
      if (state.role === 'guest') {
        broadcast(
          {
            type: 'TRIGGER_COMBAT_REQUEST',
            accountId: acctId || state.selfPeerId || '',
            enemyName,
            overworldEntityId: options?.overworldEntityId,
            initiator,
          },
          state.hostPeerId ?? undefined
        );
        return;
      }

      // 1. Overworld Roaming Hostile Combat (persistent OverworldEntity!)
      if (options?.overworldEntityId || actor?.spatialPos?.mode === 'overworld') {
        const owEnt =
          (state.world.overworldEntities ?? []).find(
            (e) => !e.defeated && e.hp > 0 && e.id === options?.overworldEntityId
          ) ??
          (state.world.overworldEntities ?? []).find(
            (e) =>
              !e.defeated &&
              e.hp > 0 &&
              e.kind === 'hostile' &&
              (!enemyName || e.name.toLowerCase() === enemyName.toLowerCase())
          );
        if (owEnt) {
          const entered = enterOverworldCombat(state.world, owEnt, initiator);
          if (!entered.entered) return;
          set({ world: entered.world });
          if (state.role === 'host') {
            broadcast({ type: 'WORLD_UPDATE', world: entered.world });
            persistCurrentRoom();
          }
          get().pushToast({
            title:
              initiator === 'player'
                ? `Surprise Ambush: ${owEnt.name}!`
                : `Engaged ${owEnt.name}!`,
            description: 'Overworld tactical combat started.',
            variant: 'warning',
          });
          return;
        }
      }

      // 2. Interior Room Combat
      const nodeId = actor?.currentNodeId || state.world.campaignMap.activeNodeId;
      const entered = enterCombat(state.world, nodeId, initiator);
      if (!entered.entered) return;
      set({ world: entered.world });
      if (state.role === 'host') {
        broadcast({ type: 'WORLD_UPDATE', world: entered.world });
        persistCurrentRoom();
      }
      get().pushToast({
        title:
          initiator === 'player'
            ? `Surprise Ambush: ${enemyName || 'Hostiles'}!`
            : `Engaged ${enemyName || 'Hostiles'}!`,
        description: 'Tactical combat started.',
        variant: 'warning',
      });
    },

    proposeTimeSkip: (minutes, reason = 'Rest & recover') => {
      const state = get();
      if (!state.world) return;
      const acctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!acctId || state.participants[acctId]?.body?.deceased) return;
      const actorName = state.participants[acctId]?.name || 'Player';
      const onlineIds = state.onlineAccountIds.filter(
      (id) => Boolean(state.participants[id]) && !state.participants[id]?.isSleeping
    );
      // Solo or single online player: skip immediately without a ready-check modal
      if (onlineIds.length <= 1) {
        executeApprovedTimeSkip(minutes, reason);
        return;
      }
      const skip = {
        id: createId(),
        proposerAccountId: acctId,
        proposerName: actorName,
        minutes: Math.max(15, Math.min(720, Math.round(minutes))),
        reason,
        readyAccountIds: [acctId],
        createdAt: Date.now(),
      };
      const nextWorld: WorldConfig = {
        ...state.world,
        pendingTimeSkip: skip,
      };
      set({ world: nextWorld });
      broadcast({ type: 'WORLD_UPDATE', world: nextWorld });
    },

    voteTimeSkip: (action) => {
      const state = get();
      const pending = state.world?.pendingTimeSkip;
      const acctId = getActiveAccount(state)?.id || state.selfPeerId;
      if (!pending || !acctId) return;
      if (state.role === 'host') {
        applyHostTimeSkipVote(acctId, pending.id, action);
      } else {
        broadcast({
          type: 'TIME_SKIP_VOTE',
          accountId: acctId,
          skipId: pending.id,
          action,
        });
      }
    },

    clearTransportError: () => set({ transportError: null }),
  };
});
