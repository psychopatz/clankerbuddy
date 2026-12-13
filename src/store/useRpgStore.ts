import { create } from 'zustand';
import { DEFAULT_GM_INSTRUCTIONS, PLAYER_COLORS, WORLD_PRESETS } from '../data/presets';
import {
  fetchAvailableModels,
  generateGmResponse,
  getActiveModelLabel,
} from '../services/llm/client';
import { buildRpgPrompt } from '../services/llm/promptBuilder';
import {
  deleteRoomRecord,
  loadAccounts,
  loadActiveAccountId,
  loadLlmSettings,
  loadRoomsMap,
  parseImportedRoomJson,
  saveAccounts,
  saveActiveAccountId,
  saveLlmSettings,
  saveRoomRecord,
} from '../services/storage/localStore';
import type { TransportAdapter } from '../services/transport/adapter';
import { TrysteroAdapter } from '../services/transport/trysteroAdapter';
import type { WireMessage } from '../types/protocol';
import type {
  AiJobStatus,
  CharacterProfile,
  EntryKind,
  LlmSettings,
  LocalAccount,
  ModelOption,
  RelayHealth,
  Role,
  RoomRecord,
  StoryEntry,
  WorldConfig,
} from '../types/rpg';
import { buildInviteUrl, generateRoomId } from '../utils/invite';

const IDLE_AI: AiJobStatus = { state: 'idle' };

let activeTransport: TransportAdapter | null = null;
let activeAbortController: AbortController | null = null;
let activeLocalJobId: string | null = null;
let activeRemoteJobId: string | null = null;
let relayPollTimer: number | null = null;
const processedClientMsgIds = new Set<string>();

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeTriggerMode(mode: string | undefined): WorldConfig['triggerMode'] {
  if (mode === 'manual' || mode === 'every_turn' || mode === 'all_acted') {
    return mode;
  }
  return 'all_acted';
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
  };
}

export interface TurnTrackerInfo {
  actedPeerIds: string[];
  waitingPeerNames: string[];
  totalPlayers: number;
}

export function computeTurnTracker(
  entries: StoryEntry[],
  participants: Record<string, CharacterProfile>,
  connectedPeerIds: string[],
  selfPeerId: string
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
    if (e.kind === 'action' || e.kind === 'dialogue') {
      actedSet.add(e.authorPeerId);
    }
  }

  const activeIds = new Set<string>([selfPeerId, ...connectedPeerIds]);
  const activePlayers = Object.values(participants).filter((p) => activeIds.has(p.peerId));
  const waitingPeerNames = activePlayers
    .filter((p) => !actedSet.has(p.peerId))
    .map((p) => p.name);

  return {
    actedPeerIds: Array.from(actedSet),
    waitingPeerNames,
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
}

interface CreateRoomParams {
  roomId?: string;
  passphrase?: string;
  world: WorldConfig;
}

interface JoinRoomParams {
  roomId: string;
  passphrase?: string;
}

interface RpgState {
  // Local-only client accounts (strictly localStorage)
  accounts: LocalAccount[];
  activeAccountId: string | null;

  // Local LLM backend settings + fetched model cache (used whenever this client is AI Runner)
  llmSettings: LlmSettings;
  availableModels: ModelOption[];
  loadingModels: boolean;
  modelLoadError: string | null;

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
  relayHealth: RelayHealth;
  typingPeers: Record<string, string>;
  transportError: string | null;
  storageWarning: string | null;

  // Canonical RPG state
  world: WorldConfig | null;
  participants: Record<string, CharacterProfile>;
  entries: StoryEntry[];
  lastSeq: number;
  aiStatus: AiJobStatus;

  // Local account actions
  createLocalAccount: (input: CreateAccountInput) => LocalAccount;
  selectLocalAccount: (accountId: string) => void;
  updateActiveAccount: (patch: Partial<Omit<LocalAccount, 'id' | 'createdAt'>>) => void;
  deleteLocalAccount: (accountId: string) => void;
  signOutLocalAccount: () => void;

  // LLM backend & model picker actions
  updateLlmSettings: (patch: Partial<LlmSettings>) => void;
  refreshModels: () => Promise<void>;

