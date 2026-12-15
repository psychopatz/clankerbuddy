import { AlertTriangle, Heart, Shield, Sparkles, Swords, Users, Zap } from 'lucide-react';
import { computeCoopRoomBonus, getPlayerNode } from '../services/sim/worldGraph';
import { useRpgStore } from '../store/useRpgStore';
import { SchemaIcon } from './SchemaIcon';

/**
 * JRPG / Pokémon-style Tactical Battle Stage Banner pinned above the Story Feed
 * whenever `world.combat?.active` is true.
 */
export function CombatStageBanner() {
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const combat = world?.combat;

  if (!world || !combat?.active) return null;

  const node = world.campaignMap?.nodes.find((n) => n.id === combat.nodeId);
  const enemies = (node?.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);
  const coop = computeCoopRoomBonus(participants, combat.nodeId, world.npcs);
  const combatantsInRoom = Object.values(participants).filter((p) => {
    if (p.body?.deceased) return false;
    const pNode = getPlayerNode(world.campaignMap, p);
    return !pNode || pNode.id === combat.nodeId;
  });

  return (
    <div className="cb-animate-card shrink-0 border-b border-rose-500/35 bg-gradient-to-r from-rose-950/90 via-zinc-950/95 to-amber-950/85 px-3.5 py-2.5 shadow-lg backdrop-blur-md">
      <div className="mx-auto max-w-5xl space-y-2">
        {/* Top Combat Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-200">
              <Swords className="h-3 w-3 animate-pulse text-rose-400" />
              Battle · Round {combat.round}
            </span>
            {node && (
              <span className="font-semibold text-zinc-200">{node.title}</span>
            )}
          </div>
          {coop.bonus > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200">
              <Users className="h-3 w-3 text-emerald-400" />
              Co-Op Flanking +{coop.bonus}
            </span>
          )}
        </div>

        {/* Enemy Side + Party Side */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {/* Enemy Cards */}
          <div className="space-y-1.5">
            {enemies.map((enemy) => {
              const pct = Math.max(0, Math.min(100, Math.round((enemy.vitality / Math.max(1, enemy.maxVitality)) * 100)));
              const isStaggered = enemy.stance === 'staggered';
              return (
                <div
                  key={enemy.id}
                  className="flex items-center gap-2.5 rounded-lg border border-rose-500/35 bg-zinc-950/80 px-2.5 py-1.5"
                >
                  {enemy.spriteDataUrl ? (
                    <img
                      src={enemy.spriteDataUrl}
                      alt={enemy.name}
                      className="h-11 w-11 shrink-0 rounded-lg border border-rose-500/45 object-cover shadow-sm"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-rose-500/35 bg-rose-950/50 text-xl">
                      {enemy.icon ? (
                        <SchemaIcon icon={enemy.icon} sizePx={24} />
                      ) : (
                        <Swords className="h-5 w-5 text-rose-400" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-bold text-rose-100">{enemy.name}</span>
                      <span className="shrink-0 font-mono text-[10px] font-bold text-rose-300">
                        VIT {enemy.vitality}/{enemy.maxVitality}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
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
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-sky-200">
                          Staggered
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Party Combatants */}
          <div className="flex flex-col justify-between gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/75 px-2.5 py-1.5">
            <div className="flex flex-wrap gap-1.5">
              {combatantsInRoom.map((p) => {
                const guarding = combat.guardingAccountIds.includes(p.accountId);
                const momentum = combat.momentumByAccount[p.accountId] ?? 0;
                return (
                  <div
                    key={p.accountId}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px]"
                  >
                    <span className="font-semibold text-zinc-100">{p.name}</span>
                    <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-rose-300">
                      <Heart className="h-2.5 w-2.5" />
                      {Math.round(p.body?.overallHealth ?? p.hp)}/{p.maxHp}
                    </span>
                    {guarding && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1 py-0.5 font-mono text-[9px] font-bold text-sky-200">
                        <Shield className="h-2.5 w-2.5" />
                        Guard
                      </span>
                    )}
                    {momentum > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                        <Zap className="h-2.5 w-2.5" />+{momentum}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            {combat.lastExchangeSummary && (
              <div className="flex items-center gap-1 text-[10px] text-zinc-400">
                <Sparkles className="h-2.5 w-2.5 shrink-0 text-amber-400" />
                <span className="truncate">{combat.lastExchangeSummary}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
