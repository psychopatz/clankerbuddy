import {
  DEFAULT_DECISION_SETTINGS,
  DEFAULT_GM_INSTRUCTIONS,
  DEFAULT_IMAGE_SETTINGS,
  DEFAULT_LLM_SETTINGS,
  DEFAULT_RAG_SETTINGS,
  DEFAULT_UI_SETTINGS,
  type WorldPreset,
} from '../../data/presets';
import { buildProceduralCampaignMap } from '../rpg/campaignMap';
import { createInitialSceneState } from '../rpg/director';
import {
  createStarterLoadout,
  resolveWorldRuleset,
  upgradeLegacyInventory,
} from '../rpg/ruleset';
import { ensureBodyState } from '../sim/body';
import { createInitialClock, inferInitialWeather } from '../sim/clock';
import { seedWorldNpcs } from '../sim/npcs';
import { ensurePhysiologyNeeds } from '../sim/physiology';
import { ensureCharacterSkills } from '../sim/skills';
import { ensureWorldGraph } from '../sim/worldGraph';
import { ensureCharacterMeters, ensureWorldSchema } from '../sim/worldSchema';
import {
  clearAllMediaDb,
  collectRoomMediaIds,
  dehydrateRoomMediaForStorage,
  deleteMediaIds,
} from './mediaDb';
import type {
  CharacterAbility,
  CharacterProfile,
  DecisionSettings,
  GearItem,
  ImageSettings,
  InterruptedGeneration,
  LlmSettings,
  LocalAccount,
  RagSettings,
  RoomRecord,
  UiSettings,
  WorldConfig,
  WorldRuleset,
} from '../../types/rpg';

