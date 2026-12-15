import { useState } from 'react';
import {
  AlertTriangle,
  Bandage,
  BookMarked,
  ChevronDown,
  ChevronRight,
  Coins,
  Compass,
  Crown,
  DoorOpen,
  Eye,
  Flame,
  Gift,
  KeyRound,
  Lock,
  MapPin,
  Moon,
  PackageSearch,
  Rocket,
  ScrollText,
  ShoppingBag,
  Skull,
  Sparkles,
  Target,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { buildCampaignStatsSummary } from '../../services/rpg/campaignMap';
import {
  CONVERSATION_PHASE_LABELS,
  getNpcDisplayNameForActor,
  getNpcMoodForActor,
  getNpcRelationshipForActor,
  isNpcMetByActor,
  NPC_MOOD_META,
} from '../../services/sim/socialFeelings';
import { ShelterPerceptionBadge } from '../SurvivalPerceptionHud';
import { NpcTraitRow } from './NpcTraitRow';
import { SafehousePanel } from './SafehousePanel';
import { DICE_PRESETS } from '../../services/rpg/mechanics';
import { resolveWorldRuleset } from '../../services/rpg/ruleset';
import { getDaylightPhase } from '../../services/sim/clock';
import { RELATIONSHIP_STAGE_META } from '../../services/sim/ecosystem';
import {
  computeNpcTradePrice,
  getNpcServiceQuote,
  getNpcsInRoom,
  getNpcTrust,
  resolveNpcProfile,
} from '../../services/sim/npcs';
import { ensureCharacterSkills } from '../../services/sim/skills';
import {
  computeCoopRoomBonus,
  getFogSafeNodeDisplay,
  getPlayerNode,
  getPlayerVisibleExits,
  hasActiveLightInRoom,
} from '../../services/sim/worldGraph';
import { estimateItemBaseValue } from '../../services/sim/worldSchema';
import { getActiveAccount, useRpgStore } from '../../store/useRpgStore';

export function WorldTab({ onOpenMapModal }: { onOpenMapModal?: () => void }) {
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
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const lootCorpseAction = useRpgStore((s) => s.lootCorpseAction);
  const tradeWithNpcAction = useRpgStore((s) => s.tradeWithNpcAction);
  const recruitNpcAction = useRpgStore((s) => s.recruitNpcAction);
  const healNpcAction = useRpgStore((s) => s.healNpcAction);
  const giveGiftToNpcAction = useRpgStore((s) => s.giveGiftToNpcAction);
  const requestNpcServiceAction = useRpgStore((s) => s.requestNpcServiceAction);
  const advanceToNextSector = useRpgStore((s) => s.advanceToNextSector);
  const retreatToCamp = useRpgStore((s) => s.retreatToCamp);

  const [loreOpen, setLoreOpen] = useState(false);
  const [openTradeNpcId, setOpenTradeNpcId] = useState<string | null>(null);
  const [openGiftNpcId, setOpenGiftNpcId] = useState<string | null>(null);

  if (!world || !role) return null;

  const isHost = role === 'host';
  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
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

  const myNode = getPlayerNode(world.campaignMap, myProfile);
  const myVisibleExits =
    world.campaignMap && myNode ? getPlayerVisibleExits(world.campaignMap, myNode.id) : [];
  const lightStatus = hasActiveLightInRoom(
    participants,
    myNode,
    getDaylightPhase(world.clock)
  );
  const coopStatus = myNode ? computeCoopRoomBonus(participants, myNode.id, world.npcs) : null;
  const uninspectedFeatures = (myNode?.features ?? []).filter((f) => !f.inspected);
  const activeEnemies = (myNode?.enemies ?? []).filter((e) => !e.defeated);
  const roomCorpses = (myNode?.corpses ?? []).filter((c) => c.loot.length > 0);
  const roomNpcs = myNode ? getNpcsInRoom(world.npcs, myNode.id) : [];
  const otherNpcs = (world.npcs ?? []).filter(
    (n) => !roomNpcs.some((rn) => rn.id === n.id) && isNpcMetByActor(n, myAccountId)
  );
  const currency = world.schema?.currency;
  const currSym = currency?.symbol || '$';
  const myWallet = myProfile?.wallet ?? (currency?.startingBalance ?? 40);
  const myPersuasion = myProfile
    ? ensureCharacterSkills(myProfile.skills, myProfile.occupation).persuasion.level
    : 0;
  const isDead = Boolean(myProfile?.body?.deceased);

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

      {/* Dedicated Sector Map Shortcut (no duplicate mini-graph cluttering the sidebar!) */}
      {world.campaignMap && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-zinc-900/65 px-3 py-2 text-xs">
          <div className="min-w-0">
            <div className="truncate font-semibold text-zinc-100">
              {myNode?.title || world.location}
            </div>
            <div className="font-mono text-[10px] text-zinc-400">
              Sector {world.campaignMap.sectorNumber ?? 1} · {world.campaignMap.nodes.filter((n) => n.visited).length}/
              {world.campaignMap.nodes.length} explored · {myVisibleExits.length} known exit
              {myVisibleExits.length === 1 ? '' : 's'}
            </div>
          </div>
          {onOpenMapModal && (
            <button
              type="button"
              onClick={onOpenMapModal}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/25"
            >
              <Compass className="h-3.5 w-3.5" />
              Open Map
            </button>
          )}
        </div>
      )}

      {/* Animated DinoSystem-style Perceived Shelter & Climate HUD + Claimable Safehouse */}
      {myNode && <ShelterPerceptionBadge node={myNode} world={world} />}
      {myNode && (
        <SafehousePanel
          world={world}
          node={myNode}
          actor={myProfile}
          disabled={aiBusy || isDead}
        />
      )}
      {myNode && (
        <div className="space-y-2.5 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-100">
              <MapPin className="h-3.5 w-3.5 text-amber-400" />
              {myNode.title}
            </span>
            <div className="flex flex-wrap gap-1 font-mono text-[9px]">
              <span className="rounded bg-zinc-950 px-1.5 py-0.5 text-zinc-300">
                {myNode.indoor ? 'INDOOR' : 'OUTDOOR'}
              </span>
              {myNode.renewable && (
                <span
                  className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-200"
                  title={`Natural/renewable area — searched spots refresh every ~${myNode.renewHours ?? 24}h`}
                >
                  ♻️ RENEWABLE
                </span>
              )}
              {myNode.heatSource && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
                  HEATED
                </span>
              )}
              {lightStatus.isDark && !lightStatus.hasLight && (
                <span className="inline-flex items-center gap-0.5 rounded bg-indigo-950/90 px-1.5 py-0.5 text-indigo-200">
                  <Moon className="h-2.5 w-2.5" />
                  DARK (+1 Die)
                </span>
              )}
              {(myNode.noiseLevel ?? 0) >= 25 && (
                <span className="rounded bg-rose-950/80 px-1.5 py-0.5 text-rose-200">
                  NOISE {myNode.noiseLevel}%
                </span>
              )}
              {coopStatus && coopStatus.bonus > 0 && (
                <span
                  className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-200"
                  title={`Together here: ${coopStatus.allyNames.join(', ')}`}
                >
                  CO-OP +1
                </span>
              )}
            </div>
          </div>

          {/* Primary Room Actions: Unified through submitEntry so GM always narrates & advances turn */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={aiBusy || isDead || uninspectedFeatures.length === 0}
              onClick={() =>
                submitEntry(
                  'action',
                  `Inspect ${uninspectedFeatures[0]?.name || myNode.title}`,
                  { forceRoll: false }
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-950/35 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-900/50 disabled:cursor-not-allowed disabled:opacity-40"
              title="Inspect room features to uncover hidden exits, keys, and clues (+12m)"
            >
              <Eye className="h-3.5 w-3.5" />
              {uninspectedFeatures.length > 0
                ? `Inspect (${uninspectedFeatures.length})`
                : 'Inspected'}
            </button>
            <button
              type="button"
              disabled={aiBusy || isDead}
              onClick={() => {
                const nextSpot = (myNode.spots ?? []).find((sp) => !sp.searched);
                submitEntry(
                  'action',
                  nextSpot
                    ? `Search ${nextSpot.name} for supplies`
                    : `Scavenge ${myNode.title} for supplies`,
                  { forceRoll: false }
                );
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-900/45 disabled:cursor-not-allowed disabled:opacity-40"
              title="Search grounded room containers for supplies (+20m)"
            >
              <PackageSearch className="h-3.5 w-3.5" />
              Search Spot
            </button>
          </div>

          {/* Abstracted Grounded Room Spots (Containers & Loot Locations) */}
          {myNode.spots && myNode.spots.length > 0 && (
            <div className="space-y-1 border-t border-zinc-800/75 pt-2">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500">
                <span>Searchable Spots</span>
                <span className="font-mono text-[9px] text-zinc-400">
                  {myNode.spots.filter((s) => !s.searched).length}/{myNode.spots.length} unchecked
                </span>
              </div>
              {myNode.spots.map((spot) => (
                <div
                  key={spot.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/75 px-2 py-1 text-[11px]"
                >
                  <div className="min-w-0">
                    <div
                      className={`truncate ${
                        spot.searched ? 'text-zinc-500' : 'text-zinc-200'
                      }`}
                    >
                      {spot.name}
                    </div>
                    {spot.searched && (
                      <div className="truncate font-mono text-[9px] text-emerald-400/85">
                        {spot.foundItemNames && spot.foundItemNames.length > 0
                          ? `Found: ${spot.foundItemNames.join(', ')}`
                          : 'Picked clean'}
                      </div>
                    )}
                  </div>
                  {!spot.searched ? (
                    <button
                      type="button"
                      disabled={aiBusy || isDead}
                      onClick={() =>
                        submitEntry('action', `Search ${spot.name} for supplies`, {
                          forceRoll: false,
                        })
                      }
                      className="shrink-0 rounded border border-amber-500/35 bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-900/55 disabled:opacity-40"
                    >
                      Search
                    </button>
                  ) : (
                    <span className="shrink-0 font-mono text-[9px] text-zinc-500">
                      searched
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Inspectable Features */}
          {myNode.features && myNode.features.length > 0 && (
            <div className="space-y-1 border-t border-zinc-800/75 pt-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Room Features
              </div>
              {myNode.features.map((feat) => (
                <div
                  key={feat.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/75 px-2 py-1 text-[11px]"
                >
                  <span
                    className={`truncate ${
                      feat.inspected ? 'text-zinc-500 line-through' : 'text-zinc-200'
                    }`}
                  >
                    {feat.name}
                  </span>
                  {!feat.inspected ? (
                    <button
                      type="button"
                      disabled={aiBusy || isDead}
                      onClick={() =>
                        submitEntry('action', `Inspect ${feat.name}`, { forceRoll: false })
                      }
                      className="shrink-0 rounded border border-sky-500/35 bg-sky-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-900/55 disabled:opacity-40"
                    >
                      Inspect
                    </button>
                  ) : (
                    <span className="shrink-0 font-mono text-[9px] text-emerald-400/80">
                      checked
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Discovered Exits, Backtracking & Key/Lock Puzzles */}
          {myVisibleExits.length > 0 && (
            <div className="space-y-1 border-t border-zinc-800/75 pt-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Discovered Exits &amp; Routes
              </div>
              {myVisibleExits.map((ex) => {
                const isLocked = Boolean(ex.locked && !ex.unlocked);
                const fogExit = getFogSafeNodeDisplay(ex.targetNode, ex);
                return (
                  <div
                    key={ex.toNodeId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-2 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 font-medium text-zinc-100">
                        {isLocked ? (
                          <Lock className="h-3 w-3 shrink-0 text-amber-400" />
                        ) : (
                          <DoorOpen className="h-3 w-3 shrink-0 text-emerald-400" />
                        )}
                        <span className="truncate">{fogExit.title}</span>
                        {ex.isBacktrack && (
                          <span className="rounded bg-zinc-800 px-1 font-mono text-[9px] text-zinc-400">
                            back
                          </span>
                        )}
                      </div>
                      {isLocked && ex.requiredKeyName && (
                        <div className="truncate text-[10px] text-amber-300/85">
                          Needs {ex.requiredKeyName}
                        </div>
                      )}
                    </div>
                    {isLocked ? (
                      <button
                        type="button"
                        disabled={aiBusy || isDead}
                        onClick={() => travelToMapNode(ex.toNodeId)}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40"
                      >
                        <KeyRound className="h-2.5 w-2.5" />
                        Unlock &amp; Go
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={aiBusy || isDead}
                        onClick={() => travelToMapNode(ex.toNodeId)}
                        className="shrink-0 rounded border border-emerald-500/45 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40"
                      >
                        Move
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Active Room Hostiles */}
          {activeEnemies.length > 0 && (
            <div className="space-y-1 border-t border-zinc-800/75 pt-2">
              <div className="text-[10px] uppercase tracking-wider text-rose-400">
                Active Hostiles Here ({activeEnemies.length})
              </div>
              {activeEnemies.map((en) => (
                <div
                  key={en.id}
                  className="flex items-center justify-between rounded bg-rose-950/35 px-2 py-1 text-[11px] text-rose-200"
                >
                  <span className="truncate">{en.name}</span>
                  <span className="font-mono text-[10px] text-rose-300">
                    Vit {en.vitality}/{en.maxVitality}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Fallen Survivor Corpses & Recoverable Gear/Keys */}
          {roomCorpses.length > 0 && (
            <div className="space-y-1 border-t border-zinc-800/75 pt-2">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-amber-300">
                <Skull className="h-3 w-3" />
                Fallen Survivors ({roomCorpses.length})
              </div>
              {roomCorpses.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-zinc-950/85 px-2 py-1.5 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-zinc-200">{c.characterName}</div>
                    <div className="truncate text-[10px] text-zinc-400">
                      {c.loot.length} item{c.loot.length === 1 ? '' : 's'} ({c.loot.slice(0, 2).map((i) => i.name).join(', ')})
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isDead}
                    onClick={() => lootCorpseAction(c.id)}
                    className="shrink-0 rounded border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40"
                  >
                    Recover
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Grounded Room-Bound NPCs, Traders & Followers */}
      {roomNpcs.length > 0 && (
        <div className="space-y-2 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
              <Users className="h-3.5 w-3.5 text-sky-400" />
              People Here ({roomNpcs.length})
            </span>
            {!currency?.barterOnly && (
              <span className="inline-flex items-center gap-1 rounded bg-zinc-950 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                <Coins className="h-3 w-3" />
                {currSym}
                {myWallet}
              </span>
            )}
          </div>

          <div className="space-y-2">
            {roomNpcs.map((npc) => {
              const trust = getNpcTrust(npc);
              const displayName = getNpcDisplayNameForActor(npc, myAccountId);
              const rel = getNpcRelationshipForActor(npc, myAccountId);
              const phaseMeta = CONVERSATION_PHASE_LABELS[rel.phase];
              const npcProf = resolveNpcProfile(npc);
              const clockTotal = world.clock?.totalMinutes ?? 600;
              const medQuote =
                myProfile && (npcProf.skills.firstAid ?? 0) >= 2
                  ? getNpcServiceQuote({
                      npc,
                      actor: myProfile,
                      serviceKind: 'medical',
                      clockTotalMinutes: clockTotal,
                      currency,
                    })
                  : null;
              const repQuote =
                myProfile && (npcProf.skills.mechanics ?? 0) >= 2
                  ? getNpcServiceQuote({
                      npc,
                      actor: myProfile,
                      serviceKind: 'repair',
                      clockTotalMinutes: clockTotal,
                      currency,
                    })
                  : null;
              const isFollower = Boolean(npc.followingAccountId && npc.followingAccountId === myAccountId);
              const tradeOpen = openTradeNpcId === npc.id;
              const stockAvailable = (npc.stock ?? []).filter((s) => s.qty > 0);
              const sellableGear = (myProfile?.gear ?? []).filter((g) => g.kind !== 'key');

              return (
                <div
                  key={npc.id}
                  className="space-y-2 rounded-lg border border-zinc-800/85 bg-zinc-950/80 p-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`truncate font-semibold ${
                            npc.alive ? 'text-zinc-100' : 'text-zinc-500 line-through'
                          }`}
                        >
                          {displayName}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.2 text-[9px] font-semibold ${phaseMeta.badgeClass}`}
                          title={`Warmth ${rel.warmth} · Respect ${rel.respect} · Tension ${rel.tension}`}
                        >
                          {phaseMeta.label}
                        </span>
                        {isFollower && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.2 font-mono text-[9px] font-bold text-emerald-300">
                            FOLLOWER
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[10px] text-zinc-400">
                        {npc.role}
                        {npc.personality ? ` · ${npc.personality}` : ''}
                      </div>
                      {npc.note && (
                        <div className="mt-0.5 truncate text-[10px] text-amber-200/80">
                          {npc.note}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {npc.alive && (() => {
                        const moodState = getNpcMoodForActor(npc, myAccountId);
                        if (moodState.mood === 'calm') return null;
                        const meta = NPC_MOOD_META[moodState.mood];
                        return (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${meta.badgeClass}`}
                            title={moodState.reason || meta.label}
                          >
                            {meta.emoji} {meta.label}
                          </span>
                        );
                      })()}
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
                        {npc.alive ? `${npc.stance} ${trust >= 0 ? `+${trust}` : trust}` : 'deceased'}
                      </span>
                    </div>
                  </div>

                  {/* Traits, Capabilities & Fog-of-War Secrets */}
                  <NpcTraitRow npc={npc} accountId={myAccountId} />

                  {npc.alive && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {medQuote && npc.stance !== 'hostile' && (
                        <button
                          type="button"
                          disabled={isDead || !medQuote.available}
                          title={
                            medQuote.available
                              ? `Field treatment (${medQuote.minutesSpent}m)`
                              : medQuote.reason
                          }
                          onClick={() => requestNpcServiceAction(npc.id, 'medical')}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-950/30 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-900/45 disabled:opacity-40"
                        >
                          🩹 Treat{' '}
                          {!medQuote.available
                            ? medQuote.cooldownRemainingMin > 0
                              ? `(${Math.ceil(medQuote.cooldownRemainingMin / 60)}h)`
                              : '(Locked)'
                            : medQuote.usesPlayerSupply
                              ? '(Supply)'
                              : medQuote.price > 0
                                ? `(${currSym}${medQuote.price})`
                                : '(Free)'}
                        </button>
                      )}
                      {repQuote && npc.stance !== 'hostile' && (
                        <button
                          type="button"
                          disabled={isDead || !repQuote.available}
                          title={
                            repQuote.available
                              ? `Repair worn gear (${repQuote.minutesSpent}m, +${repQuote.noiseAdded} noise)`
                              : repQuote.reason
                          }
                          onClick={() => requestNpcServiceAction(npc.id, 'repair')}
                          className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-950/30 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-900/45 disabled:opacity-40"
                        >
                          🔧 Repair{' '}
                          {!repQuote.available
                            ? repQuote.cooldownRemainingMin > 0
                              ? `(${Math.ceil(repQuote.cooldownRemainingMin / 60)}h)`
                              : '(Locked)'
                            : repQuote.usesPlayerSupply
                              ? '(Supply)'
                              : repQuote.price > 0
                                ? `(${currSym}${repQuote.price})`
                                : '(Free)'}
                        </button>
                      )}
                      {npc.isTrader && npc.stance !== 'hostile' && (
                        <button
                          type="button"
                          disabled={isDead}
                          onClick={() => setOpenTradeNpcId(tradeOpen ? null : npc.id)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition disabled:opacity-40 ${
                            tradeOpen
                              ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                              : 'border-amber-500/40 bg-amber-950/30 text-amber-200 hover:bg-amber-900/45'
                          }`}
                        >
                          <ShoppingBag className="h-2.5 w-2.5" />
                          {tradeOpen ? 'Close Trade' : `Trade (${stockAvailable.length})`}
                        </button>
                      )}

                      {npc.stance !== 'hostile' && (
                        <button
                          type="button"
                          disabled={isDead}
                          onClick={() => recruitNpcAction(npc.id, isFollower)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition disabled:opacity-40 ${
                            isFollower
                              ? 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-rose-500/50 hover:text-rose-200'
                              : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200 hover:bg-emerald-900/50'
                          }`}
                        >
                          {isFollower ? (
                            <>
                              <UserCheck className="h-2.5 w-2.5" />
                              Dismiss
                            </>
                          ) : (
                            <>
                              <UserPlus className="h-2.5 w-2.5" />
                              {trust >= 25 || currency?.barterOnly
                                ? 'Recruit (Free)'
                                : `Hire (${currSym}${npc.recruitCost ?? 30})`}
                            </>
                          )}
                        </button>
                      )}

                      {((npc.health ?? 100) < 95 || npc.bleeding) && (
                        <button
                          type="button"
                          disabled={isDead}
                          onClick={() => healNpcAction(npc.id)}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/45 bg-rose-950/35 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-40"
                        >
                          <Bandage className="h-2.5 w-2.5" />
                          Bandage ({Math.round(npc.health ?? 60)}%)
                        </button>
                      )}

                      {npc.relationshipStage && RELATIONSHIP_STAGE_META[npc.relationshipStage] && (
                        <span className="inline-flex items-center gap-0.5 rounded border border-pink-500/35 bg-pink-950/30 px-1.5 py-0.5 text-[10px] font-semibold text-pink-200">
                          {RELATIONSHIP_STAGE_META[npc.relationshipStage].emoji}{' '}
                          {RELATIONSHIP_STAGE_META[npc.relationshipStage].label}
                        </span>
                      )}

                      {npc.stance !== 'hostile' && (myProfile?.gear?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          disabled={isDead}
                          onClick={() => setOpenGiftNpcId(openGiftNpcId === npc.id ? null : npc.id)}
                          className="inline-flex items-center gap-1 rounded border border-pink-500/40 bg-pink-950/30 px-2 py-0.5 text-[10px] font-semibold text-pink-200 hover:bg-pink-900/40 disabled:opacity-40"
                        >
                          <Gift className="h-2.5 w-2.5" />
                          {openGiftNpcId === npc.id ? 'Cancel Gift' : 'Give Gift'}
                        </button>
                      )}
                    </div>
                  )}

                  {openGiftNpcId === npc.id && npc.alive && (myProfile?.gear?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-1 border-t border-zinc-800/80 pt-1.5">
                      {(myProfile?.gear ?? []).slice(0, 8).map((item) => (
                        <button
                          key={`gift-${npc.id}-${item.id}`}
                          type="button"
                          onClick={() => {
                            giveGiftToNpcAction(npc.id, item.id);
                            setOpenGiftNpcId(null);
                          }}
                          className="rounded border border-pink-500/35 bg-zinc-950 px-2 py-0.5 text-[10px] text-pink-100 hover:border-pink-400 hover:bg-pink-950/40"
                        >
                          🎁 {item.name}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Grounded Trade Drawer (Finite Stock & Wallet — Zero Hallucination) */}
                  {tradeOpen && npc.alive && (
                    <div className="space-y-2 border-t border-zinc-800/80 pt-2 text-[10px]">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span>
                          Buys: {(npc.wantedTags ?? []).join(', ') || 'General salvage'}
                        </span>
                        {!currency?.barterOnly && (
                          <span className="font-mono text-zinc-300">
                            Cash: {currSym}
                            {npc.wallet ?? 0}
                          </span>
                        )}
                      </div>

                      {/* Buy from NPC Stock */}
                      {stockAvailable.length > 0 && (
                        <div className="space-y-1">
                          <div className="font-semibold uppercase tracking-wider text-zinc-500">
                            For Sale
                          </div>
                          {stockAvailable.map((s) => {
                            const buyPrice = currency?.barterOnly
                              ? 0
                              : computeNpcTradePrice({
                                  basePrice: s.basePrice,
                                  trust,
                                  persuasionLevel: myPersuasion,
                                  mode: 'buy',
                                });
                            return (
                              <div
                                key={s.item.id}
                                className="flex items-center justify-between gap-2 rounded bg-zinc-900/90 px-2 py-1"
                              >
                                <span className="truncate text-zinc-200">
                                  {s.item.name} <span className="font-mono text-zinc-500">×{s.qty}</span>
                                </span>
                                <button
                                  type="button"
                                  disabled={!currency?.barterOnly && myWallet < buyPrice}
                                  onClick={() => tradeWithNpcAction(npc.id, 'buy', s.item.id)}
                                  className="shrink-0 rounded border border-emerald-500/45 bg-emerald-500/15 px-2 py-0.5 font-mono font-bold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-35"
                                >
                                  {currency?.barterOnly ? 'Take' : `Buy ${currSym}${buyPrice}`}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Sell from Player Pack */}
                      {sellableGear.length > 0 && (
                        <div className="space-y-1">
                          <div className="font-semibold uppercase tracking-wider text-zinc-500">
                            Sell From Your Pack
                          </div>
                          {sellableGear.slice(0, 6).map((item) => {
                            const wanted = (npc.wantedTags ?? []).some((w) =>
                              item.tags.some((t) => t.toLowerCase().includes(w.toLowerCase()))
                            );
                            const sellPrice = currency?.barterOnly
                              ? 0
                              : computeNpcTradePrice({
                                  basePrice: estimateItemBaseValue(item),
                                  trust,
                                  persuasionLevel: myPersuasion,
                                  mode: 'sell',
                                  matchesWanted: wanted,
                                });
                            return (
                              <div
                                key={item.id}
                                className="flex items-center justify-between gap-2 rounded bg-zinc-900/70 px-2 py-1"
                              >
                                <span className="truncate text-zinc-300">
                                  {item.name}
                                  {wanted && (
                                    <span className="ml-1 text-[9px] text-amber-300">★ wanted</span>
                                  )}
                                </span>
                                <button
                                  type="button"
                                  disabled={!currency?.barterOnly && (npc.wallet ?? 0) < sellPrice}
                                  onClick={() => tradeWithNpcAction(npc.id, 'sell', item.id)}
                                  className="shrink-0 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono font-bold text-amber-200 hover:bg-amber-500/30 disabled:opacity-35"
                                >
                                  {currency?.barterOnly ? 'Gift' : `Sell ${currSym}${sellPrice}`}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Other Known NPCs Elsewhere on the Map */}
      {otherNpcs.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-zinc-800/85 bg-zinc-900/45 p-3 text-xs">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            <Users className="h-3 w-3 text-zinc-500" />
            NPCs Elsewhere ({otherNpcs.length})
          </div>
          <div className="space-y-1">
            {otherNpcs.map((npc) => {
              const locNode = world.campaignMap?.nodes.find(
                (n) => n.id === (npc.currentNodeId || npc.homeNodeId || npc.lastSeenNodeId)
              );
              return (
                <div
                  key={npc.id}
                  className="flex items-start justify-between gap-2 rounded-lg bg-zinc-950/75 px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0">
                      <div
                        className={`font-semibold ${
                          npc.alive ? 'text-zinc-200' : 'text-zinc-500 line-through'
                        }`}
                      >
                        {getNpcDisplayNameForActor(npc, myAccountId)}
                      </div>
                    <div className="truncate text-[10px] text-zinc-500">
                      {npc.role}
                      {locNode ? ` · at ${locNode.title}` : ''}
                    </div>
                  </div>
                  <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[9px] uppercase text-zinc-300">
                    {npc.alive ? npc.stance : 'deceased'}
                  </span>
                </div>
              );
            })}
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
              : world.gameMode === 'adventure'
                ? 'Adventure'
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
