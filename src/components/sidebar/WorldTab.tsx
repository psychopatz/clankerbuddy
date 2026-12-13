import { useState } from 'react';
import { BookMarked, ChevronDown, ChevronRight, ScrollText, Sparkles } from 'lucide-react';
import { DICE_PRESETS } from '../../services/rpg/mechanics';
import { confirmAction } from '../../store/useConfirmStore';
import { useRpgStore } from '../../store/useRpgStore';
import type { DicePresetId, GameMode, GmTriggerMode } from '../../types/rpg';

export function WorldTab() {
  const role = useRpgStore((s) => s.role);
  const world = useRpgStore((s) => s.world);
  const roundState = useRpgStore((s) => s.roundState);
  const entries = useRpgStore((s) => s.entries);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const updateWorld = useRpgStore((s) => s.updateWorld);
  const summarizeStoryToMemory = useRpgStore((s) => s.summarizeStoryToMemory);

  const [advancedWorldOpen, setAdvancedWorldOpen] = useState(false);

  if (!world || !role) return null;

  const isHost = role === 'host';
  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';

  return (
    <>
      <div className="space-y-3">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <ScrollText className="h-3.5 w-3.5 text-amber-400" />
          Active Scene &amp; Pacing
        </h2>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">Current Location</label>
          <input
            type="text"
            value={world.location}
            disabled={!isHost}
            onChange={(e) => updateWorld({ location: e.target.value })}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">Active Threat / Stakes</label>
          <input
            type="text"
            value={world.sceneThreat}
            disabled={!isHost}
            onChange={(e) => updateWorld({ sceneThreat: e.target.value })}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">Game Mode</label>
          <select
            value={world.gameMode}
            disabled={!isHost}
            onChange={(e) => {
              const nextMode = e.target.value as GameMode;
              if (nextMode === world.gameMode) return;
              const midRound =
                world.gameMode === 'round_robin' &&
                (roundState.actedAccountIds.length > 0 || roundState.phase === 'resolving');
              void confirmAction({
                title: 'Switch Game Mode Mid-Session?',
                message: midRound
                  ? `Switching to ${
                      nextMode === 'freeform' ? 'Freeform Classic' : 'Round-Robin RPG'
                    } will reset the active Round ${roundState.roundNumber} turn queue for everyone in the room. Continue?`
                  : `Switch this room to ${
                      nextMode === 'freeform' ? 'Freeform Classic' : 'Round-Robin RPG'
                    } for all players?`,
                confirmLabel: 'Switch Mode',
                cancelLabel: 'Keep Current',
                tone: 'warning',
              }).then((ok) => {
                if (ok) updateWorld({ gameMode: nextMode });
              });
            }}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          >
            <option value="round_robin">Round-Robin RPG (Turn Queue)</option>
            <option value="freeform">Freeform Classic (Open Chat)</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">Dice System</label>
          <select
            value={world.dicePreset || '2d6'}
            disabled={!isHost}
            onChange={(e) => updateWorld({ dicePreset: e.target.value as DicePresetId })}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-amber-200 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          >
            {Object.values(DICE_PRESETS).map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>

        {world.gameMode === 'round_robin' ? (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Turn Timer</label>
              <select
                value={world.turnTimerSec}
                disabled={!isHost}
                onChange={(e) => updateWorld({ turnTimerSec: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
              >
                <option value={0}>Off</option>
                <option value={60}>60 sec</option>
                <option value={90}>90 sec</option>
                <option value={120}>120 sec</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Char Cap</label>
              <select
                value={world.maxTurnChars}
                disabled={!isHost}
                onChange={(e) => updateWorld({ maxTurnChars: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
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
            <label className="mb-1 block text-[11px] text-zinc-400">Freeform GM Trigger</label>
            <select
              value={world.triggerMode}
              disabled={!isHost}
              onChange={(e) => updateWorld({ triggerMode: e.target.value as GmTriggerMode })}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
            >
              <option value="all_acted">Auto after all online players act</option>
              <option value="manual">Manual only (Ask GM button or /gm)</option>
              <option value="every_turn">Auto after every in-character turn</option>
            </select>
          </div>
        )}
      </div>

      {/* Pinned Lorebook Memory */}
      <div className="space-y-2 border-t border-zinc-800/80 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <BookMarked className="h-3.5 w-3.5 text-amber-400" />
            Story Memory
          </h2>
          {isHost && (
            <button
              type="button"
              disabled={aiBusy || entries.length < 3}
              onClick={() => void summarizeStoryToMemory()}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
            >
              <Sparkles className="h-2.5 w-2.5" />
              Summarize
            </button>
          )}
        </div>
        <textarea
          value={world.memoryNotes}
          disabled={!isHost}
          onChange={(e) => updateWorld({ memoryNotes: e.target.value })}
          rows={5}
          placeholder="- Key items, NPC names, active quests..."
          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
        />
      </div>

      {/* Collapsible Setting & GM Instructions */}
      <div className="border-t border-zinc-800/80 pt-3">
        <button
          type="button"
          onClick={() => setAdvancedWorldOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
        >
          {advancedWorldOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          World Setting &amp; GM Rules
        </button>

        {advancedWorldOpen && (
          <div className="mt-3 space-y-3">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">World Setting</label>
              <textarea
                value={world.setting}
                disabled={!isHost}
                onChange={(e) => updateWorld({ setting: e.target.value })}
                rows={3}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">
                GM System Instructions
              </label>
              <textarea
                value={world.gmInstructions}
                disabled={!isHost}
                onChange={(e) => updateWorld({ gmInstructions: e.target.value })}
                rows={4}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
