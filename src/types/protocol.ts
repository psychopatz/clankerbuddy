import type { AiJobStatus, CharacterProfile, EntryKind, StoryEntry, WorldConfig } from './rpg';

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
      world: WorldConfig;
      participants: Record<string, CharacterProfile>;
      entries: StoryEntry[];
      lastSeq: number;
      aiStatus: AiJobStatus;
    }
  | {
      type: 'ENTRY_SUBMIT';
      clientMsgId: string;
      kind: Exclude<EntryKind, 'gm' | 'system'>;
      content: string;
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
      type: 'TYPING';
      peerId: string;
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
