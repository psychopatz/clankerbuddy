import { useEffect, useMemo } from 'react';
import { Flame, Shield, Sparkles } from 'lucide-react';
import type { CharacterProfile, GearItem, WorldStationKind } from '../../types/rpg';

export interface HotbarSlot {
  id: string;
  keyNum: number;
  label: string;
  sublabel: string;
  emoji: string;
  active?: boolean;
  kind: 'item' | 'station';
  item?: GearItem;
  stationKind?: WorldStationKind;
}

interface StageQuickHotbarProps {
  profile: CharacterProfile | undefined;
  disabled?: boolean;
  onUseOrEquipItem: (item: GearItem) => void;
  onDeployStation: (kind: WorldStationKind) => void;
}

function pickItemEmoji(item: GearItem): string {
  const n = `${item.name} ${item.kind || ''}`.toLowerCase();
  if (/flashlight|torch|lantern|lamp|flare|glow|candle/.test(n)) return '🔦';
  if (/bandage|med|kit|salve|potion|gauze|antibiotic/.test(n)) return '🩹';
  if (/water|canteen|bottle|flask|drink|juice/.test(n)) return '💧';
  if (/food|ration|jerky|bread|canned|apple|meat|soup/.test(n)) return '🥫';
  if (/blade|knife|sword|axe|pipe|crowbar|pistol|rifle|bow|wand|staff/.test(n)) return '⚔️';
  return '🎒';
}

function scoreItemForHotbar(item: GearItem): number {
  const n = `${item.name} ${item.kind || ''}`.toLowerCase();
  if (/flashlight|torch|lantern|lamp|flare/.test(n)) return 100;
  if (/bandage|med|kit|salve|potion|gauze/.test(n)) return 90;
  if (/water|canteen|bottle|flask|drink|juice/.test(n)) return 80;
  if (/food|ration|jerky|bread|canned|apple|meat|soup/.test(n)) return 75;
  if (item.equipped) return 70;
  if (item.kind === 'consumable' || typeof item.uses === 'number') return 65;
  if (item.kind === 'weapon' || item.kind === 'tool') return 55;
  return 20;
}

export function StageQuickHotbar({
  profile,
  disabled = false,
  onUseOrEquipItem,
  onDeployStation,
}: StageQuickHotbarProps) {
  const slots = useMemo<HotbarSlot[]>(() => {
    const out: HotbarSlot[] = [];
    const items = [...(profile?.gear ?? [])]
      .filter((it) => it.uses === undefined || it.uses > 0)
      .sort((a, b) => scoreItemForHotbar(b) - scoreItemForHotbar(a))
      .slice(0, 4);

    items.forEach((item, idx) => {
      const isConsumable =
        item.kind === 'consumable' ||
        typeof item.uses === 'number' ||
        /water|canteen|bottle|food|ration|bandage|med|kit|potion|salve/i.test(item.name);
      out.push({
        id: `item-${item.id}`,
        keyNum: idx + 1,
        label: item.name,
        sublabel: isConsumable
          ? `Use${typeof item.uses === 'number' && item.uses > 1 ? ` ×${item.uses}` : ''}`
          : item.equipped
            ? 'Equipped'
            : 'Equip',
        emoji: pickItemEmoji(item),
        active: Boolean(item.equipped),
        kind: 'item',
        item,
      });
    });

    out.push({
      id: 'station-campfire',
      keyNum: out.length + 1,
      label: 'Campfire',
      sublabel: 'Light + Warmth',
      emoji: '🔥',
      kind: 'station',
      stationKind: 'campfire',
    });

    out.push({
      id: 'station-barricade',
      keyNum: out.length + 1,
      label: 'Barricade',
      sublabel: 'Block Tile',
      emoji: '🧱',
      kind: 'station',
      stationKind: 'barricade',
    });

    return out.slice(0, 6);
  }, [profile?.gear]);

  // 1-6 hotkeys when not typing in an input
  useEffect(() => {
    if (disabled || slots.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const num = Number(e.key);
      if (!Number.isInteger(num) || num < 1 || num > slots.length) return;
      const slot = slots[num - 1];
      if (!slot) return;
      e.preventDefault();
      if (slot.kind === 'item' && slot.item) {
        onUseOrEquipItem(slot.item);
      } else if (slot.kind === 'station' && slot.stationKind) {
        onDeployStation(slot.stationKind);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, slots, onUseOrEquipItem, onDeployStation]);

  if (!profile || profile.body?.deceased || slots.length === 0) return null;

  return (
    <div
      className="pointer-events-auto flex items-center gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-1.5 py-1 shadow-lg backdrop-blur-md"
      aria-label="Quick Hotbar"
    >
      {slots.map((slot) => (
        <button
          key={slot.id}
          type="button"
          disabled={disabled}
          onClick={() => {
            if (slot.kind === 'item' && slot.item) {
              onUseOrEquipItem(slot.item);
            } else if (slot.kind === 'station' && slot.stationKind) {
              onDeployStation(slot.stationKind);
            }
          }}
          title={`[${slot.keyNum}] ${slot.label} — ${slot.sublabel}`}
          className={`group relative flex items-center gap-1.5 rounded-lg border px-2 py-1 text-left transition disabled:opacity-40 ${
            slot.active
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-100'
              : slot.kind === 'station'
                ? 'border-zinc-800 bg-zinc-900/90 text-zinc-200 hover:border-emerald-500/45 hover:bg-emerald-950/30'
                : 'border-zinc-800 bg-zinc-900/90 text-zinc-200 hover:border-amber-500/45 hover:bg-zinc-800/90'
          }`}
        >
          <span className="font-mono text-[9px] font-bold text-zinc-500">{slot.keyNum}</span>
          <span className="text-xs leading-none">
            {slot.stationKind === 'campfire' ? (
              <Flame className="h-3.5 w-3.5 text-amber-400" />
            ) : slot.stationKind === 'barricade' ? (
              <Shield className="h-3.5 w-3.5 text-sky-400" />
            ) : slot.emoji ? (
              slot.emoji
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            )}
          </span>
          <div className="hidden min-w-0 max-w-[82px] leading-tight sm:block">
            <div className="truncate text-[10px] font-semibold">{slot.label}</div>
            <div className="truncate text-[9px] text-zinc-400">{slot.sublabel}</div>
          </div>
        </button>
      ))}
    </div>
  );
}
