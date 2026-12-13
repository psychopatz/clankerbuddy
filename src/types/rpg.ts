export type Role = 'host' | 'guest';

export type EntryKind = 'action' | 'dialogue' | 'ooc' | 'gm' | 'system';

export type GmTriggerMode = 'manual' | 'both_acted' | 'every_turn';

export interface CharacterProfile {
  peerId: string;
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
}

export interface HordeSettings {
  apiKey: string;
  models: string[];
  maxLength: number;
  maxContextLength: number;
  temperature: number;
  repPen: number;
  topP: number;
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

export interface HordeModelInfo {
  name: string;
  count: number;
  queued: number;
  eta: number;
  performance: number;
  type: string;
}

export interface LocalUserProfile {
  name: string;
  persona: string;
  color: string;
}