const PREFIX = 'clankersrealm:v1';
const KEYS = {
  accounts: `${PREFIX}:accounts`,
  activeAccountId: `${PREFIX}:activeAccountId`,
  llm: `${PREFIX}:llm`,
  image: `${PREFIX}:image`,
  rag: `${PREFIX}:rag`,
  decision: `${PREFIX}:decision`,
  ui: `${PREFIX}:ui`,
  sound: `${PREFIX}:sound`,
  rooms: `${PREFIX}:rooms`,
  customPresets: `${PREFIX}:customPresets`,
  pendingJobs: `${PREFIX}:pendingJobs`,
} as const;

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function normalizeWorldConfig(raw: Partial<WorldConfig> | undefined): WorldConfig {
  const trigger =
    raw?.triggerMode === 'manual' ||
    raw?.triggerMode === 'every_turn' ||
    raw?.triggerMode === 'all_acted'
      ? raw.triggerMode
      : 'all_acted';

  const baseWorld: WorldConfig = {
    title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title : 'Untitled Campaign',
    setting: typeof raw?.setting === 'string' ? raw.setting : '',
    openingScene: typeof raw?.openingScene === 'string' ? raw.openingScene : '',
    gmInstructions:
      typeof raw?.gmInstructions === 'string' && raw.gmInstructions.trim()
        ? raw.gmInstructions
        : DEFAULT_GM_INSTRUCTIONS,
    memoryNotes: typeof raw?.memoryNotes === 'string' ? raw.memoryNotes : '',
    gameMode: 'adventure',
    triggerMode: trigger,
    turnTimerSec:
      typeof raw?.turnTimerSec === 'number' && Number.isFinite(raw.turnTimerSec)
        ? Math.max(0, Math.round(raw.turnTimerSec))
        : 90,
    maxTurnChars:
      typeof raw?.maxTurnChars === 'number' && Number.isFinite(raw.maxTurnChars)
        ? Math.max(0, Math.round(raw.maxTurnChars))
        : 350,
    roomLocked: Boolean(raw?.roomLocked),
    location: typeof raw?.location === 'string' ? raw.location : '',
    sceneThreat: typeof raw?.sceneThreat === 'string' ? raw.sceneThreat : '',
    dicePreset:
      raw?.dicePreset === '1d6' ||
      raw?.dicePreset === '2d6' ||
      raw?.dicePreset === '3d6' ||
      raw?.dicePreset === '4d6' ||
      raw?.dicePreset === '5d6' ||
      raw?.dicePreset === '6d6'
        ? raw.dicePreset
        : '2d6',
    ruleset: raw?.ruleset,
    ...(raw?.schema ? { schema: ensureWorldSchema(raw.schema) } : {}),
    scene: raw?.scene,
    campaignMap: raw?.campaignMap,
    ...(Array.isArray(raw?.npcs) ? { npcs: raw.npcs } : {}),
    ...(typeof raw?.weatherSeed === 'number' && Number.isFinite(raw.weatherSeed)
      ? { weatherSeed: raw.weatherSeed }
      : {}),
    ...(typeof raw?.overworldSeed === 'number' && Number.isFinite(raw.overworldSeed)
      ? { overworldSeed: raw.overworldSeed }
      : {}),
    ...(raw?.overworldFog && typeof raw.overworldFog === 'object'
      ? { overworldFog: { ...raw.overworldFog } }
      : {}),
    ...(Array.isArray(raw?.overworldSpawnedChunks)
      ? { overworldSpawnedChunks: [...raw.overworldSpawnedChunks] }
      : {}),
    ...(Array.isArray(raw?.overworldEntities)
      ? { overworldEntities: raw.overworldEntities }
      : {}),
    ...(raw?.combat !== undefined ? { combat: raw.combat } : {}),
    ...(Array.isArray(raw?.worldFlags) ? { worldFlags: [...raw.worldFlags] } : {}),
    ...(Array.isArray(raw?.goals) ? { goals: raw.goals } : {}),
    ...(Array.isArray(raw?.recurringBills) ? { recurringBills: raw.recurringBills } : {}),
    ...(typeof raw?.publicListing === 'boolean' ? { publicListing: raw.publicListing } : {}),
    ...(raw?.defeatedTargets && typeof raw.defeatedTargets === 'object'
      ? { defeatedTargets: { ...raw.defeatedTargets } }
      : {}),
    ...(typeof raw?.turnsSinceLastEvent === 'number' && Number.isFinite(raw.turnsSinceLastEvent)
      ? { turnsSinceLastEvent: raw.turnsSinceLastEvent }
      : {}),
    ...(Array.isArray(raw?.pendingWorldCues) ? { pendingWorldCues: [...raw.pendingWorldCues] } : {}),
    ...(raw?.pendingTimeSkip !== undefined ? { pendingTimeSkip: raw.pendingTimeSkip } : {}),
    ...(Array.isArray(raw?.activeThreads) ? { activeThreads: raw.activeThreads } : {}),
    activeModelLabel: typeof raw?.activeModelLabel === 'string' ? raw.activeModelLabel : undefined,
  };

  baseWorld.ruleset = resolveWorldRuleset(baseWorld);
  baseWorld.scene =
    raw?.scene &&
    typeof raw.scene.objectiveLabel === 'string' &&
    typeof raw.scene.threatLabel === 'string' &&
    Array.isArray(raw.scene.entities)
      ? raw.scene
      : createInitialSceneState(baseWorld);
  baseWorld.campaignMap = ensureWorldGraph(
    raw?.campaignMap &&
      Array.isArray(raw.campaignMap.nodes) &&
      raw.campaignMap.nodes.length > 0 &&
      typeof raw.campaignMap.activeNodeId === 'string'
      ? raw.campaignMap
      : buildProceduralCampaignMap(baseWorld),
    baseWorld
  );
  baseWorld.clock =
    raw?.clock && typeof raw.clock.totalMinutes === 'number'
      ? raw.clock
      : createInitialClock(8, 30);
  baseWorld.weather =
    raw?.weather && typeof raw.weather.ambientTempC === 'number'
      ? raw.weather
      : inferInitialWeather(baseWorld);
  if ((!baseWorld.npcs || baseWorld.npcs.length === 0) && baseWorld.campaignMap) {
    baseWorld.npcs = seedWorldNpcs(baseWorld, baseWorld.campaignMap);
  }

  return baseWorld;
}

