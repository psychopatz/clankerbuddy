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

export type LlmProviderKind = 'horde' | 'openai-compat';

export type ImageProviderKind = 'horde' | 'openai-compat';

export type RagProviderKind = 'onnx' | 'openai-compat' | 'bm25';

export type ComputeRole = 'llm' | 'image' | 'rag';

export type BalancingMode = 'auto' | 'manual';

export type RollBand = 'miss' | 'mixed' | 'hit';

export interface DiceRoll {
  dice: [number, number];
  total: number;
  band: RollBand;
  label: string;
  category?: string;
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
  turnStartedAt: number | null;
  turnDeadlineAt: number | null;
}

export interface LocalAccount {
  id: string;
  handle: string;
  characterName: string;
  persona: string;
  color: string;
  avatarDataUrl?: string;
  createdAt: number;
}

export interface CharacterProfile {
  /** Canonical stable player identity across reconnects/refreshes. */
  accountId: string;
  /** Latest live transport peerId. */
  peerId: string;
  handle: string;
  name: string;
  persona: string;
  role: Role;
  color: string;
  avatarDataUrl?: string;
  hp: number;
  maxHp: number;
  condition: string;
  inventory: string[];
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
  activeModelLabel?: string;
}

export interface LlmSettings {
  provider: LlmProviderKind;
  // AI Horde v2 settings (00000 / 0000000000 = anonymous free tier)
  hordeApiKey: string;
  hordeModels: string[];
  // OpenAI-compatible API settings (OpenRouter, OpenAI, Groq, Ollama, LM Studio, KoboldCpp, etc.)
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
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
}

export interface HordeAccountStatus {
  username: string;
  kudos: number;
  anonymous: boolean;
  trusted: boolean;
  checkedAt: number;
}

export interface PeerCapabilities {
  accountId: string;
  peerId: string;
  shareCompute: boolean;
  llmProvider: LlmProviderKind;
  llmModelLabel: string;
  hasCustomLlm: boolean;
  hasHordeKey: boolean;
  hordeUsername?: string;
  hordeKudos?: number;
  imageProvider: ImageProviderKind;
  imageModelLabel: string;
  hasCustomImage: boolean;
  ragProvider: RagProviderKind;
  ragModel: string;
  ragReady: boolean;
  textJobs: number;
  imageJobs: number;
  ragJobs: number;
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
  model?: string;
  runnerName?: string;
  error?: string;
}

export interface ImageJobStatus {
  state: 'idle' | 'queued' | 'generating' | 'error';
  jobId?: string;
  targetEntryId?: string;
  queuePosition?: number;
  waitTime?: number;
  model?: string;
  runnerName?: string;
  error?: string;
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