  // Room lifecycle actions
  createRoom: (params: CreateRoomParams) => void;
  resumeSavedRoom: (roomId: string, passphrase?: string) => void;
  joinRoomAsGuest: (params: JoinRoomParams) => void;
  leaveRoom: () => Promise<void>;
  deleteSavedRoom: (roomId: string) => void;
  importSavedRoom: (rawJson: string) => RoomRecord;

  // In-room RPG actions
  assignAiRunner: (peerId: string) => void;
  submitEntry: (kind: Exclude<EntryKind, 'gm' | 'system'>, content: string) => void;
  editEntry: (id: string, content: string) => void;
  rewindFromSeq: (fromSeq: number) => void;
  updateWorld: (patch: Partial<WorldConfig>) => void;
  triggerGm: (mode?: 'respond' | 'continue') => Promise<void>;
  regenerateLastGm: () => Promise<void>;
  cancelGmGeneration: () => void;
  setTyping: (isTyping: boolean) => void;
  clearTransportError: () => void;
}

const initialAccounts = loadAccounts();
const storedActiveId = loadActiveAccountId();
const initialActiveAccountId =
  storedActiveId && initialAccounts.some((a) => a.id === storedActiveId) ? storedActiveId : null;

export const useRpgStore = create<RpgState>((set, get) => {
  const stopRelayPolling = () => {
    if (relayPollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(relayPollTimer);
      relayPollTimer = null;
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

  const broadcast = (message: WireMessage, targetPeerId?: string) => {
    if (!activeTransport) return;
    void activeTransport.send(message, targetPeerId).catch(() => {
      // Transient disconnect send errors are non-fatal
    });
  };

  const updateAndBroadcastAiStatus = (status: AiJobStatus) => {
    set({ aiStatus: status });
    if (get().role === 'host') {
      broadcast({ type: 'AI_STATUS', status });
    }
  };

  const buildSelfCharacter = (peerId: string, role: Role): CharacterProfile => {
    const acct = getActiveAccount(get());
    return {
      peerId,
      accountId: acct?.id || peerId,
      handle: acct?.handle.trim() || (role === 'host' ? 'host' : 'player'),
      name: acct?.characterName.trim() || acct?.handle.trim() || 'Adventurer',
      persona: acct?.persona.trim() || '',
      role,
      color: acct?.color || PLAYER_COLORS[0],
    };
  };

  const commitEntryAsHost = (entry: StoryEntry) => {
    set((s) => ({
      entries: [...s.entries, entry],
      lastSeq: Math.max(s.lastSeq, entry.seq),
    }));
    persistCurrentRoom();
    broadcast({ type: 'ENTRY_COMMIT', entry });
  };

  const maybeAutoTriggerGm = () => {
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
      const tracker = computeTurnTracker(
        state.entries,
        state.participants,
        state.connectedPeerIds,
        state.selfPeerId
      );
      if (tracker.totalPlayers >= 1 && tracker.waitingPeerNames.length === 0) {
        void get().triggerGm('respond');
      }
    }
  };

  /**
   * Single unified LLM execution pipeline used by whichever client is the active AI Runner
   * (either the Room Host running locally, or a promoted Guest executing on behalf of the Host).
   */
  const executeLocalLlmJob = async (params: {
    jobId: string;
    mode: 'respond' | 'continue';
    world: WorldConfig;
    participants: Record<string, CharacterProfile>;
    entries: StoryEntry[];
    replyToHostPeerId?: string;
  }) => {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }

    const abortController = new AbortController();
    activeAbortController = abortController;
    activeLocalJobId = params.jobId;

    const settings = get().llmSettings;
    const built = buildRpgPrompt({
      world: params.world,
      participants: Object.values(params.participants),
      entries: params.entries,
      mode: params.mode,
      maxContextLength: settings.maxContextLength,
      maxLength: settings.maxLength,
    });

    const reportStatus = (status: AiJobStatus) => {
      const enriched: AiJobStatus = { ...status, jobId: params.jobId };
      if (params.replyToHostPeerId) {
        set({ aiStatus: enriched });
        broadcast(
          { type: 'AI_JOB_STATUS', jobId: params.jobId, status: enriched },
          params.replyToHostPeerId
        );
      } else {
        updateAndBroadcastAiStatus(enriched);
      }
    };

    try {
      const result = await generateGmResponse({
        prompt: built.prompt,
        messages: built.messages,
        stopSequences: built.stopSequences,
        settings,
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
            text: result.text,
            model: result.model,
          },
          params.replyToHostPeerId
        );
      } else {
        const nextSeq = fresh.lastSeq + 1;
        const gmEntry: StoryEntry = {
          id: createId(),
          seq: nextSeq,
          kind: 'gm',
          authorPeerId: 'gm',
          authorName: 'Game Master',
          content: result.text,
          timestamp: Date.now(),
          model: result.model,
        };
        commitEntryAsHost(gmEntry);
        updateAndBroadcastAiStatus(IDLE_AI);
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
        updateAndBroadcastAiStatus(IDLE_AI);
      } else {
        const message = err instanceof Error ? err.message : 'LLM generation failed.';
        updateAndBroadcastAiStatus({ state: 'error', error: message });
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

  const announceModelIfGuestRunner = (targetHostPeerId?: string | null) => {
    const state = get();
    if (state.role !== 'guest' || !isLocalAiRunner(state)) return;
    const hostId = targetHostPeerId ?? state.hostPeerId;
    if (!hostId) return;
    broadcast(
      {
        type: 'AI_MODEL_ANNOUNCE',
        modelLabel: getActiveModelLabel(state.llmSettings),
      },
      hostId
    );
  };

  const handleIncomingMessage = (message: WireMessage, fromPeerId: string) => {
    const state = get();

    switch (message.type) {
      case 'HELLO': {
        const incomingProfile: CharacterProfile = {
          ...message.profile,
          peerId: fromPeerId,
        };
        set((s) => ({
          participants: {
            ...s.participants,
            [fromPeerId]: incomingProfile,
          },
        }));

        if (state.role === 'host' && state.world) {
          persistCurrentRoom();
          const fresh = get();
          broadcast(
            {
              type: 'SYNC_SNAPSHOT',
              hostPeerId: fresh.selfPeerId,
              aiRunnerPeerId: fresh.aiRunnerPeerId || fresh.selfPeerId,
              world: fresh.world!,
              participants: fresh.participants,
              entries: fresh.entries,
              lastSeq: fresh.lastSeq,
              aiStatus: fresh.aiStatus,
            },
            fromPeerId
          );
          broadcast({ type: 'PROFILE_UPDATE', profile: incomingProfile });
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
              entries: state.entries,
              lastSeq: state.lastSeq,
              aiStatus: state.aiStatus,
            },
            fromPeerId
          );
        }
        break;
      }

      case 'SYNC_SNAPSHOT': {
        if (state.role === 'guest') {
          set((s) => {
            const selfChar = buildSelfCharacter(s.selfPeerId, 'guest');
            return {
              hostPeerId: message.hostPeerId || fromPeerId,
              aiRunnerPeerId: message.aiRunnerPeerId || message.hostPeerId || fromPeerId,
              world: {
                ...message.world,
                triggerMode: normalizeTriggerMode(message.world.triggerMode),
              },
              participants: {
                ...message.participants,
                [s.selfPeerId]: selfChar,
              },
              entries: message.entries,
              lastSeq: message.lastSeq,
              aiStatus: message.aiStatus,
              synced: true,
              connectionState: 'connected',
            };
          });
          persistCurrentRoom();
          announceModelIfGuestRunner(message.hostPeerId || fromPeerId);
        }
        break;
      }

      case 'AI_RUNNER_ASSIGN': {
        if (state.role === 'guest') {
          // If this guest was running a job and lost the role, abort locally
          if (
            state.aiRunnerPeerId === state.selfPeerId &&
            message.aiRunnerPeerId !== state.selfPeerId &&
            activeAbortController
          ) {
            activeAbortController.abort();
            activeAbortController = null;
            activeLocalJobId = null;
          }
          set({ aiRunnerPeerId: message.aiRunnerPeerId });
          if (message.aiRunnerPeerId === state.selfPeerId) {
            announceModelIfGuestRunner(state.hostPeerId || fromPeerId);
          }
        }
        break;
      }

      case 'AI_MODEL_ANNOUNCE': {
        if (state.role === 'host' && fromPeerId === state.aiRunnerPeerId && state.world) {
          const cleanLabel = message.modelLabel.trim() || 'Remote LLM';
          if (state.world.activeModelLabel !== cleanLabel) {
            get().updateWorld({ activeModelLabel: cleanLabel });
          }
        }
        break;
      }

      case 'AI_JOB_START': {
        // Promoted Guest receives a generation job from the Room Host
        if (state.role !== 'guest') return;
        if (state.aiRunnerPeerId !== state.selfPeerId) return;
        const replyHost = state.hostPeerId || fromPeerId;
        void executeLocalLlmJob({
          jobId: message.jobId,
          mode: message.mode,
          world: message.world,
          participants: message.participants,
          entries: message.entries,
          replyToHostPeerId: replyHost,
        });
        break;
      }

      case 'AI_JOB_STATUS': {
        if (state.role !== 'host') return;
        if (fromPeerId !== state.aiRunnerPeerId) return;
        if (!activeRemoteJobId || message.jobId !== activeRemoteJobId) return;
        updateAndBroadcastAiStatus(message.status);
        break;
      }

      case 'AI_JOB_RESULT': {
        if (state.role !== 'host') return;
        if (fromPeerId !== state.aiRunnerPeerId) return;
        if (!activeRemoteJobId || message.jobId !== activeRemoteJobId) return;

        activeRemoteJobId = null;
        const fresh = get();
        const nextSeq = fresh.lastSeq + 1;
        const gmEntry: StoryEntry = {
          id: createId(),
          seq: nextSeq,
          kind: 'gm',
          authorPeerId: 'gm',
          authorName: 'Game Master',
          content: message.text,
          timestamp: Date.now(),
          model: message.model,
        };
        commitEntryAsHost(gmEntry);
        updateAndBroadcastAiStatus(IDLE_AI);
        break;
      }

      case 'AI_JOB_ERROR': {
        if (state.role !== 'host') return;
        if (fromPeerId !== state.aiRunnerPeerId) return;
        if (!activeRemoteJobId || message.jobId !== activeRemoteJobId) return;

        activeRemoteJobId = null;
        if (message.cancelled) {
          updateAndBroadcastAiStatus(IDLE_AI);
        } else {
          const runnerName = state.participants[fromPeerId]?.name || 'AI Runner';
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

      case 'ENTRY_SUBMIT': {
        if (state.role !== 'host') return;
        if (processedClientMsgIds.has(message.clientMsgId)) return;
        processedClientMsgIds.add(message.clientMsgId);

        const clean = message.content.trim();
        if (!clean) return;

        const sender = state.participants[fromPeerId];
        const nextSeq = get().lastSeq + 1;
        const entry: StoryEntry = {
          id: createId(),
          seq: nextSeq,
          kind: message.kind,
          authorPeerId: fromPeerId,
          authorAccountId: sender?.accountId,
          authorHandle: sender?.handle,
          authorName: sender?.name || 'Guest',
          content: clean,
          timestamp: Date.now(),
        };

        commitEntryAsHost(entry);
        if (message.kind !== 'ooc') {
          maybeAutoTriggerGm();
        }
        break;
      }

      case 'ENTRY_COMMIT': {
        if (state.role === 'host') return;
        set((s) => {
          if (s.entries.some((e) => e.id === message.entry.id || e.seq === message.entry.seq)) {
            return s;
          }
          const merged = [...s.entries, message.entry].sort((a, b) => a.seq - b.seq);
          return {
            entries: merged,
            lastSeq: Math.max(s.lastSeq, message.entry.seq),
          };
        });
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
        set({
          world: {
            ...message.world,
            triggerMode: normalizeTriggerMode(message.world.triggerMode),
          },
        });
        persistCurrentRoom();
        break;
      }

      case 'PROFILE_UPDATE': {
        const updated: CharacterProfile = {
          ...message.profile,
          peerId: message.profile.peerId || fromPeerId,
        };
        set((s) => ({
          participants: {
            ...s.participants,
            [updated.peerId]: updated,
          },
        }));
        persistCurrentRoom();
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
          if (message.isTyping) {
            next[fromPeerId] = message.name;
          } else {
            delete next[fromPeerId];
          }
          return { typingPeers: next };
        });
        break;
      }
    }
  };

  const connectTransport = (roomId: string, passphrase: string, role: Role) => {
    stopRelayPolling();
    if (activeTransport) {
      void activeTransport.disconnect();
    }
    processedClientMsgIds.clear();
    activeRemoteJobId = null;
    activeLocalJobId = null;

    const transport = new TrysteroAdapter();
    activeTransport = transport;
    const selfPeerId = transport.getSelfId();
    const selfChar = buildSelfCharacter(selfPeerId, role);

    set((s) => ({
      selfPeerId,
      hostPeerId: role === 'host' ? selfPeerId : null,
      aiRunnerPeerId: role === 'host' ? selfPeerId : null,
      participants: {
        ...s.participants,
        [selfPeerId]: selfChar,
      },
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
          broadcast({ type: 'HELLO', profile: myChar, lastSeq: fresh.lastSeq }, peerId);
        },
        onPeerLeave: (peerId) => {
          const prev = get();
          const runnerDisconnected =
            role === 'host' && prev.aiRunnerPeerId === peerId && peerId !== prev.selfPeerId;
          const hadInFlightRemoteJob = runnerDisconnected && activeRemoteJobId !== null;
          if (hadInFlightRemoteJob) {
            activeRemoteJobId = null;
          }

          set((s) => {
            const nextTyping = { ...s.typingPeers };
            delete nextTyping[peerId];
            const remaining = s.connectedPeerIds.filter((id) => id !== peerId);
            return {
              connectedPeerIds: remaining,
              typingPeers: nextTyping,
              connectionState:
                role === 'host' ? 'connected' : remaining.length > 0 ? 'connected' : 'connecting',
              ...(runnerDisconnected ? { aiRunnerPeerId: s.selfPeerId } : {}),
            };
          });

          if (runnerDisconnected) {
            const fresh = get();
            const disconnectedName = prev.participants[peerId]?.name || 'AI Runner';
            broadcast({ type: 'AI_RUNNER_ASSIGN', aiRunnerPeerId: fresh.selfPeerId });
            get().updateWorld({ activeModelLabel: getActiveModelLabel(fresh.llmSettings) });
            if (hadInFlightRemoteJob) {
              updateAndBroadcastAiStatus({
                state: 'error',
                error: `${disconnectedName} disconnected mid-turn. AI Runner reverted back to Host.`,
              });
            }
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
        const prev = get().relayHealth;
        if (nextHealth.connected !== prev.connected || nextHealth.total !== prev.total) {
          set({ relayHealth: nextHealth });
        }
      }, 1500);
    }
  };

  return {
    accounts: initialAccounts,
    activeAccountId: initialActiveAccountId,

    llmSettings: loadLlmSettings(),
    availableModels: [],
    loadingModels: false,
    modelLoadError: null,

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
    relayHealth: { connected: 0, total: 0 },
    typingPeers: {},
    transportError: null,
    storageWarning: null,

    world: null,
    participants: {},
    entries: [],
    lastSeq: 0,
    aiStatus: IDLE_AI,

    createLocalAccount: ({ handle, characterName, persona, color }) => {
      const account: LocalAccount = {
        id: createId(),
        handle: handle.trim().replace(/^@+/, ''),
        characterName: characterName.trim() || handle.trim().replace(/^@+/, ''),
        persona: persona.trim(),
        color: color || PLAYER_COLORS[0],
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
            [fresh.selfPeerId]: updatedChar,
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
      set({
        llmSettings: next,
        ...(providerChanged || baseChanged ? { availableModels: [], modelLoadError: null } : {}),
      });

      const state = get();
      if (!state.roomId || !isLocalAiRunner(state)) return;

      const label = getActiveModelLabel(next);
      if (state.role === 'host' && state.world) {
        if (state.world.activeModelLabel !== label) {
          get().updateWorld({ activeModelLabel: label });
        }
      } else if (state.role === 'guest' && state.hostPeerId) {
        broadcast({ type: 'AI_MODEL_ANNOUNCE', modelLabel: label }, state.hostPeerId);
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
              authorName: 'Game Master',
              content: opening,
              timestamp: now,
              model: 'Opening Scene',
            },
          ]
        : [];

      const modelLabel = getActiveModelLabel(get().llmSettings);

      set({
        roomId: finalRoomId,
        passphrase: passphrase.trim(),
        role: 'host',
        roomCreatedAt: now,
        synced: true,
        world: {
          ...world,
          triggerMode: normalizeTriggerMode(world.triggerMode),
          gmInstructions: world.gmInstructions.trim() || DEFAULT_GM_INSTRUCTIONS,
          activeModelLabel: modelLabel,
        },
        participants: {},
        entries: initialEntries,
        lastSeq: initialEntries.length,
        aiStatus: IDLE_AI,
        transportError: null,
      });

      connectTransport(finalRoomId, passphrase.trim(), 'host');
      persistCurrentRoom();
    },

    resumeSavedRoom: (roomId, passphrase = '') => {
      const record = get().savedRooms[roomId];
      if (!record) return;

      set({
        roomId: record.roomId,
        passphrase: passphrase.trim(),
        role: 'host',
        roomCreatedAt: record.createdAt,
        synced: true,
        world: {
          ...record.world,
          triggerMode: normalizeTriggerMode(record.world.triggerMode),
          activeModelLabel: getActiveModelLabel(get().llmSettings),
        },
        participants: record.participants || {},
        entries: record.entries || [],
        lastSeq: record.lastSeq || 0,
        aiStatus: IDLE_AI,
        transportError: null,
      });

      connectTransport(record.roomId, passphrase.trim(), 'host');
      persistCurrentRoom();
    },

    joinRoomAsGuest: ({ roomId, passphrase = '' }) => {
      const cleanId = roomId.trim().toLowerCase();
      if (!cleanId) return;

      const existing = get().savedRooms[cleanId];
      const fallbackWorld: WorldConfig = existing?.world ?? {
        ...WORLD_PRESETS[0].world,
        title: 'Connecting to Host...',
        triggerMode: 'all_acted',
      };

      set({
        roomId: cleanId,
        passphrase: passphrase.trim(),
        role: 'guest',
        roomCreatedAt: existing?.createdAt ?? Date.now(),
        synced: false,
        world: {
          ...fallbackWorld,
          triggerMode: normalizeTriggerMode(fallbackWorld.triggerMode),
        },
        participants: existing?.participants ?? {},
        entries: existing?.entries ?? [],
        lastSeq: existing?.lastSeq ?? 0,
        aiStatus: IDLE_AI,
        transportError: null,
      });

      connectTransport(cleanId, passphrase.trim(), 'guest');
    },

    leaveRoom: async () => {
      get().cancelGmGeneration();
      stopRelayPolling();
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
        relayHealth: { connected: 0, total: 0 },
        typingPeers: {},
        world: null,
        participants: {},
        entries: [],
        lastSeq: 0,
        aiStatus: IDLE_AI,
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
      return record;
    },

    assignAiRunner: (targetPeerId) => {
      const state = get();
      if (state.role !== 'host' || !state.roomId) return;
      if (targetPeerId === state.aiRunnerPeerId) return;

      const isSelf = targetPeerId === state.selfPeerId;
      if (!isSelf && !state.connectedPeerIds.includes(targetPeerId)) {
        return;
      }

      // Cancel any in-flight generation before switching AI Runner
      get().cancelGmGeneration();

      set({ aiRunnerPeerId: targetPeerId });
      broadcast({ type: 'AI_RUNNER_ASSIGN', aiRunnerPeerId: targetPeerId });

      if (isSelf) {
        get().updateWorld({ activeModelLabel: getActiveModelLabel(state.llmSettings) });
      } else {
        const runnerName = state.participants[targetPeerId]?.name || 'Guest';
        get().updateWorld({ activeModelLabel: `Connecting to ${runnerName}'s LLM...` });
      }
    },

    submitEntry: (kind, content) => {
      const clean = content.trim();
      if (!clean) return;
      const state = get();
      if (!state.roomId || !state.role) return;

      if (clean.toLowerCase() === '/gm') {
        void get().triggerGm('respond');
        return;
      }

      if (state.role === 'host') {
        const selfChar = state.participants[state.selfPeerId];
        const nextSeq = state.lastSeq + 1;
        const entry: StoryEntry = {
          id: createId(),
          seq: nextSeq,
          kind,
          authorPeerId: state.selfPeerId,
          authorAccountId: selfChar?.accountId,
          authorHandle: selfChar?.handle,
          authorName: selfChar?.name || 'Host',
          content: clean,
          timestamp: Date.now(),
        };
        commitEntryAsHost(entry);
        if (kind !== 'ooc') {
          maybeAutoTriggerGm();
        }
      } else {
        broadcast({
          type: 'ENTRY_SUBMIT',
          clientMsgId: createId(),
          kind,
          content: clean,
        });
      }
    },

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
    },

    updateWorld: (patch) => {
      const state = get();
      if (state.role !== 'host' || !state.world) return;
      const updated: WorldConfig = { ...state.world, ...patch };
      set({ world: updated });
      persistCurrentRoom();
      broadcast({ type: 'WORLD_UPDATE', world: updated });
    },

    triggerGm: async (mode = 'respond') => {
      const state = get();
      if (!state.roomId || !state.role || !state.world) return;

      if (state.role === 'guest') {
        broadcast({ type: 'GM_REQUEST', mode }, state.hostPeerId ?? undefined);
        return;
      }

      if (state.aiStatus.state === 'queued' || state.aiStatus.state === 'generating') {
        return;
      }

      const runnerId = state.aiRunnerPeerId || state.selfPeerId;
      const jobId = createId();

      // Delegated remote AI Runner path
      if (runnerId !== state.selfPeerId) {
        if (!state.connectedPeerIds.includes(runnerId)) {
          // Auto-reclaim to Host if runner vanished
          get().assignAiRunner(state.selfPeerId);
        } else {
          activeRemoteJobId = jobId;
          const runnerName = state.participants[runnerId]?.name || 'AI Runner';
          updateAndBroadcastAiStatus({
            state: 'queued',
            jobId,
            model: state.world.activeModelLabel || `${runnerName}'s LLM`,
          });
          broadcast(
            {
              type: 'AI_JOB_START',
              jobId,
              mode,
              world: state.world,
              participants: state.participants,
              entries: state.entries,
            },
            runnerId
          );
          return;
        }
      }

      // Host local execution path
      await executeLocalLlmJob({
        jobId,
        mode,
        world: state.world,
        participants: state.participants,
        entries: state.entries,
      });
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

      if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = null;
      }

      if (state.role === 'host') {
        if (activeRemoteJobId && state.aiRunnerPeerId && state.aiRunnerPeerId !== state.selfPeerId) {
          broadcast(
            { type: 'AI_JOB_CANCEL', jobId: activeRemoteJobId },
            state.aiRunnerPeerId
          );
        }
        activeRemoteJobId = null;
        activeLocalJobId = null;
        if (state.aiStatus.state !== 'idle') {
          updateAndBroadcastAiStatus(IDLE_AI);
        }
      } else if (isLocalAiRunner(state) && activeLocalJobId && state.hostPeerId) {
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

    setTyping: (isTyping) => {
      const state = get();
      if (!state.roomId || !state.selfPeerId) return;
      const myName = state.participants[state.selfPeerId]?.name || 'Player';
      broadcast({
        type: 'TYPING',
        peerId: state.selfPeerId,
        name: myName,
        isTyping,
      });
    },

    clearTransportError: () => set({ transportError: null }),
  };
});
