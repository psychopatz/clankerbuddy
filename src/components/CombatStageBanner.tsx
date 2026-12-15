import { useState } from 'react';
import {
  AlertTriangle,
  Footprints,
  Heart,
  Shield,
  Sparkles,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import { getFollowersOfAccount } from '../services/sim/npcs';
import { computeCoopRoomBonus, getPlayerNode } from '../services/sim/worldGraph';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import { SchemaIcon } from './SchemaIcon';
import {
  EnemySpriteSvg,
  FollowerTokenSvg,
  PlayerTokenSvg,
  StageSpriteDefs,
} from './stage/sprites';

/**
 * Unified Pokémon-style Tactical Battle Arena shared across ALL game modes
 * (Round-Robin, Freeform, and Adventure) whenever `world.combat?.active` is true.
 * - Opposing enemies stand on the Top-Left platform (click to target).
 * - Your party & followers stand on the Bottom-Right platform.
 * - Quick tactical moves dispatch directly into the unified `submitEntry` pipeline.
 */
export function CombatStageBanner() {
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const activeAccount = useRpgStore(getActiveAccount);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const [selectedEnemyId, setSelectedEnemyId] = useState<string | null>(null);

  const combat = world?.combat;
  if (!world || !combat?.active) return null;

  const node = world.campaignMap?.nodes.find((n) => n.id === combat.nodeId);
  const enemies = (node?.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);
  if (enemies.length === 0) return null;

  const myAccountId = activeAccount?.id || selfPeerId;
  const coop = computeCoopRoomBonus(participants, combat.nodeId, world.npcs);
  const combatantsInRoom = Object.values(participants).filter((p) => {
    if (p.body?.deceased) return false;
    const pNode = getPlayerNode(world.campaignMap, p);
    return !pNode || pNode.id === combat.nodeId;
  });
  const followersInRoom = myAccountId ? getFollowersOfAccount(world.npcs, myAccountId) : [];

  const activeTarget =
    enemies.find((e) => e.id === selectedEnemyId) ?? enemies[0];
  const busy = aiStatus.state === 'generating' || aiStatus.state === 'queued';

  return (
    <div className="cb-animate-card shrink-0 border-b border-rose-500/40 bg-gradient-to-br from-rose-950/90 via-zinc-950/95 to-emerald-950/70 px-3 py-2.5 shadow-2xl backdrop-blur-md">
      <div className="mx-auto max-w-4xl space-y-2">
        {/* Arena Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/55 bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-200">
              <Swords className="h-3 w-3 animate-pulse text-rose-400" />
              Battle · Round {combat.round}
            </span>
            {node && (
              <span className="font-semibold text-zinc-200">{node.title}</span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {coop.bonus > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200">
                <Users className="h-3 w-3 text-emerald-400" />
                Co-Op Flanking +{coop.bonus}
              </span>
            )}
          </div>
        </div>

        {/* Pokémon-Style Diagonal Arena: Enemies Top-Left, Party Bottom-Right */}
        <div className="relative overflow-hidden rounded-2xl border border-zinc-800/90 bg-[radial-gradient(ellipse_at_25%_25%,rgba(244,63,94,0.16),transparent_55%),radial-gradient(ellipse_at_78%_80%,rgba(16,185,129,0.16),transparent_55%),linear-gradient(180deg,rgba(9,9,11,0.92),rgba(24,24,27,0.94))] p-3">
          {/* Top-Left: Opposing Enemy Platform */}
          <div className="flex flex-wrap items-start justify-start gap-2.5">
            {enemies.map((enemy) => {
              const pct = Math.max(
                0,
                Math.min(100, Math.round((enemy.vitality / Math.max(1, enemy.maxVitality)) * 100))
              );
              const isSelected = enemy.id === activeTarget?.id;
              const isStaggered = enemy.stance === 'staggered';
              return (
                <button
                  key={enemy.id}
                  type="button"
                  onClick={() => setSelectedEnemyId(enemy.id)}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-left transition ${
                    isSelected
                      ? 'border-rose-400/80 bg-rose-950/55 shadow-lg shadow-rose-950/50 ring-1 ring-rose-400/40'
                      : 'border-rose-500/30 bg-zinc-950/75 hover:border-rose-400/50'
                  }`}
                >
                  {/* Animated Enemy Battle Pad & Sprite */}
                  <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
                    <div className="absolute bottom-0.5 h-3.5 w-12 rounded-full bg-rose-500/25 blur-[2px]" />
                    {enemy.spriteDataUrl ? (
                      <img
                        src={enemy.spriteDataUrl}
                        alt={enemy.name}
                        className="relative h-12 w-12 rounded-lg border border-rose-500/45 object-cover shadow-md"
                      />
                    ) : enemy.icon ? (
                      <div className="relative flex h-12 w-12 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-950/60">
                        <SchemaIcon icon={enemy.icon} sizePx={28} />
                      </div>
                    ) : (
                      <svg viewBox="0 0 36 36" className="relative h-14 w-14">
                        <StageSpriteDefs />
                        <EnemySpriteSvg color="#f43f5e" />
                      </svg>
                    )}
                  </div>

                  {/* Enemy Nameplate & Telegraphed Intent */}
                  <div className="min-w-[155px] max-w-[210px]">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-bold text-rose-100">{enemy.name}</span>
                      <span className="shrink-0 font-mono text-[10px] font-bold text-rose-300">
                        VIT {enemy.vitality}/{enemy.maxVitality}
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[10px]">
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                        {enemy.intent?.label || 'Preparing attack'}
                      </span>
                      {isStaggered && (
                        <span className="rounded bg-sky-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-sky-200">
                          Staggered
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Bottom-Right: Party & Followers Platform */}
          <div className="mt-3 flex flex-wrap items-end justify-end gap-2">
            {followersInRoom.slice(0, 2).map((f) => (
              <div
                key={`fol-${f.id}`}
                className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-zinc-950/80 px-2.5 py-1.5"
              >
                <svg viewBox="0 0 36 36" className="h-10 w-10 shrink-0">
                  <StageSpriteDefs />
                  <FollowerTokenSvg role={f.role} />
                </svg>
                <div className="text-[11px]">
                  <div className="font-semibold text-emerald-200">{f.name}</div>
                  <div className="font-mono text-[9px] uppercase text-emerald-400/80">
                    Ally · {f.role}
                  </div>
                </div>
              </div>
            ))}

            {combatantsInRoom.map((p) => {
              const guarding = combat.guardingAccountIds.includes(p.accountId);
              const momentum = combat.momentumByAccount[p.accountId] ?? 0;
              const curHp = Math.round(p.body?.overallHealth ?? p.hp);
              const hpPct = Math.max(0, Math.min(100, Math.round((curHp / Math.max(1, p.maxHp)) * 100)));
              const isMe = p.accountId === myAccountId;
              return (
                <div
                  key={p.accountId}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 ${
                    isMe
                      ? 'border-amber-400/60 bg-zinc-900/95 shadow-lg shadow-black/50'
                      : 'border-zinc-700/80 bg-zinc-950/85'
                  }`}
                >
                  <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
                    <div className="absolute bottom-0 h-3 w-10 rounded-full bg-emerald-500/25 blur-[2px]" />
                    <svg viewBox="0 0 36 36" className="relative h-12 w-12">
                      <StageSpriteDefs />
                      <PlayerTokenSvg
                        color={p.color || '#f59e0b'}
                        initial={(p.name || 'P').slice(0, 1).toUpperCase()}
                        facing="left"
                      />
                    </svg>
                  </div>
                  <div className="min-w-[130px]">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-bold text-zinc-100">
                        {p.name}
                        {isMe && <span className="ml-1 text-[9px] text-amber-300">(You)</span>}
                      </span>
                      <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-rose-300">
                        <Heart className="h-2.5 w-2.5" />
                        {curHp}/{p.maxHp}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[10px]">
                      <span className="inline-flex items-center gap-0.5 font-mono text-sky-300">
                        <Zap className="h-2.5 w-2.5" />
                        {p.energy}/{p.maxEnergy} ST
                      </span>
                      <div className="flex items-center gap-1">
                        {guarding && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1 py-0.5 text-[9px] font-semibold text-sky-200">
                            <Shield className="h-2.5 w-2.5" /> Guard
                          </span>
                        )}
                        {momentum > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                            <Sparkles className="h-2.5 w-2.5" /> +{momentum}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Unified Quick Tactical Command Strip (Dispatches directly into submitEntry) */}
        {activeTarget && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  submitEntry('action', `Strike ${activeTarget.name}`, {
                    targetLabel: activeTarget.name,
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/55 bg-rose-500/20 px-2.5 py-1 font-bold text-rose-100 transition hover:bg-rose-500/30 disabled:opacity-40"
              >
                <Swords className="h-3.5 w-3.5 text-rose-300" />
                Strike {activeTarget.name.slice(0, 18)}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  submitEntry('action', `Feint and stagger ${activeTarget.name}`, {
                    targetLabel: activeTarget.name,
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                Stagger
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => submitEntry('action', 'Guard and brace for impact')}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/45 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-100 transition hover:bg-sky-500/25 disabled:opacity-40"
              >
                <Shield className="h-3.5 w-3.5 text-sky-300" />
                Guard
              </button>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => submitEntry('action', 'Disengage and flee the battle')}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-semibold text-zinc-300 transition hover:border-zinc-600 hover:text-zinc-100 disabled:opacity-40"
            >
              <Footprints className="h-3.5 w-3.5" />
              Flee
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
