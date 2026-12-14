import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Dices,
  ExternalLink,
  FolderOpen,
  Loader2,
  RefreshCw,
  Settings,
  Sparkles,
  Upload,
  UserCog,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { DEFAULT_GM_INSTRUCTIONS, WORLD_PRESETS, type WorldPreset } from '../data/presets';
import { generateScenarioFromIdea, pickRandomScenarioIdea } from '../services/llm/autoFill';
import {
  buildExternalAiPromptKit,
  mergeWorldSchemaPatch,
  parseAndLintSchemaPaste,
} from '../services/sim/rules';
import { ensureWorldSchema } from '../services/sim/worldSchema';
import {
  deleteCustomPreset,
  loadCustomPresets,
  upsertCustomPreset,
} from '../services/storage/localStore';
import { confirmAction } from '../store/useConfirmStore';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import type { AiJobStatus, DicePresetId, GameMode, GmTriggerMode, WorldSchema } from '../types/rpg';
import { generatePassphrase, generateRoomId } from '../utils/invite';
import { APP_VERSION_LABEL } from '../version';
import { AutoTextarea } from './AutoTextarea';
import { AvatarBadge } from './AvatarBadge';
import { ClankerBuddyLogo } from './ClankerBuddyLogo';
import { JobProgressCard } from './JobProgressCard';
import { HostSetupPanel } from './lobby/HostSetupPanel';
import { JoinRoomPanel } from './lobby/JoinRoomPanel';
import { SavedCampaignsPanel } from './lobby/SavedCampaignsPanel';
import { WorldMoldStudio } from './lobby/WorldMoldStudio';
import type { SettingsTabId } from './SettingsModal';

interface LobbyViewProps {
  initialJoinRoomId?: string;
  initialJoinPassphrase?: string;
  initialRequiresPassphrase?: boolean;
  onOpenSettings: (tab?: SettingsTabId) => void;
  onWorkStateChange?: (hasActiveWork: boolean) => void;
}

type LobbyTab = 'host' | 'join' | 'saved';

