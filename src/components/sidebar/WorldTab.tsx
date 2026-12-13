import { useState } from 'react';
import {
  BookMarked,
  ChevronDown,
  ChevronRight,
  Compass,
  Flame,
  Lock,
  MapPin,
  ScrollText,
  Sparkles,
  Target,
} from 'lucide-react';
import { DICE_PRESETS } from '../../services/rpg/mechanics';
import { resolveWorldRuleset } from '../../services/rpg/ruleset';
import { useRpgStore } from '../../store/useRpgStore';
import { SectorMapView } from './SectorMapView';

export function WorldTab() {
  const role = useRpgStore((s) => s.role);
  const world = useRpgStore((s) => s.world);
  const entries = useRpgStore((s) => s.entries);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const summarizeStoryToMemory = useRpgStore((s) => s.summarizeStoryToMemory);
  const travelToMapNode = useRpgStore((s) => s.travelToMapNode);

  const [loreOpen, setLoreOpen] = useState(false);

  if (!world || !role) return null;

  const isHost = role === 'host';
  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const ruleset = resolveWorldRuleset(world);
  const diceLabel = DICE_PRESETS[world.dicePreset || '2d6']?.id || '2d6';

  return (
    <>
      {/* FTL / Binding of Isaac Branching Sector Map */}
      {world.campaignMap && (
        <SectorMapView
          map={world.campaignMap}
          onTravel={travelToMapNode}
          disabled={aiBusy}
        />
      )}

      {/* Locked Session Ruleset & Pacing Summary */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <ScrollText className="h-3.5 w-3.5 text-amber-400" />
            Active Scene Codex
          </h2>
          <span
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400"
            title="Campaign world & rules are locked once the session starts"
          >
            <Lock className="h-2.5 w-2.5 text-amber-400/80" />
            Locked
          </span>
        </div>

        {/* Live Engine-Driven Scene State */}
        <div className="space-y-2 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3 text-xs">
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">Location</div>
              <div className="font-medium text-zinc-100">{world.location || 'Unknown Area'}</div>
            </div>
          </div>

          {world.scene && (
            <div className="flex items-start gap-2 border-t border-zinc-800/70 pt-2">
              <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500">
                  <span>Scene {world.scene.sceneNumber} Objective</span>
                  <span className="font-mono text-emerald-300">
                    {world.scene.objectiveProgress}/{world.scene.objectiveMax}
                  </span>
                </div>
                <div className="font-medium text-emerald-100/90">{world.scene.objectiveLabel}</div>
              </div>
            </div>
          )}

          {(world.scene?.threatLabel || world.sceneThreat) && (
            <div className="flex items-start gap-2 border-t border-zinc-800/70 pt-2">
              <Flame className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500">
                  <span>Active Threat</span>
                  {world.scene && (
                    <span className="font-mono text-rose-300">
                      {world.scene.threatProgress}/{world.scene.threatMax}
                    </span>
                  )}
                </div>
                <div className="text-rose-200/90">
                  {world.scene?.threatLabel || world.sceneThreat}
                </div>
              </div>
            </div>
          )}

          {world.scene && world.scene.entities.length > 0 && (
            <div className="space-y-1 border-t border-zinc-800/70 pt-2">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-zinc-500">
                <Compass className="h-3 w-3" />
                Visible Objects &amp; Targets
              </div>
              <div className="flex flex-wrap gap-1">
                {world.scene.entities.map((ent) => (
                  <span
                    key={ent.id}
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${
                      ent.kind === 'hazard'
                        ? 'border-rose-500/30 bg-rose-950/35 text-rose-200'
                        : ent.kind === 'objective'
                          ? 'border-emerald-500/30 bg-emerald-950/35 text-emerald-200'
                          : 'border-zinc-700/80 bg-zinc-950/80 text-zinc-300'
                    }`}
                  >
                    {ent.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Locked Campaign Ruleset Metadata */}
        <div className="flex flex-wrap gap-1.5 text-[10px]">
          <span className="rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 font-mono uppercase text-amber-300">
            {ruleset.genre}
          </span>
          <span className="rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 font-mono text-sky-300">
            {ruleset.resourceLabel}
          </span>
          <span className="rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 text-zinc-300">
            {ruleset.magicAllowed ? 'Magic On' : 'No Magic'}
          </span>
          <span className="rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 font-mono text-zinc-300">
            {world.gameMode === 'round_robin'
              ? `Round-Robin${world.turnTimerSec > 0 ? ` · ${world.turnTimerSec}s` : ''}`
              : 'Freeform'}
          </span>
          <span className="rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 font-mono text-zinc-300">
            {diceLabel}
          </span>
        </div>
      </div>

      {/* Read-Only Story Memory (AI Archivist Summarization only) */}
      <div className="space-y-2 border-t border-zinc-800/80 pt-3.5">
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
              title="Ask the AI archivist to compress recent story beats into memory bullets"
            >
              <Sparkles className="h-2.5 w-2.5" />
              AI Digest
            </button>
          )}
        </div>
        <div className="whitespace-pre-wrap rounded-xl border border-zinc-800/80 bg-zinc-900/45 p-3 text-xs leading-relaxed text-zinc-300">
          {world.memoryNotes.trim() || 'No pinned story memory bullets yet.'}
        </div>
      </div>

      {/* Collapsible Read-Only World Setting */}
      <div className="border-t border-zinc-800/80 pt-3">
        <button
          type="button"
          onClick={() => setLoreOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
        >
          {loreOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          World Setting &amp; Stats
        </button>

        {loreOpen && (
          <div className="mt-2.5 space-y-2.5 text-xs">
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/45 p-3 leading-relaxed text-zinc-300">
              {world.setting.trim() || 'Custom campaign setting.'}
            </div>
            <div className="text-[11px] text-zinc-400">
              Stats:{' '}
              <span className="font-mono text-zinc-200">
                {ruleset.statLabels.body} · {ruleset.statLabels.mind} · {ruleset.statLabels.craft}
              </span>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
