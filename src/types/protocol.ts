import type {
  AiJobStatus,
  BodyPartId,
  CharacterProfile,
  ComputePolicy,
  DecisionProviderKind,
  DiceBroadcastEvent,
  DicePresetId,
  DiceSweetSpot,
  DiceThrowVector,
  GenerationTelemetry,
  ImageJobStatus,
  MechanicalDelta,
  MedicalActionKind,
  MissConsequenceKind,
  PeerCapabilities,
  PeerEventKind,
  RagRecallMeta,
  RecalledMemory,
  RoundState,
  SceneBeatPhase,
  SpatialPosition,
  StagePing,
  StoryEntry,
  SubmitEntryKind,
  SuggestedChoice,
  TypingChannel,
  WorldConfig,
  WorldStation,
  WorldStationKind,
} from './rpg';

export type WireMessage =
  | {
      type: 'HELLO';
      profile: CharacterProfile;
      capabilities?: PeerCapabilities;
      lastSeq: number;
    }
  | {
      type: 'CAPABILITY_ANNOUNCE';
      capabilities: PeerCapabilities;
    }
  | {
      type: 'COMPUTE_STATE_SYNC';
      computePolicy: ComputePolicy;
      peerCapabilities: Record<string, PeerCapabilities>;
      lastRagMeta?: RagRecallMeta | null;
      lastLlmTelemetry?: GenerationTelemetry | null;
      lastImageTelemetry?: GenerationTelemetry | null;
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
      imageStatus?: ImageJobStatus;
      computePolicy?: ComputePolicy;
      peerCapabilities?: Record<string, PeerCapabilities>;
      lastRagMeta?: RagRecallMeta | null;
      lastLlmTelemetry?: GenerationTelemetry | null;
      lastImageTelemetry?: GenerationTelemetry | null;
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
      type: 'PEER_EVENT';
      event: PeerEventKind;
      accountId: string;
      name: string;
      handle?: string;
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
      diceId?: DicePresetId;
      diceCount?: number;
      calledNumber?: number;
      sweetSpot?: DiceSweetSpot;
      throwVector?: DiceThrowVector;
      missConsequence?: MissConsequenceKind;
      semanticHarmHint?: 'none' | 'self' | 'pvp' | 'mutual';
      semanticActionIntent?: import('./rpg').SemanticActionIntent;
      usedItemId?: string;
      usedAbilityId?: string;
      targetLabel?: string;
      targetAccountId?: string;
    }
  | {
      type: 'DICE_BROADCAST';
      event: DiceBroadcastEvent;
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
      choices?: SuggestedChoice[];
      model?: string;
    }
  | {
      type: 'ENTRY_IMAGE_UPDATE';
      id: string;
      imageDataUrl: string;
      imagePrompt: string;
      imageModel: string;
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
      type: 'MAP_TRAVEL_REQUEST';
      nodeId: string;
    }
  | {
      type: 'MAP_VOTE_REQUEST';
      nodeId: string;
    }
  | {
      type: 'ASSIST_ALLY_REQUEST';
      targetAccountId: string;
    }
  | {
      type: 'ITEM_TRANSFER_REQUEST';
      itemId: string;
      targetAccountId: string;
    }
  | {
      type: 'TREAT_WOUND_REQUEST';
      targetAccountId: string;
      partId: BodyPartId;
      action: MedicalActionKind;
      itemId?: string;
    }
  | {
      type: 'TOGGLE_EQUIP_REQUEST';
      itemId: string;
    }
  | {
      type: 'CONSUME_ITEM_REQUEST';
      itemId: string;
    }
  | {
      type: 'TEAR_CLOTHING_REQUEST';
      itemId: string;
    }
  | {
      type: 'INSPECT_ROOM_REQUEST';
      featureId?: string;
    }
  | {
      type: 'SCAVENGE_ROOM_REQUEST';
    }
  | {
      type: 'UNLOCK_EXIT_REQUEST';
      toNodeId: string;
      keyItemId?: string;
    }
  | {
      type: 'LOOT_CORPSE_REQUEST';
      corpseId: string;
      itemId?: string;
    }
  | {
      type: 'RESPAWN_SURVIVOR_REQUEST';
    }
  | {
      type: 'CRAFT_RECIPE_REQUEST';
      recipeId: string;
    }
  | {
      type: 'NPC_TRADE_REQUEST';
      npcId: string;
      mode: 'buy' | 'sell';
      itemId: string;
    }
  | {
      type: 'NPC_RECRUIT_REQUEST';
      npcId: string;
      dismiss?: boolean;
    }
  | {
      type: 'NPC_HEAL_REQUEST';
      npcId: string;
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
      recalledMemories?: RecalledMemory[];
      recentWindowEntries?: number;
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
      type: 'RAG_JOB_START';
      jobId: string;
      queryText: string;
      archiveEntries: StoryEntry[];
      participants: Record<string, CharacterProfile>;
      topK: number;
    }
  | {
      type: 'RAG_JOB_RESULT';
      jobId: string;
      memories: RecalledMemory[];
      method: 'onnx+bm25' | 'openai+bm25' | 'bm25';
      model: string;
      poolSize: number;
    }
  | {
      type: 'RAG_JOB_ERROR';
      jobId: string;
      error: string;
    }
  | {
      type: 'DECISION_JOB_START';
      jobId: string;
      world: WorldConfig;
      recentDeltas: MechanicalDelta[];
      gmProse: string;
      parsedPhase?: SceneBeatPhase;
    }
  | {
      type: 'DECISION_JOB_RESULT';
      jobId: string;
      contradictsLedger: boolean;
      contradictionConfidence: number;
      nodeCleared: boolean;
      suggestedPhase?: SceneBeatPhase;
      source: DecisionProviderKind;
      model: string;
      latencyMs: number;
    }
  | {
      type: 'DECISION_JOB_ERROR';
      jobId: string;
      error: string;
    }
  | {
      type: 'IMAGE_REQUEST';
      prompt: string;
      targetEntryId?: string;
    }
  | {
      type: 'IMAGE_STATUS';
      status: ImageJobStatus;
    }
  | {
      type: 'IMAGE_JOB_START';
      jobId: string;
      prompt: string;
      targetEntryId?: string;
    }
  | {
      type: 'IMAGE_JOB_STATUS';
      jobId: string;
      status: ImageJobStatus;
    }
  | {
      type: 'IMAGE_JOB_RESULT';
      jobId: string;
      targetEntryId?: string;
      imageDataUrl: string;
      imagePrompt: string;
      model: string;
    }
  | {
      type: 'IMAGE_JOB_ERROR';
      jobId: string;
      error: string;
      cancelled?: boolean;
    }
  | {
      type: 'IMAGE_JOB_CANCEL';
      jobId: string;
    }
  | {
      type: 'TYPING';
      accountId: string;
      name: string;
      isTyping: boolean;
      channel?: TypingChannel;
    }
  | {
      type: 'SPATIAL_POS';
      accountId: string;
      pos: SpatialPosition;
    }
  | {
      type: 'TIME_SKIP_VOTE';
      accountId: string;
      skipId: string;
      action: 'ready' | 'cancel' | 'force';
    }
  | {
      type: 'OPEN_CONVERSATION_REQUEST';
      accountId: string;
      targetKind: 'npc' | 'player';
      targetId: string;
      targetLabel: string;
    }
  | {
      type: 'NPC_PORTRAIT_UPDATE';
      npcId: string;
      avatarDataUrl: string;
    }
  | {
      type: 'TRIGGER_COMBAT_REQUEST';
      accountId: string;
      enemyName?: string;
      overworldEntityId?: string;
      initiator?: 'player' | 'enemy_ambush' | 'mutual';
    }
  | {
      type: 'SLEEP_TOGGLE';
      accountId: string;
      isSleeping: boolean;
    }
  | {
      type: 'DEPLOY_STATION';
      accountId: string;
      kind: WorldStationKind;
      station?: WorldStation;
    }
  | {
      type: 'STAGE_PING';
      ping: StagePing;
    };

export interface ChunkFrame {
  __chunk: true;
  chunkId: string;
  index: number;
  total: number;
  data: string;
}

export type WireEnvelope = WireMessage | ChunkFrame;
