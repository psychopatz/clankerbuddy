import {
  Check,
  Crown,
  EyeOff,
  Flame,
  HelpCircle,
  Loader2,
  MapPin,
  Package,
  Skull,
  Sparkles,
  Tent,
} from 'lucide-react';
import { getActiveMapNode, getAvailableNextNodes } from '../../services/rpg/campaignMap';
import { getFogSafeNodeDisplay, getPlayerVisibleExits } from '../../services/sim/worldGraph';
import type { CampaignMap, CampaignMapNode, CharacterProfile, MapNodeKind } from '../../types/rpg';

interface SectorMapViewProps {
  map: CampaignMap;
  onTravel?: (nodeId: string) => void;
  onVote?: (nodeId: string) => void;
  onlineCount?: number;
  myAccountId?: string;
  playerNodeId?: string;
  participants?: Record<string, CharacterProfile>;
  isHost?: boolean;
  disabled?: boolean;
}

const COL_START_X = 36;
const COL_STEP_X = 82;
const LANE_Y = [34, 86, 138] as const;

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

function getNodePos(node: CampaignMapNode): { x: number; y: number } {
  const x = COL_START_X + Math.max(0, node.layer) * COL_STEP_X;
  const y = LANE_Y[Math.max(0, Math.min(2, node.lane))] ?? 86;
  return { x, y };
}

/**
 * Computes Fog-of-War visibility for the FTL Sector Map:
 * Only explored (`visited`) nodes and the active node's immediate `nextNodeIds` are revealed.
 * Deeper future rooms stay hidden until you reach their adjacent predecessor.
 */
