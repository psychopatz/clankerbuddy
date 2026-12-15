import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  ChevronLeft,
  Flame,
  Footprints,
  Heart,
  MessageSquare,
  Send,
  Shield,
  Sparkles,
  Swords,
  Target,
  Users,
  Wand2,
  Zap,
} from 'lucide-react';
import { BODY_PART_CATALOG } from '../services/sim/body';
import { getActiveRoomEnemies } from '../services/sim/combat';
import { computeSkillCheckOdds } from '../services/sim/skillCheck';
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

type DeckSubmenu = 'root' | 'attack' | 'env' | 'stance' | 'item' | 'improvise';
type TargetZone = 'torso' | 'head' | 'limbs';

const ZONE_META: Record<TargetZone, { label: string; hint: string }> = {
  torso: { label: 'Torso', hint: 'Balanced' },
  head: { label: 'Head', hint: 'High Crit / Heavy' },
  limbs: { label: 'Limbs', hint: 'Stagger / Slow' },
};

/**
 * Unified Pokémon × Darkest Dungeon Tactical Battle Arena shared across BOTH
 * Overworld roaming encounters and Interior room combat.
 * - Speed-driven Initiative Track & Telegraphed Enemy Intents.
 * - Live PZ Anatomical Body Wounds displayed directly on player cards.
 * - Make-Everything Attack Deck: Physical Weapon Maneuvers + Target Zone + Scenario Spells/Tech/Abilities + Improvise.
 * - Clean 3-line Battle Exchange Log (no old Chronicle clutter or wasted space).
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
  const [targetZone, setTargetZone] = useState<TargetZone>('torso');
  const [improvDraft, setImprovDraft] = useState('');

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
  const primaryWeapon = ownedWeapons.find((w) => w.equipped) ?? ownedWeapons[0] ?? null;
  const ownedCombatItems = (myProfile?.gear ?? []).filter(
    (g) =>
      !g.clothing &&
      g.kind !== 'weapon' &&
      (g.kind === 'medical' || g.effect === 'heal' || g.effect === 'utility' || g.kind === 'consumable') &&
      (g.uses === undefined || g.uses > 0)
  );
  const allAbilities = myProfile?.abilities ?? [];
  const battleLog = (combat.combatLog && combat.combatLog.length > 0
    ? combat.combatLog
    : combat.lastExchangeSummary
      ? [combat.lastExchangeSummary]
      : []
  ).slice(-3);

  const dispatchBattleMove = (
    text: string,
    opts?: { usedItemId?: string; usedAbilityId?: string; forceRoll?: boolean }
  ) => {
    submitEntry('action', text, {
      forceRoll: opts?.forceRoll ?? false,
      targetLabel: activeTarget?.name,
      ...(opts?.usedItemId ? { usedItemId: opts.usedItemId } : {}),
      ...(opts?.usedAbilityId ? { usedAbilityId: opts.usedAbilityId } : {}),
    });
    setSubmenu('root');
    setImprovDraft('');
  };

  return (
    <div className="cb-animate-card bg-gradient-to-br from-rose-950/85 via-zinc-950/95 to-emerald-950/65 px-3.5 py-3">
      <div className="mx-auto max-w-4xl space-y-2.5">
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
                <span className="max-w-[96px] truncate">{slot.name}</span>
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
              const moraleVal = enemy.morale ?? (enemy.threatLevel === 3 ? 100 : enemy.threatLevel === 2 ? 85 : 75);
              const moraleMax = enemy.maxMorale ?? 100;
              const moralePct = Math.max(0, Math.min(100, Math.round((moraleVal / Math.max(1, moraleMax)) * 100)));
              const isComboOpen =
                combat.comboWindowTargetId === enemy.id ||
                isStaggered ||
                Boolean(enemy.statuses?.some((s) => s === 'staggered' || s === 'blinded' || s === 'exposed' || s === 'pinned'));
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
                  <div className="min-w-[165px] space-y-1">
                    {enemy.lastBark && (
                      <div className="max-w-[210px] truncate rounded-md border border-rose-400/30 bg-zinc-950/90 px-2 py-0.5 text-[10px] italic text-rose-200">
                        {enemy.lastBark}
                      </div>
                    )}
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
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[8.5px] uppercase text-amber-300/80">Morale</span>
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-900">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            moralePct <= 30 ? 'bg-amber-400' : 'bg-indigo-400'
                          }`}
                          style={{ width: `${moralePct}%` }}
                        />
                      </div>
                      <span className="font-mono text-[8.5px] text-zinc-400">{moraleVal}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 text-[10px]">
                      {isComboOpen && (
                        <span className="rounded bg-amber-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                          ⚡ COMBO OPEN (+18%)
                        </span>
                      )}
                      {(enemy.statuses ?? []).map((st) => (
                        <span
                          key={st}
                          className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[8.5px] font-semibold uppercase text-violet-200"
                        >
                          {st}
                        </span>
                      ))}
                      {!isStaggered && enemy.intent ? (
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

          {/* Bottom-Right: Party & Followers Platform (with Live PZ Body Wounds!) */}
          <div className="mt-3 flex flex-wrap items-end justify-end gap-2">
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
              const activeWounds = Object.entries(p.body?.parts ?? {})
                .flatMap(([partId, part]) =>
                  (part.wounds ?? []).map((w) => ({
                    id: w.id,
                    label: `${BODY_PART_CATALOG[partId as keyof typeof BODY_PART_CATALOG]?.label || partId} ${w.displayName || w.baseType}`,
                    bleeding: !w.bandaged && w.baseType !== 'fracture',
                    bandaged: w.bandaged,
                  }))
                )
                .slice(0, 2);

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
                  <div className="min-w-[136px] space-y-1">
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
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9px] text-zinc-400">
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
                      {activeWounds.map((w) => (
                        <span
                          key={w.id}
                          className={`rounded px-1 ${
                            w.bleeding
                              ? 'bg-rose-500/25 text-rose-200'
                              : w.bandaged
                                ? 'bg-emerald-500/15 text-emerald-200'
                                : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {w.bleeding ? '🩸' : w.bandaged ? '🩹' : '⚠️'} {w.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Compact Battle-Only Exchange Log (last 3 turns, zero old Chronicle clutter!) */}
        {battleLog.length > 0 && (
          <div className="space-y-1 rounded-xl border border-zinc-800/90 bg-zinc-950/85 px-3 py-2 text-[11px] leading-snug">
            {battleLog.map((line, i) => (
              <div
                key={i}
                className={i === battleLog.length - 1 ? 'font-medium text-zinc-100' : 'text-zinc-400'}
              >
                <span className="mr-1.5 font-mono text-[9px] text-rose-400/80">▸</span>
                {line}
              </div>
            ))}
          </div>
        )}

        {/* Pokémon-Style Tactical Command Deck + Environment Props + Parley + Live RPG % Odds */}
        {submenu === 'root' ? (
          (() => {
            const unusedProps = (combat.props ?? []).filter((p) => !p.used);
            const targetVuln = Boolean(
              activeTarget.stance === 'staggered' ||
                activeTarget.statuses?.some((s) => s === 'staggered' || s === 'blinded' || s === 'exposed' || s === 'pinned')
            );
            const atkOdds = myProfile
              ? computeSkillCheckOdds({
                  actor: myProfile,
                  skillId: 'combat',
                  schema: world.schema,
                  extraMods: [
                    ...(primaryWeapon?.bonus ? [{ label: primaryWeapon.name, delta: primaryWeapon.bonus * 7 }] : []),
                    ...(targetVuln ? [{ label: 'Follow-Up Combo', delta: 18 }] : []),
                  ],
                }).chance
              : 58;
            const parleyOdds = myProfile
              ? computeSkillCheckOdds({ actor: myProfile, skillId: 'persuasion', schema: world.schema }).chance
              : 55;
            const fleeOdds = myProfile
              ? computeSkillCheckOdds({ actor: myProfile, skillId: 'stealth', schema: world.schema }).chance
              : 58;
            return (
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-6">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setSubmenu('attack')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/55 bg-rose-950/60 px-2.5 py-2 text-xs font-bold text-rose-100 transition hover:bg-rose-900/75 disabled:opacity-45"
                >
                  <Swords className="h-3.5 w-3.5 text-rose-300" />
                  <span>Attack</span>
                  <span className="font-mono text-[9.5px] text-rose-300/90">{atkOdds}%</span>
                </button>
                <button
                  type="button"
                  disabled={busy || unusedProps.length === 0}
                  onClick={() => setSubmenu('env')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-orange-500/50 bg-orange-950/50 px-2.5 py-2 text-xs font-bold text-orange-100 transition hover:bg-orange-900/65 disabled:opacity-45"
                >
                  <Flame className="h-3.5 w-3.5 text-orange-300" />
                  <span>Props ({unusedProps.length})</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    dispatchBattleMove(`@parley Intimidate and pressure ${activeTarget.name} to stand down`)
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/50 bg-sky-950/50 px-2.5 py-2 text-xs font-bold text-sky-100 transition hover:bg-sky-900/65 disabled:opacity-45"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-sky-300" />
                  <span>Parley</span>
                  <span className="font-mono text-[9.5px] text-sky-300/90">{parleyOdds}%</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setSubmenu('stance')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/50 bg-amber-950/50 px-2.5 py-2 text-xs font-bold text-amber-100 transition hover:bg-amber-900/65 disabled:opacity-45"
                >
                  <Shield className="h-3.5 w-3.5 text-amber-300" />
                  <span>Stance</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setSubmenu('improvise')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-500/50 bg-violet-950/50 px-2.5 py-2 text-xs font-bold text-violet-100 transition hover:bg-violet-900/65 disabled:opacity-45"
                >
                  <Wand2 className="h-3.5 w-3.5 text-violet-300" />
                  <span>Stunt</span>
                </button>
                <div className="flex gap-1">
                  <button
                    type="button"
                    disabled={busy || ownedCombatItems.length === 0}
                    onClick={() => setSubmenu('item')}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-emerald-500/50 bg-emerald-950/50 px-2 py-2 text-[11px] font-bold text-emerald-100 transition hover:bg-emerald-900/65 disabled:opacity-45"
                    title="Use Combat Item"
                  >
                    <Backpack className="h-3.5 w-3.5 text-emerald-300" />
                    <span>{ownedCombatItems.length}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      dispatchBattleMove(`Disengage and flee from ${activeTarget.name} back toward safety`)
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-zinc-700 bg-zinc-900/85 px-2 py-2 text-[11px] font-bold text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-45"
                    title={`Flee (${fleeOdds}% odds)`}
                  >
                    <Footprints className="h-3.5 w-3.5 text-zinc-400" />
                    <span className="font-mono text-[9.5px]">{fleeOdds}%</span>
                  </button>
                </div>
              </div>
            );
          })()
        ) : (
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/90 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSubmenu('root')}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800"
              >
                <ChevronLeft className="h-3 w-3" /> Back
              </button>

              {submenu === 'attack' && (
                <div className="flex items-center gap-1 text-[10px]">
                  <Target className="h-3 w-3 text-rose-400" />
                  <span className="text-zinc-500">Zone:</span>
                  {(['torso', 'head', 'limbs'] as TargetZone[]).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setTargetZone(z)}
                      title={ZONE_META[z].hint}
                      className={`rounded-md border px-2 py-0.5 font-semibold transition ${
                        targetZone === z
                          ? 'border-rose-400/70 bg-rose-500/20 text-rose-100'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {ZONE_META[z].label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {submenu === 'attack' && (
              <div className="space-y-2">
                {/* Physical Maneuvers (Weapon or Unarmed) */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      dispatchBattleMove(
                        `Quick strike ${activeTarget.name} (Target: ${targetZone})${
                          primaryWeapon ? ` with ${primaryWeapon.name}` : ''
                        }`,
                        { usedItemId: primaryWeapon?.id }
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-950/50 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-900/70 disabled:opacity-45"
                  >
                    <Swords className="h-3 w-3 text-rose-300" />
                    Quick {primaryWeapon ? primaryWeapon.name : 'Jab'}
                    <span className="font-mono text-[9px] text-zinc-400">Balanced</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      dispatchBattleMove(
                        `Heavy power blow against ${activeTarget.name} (Target: ${targetZone})${
                          primaryWeapon ? ` with ${primaryWeapon.name}` : ''
                        }`,
                        { usedItemId: primaryWeapon?.id }
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-orange-500/50 bg-orange-950/50 px-2.5 py-1 text-[11px] font-semibold text-orange-100 hover:bg-orange-900/70 disabled:opacity-45"
                  >
                    💥 Heavy {primaryWeapon ? 'Cleave' : 'Blow'}
                    <span className="font-mono text-[9px] text-amber-300">+1 VIT</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      dispatchBattleMove(
                        `Limb sweep to cripple and stagger ${activeTarget.name} (Target: limbs)${
                          primaryWeapon ? ` with ${primaryWeapon.name}` : ''
                        }`,
                        { usedItemId: primaryWeapon?.id }
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-950/45 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-900/65 disabled:opacity-45"
                  >
                    ⚡ Limb Sweep
                    <span className="font-mono text-[9px] text-amber-300">Stagger</span>
                  </button>
                </div>

                {/* Custom Scenario Spells, Tech & Skills (Make-Everything Engine!) */}
                {allAbilities.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-1.5">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-violet-300/80">
                      Abilities / Magic:
                    </span>
                    {allAbilities.map((ab) => {
                      const meterVal =
                        ab.meterId && myProfile?.customMeters
                          ? (myProfile.customMeters[ab.meterId] ?? 0)
                          : Infinity;
                      const lacksMeter = Boolean(ab.meterId && ab.meterCost && meterVal < ab.meterCost);
                      const lacksStamina = ab.cost > (myProfile?.energy ?? 0);
                      const disabled = busy || lacksMeter || lacksStamina;
                      return (
                        <button
                          key={ab.id}
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            dispatchBattleMove(
                              `Cast ${ab.name} on ${activeTarget.name} (Target: ${targetZone})`,
                              { usedAbilityId: ab.id }
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-violet-500/50 bg-violet-950/55 px-2.5 py-1 text-[11px] font-semibold text-violet-100 hover:bg-violet-900/70 disabled:opacity-35"
                          title={
                            lacksMeter
                              ? `Not enough ${ab.meterId}`
                              : lacksStamina
                                ? 'Not enough Stamina'
                                : `${ab.name} (+${ab.bonus})`
                          }
                        >
                          {ab.icon ? (
                            <SchemaIcon icon={ab.icon} alt={ab.name} sizePx={13} />
                          ) : (
                            <Sparkles className="h-3 w-3 text-violet-300" />
                          )}
                          {ab.name}
                          {ab.combatEffectKind === 'aoe' && (
                            <span className="rounded bg-rose-500/25 px-1 font-mono text-[8px] text-rose-200">
                              AoE
                            </span>
                          )}
                          {ab.combatEffectKind === 'drain' && (
                            <span className="rounded bg-emerald-500/25 px-1 font-mono text-[8px] text-emerald-200">
                              Drain
                            </span>
                          )}
                          {ab.cost > 0 && (
                            <span className="font-mono text-[9px] text-sky-300">-{ab.cost}⚡</span>
                          )}
                          {ab.meterId && ab.meterCost ? (
                            <span className="font-mono text-[9px] text-violet-300">
                              -{ab.meterCost} {ab.meterId}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {submenu === 'env' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(combat.props ?? [])
                  .filter((p) => !p.used)
                  .map((prop) => (
                    <button
                      key={prop.id}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        dispatchBattleMove(`@prop:${prop.id} ${prop.verb} ${prop.label} against ${activeTarget.name}`)
                      }
                      className="inline-flex flex-col items-start rounded-lg border border-orange-500/50 bg-orange-950/45 px-2.5 py-1.5 text-left transition hover:bg-orange-900/65 disabled:opacity-45"
                    >
                      <span className="text-[11px] font-bold text-orange-100">
                        {prop.verb}: {prop.label}
                      </span>
                      <span className="text-[9.5px] text-orange-300/80">{prop.hint}</span>
                    </button>
                  ))}
              </div>
            )}

            {submenu === 'stance' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    dispatchBattleMove(
                      `Brace in Guard against ${activeTarget.name} (+1 Momentum, halve damage)`,
                      { forceRoll: false }
                    )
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
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-950/55 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-900/65 disabled:opacity-45"
                >
                  <Sparkles className="h-3 w-3 text-amber-300" />
                  Stagger / Interrupt
                </button>
              </div>
            )}

            {submenu === 'item' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {ownedCombatItems.map((it) => (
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

            {submenu === 'improvise' && (
              <div className="space-y-1.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = improvDraft.trim();
                    if (!clean || busy) return;
                    dispatchBattleMove(`@stunt ${clean}`);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={improvDraft}
                    onChange={(e) => setImprovDraft(e.target.value)}
                    placeholder={`Agentic Stunt: kick crates, blind with dust, bluff/bribe ${activeTarget.name}...`}
                    className="min-w-0 flex-1 rounded-lg border border-violet-500/45 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-violet-400 focus:outline-none"
                    autoFocus
                  />
                  <button
                    type="submit"
                    disabled={busy || !improvDraft.trim()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-violet-500 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-violet-400 disabled:opacity-40"
                  >
                    <Send className="h-3 w-3" />
                    Execute Stunt
                  </button>
                </form>
                <div className="flex flex-wrap gap-1 text-[10px]">
                  {[
                    `Kick debris into ${activeTarget.name}'s eyes`,
                    `Bluff that armed reinforcements are outside`,
                    `Shove ${activeTarget.name} off-balance into cover`,
                  ].map((idea) => (
                    <button
                      key={idea}
                      type="button"
                      onClick={() => setImprovDraft(idea)}
                      className="rounded-md border border-violet-500/30 bg-violet-950/35 px-2 py-0.5 text-violet-200 hover:bg-violet-900/50"
                    >
                      {idea}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
