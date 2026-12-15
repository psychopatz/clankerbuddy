import { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  EyeOff,
  Footprints,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Shield,
  Skull,
  Users,
  X,
} from 'lucide-react';
import { cleanRoomTitleForDisplay } from '../services/rpg/storybook';
import { buildWeatherForecast, deriveWeatherSeed, formatWorldClock } from '../services/sim/clock';
import { checkForecastAccess } from '../services/sim/worldSchema';
import { getNpcDisplayNameForActor } from '../services/sim/socialFeelings';
import {
  findShortestRoomPath,
  getFogSafeNodeDisplay,
  getPlayerNode,
} from '../services/sim/worldGraph';
import { resolveBiomePalette } from '../services/sim/spatialWorld';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import type { CampaignMapNode } from '../types/rpg';
import { getNodeKindStyle, getVisibleMapNodeIds, NodeKindIcon } from './sidebar/SectorMapView';

interface MapModalProps {
  open: boolean;
  onClose: () => void;
}

const COL_START_X = 64;
const COL_STEP_X = 132;
const LANE_Y = [64, 152, 240] as const;

function getPos(node: CampaignMapNode): { x: number; y: number } {
  return {
    x: COL_START_X + Math.max(0, node.layer) * COL_STEP_X,
    y: LANE_Y[Math.max(0, Math.min(2, node.lane))] ?? 152,
  };
}

