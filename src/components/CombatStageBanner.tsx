import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  ChevronLeft,
  Footprints,
  Heart,
  Shield,
  Sparkles,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import { getActiveRoomEnemies } from '../services/sim/combat';
import { getFollowersOfAccount } from '../services/sim/npcs';
import {
  computeEnemyInitiativeSpeed,
  computeNpcInitiativeSpeed,
  computePlayerInitiativeSpeed,
} from '../services/sim/primitives';
import { computeCoopRoomBonus, getPlayerNode } from '../services/sim/worldGraph';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import { SchemaIcon } from './SchemaIcon';
import {
  EnemySpriteSvg,
  FollowerTokenSvg,
  PlayerTokenSvg,
  StageSpriteDefs,
} from './stage/sprites';

type DeckSubmenu = 'root' | 'attack' | 'stance' | 'item';

/**
 * Unified Pokémon × Darkest Dungeon Tactical Battle Arena shared across BOTH
 * Overworld roaming encounters and Interior room combat.
 * - Top: Speed-driven Initiative Track & Co-Op Flanking status.
 * - Top-Left Platform: Opposing enemies with telegraphed next intents (click to target).
 * - Bottom-Right Platform: Party & Followers with HP / Stamina / Guard / Momentum badges.
 * - Bottom Deck: Crisp 2×2 Pokémon-style Command Menu (Attack / Stance / Item / Flee).
 */
