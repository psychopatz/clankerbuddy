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

export function getActiveAccount(state: Pick<RpgState, 'accounts' | 'activeAccountId'>): LocalAccount | null {
  if (!state.activeAccountId) return null;
  return state.accounts.find((a) => a.id === state.activeAccountId) ?? null;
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

  // Host-only LLM backend settings + fetched model cache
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

  const commitEntryAsHost = (entry: StoryEntry) => {
    set((s) => ({
      entries: [...s.entries, entry],
      lastSeq: Math.max(s.lastSeq, entry.seq),
    }));
    persistCurrentRoom();
    broadcast({ type: 'ENTRY_COMMIT', entry });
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
              world: fresh.world!,
              participants: fresh.participants,
              entries: fresh.entries,
              lastSeq: fresh.lastSeq,
              aiStatus: fresh.aiStatus,
            },
            fromPeerId
          );
          // Notify all connected peers of the new/updated party member
          broadcast({ type: 'PROFILE_UPDATE', profile: incomingProfile });
        }
        break;
      }

      case 'SYNC_REQUEST': {
        if (state.role === 'host' && state.world) {
          broadcast(
            {
              type: 'SYNC_SNAPSHOT',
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
        }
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

    const transport = new TrysteroAdapter();
    activeTransport = transport;
    const selfPeerId = transport.getSelfId();
    const selfChar = buildSelfCharacter(selfPeerId, role);

    set((s) => ({
      selfPeerId,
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
          set((s) => {
            const nextTyping = { ...s.typingPeers };
            delete nextTyping[peerId];
            const remaining = s.connectedPeerIds.filter((id) => id !== peerId);
            return {
              connectedPeerIds: remaining,
              typingPeers: nextTyping,
              connectionState:
                role === 'host' ? 'connected' : remaining.length > 0 ? 'connected' : 'connecting',
            };
          });
        },
        onMessage: handleIncomingMessage,
        onError: (err) => {
          set({ transportError: err });
        },
      }
    );

    if (typeof window !== 'undefined') {
      // Keep the browser URL bar accurate—include locked=1 if encrypted so raw URL copies warn the guest!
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

      // Sync active model display label to connected guests (never secrets/keys!)
      const state = get();
      if (state.role === 'host' && state.world) {
        const label = getActiveModelLabel(next);
        if (state.world.activeModelLabel !== label) {
          get().updateWorld({ activeModelLabel: label });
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
        broadcast({ type: 'GM_REQUEST', mode });
        return;
      }

      if (state.aiStatus.state === 'queued' || state.aiStatus.state === 'generating') {
        return;
      }

      const abortController = new AbortController();
      activeAbortController = abortController;

      const updateAiStatus = (status: AiJobStatus) => {
        set({ aiStatus: status });
        broadcast({ type: 'AI_STATUS', status });
      };

      const built = buildRpgPrompt({
        world: state.world,
        participants: Object.values(state.participants),
        entries: state.entries,
        mode,
        maxContextLength: state.llmSettings.maxContextLength,
        maxLength: state.llmSettings.maxLength,
      });

      try {
        const result = await generateGmResponse({
          prompt: built.prompt,
          messages: built.messages,
          stopSequences: built.stopSequences,
          settings: state.llmSettings,
          signal: abortController.signal,
          onStatus: updateAiStatus,
        });

        const fresh = get();
        if (!fresh.roomId) return;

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
        updateAiStatus(IDLE_AI);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          updateAiStatus(IDLE_AI);
        } else {
          const message = err instanceof Error ? err.message : 'LLM generation failed.';
          updateAiStatus({ state: 'error', error: message });
        }
      } finally {
        if (activeAbortController === abortController) {
          activeAbortController = null;
        }
      }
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
      if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = null;
      }
      const state = get();
      if (state.role === 'host' && state.aiStatus.state !== 'idle') {
        set({ aiStatus: IDLE_AI });
        broadcast({ type: 'AI_STATUS', status: IDLE_AI });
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