export function MapModal({ open, onClose }: MapModalProps) {
  const uiSettings = useRpgStore((s) => s.uiSettings);
  const timeFormat = uiSettings.timeFormat ?? '12h';
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const activeAccount = useRpgStore(getActiveAccount);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const travelToMapNode = useRpgStore((s) => s.travelToMapNode);

  const [zoom, setZoom] = useState(1);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const map = world?.campaignMap;
  const myNode = useMemo(() => getPlayerNode(map, myProfile), [map, myProfile?.currentNodeId]);

  const visibleIds = useMemo(() => (map ? getVisibleMapNodeIds(map) : new Set<string>()), [map]);

  const selectedPath = useMemo(() => {
    if (!map || !myNode || !selectedNodeId || selectedNodeId === myNode.id) return null;
    return findShortestRoomPath(map, myNode.id, selectedNodeId);
  }, [map, myNode?.id, selectedNodeId]);

  const forecastAccess = useMemo(
    () => (world ? checkForecastAccess(world, myProfile, myNode) : null),
    [world, myProfile, myNode]
  );

  const forecast = useMemo(() => {
    if (!world) return [];
    const unlocked = Boolean(forecastAccess?.unlocked);
    const maxSlots = unlocked
      ? Math.max(2, Math.min(8, Math.ceil((forecastAccess?.config.horizonHours ?? 24) / 6) + 1))
      : 1;
    const rawSlots = buildWeatherForecast({
      weatherSeed: deriveWeatherSeed(world),
      clock: world.clock,
      baseWeather: world.weather,
      schema: world.schema,
      slots: maxSlots,
    });
    return unlocked ? rawSlots : rawSlots.slice(0, 1);
  }, [world?.weatherSeed, world?.clock?.totalMinutes, world?.weather, world?.schema, forecastAccess]);

  if (!open || !world || !map) return null;

  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const isDead = Boolean(myProfile?.body?.deceased);
  const nodeById = new Map(map.nodes.map((n) => [n.id, n]));
  const visibleNodes = map.nodes.filter((n) => visibleIds.has(n.id));
  const maxLayer = Math.max(1, ...visibleNodes.map((n) => n.layer));
  const svgW = Math.max(560, COL_START_X * 2 + maxLayer * COL_STEP_X);
  const svgH = 310;

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) : myNode;
  const selectedExit =
    myNode && selectedNode
      ? (myNode.exits ?? []).find((e) => e.toNodeId === selectedNode.id)
      : undefined;
  const selectedDisplay = selectedNode ? getFogSafeNodeDisplay(selectedNode, selectedExit) : null;

  const pathEdgeSet = new Set<string>();
  if (selectedPath && selectedPath.length >= 2) {
    for (let i = 0; i < selectedPath.length - 1; i += 1) {
      pathEdgeSet.add(`${selectedPath[i]}->${selectedPath[i + 1]}`);
      pathEdgeSet.add(`${selectedPath[i + 1]}->${selectedPath[i]}`);
    }
  }

  const handleConfirmTravel = () => {
    if (!selectedNode || !selectedPath || selectedPath.length < 2) return;
    travelToMapNode(selectedNode.id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-700/80 bg-zinc-950/96 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Forecast Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/60 px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-bold text-amber-200">
              <Compass className="h-4 w-4 text-amber-400" />
              <span>{world.title} — World Map</span>
              <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                {visibleNodes.length}/{map.nodes.length} revealed
              </span>
            </h2>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Click any visited or adjacent area to preview the exact walking path — travel steps room-by-room without teleporting.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
              title="Zoom out"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-11 text-center font-mono text-[10px] text-zinc-300">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
              title="Zoom in"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
              title="Reset zoom"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="ml-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Close map"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Seeded 36h Weather Forecast Bar */}
        {forecast.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto border-b border-zinc-800/80 bg-zinc-950/90 px-4 py-2">
            <span className="shrink-0 font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              {formatWorldClock(world.clock, timeFormat)} · Forecast:
            </span>
            {forecast.map((slot, i) => (
              <div
                key={slot.slotIndex}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] ${
                  i === 0
                    ? 'border-amber-500/45 bg-amber-950/25 text-amber-100'
                    : slot.hazardous
                      ? 'border-rose-500/35 bg-rose-950/20 text-rose-200'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-300'
                }`}
              >
                <span>{slot.emoji}</span>
                <span className="font-mono text-[9px] text-zinc-400">
                  {i === 0 ? 'Now' : `D${slot.day} ${slot.periodLabel.slice(0, 3)}`}
                </span>
                <span className="font-semibold">{slot.label}</span>
                <span className="font-mono text-sky-300">{Math.round(slot.ambientTempC)}°C</span>
              </div>
            ))}
            {forecastAccess && !forecastAccess.unlocked && (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2 py-1 text-[10px] text-zinc-400"
                title={forecastAccess.config.lockedHint}
              >
                🔒 {forecastAccess.config.label}: {forecastAccess.config.lockedHint}
              </span>
            )}
          </div>
        )}

        {/* Interactive Graph Canvas (Harmonized with Adventure Biome Palette) */}
        <div
          className="min-h-[300px] flex-1 overflow-auto p-4"
          style={{
            background: `radial-gradient(circle at center, ${resolveBiomePalette(world).overworldGround}88, #09090b 85%)`,
          }}
        >
          <div
            style={{
              width: `${Math.round(svgW * zoom)}px`,
              height: `${Math.round(svgH * zoom)}px`,
            }}
            className="mx-auto"
          >
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="h-full w-full select-none"
              role="img"
              aria-label="Full interactive world map"
            >
              {/* Edges — only draw paths that are visited, scouted, or explicitly discovered via Inspect */}
              {visibleNodes.map((from) =>
                from.nextNodeIds.map((toId) => {
                  const to = nodeById.get(toId);
                  if (!to || !visibleIds.has(toId)) return null;
                  const ex = (from.exits ?? []).find((e) => e.toNodeId === toId);
                  if (!to.visited && !to.scouted && ex && !ex.discovered) return null;
                  const p1 = getPos(from);
                  const p2 = getPos(to);
                  const midX = (p1.x + p2.x) / 2;
                  const onSelectedRoute = pathEdgeSet.has(`${from.id}->${to.id}`);
                  const bothVisited = from.visited && to.visited;
                  return (
                    <path
                      key={`${from.id}->${to.id}`}
                      d={`M ${p1.x} ${p1.y} C ${midX} ${p1.y}, ${midX} ${p2.y}, ${p2.x} ${p2.y}`}
                      fill="none"
                      stroke={onSelectedRoute ? '#fbbf24' : bothVisited ? '#34d399' : '#52525b'}
                      strokeWidth={onSelectedRoute ? 4 : bothVisited ? 2.5 : 1.75}
                      strokeDasharray={onSelectedRoute || bothVisited ? undefined : '5 5'}
                      strokeOpacity={onSelectedRoute ? 1 : bothVisited ? 0.85 : 0.65}
                    />
                  );
                })
              )}

              {/* Nodes */}
              {visibleNodes.map((node) => {
                const { x, y } = getPos(node);
                const isHere = node.id === myNode?.id;
                const isSelected = node.id === selectedNode?.id;
                const onRoute = selectedPath?.includes(node.id) ?? false;
                const revealed = Boolean(node.visited || node.scouted);
                const style = getNodeKindStyle(node.kind);
                const exitFromHere = (myNode?.exits ?? []).find((e) => e.toNodeId === node.id);
                const disp = getFogSafeNodeDisplay(node, exitFromHere);
                const label = cleanRoomTitleForDisplay(disp.title);
                const playersHere = Object.values(participants).filter(
                  (p) => (p.currentNodeId || map.activeNodeId) === node.id
                );
                const npcsHere = (world.npcs ?? []).filter((n) => n.currentNodeId === node.id);
                const activeHostiles = (node.enemies ?? []).filter((e) => !e.defeated).length;

                return (
                  <g
                    key={node.id}
                    onClick={() => setSelectedNodeId(node.id)}
                    className="cursor-pointer"
                  >
                    {(isHere || isSelected) && (
                      <circle
                        cx={x}
                        cy={y}
                        r={25}
                        fill="none"
                        stroke={isHere ? '#fbbf24' : '#38bdf8'}
                        strokeWidth={2.5}
                        strokeDasharray={isHere ? undefined : '4 3'}
                      />
                    )}
                    <circle
                      cx={x}
                      cy={y}
                      r={19}
                      fill={revealed ? style.fill : '#18181b'}
                      stroke={
                        onRoute
                          ? '#fbbf24'
                          : isHere
                            ? '#fbbf24'
                            : revealed
                              ? style.ring
                              : '#71717a'
                      }
                      strokeWidth={isHere || onRoute ? 3 : 2}
                    />
                    <text
                      x={x}
                      y={y + 4}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="700"
                      fill={revealed ? '#f4f4f5' : '#a1a1aa'}
                    >
                      {!revealed
                        ? '?'
                        : activeHostiles > 0
                          ? '⚔'
                          : node.base
                            ? '🏠'
                            : node.cleared
                              ? '✓'
                              : node.kind === 'camp'
                                ? '⛺'
                                : node.kind === 'loot'
                                  ? '📦'
                                  : node.kind === 'boss'
                                    ? '★'
                                    : '•'}
                    </text>

                    {/* Room Title */}
                    <text
                      x={x}
                      y={y + 34}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight={isHere || isSelected ? '700' : '500'}
                      fill={isHere ? '#fde68a' : revealed ? '#e4e4e7' : '#a1a1aa'}
                    >
                      {label.length > 22 ? `${label.slice(0, 21)}…` : label}
                    </text>

                    {/* Player + NPC Pin Dots */}
                    {(playersHere.length > 0 || npcsHere.length > 0) && (
                      <text
                        x={x}
                        y={y - 25}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="700"
                        fill="#34d399"
                      >
                        {playersHere.length > 0 ? `👤${playersHere.length}` : ''}
                        {npcsHere.length > 0 ? ` 🤝${npcsHere.length}` : ''}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Bottom Selected Node & Path Action Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-900/75 px-4 py-3 text-xs">
          {selectedNode && selectedDisplay ? (
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 font-bold text-zinc-100">
                  {selectedDisplay.revealed ? (
                    <NodeKindIcon kind={selectedNode.kind} className="h-3.5 w-3.5 text-amber-300" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-zinc-400" />
                  )}
                  {cleanRoomTitleForDisplay(selectedDisplay.title)}
                </span>
                {selectedNode.id === myNode?.id && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                    <MapPin className="h-3 w-3" /> You are here
                  </span>
                )}
                {selectedDisplay.revealed && selectedNode.cleared && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                    <Check className="h-3 w-3" /> Cleared
                  </span>
                )}
                {selectedDisplay.revealed && selectedNode.shelter && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                    <Shield className="h-3 w-3 text-sky-400" /> {selectedNode.shelter.replace('_', ' ')}
                  </span>
                )}
                {selectedDisplay.revealed &&
                  (selectedNode.enemies ?? []).filter((e) => !e.defeated).length > 0 && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
                      <Skull className="h-3 w-3" /> Hostiles Present
                    </span>
                  )}
                {selectedDisplay.revealed &&
                  (world.npcs ?? []).filter((n) => n.currentNodeId === selectedNode.id).length > 0 && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] text-sky-200">
                      <Users className="h-3 w-3" />{' '}
                      {(world.npcs ?? [])
                        .filter((n) => n.currentNodeId === selectedNode.id)
                        .map((n) => getNpcDisplayNameForActor(n, myAccountId || ''))
                        .join(', ')}
                    </span>
                  )}
              </div>

              {selectedPath && selectedPath.length >= 2 ? (
                <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] text-amber-200/90">
                  <Footprints className="h-3 w-3 text-amber-400" />
                  <span>
                    Route ({selectedPath.length - 1} {selectedPath.length - 1 === 1 ? 'hop' : 'hops'} · ~
                    {(selectedPath.length - 1) * 12}m):
                  </span>
                  <span className="text-zinc-200">
                    {selectedPath
                      .map((id) => {
                        const n = nodeById.get(id);
                        return n && (n.visited || n.scouted)
                          ? cleanRoomTitleForDisplay(n.title)
                          : 'Unexplored';
                      })
                      .join(' → ')}
                  </span>
                </div>
              ) : selectedNode.id !== myNode?.id ? (
                <div className="text-[11px] text-zinc-400">
                  No unlocked connected path from your current room yet.
                </div>
              ) : (
                <div className="text-[11px] text-zinc-400">
                  Select another revealed room on the map to preview and walk a connected route.
                </div>
              )}
            </div>
          ) : null}

          <div className="flex shrink-0 items-center gap-2">
            {selectedPath && selectedPath.length >= 2 && (
              world.gameMode === 'adventure' ? (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3 py-2 text-[11px] font-medium text-emerald-200">
                  <Footprints className="h-3.5 w-3.5 text-emerald-400" />
                  Walk out the Exit Door &amp; across the Overworld to travel here
                </div>
              ) : (
                <button
                  type="button"
                  disabled={aiBusy || isDead}
                  onClick={handleConfirmTravel}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow-lg transition hover:bg-amber-400 disabled:opacity-45"
                >
                  <Footprints className="h-3.5 w-3.5" />
                  Walk Path ({selectedPath.length - 1} {selectedPath.length - 1 === 1 ? 'hop' : 'hops'})
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
