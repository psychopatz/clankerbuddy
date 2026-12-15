import type {
  AiJobStatus,
  DecisionProviderKind,
  PeerNetworkStats,
  RecalledMemory,
  RelaySocketDetail,
  SceneBeatPhase,
  TypingChannel,
} from '../../types/rpg';
import type { TransportAdapter } from '../transport/adapter';

export interface ActiveLlmAttemptContext {
  mode: 'respond' | 'continue' | 'digest';
  recalledMemories: RecalledMemory[];
  recentWindowEntries: number;
  remainingCandidateAccountIds: string[];
  startedAt: number;
  validationRetries: number;
  /** Optional 1-line surgical correction directive injected when retrying drifted GM prose. */
  correctionNote?: string;
}

export interface ActiveImageAttemptContext {
  renderPrompt: string;
  displayPrompt: string;
  targetEntryId?: string;
  remainingCandidateAccountIds: string[];
  startedAt: number;
}

export interface PendingRemoteRag {
  resolve: (res: {
    memories: RecalledMemory[];
    method: 'onnx+bm25' | 'openai+bm25' | 'bm25';
    model: string;
    poolSize: number;
  }) => void;
  reject: (err: Error) => void;
  timer: number;
}

export interface PendingRemoteDecision {
  resolve: (res: {
    contradictsLedger: boolean;
    contradictionConfidence: number;
    nodeCleared: boolean;
    suggestedPhase?: SceneBeatPhase;
    source: DecisionProviderKind;
    model: string;
    latencyMs: number;
  }) => void;
  reject: (err: Error) => void;
  timer: number;
}

export function clearUrlHash(): void {
  if (typeof window !== 'undefined' && window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}

/**
 * Single encapsulated container for all non-serializable room session resources
 * (WebRTC transport, timers, abort controllers, peer maps, sticky model locks).
 * Guarantees zero state bleed across room switches or account sign-outs via `resetSession()`.
 */
export class RoomSessionRuntime {
  transport: TransportAdapter | null = null;

  // Text LLM job tracking
  llmAbortController: AbortController | null = null;
  localLlmJobId: string | null = null;
  remoteLlmJobId: string | null = null;
  remoteLlmPeerId: string | null = null;
  activeLlmAttempt: ActiveLlmAttemptContext | null = null;
  stickyHordeModel: string | null = null;
  excludedHordeModels = new Set<string>();

  // Image job tracking
  imageAbortController: AbortController | null = null;
  localImageJobId: string | null = null;
  remoteImageJobId: string | null = null;
  remoteImagePeerId: string | null = null;
  activeImageAttempt: ActiveImageAttemptContext | null = null;

  // Remote RAG & Decision job tracking
  pendingRemoteRagJobs = new Map<string, PendingRemoteRag>();
  pendingRemoteDecisionJobs = new Map<string, PendingRemoteDecision>();

  // Timers & guest reconnect state
  relayPollTimer: number | null = null;
  turnTimerInterval: number | null = null;
  guestHadSynced = false;
  guestLostHost = false;

  // Typing & status broadcast throttles
  lastTypingBroadcastAt = 0;
  lastTypingBroadcastState = false;
  lastTypingBroadcastChannel: TypingChannel = 'ic';
  lastAiStatusBroadcastAt = 0;
  lastAiStatusBroadcastState: AiJobStatus['state'] = 'idle';
  lastLlmCheckpointAt = 0;

  // Room-scoped peer & dedupe maps
  processedClientMsgIds = new Set<string>();
  peerToAccountMap = new Map<string, string>();
  kickedAccountIds = new Set<string>();
  prebakingNodeIds = new Set<string>();

  // App-scoped toast auto-dismiss timers
  toastTimers = new Map<string, number>();

  stopTimers(): void {
    if (this.relayPollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.relayPollTimer);
      this.relayPollTimer = null;
    }
    if (this.turnTimerInterval !== null && typeof window !== 'undefined') {
      window.clearInterval(this.turnTimerInterval);
      this.turnTimerInterval = null;
    }
    for (const [id, pending] of this.pendingRemoteRagJobs.entries()) {
      if (typeof window !== 'undefined') {
        window.clearTimeout(pending.timer);
      }
      pending.reject(new Error('Disconnected'));
      this.pendingRemoteRagJobs.delete(id);
    }
    for (const [id, pending] of this.pendingRemoteDecisionJobs.entries()) {
      if (typeof window !== 'undefined') {
        window.clearTimeout(pending.timer);
      }
      pending.reject(new Error('Disconnected'));
      this.pendingRemoteDecisionJobs.delete(id);
    }
  }

  abortActiveJobs(): void {
    if (this.llmAbortController) {
      this.llmAbortController.abort();
      this.llmAbortController = null;
    }
    if (this.imageAbortController) {
      this.imageAbortController.abort();
      this.imageAbortController = null;
    }
    this.localLlmJobId = null;
    this.remoteLlmJobId = null;
    this.remoteLlmPeerId = null;
    this.activeLlmAttempt = null;
    this.localImageJobId = null;
    this.remoteImageJobId = null;
    this.remoteImagePeerId = null;
    this.activeImageAttempt = null;
  }

  /**
   * Deterministically clears every piece of ephemeral room state so nothing can bleed
   * into the next room, lobby, or switched player account.
   */
  async resetSession(): Promise<void> {
    this.abortActiveJobs();
    this.stopTimers();

    const active = this.transport;
    this.transport = null;
    if (active) {
      try {
        await active.disconnect();
      } catch {
        // Ignore transient disconnect errors
      }
    }

    this.stickyHordeModel = null;
    this.excludedHordeModels.clear();
    this.processedClientMsgIds.clear();
    this.peerToAccountMap.clear();
    this.kickedAccountIds.clear();
    this.prebakingNodeIds.clear();
    this.guestHadSynced = false;
    this.guestLostHost = false;
    this.lastTypingBroadcastAt = 0;
    this.lastTypingBroadcastState = false;
    this.lastTypingBroadcastChannel = 'ic';
    this.lastAiStatusBroadcastAt = 0;
    this.lastAiStatusBroadcastState = 'idle';
    this.lastLlmCheckpointAt = 0;
  }

  async getDebugSnapshot(): Promise<{
    relays: RelaySocketDetail[];
    peers: PeerNetworkStats[];
  }> {
    if (!this.transport) {
      return { relays: [], peers: [] };
    }
    const relays = this.transport.getRelayDetails();
    const peers = await this.transport.getPeerNetworkStats();
    return { relays, peers };
  }
}

export const roomRuntime = new RoomSessionRuntime();
