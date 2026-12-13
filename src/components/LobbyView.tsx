import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Cpu,
  Dices,
  FolderOpen,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  UserCog,
  Users,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { DEFAULT_GM_INSTRUCTIONS, WORLD_PRESETS, type WorldPreset } from '../data/presets';
import {
  generateScenarioFromIdea,
  pickRandomScenarioIdea,
} from '../services/llm/autoFill';
import { DICE_PRESETS } from '../services/rpg/mechanics';
import {
  deleteCustomPreset,
  getStorageUsageBytes,
  loadCustomPresets,
  upsertCustomPreset,
} from '../services/storage/localStore';
import { confirmAction } from '../store/useConfirmStore';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import type { AiJobStatus, DicePresetId, GameMode, GmTriggerMode } from '../types/rpg';
import { generatePassphrase, generateRoomId, parseInviteInput } from '../utils/invite';
import { AutoTextarea } from './AutoTextarea';
import { AvatarBadge } from './AvatarBadge';
import { ClankerBuddyLogo } from './ClankerBuddyLogo';
import { JobProgressCard } from './JobProgressCard';
import { ModelQuickPicker } from './ModelQuickPicker';

interface LobbyViewProps {
  initialJoinRoomId?: string;
  initialJoinPassphrase?: string;
  initialRequiresPassphrase?: boolean;
  onOpenLlmSettings: () => void;
  onWorkStateChange?: (hasActiveWork: boolean) => void;
}

type LobbyTab = 'host' | 'join' | 'saved';

