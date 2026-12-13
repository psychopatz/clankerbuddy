export type Role = 'host' | 'guest';

export type EntryKind = 'action' | 'dialogue' | 'ooc' | 'gm' | 'system';

export type GmTriggerMode = 'manual' | 'all_acted' | 'every_turn';

export type LlmProviderKind = 'horde' | 'openai-compat';

export interface LocalAccount {
  id: string;
  handle: string;
  characterName: string;
  persona: string;
  color: string;
  createdAt: number;
}

export interface CharacterProfile {
  peerId: string;
  accountId: string;
  handle: string;
  name: string;
  persona: string;
  role: Role;
  color: string;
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
}

export interface WorldConfig {
  title: string;
  setting: string;
  openingScene: string;
  gmInstructions: string;
  memoryNotes: string;
  triggerMode: GmTriggerMode;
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
  participants: Record<string, CharacterProfile>;
  entries: StoryEntry[];
  lastSeq: number;
}

export interface RelayHealth {
  connected: number;
  total: number;
}
