import {
  Crown,
  Flame,
  HelpCircle,
  MapPin,
  Package,
  Skull,
  Tent,
} from 'lucide-react';
import { getActiveMapNode } from '../../services/rpg/campaignMap';
import type { CampaignMap, MapNodeKind } from '../../types/rpg';

export function getNodeKindStyle(kind: MapNodeKind): {
  label: string;
  badge: string;
  ring: string;
  fill: string;
} {
  switch (kind) {
    case 'monster':
      return {
        label: 'Monster',
        badge: 'border-rose-500/45 bg-rose-950/60 text-rose-200',
        ring: '#fb7185',
        fill: '#4c0519',
      };
    case 'loot':
      return {
        label: 'Loot',
        badge: 'border-amber-500/45 bg-amber-950/60 text-amber-200',
        ring: '#fbbf24',
        fill: '#451a03',
      };
    case 'camp':
      return {
        label: 'Camp',
        badge: 'border-emerald-500/45 bg-emerald-950/60 text-emerald-200',
        ring: '#34d399',
        fill: '#022c22',
      };
    case 'incident':
      return {
        label: 'Incident',
        badge: 'border-orange-500/45 bg-orange-950/60 text-orange-200',
        ring: '#fb923c',
        fill: '#431407',
      };
    case 'mystery':
      return {
        label: 'Mystery',
        badge: 'border-sky-500/45 bg-sky-950/60 text-sky-200',
        ring: '#38bdf8',
        fill: '#082f49',
      };
    case 'boss':
      return {
        label: 'Final Goal',
        badge: 'border-violet-400/60 bg-violet-950/70 text-violet-200',
        ring: '#a78bfa',
        fill: '#2e1065',
      };
    case 'start':
    default:
      return {
        label: 'Start',
        badge: 'border-zinc-600/60 bg-zinc-900 text-zinc-200',
        ring: '#e4e4e7',
        fill: '#18181b',
      };
  }
}

export function NodeKindIcon({
  kind,
  className = 'h-3.5 w-3.5',
}: {
  kind: MapNodeKind;
  className?: string;
}) {
  switch (kind) {
    case 'monster':
      return <Skull className={className} />;
    case 'loot':
      return <Package className={className} />;
    case 'camp':
      return <Tent className={className} />;
    case 'incident':
      return <Flame className={className} />;
    case 'mystery':
      return <HelpCircle className={className} />;
    case 'boss':
      return <Crown className={className} />;
    case 'start':
    default:
      return <MapPin className={className} />;
  }
}

/**
 * Computes Fog-of-War visibility for the World Map:
 * Only explored (`visited`) nodes and discovered adjacent exits are revealed.
 */
export function getVisibleMapNodeIds(map: CampaignMap): Set<string> {
  const visible = new Set<string>();
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const active = getActiveMapNode(map);
  for (const node of map.nodes) {
    if (node.visited || node.scouted) {
      visible.add(node.id);
      for (const ex of node.exits ?? []) {
        if (ex.discovered) {
          visible.add(ex.toNodeId);
        }
      }
    }
  }
  if (active) {
    visible.add(active.id);
    for (const nextId of active.nextNodeIds) {
      const target = byId.get(nextId);
      const ex = (active.exits ?? []).find((e) => e.toNodeId === nextId);
      if (target?.visited || target?.scouted || ex?.discovered) {
        visible.add(nextId);
      }
    }
  }
  return visible;
}
