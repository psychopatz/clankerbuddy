import { create } from 'zustand';
import { DEFAULT_GM_INSTRUCTIONS, PLAYER_COLORS, WORLD_PRESETS } from '../data/presets';
import { playSoundEffect, primeAudioContext } from '../services/audio/sfx';
import { selectComputeCandidates } from '../services/compute/balancer';
import { detectLocalHardware } from '../services/compute/hardware';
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
import { buildRagQueryText, splitRecentAndArchive } from '../services/rag/chunker';
import {
  getRagWorkerStatus,
  retrieveRelevantMemories,
  subscribeRagWorkerStatus,
  warmupOnnxRagModel,
} from '../services/rag/ragEngine';
import {
  advanceTurnQueue,
  assessActionRisk,
  buildFallbackChoices,
  buildSuggestedChoices,
  createInitialRoundState,
  generateRollSeed,
  getDiceSpec,
  parseGmResponseWithChoices,
  rollDiceWithCall,
  startNextRound,
  syncRoundQueue,
} from '../services/rpg/mechanics';
import { validateGmOutput } from '../services/rpg/validator';
import {
  clearPendingJob,
  deleteRoomRecord,
  getPendingJobsForRoom,
  loadAccounts,
  loadActiveAccountId,
  loadImageSettings,
  loadLlmSettings,
  loadRagSettings,
  loadRoomsMap,
  loadSoundEnabled,
  normalizeParticipantsMap,
  normalizeWorldConfig,
  parseImportedRoomJson,
  saveAccounts,
  saveActiveAccountId,
  saveImageSettings,
  saveLlmSettings,
  savePendingJob,
  saveRagSettings,
  saveRoomRecord,
  saveSoundEnabled,
} from '../services/storage/localStore';
import type { TransportAdapter } from '../services/transport/adapter';
import { TrysteroAdapter } from '../services/transport/trysteroAdapter';
import type { WireMessage } from '../types/protocol';
import type {
  AiJobStatus,
  BalancingMode,
  CharacterProfile,
  ComputePolicy,
  ComputeRole,
  DiceBroadcastEvent,
  DicePresetId,
  DiceThrowVector,
  GenerationTelemetry,
  HordeAccountStatus,
  ImageJobStatus,
  ImageSettings,
  InterruptedGeneration,
  LlmSettings,
  LocalAccount,
  ModelOption,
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
  StoryEntry,
  SubmitEntryKind,
  ToastItem,
  ToastVariant,
  TypingChannel,
  TypingPeerInfo,
  WorldConfig,
} from '../types/rpg';
import { buildInviteUrl, generateRoomId } from '../utils/invite';

const IDLE_AI: AiJobStatus = { state: 'idle' };
const IDLE_IMAGE: ImageJobStatus = { state: 'idle' };
const DEFAULT_COMPUTE_POLICY: ComputePolicy = {
  balancingMode: 'auto',
  pinnedLlmAccountId: null,
  pinnedImageAccountId: null,
  pinnedRagAccountId: null,
};

let activeTransport: TransportAdapter | null = null;
let activeAbortController: AbortController | null = null;
let activeLocalJobId: string | null = null;
let activeRemoteJobId: string | null = null;
let activeRemoteLlmPeerId: string | null = null;
let stickyHordeModel: string | null = null;
const sessionExcludedHordeModels = new Set<string>();

interface ActiveLlmAttemptContext {
  mode: 'respond' | 'continue' | 'digest';
  recalledMemories: RecalledMemory[];
  recentWindowEntries: number;
  remainingCandidateAccountIds: string[];
  startedAt: number;
  validationRetries: number;
}
let activeLlmAttempt: ActiveLlmAttemptContext | null = null;

let activeImageAbortController: AbortController | null = null;
let activeLocalImageJobId: string | null = null;
let activeRemoteImageJobId: string | null = null;
let activeRemoteImagePeerId: string | null = null;

interface ActiveImageAttemptContext {
  renderPrompt: string;
  displayPrompt: string;
  targetEntryId?: string;
  remainingCandidateAccountIds: string[];
  startedAt: number;
}
let activeImageAttempt: ActiveImageAttemptContext | null = null;

export async function getTransportDebugSnapshot(): Promise<{
  relays: RelaySocketDetail[];
  peers: PeerNetworkStats[];
}> {
  if (!activeTransport) {
    return { relays: [], peers: [] };
  }
  const relays = activeTransport.getRelayDetails();
  const peers = await activeTransport.getPeerNetworkStats();
  return { relays, peers };
}

interface PendingRemoteRag {
  resolve: (res: {
    memories: RecalledMemory[];
    method: 'onnx+bm25' | 'openai+bm25' | 'bm25';
    model: string;
    poolSize: number;
  }) => void;
  reject: (err: Error) => void;
  timer: number;
}
const pendingRemoteRagJobs = new Map<string, PendingRemoteRag>();

let relayPollTimer: number | null = null;
let turnTimerInterval: number | null = null;
let guestHadSynced = false;
let guestLostHost = false;
let lastTypingBroadcastAt = 0;
let lastTypingBroadcastState = false;
let lastTypingBroadcastChannel: TypingChannel = 'ic';

const TYPING_TTL_MS = 5500;
const TYPING_THROTTLE_MS = 1100;

const processedClientMsgIds = new Set<string>();
const peerToAccountMap = new Map<string, string>();
const kickedAccountIds = new Set<string>();
const toastTimers = new Map<string, number>();

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function makeRoomRecordFromState(state: RpgState): RoomRecord | null {
  if (!state.roomId || !state.role || !state.world) return null;
  return {
    roomId: state.roomId,
    role: state.role,
    createdAt: state.roomCreatedAt || Date.now(),
    updatedAt: Date.now(),
    world: state.world,
    participants: state.participants,
    entries: state.entries,
    lastSeq: state.lastSeq,
    roundState: state.roundState,
  };
}

export interface TurnTrackerInfo {
  actedAccountIds: string[];
  waitingNames: string[];
  totalPlayers: number;
}