export function normalizeParticipantsMap(
  raw: Record<string, Partial<CharacterProfile>> | undefined,
  ruleset?: WorldRuleset
): Record<string, CharacterProfile> {
  if (!raw || typeof raw !== 'object') return {};
  const normalized: Record<string, CharacterProfile> = {};
  let index = 0;

  for (const [key, item] of Object.entries(raw)) {
    if (!item || typeof item !== 'object') continue;
    const accountId =
      typeof item.accountId === 'string' && item.accountId.trim() ? item.accountId : key;
    const persona = typeof item.persona === 'string' ? item.persona : '';
    const legacyInv = Array.isArray(item.inventory)
      ? item.inventory.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
    const hasGearArray = Array.isArray(item.gear);
    const hasAbilitiesArray = Array.isArray(item.abilities);

    let gear: GearItem[] = hasGearArray
      ? (item.gear as GearItem[]).filter((g) => g && typeof g.name === 'string' && g.name.trim())
      : legacyInv.length > 0
        ? upgradeLegacyInventory(legacyInv)
        : [];

    let abilities: CharacterAbility[] = hasAbilitiesArray
      ? (item.abilities as CharacterAbility[]).filter(
          (a) => a && typeof a.name === 'string' && a.name.trim()
        )
      : [];

    if (ruleset && !hasGearArray && gear.length === 0 && !hasAbilitiesArray && abilities.length === 0) {
      const starter = createStarterLoadout(ruleset, persona, index);
      gear = starter.gear;
      abilities = starter.abilities;
    }

    const maxEnergy =
      typeof item.maxEnergy === 'number' && Number.isFinite(item.maxEnergy)
        ? Math.max(1, Math.round(item.maxEnergy))
        : 4;
    const energy =
      typeof item.energy === 'number' && Number.isFinite(item.energy)
        ? Math.max(0, Math.min(maxEnergy, Math.round(item.energy)))
        : maxEnergy;

    const stats =
      item.stats &&
      typeof item.stats.body === 'number' &&
      typeof item.stats.mind === 'number' &&
      typeof item.stats.craft === 'number'
        ? {
            body: Math.max(-1, Math.min(3, Math.round(item.stats.body))),
            mind: Math.max(-1, Math.min(3, Math.round(item.stats.mind))),
            craft: Math.max(-1, Math.min(3, Math.round(item.stats.craft))),
          }
        : undefined;

    const traits = Array.isArray(item.traits)
      ? item.traits.filter(
          (t) =>
            t &&
            typeof t.name === 'string' &&
            t.name.trim().length > 0 &&
            (t.kind === 'strength' || t.kind === 'flaw')
        )
      : undefined;

    const derivedSetupComplete =
      typeof item.setupComplete === 'boolean'
        ? item.setupComplete
        : gear.length > 0 ||
          abilities.length > 0 ||
          Boolean(stats) ||
          (typeof item.name === 'string' &&
            item.name.trim().length > 0 &&
            item.name.trim() !== 'Adventurer');

    const body = ensureBodyState(item.body);
    const needs = ensurePhysiologyNeeds(item.needs);
    const occupation = item.occupation;
    const skills = ensureCharacterSkills(item.skills, occupation);
    const gender = item.gender === 'female' ? 'female' : 'male';
    const bodyTempC =
      typeof item.bodyTempC === 'number' && Number.isFinite(item.bodyTempC)
        ? item.bodyTempC
        : 37.0;

    normalized[accountId] = {
      accountId,
      peerId: typeof item.peerId === 'string' ? item.peerId : key,
      handle: typeof item.handle === 'string' ? item.handle : 'player',
      name: typeof item.name === 'string' && item.name.trim() ? item.name : 'Adventurer',
      persona,
      gender,
      ...(occupation ? { occupation } : {}),
      ...(typeof item.currentNodeId === 'string' && item.currentNodeId.trim()
        ? { currentNodeId: item.currentNodeId.trim() }
        : {}),
      ...(item.spatialPos &&
      typeof item.spatialPos === 'object' &&
      (item.spatialPos.mode === 'overworld' || item.spatialPos.mode === 'interior') &&
      typeof item.spatialPos.x === 'number' &&
      Number.isFinite(item.spatialPos.x) &&
      typeof item.spatialPos.y === 'number' &&
      Number.isFinite(item.spatialPos.y)
        ? {
            spatialPos: {
              mode: item.spatialPos.mode,
              nodeId:
                typeof item.spatialPos.nodeId === 'string'
                  ? item.spatialPos.nodeId
                  : item.currentNodeId || '',
              x: item.spatialPos.x,
              y: item.spatialPos.y,
              facing:
                item.spatialPos.facing === 'up' ||
                item.spatialPos.facing === 'down' ||
                item.spatialPos.facing === 'left' ||
                item.spatialPos.facing === 'right'
                  ? item.spatialPos.facing
                  : 'down',
              ...(typeof item.spatialPos.activeConversationId === 'string'
                ? { activeConversationId: item.spatialPos.activeConversationId }
                : {}),
              ...(typeof item.spatialPos.talkingTargetId === 'string'
                ? { talkingTargetId: item.spatialPos.talkingTargetId }
                : {}),
            },
          }
        : {}),
      ...(typeof item.isSleeping === 'boolean' ? { isSleeping: item.isSleeping } : {}),
      role: item.role === 'host' ? 'host' : 'guest',
      color: typeof item.color === 'string' && item.color ? item.color : '#38bdf8',
      avatarDataUrl:
        typeof item.avatarDataUrl === 'string' && item.avatarDataUrl.startsWith('data:image/')
          ? item.avatarDataUrl
          : undefined,
      hp: Math.round(body.overallHealth),
      maxHp: 100,
      energy,
      maxEnergy,
      condition:
        typeof item.condition === 'string' && item.condition.trim() ? item.condition : 'Healthy',
      body,
      needs,
      bodyTempC,
      ...(item.customMeters && typeof item.customMeters === 'object'
        ? { customMeters: { ...item.customMeters } }
        : {}),
      ...(item.ruleCooldowns && typeof item.ruleCooldowns === 'object'
        ? { ruleCooldowns: { ...item.ruleCooldowns } }
        : {}),
      ...(typeof item.wallet === 'number' && Number.isFinite(item.wallet)
        ? { wallet: Math.max(0, Math.round(item.wallet)) }
        : {}),
      skills,
      ...(stats ? { stats } : {}),
      ...(traits && traits.length > 0 ? { traits } : {}),
      setupComplete: derivedSetupComplete,
      inventory: gear.length > 0 ? gear.map((g) => g.name) : legacyInv,
      gear,
      abilities,
    };
    index += 1;
  }

  return normalized;
}

