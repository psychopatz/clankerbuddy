import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Clock,
  CloudRain,
  Compass,
  DoorOpen,
  FastForward,
  Footprints,
  MapPin,
  MessageSquare,
  RotateCw,
  Swords,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { getDaylightPhase, getLunarPhaseInfo } from '../services/sim/clock';
import { stepRoomEntitiesAi, type GridCoord } from '../services/sim/entityAi';
import { getFollowersOfAccount } from '../services/sim/npcs';
import {
  findAdjacentInteractables,
  generateInteriorLayout,
  generateOverworldLayout,
  isInteriorWalkable,
  isOverworldWalkable,
  type SpatialEntityMarker,
} from '../services/sim/spatialWorld';
import { getPlayerNode, hasActiveLightInRoom, inferNodeShelter } from '../services/sim/worldGraph';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import { CombatStageBanner } from './CombatStageBanner';
import { Composer } from './Composer';
import { StoryFeed } from './StoryFeed';
import { WritingIndicatorBar } from './WritingIndicatorBar';
import { getVisibleMapNodeIds } from './sidebar/SectorMapView';
import { resolveAtmosphereVisuals, StageAtmosphereSvg } from './stage/StageAtmosphere';
import {
  BiomePropSvg,
  EntityMarkerSvg,
  FloorDecorSvg,
  FollowerTokenSvg,
  PlayerTokenSvg,
  StageSpriteDefs,
} from './stage/sprites';

const TILE_PX = 36;

type MoveStance = 'sneak' | 'walk' | 'sprint';

const STANCE_CONFIG: Record<
  MoveStance,
  { label: string; interiorCost: number; overworldCost: number; steps: number; noise: number }
> = {
  sneak: { label: 'Sneak', interiorCost: 4, overworldCost: 8, steps: 1, noise: 0 },
  walk: { label: 'Walk', interiorCost: 3, overworldCost: 6, steps: 1, noise: 2 },
  sprint: { label: 'Sprint', interiorCost: 7, overworldCost: 12, steps: 2, noise: 12 },
};

interface WorldStageCanvasProps {
  onOpenOoc?: () => void;
}

type InteractionPanelMode =
  | { kind: 'closed' }
  | { kind: 'dialogue'; title: string; subtitle?: string }
  | { kind: 'action'; title: string; subtitle?: string }
  | { kind: 'log' };

interface NoiseRipple {
  id: number;
  x: number;
  y: number;
  color: string;
}

