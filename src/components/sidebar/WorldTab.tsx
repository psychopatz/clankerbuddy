import { useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  ChevronDown,
  ChevronRight,
  Compass,
  Crown,
  Flame,
  Lock,
  MapPin,
  Rocket,
  ScrollText,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import { buildCampaignStatsSummary } from '../../services/rpg/campaignMap';
import { DICE_PRESETS } from '../../services/rpg/mechanics';
import { resolveWorldRuleset } from '../../services/rpg/ruleset';
import { getActiveAccount, useRpgStore } from '../../store/useRpgStore';
import { SectorMapView } from './SectorMapView';

export function WorldTab() {
  const role = useRpgStore((s) => s.role);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const activeAccount = useRpgStore(getActiveAccount);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const participants = useRpgStore((s) => s.participants);
  const world = useRpgStore((s) => s.world);
  const entries = useRpgStore((s) => s.entries);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const summarizeStoryToMemory = useRpgStore((s) => s.summarizeStoryToMemory);
  const travelToMapNode = useRpgStore((s) => s.travelToMapNode);
  const voteForMapNode = useRpgStore((s) => s.voteForMapNode);
  const advanceToNextSector = useRpgStore((s) => s.advanceToNextSector);
  const retreatToCamp = useRpgStore((s) => s.retreatToCamp);

  const [loreOpen, setLoreOpen] = useState(false);

  if (!world || !role) return null;

  const isHost = role === 'host';
  const myAccountId = activeAccount?.id || selfPeerId;
  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const ruleset = resolveWorldRuleset(world);
  const diceLabel = DICE_PRESETS[world.dicePreset || '2d6']?.id || '2d6';
  const onlineProfiles = onlineAccountIds
    .map((id) => participants[id])
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const anyCriticalBleed = onlineProfiles.some(
    (p) => (p.hp <= 0 || p.condition.toLowerCase() === 'downed') && (p.bleedOutTicks ?? 0) >= 2
  );
  const allDowned =
    onlineProfiles.length > 0 &&
    onlineProfiles.every((p) => p.hp <= 0 || p.condition.toLowerCase() === 'downed');
  const campaignCompleted = Boolean(world.campaignMap?.completed);
  const epilogueStats = campaignCompleted
    ? buildCampaignStatsSummary(entries, participants, world)
    : null;

  return (
    <>
      {/* Campaign Victory Epilogue & Escalating Sector N+1 Card */}
      {campaignCompleted && epilogueStats && (
        <div className="space-y-2.5 rounded-xl border border-violet-400/55 bg-violet-950/35 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-violet-200">
              <Crown className="h-4 w-4 text-amber-300" />
              Sector {epilogueStats.sectorNumber} Cleared!
            </span>
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
              VICTORY
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] text-zinc-200">
            <div className="rounded bg-zinc-950/70 px-2 py-1">
              Rooms: {epilogueStats.roomsCleared}
            </div>
            <div className="rounded bg-zinc-950/70 px-2 py-1">
              Rounds: {epilogueStats.totalRounds}
            </div>
            <div className="rounded bg-zinc-950/70 px-2 py-1">
              Crits: {epilogueStats.critsLanded} ({epilogueStats.exactCalls} exact)
            </div>
            <div className="truncate rounded bg-zinc-950/70 px-2 py-1">
              MVP: {epilogueStats.mvpName || 'Party'}
            </div>
          </div>
          {isHost && (
            <button
              type="button"
              disabled={aiBusy}
              onClick={advanceToNextSector}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-45"
            >
              <Rocket className="h-3.5 w-3.5" />
              Jump to Sector {epilogueStats.sectorNumber + 1} (Escalated Run)
            </button>
          )}
        </div>
      )}

      {/* Emergency Retreat to Shelter (when party is Downed or Bleeding Out >= 2/3) */}
      {(allDowned || anyCriticalBleed) && isHost && (
        <div className="space-y-2 rounded-xl border border-rose-500/50 bg-rose-950/35 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-rose-200">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
            {allDowned ? 'Party Downed — Emergency Retreat' : 'Critical Bleed-Out Warning'}
          </div>
          <p className="text-[11px] leading-snug text-rose-200/85">
            Fall back to a defensible shelter to stabilize downed teammates (min 2 HP, -2 Threat) at
            the cost of -1 Objective momentum.
          </p>
          <button
            type="button"
            disabled={aiBusy}
            onClick={retreatToCamp}
            className="w-full rounded-lg border border-rose-400/55 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/35 disabled:opacity-45"
          >
            Retreat to Shelter &amp; Stabilize
          </button>
        </div>
      )}

      {/* FTL / Binding of Isaac Branching Sector Map */}
      {world.campaignMap && (
        <SectorMapView
          map={world.campaignMap}
          onTravel={travelToMapNode}
          onVote={voteForMapNode}
          onlineCount={Math.max(1, onlineAccountIds.length)}
          myAccountId={myAccountId}
          isHost={isHost}
          disabled={aiBusy}
        />
      )}

      {/* Persistent Recurring NPCs & Factions */}
      {world.npcs && world.npcs.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-zinc-800/85 bg-zinc-900/50 p-3 text-xs">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            <Users className="h-3 w-3 text-sky-400" />
            Known NPCs &amp; Factions ({world.npcs.length})
          </div>
          <div className="space-y-1">
            {world.npcs.map((npc) => (
              <div
                key={npc.id}
                className="flex items-start justify-between gap-2 rounded-lg bg-zinc-950/75 px-2.5 py-1.5 text-[11px]"
              >
                <div className="min-w-0">
                  <div className={`font-semibold ${npc.alive ? 'text-zinc-100' : 'text-zinc-500 line-through'}`}>
                    {npc.name}
                  </div>
                  {npc.note && <div className="truncate text-[10px] text-zinc-400">{npc.note}</div>}
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                    !npc.alive
                      ? 'bg-zinc-800 text-zinc-400'
                      : npc.stance === 'allied'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : npc.stance === 'hostile'
                          ? 'bg-rose-500/20 text-rose-300'
                          : npc.stance === 'wary'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-sky-500/15 text-sky-300'
                  }`}
                >
                  {npc.alive ? npc.stance : 'deceased'}
                </span>
              </div>
            ))}
          </div>
        </div>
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
