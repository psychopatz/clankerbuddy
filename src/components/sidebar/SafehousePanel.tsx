import { useState } from 'react';
import { Hammer, Home, Moon, Package, Shield, Wrench } from 'lucide-react';
import type { CampaignMapNode, CharacterProfile, WorldConfig } from '../../types/rpg';
import {
  computeRoomFacilityModifiers,
  getActiveFacilityCatalog,
} from '../../services/sim/safehouse';
import { useRpgStore } from '../../store/useRpgStore';
import { SchemaIcon } from '../SchemaIcon';

interface SafehousePanelProps {
  world: WorldConfig;
  node: CampaignMapNode;
  actor: CharacterProfile | undefined;
  disabled?: boolean;
}

export function SafehousePanel({ world, node, actor, disabled }: SafehousePanelProps) {
  const claimSafehouseAction = useRpgStore((s) => s.claimSafehouseAction);
  const repairSafehouseAction = useRpgStore((s) => s.repairSafehouseAction);
  const buildFacilityAction = useRpgStore((s) => s.buildFacilityAction);
  const trackFacilityPartAction = useRpgStore((s) => s.trackFacilityPartAction);
  const stashDepositAction = useRpgStore((s) => s.stashDepositAction);
  const stashWithdrawAction = useRpgStore((s) => s.stashWithdrawAction);
  const stashAllMaterialsAction = useRpgStore((s) => s.stashAllMaterialsAction);
  const sleepInSafehouseAction = useRpgStore((s) => s.sleepInSafehouseAction);

  const [subView, setSubView] = useState<'overview' | 'facilities' | 'stash'>('overview');

  if (!actor) return null;

  const catalog = getActiveFacilityCatalog(world.schema);
  const curSym = world.schema?.currency?.symbol || '$';
  const base = node.base;
  const hasHostiles = (node.enemies ?? []).some((e) => !e.defeated && e.vitality > 0);
  const canClaim = !base && node.shelter !== 'outdoor' && !hasHostiles && Boolean(node.cleared || node.kind === 'camp');

  if (!base) {
    if (!canClaim) return null;
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-[11px]">
        <div className="flex items-center gap-1.5 text-emerald-200">
          <Home className="h-3.5 w-3.5 text-emerald-400" />
          <span>Cleared building — usable as a safehouse</span>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => claimSafehouseAction(node.id)}
          className="rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-[10px] font-semibold text-emerald-100 hover:bg-emerald-500/35 disabled:opacity-40"
        >
          🏠 Claim Base
        </button>
      </div>
    );
  }

  const mods = computeRoomFacilityModifiers(node, catalog);
  const condColor = base.condition >= 60 ? 'bg-emerald-400' : base.condition >= 35 ? 'bg-amber-400' : 'bg-rose-400';
  const barColor = base.barricade >= 60 ? 'bg-sky-400' : base.barricade >= 30 ? 'bg-amber-400' : 'bg-rose-400';

  return (
    <div className="space-y-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-200">
          <Home className="h-3.5 w-3.5 text-emerald-400" />
          Safehouse · {base.label || node.title}
        </span>
        <div className="flex gap-1 text-[10px]">
          {(['overview', 'facilities', 'stash'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubView(tab)}
              className={`rounded-md px-2 py-0.5 font-semibold capitalize transition ${
                subView === tab
                  ? 'bg-emerald-500/30 text-emerald-100'
                  : 'bg-zinc-900/70 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab === 'stash'
                ? `Stash (${base.stash.length}/${mods.stashCapacity})`
                : tab === 'facilities'
                  ? `Build (${base.facilities.length})`
                  : 'Base'}
            </button>
          ))}
        </div>
      </div>

      {/* Condition & Barricade Bars */}
      <div className="grid grid-cols-2 gap-2 text-[10px]">
        <div className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2">
          <div className="flex items-center justify-between text-zinc-300">
            <span className="inline-flex items-center gap-1">
              <Wrench className="h-3 w-3 text-emerald-400" /> Condition
            </span>
            <span className="font-mono">{base.condition}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div className={`h-full ${condColor}`} style={{ width: `${base.condition}%` }} />
          </div>
          <div className="flex gap-1 pt-0.5">
            <button
              type="button"
              disabled={disabled || base.condition >= 100}
              onClick={() => repairSafehouseAction(node.id, 'condition', 'materials')}
              className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[9px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
            >
              Fix (Scrap)
            </button>
            <button
              type="button"
              disabled={disabled || base.condition >= 100}
              onClick={() => repairSafehouseAction(node.id, 'condition', 'money')}
              className="flex-1 rounded border border-amber-500/35 bg-amber-950/30 px-1.5 py-0.5 text-[9px] text-amber-200 hover:bg-amber-900/40 disabled:opacity-40"
            >
              Fix ({curSym}25)
            </button>
          </div>
        </div>

        <div className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2">
          <div className="flex items-center justify-between text-zinc-300">
            <span className="inline-flex items-center gap-1">
              <Shield className="h-3 w-3 text-sky-400" /> Barricade
            </span>
            <span className="font-mono">{base.barricade}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div className={`h-full ${barColor}`} style={{ width: `${base.barricade}%` }} />
          </div>
          <div className="flex gap-1 pt-0.5">
            <button
              type="button"
              disabled={disabled || base.barricade >= 100}
              onClick={() => repairSafehouseAction(node.id, 'barricade', 'materials')}
              className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[9px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
            >
              Board (Scrap)
            </button>
            <button
              type="button"
              disabled={disabled || base.barricade >= 100}
              onClick={() => repairSafehouseAction(node.id, 'barricade', 'money')}
              className="flex-1 rounded border border-amber-500/35 bg-amber-950/30 px-1.5 py-0.5 text-[9px] text-amber-200 hover:bg-amber-900/40 disabled:opacity-40"
            >
              Board ({curSym}20)
            </button>
          </div>
        </div>
      </div>

      {/* Overview: Sleep + Active Bonuses */}
      {subView === 'overview' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-950/25 px-2.5 py-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-200">
              <Moon className="h-3 w-3 text-indigo-400" />
              Sleep{mods.restRecoveryBonus > 0 ? ` (+${Math.round(mods.restRecoveryBonus * 100)}% rest)` : ''}
            </span>
            <div className="flex gap-1">
              {([2, 4, 8] as const).map((hrs) => (
                <button
                  key={hrs}
                  type="button"
                  disabled={disabled}
                  onClick={() => sleepInSafehouseAction(hrs)}
                  className="rounded border border-indigo-400/40 bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-100 hover:bg-indigo-500/35 disabled:opacity-40"
                >
                  {hrs}h
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1 text-[9px] text-zinc-300">
            {mods.encounterChanceMod !== 0 && (
              <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-emerald-300">
                Ambush {mods.encounterChanceMod > 0 ? `+${mods.encounterChanceMod}%` : `${mods.encounterChanceMod}%`}
              </span>
            )}
            {mods.barricadeDefenseBonus > 0 && (
              <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-sky-300">
                Counter-Defense +{mods.barricadeDefenseBonus}
              </span>
            )}
            {base.facilities.map((f) => (
              <span key={f.facilityId} className="rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-200">
                {f.name} Lv{f.level}
              </span>
            ))}
            {base.facilities.length === 0 && (
              <span className="text-zinc-500">No facilities built yet — open the Build tab to upgrade this base.</span>
            )}
          </div>
        </div>
      )}

      {/* Facilities: Build Lv1 (Scrap or Cash) & Upgrade Lv2/Lv3 (Track MacGuffin Part!) */}
      {subView === 'facilities' && (
        <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
          {catalog.map((def) => {
            const inst = base.facilities.find((f) => f.facilityId === def.id);
            const curLv = inst?.level ?? 0;
            const nextLv = (curLv + 1) as 1 | 2 | 3;
            const isMax = curLv >= def.maxLevel;
            const reqPart = nextLv >= 2 ? def.upgradeParts?.find((p) => p.level === nextLv) : undefined;
            const partKey = `${def.id}:lv${nextLv}`;
            const alreadyTracked = Boolean(base.plantedPartKeys?.includes(partKey));

            return (
              <div
                key={def.id}
                className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-950/65 p-2 text-[10px]"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-100">
                    <SchemaIcon icon={def.icon} className="text-xs" />
                    {def.name}
                    {curLv > 0 && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                        Lv{curLv}/{def.maxLevel}
                      </span>
                    )}
                  </span>
                  {isMax && <span className="font-mono text-[9px] text-emerald-400">MAX</span>}
                </div>
                <p className="text-[9px] text-zinc-400">{def.description}</p>
                {!isMax && curLv === 0 && (
                  <div className="flex gap-1 pt-0.5">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => buildFacilityAction(node.id, def.id, 'materials')}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/40 px-2 py-1 text-[9px] font-semibold text-emerald-200 hover:bg-emerald-900/50 disabled:opacity-40"
                    >
                      <Hammer className="h-2.5 w-2.5" /> Build (Scrap)
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => buildFacilityAction(node.id, def.id, 'money')}
                      className="flex-1 rounded border border-amber-500/40 bg-amber-950/35 px-2 py-1 text-[9px] font-semibold text-amber-200 hover:bg-amber-900/50 disabled:opacity-40"
                    >
                      Buy ({curSym}{def.buildCostMoney})
                    </button>
                  </div>
                )}
                {!isMax && curLv >= 1 && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => buildFacilityAction(node.id, def.id, 'materials')}
                      className="flex-1 rounded border border-sky-500/40 bg-sky-950/40 px-2 py-1 text-[9px] font-semibold text-sky-200 hover:bg-sky-900/50 disabled:opacity-40"
                    >
                      Upgrade Lv{nextLv}{reqPart ? ` (${reqPart.itemName})` : ''}
                    </button>
                    {reqPart && (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => trackFacilityPartAction(node.id, def.id, nextLv as 2 | 3)}
                        className="rounded border border-violet-500/40 bg-violet-950/40 px-2 py-1 text-[9px] font-semibold text-violet-200 hover:bg-violet-900/50 disabled:opacity-40"
                        title={reqPart.searchHint}
                      >
                        {alreadyTracked ? '📍 Tracked' : '🔎 Track Part'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Stash: Bulk Stash Materials QoL + Deposit/Withdraw */}
      {subView === 'stash' && (
        <div className="space-y-2 text-[10px]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-zinc-400">
              <Package className="h-3 w-3" /> Shared Stash ({base.stash.length}/{mods.stashCapacity})
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => stashAllMaterialsAction(node.id)}
              className="rounded border border-emerald-500/40 bg-emerald-950/40 px-2 py-0.5 text-[9px] font-semibold text-emerald-200 hover:bg-emerald-900/50 disabled:opacity-40"
            >
              📦 Stash Materials
            </button>
          </div>
          {base.stash.length > 0 ? (
            <div className="max-h-28 space-y-1 overflow-y-auto">
              {base.stash.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-950/60 px-2 py-1"
                >
                  <span className="truncate text-zinc-200">
                    {item.name}
                    {item.uses && item.uses > 1 ? ` ×${item.uses}` : ''}
                  </span>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => stashWithdrawAction(node.id, item.id)}
                    className="rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] text-sky-300 hover:bg-zinc-700"
                  >
                    Take
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[9px] text-zinc-500">Stash is empty. Deposit items below to lighten your pack.</div>
          )}
          {actor.gear.length > 0 && (
            <div className="space-y-1 border-t border-zinc-800 pt-1.5">
              <div className="text-[9px] font-semibold uppercase tracking-wide text-zinc-500">From Your Pack</div>
              <div className="max-h-24 space-y-1 overflow-y-auto">
                {actor.gear.filter((g) => !g.equipped).slice(0, 8).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded border border-zinc-800/70 bg-zinc-900/40 px-2 py-1"
                  >
                    <span className="truncate text-zinc-300">{item.name}</span>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => stashDepositAction(node.id, item.id)}
                      className="rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] text-emerald-300 hover:bg-zinc-700"
                    >
                      Stash
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
