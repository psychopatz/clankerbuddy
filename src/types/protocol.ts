import type {
  AiJobStatus,
  CharacterProfile,
  RoundState,
  StoryEntry,
  SubmitEntryKind,
  WorldConfig,
} from './rpg';

export type WireMessage =
  | {
      type: 'HELLO';
      profile: CharacterProfile;
      lastSeq: number;
    }
  | {
      type: 'SYNC_REQUEST';
      fromSeq: number;
    }
  | {
      type: 'SYNC_SNAPSHOT';
      hostPeerId: string;
      aiRunnerPeerId: string;
      world: WorldConfig;
      participants: Record<string, CharacterProfile>;
      onlineAccountIds: string[];
      roundState: RoundState;
      entries: StoryEntry[];
      lastSeq: number;
      aiStatus: AiJobStatus;
    }
  | {
      type: 'ROOM_REJECTED';
      reason: string;
    }
  | {
      type: 'PRESENCE_SYNC';
      onlineAccountIds: string[];
    }
  | {
      type: 'ROUND_STATE_UPDATE';
      roundState: RoundState;
    }
  | {
      type: 'ENTRY_SUBMIT';
      clientMsgId: string;
      kind: SubmitEntryKind;
      content: string;
      forceRoll?: boolean;
    }
  | {
      type: 'ENTRY_REJECTED';
      clientMsgId: string;
      reason: string;
    }
  | {
      type: 'ENTRY_COMMIT';
      entry: StoryEntry;
    }
  | {
      type: 'ENTRY_UPDATE';
      id: string;
      content: string;
      editedAt: number;
    }
  | {
      type: 'ENTRY_DELETE_FROM';
      fromSeq: number;
    }
  | {
      type: 'WORLD_UPDATE';
      world: WorldConfig;
    }
  | {
      type: 'PROFILE_UPDATE';
      profile: CharacterProfile;
    }
  | {
      type: 'GM_REQUEST';
      mode: 'respond' | 'continue';
    }
  | {
      type: 'AI_STATUS';
      status: AiJobStatus;
    }
  | {
      type: 'AI_RUNNER_ASSIGN';
      aiRunnerPeerId: string;
    }
  | {
      type: 'AI_MODEL_ANNOUNCE';
      modelLabel: string;
    }
  | {
      type: 'AI_JOB_START';
      jobId: string;
      mode: 'respond' | 'continue' | 'digest';
      world: WorldConfig;
      participants: Record<string, CharacterProfile>;
      entries: StoryEntry[];
      roundState: RoundState;
    }
  | {
      type: 'AI_JOB_STATUS';
      jobId: string;
      status: AiJobStatus;
    }
  | {
      type: 'AI_JOB_RESULT';
      jobId: string;
      mode: 'respond' | 'continue' | 'digest';
      text: string;
      model: string;
    }
  | {
      type: 'AI_JOB_ERROR';
      jobId: string;
      error: string;
      cancelled?: boolean;
    }
  | {
      type: 'AI_JOB_CANCEL';
      jobId: string;
    }
  | {
      type: 'TYPING';
      accountId: string;
      name: string;
      isTyping: boolean;
    };

export interface ChunkFrame {
  __chunk: true;
  chunkId: string;
  index: number;
  total: number;
  data: string;
}

export type WireEnvelope = WireMessage | ChunkFrame;
