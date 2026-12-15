import {
  AlertTriangle,
  Cpu,
  Dices,
  Globe,
  KeyRound,
  Lock,
  MessageSquare,
  Play,
  Swords,
  Zap,
} from 'lucide-react';
import { DICE_PRESETS } from '../../services/rpg/mechanics';
import { useRpgStore } from '../../store/useRpgStore';
import type { DicePresetId, GameMode, GmTriggerMode } from '../../types/rpg';
import { generatePassphrase, generateRoomId } from '../../utils/invite';
import { ModelQuickPicker } from '../ModelQuickPicker';

interface HostSetupPanelProps {
  gameMode: GameMode;
  onGameModeChange: (mode: GameMode) => void;
  dicePreset: DicePresetId;
  onDicePresetChange: (preset: DicePresetId) => void;
  turnTimerSec: number;
  onTurnTimerSecChange: (sec: number) => void;
  maxTurnChars: number;
  onMaxTurnCharsChange: (chars: number) => void;
  triggerMode: GmTriggerMode;
  onTriggerModeChange: (mode: GmTriggerMode) => void;
  hostRoomId: string;
  onHostRoomIdChange: (id: string) => void;
  hostPassphrase: string;
  onHostPassphraseChange: (pass: string) => void;
  publicListing: boolean;
  onPublicListingChange: (next: boolean) => void;
  onOpenLlmSettings: () => void;
  onLaunch: () => void;
}

export function HostSetupPanel({
  gameMode,
  onGameModeChange,
  dicePreset,
  onDicePresetChange,
  turnTimerSec,
  onTurnTimerSecChange,
  maxTurnChars,
  onMaxTurnCharsChange,
  triggerMode,
  onTriggerModeChange,
  hostRoomId,
  onHostRoomIdChange,
  hostPassphrase,
  onHostPassphraseChange,
  publicListing,
  onPublicListingChange,
  onOpenLlmSettings,
  onLaunch,
}: HostSetupPanelProps) {
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const updateLlmSettings = useRpgStore((s) => s.updateLlmSettings);

  const backendLabel =
    llmSettings.provider === 'onnx'
      ? `Local ONNX (${llmSettings.onnxModel.split('/').pop() || llmSettings.onnxModel})`
      : llmSettings.provider === 'horde'
        ? llmSettings.hordeFastMode
          ? 'AI Horde (Fast <7B)'
          : 'AI Horde (Free · 7B+)'
        : `OpenAI-Compat (${llmSettings.openaiBaseUrl.replace(/^https?:\/\//, '')})`;

  return (
    <aside className="space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/55 p-4 lg:sticky lg:top-6 lg:col-span-5">
      {/* 1. Game Mode & Pacing */}
      <div className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          1. Mode &amp; Pacing
        </h2>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => onGameModeChange('round_robin')}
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
            <p className="mt-1 text-[10px] leading-snug text-zinc-400">
              Turn queue + timer + auto checks.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onGameModeChange('freeform')}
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
            <p className="mt-1 text-[10px] leading-snug text-zinc-400">
              Open chat flow with flexible GM.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onGameModeChange('jrpg_world')}
            className={`rounded-xl border p-2.5 text-left transition ${
              gameMode === 'jrpg_world'
                ? 'border-emerald-500/70 bg-emerald-500/12'
                : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <span className="text-emerald-400">🗺️</span>
              JRPG World
            </div>
            <p className="mt-1 text-[10px] leading-snug text-zinc-400">
              2D walkable Overworld ↔ Interiors.
            </p>
          </button>
        </div>

        {gameMode === 'round_robin' ? (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Turn Timer</label>
              <select
                value={turnTimerSec}
                onChange={(e) => onTurnTimerSecChange(Number(e.target.value))}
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
                onChange={(e) => onMaxTurnCharsChange(Number(e.target.value))}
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
              onChange={(e) => onTriggerModeChange(e.target.value as GmTriggerMode)}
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
            Base Roll Difficulty (More Dice = Harder)
          </label>
          <select
            value={dicePreset}
            onChange={(e) => onDicePresetChange(e.target.value as DicePresetId)}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-amber-200 focus:border-amber-500 focus:outline-none"
          >
            {(['1d6', '2d6', '3d6', '4d6'] as DicePresetId[]).map((id) => (
              <option key={id} value={id}>
                {DICE_PRESETS[id].label}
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
                onClick={() => updateLlmSettings({ hordeFastMode: !llmSettings.hordeFastMode })}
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
                  Allows small 0.6B–4B workers during queue congestion — faster replies, lower story
                  coherence.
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
              onChange={(e) => onHostRoomIdChange(e.target.value)}
              className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onHostRoomIdChange(generateRoomId())}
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
              onChange={(e) => onHostPassphraseChange(e.target.value)}
              placeholder="Optional (blank = open room)"
              className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onHostPassphraseChange(generatePassphrase())}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-zinc-400 hover:text-zinc-100"
              title="Generate random passphrase"
            >
              <KeyRound className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/90 bg-zinc-950/75 px-2.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
            <Globe className={`h-3.5 w-3.5 ${publicListing ? 'text-sky-400' : 'text-zinc-500'}`} />
            Public Lobby Directory
          </span>
          <button
            type="button"
            onClick={() => onPublicListingChange(!publicListing)}
            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
              publicListing
                ? 'border-sky-400/70 bg-sky-500 text-zinc-950'
                : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
            title="Advertise this room in the serverless Nostr Public Room Browser (never shares passphrases)"
          >
            {publicListing ? 'Public ON' : 'Private'}
          </button>
        </div>
      </div>

      {/* Primary Launch CTA */}
      <div className="border-t border-zinc-800/80 pt-3.5">
        <button
          type="button"
          onClick={onLaunch}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-bold text-zinc-950 shadow-sm transition hover:bg-amber-400"
        >
          <Play className="h-4 w-4" />
          Launch {gameMode === 'round_robin' ? 'Round-Robin' : gameMode === 'jrpg_world' ? 'JRPG World' : 'Freeform'} Room
        </button>
      </div>
    </aside>
  );
}