export function LobbyView({
  initialJoinRoomId = '',
  initialJoinPassphrase = '',
  initialRequiresPassphrase = false,
  onOpenSettings,
  onWorkStateChange,
}: LobbyViewProps) {
  const activeAccount = useRpgStore(getActiveAccount);
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const savedRoomsCount = useRpgStore((s) => Object.keys(s.savedRooms).length);
  const transportError = useRpgStore((s) => s.transportError);
  const clearTransportError = useRpgStore((s) => s.clearTransportError);
  const signOutLocalAccount = useRpgStore((s) => s.signOutLocalAccount);
  const createRoom = useRpgStore((s) => s.createRoom);
  const pushToast = useRpgStore((s) => s.pushToast);

  const [tab, setTab] = useState<LobbyTab>(initialJoinRoomId ? 'join' : 'host');

  // Host session config
  const [gameMode, setGameMode] = useState<GameMode>('round_robin');
  const [dicePreset, setDicePreset] = useState<DicePresetId>('2d6');
  const [turnTimerSec, setTurnTimerSec] = useState<number>(90);
  const [maxTurnChars, setMaxTurnChars] = useState<number>(350);
  const [triggerMode, setTriggerMode] = useState<GmTriggerMode>('all_acted');
  const [showAdvancedStory, setShowAdvancedStory] = useState(false);

  // AI Scenario Architect & Custom Presets
  const [builderTab, setBuilderTab] = useState<'builtin' | 'external'>('builtin');
  const [kitStartFresh, setKitStartFresh] = useState(true);
  const [externalPasteInput, setExternalPasteInput] = useState('');
  const [externalPasteFeedback, setExternalPasteFeedback] = useState<{
    ok: boolean;
    message: string;
    repairs: string[];
    warnings: string[];
  } | null>(null);
  const [copiedKitBadge, setCopiedKitBadge] = useState(false);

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
  const [worldSchema, setWorldSchema] = useState<WorldSchema>(() =>
    ensureWorldSchema(WORLD_PRESETS[0].world.schema)
  );
  const [hostRoomId, setHostRoomId] = useState(() => generateRoomId());
  const [hostPassphrase, setHostPassphrase] = useState(() => generatePassphrase());

  const scenarioBusy =
    scenarioGenStatus.state === 'queued' || scenarioGenStatus.state === 'generating';

  useEffect(() => {
    onWorkStateChange?.(scenarioBusy || isCampaignDirty);
    return () => onWorkStateChange?.(false);
  }, [scenarioBusy, isCampaignDirty, onWorkStateChange]);

  const handleCancelScenarioGen = () => {
    scenarioAbortRef.current?.abort();
    scenarioAbortRef.current = null;
    setScenarioGenStatus({ state: 'idle' });
  };

  const applyPreset = async (presetId: string, skipConfirm = false) => {
    const preset = allPresets.find((p) => p.id === presetId);
    if (!preset) return;
    if (!skipConfirm && preset.id !== selectedPresetId && (isCampaignDirty || scenarioBusy)) {
      const ok = await confirmAction({
        title: scenarioBusy
          ? 'Cancel Generation & Switch Preset?'
          : 'Overwrite Edited Campaign Details?',
        message: scenarioBusy
          ? 'The AI Scenario Builder is still generating. Switching presets now will cancel it and replace all campaign fields below.'
          : 'You have unsaved manual edits in Campaign Details. Switching to another preset will overwrite them.',
        confirmLabel: 'Switch Preset',
        cancelLabel: 'Keep Current',
        tone: 'warning',
      });
      if (!ok) return;
      if (scenarioBusy) handleCancelScenarioGen();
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
    setWorldSchema(ensureWorldSchema(preset.world.schema));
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

  const handleLaunchExternalAi = async (provider: 'chatgpt' | 'claude' | 'gemini' | 'copy') => {
    const fullPrompt = buildExternalAiPromptKit({
      scope: 'full',
      mode: 'guided',
      startFresh: kitStartFresh,
      seedIdea: scenarioIdea.trim() || undefined,
      worldTitle: title,
      worldSetting: setting,
      existingSchema: worldSchema,
    });
    try {
      await navigator.clipboard.writeText(fullPrompt);
    } catch {
      // ignore clipboard errors in restricted contexts
    }

    if (provider === 'copy') {
      setCopiedKitBadge(true);
      setTimeout(() => setCopiedKitBadge(false), 1800);
      pushToast({
        variant: 'success',
        title: 'Co-Designer prompt copied',
        description: 'Paste it into your preferred AI chat, then paste the final JSON back below.',
      });
      return;
    }

    const compactPrompt = buildExternalAiPromptKit({
      scope: 'full',
      mode: 'guided',
      startFresh: kitStartFresh,
      seedIdea: scenarioIdea.trim() || undefined,
      urlCompact: true,
      worldTitle: title,
      worldSetting: setting,
      existingSchema: worldSchema,
    });

    if (provider === 'chatgpt') {
      const url = `https://chatgpt.com/?q=${encodeURIComponent(compactPrompt)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
      pushToast({
        variant: 'info',
        title: 'Opened ChatGPT with pre-filled prompt',
        description: 'Full prompt was also copied to clipboard (Ctrl+V if needed).',
      });
    } else if (provider === 'claude') {
      const url = `https://claude.ai/new?q=${encodeURIComponent(compactPrompt)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
      pushToast({
        variant: 'info',
        title: 'Opened Claude with pre-filled prompt',
        description: 'Full prompt was also copied to clipboard (Ctrl+V if needed).',
      });
    } else {
      window.open('https://gemini.google.com/app', '_blank', 'noopener,noreferrer');
      pushToast({
        variant: 'success',
        title: 'Prompt copied for Gemini!',
        description: 'Press Ctrl+V (or Paste) into Gemini — it will interview you first.',
      });
    }
  };

  const handleImportExternalRecipe = (mode: 'merge' | 'replace') => {
    const res = parseAndLintSchemaPaste(externalPasteInput, worldSchema);
    if (!res.ok) {
      setExternalPasteFeedback({
        ok: false,
        message: res.error || 'Import failed.',
        repairs: res.repairs,
        warnings: res.warnings,
      });
      return;
    }
    const nextSchema = mergeWorldSchemaPatch(worldSchema, res.schemaPatch, mode);
    setWorldSchema(ensureWorldSchema(nextSchema));
    if (res.worldTextPatch) {
      if (res.worldTextPatch.title) setTitle(res.worldTextPatch.title);
      if (res.worldTextPatch.location) setLocation(res.worldTextPatch.location);
      if (res.worldTextPatch.sceneThreat) setSceneThreat(res.worldTextPatch.sceneThreat);
      if (res.worldTextPatch.setting) setSetting(res.worldTextPatch.setting);
      if (res.worldTextPatch.openingScene) setOpeningScene(res.worldTextPatch.openingScene);
      if (res.worldTextPatch.memoryNotes) setMemoryNotes(res.worldTextPatch.memoryNotes);
    }
    setIsCampaignDirty(true);
    setExternalPasteFeedback({
      ok: true,
      message:
        mode === 'replace'
          ? 'Replaced entire World Mold from pasted AI recipe!'
          : 'Merged pasted AI recipe into current World Mold!',
      repairs: res.repairs,
      warnings: res.warnings,
    });
    setExternalPasteInput('');
  };

  const handleSurpriseIdea = () => {
    if (scenarioBusy) return;
    const seed = pickRandomScenarioIdea(scenarioIdea);
    setScenarioIdea(seed);
    setScenarioGenCount(0);
    setScenarioGenStatus({ state: 'idle' });
    window.setTimeout(() => ideaInputRef.current?.focus(), 0);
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
    const effectiveIdea =
      (overrideIdea ?? scenarioIdea).trim() || pickRandomScenarioIdea(scenarioIdea);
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
          ruleset: generated.ruleset,
          schema: ensureWorldSchema(generated.schema),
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
      setWorldSchema(ensureWorldSchema(newPreset.world.schema));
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

  const handleSaveMoldAsPreset = () => {
    const cleanTitle = title.trim() || 'Custom World Mold';
    const slug =
      cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32) || 'mold';
    const existingCustom = customPresets.find((p) => p.id === selectedPresetId);
    const preset: WorldPreset = {
      id: existingCustom ? existingCustom.id : `custom-${slug}-${Date.now().toString(36)}`,
      label: cleanTitle,
      tagline: sceneThreat.trim() || setting.trim().slice(0, 80) || 'Custom World Mold',
      isCustom: true,
      idea: scenarioIdea.trim() || undefined,
      createdAt: existingCustom?.createdAt ?? Date.now(),
      world: {
        title: cleanTitle,
        location: location.trim() || 'Starting Area',
        sceneThreat: sceneThreat.trim() || 'Open exploration',
        setting: setting.trim(),
        openingScene: openingScene.trim(),
        gmInstructions: gmInstructions.trim() || DEFAULT_GM_INSTRUCTIONS,
        memoryNotes: memoryNotes.trim(),
        schema: ensureWorldSchema(worldSchema),
      },
      openingChoices: aiOpeningChoices ?? {
        concrete: [
          'Inspect the immediate surroundings for hidden routes, clues, and supplies',
          'Approach the nearest person or landmark to size up the situation',
        ],
        openEndedHint: 'Or describe any custom action, dialogue, or crafting attempt',
      },
    };
    const updated = upsertCustomPreset(preset);
    setCustomPresets(updated);
    setSelectedPresetId(preset.id);
    setIsCampaignDirty(false);
    pushToast({
      variant: 'success',
      title: `Saved "${cleanTitle}" Mold Preset`,
      description: 'Saved with all custom meters, rules, UI icons, weather & geography.',
    });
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
        ...(preset?.world.ruleset ? { ruleset: preset.world.ruleset } : {}),
        schema: ensureWorldSchema(worldSchema),
        gameMode,
        dicePreset,
        triggerMode,
        turnTimerSec,
        maxTurnChars,
        roomLocked: false,
      },
    });
  };

  return (
    <div className="min-h-full px-4 py-6 text-zinc-100">
      <div className="mx-auto max-w-6xl space-y-5">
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
                onClick={() => onOpenSettings('appearance')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs font-medium text-zinc-200 backdrop-blur-sm transition hover:border-amber-500/45 hover:text-amber-200"
                title="Open Settings (Appearance, Backdrop, Audio, Text LLM, Image Gen, RAG & Sharing)"
              >
                <Settings className="h-3.5 w-3.5 text-amber-400" />
                Settings
              </button>
              <div className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-1.5">
                <AvatarBadge
                  name={activeAccount.handle}
                  color={activeAccount.color}
                  avatarDataUrl={activeAccount.avatarDataUrl}
                  size="sm"
                />
                <div className="min-w-0 text-xs leading-tight">
                  <div className="font-mono font-semibold text-zinc-100">
                    @{activeAccount.handle}
                  </div>
                  <div className="text-[10px] text-zinc-400">Player Account</div>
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
              {savedRoomsCount}
            </span>
          </button>
        </nav>

        {tab === 'host' && (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            {/* Left Column: AI Scenario Builder + Campaign Blueprint */}
            <div className="space-y-4 lg:col-span-7">
              <section className="space-y-3 rounded-2xl border border-amber-500/35 bg-gradient-to-br from-amber-950/30 via-zinc-900/80 to-zinc-950 p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold text-amber-200">
                      <Wand2 className="h-4 w-4 text-amber-400" />
                      AI Scenario Builder
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {builderTab === 'builtin'
                        ? 'Describe any premise in one line and let your built-in AI generate the full world, modules, cast & opening.'
                        : 'Co-design a full world interactively in ChatGPT, Claude, or Gemini — then paste the final JSON back here.'}
                    </p>
                  </div>
                  <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950/90 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setBuilderTab('builtin')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                        builderTab === 'builtin'
                          ? 'bg-amber-500 text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Wand2 className="h-3 w-3" />
                      Built-in AI
                    </button>
                    <button
                      type="button"
                      onClick={() => setBuilderTab('external')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                        builderTab === 'external'
                          ? 'bg-violet-500 text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Sparkles className="h-3 w-3" />
                      3rd-Party AI
                    </button>
                  </div>
                </div>

                {builderTab === 'builtin' ? (
                  <>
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
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={scenarioBusy}
                          onClick={handleSurpriseIdea}
                          className="inline-flex h-[42px] items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 transition hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-40"
                          title="Fill the box with a random scenario idea so you can tweak it before clicking Auto-Fill"
                        >
                          <Dices className="h-3.5 w-3.5 text-amber-400" />
                          Surprise Me
                        </button>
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
                    </div>

                    <JobProgressCard
                      status={scenarioGenStatus}
                      titlePrefix="AI Scenario Builder"
                      onCancel={handleCancelScenarioGen}
                      onRetry={() => void handleAutoFillScenario()}
                      compact
                    />
                  </>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setKitStartFresh(true)}
                          className={`rounded-md px-2.5 py-1 font-semibold transition ${
                            kitStartFresh
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          New World From Scratch
                        </button>
                        <button
                          type="button"
                          onClick={() => setKitStartFresh(false)}
                          className={`rounded-md px-2.5 py-1 font-semibold transition ${
                            !kitStartFresh
                              ? 'bg-violet-500/20 text-violet-200'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Refine Current World
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleLaunchExternalAi('chatgpt')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                        title="Auto-fills ChatGPT's input box via ?q= and copies the full prompt as backup"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        ChatGPT
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleLaunchExternalAi('claude')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                        title="Auto-fills Claude's input box via ?q= and copies the full prompt as backup"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Claude
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleLaunchExternalAi('gemini')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/45 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
                        title="Copies the full Co-Designer prompt and opens Gemini — just press Ctrl+V"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Gemini (Copy + Open)
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleLaunchExternalAi('copy')}
                        className="ml-auto inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:border-amber-400 hover:text-zinc-100"
                      >
                        {copiedKitBadge ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        {copiedKitBadge ? 'Copied!' : 'Copy Full Prompt'}
                      </button>
                    </div>

                    <textarea
                      rows={4}
                      value={externalPasteInput}
                      onChange={(e) => setExternalPasteInput(e.target.value)}
                      placeholder="Paste the final JSON block (or RULE: lines) from ChatGPT, Claude, or Gemini here..."
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!externalPasteInput.trim()}
                        onClick={() => handleImportExternalRecipe('replace')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-violet-400 disabled:opacity-40"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Apply New World
                      </button>
                      <button
                        type="button"
                        disabled={!externalPasteInput.trim()}
                        onClick={() => handleImportExternalRecipe('merge')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                      >
                        Merge Into Current Mold
                      </button>
                    </div>

                    {externalPasteFeedback && (
                      <div
                        className={`space-y-1 rounded-lg border p-2.5 text-[11px] ${
                          externalPasteFeedback.ok
                            ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                            : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                        }`}
                      >
                        <div className="font-semibold">{externalPasteFeedback.message}</div>
                        {externalPasteFeedback.repairs.map((r, i) => (
                          <div key={`ext-rep-${i}`} className="text-[10px] text-amber-200">
                            Auto-repair: {r}
                          </div>
                        ))}
                        {externalPasteFeedback.warnings.map((w, i) => (
                          <div key={`ext-warn-${i}`} className="text-[10px] text-zinc-300">
                            Note: {w}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>

              <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-zinc-800/80 bg-zinc-900/60 px-3.5 py-2.5">
                <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Quick Presets:
                </span>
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

              <WorldMoldStudio
                schema={worldSchema}
                worldTitle={title}
                worldSetting={setting}
                storyTabContent={
                  <>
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
                              onChange={(e) => {
                                setMemoryNotes(e.target.value);
                                setIsCampaignDirty(true);
                              }}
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
                              onChange={(e) => {
                                setGmInstructions(e.target.value);
                                setIsCampaignDirty(true);
                              }}
                              rows={4}
                              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                }
                onChange={(next) => {
                  setWorldSchema(next);
                  setIsCampaignDirty(true);
                }}
                onApplyWorldTextPatch={(patch) => {
                  if (patch.title) setTitle(patch.title);
                  if (patch.location) setLocation(patch.location);
                  if (patch.sceneThreat) setSceneThreat(patch.sceneThreat);
                  if (patch.setting) setSetting(patch.setting);
                  if (patch.openingScene) setOpeningScene(patch.openingScene);
                  if (patch.memoryNotes) setMemoryNotes(patch.memoryNotes);
                  setIsCampaignDirty(true);
                }}
                onSaveAsCustomPreset={handleSaveMoldAsPreset}
              />
            </div>

            <HostSetupPanel
              gameMode={gameMode}
              onGameModeChange={setGameMode}
              dicePreset={dicePreset}
              onDicePresetChange={setDicePreset}
              turnTimerSec={turnTimerSec}
              onTurnTimerSecChange={setTurnTimerSec}
              maxTurnChars={maxTurnChars}
              onMaxTurnCharsChange={setMaxTurnChars}
              triggerMode={triggerMode}
              onTriggerModeChange={setTriggerMode}
              hostRoomId={hostRoomId}
              onHostRoomIdChange={setHostRoomId}
              hostPassphrase={hostPassphrase}
              onHostPassphraseChange={setHostPassphrase}
              onOpenLlmSettings={() => onOpenSettings('text')}
              onLaunch={handleHostStart}
            />
          </div>
        )}

        {tab === 'join' && (
          <JoinRoomPanel
            initialJoinRoomId={initialJoinRoomId}
            initialJoinPassphrase={initialJoinPassphrase}
            initialRequiresPassphrase={initialRequiresPassphrase}
          />
        )}

        {tab === 'saved' && <SavedCampaignsPanel />}

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/60 pt-3 text-[11px] text-zinc-500">
          <span>ClankerBuddy {APP_VERSION_LABEL} · Serverless P2P AI Tabletop</span>
          <span>Local-first saves · WebRTC E2EE</span>
        </footer>
      </div>
    </div>
  );
}