export function CombatStageBanner() {
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const activeAccount = useRpgStore(getActiveAccount);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const [selectedEnemyId, setSelectedEnemyId] = useState<string | null>(null);
  const [submenu, setSubmenu] = useState<DeckSubmenu>('root');

  const combat = world?.combat;
  const enemies = useMemo(
    () => (world && combat?.active ? getActiveRoomEnemies(world, combat.nodeId) : []),
    [world, combat]
  );

  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;

  const combatantsInBattle = useMemo(() => {
    if (!world || !combat?.active) return [];
    return Object.values(participants).filter((p) => {
      if (p.body?.deceased) return false;
      if (combat.isOverworld) {
        if (p.accountId === myAccountId) return true;
        if (p.spatialPos?.mode !== 'overworld') return false;
        const myPos = myProfile?.spatialPos;
        if (!myPos) return true;
        return Math.abs(p.spatialPos.x - myPos.x) + Math.abs(p.spatialPos.y - myPos.y) <= 4;
      }
      const pNode = getPlayerNode(world.campaignMap, p);
      return !pNode || pNode.id === combat.nodeId;
    });
  }, [world, combat, participants, myAccountId, myProfile?.spatialPos]);

  const followersInBattle = useMemo(
    () => (world && myAccountId ? getFollowersOfAccount(world.npcs, myAccountId) : []),
    [world, myAccountId]
  );

  // Speed-driven Darkest Dungeon Initiative Track
  const initiativeOrder = useMemo(() => {
    if (!combat?.active) return [];
    const slots: { id: string; name: string; kind: 'player' | 'enemy' | 'ally'; speed: number }[] = [];
    const r1BonusPlayer = combat.round === 1 && combat.initiator === 'player' ? 2 : 0;
    const r1BonusEnemy = combat.round === 1 && combat.initiator === 'enemy_ambush' ? 2 : 0;

    for (const p of combatantsInBattle) {
      const spd = computePlayerInitiativeSpeed(p).initiative + r1BonusPlayer;
      slots.push({ id: p.accountId, name: p.name, kind: 'player', speed: spd });
    }
    for (const f of followersInBattle) {
      slots.push({
        id: f.id,
        name: f.name,
        kind: 'ally',
        speed: computeNpcInitiativeSpeed(f) + r1BonusPlayer,
      });
    }
    for (const e of enemies) {
      const baseSpd = computeEnemyInitiativeSpeed(e) + (e.stance === 'staggered' ? -3 : 0) + r1BonusEnemy;
      slots.push({ id: e.id, name: e.name, kind: 'enemy', speed: Math.max(1, baseSpd) });
    }
    return slots.sort((a, b) => b.speed - a.speed);
  }, [combat, combatantsInBattle, followersInBattle, enemies]);

  if (!world || !combat?.active || enemies.length === 0) return null;

  const node = combat.isOverworld
    ? null
    : world.campaignMap?.nodes.find((n) => n.id === combat.nodeId);
  const coop = combat.isOverworld
    ? {
        bonus: Math.max(0, Math.min(2, combatantsInBattle.length + followersInBattle.length - 1)),
      }
    : computeCoopRoomBonus(participants, combat.nodeId, world.npcs);

  const activeTarget = enemies.find((e) => e.id === selectedEnemyId) ?? enemies[0];
  const busy = aiStatus.state === 'generating' || aiStatus.state === 'queued';

  const ownedWeapons = (myProfile?.gear ?? []).filter(
    (g) => g.kind === 'weapon' && (g.uses === undefined || g.uses > 0)
  );
  const ownedCombatItems = (myProfile?.gear ?? []).filter(
    (g) =>
      !g.clothing &&
      g.kind !== 'weapon' &&
      (g.kind === 'medical' || g.effect === 'heal' || g.effect === 'utility' || g.kind === 'consumable') &&
      (g.uses === undefined || g.uses > 0)
  );
  const ownedAbilities = (myProfile?.abilities ?? []).filter(
    (a) => a.cost <= (myProfile?.energy ?? 0)
  );

  const dispatchBattleMove = (
    text: string,
    opts?: { usedItemId?: string; usedAbilityId?: string; forceRoll?: boolean }
  ) => {
    submitEntry('action', text, {
      forceRoll: opts?.forceRoll ?? true,
      targetLabel: activeTarget?.name,
      ...(opts?.usedItemId ? { usedItemId: opts.usedItemId } : {}),
      ...(opts?.usedAbilityId ? { usedAbilityId: opts.usedAbilityId } : {}),
    });
    setSubmenu('root');
  };

  return (
    <div className="cb-animate-card shrink-0 border-b border-rose-500/40 bg-gradient-to-br from-rose-950/90 via-zinc-950/95 to-emerald-950/70 px-3 py-2.5 shadow-2xl backdrop-blur-md">
      <div className="mx-auto max-w-4xl space-y-2">
        {/* Arena Header + Initiative Track */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/55 bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-200">
              <Swords className="h-3 w-3 animate-pulse text-rose-400" />
              {combat.isOverworld ? 'Overworld Clash' : 'Battle'} · R{combat.round}
            </span>
            <span className="font-semibold text-zinc-200">
              {combat.isOverworld ? 'Wilds Encounter' : node?.title || 'Combat'}
            </span>
            {combat.round === 1 && combat.initiator === 'player' && (
              <span className="rounded-full border border-emerald-400/45 bg-emerald-500/20 px-2 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
                ⚡ Surprise Ambush (+2 SPD)
              </span>
            )}
            {combat.round === 1 && combat.initiator === 'enemy_ambush' && (
              <span className="rounded-full border border-rose-400/45 bg-rose-500/20 px-2 py-0.5 font-mono text-[9px] font-bold text-rose-200">
                ⚠️ Ambushed
              </span>
            )}
          </div>
          {coop.bonus > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200">
              <Users className="h-3 w-3 text-emerald-400" />
              Co-Op Flanking +{coop.bonus}
            </span>
          )}
        </div>

        {/* Speed-Driven Initiative Ribbon */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[10px] [scrollbar-width:none]">
          <span className="shrink-0 font-mono text-[9px] font-bold uppercase tracking-wider text-zinc-500">
            ⚡ Turn Order:
          </span>
          {initiativeOrder.map((slot, idx) => (
            <span key={slot.id} className="inline-flex shrink-0 items-center gap-1">
              {idx > 0 && <span className="text-zinc-600">→</span>}
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${
                  slot.kind === 'enemy'
                    ? 'border-rose-500/45 bg-rose-950/50 text-rose-200'
                    : slot.kind === 'ally'
                      ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
                      : slot.id === myAccountId
                        ? 'border-amber-400/60 bg-amber-500/20 font-semibold text-amber-100'
                        : 'border-sky-500/40 bg-sky-950/40 text-sky-200'
                }`}
              >
                <span className="truncate max-w-[96px]">{slot.name}</span>
                <span className="font-mono text-[9px] opacity-75">⚡{slot.speed}</span>
              </span>
            </span>
          ))}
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
                      ? 'border-rose-400/80 bg-rose-950/55 shadow-[0_0_18px_rgba(244,63,94,0.22)]'
                      : 'border-zinc-800 bg-zinc-950/75 hover:border-rose-500/45'
                  }`}
                >
                  <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-zinc-900/90">
                    {enemy.icon ? (
                      <SchemaIcon icon={enemy.icon} alt={enemy.name} sizePx={30} />
                    ) : (
                      <svg viewBox="0 0 36 36" className="h-10 w-10">
                        <StageSpriteDefs />
                        <EnemySpriteSvg color="#f43f5e" />
                      </svg>
                    )}
                    {isSelected && (
                      <span className="absolute -top-1.5 -right-1.5 rounded-full bg-rose-500 px-1 font-mono text-[8px] font-bold text-white">
                        TGT
                      </span>
                    )}
                  </div>
                  <div className="min-w-[140px] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-rose-100">{enemy.name}</span>
                      <span className="font-mono text-[10px] font-bold text-rose-300">
                        {enemy.vitality}/{enemy.maxVitality} VIT
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-rose-600 to-rose-400 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      {isStaggered ? (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                          ⚡ STAGGERED
                        </span>
                      ) : enemy.intent ? (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-950/80 px-1.5 py-0.5 text-[9.5px] font-medium text-rose-200">
                          <AlertTriangle className="h-2.5 w-2.5 text-amber-400" />
                          Next: {enemy.intent.label}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Center Exchange Recap */}
          {combat.lastExchangeSummary && (
            <div className="my-2 rounded-lg border border-zinc-800/80 bg-zinc-950/75 px-2.5 py-1.5 text-[11px] leading-snug text-zinc-300">
              {combat.lastExchangeSummary}
            </div>
          )}

          {/* Bottom-Right: Party & Followers Platform */}
          <div className="mt-1 flex flex-wrap items-end justify-end gap-2">
            {followersInBattle.map((f) => (
              <div
                key={f.id}
                className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-950/35 px-2.5 py-1.5 text-[10px]"
              >
                <svg viewBox="0 0 36 36" className="h-7 w-7 shrink-0">
                  <StageSpriteDefs />
                  <FollowerTokenSvg role={f.role} />
                </svg>
                <div>
                  <div className="font-semibold text-emerald-100">{f.name}</div>
                  <div className="font-mono text-[9px] text-emerald-300/80">{f.role} · Ally</div>
                </div>
              </div>
            ))}

            {combatantsInBattle.map((p) => {
              const hp = Math.round(p.body?.overallHealth ?? p.hp);
              const hpPct = Math.max(0, Math.min(100, Math.round((hp / Math.max(1, p.maxHp)) * 100)));
              const guarding = combat.guardingAccountIds.includes(p.accountId);
              const momentum = combat.momentumByAccount[p.accountId] ?? 0;
              return (
                <div
                  key={p.accountId}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-1.5 ${
                    p.accountId === myAccountId
                      ? 'border-amber-400/55 bg-zinc-900/90'
                      : 'border-sky-500/40 bg-zinc-900/75'
                  }`}
                >
                  <svg viewBox="0 0 36 36" className="h-9 w-9 shrink-0">
                    <StageSpriteDefs />
                    <PlayerTokenSvg
                      color={p.color || '#f59e0b'}
                      initial={(p.name || 'P').slice(0, 1).toUpperCase()}
                      facing="up"
                    />
                  </svg>
                  <div className="min-w-[116px] space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-zinc-100">{p.name}</span>
                      <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-emerald-300">
                        <Heart className="h-2.5 w-2.5 text-rose-400" />
                        {hp}/{p.maxHp}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-950">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          hpPct <= 30 ? 'bg-rose-500' : hpPct <= 60 ? 'bg-amber-400' : 'bg-emerald-400'
                        }`}
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5 font-mono text-[9px] text-zinc-400">
                      <span className="inline-flex items-center gap-0.5 text-sky-300">
                        <Zap className="h-2.5 w-2.5" />
                        {p.energy}/{p.maxEnergy}
                      </span>
                      {guarding && (
                        <span className="rounded bg-sky-500/20 px-1 text-sky-200">🛡️ Guard</span>
                      )}
                      {momentum > 0 && (
                        <span className="rounded bg-amber-500/20 px-1 text-amber-200">
                          +{momentum} Mom
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Pokémon-Style 2×2 Tactical Command Deck */}
        {submenu === 'root' ? (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => setSubmenu('attack')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/55 bg-rose-950/60 px-3 py-2 text-xs font-bold text-rose-100 transition hover:bg-rose-900/75 disabled:opacity-45"
            >
              <Swords className="h-3.5 w-3.5 text-rose-300" />
              Attack
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setSubmenu('stance')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/50 bg-amber-950/50 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-amber-900/65 disabled:opacity-45"
            >
              <Shield className="h-3.5 w-3.5 text-amber-300" />
              Stance
            </button>
            <button
              type="button"
              disabled={busy || ownedCombatItems.length === 0}
              onClick={() => setSubmenu('item')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-950/50 px-3 py-2 text-xs font-bold text-emerald-100 transition hover:bg-emerald-900/65 disabled:opacity-45"
            >
              <Backpack className="h-3.5 w-3.5 text-emerald-300" />
              Item ({ownedCombatItems.length})
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                dispatchBattleMove(`Disengage and flee from ${activeTarget.name} back toward safety`)
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900/85 px-3 py-2 text-xs font-bold text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-45"
            >
              <Footprints className="h-3.5 w-3.5 text-zinc-400" />
              Flee
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/90 p-2">
            <button
              type="button"
              onClick={() => setSubmenu('root')}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800"
            >
              <ChevronLeft className="h-3 w-3" /> Back
            </button>

            {submenu === 'attack' && (
              <>
                {ownedWeapons.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      dispatchBattleMove(`Strike ${activeTarget.name} with ${w.name}`, {
                        usedItemId: w.id,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/50 bg-rose-950/55 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-900/70 disabled:opacity-45"
                  >
                    <Swords className="h-3 w-3 text-rose-300" />
                    {w.name}
                    {w.bonus ? <span className="font-mono text-[9px] text-amber-300">+{w.bonus}</span> : null}
                  </button>
                ))}
                {ownedAbilities.map((ab) => (
                  <button
                    key={ab.id}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      dispatchBattleMove(`Use ${ab.name} against ${activeTarget.name}`, {
                        usedAbilityId: ab.id,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-violet-500/50 bg-violet-950/55 px-2.5 py-1 text-[11px] font-semibold text-violet-100 hover:bg-violet-900/70 disabled:opacity-45"
                  >
                    <Sparkles className="h-3 w-3 text-violet-300" />
                    {ab.name}
                    <span className="font-mono text-[9px] text-sky-300">-{ab.cost}⚡</span>
                  </button>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    dispatchBattleMove(`Strike ${activeTarget.name} with a fierce close-quarters attack`)
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:border-rose-500/45 hover:text-rose-100 disabled:opacity-45"
                >
                  Unarmed Strike
                </button>
              </>
            )}

            {submenu === 'stance' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    dispatchBattleMove(`Brace in Guard against ${activeTarget.name} (+1 Momentum, halve damage)`, {
                      forceRoll: false,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-500/50 bg-sky-950/55 px-2.5 py-1 text-[11px] font-semibold text-sky-100 hover:bg-sky-900/70 disabled:opacity-45"
                >
                  <Shield className="h-3 w-3 text-sky-300" />
                  Guard (Halve Damage +1 Mom)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    dispatchBattleMove(
                      `Execute a tactical shove to stagger ${activeTarget.name} and interrupt their attack`
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-950/55 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-900/70 disabled:opacity-45"
                >
                  <Sparkles className="h-3 w-3 text-amber-300" />
                  Stagger / Interrupt
                </button>
              </>
            )}

            {submenu === 'item' &&
              ownedCombatItems.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    dispatchBattleMove(`Use ${it.name} mid-combat`, {
                      usedItemId: it.id,
                      forceRoll: false,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-950/55 px-2.5 py-1 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-900/70 disabled:opacity-45"
                >
                  <Backpack className="h-3 w-3 text-emerald-300" />
                  {it.name}
                  {it.uses !== undefined && (
                    <span className="font-mono text-[9px] text-amber-300">×{it.uses}</span>
                  )}
                </button>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