export function normalizeRoomRecord(raw: RoomRecord): RoomRecord {
  const entries = Array.isArray(raw.entries) ? raw.entries : [];
  const world = normalizeWorldConfig(raw.world);
  const participants = normalizeParticipantsMap(raw.participants, world.ruleset);
  if (world.schema) {
    for (const [id, p] of Object.entries(participants)) {
      participants[id] = {
        ...p,
        customMeters: ensureCharacterMeters(p.customMeters, world.schema),
        wallet: p.wallet ?? world.schema.currency.startingBalance,
      };
    }
  }
  return {
    ...raw,
    world,
    participants,
    entries,
    lastSeq: entries.reduce((max, item) => Math.max(max, item.seq || 0), raw.lastSeq || 0),
  };
}

export function loadAccounts(): LocalAccount[] {
  if (!hasLocalStorage()) return [];
  try {
    const raw = window.localStorage.getItem(KEYS.accounts);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalAccount =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as LocalAccount).id === 'string' &&
        typeof (item as LocalAccount).handle === 'string' &&
        (item as LocalAccount).handle.trim().length > 0
    );
  } catch {
    return [];
  }
}

export function saveAccounts(accounts: LocalAccount[]): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.accounts, JSON.stringify(accounts));
  } catch {
    // Ignore quota errors
  }
}

export function loadActiveAccountId(): string | null {
  if (!hasLocalStorage()) return null;
  try {
    const val = window.localStorage.getItem(KEYS.activeAccountId);
    return val && val.trim() ? val : null;
  } catch {
    return null;
  }
}

export function saveActiveAccountId(accountId: string | null): void {
  if (!hasLocalStorage()) return;
  try {
    if (accountId) {
      window.localStorage.setItem(KEYS.activeAccountId, accountId);
    } else {
      window.localStorage.removeItem(KEYS.activeAccountId);
    }
  } catch {
    // Ignore
  }
}

