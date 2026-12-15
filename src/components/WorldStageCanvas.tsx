import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Compass, DoorOpen, Footprints, MapPin, Sparkles } from 'lucide-react';
import { getDaylightPhase } from '../services/sim/clock';
import { getFollowersOfAccount } from '../services/sim/npcs';
import {
  findAdjacentInteractables,
  generateInteriorLayout,
  generateOverworldLayout,
  isInteriorWalkable,
  isOverworldWalkable,
  type SpatialEntityMarker,
} from '../services/sim/spatialWorld';
import { getPlayerNode, hasActiveLightInRoom } from '../services/sim/worldGraph';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import { getVisibleMapNodeIds } from './sidebar/SectorMapView';
import {
  BiomePropSvg,
  EntityMarkerSvg,
  FollowerTokenSvg,
  PlayerTokenSvg,
  StageSpriteDefs,
} from './stage/StageSprites';

const TILE_PX = 36;

export function WorldStageCanvas() {
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const activeAccount = useRpgStore(getActiveAccount);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const entries = useRpgStore((s) => s.entries);
  const travelToMapNode = useRpgStore((s) => s.travelToMapNode);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const updateMySpatialPos = useRpgStore((s) => s.updateMySpatialPos);

  const [collapsed, setCollapsed] = useState(false);
  const [viewMode, setViewMode] = useState<'overworld' | 'interior'>('interior');
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 6, y: 8 });
  const [followerPos, setFollowerPos] = useState<{ x: number; y: number }>({ x: 5, y: 8 });
  const [facing, setFacing] = useState<'up' | 'down' | 'left' | 'right'>('up');
  const [transitionFlash, setTransitionFlash] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const map = world?.campaignMap;
  const currentNode = useMemo(() => getPlayerNode(map, myProfile), [map, myProfile?.currentNodeId]);

  const visibleIds = useMemo(
    () => (map ? getVisibleMapNodeIds(map) : new Set<string>()),
    [map]
  );

  const overworld = useMemo(
    () => (world ? generateOverworldLayout(world, visibleIds) : null),
    [world, visibleIds]
  );

  const interior = useMemo(
    () => (world && currentNode ? generateInteriorLayout(currentNode, world, myAccountId) : null),
    [world, currentNode, myAccountId]
  );

  const myFollowers = useMemo(
    () => (world && myAccountId ? getFollowersOfAccount(world.npcs, myAccountId) : []),
    [world?.npcs, myAccountId]
  );

  // Latest NPC spoken line for floating speech bubble
  const latestNpcBubble = useMemo(() => {
    const recent = entries.slice(-3).reverse();
    const hit = recent.find((e) => e.kind === 'dialogue' && e.authorPeerId === 'npc');
    if (!hit) return null;
    return {
      name: hit.authorName,
      text: hit.content.replace(/^["“]|["”]$/g, '').slice(0, 48),
    };
  }, [entries]);

  // Sync spawn point when room changes
  useEffect(() => {
    if (!currentNode) return;
    if (viewMode === 'interior' && interior) {
      setPos({ x: interior.spawnX, y: interior.spawnY });
      setFollowerPos({ x: Math.max(1, interior.spawnX - 1), y: interior.spawnY });
    } else if (viewMode === 'overworld' && overworld) {
      const lm = overworld.landmarks.find((l) => l.refId === currentNode.id);
      if (lm) {
        setPos({ x: lm.x, y: lm.y });
        setFollowerPos({ x: Math.max(1, lm.x - 1), y: lm.y });
      }
    }
  }, [currentNode?.id, viewMode]);

  // Persist spatialPos to store for LLM Spatial Projection
  useEffect(() => {
    if (!world || world.gameMode !== 'adventure' || !currentNode) return;
    updateMySpatialPos({
      mode: viewMode,
      nodeId: currentNode.id,
      x: pos.x,
      y: pos.y,
      facing,
    });
  }, [world?.gameMode, currentNode?.id, viewMode, pos.x, pos.y, facing, updateMySpatialPos]);

  const activeEntities: SpatialEntityMarker[] = useMemo(() => {
    if (viewMode === 'overworld') return overworld?.landmarks ?? [];
    return interior?.entities ?? [];
  }, [viewMode, overworld, interior]);

  const nearbyInteractables = useMemo(
    () => findAdjacentInteractables(pos.x, pos.y, activeEntities, 1),
    [pos.x, pos.y, activeEntities]
  );

  const triggerPerspectiveShift = useCallback((nextMode: 'overworld' | 'interior') => {
    setTransitionFlash(true);
    window.setTimeout(() => {
      setViewMode(nextMode);
      window.setTimeout(() => setTransitionFlash(false), 180);
    }, 120);
  }, []);

  const stepBy = useCallback(
    (dx: number, dy: number) => {
      const nx = pos.x + dx;
      const ny = pos.y + dy;
      if (dx < 0) setFacing('left');
      else if (dx > 0) setFacing('right');
      else if (dy < 0) setFacing('up');
      else if (dy > 0) setFacing('down');

      const walkable =
        viewMode === 'overworld'
          ? Boolean(overworld && isOverworldWalkable(overworld, nx, ny))
          : Boolean(interior && isInteriorWalkable(interior, nx, ny));
      if (!walkable) return;

      setFollowerPos(pos);
      setPos({ x: nx, y: ny });
    },
    [pos, viewMode, overworld, interior]
  );

  const handleInteract = useCallback(
    (target: SpatialEntityMarker) => {
      if (target.interactAction === 'enter_landmark') {
        if (currentNode && target.refId !== currentNode.id) {
          travelToMapNode(target.refId);
          // Only shift perspective into the interior if the unified travel pipeline accepted the move
          const after = useRpgStore.getState();
          const acctId = getActiveAccount(after)?.id || after.selfPeerId;
          const movedNodeId = acctId ? after.participants[acctId]?.currentNodeId : undefined;
          if (movedNodeId !== target.refId) return;
        }
        triggerPerspectiveShift('interior');
        return;
      }
      if (target.interactAction === 'exit_overworld') {
        triggerPerspectiveShift('overworld');
        return;
      }
      if (target.interactAction === 'search_spot') {
        submitEntry('action', `@search ${target.label}`, { forceRoll: false });
        return;
      }
      if (target.interactAction === 'inspect_feature') {
        submitEntry('action', `@inspect ${target.label}`, { forceRoll: false });
        return;
      }
      if (target.interactAction === 'talk_npc') {
        submitEntry('dialogue', `Hey, got a minute?`, { targetLabel: target.label });
        return;
      }
      if (target.interactAction === 'use_facility') {
        submitEntry('action', `Use ${target.label}`, { forceRoll: false });
        return;
      }
      if (target.interactAction === 'engage_enemy') {
        submitEntry('action', `Strike ${target.label}`, { targetLabel: target.label });
      }
    },
    [currentNode, travelToMapNode, triggerPerspectiveShift, submitEntry]
  );

  // WASD / Arrow Keys + E to interact (ignored when typing inside an input/textarea)
  useEffect(() => {
    if (!world || world.gameMode !== 'adventure' || collapsed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') {
        e.preventDefault();
        stepBy(0, -1);
      } else if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') {
        e.preventDefault();
        stepBy(0, 1);
      } else if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') {
        e.preventDefault();
        stepBy(-1, 0);
      } else if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') {
        e.preventDefault();
        stepBy(1, 0);
      } else if ((e.key === 'e' || e.key === 'E') && nearbyInteractables[0]) {
        e.preventDefault();
        handleInteract(nearbyInteractables[0]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [world?.gameMode, collapsed, stepBy, nearbyInteractables, handleInteract]);

  if (!world || world.gameMode !== 'adventure' || !currentNode) return null;

  const gridW = viewMode === 'overworld' ? (overworld?.width ?? 18) : (interior?.width ?? 14);
  const gridH = viewMode === 'overworld' ? (overworld?.height ?? 12) : (interior?.height ?? 10);
  const viewW = gridW * TILE_PX;
  const viewH = gridH * TILE_PX;
  const palette = viewMode === 'overworld' ? overworld?.palette : interior?.palette;

  const lightInfo =
    viewMode === 'interior'
      ? hasActiveLightInRoom(participants, currentNode, getDaylightPhase(world.clock))
      : { isDark: false, hasLight: true };

  const handleStageClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const tx = Math.floor(((e.clientX - rect.left) / rect.width) * gridW);
    const ty = Math.floor(((e.clientY - rect.top) / rect.height) * gridH);

    // Clicking directly on an adjacent interactable triggers it; otherwise step toward the clicked tile
    const clickedEnt = activeEntities.find((ent) => ent.x === tx && ent.y === ty);
    if (clickedEnt && Math.abs(clickedEnt.x - pos.x) + Math.abs(clickedEnt.y - pos.y) <= 1) {
      handleInteract(clickedEnt);
      return;
    }
    const dx = tx === pos.x ? 0 : tx > pos.x ? 1 : -1;
    const dy = ty === pos.y ? 0 : ty > pos.y ? 1 : -1;
    if (Math.abs(tx - pos.x) >= Math.abs(ty - pos.y) && dx !== 0) {
      stepBy(dx, 0);
    } else if (dy !== 0) {
      stepBy(0, dy);
    }
  };

  const pxCenter = pos.x * TILE_PX + TILE_PX / 2;
  const pyCenter = pos.y * TILE_PX + TILE_PX / 2;

  return (
    <div className="shrink-0 border-b border-emerald-500/30 bg-zinc-950/95 px-3 py-2">
      <div className="mx-auto max-w-5xl">
        {/* Stage Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-200">
              {viewMode === 'overworld' ? (
                <>
                  <Compass className="h-3 w-3" /> Overworld · {overworld?.palette.label}
                </>
              ) : (
                <>
                  <MapPin className="h-3 w-3" /> Interior · {currentNode.title}
                </>
              )}
            </span>
            <span className="hidden text-[11px] text-zinc-400 sm:inline">
              WASD / Click to walk · <kbd className="rounded bg-zinc-800 px-1 font-mono text-[10px] text-zinc-200">E</kbd> to interact
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                triggerPerspectiveShift(viewMode === 'overworld' ? 'interior' : 'overworld')
              }
              className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-950/40 px-2 py-1 text-[10px] font-semibold text-sky-200 transition hover:border-sky-400"
            >
              {viewMode === 'overworld' ? (
                <>
                  <DoorOpen className="h-3 w-3" /> Zoom Into {currentNode.title.slice(0, 18)}
                </>
              ) : (
                <>
                  <Compass className="h-3 w-3" /> Step Out to Overworld
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-300 hover:border-zinc-700"
            >
              {collapsed ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
              {collapsed ? 'Show Stage' : 'Hide'}
            </button>
          </div>
        </div>

        {!collapsed && (
          <div className="mt-2 flex flex-col items-center gap-2 sm:flex-row sm:items-start">
            <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-black shadow-xl">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${viewW} ${viewH}`}
                onClick={handleStageClick}
                role="img"
                aria-label={
                  viewMode === 'overworld'
                    ? `Adventure Overworld: ${overworld?.palette.label}`
                    : `Adventure Interior: ${currentNode.title}`
                }
                className={`block h-auto max-h-[260px] w-full max-w-[648px] cursor-pointer select-none transition-opacity duration-150 ${
                  transitionFlash ? 'opacity-20' : 'opacity-100'
                }`}
              >
                <StageSpriteDefs />

                {/* 1. Tile Grid Layer */}
                {viewMode === 'overworld' && overworld
                  ? overworld.tiles.map((row, y) =>
                      row.map((tile, x) => {
                        const pal = overworld.palette;
                        const fill =
                          tile === 'water'
                            ? pal.overworldWater
                            : tile === 'road' || tile === 'landmark'
                              ? pal.overworldRoad
                              : (x + y) % 2 === 0
                                ? pal.overworldGround
                                : pal.overworldGroundAlt;
                        return (
                          <g key={`ow-${x}-${y}`} transform={`translate(${x * TILE_PX}, ${y * TILE_PX})`}>
                            <rect width={TILE_PX} height={TILE_PX} fill={fill} />
                            {tile === 'prop' && (
                              <BiomePropSvg
                                biomeId={pal.id}
                                accent={pal.interiorAccent}
                                groundAlt={pal.overworldGroundAlt}
                              />
                            )}
                          </g>
                        );
                      })
                    )
                  : interior?.tiles.map((row, y) =>
                      row.map((tile, x) => {
                        const pal = interior.palette;
                        const fill =
                          tile === 'wall'
                            ? pal.interiorWall
                            : tile === 'counter'
                              ? '#524336'
                              : tile === 'door_exit'
                                ? '#1e3a5f'
                                : tile === 'window' || tile === 'window_broken'
                                  ? '#1e293b'
                                  : (x + y) % 2 === 0
                                    ? pal.interiorFloor
                                    : pal.interiorFloorAlt;
                        return (
                          <g key={`in-${x}-${y}`} transform={`translate(${x * TILE_PX}, ${y * TILE_PX})`}>
                            <rect
                              width={TILE_PX}
                              height={TILE_PX}
                              fill={fill}
                              stroke="rgba(255,255,255,0.03)"
                              strokeWidth="0.6"
                            />
                            {(tile === 'window' || tile === 'window_broken') && (
                              <rect
                                x="6"
                                y="13"
                                width={TILE_PX - 12}
                                height="6"
                                rx="1.5"
                                fill={tile === 'window_broken' ? '#f43f5e' : '#38bdf8'}
                                className="cr-flicker"
                              />
                            )}
                          </g>
                        );
                      })
                    )}

                {/* 2. Interactive Entities Layer (Animated Vector Sprites) */}
                {activeEntities.map((ent) => (
                  <g
                    key={ent.id}
                    transform={`translate(${ent.x * TILE_PX}, ${ent.y * TILE_PX})`}
                  >
                    <EntityMarkerSvg
                      entity={ent}
                      biomeAccent={palette?.interiorAccent || '#38bdf8'}
                    />
                    {(ent.kind === 'landmark' || ent.kind === 'npc' || ent.kind === 'enemy') && (
                      <text
                        x={TILE_PX / 2}
                        y={TILE_PX + 1}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="700"
                        fontFamily="monospace"
                        fill="#f4f4f5"
                        stroke="#09090b"
                        strokeWidth="2.4"
                        paintOrder="stroke"
                      >
                        {ent.label.replace(/\s*\([^)]*\)\s*$/, '').slice(0, 14)}
                      </text>
                    )}
                  </g>
                ))}

                {/* 3. Trailing Follower Sprite */}
                {myFollowers.length > 0 && (
                  <g
                    style={{
                      transform: `translate(${followerPos.x * TILE_PX}px, ${followerPos.y * TILE_PX}px)`,
                      transition: 'transform 140ms ease-out',
                    }}
                  >
                    <FollowerTokenSvg role={myFollowers[0].role} />
                  </g>
                )}

                {/* 4. Active Player Sprite */}
                <g
                  style={{
                    transform: `translate(${pos.x * TILE_PX}px, ${pos.y * TILE_PX}px)`,
                    transition: 'transform 120ms ease-out',
                  }}
                >
                  <PlayerTokenSvg
                    color={myProfile?.color || '#f59e0b'}
                    initial={(myProfile?.name || 'P').slice(0, 1).toUpperCase()}
                    facing={facing}
                  />
                </g>

                {/* 5. Dynamic Darkness / Flashlight Vignette */}
                {lightInfo.isDark && (
                  <>
                    <defs>
                      <radialGradient
                        id="cr-darkness-mask"
                        gradientUnits="userSpaceOnUse"
                        cx={pxCenter}
                        cy={pyCenter}
                        r={lightInfo.hasLight ? TILE_PX * 4.5 : TILE_PX * 2.3}
                      >
                        <stop offset="0%" stopColor="#000000" stopOpacity="0" />
                        <stop
                          offset="100%"
                          stopColor="#000000"
                          stopOpacity={lightInfo.hasLight ? '0.6' : '0.88'}
                        />
                      </radialGradient>
                    </defs>
                    <rect
                      width={viewW}
                      height={viewH}
                      fill="url(#cr-darkness-mask)"
                      pointerEvents="none"
                    />
                  </>
                )}
              </svg>

              {latestNpcBubble && viewMode === 'interior' && (
                <div className="pointer-events-none absolute top-2 left-2 max-w-[85%] rounded-lg border border-sky-500/40 bg-zinc-950/90 px-2.5 py-1 text-[10px] text-sky-100 shadow-lg backdrop-blur-xs">
                  <strong className="text-sky-300">{latestNpcBubble.name}:</strong> “{latestNpcBubble.text}”
                </div>
              )}
            </div>

            {/* Right Contextual Proximity Controls */}
            <div className="flex w-full flex-col gap-1.5 sm:w-56">
              <div className="rounded-lg border border-zinc-800/90 bg-zinc-900/60 p-2 text-[11px]">
                <div className="mb-1 flex items-center gap-1 font-mono text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                  <Footprints className="h-3 w-3 text-emerald-400" />
                  Nearby ({nearbyInteractables.length})
                </div>
                {nearbyInteractables.length === 0 ? (
                  <p className="text-[10px] text-zinc-500">
                    Walk next to a {viewMode === 'overworld' ? 'landmark' : 'door, container, or person'} to interact.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {nearbyInteractables.slice(0, 3).map((ent) => (
                      <button
                        key={ent.id}
                        type="button"
                        onClick={() => handleInteract(ent)}
                        className="flex w-full items-center justify-between gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/12 px-2 py-1 text-left text-[11px] font-semibold text-amber-100 transition hover:bg-amber-500/20"
                      >
                        <span className="flex min-w-0 items-center gap-1.5 truncate">
                          <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0">
                            <EntityMarkerSvg
                              entity={ent}
                              biomeAccent={palette?.interiorAccent || '#38bdf8'}
                            />
                          </svg>
                          <span className="truncate">{ent.label}</span>
                        </span>
                        <span className="shrink-0 rounded bg-amber-500/25 px-1 font-mono text-[9px] text-amber-200">
                          [E]
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Compact Mobile D-Pad */}
              <div className="grid grid-cols-3 gap-1 sm:hidden">
                <div />
                <button
                  type="button"
                  onClick={() => stepBy(0, -1)}
                  className="rounded border border-zinc-800 bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
                >
                  ▲
                </button>
                <div />
                <button
                  type="button"
                  onClick={() => stepBy(-1, 0)}
                  className="rounded border border-zinc-800 bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
                >
                  ◀
                </button>
                <button
                  type="button"
                  onClick={() => stepBy(0, 1)}
                  className="rounded border border-zinc-800 bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
                >
                  ▼
                </button>
                <button
                  type="button"
                  onClick={() => stepBy(1, 0)}
                  className="rounded border border-zinc-800 bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
                >
                  ▶
                </button>
              </div>

              <div className="rounded-lg border border-zinc-800/60 bg-zinc-950/70 px-2 py-1.5 text-[10px] text-zinc-400">
                <Sparkles className="mr-1 inline h-3 w-3 text-amber-400" />
                Walking is 0ms &amp; free — LLM narrates arrivals, interactions &amp; roleplay.
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