export function computeFreeformTurnTracker(
  entries: StoryEntry[],
  participants: Record<string, CharacterProfile>,
  onlineAccountIds: string[]
): TurnTrackerInfo {
  let lastGmIndex = -1;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].kind === 'gm') {
      lastGmIndex = i;
      break;
    }
  }

  const actedSet = new Set<string>();
  for (let i = lastGmIndex + 1; i < entries.length; i += 1) {
    const e = entries[i];
    if (
      e.kind === 'action' ||
      e.kind === 'risky_action' ||
      e.kind === 'dialogue' ||
      e.kind === 'pass'
    ) {
      const id = e.authorAccountId || e.authorPeerId;
      actedSet.add(id);
    }
  }

  const onlineSet = new Set(onlineAccountIds);
  const activePlayers = Object.values(participants).filter((p) => onlineSet.has(p.accountId));
  const waitingNames = activePlayers
    .filter((p) => !actedSet.has(p.accountId))
    .map((p) => p.name);

  return {
    actedAccountIds: Array.from(actedSet),
    waitingNames,
    totalPlayers: activePlayers.length,
  };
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
  characterName: string;
  persona: string;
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

  // Audio & UI notifications
  soundEnabled: boolean;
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

  // Audio & Toast actions
  toggleSound: () => void;
  pushToast: (input: PushToastInput) => void;
  dismissToast: (id: string) => void;

  // Local account actions
  createLocalAccount: (input: CreateAccountInput) => LocalAccount;
  selectLocalAccount: (accountId: string) => void;
  updateActiveAccount: (patch: Partial<Omit<LocalAccount, 'id' | 'createdAt'>>) => void;
  deleteLocalAccount: (accountId: string) => void;
  signOutLocalAccount: () => void;

  // LLM, Image, Horde Key, ONNX & RAG actions
  updateLlmSettings: (patch: Partial<LlmSettings>) => void;
  refreshModels: () => Promise<void>;
  checkHordeAccount: () => Promise<void>;
  warmupOnnxLlm: () => Promise<void>;
  updateImageSettings: (patch: Partial<ImageSettings>) => void;
  refreshImageModels: () => Promise<void>;
  updateRagSettings: (patch: Partial<RagSettings>) => void;
  warmupRagModel: () => Promise<void>;

  // Compute balancing & role pinning actions (Host)
  setBalancingMode: (mode: BalancingMode) => void;
  pinComputeRole: (role: ComputeRole, accountId: string | null) => void;
  assignAiRunner: (accountId: string) => void;

  // Room lifecycle actions
  createRoom: (params: CreateRoomParams) => void;
  resumeSavedRoom: (roomId: string, passphrase?: string) => void;
  joinRoomAsGuest: (params: JoinRoomParams) => void;
  leaveRoom: () => Promise<void>;
  deleteSavedRoom: (roomId: string) => void;
  importSavedRoom: (rawJson: string) => RoomRecord;

  // In-room RPG, Image & moderation actions
  kickParticipant: (accountId: string) => void;
  updateCharacterSheet: (
    accountId: string,
    patch: Partial<Pick<CharacterProfile, 'hp' | 'maxHp' | 'condition' | 'inventory'>>
  ) => void;
  skipActiveTurn: (reason?: string, isTimeout?: boolean) => void;
  resumePausedRound: () => void;
  forceResolveRound: () => void;
  summarizeStoryToMemory: () => Promise<void>;
  submitEntry: (
    kind: SubmitEntryKind,
    content: string,
    options?: {
      forceRoll?: boolean;
      diceId?: DicePresetId;
      calledNumber?: number;
      throwVector?: DiceThrowVector;
    }
  ) => void;
  openRollTray: (roll: PendingLocalRoll) => void;
  closeRollTray: () => void;
  clearActiveDiceEvent: () => void;
  editEntry: (id: string, content: string) => void;
  rewindFromSeq: (fromSeq: number) => void;
  updateWorld: (patch: Partial<WorldConfig>) => void;
  triggerGm: (mode?: 'respond' | 'continue') => Promise<void>;
  regenerateLastGm: () => Promise<void>;
  cancelGmGeneration: () => void;
  requestSceneImage: (customPrompt: string, targetEntryId?: string) => Promise<void>;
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
const initialActiveAccountId =
  storedActiveId && initialAccounts.some((a) => a.id === storedActiveId) ? storedActiveId : null;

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
    if (relayPollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(relayPollTimer);
      relayPollTimer = null;
    }
    if (turnTimerInterval !== null && typeof window !== 'undefined') {
      window.clearInterval(turnTimerInterval);
      turnTimerInterval = null;
    }
    for (const [id, pending] of pendingRemoteRagJobs.entries()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error('Disconnected'));
      pendingRemoteRagJobs.delete(id);
    }
  };

  const broadcast = (message: WireMessage, targetPeerId?: string) => {
    if (!activeTransport) return;
    void activeTransport.send(message, targetPeerId).catch(() => {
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
      textJobs: existing?.textJobs ?? 0,
      imageJobs: existing?.imageJobs ?? 0,
      ragJobs: existing?.ragJobs ?? 0,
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

  let lastAiStatusBroadcastAt = 0;
  let lastAiStatusBroadcastState: AiJobStatus['state'] = 'idle';
  let lastLlmCheckpointAt = 0;

  const checkpointActiveLlmAsHost = (status: AiJobStatus, force = false) => {
    const state = get();
    if (state.role !== 'host' || !state.roomId) return;
    if (status.state !== 'queued' && status.state !== 'generating') return;
    const now = Date.now();
    if (!force && now - lastLlmCheckpointAt < 1100) return;
    lastLlmCheckpointAt = now;
    savePendingJob({
      id: status.jobId || createId(),
      roomId: state.roomId,
      kind: 'llm',
      mode: activeLlmAttempt?.mode || 'respond',
      provider: status.provider || state.llmSettings.provider,
      model: status.model || getActiveModelLabel(state.llmSettings),
      runnerName: status.runnerName,
      hordeJobId: status.provider === 'horde' ? status.jobId : undefined,
      partialText: status.partialText,
      roundNumber: state.world?.gameMode === 'round_robin' ? state.roundState.roundNumber : undefined,
      startedAt: status.startedAt || now,
      interruptedAt: now,
      reason: 'Browser reloaded or closed mid-generation.',
    });
  };

  const updateAndBroadcastAiStatus = (status: AiJobStatus) => {
    set({ aiStatus: status });
    if (get().role === 'host') {
      const now = Date.now();
      const stateChanged = status.state !== lastAiStatusBroadcastState;
      const isStreamingUpdate = status.state === 'generating' && Boolean(status.partialText);
      if (status.state === 'queued' || status.state === 'generating') {
        checkpointActiveLlmAsHost(status, stateChanged || Boolean(status.jobId && status.provider === 'horde'));
      }
      if (stateChanged || !isStreamingUpdate || now - lastAiStatusBroadcastAt >= 320) {
        lastAiStatusBroadcastAt = now;
        lastAiStatusBroadcastState = status.state;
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
    return {
      accountId,
      peerId,
      handle: acct?.handle.trim() || (role === 'host' ? 'host' : 'player'),
      name: acct?.characterName.trim() || acct?.handle.trim() || 'Adventurer',
      persona: acct?.persona.trim() || '',
      role,
      color: acct?.color || PLAYER_COLORS[0],
      avatarDataUrl: acct?.avatarDataUrl,
      hp: existing?.hp ?? 6,
      maxHp: existing?.maxHp ?? 6,
      condition: existing?.condition || 'Healthy',
      inventory: existing?.inventory ?? [],
    };
  };

  const computeHostOnlineAccounts = (): string[] => {
    const state = get();
    const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
    const setIds = new Set<string>();
    if (selfAccountId) setIds.add(selfAccountId);
    for (const peerId of state.connectedPeerIds) {
      const mapped = peerToAccountMap.get(peerId);
      if (mapped && !kickedAccountIds.has(mapped)) {
        setIds.add(mapped);
      }
    }
    return Array.from(setIds);
  };

  const syncHostPresenceAndQueue = (autoResolveIfReady = true) => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;

    const onlineAccountIds = computeHostOnlineAccounts();
    set({ onlineAccountIds });
    broadcast({ type: 'PRESENCE_SYNC', onlineAccountIds });

    if (state.world.gameMode === 'round_robin') {
      const { roundState, roundReadyToResolve } = syncRoundQueue(
        state.roundState,
        onlineAccountIds,
        state.world.turnTimerSec
      );
      setAndBroadcastRoundState(roundState);

      if (
        autoResolveIfReady &&
        roundReadyToResolve &&
        state.aiStatus.state !== 'queued' &&
        state.aiStatus.state !== 'generating'
      ) {
        setAndBroadcastRoundState({
          ...roundState,
          phase: 'resolving',
          activeTurnAccountId: null,
          turnStartedAt: null,
          turnDeadlineAt: null,
        });
        void get().triggerGm('respond');
      }
    }
  };

  const commitEntryAsHost = (entry: StoryEntry) => {
    set((s) => {
      const nextTyping = { ...s.typingPeers };
      if (entry.authorAccountId) delete nextTyping[entry.authorAccountId];
      if (entry.authorPeerId) delete nextTyping[entry.authorPeerId];
      return {
        entries: [...s.entries, entry],
        lastSeq: Math.max(s.lastSeq, entry.seq),
        typingPeers: nextTyping,
      };
    });
    persistCurrentRoom();
    broadcast({ type: 'ENTRY_COMMIT', entry });
  };

  const maybeAutoTriggerFreeformGm = () => {
    const state = get();
    if (state.role !== 'host' || !state.world) return;
    if (state.world.gameMode !== 'freeform') return;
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
    calledNumber?: number;
    throwVector?: DiceThrowVector;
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

    if (!isOoc && state.world.gameMode === 'round_robin') {
      if (state.roundState.phase === 'resolving') {
        reject('Wait for the Game Master to finish resolving this round.');
        return;
      }
      if (
        state.roundState.activeTurnAccountId &&
        state.roundState.activeTurnAccountId !== params.accountId
      ) {
        const activeName =
          state.participants[state.roundState.activeTurnAccountId]?.name || 'another player';
        reject(`It is currently ${activeName}'s turn. Use OOC chat while waiting.`);
        return;
      }
    }

    const sender = state.participants[params.accountId];
    const nextSeq = get().lastSeq + 1;
    const risk = assessActionRisk(params.kind, clean, { forceRoll: params.forceRoll });
    const diceId = params.diceId || state.world.dicePreset || '2d6';
    const spec = getDiceSpec(diceId);
    const defaultCall = Math.round((spec.min + spec.max) / 2);
    const effectiveCall =
      typeof params.calledNumber === 'number' && Number.isFinite(params.calledNumber)
        ? Math.max(spec.min, Math.min(spec.max, Math.round(params.calledNumber)))
        : defaultCall;
    const roll = risk.requiresRoll
      ? rollDiceWithCall({
          diceId,
          category: risk.category,
          calledNumber: effectiveCall,
        })
      : undefined;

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
        state.world.gameMode === 'round_robin' && !isOoc
          ? state.roundState.roundNumber
          : undefined,
      roll,
    };

    const finalizeCommit = () => {
      if (!get().roomId) return;

      if (!isOoc && get().world?.gameMode === 'round_robin') {
        const fresh = get();
        const { roundState, roundComplete, pausedForAfk } = advanceTurnQueue(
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
        if (roundComplete) {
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
        category: risk.category || 'Check',
        diceId,
        calledNumber: effectiveCall,
        seed: generateRollSeed(),
        throwVector: params.throwVector ?? {
          startX: 0.22,
          startY: 0.72,
          vx: 1.55,
          vy: -1.15,
          spin: 16,
        },
        roll,
        createdAt: Date.now(),
      };
      set({ activeDiceEvent: event, pendingLocalRoll: null });
      broadcast({ type: 'DICE_BROADCAST', event });
      if (typeof window !== 'undefined') {
        window.setTimeout(finalizeCommit, 2050);
      } else {
        finalizeCommit();
      }
      return;
    }

    finalizeCommit();
  };

  const finalizeAiOutputAsHost = (params: {
    mode: 'respond' | 'continue' | 'digest';
    rawText: string;
    model: string;
    runnerAccountId?: string;
    skipValidation?: boolean;
  }) => {
    const fresh = get();
    if (!fresh.roomId || !fresh.world) return;

    const startedAt = activeLlmAttempt?.startedAt ?? Date.now();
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
      activeLlmAttempt = null;
      activeRemoteLlmPeerId = null;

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
    const validation = validateGmOutput({
      rawText: params.rawText,
      participantNames,
      fallbackContext: {
        location: fresh.world.location,
        sceneThreat: fresh.world.sceneThreat,
      },
    });

    if (!params.skipValidation && !validation.valid) {
      const badModel = params.model.trim();
      const isHordeWorker =
        activeProvider === 'horde' &&
        badModel &&
        badModel !== 'AI Horde' &&
        !badModel.includes('(Recovered)');

      if (isHordeWorker) {
        sessionExcludedHordeModels.add(badModel);
        if (stickyHordeModel === badModel) {
          stickyHordeModel = null;
        }
      }

      if (activeLlmAttempt && activeLlmAttempt.validationRetries < 1) {
        activeLlmAttempt.validationRetries += 1;
        const selfAccountId = getActiveAccount(fresh)?.id || fresh.selfPeerId;
        const nextAcct =
          activeLlmAttempt.remainingCandidateAccountIds.shift() ||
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
      activeLlmAttempt = null;
      activeRemoteLlmPeerId = null;
      updateAndBroadcastAiStatus({
        state: 'error',
        error: `Blocked incoherent output from ${params.model || 'worker'} (${
          validation.reason || 'invalid reply'
        }). Click Retry to try another model.`,
      });
      return;
    }

    // Lock sticky Horde model on first valid response so voice/coherence stay consistent across rounds
    if (
      activeProvider === 'horde' &&
      params.model &&
      params.model !== 'AI Horde' &&
      !params.model.includes('(Recovered)') &&
      (fresh.llmSettings.hordeFastMode || !isSmallOrDebugHordeModel(params.model))
    ) {
      stickyHordeModel = params.model;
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

    activeLlmAttempt = null;
    activeRemoteLlmPeerId = null;

    const parsed = validation.parsed.content
      ? validation.parsed
      : parseGmResponseWithChoices(params.rawText, participantNames, {
          location: fresh.world.location,
          sceneThreat: fresh.world.sceneThreat,
        });

    const nextSeq = fresh.lastSeq + 1;
    const gmEntry: StoryEntry = {
      id: createId(),
      seq: nextSeq,
      kind: 'gm',
      authorPeerId: 'gm',
      authorName: 'Game Master',
      content: parsed.content,
      timestamp: Date.now(),
      model: params.model,
      roundNumber:
        fresh.world.gameMode === 'round_robin' ? fresh.roundState.roundNumber : undefined,
      choices: parsed.choices,
    };

    commitEntryAsHost(gmEntry);
    updateAndBroadcastAiStatus(IDLE_AI);

    if (fresh.world.gameMode === 'round_robin') {
      const latest = get();
      const nextRound = startNextRound(
        latest.roundState,
        latest.onlineAccountIds,
        latest.world!.turnTimerSec
      );
      setAndBroadcastRoundState(nextRound);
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

    const startedAt = activeImageAttempt?.startedAt ?? Date.now();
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

    activeImageAttempt = null;
    activeRemoteImagePeerId = null;

    if (params.targetEntryId && fresh.entries.some((e) => e.id === params.targetEntryId)) {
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
          fresh.world?.gameMode === 'round_robin' ? fresh.roundState.roundNumber : undefined,
      };
      commitEntryAsHost(entry);
    }

    updateAndBroadcastImageStatus(IDLE_IMAGE);
    playSoundEffect('image_ready', get().soundEnabled);
    get().pushToast({
      variant: 'success',
      title: 'Scene illustration ready',
      description: `Rendered via ${params.model} and synced to the party.`,
    });
  };

  const stripHeavyMedia = (
    entries: StoryEntry[],
    participants: Record<string, CharacterProfile>
  ) => {
    const lightEntries: StoryEntry[] = entries.map(({ imageDataUrl: _img, ...rest }) => rest);
    const lightParticipants: Record<string, CharacterProfile> = {};
    for (const [k, p] of Object.entries(participants)) {
      const { avatarDataUrl: _av, ...rest } = p;
      lightParticipants[k] = rest;
    }
    return { lightEntries, lightParticipants };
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
            pendingRemoteRagJobs.delete(ragJobId);
            reject(new Error('Remote RAG timed out'));
          }, 12_000);
          pendingRemoteRagJobs.set(ragJobId, { resolve, reject, timer });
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

    // Local retrieval (ONNX Web Worker / OpenAI-compat / BM25)
    const localRes = await retrieveRelevantMemories({
      queryText,
      archiveEntries,
      participants: participantList,
      settings: state.ragSettings,
      topK,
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
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }

    const abortController = new AbortController();
    activeAbortController = abortController;
    activeLocalJobId = params.jobId;

    const settings = get().llmSettings;
    const compactMode =
      (settings.provider === 'horde' && Boolean(settings.hordeFastMode)) ||
      (settings.provider === 'onnx' && isSmallOrDebugHordeModel(settings.onnxModel));
    const effectiveSettings: LlmSettings = compactMode
      ? {
          ...settings,
          maxLength: Math.min(settings.maxLength, 220),
        }
      : settings;

    const participantList = Object.values(params.participants);
    const runnerName =
      (params.runnerAccountId && params.participants[params.runnerAccountId]?.name) ||
      getActiveAccount(get())?.characterName ||
      'Host';

    let prompt: string;
    let messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
    let stopSequences: string[];

    if (params.mode === 'digest') {
      const digest = buildDigestPrompt(params.world, participantList, params.entries);
      prompt = digest.prompt;
      messages = digest.messages;
      stopSequences = ['\n###', '\nCHRONICLE:'];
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
      });
      prompt = built.prompt;
      messages = built.messages;
      stopSequences = built.stopSequences;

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
        preferredModel: stickyHordeModel,
        excludedModels: Array.from(sessionExcludedHordeModels),
        signal: abortController.signal,
        onStatus: reportStatus,
      });

      const fresh = get();
      if (!fresh.roomId || activeLocalJobId !== params.jobId) return;

      if (params.replyToHostPeerId) {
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
          mode: params.mode,
          rawText: result.text,
          model: result.model,
          runnerAccountId: params.runnerAccountId,
        });
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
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
            roundNumber: get().world?.gameMode === 'round_robin' ? get().roundState.roundNumber : undefined,
            startedAt: curStatus.startedAt || Date.now(),
            interruptedAt: Date.now(),
            reason: 'Cancelled mid-stream — partial narration preserved.',
          };
          savePendingJob(recovered);
          set({ interruptedLlm: recovered });
        } else if (curRoomId) {
          clearPendingJob(curRoomId, 'llm');
        }
        activeLlmAttempt = null;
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
        if (activeLlmAttempt && activeLlmAttempt.remainingCandidateAccountIds.length > 0) {
          const nextAcct = activeLlmAttempt.remainingCandidateAccountIds.shift()!;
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
              roundNumber: get().world?.gameMode === 'round_robin' ? get().roundState.roundNumber : undefined,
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
          activeLlmAttempt = null;
        }
      }
    } finally {
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
      if (activeLocalJobId === params.jobId) {
        activeLocalJobId = null;
      }
    }
  };

  const launchLlmOnCandidateAsHost = async (targetAccountId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.roomId || !state.world || !activeLlmAttempt) return;

    const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
    const targetCap = state.peerCapabilities[targetAccountId];
    const targetPeerId = targetCap?.peerId || state.participants[targetAccountId]?.peerId;
    const jobId = createId();

    if (
      targetAccountId !== selfAccountId &&
      targetPeerId &&
      state.connectedPeerIds.includes(targetPeerId)
    ) {
      activeRemoteJobId = jobId;
      activeRemoteLlmPeerId = targetPeerId;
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
          mode: activeLlmAttempt.mode,
          world: state.world,
          participants: lightParticipants,
          entries: lightEntries,
          roundState: state.roundState,
          recalledMemories: activeLlmAttempt.recalledMemories,
          recentWindowEntries: activeLlmAttempt.recentWindowEntries,
        },
        targetPeerId
      );
      return;
    }

    await executeLocalLlmJob({
      jobId,
      mode: activeLlmAttempt.mode,
      world: state.world,
      participants: state.participants,
      entries: state.entries,
      roundState: state.roundState,
      recalledMemories: activeLlmAttempt.recalledMemories,
      recentWindowEntries: activeLlmAttempt.recentWindowEntries,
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
    if (activeImageAbortController) {
      activeImageAbortController.abort();
      activeImageAbortController = null;
    }

    const abortController = new AbortController();
    activeImageAbortController = abortController;
    activeLocalImageJobId = params.jobId;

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
        aspect: 'scene',
        imageSettings,
        hordeApiKey: llmSettings.hordeApiKey,
        signal: abortController.signal,
        onStatus: reportStatus,
      });

      const fresh = get();
      if (!fresh.roomId || activeLocalImageJobId !== params.jobId) return;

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
        activeImageAttempt = null;
        updateAndBroadcastImageStatus(IDLE_IMAGE);
      } else {
        if (params.runnerAccountId) {
          recordPeerJobOutcome(params.runnerAccountId, 'image', false);
        }
        const message = err instanceof Error ? err.message : 'Image generation failed.';
        if (activeImageAttempt && activeImageAttempt.remainingCandidateAccountIds.length > 0) {
          const nextAcct = activeImageAttempt.remainingCandidateAccountIds.shift()!;
          get().pushToast({
            variant: 'warning',
            title: 'Image failover',
            description: 'Retrying scene render on another connected client...',
          });
          void launchImageOnCandidateAsHost(nextAcct);
        } else {
          activeImageAttempt = null;
          updateAndBroadcastImageStatus({ state: 'error', error: message });
          get().pushToast({
            variant: 'error',
            title: 'Image generation failed',
            description: message,
          });
        }
      }
    } finally {
      if (activeImageAbortController === abortController) {
        activeImageAbortController = null;
      }
      if (activeLocalImageJobId === params.jobId) {
        activeLocalImageJobId = null;
      }
    }
  };

  const launchImageOnCandidateAsHost = async (targetAccountId: string) => {
    const state = get();
    if (state.role !== 'host' || !state.roomId || !activeImageAttempt) return;

    const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
    const targetCap = state.peerCapabilities[targetAccountId];
    const targetPeerId = targetCap?.peerId || state.participants[targetAccountId]?.peerId;
    const jobId = createId();

    if (
      targetAccountId !== selfAccountId &&
      targetPeerId &&
      state.connectedPeerIds.includes(targetPeerId)
    ) {
      activeRemoteImageJobId = jobId;
      activeRemoteImagePeerId = targetPeerId;
      const runnerName = state.participants[targetAccountId]?.name || 'AI Runner';
      updateAndBroadcastImageStatus({
        state: 'queued',
        jobId,
        targetEntryId: activeImageAttempt.targetEntryId,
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
          prompt: activeImageAttempt.renderPrompt,
          targetEntryId: activeImageAttempt.targetEntryId,
        },
        targetPeerId
      );
      return;
    }

    await executeLocalImageJob({
      jobId,
      prompt: activeImageAttempt.renderPrompt,
      displayPrompt: activeImageAttempt.displayPrompt,
      targetEntryId: activeImageAttempt.targetEntryId,
      runnerAccountId: selfAccountId,
    });
  };

  const dispatchAiJobAsHost = async (mode: 'respond' | 'continue' | 'digest') => {
    const state = get();
    if (state.role !== 'host' || !state.roomId || !state.world) return;
    if (state.aiStatus.state === 'queued' || state.aiStatus.state === 'generating') return;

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
    activeLlmAttempt = {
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
    activeImageAttempt = {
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

  const handleIncomingMessage = (message: WireMessage, fromPeerId: string) => {
    const state = get();

    switch (message.type) {
      case 'HELLO': {
        const accountId = message.profile.accountId || fromPeerId;

        if (state.role === 'host' && state.world) {
          if (kickedAccountIds.has(accountId)) {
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
        peerToAccountMap.set(fromPeerId, accountId);

        const existing = state.participants[accountId];
        const mergedProfile: CharacterProfile = {
          ...message.profile,
          accountId,
          peerId: fromPeerId,
          hp: existing?.hp ?? message.profile.hp ?? 6,
          maxHp: existing?.maxHp ?? message.profile.maxHp ?? 6,
          condition: existing?.condition ?? message.profile.condition ?? 'Healthy',
          inventory: existing?.inventory ?? message.profile.inventory ?? [],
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
        const accountId = peerToAccountMap.get(fromPeerId) || message.capabilities.accountId;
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
          const isReconnect = guestHadSynced || guestLostHost;
          guestHadSynced = true;
          guestLostHost = false;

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
        const pending = pendingRemoteRagJobs.get(message.jobId);
        if (!pending) return;
        window.clearTimeout(pending.timer);
        pendingRemoteRagJobs.delete(message.jobId);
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
        const pending = pendingRemoteRagJobs.get(message.jobId);
        if (!pending) return;
        window.clearTimeout(pending.timer);
        pendingRemoteRagJobs.delete(message.jobId);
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
        if (!activeRemoteJobId || message.jobId !== activeRemoteJobId) return;
        updateAndBroadcastAiStatus(message.status);
        break;
      }

      case 'AI_JOB_RESULT': {
        if (state.role !== 'host') return;
        if (!activeRemoteJobId || message.jobId !== activeRemoteJobId) return;
        activeRemoteJobId = null;
        const runnerAcctId = peerToAccountMap.get(fromPeerId);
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
        if (!activeRemoteJobId || message.jobId !== activeRemoteJobId) return;
        activeRemoteJobId = null;
        activeRemoteLlmPeerId = null;

        const runnerAcctId = peerToAccountMap.get(fromPeerId);
        if (message.cancelled) {
          activeLlmAttempt = null;
          updateAndBroadcastAiStatus(IDLE_AI);
          return;
        }

        if (runnerAcctId) {
          recordPeerJobOutcome(runnerAcctId, 'llm', false);
        }

        if (activeLlmAttempt && activeLlmAttempt.remainingCandidateAccountIds.length > 0) {
          const nextAcct = activeLlmAttempt.remainingCandidateAccountIds.shift()!;
          get().pushToast({
            variant: 'warning',
            title: 'Auto-balance failover',
            description: `Peer LLM failed (${message.error}); shifting turn to next available client.`,
          });
          void launchLlmOnCandidateAsHost(nextAcct);
        } else {
          activeLlmAttempt = null;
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
        if (activeLocalJobId && message.jobId === activeLocalJobId && activeAbortController) {
          activeAbortController.abort();
          activeAbortController = null;
          activeLocalJobId = null;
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
        if (!activeRemoteImageJobId || message.jobId !== activeRemoteImageJobId) return;
        updateAndBroadcastImageStatus(message.status);
        break;
      }

      case 'IMAGE_JOB_RESULT': {
        if (state.role !== 'host') return;
        if (!activeRemoteImageJobId || message.jobId !== activeRemoteImageJobId) return;
        activeRemoteImageJobId = null;
        const runnerAcctId = peerToAccountMap.get(fromPeerId);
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
        if (!activeRemoteImageJobId || message.jobId !== activeRemoteImageJobId) return;
        activeRemoteImageJobId = null;
        activeRemoteImagePeerId = null;

        const runnerAcctId = peerToAccountMap.get(fromPeerId);
        if (message.cancelled) {
          activeImageAttempt = null;
          updateAndBroadcastImageStatus(IDLE_IMAGE);
          return;
        }

        if (runnerAcctId) {
          recordPeerJobOutcome(runnerAcctId, 'image', false);
        }

        if (activeImageAttempt && activeImageAttempt.remainingCandidateAccountIds.length > 0) {
          const nextAcct = activeImageAttempt.remainingCandidateAccountIds.shift()!;
          get().pushToast({
            variant: 'warning',
            title: 'Image failover',
            description: 'Retrying scene illustration on next available client...',
          });
          void launchImageOnCandidateAsHost(nextAcct);
        } else {
          activeImageAttempt = null;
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
          activeLocalImageJobId &&
          message.jobId === activeLocalImageJobId &&
          activeImageAbortController
        ) {
          activeImageAbortController.abort();
          activeImageAbortController = null;
          activeLocalImageJobId = null;
        }
        set({ imageStatus: IDLE_IMAGE });
        break;
      }

      case 'ENTRY_SUBMIT': {
        if (state.role !== 'host') return;
        if (processedClientMsgIds.has(message.clientMsgId)) return;
        processedClientMsgIds.add(message.clientMsgId);

        const accountId = peerToAccountMap.get(fromPeerId);
        if (!accountId || kickedAccountIds.has(accountId)) return;

        processSubmissionAsHost({
          accountId,
          peerId: fromPeerId,
          kind: message.kind,
          content: message.content,
          forceRoll: message.forceRoll,
          diceId: message.diceId,
          calledNumber: message.calledNumber,
          throwVector: message.throwVector,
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
        persistCurrentRoom();
        break;
      }

      case 'ENTRY_UPDATE': {
        if (state.role === 'host') return;
        set((s) => ({
          entries: s.entries.map((e) =>
            e.id === message.id
              ? { ...e, content: message.content, editedAt: message.editedAt }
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
          if (state.world?.gameMode === 'round_robin') return;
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
    }
  };

  const connectTransport = (roomId: string, passphrase: string, role: Role) => {
    stopTimers();
    if (activeTransport) {
      void activeTransport.disconnect();
    }
    processedClientMsgIds.clear();
    peerToAccountMap.clear();
    kickedAccountIds.clear();
    activeRemoteJobId = null;
    activeLocalJobId = null;
    activeRemoteLlmPeerId = null;
    activeLlmAttempt = null;
    activeRemoteImageJobId = null;
    activeLocalImageJobId = null;
    activeRemoteImagePeerId = null;
    activeImageAttempt = null;
    guestHadSynced = false;
    guestLostHost = false;

    const transport = new TrysteroAdapter();
    activeTransport = transport;
    const selfPeerId = transport.getSelfId();
    const selfChar = buildSelfCharacter(selfPeerId, role);
    peerToAccountMap.set(selfPeerId, selfChar.accountId);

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
          const leftAccountId = peerToAccountMap.get(peerId);
          peerToAccountMap.delete(peerId);

          const lostActiveLlmPeer = role === 'host' && activeRemoteLlmPeerId === peerId;
          const lostActiveImgPeer = role === 'host' && activeRemoteImagePeerId === peerId;

          if (lostActiveLlmPeer) {
            activeRemoteJobId = null;
            activeRemoteLlmPeerId = null;
          }
          if (lostActiveImgPeer) {
            activeRemoteImageJobId = null;
            activeRemoteImagePeerId = null;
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

            if (leftAccountId && !kickedAccountIds.has(leftAccountId)) {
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

            if (lostActiveLlmPeer && activeLlmAttempt) {
              const nextAcct =
                activeLlmAttempt.remainingCandidateAccountIds.shift() ||
                getActiveAccount(get())?.id ||
                get().selfPeerId;
              void launchLlmOnCandidateAsHost(nextAcct);
            }
            if (lostActiveImgPeer && activeImageAttempt) {
              const nextAcct =
                activeImageAttempt.remainingCandidateAccountIds.shift() ||
                getActiveAccount(get())?.id ||
                get().selfPeerId;
              void launchImageOnCandidateAsHost(nextAcct);
            }
          } else if (prev.hostPeerId === peerId) {
            guestLostHost = true;
            playSoundEffect('disconnected', get().soundEnabled);
            get().pushToast({
              variant: 'disconnected',
              title: 'Disconnected from Host',
              description: 'Waiting to automatically reconnect when Host returns.',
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

      relayPollTimer = window.setInterval(() => {
        if (!activeTransport) return;
        const nextHealth = activeTransport.getRelayHealth();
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
        turnTimerInterval = window.setInterval(() => {
          const cur = get();
          if (
            cur.role !== 'host' ||
            !cur.world ||
            cur.world.gameMode !== 'round_robin' ||
            cur.world.turnTimerSec <= 0 ||
            cur.roundState.phase !== 'collecting' ||
            !cur.roundState.activeTurnAccountId ||
            !cur.roundState.turnDeadlineAt
          ) {
            return;
          }
          if (Date.now() >= cur.roundState.turnDeadlineAt) {
            get().skipActiveTurn('Turn timer expired — held position.', true);
          }
        }, 1000);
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

  return {
    accounts: initialAccounts,
    activeAccountId: initialActiveAccountId,

    soundEnabled: loadSoundEnabled(),
    toasts: [],

    llmSettings: loadLlmSettings(),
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
    onnxLlmStatus: getOnnxLlmStatus(),

    savedRooms: loadRoomsMap(),

    roomId: null,
    passphrase: '',
    role: null,
    selfPeerId: '',
    hostPeerId: null,
    aiRunnerPeerId: null,
    roomCreatedAt: 0,
    connectionState: 'disconnected',
    synced: false,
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

    pushToast: ({ variant, title, description, durationMs = 4500 }) => {
      const id = createId();
      const toast: ToastItem = {
        id,
        variant,
        title,
        description,
        createdAt: Date.now(),
      };
      set((s) => ({
        toasts: [...s.toasts.slice(-4), toast],
      }));
      if (typeof window !== 'undefined' && durationMs > 0) {
        const timer = window.setTimeout(() => {
          toastTimers.delete(id);
          get().dismissToast(id);
        }, durationMs);
        toastTimers.set(id, timer);
      }
    },

    dismissToast: (id) => {
      const timer = toastTimers.get(id);
      if (timer !== undefined && typeof window !== 'undefined') {
        window.clearTimeout(timer);
        toastTimers.delete(id);
      }
      set((s) => ({
        toasts: s.toasts.filter((t) => t.id !== id),
      }));
    },

    createLocalAccount: ({ handle, characterName, persona, color, avatarDataUrl }) => {
      const account: LocalAccount = {
        id: createId(),
        handle: handle.trim().replace(/^@+/, ''),
        characterName: characterName.trim() || handle.trim().replace(/^@+/, ''),
        persona: persona.trim(),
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
      set({ activeAccountId: null });
    },

    updateLlmSettings: (patch) => {
      const prev = get().llmSettings;
      const next: LlmSettings = { ...prev, ...patch };
      saveLlmSettings(next);

      const providerChanged = prev.provider !== next.provider;
      const baseChanged = prev.openaiBaseUrl !== next.openaiBaseUrl;
      const keyChanged = prev.hordeApiKey !== next.hordeApiKey;
      if (
        providerChanged ||
        prev.hordeFastMode !== next.hordeFastMode ||
        JSON.stringify(prev.hordeModels) !== JSON.stringify(next.hordeModels)
      ) {
        stickyHordeModel = null;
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

    createRoom: ({ roomId, passphrase = '', world, openingChoices }) => {
      const finalRoomId = (roomId?.trim() || generateRoomId()).toLowerCase();
      const now = Date.now();
      const opening = world.openingScene.trim();
      const resolvedOpeningChoices = openingChoices
        ? buildSuggestedChoices(openingChoices.concrete, openingChoices.openEndedHint)
        : buildFallbackChoices(world.location, world.sceneThreat);
      const initialEntries: StoryEntry[] = opening
        ? [
            {
              id: createId(),
              seq: 1,
              kind: 'gm',
              authorPeerId: 'gm',
              authorName: 'Game Master',
              content: opening,
              timestamp: now,
              model: 'Opening Scene',
              roundNumber: world.gameMode === 'round_robin' ? 1 : undefined,
              choices: resolvedOpeningChoices,
            },
          ]
        : [];

      const normalizedWorld = normalizeWorldConfig({
        ...world,
        gmInstructions: world.gmInstructions.trim() || DEFAULT_GM_INSTRUCTIONS,
        activeModelLabel: getActiveModelLabel(get().llmSettings),
      });

      set({
        roomId: finalRoomId,
        passphrase: passphrase.trim(),
        role: 'host',
        roomCreatedAt: now,
        synced: true,
        world: normalizedWorld,
        participants: {},
        roundState: EMPTY_ROUND,
        entries: initialEntries,
        lastSeq: initialEntries.length,
        aiStatus: IDLE_AI,
        imageStatus: IDLE_IMAGE,
        lastRagMeta: null,
        transportError: null,
      });

      connectTransport(finalRoomId, passphrase.trim(), 'host');
      persistCurrentRoom();
      get().pushToast({
        variant: 'success',
        title: `Hosting "${normalizedWorld.title}"`,
        description: `Room ${finalRoomId} is live — click Copy Invite to bring players in.`,
      });
    },

    resumeSavedRoom: (roomId, passphrase = '') => {
      const record = get().savedRooms[roomId];
      if (!record) return;

      const normalizedWorld = normalizeWorldConfig({
        ...record.world,
        activeModelLabel: getActiveModelLabel(get().llmSettings),
      });
      const pending = getPendingJobsForRoom(record.roomId);
      let recoveredLlm = pending.llm;
      const recoveredImage = pending.image;

      // If no explicit pending job was saved, still detect a round stuck in `resolving` after an accidental refresh
      if (
        !recoveredLlm &&
        normalizedWorld.gameMode === 'round_robin' &&
        record.roundState?.phase === 'resolving'
      ) {
        recoveredLlm = {
          id: createId(),
          roomId: record.roomId,
          kind: 'llm',
          mode: 'respond',
          provider: get().llmSettings.provider,
          model: getActiveModelLabel(get().llmSettings),
          roundNumber: record.roundState.roundNumber,
          startedAt: record.updatedAt || Date.now(),
          interruptedAt: Date.now(),
          reason: `Round ${record.roundState.roundNumber} was awaiting GM resolution when the session closed.`,
        };
      }

      set({
        roomId: record.roomId,
        passphrase: passphrase.trim(),
        role: 'host',
        roomCreatedAt: record.createdAt,
        synced: true,
        world: normalizedWorld,
        participants: normalizeParticipantsMap(record.participants),
        roundState: record.roundState || EMPTY_ROUND,
        entries: record.entries || [],
        lastSeq: record.lastSeq || 0,
        aiStatus: IDLE_AI,
        imageStatus: IDLE_IMAGE,
        interruptedLlm: recoveredLlm,
        interruptedImage: recoveredImage,
        lastRagMeta: null,
        transportError: null,
      });

      connectTransport(record.roomId, passphrase.trim(), 'host');
      persistCurrentRoom();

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
        activeAbortController = abortController;
        activeLocalJobId = hordeJobId;
        set({ interruptedLlm: null });

        void resumeHordeTextJob({
          jobId: hordeJobId,
          hordeApiKey: get().llmSettings.hordeApiKey,
          modelLabel,
          signal: abortController.signal,
          onStatus: (st) => updateAndBroadcastAiStatus({ ...st, runnerName: 'Host (Resumed)' }),
        })
          .then((res) => {
            if (get().roomId !== record.roomId || activeLocalJobId !== hordeJobId) return;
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
            if (activeAbortController === abortController) activeAbortController = null;
            if (activeLocalJobId === hordeJobId) activeLocalJobId = null;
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
            gameMode: 'round_robin',
            triggerMode: 'all_acted',
          });

      set({
        roomId: cleanId,
        passphrase: passphrase.trim(),
        role: 'guest',
        roomCreatedAt: existing?.createdAt ?? Date.now(),
        synced: false,
        world: fallbackWorld,
        participants: normalizeParticipantsMap(existing?.participants),
        roundState: existing?.roundState || EMPTY_ROUND,
        entries: existing?.entries ?? [],
        lastSeq: existing?.lastSeq ?? 0,
        aiStatus: IDLE_AI,
        imageStatus: IDLE_IMAGE,
        lastRagMeta: null,
        transportError: null,
      });

      connectTransport(cleanId, passphrase.trim(), 'guest');
    },

    leaveRoom: async () => {
      get().cancelGmGeneration();
      get().cancelImageGeneration();
      stopTimers();
      peerToAccountMap.clear();
      kickedAccountIds.clear();
      stickyHordeModel = null;
      sessionExcludedHordeModels.clear();
      guestHadSynced = false;
      guestLostHost = false;
      if (activeTransport) {
        await activeTransport.disconnect();
        activeTransport = null;
      }
      if (typeof window !== 'undefined' && window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname);
      }
      set({
        roomId: null,
        passphrase: '',
        role: null,
        hostPeerId: null,
        aiRunnerPeerId: null,
        connectionState: 'disconnected',
        synced: false,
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

    kickParticipant: (accountId) => {
      const state = get();
      if (state.role !== 'host' || !state.roomId) return;
      const selfAccountId = getActiveAccount(state)?.id || state.selfPeerId;
      if (accountId === selfAccountId) return;

      const target = state.participants[accountId];
      kickedAccountIds.add(accountId);

      if (target?.peerId) {
        broadcast(
          { type: 'ROOM_REJECTED', reason: 'You were removed from this room by the Host.' },
          target.peerId
        );
        peerToAccountMap.delete(target.peerId);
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

      const updated: CharacterProfile = {
        ...existing,
        ...patch,
        maxHp,
        hp,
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

    skipActiveTurn: (reason = 'Turn skipped by Host.', isTimeout = false) => {
      const state = get();
      if (state.role !== 'host' || !state.world || state.world.gameMode !== 'round_robin') return;
      if (state.roundState.phase !== 'collecting' || !state.roundState.activeTurnAccountId) return;

      const activeId = state.roundState.activeTurnAccountId;
      const activeProfile = state.participants[activeId];
      processSubmissionAsHost({
        accountId: activeId,
        peerId: activeProfile?.peerId || activeId,
        kind: 'pass',
        content: reason,
        isTimeout,
      });
    },

    resumePausedRound: () => {
      const state = get();
      if (state.role !== 'host' || !state.world || state.world.gameMode !== 'round_robin') return;
      const now = Date.now();
      const firstActive =
        state.roundState.activeTurnAccountId ||
        state.roundState.turnOrder[0] ||
        state.onlineAccountIds[0] ||
        null;
      setAndBroadcastRoundState({
        ...state.roundState,
        phase: 'collecting',
        activeTurnAccountId: firstActive,
        pausedReason: null,
        turnStartedAt: firstActive ? now : null,
        turnDeadlineAt:
          firstActive && state.world.turnTimerSec > 0
            ? now + state.world.turnTimerSec * 1000
            : null,
      });
    },

    forceResolveRound: () => {
      const state = get();
      if (state.role !== 'host' || !state.world) return;
      if (state.aiStatus.state === 'queued' || state.aiStatus.state === 'generating') return;

      if (state.world.gameMode === 'round_robin') {
        setAndBroadcastRoundState({
          ...state.roundState,
          phase: 'resolving',
          activeTurnAccountId: null,
          turnStartedAt: null,
          turnDeadlineAt: null,
        });
      }
      void get().triggerGm('respond');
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
          calledNumber: options?.calledNumber,
          throwVector: options?.throwVector,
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
            ...(options?.calledNumber !== undefined ? { calledNumber: options.calledNumber } : {}),
            ...(options?.throwVector ? { throwVector: options.throwVector } : {}),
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

      set((s) => {
        const kept = s.entries.filter((e) => e.seq < fromSeq);
        const lastSeq = kept.reduce((max, e) => Math.max(max, e.seq), 0);
        return { entries: kept, lastSeq };
      });
      persistCurrentRoom();
      broadcast({ type: 'ENTRY_DELETE_FROM', fromSeq });

      const fresh = get();
      if (fresh.world?.gameMode === 'round_robin') {
        const reset = createInitialRoundState(
          fresh.onlineAccountIds,
          fresh.world.turnTimerSec
        );
        setAndBroadcastRoundState({
          ...reset,
          roundNumber: fresh.roundState.roundNumber,
          turnOrder:
            fresh.roundState.turnOrder.length > 0 ? fresh.roundState.turnOrder : reset.turnOrder,
          activeTurnAccountId:
            fresh.roundState.turnOrder.find((id) => fresh.onlineAccountIds.includes(id)) ??
            reset.activeTurnAccountId,
        });
      }
    },

    updateWorld: (patch) => {
      const state = get();
      if (state.role !== 'host' || !state.world) return;
      const updated = normalizeWorldConfig({ ...state.world, ...patch });
      const modeSwitched = updated.gameMode !== state.world.gameMode;
      const timerChanged = updated.turnTimerSec !== state.world.turnTimerSec;

      set({ world: updated });
      persistCurrentRoom();
      broadcast({ type: 'WORLD_UPDATE', world: updated });

      if (updated.gameMode === 'round_robin' && (modeSwitched || timerChanged)) {
        const base = modeSwitched
          ? createInitialRoundState(state.onlineAccountIds, updated.turnTimerSec)
          : syncRoundQueue(state.roundState, state.onlineAccountIds, updated.turnTimerSec)
              .roundState;
        setAndBroadcastRoundState({
          ...base,
          roundNumber: Math.max(1, state.roundState.roundNumber),
        });
      }
    },

    triggerGm: async (mode = 'respond') => {
      const state = get();
      if (!state.roomId || !state.role || !state.world) return;

      if (state.role === 'guest') {
        if (state.world.gameMode === 'round_robin') {
          get().pushToast({
            variant: 'info',
            title: 'Round-Robin pacing active',
            description: 'The GM resolves automatically once every active player finishes their turn.',
          });
          return;
        }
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
      if (state.world?.gameMode === 'round_robin') {
        setAndBroadcastRoundState({
          ...get().roundState,
          phase: 'resolving',
          activeTurnAccountId: null,
          turnStartedAt: null,
          turnDeadlineAt: null,
        });
      }
      await get().triggerGm('respond');
    },

    cancelGmGeneration: () => {
      const state = get();
      activeLlmAttempt = null;

      if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = null;
      }

      if (state.role === 'host') {
        if (activeRemoteJobId && activeRemoteLlmPeerId) {
          broadcast({ type: 'AI_JOB_CANCEL', jobId: activeRemoteJobId }, activeRemoteLlmPeerId);
        }
        activeRemoteJobId = null;
        activeRemoteLlmPeerId = null;
        activeLocalJobId = null;
        if (state.aiStatus.state !== 'idle') {
          updateAndBroadcastAiStatus(IDLE_AI);
        }
      } else if (activeLocalJobId && state.hostPeerId) {
        const jobToCancel = activeLocalJobId;
        activeLocalJobId = null;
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

    illustrateEntry: async (entryId) => {
      const state = get();
      if (!state.roomId || !state.role || !state.world) return;
      const entry = state.entries.find((e) => e.id === entryId);
      if (!entry) return;

      const renderPrompt = buildSceneImagePrompt(state.world, entry.content);
      const displayPrompt = entry.content.replace(/\s+/g, ' ').slice(0, 140);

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
      activeImageAttempt = null;

      if (activeImageAbortController) {
        activeImageAbortController.abort();
        activeImageAbortController = null;
      }

      if (state.role === 'host') {
        if (activeRemoteImageJobId && activeRemoteImagePeerId) {
          broadcast(
            { type: 'IMAGE_JOB_CANCEL', jobId: activeRemoteImageJobId },
            activeRemoteImagePeerId
          );
        }
        activeRemoteImageJobId = null;
        activeRemoteImagePeerId = null;
        activeLocalImageJobId = null;
        if (state.roomId) clearPendingJob(state.roomId, 'image');
        if (state.imageStatus.state !== 'idle') {
          updateAndBroadcastImageStatus(IDLE_IMAGE);
        }
      } else if (activeLocalImageJobId && state.hostPeerId) {
        const jobToCancel = activeLocalImageJobId;
        activeLocalImageJobId = null;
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
          state.world?.gameMode === 'round_robin' ? state.roundState.roundNumber : undefined,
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
      // Unlock Round-Robin if it was left stuck in `resolving` after a refresh
      if (
        state.role === 'host' &&
        state.world?.gameMode === 'round_robin' &&
        state.roundState.phase === 'resolving'
      ) {
        const unlocked = createInitialRoundState(state.onlineAccountIds, state.world.turnTimerSec);
        setAndBroadcastRoundState({
          ...unlocked,
          roundNumber: Math.max(1, state.roundState.roundNumber),
        });
      }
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
        lastTypingBroadcastState &&
        lastTypingBroadcastChannel === channel &&
        now - lastTypingBroadcastAt < TYPING_THROTTLE_MS
      ) {
        return;
      }
      if (!isTyping && !lastTypingBroadcastState) {
        return;
      }

      lastTypingBroadcastAt = now;
      lastTypingBroadcastState = isTyping;
      lastTypingBroadcastChannel = channel;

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

    clearTransportError: () => set({ transportError: null }),
  };
});