export function LobbyView({
  initialJoinRoomId = '',
  initialJoinPassphrase = '',
  initialRequiresPassphrase = false,
  onOpenLlmSettings,
  onWorkStateChange,
}: LobbyViewProps) {
  const activeAccount = useRpgStore(getActiveAccount);
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const updateLlmSettings = useRpgStore((s) => s.updateLlmSettings);
  const savedRooms = useRpgStore((s) => s.savedRooms);
  const transportError = useRpgStore((s) => s.transportError);
  const clearTransportError = useRpgStore((s) => s.clearTransportError);
  const signOutLocalAccount = useRpgStore((s) => s.signOutLocalAccount);
  const createRoom = useRpgStore((s) => s.createRoom);
  const resumeSavedRoom = useRpgStore((s) => s.resumeSavedRoom);
  const joinRoomAsGuest = useRpgStore((s) => s.joinRoomAsGuest);
  const deleteSavedRoom = useRpgStore((s) => s.deleteSavedRoom);
  const importSavedRoom = useRpgStore((s) => s.importSavedRoom);
  const pushToast = useRpgStore((s) => s.pushToast);

  const [tab, setTab] = useState<LobbyTab>(initialJoinRoomId ? 'join' : 'host');

  // Host form state
  const [gameMode, setGameMode] = useState<GameMode>('round_robin');
  const [dicePreset, setDicePreset] = useState<DicePresetId>('2d6');
  const [turnTimerSec, setTurnTimerSec] = useState<number>(90);
  const [maxTurnChars, setMaxTurnChars] = useState<number>(350);
  const [triggerMode, setTriggerMode] = useState<GmTriggerMode>('all_acted');
  const [showAdvancedStory, setShowAdvancedStory] = useState(false);

  // AI Scenario Architect & Saved Custom Presets state
  const [customPresets, setCustomPresets] = useState<WorldPreset[]>(() => loadCustomPresets());
  const [scenarioIdea, setScenarioIdea] = useState('');
  const [scenarioGenStatus, setScenarioGenStatus] = useState<AiJobStatus>({ state: 'idle' });
  const [scenarioGenCount, setScenarioGenCount] = useState(0);
  const [aiOpeningChoices, setAiOpeningChoices] = useState<{
    concrete: [string, string];
    openEndedHint: string;
  } | null>(null);
  const scenarioAbortRef = useRef<AbortController | null>(null);
  const ideaInputRef = useRef<HTMLTextAreaElement | null>(null);

  const allPresets = [...customPresets, ...WORLD_PRESETS];

  const [selectedPresetId, setSelectedPresetId] = useState(WORLD_PRESETS[0].id);
  const [isCampaignDirty, setIsCampaignDirty] = useState(false);
  const [title, setTitle] = useState(WORLD_PRESETS[0].world.title);
  const [location, setLocation] = useState(WORLD_PRESETS[0].world.location);
  const [sceneThreat, setSceneThreat] = useState(WORLD_PRESETS[0].world.sceneThreat);
  const [setting, setSetting] = useState(WORLD_PRESETS[0].world.setting);
  const [openingScene, setOpeningScene] = useState(WORLD_PRESETS[0].world.openingScene);
  const [memoryNotes, setMemoryNotes] = useState(WORLD_PRESETS[0].world.memoryNotes);
  const [gmInstructions, setGmInstructions] = useState(WORLD_PRESETS[0].world.gmInstructions);
  const [hostRoomId, setHostRoomId] = useState(() => generateRoomId());
  const [hostPassphrase, setHostPassphrase] = useState(() => generatePassphrase());

  // Join form state
  const [joinInput, setJoinInput] = useState(initialJoinRoomId);
  const [joinPassphrase, setJoinPassphrase] = useState(initialJoinPassphrase);
  const [joinNeedsPassphrase, setJoinNeedsPassphrase] = useState(
    initialRequiresPassphrase && !initialJoinPassphrase
  );
  const [resumePassphrases, setResumePassphrases] = useState<Record<string, string>>({});
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scenarioBusy =
    scenarioGenStatus.state === 'queued' || scenarioGenStatus.state === 'generating';

  useEffect(() => {
    onWorkStateChange?.(scenarioBusy || isCampaignDirty);
    return () => onWorkStateChange?.(false);
  }, [scenarioBusy, isCampaignDirty, onWorkStateChange]);

  const applyPreset = async (presetId: string, skipConfirm = false) => {
    const preset = allPresets.find((p) => p.id === presetId);
    if (!preset) return;
    if (!skipConfirm && preset.id !== selectedPresetId && (isCampaignDirty || scenarioBusy)) {
      const ok = await confirmAction({
        title: scenarioBusy ? 'Cancel Generation & Switch Preset?' : 'Overwrite Edited Campaign Details?',
        message: scenarioBusy
          ? 'The AI Scenario Builder is still generating. Switching presets now will cancel it and replace all campaign fields below.'
          : 'You have unsaved manual edits in Campaign Details. Switching to another preset will overwrite them.',
        confirmLabel: 'Switch Preset',
        cancelLabel: 'Keep Current',
        tone: 'warning',
      });
      if (!ok) return;
      if (scenarioBusy) {
        scenarioAbortRef.current?.abort();
        scenarioAbortRef.current = null;
        setScenarioGenStatus({ state: 'idle' });
      }
    }
    setSelectedPresetId(preset.id);
    setIsCampaignDirty(false);
    setAiOpeningChoices(preset.isCustom ? preset.openingChoices : null);
    if (preset.isCustom && preset.idea) {
      setScenarioIdea(preset.idea);
    }
    setTitle(preset.world.title);
    setLocation(preset.world.location);
    setSceneThreat(preset.world.sceneThreat);
    setSetting(preset.world.setting);
    setOpeningScene(preset.world.openingScene);
    setMemoryNotes(preset.world.memoryNotes);
    setGmInstructions(preset.world.gmInstructions);
  };

  const handleSwitchLobbyTab = async (nextTab: LobbyTab) => {
    if (nextTab === tab) return;
    if (scenarioBusy) {
      const ok = await confirmAction({
        title: 'Scenario Generation Running',
        message:
          'Switching tabs right now will cancel the in-progress AI Scenario Builder job. Switch tabs anyway?',
        confirmLabel: 'Cancel & Switch',
        cancelLabel: 'Stay Here',
        tone: 'warning',
      });
      if (!ok) return;
      handleCancelScenarioGen();
    }
    setTab(nextTab);
  };

  const handleSwitchProfile = async () => {
    if (scenarioBusy || isCampaignDirty) {
      const ok = await confirmAction({
        title: 'Switch Local Player Profile?',
        message: scenarioBusy
          ? 'Switching profiles now will cancel the active AI Scenario Builder job and leave this form.'
          : 'You have unsaved manual edits in Campaign Details. Switching profiles will discard those draft edits.',
        confirmLabel: 'Switch Profile',
        cancelLabel: 'Stay Here',
        tone: 'warning',
      });
      if (!ok) return;
      if (scenarioBusy) handleCancelScenarioGen();
    }
    signOutLocalAccount();
  };

  const handleSurpriseIdea = () => {
    if (scenarioBusy) return;
    const seed = pickRandomScenarioIdea(scenarioIdea);
    setScenarioIdea(seed);
    setScenarioGenCount(0);
    setScenarioGenStatus({ state: 'idle' });
    window.setTimeout(() => {
      ideaInputRef.current?.focus();
    }, 0);
  };

  const handleDeleteCustomPreset = async (presetId: string) => {
    const target = customPresets.find((p) => p.id === presetId);
    const ok = await confirmAction({
      title: 'Remove Custom Scenario Preset?',
      message: `Delete "${target?.label || 'this preset'}" from your Quick Presets? This cannot be undone.`,
      confirmLabel: 'Delete Preset',
      cancelLabel: 'Keep Preset',
      tone: 'danger',
    });
    if (!ok) return;
    const updated = deleteCustomPreset(presetId);
    setCustomPresets(updated);
    if (selectedPresetId === presetId) {
      void applyPreset(WORLD_PRESETS[0].id, true);
    }
  };

  const handleAutoFillScenario = async (overrideIdea?: string) => {
    if (scenarioBusy) return;
    const effectiveIdea = (overrideIdea ?? scenarioIdea).trim() || pickRandomScenarioIdea(scenarioIdea);
    if (!scenarioIdea.trim() || overrideIdea) {
      setScenarioIdea(effectiveIdea);
    }

    const ctrl = new AbortController();
    scenarioAbortRef.current = ctrl;
    const nextTake = scenarioGenCount + 1;

    try {
      const generated = await generateScenarioFromIdea({
        idea: effectiveIdea,
        settings: llmSettings,
        variationSeed: nextTake,
        signal: ctrl.signal,
        onStatus: setScenarioGenStatus,
      });

      const slug =
        generated.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32) || 'scenario';
      const newPreset: WorldPreset = {
        id: `custom-${slug}-${Date.now().toString(36)}`,
        label: generated.title,
        tagline: generated.sceneThreat || effectiveIdea,
        isCustom: true,
        idea: effectiveIdea,
        createdAt: Date.now(),
        world: {
          title: generated.title,
          location: generated.location,
          sceneThreat: generated.sceneThreat,
          setting: generated.setting,
          openingScene: generated.openingScene,
          gmInstructions: gmInstructions.trim() || DEFAULT_GM_INSTRUCTIONS,
          memoryNotes: generated.memoryNotes,
        },
        openingChoices: generated.openingChoices,
      };

      const savedList = upsertCustomPreset(newPreset);
      setCustomPresets(savedList);
      setSelectedPresetId(newPreset.id);
      setIsCampaignDirty(false);
      setTitle(generated.title);
      setLocation(generated.location);
      setSceneThreat(generated.sceneThreat);
      setSetting(generated.setting);
      setOpeningScene(generated.openingScene);
      setMemoryNotes(generated.memoryNotes);
      setAiOpeningChoices(generated.openingChoices);
      setScenarioGenCount(nextTake);
      setScenarioGenStatus({ state: 'idle' });
      pushToast({
        variant: 'success',
        title: `Saved "${generated.title}" to Quick Presets`,
        description: `Generated via ${generated.model}. Edit any field or click Regenerate.`,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setScenarioGenStatus({ state: 'idle' });
      } else {
        const msg = err instanceof Error ? err.message : 'Could not auto-fill scenario.';
        setScenarioGenStatus({ state: 'error', error: msg });
        pushToast({ variant: 'error', title: 'Scenario auto-fill failed', description: msg });
      }
    } finally {
      if (scenarioAbortRef.current === ctrl) {
        scenarioAbortRef.current = null;
      }
    }
  };

  const handleCancelScenarioGen = () => {
    scenarioAbortRef.current?.abort();
    scenarioAbortRef.current = null;
    setScenarioGenStatus({ state: 'idle' });
  };

  const handleHostStart = () => {
    const preset = allPresets.find((p) => p.id === selectedPresetId);
    createRoom({
      roomId: hostRoomId,
      passphrase: hostPassphrase,
      openingChoices: aiOpeningChoices ?? preset?.openingChoices,
      world: {
        title: title.trim() || 'Untitled Campaign',
        location: location.trim(),
        sceneThreat: sceneThreat.trim(),
        setting: setting.trim(),
        openingScene: openingScene.trim(),
        gmInstructions: gmInstructions.trim(),
        memoryNotes: memoryNotes.trim(),
        gameMode,
        triggerMode,
        turnTimerSec,
        maxTurnChars,
        roomLocked: false,
        dicePreset,
      },
    });
  };

  const handleJoinInputChange = (val: string) => {
    const parsed = parseInviteInput(val);
    if (parsed && val.includes('#')) {
      setJoinInput(parsed.roomId);
      if (parsed.passphrase) {
        setJoinPassphrase(parsed.passphrase);
        setJoinNeedsPassphrase(false);
      } else if (parsed.requiresPassphrase) {
        setJoinNeedsPassphrase(true);
      }
      return;
    }
    setJoinInput(val);
  };

  const handleJoin = () => {
    const parsed = parseInviteInput(joinInput);
    if (!parsed) return;
    joinRoomAsGuest({
      roomId: parsed.roomId,
      passphrase: joinPassphrase || parsed.passphrase,
    });
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      importSavedRoom(text);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import JSON.');
    }
  };

  const sortedRooms = Object.values(savedRooms).sort((a, b) => b.updatedAt - a.updatedAt);
  const storageKb = Math.round(getStorageUsageBytes() / 1024);

  const backendLabel =
    llmSettings.provider === 'onnx'
      ? `Local ONNX (${llmSettings.onnxModel.split('/').pop() || llmSettings.onnxModel})`
      : llmSettings.provider === 'horde'
        ? 'AI Horde (Free)'
        : `OpenAI-Compat (${llmSettings.openaiBaseUrl.replace(/^https?:\/\//, '')})`;

  return (
    <div className="rpg-stage-bg min-h-full px-4 py-6 text-zinc-100">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Clean Single-Row Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="flex items-center gap-3">
            <ClankerBuddyLogo size={42} />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-zinc-50 sm:text-2xl">
                ClankerBuddy
              </h1>
              <p className="text-xs text-zinc-400">
                Serverless P2P Multiplayer AI RPG · Local Saves · Browser ONNX &amp; AI Horde
              </p>
            </div>
          </div>

          {activeAccount && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenLlmSettings}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-amber-500/45 hover:text-amber-200"
                title="Configure AI Horde key, Text LLM, Image Gen, ONNX, and Server Manager mode"
              >
                <Sliders className="h-3.5 w-3.5 text-amber-400" />
                AI &amp; RAG
              </button>
              <div className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-1.5">
                <AvatarBadge
                  name={activeAccount.characterName}
                  color={activeAccount.color}
                  avatarDataUrl={activeAccount.avatarDataUrl}
                  size="sm"
                />
                <div className="min-w-0 text-xs leading-tight">
                  <div className="font-semibold text-zinc-100">{activeAccount.characterName}</div>
                  <div className="font-mono text-[10px] text-zinc-400">@{activeAccount.handle}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSwitchProfile()}
                  className="ml-1 inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-950 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-amber-500/40 hover:text-amber-200"
                  title="Switch local player profile"
                >
                  <UserCog className="h-3 w-3" />
                  Switch
                </button>
              </div>
            </div>
          )}
        </header>

        {transportError && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200">
            <span>{transportError}</span>
            <button
              type="button"
              onClick={clearTransportError}
              className="rounded px-2 py-0.5 text-rose-300 hover:bg-rose-500/20"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Crisp Segmented Navigation */}
        <nav className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-zinc-800/90 bg-zinc-900/70 p-1">
          <button
            type="button"
            onClick={() => void handleSwitchLobbyTab('host')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              tab === 'host'
                ? 'bg-amber-500 text-zinc-950 shadow-xs'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            Host New Adventure
          </button>
          <button
            type="button"
            onClick={() => void handleSwitchLobbyTab('join')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              tab === 'join'
                ? 'bg-sky-500 text-zinc-950 shadow-xs'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Users className="h-4 w-4" />
            Join Room
          </button>
          <button
            type="button"
            onClick={() => void handleSwitchLobbyTab('saved')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              tab === 'saved'
                ? 'bg-zinc-100 text-zinc-950 shadow-xs'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <FolderOpen className="h-4 w-4" />
            Saved Campaigns
            <span
              className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                tab === 'saved' ? 'bg-zinc-900/15 text-zinc-900' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              {sortedRooms.length}
            </span>
          </button>
        </nav>

        {/* TAB 1: HOST NEW ADVENTURE — Balanced 2-Column Command Deck */}
        {tab === 'host' && (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            {/* LEFT COLUMN: Story Builder (AI Scenario Architect + Presets + Editable Fields) */}
            <div className="space-y-4 lg:col-span-7">
              {/* Hero Card: AI Scenario Builder */}
              <section className="space-y-3 rounded-2xl border border-amber-500/35 bg-gradient-to-br from-amber-950/30 via-zinc-900/80 to-zinc-950 p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold text-amber-200">
                      <Wand2 className="h-4 w-4 text-amber-400" />
                      AI Scenario Builder
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Describe any premise in one line and let AI write the world, stakes, opening
                      scene, and first 3 choices.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={scenarioBusy}
                    onClick={handleSurpriseIdea}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-40"
                    title="Fill the box with a random scenario idea so you can tweak it before clicking Auto-Fill"
                  >
                    <Dices className="h-3.5 w-3.5 text-amber-400" />
                    Surprise Me
                  </button>
                </div>

                <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-start">
                  <AutoTextarea
                    ref={ideaInputRef}
                    minRows={1}
                    maxHeightPx={180}
                    value={scenarioIdea}
                    disabled={scenarioBusy}
                    onChange={(e) => {
                      setScenarioIdea(e.target.value);
                      if (scenarioGenCount > 0) setScenarioGenCount(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleAutoFillScenario();
                      }
                    }}
                    placeholder="e.g., Sky pirates robbing a floating brass casino during a storm... (Enter to generate, Shift+Enter for newline)"
                    className="min-h-[42px] flex-1 rounded-xl border border-zinc-700/90 bg-zinc-950/90 px-3.5 py-2.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none disabled:opacity-50"
                  />
                  {scenarioBusy ? (
                    <button
                      type="button"
                      onClick={handleCancelScenarioGen}
                      className="inline-flex h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {typeof scenarioGenStatus.progress === 'number'
                        ? `Loading ${scenarioGenStatus.progress}%`
                        : scenarioGenStatus.queuePosition !== undefined
                          ? `Queue #${scenarioGenStatus.queuePosition}`
                          : 'Working...'}
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleAutoFillScenario()}
                      className="inline-flex h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
                    >
                      {scenarioGenCount > 0 ? (
                        <>
                          <RefreshCw className="h-3.5 w-3.5" />
                          Regenerate
                        </>
                      ) : (
                        <>
                          <Wand2 className="h-3.5 w-3.5" />
                          Auto-Fill
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Live Queue / ONNX Download / Timeout Telemetry */}
                <JobProgressCard
                  status={scenarioGenStatus}
                  titlePrefix="AI Scenario Builder"
                  onCancel={handleCancelScenarioGen}
                  onRetry={() => void handleAutoFillScenario()}
                  compact
                />

                {/* Compact Preset Chips (AI-Generated Custom Presets + Built-in Presets) */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/70 pt-2.5">
                  <span className="mr-1 text-[11px] font-medium text-zinc-500">Quick Presets:</span>
                  {allPresets.map((preset) => {
                    const isSelected = selectedPresetId === preset.id;
                    if (preset.isCustom) {
                      return (
                        <div
                          key={preset.id}
                          className={`inline-flex items-center overflow-hidden rounded-lg border text-xs font-medium transition ${
                            isSelected
                              ? 'border-violet-400/70 bg-violet-500/20 text-violet-100'
                              : 'border-violet-500/30 bg-violet-950/35 text-violet-200 hover:border-violet-400/50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void applyPreset(preset.id)}
                            title={preset.tagline}
                            className="inline-flex items-center gap-1 px-2.5 py-1"
                          >
                            <Sparkles className="h-3 w-3 shrink-0 text-violet-300" />
                            <span className="max-w-[160px] truncate">{preset.label}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomPreset(preset.id)}
                            title={`Remove "${preset.label}" from Quick Presets`}
                            className="border-l border-violet-500/25 px-1.5 py-1 text-violet-300/70 hover:bg-rose-500/20 hover:text-rose-200"
                            aria-label={`Remove ${preset.label}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    }
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => void applyPreset(preset.id)}
                        title={preset.tagline}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                          isSelected
                            ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                            : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Story Blueprint Card */}
              <section className="space-y-3.5 rounded-2xl border border-zinc-800/90 bg-zinc-900/45 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Campaign Details (Editable)
                  </h2>
                  {customPresets.some((p) => p.id === selectedPresetId) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                      <Sparkles className="h-2.5 w-2.5" />
                      Saved Custom Preset
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-zinc-400">Campaign Title</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        setIsCampaignDirty(true);
                      }}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-zinc-400">Starting Location</label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => {
                        setLocation(e.target.value);
                        setIsCampaignDirty(true);
                      }}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-zinc-400">
                    Immediate Threat / Stakes
                  </label>
                  <AutoTextarea
                    minRows={1}
                    maxHeightPx={120}
                    value={sceneThreat}
                    onChange={(e) => {
                      setSceneThreat(e.target.value);
                      setIsCampaignDirty(true);
                    }}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs leading-relaxed text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-zinc-400">World Setting</label>
                  <AutoTextarea
                    minRows={2}
                    maxHeightPx={260}
                    value={setting}
                    onChange={(e) => {
                      setSetting(e.target.value);
                      setIsCampaignDirty(true);
                    }}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs leading-relaxed text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Opening Scene</label>
                  <AutoTextarea
                    minRows={3}
                    maxHeightPx={320}
                    value={openingScene}
                    onChange={(e) => {
                      setOpeningScene(e.target.value);
                      setIsCampaignDirty(true);
                    }}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs leading-relaxed text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                {/* Collapsible Advanced Memory & GM Rules */}
                <div className="border-t border-zinc-800/80 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedStory((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
                  >
                    {showAdvancedStory ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    Advanced Lorebook &amp; GM Rules
                  </button>

                  {showAdvancedStory && (
                    <div className="mt-3 space-y-3">
                      <div>
                        <label className="mb-1 block text-xs text-zinc-400">
                          Starting Story Memory (Lorebook Bullets)
                        </label>
                        <textarea
                          value={memoryNotes}
                          onChange={(e) => setMemoryNotes(e.target.value)}
                          rows={3}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-zinc-400">
                          GM System Instructions
                        </label>
                        <textarea
                          value={gmInstructions}
                          onChange={(e) => setGmInstructions(e.target.value)}
                          rows={4}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* RIGHT COLUMN: Sticky Session Setup & Launch Card */}
            <aside className="space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/55 p-4 lg:sticky lg:top-6 lg:col-span-5">
              {/* 1. Game Mode & Pacing */}
              <div className="space-y-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  1. Mode &amp; Pacing
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGameMode('round_robin')}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      gameMode === 'round_robin'
                        ? 'border-amber-500/70 bg-amber-500/12'
                        : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                      <Swords className="h-3.5 w-3.5 text-amber-400" />
                      Round-Robin
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-zinc-400">
                      Turn queue + timer + auto 2d6 checks.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGameMode('freeform')}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      gameMode === 'freeform'
                        ? 'border-sky-500/70 bg-sky-500/12'
                        : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                      <MessageSquare className="h-3.5 w-3.5 text-sky-400" />
                      Freeform
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-zinc-400">
                      Open chat flow with flexible GM triggers.
                    </p>
                  </button>
                </div>

                {gameMode === 'round_robin' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">Turn Timer</label>
                      <select
                        value={turnTimerSec}
                        onChange={(e) => setTurnTimerSec(Number(e.target.value))}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                      >
                        <option value={0}>Timer Off</option>
                        <option value={60}>60 seconds</option>
                        <option value={90}>90 seconds</option>
                        <option value={120}>120 seconds</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">Turn Char Cap</label>
                      <select
                        value={maxTurnChars}
                        onChange={(e) => setMaxTurnChars(Number(e.target.value))}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                      >
                        <option value={250}>250 chars</option>
                        <option value={350}>350 chars</option>
                        <option value={600}>600 chars</option>
                        <option value={0}>Unlimited</option>
                      </select>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">GM Trigger</label>
                    <select
                      value={triggerMode}
                      onChange={(e) => setTriggerMode(e.target.value as GmTriggerMode)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                    >
                      <option value="all_acted">Auto after all online players act</option>
                      <option value="manual">Manual only (Ask GM button / /gm)</option>
                      <option value="every_turn">Auto after every player turn</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">
                    Dice System (Interactive Physics Throw)
                  </label>
                  <select
                    value={dicePreset}
                    onChange={(e) => setDicePreset(e.target.value as DicePresetId)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-amber-200 focus:border-amber-500 focus:outline-none"
                  >
                    {Object.values(DICE_PRESETS).map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 2. AI Engine */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    <Cpu className="h-3.5 w-3.5 text-amber-400" />
                    2. AI Engine
                  </h2>
                  <button
                    type="button"
                    onClick={onOpenLlmSettings}
                    className="text-[11px] font-medium text-amber-300 hover:underline"
                  >
                    Configure API / ONNX
                  </button>
                </div>
                <div className="truncate text-xs text-zinc-300">{backendLabel}</div>
                <ModelQuickPicker onOpenBackendSettings={onOpenLlmSettings} />
                {llmSettings.provider === 'horde' && (
                  <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/75 p-2.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
                        <Zap
                          className={`h-3 w-3 ${
                            llmSettings.hordeFastMode ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        />
                        Fast Mode (&lt;7B Models)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateLlmSettings({ hordeFastMode: !llmSettings.hordeFastMode })
                        }
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                          llmSettings.hordeFastMode
                            ? 'border-amber-400/70 bg-amber-500 text-zinc-950'
                            : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                        }`}
                      >
                        {llmSettings.hordeFastMode ? 'ON (Fast)' : 'OFF (7B+ Only)'}
                      </button>
                    </div>
                    {llmSettings.hordeFastMode && (
                      <p className="mt-1.5 flex items-start gap-1 text-[10px] leading-snug text-amber-200/90">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                        <span>
                          Allows small 0.6B–4B workers during queue congestion — faster replies,
                          lower story coherence.
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 3. Room Access & Security */}
              <div className="space-y-2.5 border-t border-zinc-800/80 pt-3.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  3. Room Access
                </h2>
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">Room Code</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={hostRoomId}
                      onChange={(e) => setHostRoomId(e.target.value)}
                      className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setHostRoomId(generateRoomId())}
                      className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-zinc-400 hover:text-zinc-100"
                      title="Roll new room code"
                    >
                      <Dices className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] text-emerald-400">
                    <Lock className="h-3 w-3" />
                    Room Passphrase (AES-GCM E2E)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={hostPassphrase}
                      onChange={(e) => setHostPassphrase(e.target.value)}
                      placeholder="Optional (blank = open room)"
                      className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setHostPassphrase(generatePassphrase())}
                      className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-zinc-400 hover:text-zinc-100"
                      title="Generate random passphrase"
                    >
                      <KeyRound className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Primary Launch CTA */}
              <div className="border-t border-zinc-800/80 pt-3.5">
                <button
                  type="button"
                  onClick={handleHostStart}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-bold text-zinc-950 shadow-sm transition hover:bg-amber-400"
                >
                  <Play className="h-4 w-4" />
                  Launch {gameMode === 'round_robin' ? 'Round-Robin' : 'Freeform'} Room
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* TAB 2: JOIN FRIEND'S ROOM — Clean Focused Card */}
        {tab === 'join' && (
          <section className="mx-auto max-w-xl space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-6">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">Join a Multiplayer Room</h2>
              <p className="mt-1 text-xs text-zinc-400">
                Paste the invite link or room code from your Host. No API key is needed to play
                (or configure your own in <strong>AI &amp; RAG</strong> to help power the party).
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Room Code or Invite Link
              </label>
              <input
                type="text"
                value={joinInput}
                onChange={(e) => handleJoinInputChange(e.target.value)}
                placeholder="e.g., ashen-lantern-4k9p or paste full #room=... URL"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-emerald-400">
                <Lock className="h-3.5 w-3.5" />
                Room Passphrase {joinNeedsPassphrase ? '(Required by Host)' : '(if set by Host)'}
              </label>
              <input
                type="text"
                value={joinPassphrase}
                onChange={(e) => {
                  setJoinPassphrase(e.target.value);
                  if (e.target.value.trim()) setJoinNeedsPassphrase(false);
                }}
                placeholder="Enter the exact passphrase from your Host"
                className={`w-full rounded-xl border bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-zinc-100 focus:outline-none ${
                  joinNeedsPassphrase
                    ? 'border-amber-500 focus:border-amber-400'
                    : 'border-zinc-800 focus:border-emerald-500'
                }`}
              />
              {joinNeedsPassphrase && (
                <p className="mt-1.5 text-xs text-amber-300">
                  This room is encrypted. Ask the Host to click <strong>Copy Invite</strong> (which
                  includes the key) or paste the passphrase shown in the Host&apos;s header.
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={!joinInput.trim() || (joinNeedsPassphrase && !joinPassphrase.trim())}
              onClick={handleJoin}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-3 text-sm font-bold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Users className="h-4 w-4" />
              Connect &amp; Join Adventure
            </button>
          </section>
        )}

        {/* TAB 3: SAVED CAMPAIGNS — Full-Width Organized Grid */}
        {tab === 'saved' && (
          <section className="space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/45 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Local Saved Campaigns ({sortedRooms.length})
                </h2>
                <p className="text-xs text-zinc-500">
                  Browser localStorage used: {storageKb} KB / ~5120 KB
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200"
              >
                <Upload className="h-3.5 w-3.5" />
                Import Campaign JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => void handleImportFile(e.target.files?.[0])}
              />
            </div>

            {importError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-2.5 text-xs text-rose-300">
                {importError}
              </div>
            )}

            {sortedRooms.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 py-12 text-center text-sm text-zinc-500">
                No saved campaigns yet. Launch a new adventure or import a JSON backup.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {sortedRooms.map((room) => (
                  <div
                    key={room.roomId}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-zinc-100">
                            {room.world.title}
                          </span>
                          <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] uppercase text-zinc-400">
                            {room.world.gameMode === 'freeform' ? 'Freeform' : 'Round-Robin'}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-zinc-500">
                          {room.roomId} · {room.entries.length} entries
                        </div>
                        {room.world.location && (
                          <div className="mt-1 truncate text-xs text-zinc-400">
                            {room.world.location}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          void confirmAction({
                            title: 'Delete Saved Campaign?',
                            message: `Permanently delete "${room.world.title}" (${room.entries.length} story entries) from localStorage? Export a JSON backup first if you want to keep it.`,
                            confirmLabel: 'Delete Campaign',
                            cancelLabel: 'Keep Save',
                            tone: 'danger',
                          }).then((ok) => {
                            if (ok) deleteSavedRoom(room.roomId);
                          });
                        }}
                        className="rounded p-1 text-zinc-500 hover:bg-rose-950/50 hover:text-rose-300"
                        title="Delete save"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={resumePassphrases[room.roomId] ?? ''}
                        onChange={(e) =>
                          setResumePassphrases((prev) => ({
                            ...prev,
                            [room.roomId]: e.target.value,
                          }))
                        }
                        placeholder="Passphrase (optional)"
                        className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          resumeSavedRoom(room.roomId, resumePassphrases[room.roomId] ?? '')
                        }
                        className="rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
                      >
                        Resume
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