export function getVisibleMapNodeIds(map: CampaignMap): Set<string> {
  const visible = new Set<string>();
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const active = getActiveMapNode(map);
  for (const node of map.nodes) {
    if (node.visited || node.scouted) {
      visible.add(node.id);
      // Only expose unvisited neighbors whose exit has actually been DISCOVERED (via Inspect or Room Clear)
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

/**
 * Interactive FTL / Binding of Isaac sector graph with Fog of War:
 * reveals only explored rooms and immediate next connected paths while shrouding
 * unexplored future layers until you advance.
 */
export function SectorMapView({
  map,
  onTravel,
  onVote,
  onlineCount = 1,
  myAccountId,
  playerNodeId,
  participants,
  isHost = false,
  disabled = false,
}: SectorMapViewProps) {
  const active =
    (playerNodeId ? map.nodes.find((n) => n.id === playerNodeId) : undefined) ??
    getActiveMapNode(map);
  const visibleExits = active ? getPlayerVisibleExits(map, active.id) : [];
  const discoveredUnlockedNext = visibleExits
    .filter((ex) => !ex.locked || ex.unlocked)
    .map((ex) => ex.targetNode);
  const availableNext =
    discoveredUnlockedNext.length > 0 ? discoveredUnlockedNext : getAvailableNextNodes(map);
  const availableIds = new Set(availableNext.map((n) => n.id));
  const visibleIds = getVisibleMapNodeIds(map);
  if (active) {
    visibleIds.add(active.id);
    for (const ex of visibleExits) visibleIds.add(ex.toNodeId);
  }
  const nodeById = new Map(map.nodes.map((n) => [n.id, n]));

  // Map split-party players onto their current node pins
  const playersByNode = new Map<string, CharacterProfile[]>();
  if (participants) {
    for (const p of Object.values(participants)) {
      if (p.body?.deceased) continue;
      const nid = p.currentNodeId || map.activeNodeId || map.nodes[0]?.id;
      if (!nid) continue;
      const list = playersByNode.get(nid) ?? [];
      list.push(p);
      playersByNode.set(nid, list);
      visibleIds.add(nid);
    }
  }

  const visibleNodes = map.nodes.filter((n) => visibleIds.has(n.id));
  const hiddenCount = map.nodes.length - visibleNodes.length;
  const maxLayer = map.nodes.reduce((m, n) => Math.max(m, n.layer), 0);
  const totalStages = maxLayer + 1;
  const svgWidth = Math.max(318, COL_START_X * 2 + maxLayer * COL_STEP_X);
  const sectorNum = map.sectorNumber ?? 1;
  const isSandbox = map.mapMode === 'sandbox';
  const isMultiplayerVote = onlineCount > 1 && Boolean(onVote);
  const votesByNode = new Map<string, number>();
  for (const targetId of Object.values(map.pathVotes ?? {})) {
    votesByNode.set(targetId, (votesByNode.get(targetId) ?? 0) + 1);
  }
  const myVote = myAccountId ? map.pathVotes?.[myAccountId] : undefined;
  const handleSelectNode = (nodeId: string) => {
    if (isMultiplayerVote) {
      onVote?.(nodeId);
    } else {
      onTravel?.(nodeId);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-zinc-800/85 bg-zinc-950/75 p-2.5">
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider text-amber-300">
          <Sparkles className="h-3 w-3" />
          {isSandbox
            ? `Living District (${map.nodes.length} Rooms)`
            : `Sector ${sectorNum} (${active ? `Stage ${active.layer + 1}/${totalStages}` : 'Map'} · ${map.nodes.length}R)`}
        </span>
        {map.generating ? (
          <span className="inline-flex items-center gap-1 text-sky-300">
            <Loader2 className="h-2.5 w-2.5 animate-spin" />
            Charting with AI...
          </span>
        ) : map.completed ? (
          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
            GOAL REACHED
          </span>
        ) : hiddenCount > 0 ? (
          <span
            className="inline-flex items-center gap-1 font-mono text-[9px] text-zinc-400"
            title="Deeper rooms stay hidden in Fog of War until you reach an adjacent node"
          >
            <EyeOff className="h-2.5 w-2.5 text-zinc-500" />
            {hiddenCount} uncharted
          </span>
        ) : (
          <span className="font-mono text-[9px] text-zinc-500">
            {map.source === 'ai' ? 'AI Charted' : 'Procedural'}
          </span>
        )}
      </div>

      {/* Fog-of-War Scrollable SVG Node Graph (scales smoothly from 5 to 24 rooms) */}
      <div className="relative overflow-x-auto overflow-y-hidden rounded-lg border border-zinc-800/70 bg-zinc-950/90">
        <svg
          viewBox={`0 0 ${svgWidth} 172`}
          style={{ minWidth: `${svgWidth}px` }}
          className="block h-[146px] w-full select-none"
        >
          {/* Subtle fog gradient over unexplored right-hand stages */}
          {hiddenCount > 0 && (
            <defs>
              <linearGradient id="cb-fog-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#09090b" stopOpacity="0" />
                <stop offset="60%" stopColor="#09090b" stopOpacity="0.15" />
                <stop offset="100%" stopColor="#09090b" stopOpacity="0.72" />
              </linearGradient>
            </defs>
          )}

          {/* Connecting Edges — strictly between visible nodes only (never leaks hidden nodes) */}
          {visibleNodes.map((from) => {
            const p1 = getNodePos(from);
            return from.nextNodeIds.map((toId) => {
              if (!visibleIds.has(toId)) return null;
              const to = nodeById.get(toId);
              if (!to) return null;
              // Only show edges walked in the past OR leading out of the current node
              const isWalked = from.visited && to.visited;
              const isFromActive = from.id === active?.id;
              if (!isWalked && !isFromActive) return null;

              const p2 = getNodePos(to);
              const isUnlockedEdge = isFromActive && availableIds.has(to.id);
              const mx = (p1.x + p2.x) / 2;

              return (
                <path
                  key={`${from.id}->${to.id}`}
                  d={`M ${p1.x} ${p1.y} C ${mx} ${p1.y}, ${mx} ${p2.y}, ${p2.x} ${p2.y}`}
                  fill="none"
                  stroke={
                    isUnlockedEdge
                      ? '#fbbf24'
                      : isWalked
                        ? '#34d399'
                        : 'rgba(161, 161, 170, 0.4)'
                  }
                  strokeWidth={isUnlockedEdge ? 2.4 : isWalked ? 2 : 1.4}
                  strokeDasharray={isFromActive ? '4 3' : undefined}
                />
              );
            });
          })}

          {/* Visible Nodes Only (Explored + Immediate Next Nodes — Unvisited stay Fogged!) */}
          {visibleNodes.map((node) => {
            const { x, y } = getNodePos(node);
            const exitForNode = active?.exits?.find((ex) => ex.toNodeId === node.id);
            const fog = getFogSafeNodeDisplay(node, exitForNode);
            const style = getNodeKindStyle(node.kind);
            const isCurrent = node.id === active?.id;
            const isAvailable = availableIds.has(node.id);
            const isFrontierLocked = !node.visited && !isAvailable;
            const canClick = Boolean(isAvailable && onTravel && !disabled);
            const ringColor = fog.revealed ? style.ring : '#94a3b8';
            const fillColor = fog.revealed ? style.fill : '#18181b';

            return (
              <g
                key={node.id}
                onClick={() => {
                  if (canClick) handleSelectNode(node.id);
                }}
                className={canClick ? 'cursor-pointer' : 'cursor-default'}
              >
                <title>
                  {!fog.revealed
                    ? `${fog.title} (Unexplored) — Step inside or attempt a Brutal Scout (4 Dice) check to reveal.`
                    : isFrontierLocked
                      ? `${node.title} (${style.label}) — Next path ahead. Clear the current room to unlock.`
                      : `${node.title} (${style.label})\n${node.summary}\nThreat: ${node.threatLabel}`}
                </title>

                {/* Active or Unlocked Halo */}
                {(isCurrent || isAvailable) && (
                  <circle
                    cx={x}
                    cy={y}
                    r={isCurrent ? 19 : 17}
                    fill="none"
                    stroke={isCurrent ? '#fbbf24' : ringColor}
                    strokeWidth={isCurrent ? 2 : 1.5}
                    strokeOpacity={isCurrent ? 0.9 : 0.7}
                    strokeDasharray={isAvailable ? '3 2' : undefined}
                  />
                )}

                <circle
                  cx={x}
                  cy={y}
                  r={13}
                  fill={fillColor}
                  stroke={
                    isCurrent
                      ? '#fef3c7'
                      : node.cleared
                        ? '#34d399'
                        : isAvailable
                          ? ringColor
                          : 'rgba(161, 161, 170, 0.55)'
                  }
                  strokeWidth={isCurrent ? 2.4 : 1.6}
                  opacity={isFrontierLocked ? 0.72 : 1}
                />

                <text
                  x={x}
                  y={y + 3.5}
                  textAnchor="middle"
                  fill={isCurrent ? '#fef3c7' : fog.revealed ? '#f4f4f5' : '#a1a1aa'}
                  fontSize="9.5"
                  fontWeight="800"
                  fontFamily="ui-monospace, monospace"
                >
                  {!fog.revealed
                    ? '?'
                    : node.cleared
                      ? '✓'
                      : node.kind === 'boss'
                        ? '★'
                        : node.kind === 'monster'
                          ? '!'
                          : node.kind === 'loot'
                            ? '$'
                            : node.kind === 'camp'
                              ? '+'
                              : node.kind === 'mystery'
                                ? '?'
                                : node.kind === 'start'
                                  ? 'S'
                                  : '▲'}
                </text>

                <text
                  x={x}
                  y={y + 24}
                  textAnchor="middle"
                  fill={isCurrent ? '#fde68a' : isAvailable ? '#e4e4e7' : '#a1a1aa'}
                  fontSize="7.5"
                  fontWeight={isCurrent || isAvailable ? '700' : '500'}
                >
                  {fog.title.length > 13 ? `${fog.title.slice(0, 12)}…` : fog.title}
                </text>

                {/* Split-Party Player Location Pins */}
                {(playersByNode.get(node.id) ?? []).map((pl, pIdx) => (
                  <g key={pl.accountId}>
                    <title>{`${pl.name} is currently at ${node.title}`}</title>
                    <circle
                      cx={x - 10 + pIdx * 8}
                      cy={y - 14}
                      r={3.8}
                      fill={pl.color || '#38bdf8'}
                      stroke="#09090b"
                      strokeWidth={1.2}
                    />
                  </g>
                ))}
              </g>
            );
          })}

          {hiddenCount > 0 && (
            <>
              <rect x="0" y="0" width={svgWidth} height="172" fill="url(#cb-fog-grad)" pointerEvents="none" />
              <text
                x={svgWidth - 20}
                y="90"
                textAnchor="end"
                fill="rgba(161, 161, 170, 0.45)"
                fontSize="8"
                fontFamily="ui-monospace, monospace"
              >
                FOG OF WAR
              </text>
            </>
          )}
        </svg>
      </div>

      {/* Clickable Unlocked Paths Preview (Supports Solo Direct Travel & Multiplayer Path Voting) */}
      {availableNext.length > 0 && (onTravel || onVote) && (
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
            <span>
              {isMultiplayerVote
                ? 'Path Unlocked — Vote Next Room:'
                : 'Path Unlocked — Choose Next Room:'}
            </span>
            {isMultiplayerVote && (
              <span className="font-mono text-[9px] text-zinc-400">
                Majority / Host Go
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {availableNext.map((next) => {
              const exitForNext = active?.exits?.find((ex) => ex.toNodeId === next.id);
              const fog = getFogSafeNodeDisplay(next, exitForNext);
              const st = getNodeKindStyle(next.kind);
              const voteCount = votesByNode.get(next.id) ?? 0;
              const votedByMe = myVote === next.id;
              return (
                <div
                  key={next.id}
                  className={`flex items-stretch gap-1 rounded-lg border transition ${
                    votedByMe
                      ? 'border-emerald-400/70 bg-emerald-950/30'
                      : 'border-amber-500/40 bg-zinc-900/90 hover:border-amber-400 hover:bg-amber-950/25'
                  }`}
                >
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectNode(next.id)}
                    className="flex min-w-0 flex-1 items-start gap-2 px-2.5 py-1.5 text-left text-[11px] disabled:opacity-45"
                  >
                    {fog.revealed ? (
                      <span
                        className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${st.badge}`}
                      >
                        <NodeKindIcon kind={next.kind} className="h-2.5 w-2.5" />
                        {st.label}
                      </span>
                    ) : (
                      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border border-zinc-600/60 bg-zinc-800/80 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-zinc-300">
                        <HelpCircle className="h-2.5 w-2.5" />
                        Unexplored
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-semibold text-zinc-100">{fog.title}</span>
                        {isMultiplayerVote && voteCount > 0 && (
                          <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
                            {voteCount}/{onlineCount}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[10px] text-zinc-400">{fog.subtitle}</div>
                    </div>
                  </button>
                  {isMultiplayerVote && isHost && onTravel && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onTravel(next.id)}
                      className="shrink-0 rounded-r-lg border-l border-zinc-800 bg-amber-500/15 px-2 text-[10px] font-bold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40"
                      title="Host tie-break: travel immediately"
                    >
                      Go
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-2 text-[9px] text-zinc-500">
        <span className="inline-flex items-center gap-0.5 text-emerald-400">
          <Check className="h-2.5 w-2.5" /> Cleared
        </span>
        <span>! Monster</span>
        <span>$ Loot</span>
        <span>▲ Incident</span>
        <span>+ Camp</span>
        <span>? Mystery</span>
        <span className="text-violet-300">★ Goal</span>
      </div>
    </div>
  );
}