export function WorldStageCanvas({ onOpenOoc }: WorldStageCanvasProps) {
  const world = useRpgStore((s) => s.world);
  const role = useRpgStore((s) => s.role);
  const participants = useRpgStore((s) => s.participants);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const activeAccount = useRpgStore(getActiveAccount);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const entries = useRpgStore((s) => s.entries);
  const travelToMapNode = useRpgStore((s) => s.travelToMapNode);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const updateMySpatialPos = useRpgStore((s) => s.updateMySpatialPos);
  const spendAdventureStep = useRpgStore((s) => s.spendAdventureStep);
  const proposeTimeSkip = useRpgStore((s) => s.proposeTimeSkip);
  const voteTimeSkip = useRpgStore((s) => s.voteTimeSkip);

  const [viewMode, setViewMode] = useState<'overworld' | 'interior'>('interior');
  const [stance, setStance] = useState<MoveStance>('walk');
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 6, y: 8 });
  const [followerPos, setFollowerPos] = useState<{ x: number; y: number }>({ x: 5, y: 8 });
  const [facing, setFacing] = useState<'up' | 'down' | 'left' | 'right'>('up');
  const [transitionFlash, setTransitionFlash] = useState(false);
  const [panel, setPanel] = useState<InteractionPanelMode>({ kind: 'closed' });
  const [ripples, setRipples] = useState<NoiseRipple[]>([]);
  const [hoverInfo, setHoverInfo] = useState<{ label: string; detail: string } | null>(null);
  const [entityPosOverrides, setEntityPosOverrides] = useState<Record<string, GridCoord>>({});
  const [lastNoisePos, setLastNoisePos] = useState<GridCoord | null>(null);
  const lastClockMinsRef = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const map = world?.campaignMap;
  const currentNode = useMemo(() => getPlayerNode(map, myProfile), [map, myProfile?.currentNodeId]);
  const combatActive = Boolean(world?.combat?.active);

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

  const visibleTeammates = useMemo(() => {
    if (!currentNode) return [];
    const onlineSet = new Set(onlineAccountIds);
    return Object.values(participants).filter((p) => {
      if (p.accountId === myAccountId) return false;
      if (onlineSet.size > 0 && !onlineSet.has(p.accountId)) return false;
      if (viewMode === 'overworld') return true;
      const pNodeId = p.currentNodeId || map?.activeNodeId;
      return pNodeId === currentNode.id;
    });
  }, [participants, onlineAccountIds, myAccountId, viewMode, currentNode?.id, map?.activeNodeId]);

  const latestNpcBubble = useMemo(() => {
    const recent = entries.slice(-4).reverse();
    const hit = recent.find((e) => e.kind === 'dialogue' && e.authorPeerId === 'npc');
    if (!hit) return null;
    return {
      name: hit.authorName,
      text: hit.content.replace(/^["“]|["”]$/g, '').slice(0, 86),
    };
  }, [entries]);

  const latestGmSnippet = useMemo(() => {
    const hit = [...entries].reverse().find((e) => e.kind === 'gm');
    if (!hit) return null;
    return hit.content.replace(/\s+/g, ' ').trim().slice(0, 140);
  }, [entries]);

  const emitNoiseRipple = useCallback((x: number, y: number, color = '#f59e0b') => {
    setLastNoisePos({ x, y });
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev.slice(-3), { id, x, y, color }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 950);
  }, []);

  // Sync spawn point and reset entity AI overrides when room changes
  useEffect(() => {
    if (!currentNode) return;
    setEntityPosOverrides({});
    setLastNoisePos(null);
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

  // Step recipe-driven Entity AI whenever the World Clock advances (End Turn / Action / Movement)
  useEffect(() => {
    const mins = world?.clock?.totalMinutes ?? 0;
    if (lastClockMinsRef.current === null) {
      lastClockMinsRef.current = mins;
      return;
    }
    if (mins <= lastClockMinsRef.current) return;
    const delta = mins - lastClockMinsRef.current;
    lastClockMinsRef.current = mins;
    if (viewMode !== 'interior' || !interior || !currentNode || !world) return;
    // Only step AI on turns/meaningful ticks (>= 3m) or loud noise
    if (delta < 3 && !lastNoisePos) return;

    const dl = getDaylightPhase(world.clock);
    const lt = hasActiveLightInRoom(participants, currentNode, dl, {
      moonlightFactor: world.weather?.moonlightFactor,
      darknessMode: world.schema?.darknessMode,
    });
    setEntityPosOverrides((prev) => {
      const res = stepRoomEntitiesAi({
        layout: interior,
        entities: interior.entities,
        currentPositions: prev,
        playerPos: pos,
        playerSneaking: stance === 'sneak',
        isDarkUnlit: lt.isDark && !lt.hasLight && !lt.moonlightLit,
        lastNoisePos,
        tickSeed: mins,
      });
      return res.nextPositions;
    });
  }, [world?.clock?.totalMinutes, viewMode, interior, currentNode?.id]);

  // Persist & broadcast spatialPos for multiplayer + LLM projection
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
    return (interior?.entities ?? []).map((ent) => {
      const ov = entityPosOverrides[ent.id];
      return ov ? { ...ent, x: ov.x, y: ov.y } : ent;
    });
  }, [viewMode, overworld, interior, entityPosOverrides]);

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

  // Terminus-style AP/Stamina movement step
  const stepBy = useCallback(
    (dx: number, dy: number) => {
      if (dx < 0) setFacing('left');
      else if (dx > 0) setFacing('right');
      else if (dy < 0) setFacing('up');
      else if (dy > 0) setFacing('down');

      const cfg = STANCE_CONFIG[stance];
      let targetX = pos.x;
      let targetY = pos.y;
      let movedSteps = 0;

      for (let s = 0; s < cfg.steps; s += 1) {
        const nx = targetX + dx;
        const ny = targetY + dy;
        const walkable =
          viewMode === 'overworld'
            ? Boolean(overworld && isOverworldWalkable(overworld, nx, ny))
            : Boolean(interior && isInteriorWalkable(interior, nx, ny));
        if (!walkable) break;
        targetX = nx;
        targetY = ny;
        movedSteps += 1;
      }

      if (movedSteps === 0) return;

      const staminaCost = viewMode === 'overworld' ? cfg.overworldCost : cfg.interiorCost;
      const mins = viewMode === 'overworld' ? 10 : 1;
      const ok = spendAdventureStep(staminaCost, mins, cfg.noise);
      if (!ok) return;

      if (cfg.noise >= 10) {
        emitNoiseRipple(targetX, targetY, '#f59e0b');
      }

      setFollowerPos(pos);
      setPos({ x: targetX, y: targetY });
    },
    [pos, stance, viewMode, overworld, interior, spendAdventureStep, emitNoiseRipple]
  );

  const handleInteract = useCallback(
    (target: SpatialEntityMarker) => {
      if (target.interactAction === 'enter_landmark') {
        if (currentNode && target.refId !== currentNode.id) {
          travelToMapNode(target.refId);
          const after = useRpgStore.getState();
          const acctId = getActiveAccount(after)?.id || after.selfPeerId;
          const movedNodeId = acctId ? after.participants[acctId]?.currentNodeId : undefined;
          if (movedNodeId !== target.refId) return;
        }
        triggerPerspectiveShift('interior');
        return;
      }
      if (target.interactAction === 'exit_overworld') {
        setPanel({ kind: 'closed' });
        triggerPerspectiveShift('overworld');
        return;
      }
      if (target.interactAction === 'search_spot') {
        emitNoiseRipple(target.x, target.y, '#34d399');
        setPanel({ kind: 'action', title: `Searching ${target.label}`, subtitle: 'Container' });
        submitEntry('action', `@search ${target.label}`, { forceRoll: false });
        return;
      }
      if (target.interactAction === 'inspect_feature') {
        setPanel({ kind: 'action', title: `Inspecting ${target.label}`, subtitle: 'Room Feature' });
        submitEntry('action', `@inspect ${target.label}`, { forceRoll: false });
        return;
      }
      if (target.interactAction === 'talk_npc') {
        setPanel({
          kind: 'dialogue',
          title: target.label,
          subtitle: target.sublabel ? `Conversation · ${target.sublabel}` : 'Conversation',
        });
        submitEntry('dialogue', `Hey, got a minute?`, { targetLabel: target.label });
        return;
      }
      if (target.interactAction === 'use_facility') {
        setPanel({ kind: 'action', title: target.label, subtitle: 'Safehouse Facility' });
        submitEntry('action', `Use ${target.label}`, { forceRoll: false });
        return;
      }
      if (target.interactAction === 'engage_enemy') {
        emitNoiseRipple(target.x, target.y, '#f43f5e');
        setPanel({ kind: 'action', title: `Combat · ${target.label}`, subtitle: 'Hostile Encounter' });
        submitEntry('action', `Strike ${target.label}`, { targetLabel: target.label });
      }
    },
    [currentNode, travelToMapNode, triggerPerspectiveShift, submitEntry, emitNoiseRipple]
  );

  const isDrawerOpen = combatActive || panel.kind !== 'closed';

  // WASD / Arrow Keys + E to interact + Space to End Turn + Esc to close drawer
  useEffect(() => {
    if (!world || world.gameMode !== 'adventure') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && panel.kind !== 'closed' && !combatActive) {
        setPanel({ kind: 'closed' });
        return;
      }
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
      } else if (e.key === ' ' && !isDrawerOpen) {
        e.preventDefault();
        proposeTimeSkip(15, 'End Turn');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    world?.gameMode,
    panel.kind,
    combatActive,
    isDrawerOpen,
    stepBy,
    nearbyInteractables,
    handleInteract,
    proposeTimeSkip,
  ]);

  if (!world || world.gameMode !== 'adventure' || !currentNode) return null;

  const gridW = viewMode === 'overworld' ? (overworld?.width ?? 18) : (interior?.width ?? 14);
  const gridH = viewMode === 'overworld' ? (overworld?.height ?? 12) : (interior?.height ?? 10);
  const viewW = gridW * TILE_PX;
  const viewH = gridH * TILE_PX;
  const palette = viewMode === 'overworld' ? overworld?.palette : interior?.palette;

  const daylight = getDaylightPhase(world.clock);
  const lunarInfo = getLunarPhaseInfo(world.clock?.day);
  const shelter = inferNodeShelter(currentNode);
  const isExposed =
    viewMode === 'overworld' ||
    shelter === 'outdoor' ||
    (shelter === 'indoor_sealed' && currentNode.roofIntact === false);
  const atmoSpec = resolveAtmosphereVisuals(world.weather, daylight);

  const lightInfo =
    viewMode === 'interior'
      ? hasActiveLightInRoom(participants, currentNode, daylight, {
          moonlightFactor: world.weather?.moonlightFactor,
          darknessMode: world.schema?.darknessMode,
        })
      : {
          isDark: daylight === 'night' && (world.weather?.moonlightFactor ?? 0.35) < 0.65,
          hasLight: true,
          moonlightLit: daylight === 'night' && (world.weather?.moonlightFactor ?? 0.35) >= 0.65,
          visionRadiusTiles: daylight === 'night' ? 5.2 : 8,
        };

  const getGridCoords = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const tx = Math.floor(((e.clientX - rect.left) / rect.width) * gridW);
    const ty = Math.floor(((e.clientY - rect.top) / rect.height) * gridH);
    return { tx, ty };
  };

  const handleStageClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const coords = getGridCoords(e);
    if (!coords) return;
    const { tx, ty } = coords;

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

  const handleStageMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const coords = getGridCoords(e);
    if (!coords) return;
    const { tx, ty } = coords;
    const ent = activeEntities.find((item) => item.x === tx && item.y === ty);
    if (ent) {
      const dist = Math.abs(ent.x - pos.x) + Math.abs(ent.y - pos.y);
      setHoverInfo({
        label: ent.label,
        detail:
          ent.kind === 'spot'
            ? ent.searched
              ? 'Searched · Picked clean'
              : dist <= 1
                ? 'Click or [E] to Search'
                : 'Walk adjacent to Search'
            : ent.sublabel || (dist <= 1 ? 'Click or [E] to Interact' : 'Walk adjacent'),
      });
      return;
    }
    const cfg = STANCE_CONFIG[stance];
    const stepCost = viewMode === 'overworld' ? cfg.overworldCost : cfg.interiorCost;
    setHoverInfo({
      label: `${cfg.label} (${stepCost} Stamina)`,
      detail: viewMode === 'overworld' ? '+10m per step' : '+1m per step',
    });
  };

  const pxCenter = pos.x * TILE_PX + TILE_PX / 2;
  const pyCenter = pos.y * TILE_PX + TILE_PX / 2;
  const pendingSkip = world.pendingTimeSkip;
  const onlineCount = Math.max(1, onlineAccountIds.filter((id) => Boolean(participants[id])).length);
  const iAmReady = Boolean(pendingSkip && myAccountId && pendingSkip.readyAccountIds.includes(myAccountId));
  const curStamina = myProfile?.energy ?? 0;
  const maxStamina = Math.max(1, myProfile?.maxEnergy ?? 100);
  const staminaPct = Math.round((curStamina / maxStamina) * 100);
  const roomHash = currentNode.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-950">
      {/* Fullscreen Interactive 2D Animated SVG World Viewport */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_center,rgba(24,24,27,0.9),rgba(9,9,11,1))] p-2 sm:p-3">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${viewW} ${viewH}`}
          preserveAspectRatio="xMidYMid meet"
          onClick={handleStageClick}
          onMouseMove={handleStageMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
          role="img"
          aria-label={
            viewMode === 'overworld'
              ? `Adventure Overworld: ${overworld?.palette.label}`
              : `Adventure Interior: ${currentNode.title}`
          }
          className={`h-full w-full max-h-full max-w-full cursor-pointer select-none rounded-2xl border border-zinc-800/90 bg-black shadow-2xl transition-opacity duration-150 ${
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
                      {tile === 'floor' && (
                        <FloorDecorSvg seed={roomHash + x * 13 + y * 29} accent={pal.interiorAccent} />
                      )}
                      {(tile === 'window' || tile === 'window_broken') && (
                        <rect
                          x="6"
                          y="13"
                          width={TILE_PX - 12}
                          height="6"
                          rx="1.5"
                          fill={
                            tile === 'window_broken'
                              ? '#f43f5e'
                              : daylight === 'night'
                                ? '#1d4ed8'
                                : daylight === 'dusk' || daylight === 'dawn'
                                  ? '#f59e0b'
                                  : atmoSpec.particleColor
                          }
                          className="cr-flicker"
                        />
                      )}
                    </g>
                  );
                })
              )}

          {/* 2. Interactive Entities Layer (Modular Semantic Animated SVGs with smooth AI slide) */}
          {activeEntities.map((ent) => (
            <g
              key={ent.id}
              style={{
                transform: `translate(${ent.x * TILE_PX}px, ${ent.y * TILE_PX}px)`,
                transition: 'transform 220ms ease-out',
              }}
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

          {/* 3. Live Multiplayer Teammates */}
          {visibleTeammates.map((peer, idx) => {
            let tx = peer.spatialPos?.x ?? (viewMode === 'interior' ? 5 + idx : 2 + idx);
            let ty = peer.spatialPos?.y ?? (viewMode === 'interior' ? 7 : 2);
            if (viewMode === 'overworld' && overworld && peer.spatialPos?.mode !== 'overworld') {
              const peerNodeId = peer.currentNodeId || map?.activeNodeId;
              const lm = overworld.landmarks.find((l) => l.refId === peerNodeId);
              if (lm) {
                tx = Math.min(gridW - 1, lm.x + 1);
                ty = lm.y;
              }
            }
            return (
              <g
                key={`peer-${peer.accountId}`}
                style={{
                  transform: `translate(${tx * TILE_PX}px, ${ty * TILE_PX}px)`,
                  transition: 'transform 130ms ease-out',
                }}
              >
                <PlayerTokenSvg
                  color={peer.color || '#38bdf8'}
                  initial={(peer.name || 'P').slice(0, 1).toUpperCase()}
                  facing={peer.spatialPos?.facing || 'down'}
                />
                <text
                  x={TILE_PX / 2}
                  y={-2}
                  textAnchor="middle"
                  fontSize="8"
                  fontWeight="700"
                  fontFamily="monospace"
                  fill="#bae6fd"
                  stroke="#09090b"
                  strokeWidth="2.2"
                  paintOrder="stroke"
                >
                  {peer.name.slice(0, 12)}
                </text>
              </g>
            );
          })}

          {/* 4. Trailing Follower Sprite */}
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

          {/* 5. Active Local Player Sprite */}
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
              sneaking={stance === 'sneak'}
            />
          </g>

          {/* 6. Animated SVG Noise Ripples (Sprint / Noisy Actions) */}
          {ripples.map((r) => (
            <circle
              key={r.id}
              cx={r.x * TILE_PX + TILE_PX / 2}
              cy={r.y * TILE_PX + TILE_PX / 2}
              r={16}
              fill="none"
              stroke={r.color}
              strokeWidth="2.2"
              className="cr-noise-ring"
              pointerEvents="none"
            />
          ))}

          {/* 7. Dynamic Reactive Weather + Time-of-Day + Custom Hue Tinting Atmosphere */}
          <StageAtmosphereSvg
            width={viewW}
            height={viewH}
            weather={world.weather}
            daylight={daylight}
            isExposed={isExposed}
          />

          {/* 8. Dynamic Darkness / Flashlight Vignette */}
          {lightInfo.isDark && (
            <>
              <defs>
                <radialGradient
                  id="cr-darkness-mask"
                  gradientUnits="userSpaceOnUse"
                  cx={pxCenter}
                  cy={pyCenter}
                  r={TILE_PX * lightInfo.visionRadiusTiles}
                >
                  <stop offset="0%" stopColor="#000000" stopOpacity="0" />
                  <stop
                    offset="100%"
                    stopColor={lightInfo.moonlightLit ? '#0f172a' : '#000000'}
                    stopOpacity={
                      lightInfo.moonlightLit
                        ? '0.46'
                        : lightInfo.hasLight
                          ? '0.58'
                          : world.schema?.darknessMode === 'hardcore'
                            ? '0.96'
                            : '0.86'
                    }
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

        {/* Top Floating HUD Bar */}
        <div className="pointer-events-none absolute top-3 right-3 left-3 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/85 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-md">
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-200">
              {viewMode === 'overworld' ? (
                <>
                  <Compass className="h-3 w-3" /> Overworld · {overworld?.palette.label}
                </>
              ) : (
                <>
                  <MapPin className="h-3 w-3" />{' '}
                  {shelter === 'outdoor'
                    ? 'Outdoor'
                    : shelter === 'covered_open'
                      ? 'Covered'
                      : 'Interior'}{' '}
                  · {currentNode.title}
                </>
              )}
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2 py-0.5 font-mono text-[10px] capitalize text-zinc-200"
              title="Live weather, lunar cycle & time-of-day atmosphere"
            >
              <CloudRain className="h-3 w-3" style={{ color: atmoSpec.particleColor }} />
              {atmoSpec.label} · {daylight}
              {(daylight === 'night' || daylight === 'dusk') && (
                <span className="ml-0.5 text-sky-200">
                  · {lunarInfo.glyph} {lunarInfo.label}
                </span>
              )}
            </span>
            {visibleTeammates.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-200">
                <Users className="h-3 w-3" /> +{visibleTeammates.length} nearby
              </span>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/85 px-2 py-1.5 shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={() => proposeTimeSkip(60, 'Rest & recover')}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-200 transition hover:bg-amber-500/20"
            >
              <Clock className="h-3 w-3" />
              Rest 1h
            </button>
            <button
              type="button"
              onClick={() =>
                triggerPerspectiveShift(viewMode === 'overworld' ? 'interior' : 'overworld')
              }
              className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-950/50 px-2 py-1 text-[10px] font-semibold text-sky-200 transition hover:border-sky-400"
            >
              {viewMode === 'overworld' ? (
                <>
                  <DoorOpen className="h-3 w-3" /> Zoom Into {currentNode.title.slice(0, 16)}
                </>
              ) : (
                <>
                  <Compass className="h-3 w-3" /> Overworld
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                setPanel((cur) => (cur.kind === 'log' ? { kind: 'closed' } : { kind: 'log' }))
              }
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                panel.kind === 'log'
                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                  : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-600'
              }`}
            >
              <BookOpen className="h-3 w-3" />
              Story Log
            </button>
          </div>
        </div>

        {/* Hover Tile / Entity Cost & Risk Preview Pill */}
        {!isDrawerOpen && hoverInfo && (
          <div className="pointer-events-none absolute top-16 right-4 hidden rounded-lg border border-zinc-800/90 bg-zinc-950/90 px-2.5 py-1 text-[10px] text-zinc-200 shadow-lg backdrop-blur-md sm:block">
            <span className="font-semibold text-amber-200">{hoverInfo.label}</span>
            <span className="ml-1.5 text-zinc-400">· {hoverInfo.detail}</span>
          </div>
        )}

        {/* Co-op Multiplayer Time-Skip / Turn Ready Check Banner */}
        {pendingSkip && (
          <div className="absolute top-16 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-amber-500/50 bg-zinc-950/95 px-3 py-2 text-xs text-amber-100 shadow-2xl backdrop-blur-md">
            <Clock className="h-4 w-4 text-amber-400" />
            <span>
              <strong>{pendingSkip.proposerName}</strong> proposed passing{' '}
              <strong>
                {pendingSkip.minutes >= 60
                  ? `${(pendingSkip.minutes / 60).toFixed(pendingSkip.minutes % 60 === 0 ? 0 : 1)}h`
                  : `${pendingSkip.minutes}m`}
              </strong>{' '}
              ({pendingSkip.reason}) ·{' '}
              <span className="font-mono text-amber-300">
                {pendingSkip.readyAccountIds.length}/{onlineCount} Ready
              </span>
            </span>
            {!iAmReady && (
              <button
                type="button"
                onClick={() => voteTimeSkip('ready')}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400"
              >
                <Check className="h-3 w-3" /> Ready
              </button>
            )}
            {role === 'host' && (
              <button
                type="button"
                onClick={() => voteTimeSkip('force')}
                className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/20 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
              >
                <FastForward className="h-3 w-3" /> Skip Now
              </button>
            )}
            <button
              type="button"
              onClick={() => voteTimeSkip('cancel')}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Floating NPC Speech Bubble */}
        {!isDrawerOpen && latestNpcBubble && viewMode === 'interior' && (
          <div className="pointer-events-none absolute top-16 left-4 max-w-md rounded-xl border border-sky-500/45 bg-zinc-950/90 px-3 py-1.5 text-xs text-sky-100 shadow-xl backdrop-blur-md">
            <strong className="text-sky-300">{latestNpcBubble.name}:</strong> “{latestNpcBubble.text}”
          </div>
        )}

        {/* Bottom-Left Subtle Exploration Whisper */}
        {!isDrawerOpen && latestGmSnippet && (
          <button
            type="button"
            onClick={() => setPanel({ kind: 'log' })}
            className="absolute bottom-3 left-3 hidden max-w-xs rounded-xl border border-zinc-800/90 bg-zinc-950/85 px-3 py-2 text-left text-[11px] leading-snug text-zinc-300 shadow-lg backdrop-blur-md transition hover:border-zinc-700 lg:block"
          >
            <span className="mr-1.5 font-mono text-[9px] font-bold uppercase text-amber-400">
              GM
            </span>
            {latestGmSnippet}…
          </button>
        )}

        {/* Bottom-Center Terminus AP/Stamina Stance & End Turn Bar */}
        {!isDrawerOpen && (
          <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-zinc-800/90 bg-zinc-950/90 px-3 py-1.5 text-[11px] shadow-2xl backdrop-blur-md">
            {/* Live Stamina Gauge */}
            <div className="flex items-center gap-1.5" title="Stamina / Action Points">
              <Zap className="h-3.5 w-3.5 text-sky-400" />
              <div className="w-16 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-2 rounded-full transition-all ${
                    staminaPct <= 20 ? 'bg-rose-500' : staminaPct <= 50 ? 'bg-amber-400' : 'bg-sky-400'
                  }`}
                  style={{ width: `${staminaPct}%` }}
                />
              </div>
              <span className="font-mono text-[10px] font-semibold text-sky-200">
                {curStamina}/{maxStamina}
              </span>
            </div>

            <div className="h-4 w-px bg-zinc-800" />

            {/* Stance Pills */}
            <div className="flex items-center gap-1">
              {(['sneak', 'walk', 'sprint'] as MoveStance[]).map((s) => {
                const cfg = STANCE_CONFIG[s];
                const cost = viewMode === 'overworld' ? cfg.overworldCost : cfg.interiorCost;
                const active = stance === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={(e) => {
                      setStance(s);
                      e.currentTarget.blur();
                    }}
                    className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
                      active
                        ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                    title={`${cfg.label}: ${cost} Stamina${cfg.steps > 1 ? ` · ${cfg.steps} tiles` : ''}`}
                  >
                    {cfg.label} <span className="opacity-70">{cost}</span>
                  </button>
                );
              })}
            </div>

            <div className="h-4 w-px bg-zinc-800" />

            {/* Terminus End Turn [Space] */}
            <button
              type="button"
              onClick={() => proposeTimeSkip(15, 'End Turn')}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold text-amber-200 transition hover:bg-amber-500/25"
              title="End Turn (+15m world tick, recover Stamina)"
            >
              <RotateCw className="h-3 w-3" />
              End Turn
              <kbd className="hidden rounded bg-amber-500/20 px-1 font-mono text-[9px] sm:inline">
                Space
              </kbd>
            </button>
          </div>
        )}

        {/* Bottom-Right Floating Nearby [E] Interactables & Mobile D-Pad */}
        {!isDrawerOpen && (
          <div className="absolute right-3 bottom-16 flex w-56 flex-col gap-2 sm:bottom-14">
            <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-2.5 text-[11px] shadow-xl backdrop-blur-md">
              <div className="mb-1.5 flex items-center justify-between font-mono text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                <span className="flex items-center gap-1">
                  <Footprints className="h-3 w-3 text-emerald-400" />
                  Nearby ({nearbyInteractables.length})
                </span>
                <span className="text-zinc-500">WASD · E</span>
              </div>
              {nearbyInteractables.length === 0 ? (
                <p className="text-[10px] text-zinc-500">
                  Walk next to a {viewMode === 'overworld' ? 'landmark' : 'door, object, or person'} to interact.
                </p>
              ) : (
                <div className="space-y-1">
                  {nearbyInteractables.slice(0, 3).map((ent) => (
                    <button
                      key={ent.id}
                      type="button"
                      onClick={() => handleInteract(ent)}
                      className="flex w-full items-center justify-between gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1.5 text-left text-[11px] font-semibold text-amber-100 transition hover:bg-amber-500/25"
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
                      <span className="shrink-0 rounded bg-amber-500/25 px-1.5 py-0.5 font-mono text-[9px] text-amber-200">
                        [E]
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Compact Mobile D-Pad */}
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1.5 sm:hidden">
              <div />
              <button
                type="button"
                onClick={() => stepBy(0, -1)}
                className="rounded bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                onClick={() => stepBy(-1, 0)}
                className="rounded bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
              >
                ◀
              </button>
              <button
                type="button"
                onClick={() => stepBy(0, 1)}
                className="rounded bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
              >
                ▼
              </button>
              <button
                type="button"
                onClick={() => stepBy(1, 0)}
                className="rounded bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
              >
                ▶
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Properly Bounded, Scrollable Contextual Interaction / Combat / Story Modal Sheet */}
      {isDrawerOpen && (
        <div className="absolute inset-0 z-30 flex items-end justify-center bg-black/45 p-2 backdrop-blur-[2px] sm:items-center sm:p-4">
          <div className="flex h-[82%] max-h-[760px] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950/95 shadow-2xl">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs">
                {combatActive ? (
                  <Swords className="h-4 w-4 text-rose-400" />
                ) : panel.kind === 'dialogue' ? (
                  <MessageSquare className="h-4 w-4 text-sky-400" />
                ) : (
                  <BookOpen className="h-4 w-4 text-emerald-400" />
                )}
                <span className="font-semibold text-zinc-100">
                  {combatActive
                    ? 'Active Combat Encounter'
                    : panel.kind === 'log'
                      ? 'Story Log & Actions'
                      : panel.kind !== 'closed'
                        ? panel.title
                        : 'Interaction'}
                </span>
                {!combatActive && panel.kind !== 'closed' && panel.kind !== 'log' && panel.subtitle && (
                  <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                    {panel.subtitle}
                  </span>
                )}
              </div>
              {!combatActive && (
                <button
                  type="button"
                  onClick={() => setPanel({ kind: 'closed' })}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-800"
                >
                  <X className="h-3.5 w-3.5" />
                  Back to Exploring
                </button>
              )}
            </div>

            <CombatStageBanner />
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <StoryFeed />
            </div>
            <WritingIndicatorBar />
            <Composer onOpenOoc={onOpenOoc ?? (() => {})} />
          </div>
        </div>
      )}
    </div>
  );
}