export function loadLlmSettings(): LlmSettings {
  if (!hasLocalStorage()) return { ...DEFAULT_LLM_SETTINGS };
  try {
    const raw = window.localStorage.getItem(KEYS.llm);
    if (!raw) return { ...DEFAULT_LLM_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<LlmSettings>;
    const provider =
      parsed.provider === 'openai-compat' ||
      parsed.provider === 'onnx' ||
      parsed.provider === 'engine-only'
        ? parsed.provider
        : 'horde';
    const onnxDtype =
      parsed.onnxDtype === 'q4' || parsed.onnxDtype === 'q8' ? parsed.onnxDtype : 'q4f16';
    const rawOnnxModel = typeof parsed.onnxModel === 'string' ? parsed.onnxModel.trim() : '';
    const onnxModel =
      rawOnnxModel === 'onnx-community/SmolLM2-360M-Instruct'
        ? 'HuggingFaceTB/SmolLM2-360M-Instruct'
        : rawOnnxModel === 'onnx-community/SmolLM2-135M-Instruct'
          ? 'HuggingFaceTB/SmolLM2-135M-Instruct'
          : rawOnnxModel || DEFAULT_LLM_SETTINGS.onnxModel;
    return {
      ...DEFAULT_LLM_SETTINGS,
      ...parsed,
      provider,
      onnxModel,
      onnxDtype,
      // Never lock users into stale localStorage token budgets — always use full runtime headroom
      maxLength: DEFAULT_LLM_SETTINGS.maxLength,
      maxContextLength: DEFAULT_LLM_SETTINGS.maxContextLength,
      hordeFastMode:
        typeof parsed.hordeFastMode === 'boolean'
          ? parsed.hordeFastMode
          : DEFAULT_LLM_SETTINGS.hordeFastMode,
      hordeModels: Array.isArray(parsed.hordeModels)
        ? parsed.hordeModels
        : DEFAULT_LLM_SETTINGS.hordeModels,
    };
  } catch {
    return { ...DEFAULT_LLM_SETTINGS };
  }
}

export function saveLlmSettings(settings: LlmSettings): void {
  if (!hasLocalStorage()) return;
  try {
    // Strip token budget ceilings from localStorage so updates never get trapped by old values
    const { maxLength: _ml, maxContextLength: _mc, ...persisted } = settings;
    void _ml;
    void _mc;
    window.localStorage.setItem(KEYS.llm, JSON.stringify(persisted));
  } catch {
    // Ignore
  }
}

export function loadImageSettings(): ImageSettings {
  if (!hasLocalStorage()) return { ...DEFAULT_IMAGE_SETTINGS };
  try {
    const raw = window.localStorage.getItem(KEYS.image);
    if (!raw) return { ...DEFAULT_IMAGE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ImageSettings>;
    return {
      ...DEFAULT_IMAGE_SETTINGS,
      ...parsed,
      provider: parsed.provider === 'openai-compat' ? 'openai-compat' : 'horde',
      hordeSteps:
        typeof parsed.hordeSteps === 'number' && Number.isFinite(parsed.hordeSteps)
          ? Math.max(8, Math.min(40, Math.round(parsed.hordeSteps)))
          : DEFAULT_IMAGE_SETTINGS.hordeSteps,
    };
  } catch {
    return { ...DEFAULT_IMAGE_SETTINGS };
  }
}

export function saveImageSettings(settings: ImageSettings): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.image, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadRagSettings(): RagSettings {
  if (!hasLocalStorage()) return { ...DEFAULT_RAG_SETTINGS };
  try {
    const raw = window.localStorage.getItem(KEYS.rag);
    if (!raw) return { ...DEFAULT_RAG_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<RagSettings>;
    const provider =
      parsed.provider === 'openai-compat' || parsed.provider === 'bm25' ? parsed.provider : 'onnx';
    const rawRagModel = typeof parsed.onnxModel === 'string' ? parsed.onnxModel.trim() : '';
    const onnxModel =
      rawRagModel === 'Xenova/bge-micro-v2'
        ? 'TaylorAI/bge-micro-v2'
        : rawRagModel || DEFAULT_RAG_SETTINGS.onnxModel;
    return {
      ...DEFAULT_RAG_SETTINGS,
      ...parsed,
      provider,
      onnxModel,
      topK:
        typeof parsed.topK === 'number' && Number.isFinite(parsed.topK)
          ? Math.max(1, Math.min(6, Math.round(parsed.topK)))
          : DEFAULT_RAG_SETTINGS.topK,
      recentWindowEntries:
        typeof parsed.recentWindowEntries === 'number' &&
        Number.isFinite(parsed.recentWindowEntries)
          ? Math.max(4, Math.min(24, Math.round(parsed.recentWindowEntries)))
          : DEFAULT_RAG_SETTINGS.recentWindowEntries,
      shareCompute:
        typeof parsed.shareCompute === 'boolean'
          ? parsed.shareCompute
          : DEFAULT_RAG_SETTINGS.shareCompute,
      volunteerServerManager:
        typeof parsed.volunteerServerManager === 'boolean'
          ? parsed.volunteerServerManager
          : DEFAULT_RAG_SETTINGS.volunteerServerManager,
    };
  } catch {
    return { ...DEFAULT_RAG_SETTINGS };
  }
}

export function saveRagSettings(settings: RagSettings): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.rag, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadDecisionSettings(): DecisionSettings {
  if (!hasLocalStorage()) return { ...DEFAULT_DECISION_SETTINGS };
  try {
    const raw = window.localStorage.getItem(KEYS.decision);
    if (!raw) return { ...DEFAULT_DECISION_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<DecisionSettings>;
    const provider =
      parsed.provider === 'systemone-api' || parsed.provider === 'heuristic'
        ? parsed.provider
        : 'onnx';
    return {
      ...DEFAULT_DECISION_SETTINGS,
      ...parsed,
      provider,
      onnxModel:
        typeof parsed.onnxModel === 'string' && parsed.onnxModel.trim()
          ? parsed.onnxModel.trim()
          : DEFAULT_DECISION_SETTINGS.onnxModel,
      apiBaseUrl:
        typeof parsed.apiBaseUrl === 'string' && parsed.apiBaseUrl.trim()
          ? parsed.apiBaseUrl.trim()
          : DEFAULT_DECISION_SETTINGS.apiBaseUrl,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      apiModel:
        typeof parsed.apiModel === 'string' && parsed.apiModel.trim()
          ? parsed.apiModel.trim()
          : DEFAULT_DECISION_SETTINGS.apiModel,
      driftGateEnabled:
        typeof parsed.driftGateEnabled === 'boolean'
          ? parsed.driftGateEnabled
          : DEFAULT_DECISION_SETTINGS.driftGateEnabled,
    };
  } catch {
    return { ...DEFAULT_DECISION_SETTINGS };
  }
}

export function saveDecisionSettings(settings: DecisionSettings): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.decision, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadUiSettings(): UiSettings {
  if (!hasLocalStorage()) return { ...DEFAULT_UI_SETTINGS };
  try {
    const raw = window.localStorage.getItem(KEYS.ui);
    if (!raw) return { ...DEFAULT_UI_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<UiSettings>;
    return {
      backdropVisibility:
        typeof parsed.backdropVisibility === 'number' && Number.isFinite(parsed.backdropVisibility)
          ? Math.max(0, Math.min(100, Math.round(parsed.backdropVisibility)))
          : DEFAULT_UI_SETTINGS.backdropVisibility,
      backdropBlurPx:
        typeof parsed.backdropBlurPx === 'number' && Number.isFinite(parsed.backdropBlurPx)
          ? Math.max(0, Math.min(10, Math.round(parsed.backdropBlurPx)))
          : DEFAULT_UI_SETTINGS.backdropBlurPx,
      backdropShowcase:
        typeof parsed.backdropShowcase === 'boolean'
          ? parsed.backdropShowcase
          : DEFAULT_UI_SETTINGS.backdropShowcase,
      autoIllustrateRooms:
        typeof parsed.autoIllustrateRooms === 'boolean'
          ? parsed.autoIllustrateRooms
          : DEFAULT_UI_SETTINGS.autoIllustrateRooms,
      ambientAudioEnabled:
        typeof parsed.ambientAudioEnabled === 'boolean'
          ? parsed.ambientAudioEnabled
          : DEFAULT_UI_SETTINGS.ambientAudioEnabled,
      ambientVolume:
        typeof parsed.ambientVolume === 'number' && Number.isFinite(parsed.ambientVolume)
          ? Math.max(0, Math.min(100, Math.round(parsed.ambientVolume)))
          : DEFAULT_UI_SETTINGS.ambientVolume,
    };
  } catch {
    return { ...DEFAULT_UI_SETTINGS };
  }
}

export function saveUiSettings(settings: UiSettings): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.ui, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadSoundEnabled(): boolean {
  if (!hasLocalStorage()) return true;
  try {
    const raw = window.localStorage.getItem(KEYS.sound);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function saveSoundEnabled(enabled: boolean): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(KEYS.sound, enabled ? 'true' : 'false');
  } catch {
    // Ignore
  }
}

export function loadRoomsMap(): Record<string, RoomRecord> {
  if (!hasLocalStorage()) return {};
  try {
    const raw = window.localStorage.getItem(KEYS.rooms);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, RoomRecord>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, RoomRecord> = {};
    for (const [id, rec] of Object.entries(parsed)) {
      if (rec && typeof rec === 'object') {
        out[id] = normalizeRoomRecord(rec);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveRoomRecord(record: RoomRecord): boolean {
  if (!hasLocalStorage()) return false;
  try {
    const rooms = loadRoomsMap();
    // Offload heavy base64 images to IndexedDB so localStorage stays lean (~50KB instead of 5MB)
    rooms[record.roomId] = dehydrateRoomMediaForStorage(record);
    window.localStorage.setItem(KEYS.rooms, JSON.stringify(rooms));
    return true;
  } catch {
    return false;
  }
}

export function deleteRoomRecord(roomId: string): void {
  if (!hasLocalStorage()) return;
  try {
    const rooms = loadRoomsMap();
    delete rooms[roomId];
    window.localStorage.setItem(KEYS.rooms, JSON.stringify(rooms));
  } catch {
    // Ignore
  }
}

const MAX_CUSTOM_PRESETS = 24;

export function loadCustomPresets(): WorldPreset[] {
  if (!hasLocalStorage()) return [];
  try {
    const raw = window.localStorage.getItem(KEYS.customPresets);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is WorldPreset =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as WorldPreset).id === 'string' &&
          typeof (item as WorldPreset).label === 'string' &&
          typeof (item as WorldPreset).world === 'object' &&
          (item as WorldPreset).world !== null
      )
      .map((item) => ({
        ...item,
        isCustom: true,
        world: {
          title: item.world.title || item.label,
          location: item.world.location || '',
          sceneThreat: item.world.sceneThreat || '',
          setting: item.world.setting || '',
          openingScene: item.world.openingScene || '',
          gmInstructions: item.world.gmInstructions || DEFAULT_GM_INSTRUCTIONS,
          memoryNotes: item.world.memoryNotes || '',
          ...(item.world.ruleset ? { ruleset: item.world.ruleset } : {}),
          ...(item.world.schema ? { schema: item.world.schema } : {}),
        },
        openingChoices: item.openingChoices ?? {
          concrete: [
            'Confront the immediate threat directly',
            'Investigate the surroundings for leverage or clues',
          ],
          openEndedHint: 'Improvise your own move, speak in character, or use an item',
        },
      }));
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets: WorldPreset[]): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(
      KEYS.customPresets,
      JSON.stringify(presets.slice(0, MAX_CUSTOM_PRESETS))
    );
  } catch {
    // Ignore quota errors
  }
}

export function mergeCustomPresetList(existing: WorldPreset[], incoming: WorldPreset): WorldPreset[] {
  const normalizedLabel = incoming.label.trim().toLowerCase();
  const filtered = existing.filter(
    (p) => p.id !== incoming.id && p.label.trim().toLowerCase() !== normalizedLabel
  );
  return [{ ...incoming, isCustom: true }, ...filtered].slice(0, MAX_CUSTOM_PRESETS);
}

export function upsertCustomPreset(preset: WorldPreset): WorldPreset[] {
  const next = mergeCustomPresetList(loadCustomPresets(), preset);
  saveCustomPresets(next);
  return next;
}

export function deleteCustomPreset(presetId: string): WorldPreset[] {
  const next = loadCustomPresets().filter((p) => p.id !== presetId);
  saveCustomPresets(next);
  return next;
}

const PENDING_JOB_TTL_MS = 60 * 60 * 1000; // 1 hour

export function makePendingJobKey(roomId: string, kind: 'llm' | 'image'): string {
  return `${roomId.trim().toLowerCase()}:${kind}`;
}

export function loadPendingJobs(): Record<string, InterruptedGeneration> {
  if (!hasLocalStorage()) return {};
  try {
    const raw = window.localStorage.getItem(KEYS.pendingJobs);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, InterruptedGeneration>;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const out: Record<string, InterruptedGeneration> = {};
    for (const [k, job] of Object.entries(parsed)) {
      if (
        job &&
        typeof job === 'object' &&
        typeof job.roomId === 'string' &&
        (job.kind === 'llm' || job.kind === 'image') &&
        now - (job.interruptedAt || job.startedAt || 0) <= PENDING_JOB_TTL_MS
      ) {
        out[k] = job;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function savePendingJob(job: InterruptedGeneration): void {
  if (!hasLocalStorage()) return;
  try {
    const map = loadPendingJobs();
    map[makePendingJobKey(job.roomId, job.kind)] = {
      ...job,
      interruptedAt: Date.now(),
    };
    window.localStorage.setItem(KEYS.pendingJobs, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearPendingJob(roomId: string, kind: 'llm' | 'image'): void {
  if (!hasLocalStorage()) return;
  try {
    const map = loadPendingJobs();
    delete map[makePendingJobKey(roomId, kind)];
    window.localStorage.setItem(KEYS.pendingJobs, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export function getPendingJobsForRoom(roomId: string): {
  llm: InterruptedGeneration | null;
  image: InterruptedGeneration | null;
} {
  const map = loadPendingJobs();
  return {
    llm: map[makePendingJobKey(roomId, 'llm')] ?? null,
    image: map[makePendingJobKey(roomId, 'image')] ?? null,
  };
}

export function getStorageUsageBytes(): number {
  if (!hasLocalStorage()) return 0;
  let total = 0;
  for (const key of Object.values(KEYS)) {
    const value = window.localStorage.getItem(key);
    if (value) {
      total += (key.length + value.length) * 2;
    }
  }
  return total;
}

export function getStorageBreakdown(): { key: string; bytes: number }[] {
  if (!hasLocalStorage()) return [];
  return Object.entries(KEYS).map(([name, key]) => {
    const value = window.localStorage.getItem(key);
    return {
      key: name,
      bytes: value ? (key.length + value.length) * 2 : 0,
    };
  });
}

export function getRoomImageStats(room: {
  entries: { imageDataUrl?: string }[];
  world?: { campaignMap?: { nodes: { imageDataUrl?: string }[] } } | null;
}): { imageCount: number; bytes: number } {
  const uniqueUrls = new Set<string>();
  let bytes = 0;
  for (const e of room.entries) {
    if (e.imageDataUrl) {
      bytes += e.imageDataUrl.length * 2;
      uniqueUrls.add(e.imageDataUrl);
    }
  }
  for (const n of room.world?.campaignMap?.nodes ?? []) {
    if (n.imageDataUrl) {
      bytes += n.imageDataUrl.length * 2;
      uniqueUrls.add(n.imageDataUrl);
    }
  }
  return { imageCount: uniqueUrls.size, bytes };
}

export function getAllSavedImagesStats(rooms: Record<string, RoomRecord>): {
  imageCount: number;
  bytes: number;
} {
  let imageCount = 0;
  let bytes = 0;
  for (const room of Object.values(rooms)) {
    const st = getRoomImageStats(room);
    imageCount += st.imageCount;
    bytes += st.bytes;
  }
  return { imageCount, bytes };
}

export function purgeImagesFromRoomRecord(room: RoomRecord): {
  record: RoomRecord;
  purgedCount: number;
  freedBytes: number;
} {
  const stats = getRoomImageStats(room);
  const mediaIds = collectRoomMediaIds(room);
  if (stats.imageCount === 0 && mediaIds.length === 0) {
    return { record: room, purgedCount: 0, freedBytes: 0 };
  }
  if (mediaIds.length > 0) {
    void deleteMediaIds(mediaIds);
  }

  const entries = room.entries.map((e) => {
    if (!e.imageDataUrl) return e;
    const { imageDataUrl: _omit, ...rest } = e;
    void _omit;
    return rest;
  });

  const campaignMap = room.world.campaignMap
    ? {
        ...room.world.campaignMap,
        nodes: room.world.campaignMap.nodes.map((n) => {
          if (!n.imageDataUrl) return n;
          const { imageDataUrl: _omit, ...rest } = n;
          void _omit;
          return rest;
        }),
      }
    : undefined;

  return {
    record: {
      ...room,
      updatedAt: Date.now(),
      world: {
        ...room.world,
        ...(campaignMap ? { campaignMap } : {}),
      },
      entries,
    },
    purgedCount: stats.imageCount,
    freedBytes: stats.bytes,
  };
}

export function purgeAllSavedImagesFromStorage(): {
  rooms: Record<string, RoomRecord>;
  purgedCount: number;
  freedBytes: number;
} {
  const rooms = loadRoomsMap();
  const next: Record<string, RoomRecord> = {};
  let purgedCount = 0;
  let freedBytes = 0;

  for (const [id, rec] of Object.entries(rooms)) {
    const cleaned = purgeImagesFromRoomRecord(rec);
    next[id] = cleaned.record;
    purgedCount += cleaned.purgedCount;
    freedBytes += cleaned.freedBytes;
  }

  if (hasLocalStorage() && purgedCount > 0) {
    try {
      window.localStorage.setItem(KEYS.rooms, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  }
  void clearAllMediaDb();

  return { rooms: next, purgedCount, freedBytes };
}

export function exportRoomToJson(room: RoomRecord): string {
  // Never leak local encryption passphrase in exported backup files
  const { passphrase: _omitPass, ...safeRoom } = room;
  void _omitPass;
  return JSON.stringify(
    {
      schema: 'clankersrealm-room-v1',
      exportedAt: new Date().toISOString(),
      room: safeRoom,
    },
    null,
    2
  );
}

export function parseImportedRoomJson(raw: string): RoomRecord {
  const parsed = JSON.parse(raw) as { schema?: string; room?: RoomRecord } | RoomRecord;
  const candidate = 'room' in parsed && parsed.room ? parsed.room : (parsed as RoomRecord);

  if (
    !candidate ||
    typeof candidate.roomId !== 'string' ||
    !candidate.world ||
    !Array.isArray(candidate.entries)
  ) {
    throw new Error('Invalid ClankersRealm save file.');
  }

  return normalizeRoomRecord({
    ...candidate,
    role: 'host',
    updatedAt: Date.now(),
  });
}
