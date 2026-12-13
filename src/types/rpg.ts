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
  // AI Horde v2 settings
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
  error?: string;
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

export interface RelayHealth {
  connected: number;
  total: number;
}
