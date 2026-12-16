import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  Globe,
  Info,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { DEFAULT_GM_INSTRUCTIONS, WORLD_PRESETS, type WorldPreset } from '../data/presets';
import { playSoundEffect } from '../services/audio/sfx';
import {
  buildExternalAiPromptKit,
  buildScoreUpgradePrompt,
  evaluateScenarioDepth,
  mergeWorldSchemaPatch,
  parseAndLintSchemaPaste,
  type ScenarioDepthReport,
} from '../services/sim/rules';
import { ensureWorldSchema } from '../services/sim/worldSchema';
import {
  deleteCustomPreset,
  loadCustomPresets,
  upsertCustomPreset,
} from '../services/storage/localStore';
import { loadCommunityHubPrivacy } from '../services/storage/scenarioHubCache';
import {
  preparePresetAsRemix,
  tombstonePublishedScenario,
} from '../services/transport/scenarioHub';
import { confirmAction } from '../store/useConfirmStore';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import type { DicePresetId, WorldSchema } from '../types/rpg';
import { generateRoomId } from '../utils/invite';
import { AboutPanel } from './AboutPanel';
import { AutoTextarea } from './AutoTextarea';
import { AvatarBadge } from './AvatarBadge';
import { ClankersRealmLogo, ClankersRealmWordmark } from './ClankersRealmLogo';
import { CommunityScenariosPanel } from './lobby/CommunityScenariosPanel';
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

type LobbyTab = 'game' | 'saved' | 'community' | 'about';
type GameSubTab = 'host' | 'join';

export function LobbyView({
  initialJoinRoomId = '',
  initialJoinPassphrase = '',
  initialRequiresPassphrase = false,
  onOpenSettings,
  onWorkStateChange,
}: LobbyViewProps) {
  const activeAccount = useRpgStore(getActiveAccount);
  const savedRoomsCount = useRpgStore((s) => Object.keys(s.savedRooms).length);
  const transportError = useRpgStore((s) => s.transportError);
  const clearTransportError = useRpgStore((s) => s.clearTransportError);
  const signOutLocalAccount = useRpgStore((s) => s.signOutLocalAccount);
  const createRoom = useRpgStore((s) => s.createRoom);
  const pushToast = useRpgStore((s) => s.pushToast);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);

  const [tab, setTab] = useState<LobbyTab>('game');
  const [gameSubTab, setGameSubTab] = useState<GameSubTab>(initialJoinRoomId ? 'join' : 'host');

  // Host session config
  const [dicePreset, setDicePreset] = useState<DicePresetId>('2d6');
  const [maxTurnChars, setMaxTurnChars] = useState<number>(350);
  const [showAdvancedStory, setShowAdvancedStory] = useState(false);

  // AI Scenario Builder (External AI Co-Designer) & Custom Presets
  const [kitStartFresh, setKitStartFresh] = useState(true);
  const [externalPasteInput, setExternalPasteInput] = useState('');
  const [externalPasteFeedback, setExternalPasteFeedback] = useState<{
    ok: boolean;
    message: string;
    repairs: string[];
    warnings: string[];
    report?: ScenarioDepthReport;
    scoreDelta?: number;
  } | null>(null);
  const [copiedUpgradeBadge, setCopiedUpgradeBadge] = useState(false);
  const [copiedKitBadge, setCopiedKitBadge] = useState(false);

  const [customPresets, setCustomPresets] = useState<WorldPreset[]>(() => loadCustomPresets());
  const [scenarioIdea, setScenarioIdea] = useState('');
  const [aiOpeningChoices, setAiOpeningChoices] = useState<{
    concrete: [string, string];
    openEndedHint: string;
  } | null>(null);

  const allPresets = [...customPresets, ...WORLD_PRESETS];
  const initialPreset = allPresets[0];

  const [selectedPresetId, setSelectedPresetId] = useState(initialPreset.id);
  const [isCampaignDirty, setIsCampaignDirty] = useState(false);
  const [title, setTitle] = useState(initialPreset.world.title);
  const [location, setLocation] = useState(initialPreset.world.location);
  const [sceneThreat, setSceneThreat] = useState(initialPreset.world.sceneThreat);
  const [setting, setSetting] = useState(initialPreset.world.setting);
  const [openingScene, setOpeningScene] = useState(initialPreset.world.openingScene);
  const [memoryNotes, setMemoryNotes] = useState(initialPreset.world.memoryNotes);
  const [gmInstructions, setGmInstructions] = useState(initialPreset.world.gmInstructions);
  const [worldSchema, setWorldSchema] = useState<WorldSchema>(() =>
    ensureWorldSchema(initialPreset.world.schema)
  );
  const [hostRoomId, setHostRoomId] = useState(() => generateRoomId(initialPreset.world.title));
  const [hostPassphrase, setHostPassphrase] = useState('');
  const [publicListing, setPublicListing] = useState(true);

  useEffect(() => {
    setHostRoomId(generateRoomId(title));
  }, [title]);

  useEffect(() => {
    onWorkStateChange?.(isCampaignDirty);
    return () => onWorkStateChange?.(false);
  }, [isCampaignDirty, onWorkStateChange]);

  const applyPresetObject = async (preset: WorldPreset, skipConfirm = false) => {
    if (!skipConfirm && preset.id !== selectedPresetId && isCampaignDirty) {
      const ok = await confirmAction({
        title: 'Overwrite Edited Campaign Details?',
        message:
          'You have unsaved manual edits in Campaign Details. Switching to another preset will overwrite them.',
        confirmLabel: 'Switch Preset',
        cancelLabel: 'Keep Current',
        tone: 'warning',
      });
      if (!ok) return;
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
    setExternalPasteFeedback(null);
    setKitStartFresh(preset.id === WORLD_PRESETS[0]?.id);
    if (!skipConfirm) {
      playSoundEffect('ui_tab', soundEnabled);
    }
  };

  const applyPreset = async (presetId: string, skipConfirm = false) => {
    const preset = allPresets.find((p) => p.id === presetId);
    if (!preset) return;
    await applyPresetObject(preset, skipConfirm);
  };

  const hasActiveWorld = Boolean(
    (selectedPresetId && selectedPresetId !== WORLD_PRESETS[0]?.id) ||
      worldSchema.meters.length > 0 ||
      worldSchema.rules.length > 0 ||
      (worldSchema.inhabitants?.length ?? 0) > 0 ||
      (worldSchema.goals?.length ?? 0) > 0 ||
      (title.trim().length > 0 &&
        title.trim() !== 'Untitled World' &&
        title.trim() !== WORLD_PRESETS[0]?.world.title)
  );

  const handleResetWorldMold = async () => {
    const ok = await confirmAction({
      title: 'Reset Current World Mold?',
      message:
        'This will clear your current world, modules, rules, NPCs, goals, and map settings back to a Blank World Mold so you can apply a brand-new scenario.\n\nSaved presets in Quick Presets will NOT be deleted.',
      confirmLabel: 'Reset World',
      cancelLabel: 'Keep Current',
      tone: 'danger',
    });
    if (!ok) return;
    setExternalPasteInput('');
    setExternalPasteFeedback(null);
    setScenarioIdea('');
    await applyPreset(WORLD_PRESETS[0].id, true);
    setKitStartFresh(true);
    pushToast({
      variant: 'info',
      title: 'World Mold reset',
      description: 'Ready to design or paste a brand-new world.',
      durationMs: 3200,
    });
  };

  const handleCopyUpdateWithAi = async () => {
    playSoundEffect('ui_click', soundEnabled);
    setKitStartFresh(false);
    const payload = {
      title,
      location,
      sceneThreat,
      setting,
      openingScene,
      memoryNotes,
      schema: worldSchema,
    };
    const updatePrompt = [
      buildExternalAiPromptKit({
        scope: 'full',
        mode: 'guided',
        startFresh: false,
        seedIdea: scenarioIdea.trim() || undefined,
        worldTitle: title,
        worldSetting: setting,
        existingSchema: worldSchema,
      }),
      '',
      '### CURRENT WORLD PAYLOAD (Modify or expand this exact scenario)',
      'First ask me 2–3 quick guided questions about what I want to change or add, then return a clean **additive** fenced ```json``` patch (`{ "schema": { ... } }` or updated text fields) I can **Merge** straight into ClankersRealm without losing existing modules, NPCs, or rules:',
      '```json',
      JSON.stringify(payload, null, 2),
      '```',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(updatePrompt);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
    setCopiedKitBadge(true);
    setTimeout(() => setCopiedKitBadge(false), 2000);
    pushToast({
      variant: 'success',
      title: 'Update Prompt + World Payload Copied!',
      description: `Paste into ChatGPT, Claude, or Gemini to modify "${title || 'this world'}" with guided suggestions.`,
      durationMs: 4200,
    });
  };

  const handleSwitchLobbyTab = async (nextTab: LobbyTab) => {
    if (nextTab === tab) return;
    playSoundEffect('ui_tab', soundEnabled);
    setTab(nextTab);
  };

  const handleSwitchProfile = async () => {
    if (isCampaignDirty) {
      const ok = await confirmAction({
        title: 'Switch Local Player Profile?',
        message:
          'You have unsaved manual edits in Campaign Details. Switching profiles will discard those draft edits.',
        confirmLabel: 'Switch Profile',
        cancelLabel: 'Stay Here',
        tone: 'warning',
      });
      if (!ok) return;
    }
    signOutLocalAccount();
  };

  const handleLaunchExternalAi = async (provider: 'chatgpt' | 'claude' | 'gemini' | 'copy') => {
    playSoundEffect('ui_click', soundEnabled);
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

    if (provider === 'chatgpt') {
      window.open('https://chatgpt.com/', '_blank', 'noopener,noreferrer');
      pushToast({
        variant: 'success',
        title: 'Full detailed prompt copied for ChatGPT!',
        description: 'Press Ctrl+V (or Paste) in ChatGPT — full schema, rules & Goals API included with zero URL truncation.',
      });
    } else if (provider === 'claude') {
      window.open('https://claude.ai/new', '_blank', 'noopener,noreferrer');
      pushToast({
        variant: 'success',
        title: 'Full detailed prompt copied for Claude!',
        description: 'Press Ctrl+V (or Paste) in Claude — full schema, rules & Goals API included with zero URL truncation.',
      });
    } else {
      window.open('https://gemini.google.com/app', '_blank', 'noopener,noreferrer');
      pushToast({
        variant: 'success',
        title: 'Full detailed prompt copied for Gemini!',
        description: 'Press Ctrl+V (or Paste) in Gemini — full schema, rules & Goals API included.',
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
    const beforeReport =
      mode === 'merge'
        ? evaluateScenarioDepth(worldSchema, { title, setting, openingScene, location })
        : null;
    const nextSchema = ensureWorldSchema(mergeWorldSchemaPatch(worldSchema, res.schemaPatch, mode));
    setWorldSchema(nextSchema);
    const nextTitle = res.worldTextPatch?.title || (mode === 'replace' ? 'Untitled World' : title);
    const nextLocation = res.worldTextPatch?.location || (mode === 'replace' ? 'Starting Area' : location);
    const nextThreat = res.worldTextPatch?.sceneThreat || (mode === 'replace' ? '' : sceneThreat);
    const nextSetting = res.worldTextPatch?.setting || (mode === 'replace' ? '' : setting);
    const nextOpening = res.worldTextPatch?.openingScene || (mode === 'replace' ? '' : openingScene);
    const nextMemory =
      res.worldTextPatch?.memoryNotes !== undefined
        ? res.worldTextPatch.memoryNotes
        : mode === 'replace'
          ? [
              nextThreat ? `- Immediate Stakes: ${nextThreat.slice(0, 160)}` : '',
              nextSchema.geography.regionAnchor
                ? `- Region: ${nextSchema.geography.regionAnchor.slice(0, 140)}`
                : '',
            ]
              .filter(Boolean)
              .join('\n')
          : memoryNotes;

    if (mode === 'replace') {
      // Treat a newly applied world as an unsaved draft so saving never overwrites a prior custom preset
      setSelectedPresetId('');
      setTitle(nextTitle);
      setLocation(nextLocation);
      setSceneThreat(nextThreat);
      setSetting(nextSetting);
      setOpeningScene(nextOpening);
      setMemoryNotes(nextMemory);
    } else if (res.worldTextPatch) {
      if (res.worldTextPatch.title) setTitle(res.worldTextPatch.title);
      if (res.worldTextPatch.location) setLocation(res.worldTextPatch.location);
      if (res.worldTextPatch.sceneThreat) setSceneThreat(res.worldTextPatch.sceneThreat);
      if (res.worldTextPatch.setting) setSetting(res.worldTextPatch.setting);
      if (res.worldTextPatch.openingScene) setOpeningScene(res.worldTextPatch.openingScene);
      if (res.worldTextPatch.memoryNotes) setMemoryNotes(res.worldTextPatch.memoryNotes);
    }
    const afterReport = evaluateScenarioDepth(
      nextSchema,
      {
        title: nextTitle,
        location: nextLocation,
        setting: nextSetting,
        openingScene: nextOpening,
      },
      { warnings: res.warnings, repairs: res.repairs }
    );
    setIsCampaignDirty(true);
    setExternalPasteFeedback({
      ok: true,
      message:
        mode === 'replace'
          ? 'Replaced entire World Mold from pasted AI recipe!'
          : 'Merged pasted AI recipe into current World Mold!',
      repairs: res.repairs,
      warnings: res.warnings,
      report: afterReport,
      scoreDelta: beforeReport ? afterReport.total - beforeReport.total : undefined,
    });
    setExternalPasteInput('');
    playSoundEffect('ui_confirm', soundEnabled);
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
    if (target && (target.sharing ?? 'public') === 'public') {
      void tombstonePublishedScenario(target.scenarioId || target.id);
    }
    if (selectedPresetId === presetId) {
      void applyPreset(WORLD_PRESETS[0].id, true);
    }
  };

  const selectedCustomPreset = customPresets.find((p) => p.id === selectedPresetId) ?? null;

  const handleSaveMoldAsPreset = (forceNew = false) => {
    const cleanTitle = title.trim() || 'Custom World Mold';
    const slug =
      cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32) || 'mold';
    const shouldUpdateExisting =
      !forceNew &&
      Boolean(selectedCustomPreset) &&
      selectedCustomPreset!.label.trim().toLowerCase() === cleanTitle.toLowerCase();
    const hubPrivacy = loadCommunityHubPrivacy();
    const defaultSharing = hubPrivacy.defaultSharing;
    const basePreset: WorldPreset = {
      id: shouldUpdateExisting
        ? selectedCustomPreset!.id
        : `custom-${slug}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      label: cleanTitle,
      tagline: sceneThreat.trim() || setting.trim().slice(0, 80) || 'Custom World Mold',
      isCustom: true,
      idea: scenarioIdea.trim() || undefined,
      createdAt: shouldUpdateExisting ? selectedCustomPreset!.createdAt : Date.now(),
      sharing: shouldUpdateExisting
        ? (selectedCustomPreset!.sharing ?? defaultSharing)
        : defaultSharing,
      scenarioId: shouldUpdateExisting
        ? (selectedCustomPreset!.scenarioId ?? selectedCustomPreset!.id)
        : undefined,
      version: shouldUpdateExisting ? (selectedCustomPreset!.version ?? 1) + 1 : 1,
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
    const preset: WorldPreset =
      !shouldUpdateExisting && selectedCustomPreset?.authorPubkey
        ? preparePresetAsRemix(
            basePreset,
            {
              scenarioId: selectedCustomPreset.scenarioId || selectedCustomPreset.id,
              title: selectedCustomPreset.world.title,
              authorHandle: selectedCustomPreset.authorHandle || 'Creator',
            },
            defaultSharing
          )
        : basePreset;
    const updated = upsertCustomPreset(preset);
    setCustomPresets(updated);
    setSelectedPresetId(preset.id);
    setIsCampaignDirty(false);
    playSoundEffect('ui_confirm', soundEnabled);
    pushToast({
      variant: 'success',
      title: shouldUpdateExisting
        ? `Updated "${cleanTitle}" Preset`
        : `Saved New "${cleanTitle}" Preset`,
      description: 'Saved with all custom meters, rules, cast, icons, weather & geography.',
    });
  };

  const handleHostStart = () => {
    playSoundEffect('ui_confirm', soundEnabled);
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
        gameMode: 'adventure',
        dicePreset,
        triggerMode: 'every_turn',
        turnTimerSec: 0,
        maxTurnChars,
        roomLocked: false,
        publicListing,
      },
    });
  };

  return (
    <div className="min-h-full px-4 py-6 text-zinc-100">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="flex items-center gap-3.5">
            <ClankersRealmLogo size={58} />
            <ClankersRealmWordmark size="header" />
          </div>

          {activeAccount && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  playSoundEffect('ui_click', soundEnabled);
                  onOpenSettings('appearance');
                }}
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
            onClick={() => void handleSwitchLobbyTab('game')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              tab === 'game'
                ? 'bg-amber-500 text-zinc-950 shadow-xs'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Gamepad2 className="h-4 w-4" />
            Game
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
            Resume Campaigns
            <span
              className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                tab === 'saved' ? 'bg-zinc-900/15 text-zinc-900' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              {savedRoomsCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void handleSwitchLobbyTab('community')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              tab === 'community'
                ? 'bg-emerald-500 text-zinc-950 shadow-xs'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Globe className="h-4 w-4" />
            Community Scenarios
          </button>
          <button
            type="button"
            onClick={() => void handleSwitchLobbyTab('about')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              tab === 'about'
                ? 'bg-sky-500 text-zinc-950 shadow-xs'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Info className="h-4 w-4" />
            About
          </button>
        </nav>

        {tab === 'game' && (
          <div className="space-y-4">
            <div className="inline-flex items-center gap-1 rounded-xl border border-zinc-800/80 bg-zinc-950/75 p-1">
              <button
                type="button"
                onClick={() => {
                  if (gameSubTab !== 'host') {
                    playSoundEffect('ui_tab', soundEnabled);
                    setGameSubTab('host');
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  gameSubTab === 'host'
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                    : 'text-zinc-400 hover:text-zinc-100 border border-transparent'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Host Adventure
              </button>
              <button
                type="button"
                onClick={() => {
                  if (gameSubTab !== 'join') {
                    playSoundEffect('ui_tab', soundEnabled);
                    setGameSubTab('join');
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  gameSubTab === 'join'
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                    : 'text-zinc-400 hover:text-zinc-100 border border-transparent'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Join Room
              </button>
            </div>

            {gameSubTab === 'host' && (
              <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            {/* Left Column: AI Scenario Builder + Campaign Blueprint */}
            <div className="space-y-4 lg:col-span-7">
              <section className="space-y-3 rounded-2xl border border-amber-500/35 bg-gradient-to-br from-amber-950/30 via-zinc-900/80 to-zinc-950 p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold text-amber-200">
                      <Sparkles className="h-4 w-4 text-amber-400" />
                      AI Scenario Builder
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Co-design a complete world interactively in ChatGPT, Claude, or Gemini — then
                      paste the final JSON back here.
                    </p>
                  </div>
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

                <input
                  type="text"
                  value={scenarioIdea}
                  onChange={(e) => setScenarioIdea(e.target.value)}
                  placeholder={
                    kitStartFresh
                      ? 'Optional premise seed (e.g., 1993 Muldraugh zombie outbreak, cozy coastal life-sim)...'
                      : 'Optional refinement focus (e.g., add a romanceable medic NPC, harsher winter bills)...'
                  }
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleLaunchExternalAi('chatgpt')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                    title="Copies the full detailed Co-Designer prompt (including Goals & Rules API) and opens ChatGPT"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    ChatGPT (Copy + Open)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLaunchExternalAi('claude')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                    title="Copies the full detailed Co-Designer prompt (including Goals & Rules API) and opens Claude"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Claude (Copy + Open)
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
                </div>

                <textarea
                  rows={4}
                  value={externalPasteInput}
                  onChange={(e) => setExternalPasteInput(e.target.value)}
                  placeholder={
                    hasActiveWorld
                      ? 'Paste an additive JSON patch (or RULE: lines) from ChatGPT, Claude, or Gemini to merge into this world...'
                      : 'Paste the final JSON block (or RULE: lines) from ChatGPT, Claude, or Gemini here...'
                  }
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-2">
                  {!hasActiveWorld ? (
                    <button
                      type="button"
                      disabled={!externalPasteInput.trim()}
                      onClick={() => handleImportExternalRecipe('replace')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-violet-400 disabled:opacity-40"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Apply New World
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!externalPasteInput.trim()}
                        onClick={() => handleImportExternalRecipe('merge')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Merge Into Current World
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyUpdateWithAi()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/45 bg-violet-500/15 px-3 py-1.5 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25"
                        title="Copies a guided update prompt with this world's full JSON payload so ChatGPT, Claude, or Gemini can modify it cleanly"
                      >
                        {copiedKitBadge ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedKitBadge ? 'Update Prompt Copied!' : 'Update With AI'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleResetWorldMold()}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
                        title="Clear the current World Mold back to blank so you can apply a brand-new scenario"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Reset World
                      </button>
                    </>
                  )}
                </div>

                {externalPasteFeedback && (
                  <div
                    className={`space-y-2 rounded-lg border p-2.5 text-[11px] ${
                      externalPasteFeedback.ok
                        ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                        : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{externalPasteFeedback.message}</span>
                      {externalPasteFeedback.report && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-amber-100">
                          Depth Score: {externalPasteFeedback.report.total}/100 · Rank{' '}
                          {externalPasteFeedback.report.grade}
                          {typeof externalPasteFeedback.scoreDelta === 'number' &&
                            externalPasteFeedback.scoreDelta !== 0 && (
                              <span
                                className={
                                  externalPasteFeedback.scoreDelta > 0
                                    ? 'text-emerald-300'
                                    : 'text-rose-300'
                                }
                              >
                                ({externalPasteFeedback.scoreDelta > 0 ? '+' : ''}
                                {externalPasteFeedback.scoreDelta})
                              </span>
                            )}
                        </span>
                      )}
                    </div>

                    {externalPasteFeedback.report && (
                      <div className="space-y-1.5 rounded-lg border border-zinc-800/80 bg-zinc-950/75 p-2">
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                          {externalPasteFeedback.report.pillars.map((p) => {
                            const pct = Math.round((p.score / Math.max(1, p.max)) * 100);
                            const barColor =
                              p.status === 'rich'
                                ? 'bg-emerald-400'
                                : p.status === 'partial'
                                  ? 'bg-amber-400'
                                  : 'bg-rose-400';
                            return (
                              <div key={`paste-p-${p.id}`} className="space-y-0.5">
                                <div className="flex items-center justify-between text-[10px]">
                                  <span className="truncate text-zinc-300">{p.label}</span>
                                  <span className="font-mono text-zinc-400">
                                    {p.score}/{p.max}
                                  </span>
                                </div>
                                <div className="h-1 overflow-hidden rounded-full bg-zinc-800">
                                  <div
                                    className={`h-full rounded-full ${barColor}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-start justify-between gap-2 border-t border-zinc-800/80 pt-1.5">
                          <div className="space-y-0.5 text-[10px] text-amber-200/90">
                            {externalPasteFeedback.report.topGaps.length > 0 ? (
                              <>
                                <div className="font-semibold text-zinc-300">
                                  {externalPasteFeedback.report.total >= 90
                                    ? 'Pinpoint polish hints to hit 100/100:'
                                    : 'Pinpoint areas lacking depth:'}
                                </div>
                                {externalPasteFeedback.report.topGaps.slice(0, 5).map((g, i) => (
                                  <div key={`paste-gap-${i}`}>• {g}</div>
                                ))}
                              </>
                            ) : externalPasteFeedback.report.total >= 100 ? (
                              <div className="text-emerald-200/90">
                                Perfect 100/100! Want fresh NPCs, secret goals, or plot twists?
                              </div>
                            ) : (
                              <div className="text-amber-200/90">
                                Polish remaining pillars to reach 100/100.
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!externalPasteFeedback.report) return;
                              playSoundEffect('ui_click', soundEnabled);
                              const prompt = buildScoreUpgradePrompt(
                                externalPasteFeedback.report,
                                title
                              );
                              try {
                                await navigator.clipboard.writeText(prompt);
                              } catch {
                                // ignore clipboard errors
                              }
                              setCopiedUpgradeBadge(true);
                              setTimeout(() => setCopiedUpgradeBadge(false), 1800);
                              pushToast({
                                variant: 'success',
                                title:
                                  externalPasteFeedback.report.total < 100
                                    ? 'Polish & ideas prompt copied'
                                    : 'Expansion ideas prompt copied',
                                description:
                                  'Paste it into your AI chat for ideas + an additive Merge patch.',
                              });
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                          >
                            {copiedUpgradeBadge ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedUpgradeBadge
                              ? 'Copied!'
                              : externalPasteFeedback.report.total < 100
                                ? 'Copy Polish & Ideas Prompt'
                                : 'Copy Expansion Ideas Prompt'}
                          </button>
                        </div>
                      </div>
                    )}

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
                worldOpeningScene={openingScene}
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
                onSaveAsCustomPreset={() => handleSaveMoldAsPreset(false)}
                onSaveAsNewPreset={
                  selectedCustomPreset &&
                  selectedCustomPreset.label.trim().toLowerCase() === title.trim().toLowerCase()
                    ? () => handleSaveMoldAsPreset(true)
                    : undefined
                }
                isUpdatingExistingPreset={Boolean(
                  selectedCustomPreset &&
                    selectedCustomPreset.label.trim().toLowerCase() === title.trim().toLowerCase()
                )}
              />
            </div>

            <HostSetupPanel
              dicePreset={dicePreset}
              onDicePresetChange={setDicePreset}
              maxTurnChars={maxTurnChars}
              onMaxTurnCharsChange={setMaxTurnChars}
              hostRoomId={hostRoomId}
              onHostRoomIdChange={setHostRoomId}
              hostPassphrase={hostPassphrase}
              onHostPassphraseChange={setHostPassphrase}
              publicListing={publicListing}
              onPublicListingChange={setPublicListing}
              onOpenLlmSettings={() => onOpenSettings('text')}
              onLaunch={handleHostStart}
            />
          </div>
            )}

            {gameSubTab === 'join' && (
              <JoinRoomPanel
                initialJoinRoomId={initialJoinRoomId}
                initialJoinPassphrase={initialJoinPassphrase}
                initialRequiresPassphrase={initialRequiresPassphrase}
              />
            )}
          </div>
        )}

        {tab === 'saved' && <SavedCampaignsPanel />}

        {tab === 'community' && (
          <CommunityScenariosPanel
            authorHandle={activeAccount?.handle || 'Creator'}
            onPlayPreset={(preset) => {
              void applyPresetObject(preset, true);
              setTab('game');
              setGameSubTab('host');
              pushToast({
                variant: 'success',
                title: 'Scenario Loaded',
                description: `Loaded "${preset.world.title}" into Host Adventure.`,
              });
            }}
            onSavePresetToMolds={(preset) => {
              const updated = upsertCustomPreset(preset);
              setCustomPresets(updated);
              pushToast({
                variant: 'success',
                title: 'Saved to My Worlds',
                description: `"${preset.world.title}" saved to your Quick Presets.`,
              });
            }}
          />
        )}

        {tab === 'about' && <AboutPanel />}
      </div>
    </div>
  );
}
