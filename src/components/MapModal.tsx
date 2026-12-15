import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  Footprints,
  Minus,
  Plus,
  Shield,
  Skull,
  Users,
  X,
} from 'lucide-react';
import { cleanRoomTitleForDisplay } from '../services/rpg/storybook';
import {
  buildWeatherForecast,
  deriveWeatherSeed,
  formatWorldClock,
} from '../services/sim/clock';
import { getNpcsInRoom } from '../services/sim/npcs';
import {
  getOverworldTileAt,
  getWorldLandmarkAnchors,
  isTileFogRevealed,
  resolveWorldBorder,
  revealFogRadius,
} from '../services/sim/overworldChunks';
import { resolveBiomePalette } from '../services/sim/spatialWorld';
import { getNpcDisplayNameForActor } from '../services/sim/socialFeelings';
import { getPlayerNode, inferNodeShelter } from '../services/sim/worldGraph';
import { checkForecastAccess } from '../services/sim/worldSchema';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';

interface MapModalProps {
  open: boolean;
  onClose: () => void;
}

const BASE_TILE_PX = 14;

export function MapModal({ open, onClose }: MapModalProps) {
  const uiSettings = useRpgStore((s) => s.uiSettings);
  const timeFormat = uiSettings.timeFormat ?? '12h';
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const activeAccount = useRpgStore(getActiveAccount);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);

  const [zoom, setZoom] = useState(1.1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, origPanX: 0, origPanY: 0, moved: false });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ w: 860, h: 460 });

  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const map = world?.campaignMap;
  const myNode = getPlayerNode(map, myProfile);

  const anchors = useMemo(() => (world ? getWorldLandmarkAnchors(world) : []), [world]);
  const border = useMemo(() => (world ? resolveWorldBorder(world) : null), [world]);
  const palette = useMemo(() => (world ? resolveBiomePalette(world) : null), [world]);

  // Compute effective fog (shared party fog + guaranteed reveal around start & current player positions)
  const effectiveFog = useMemo(() => {
    let fog = { ...(world?.overworldFog ?? {}) };
    fog = revealFogRadius(fog, 0, 0, 5).nextFog;
    for (const p of Object.values(participants)) {
      if (p.body?.deceased) continue;
      if (p.spatialPos?.mode === 'overworld') {
        fog = revealFogRadius(fog, p.spatialPos.x, p.spatialPos.y, 5).nextFog;
      } else {
        const nid = p.currentNodeId || map?.activeNodeId;
        const a = anchors.find((an) => an.nodeId === nid);
        if (a) fog = revealFogRadius(fog, a.x, a.y, 4).nextFog;
      }
    }
    for (const a of anchors) {
      if (a.visited) fog = revealFogRadius(fog, a.x, a.y, 4).nextFog;
    }
    return fog;
  }, [world?.overworldFog, participants, map?.activeNodeId, anchors]);

  const myWorldCoord = useMemo(() => {
    if (myProfile?.spatialPos?.mode === 'overworld') {
      return { x: myProfile.spatialPos.x, y: myProfile.spatialPos.y };
    }
    const a = anchors.find((an) => an.nodeId === myNode?.id);
    return a ? { x: a.x, y: a.y } : { x: 0, y: 0 };
  }, [myProfile?.spatialPos, anchors, myNode?.id]);

  // Center camera on player whenever modal opens
  useEffect(() => {
    if (!open) return;
    setSelectedNodeId(myNode?.id ?? null);
    setPan({ x: -myWorldCoord.x * BASE_TILE_PX, y: -myWorldCoord.y * BASE_TILE_PX });
  }, [open]);

  // Keep canvas crisp on resize
  useEffect(() => {
    if (!open) return;
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // 60fps Canvas Render of the Seeded Chunked Overworld + Shared Fog of War
  useEffect(() => {
    if (!open || !world || !palette || !border) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasSize.w * dpr;
    canvas.height = canvasSize.h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const tilePx = BASE_TILE_PX * zoom;
    const originX = canvasSize.w / 2 + pan.x * zoom;
    const originY = canvasSize.h / 2 + pan.y * zoom;

    // 1. Unexplored Fog-of-War background
    ctx.fillStyle = '#07070b';
    ctx.fillRect(0, 0, canvasSize.w, canvasSize.h);

    // Subtle unexplored cartography grid
    const gridStep = Math.max(24, tilePx * 4);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.lineWidth = 1;
    const startGx = ((originX % gridStep) + gridStep) % gridStep;
    const startGy = ((originY % gridStep) + gridStep) % gridStep;
    ctx.beginPath();
    for (let gx = startGx; gx < canvasSize.w; gx += gridStep) {
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, canvasSize.h);
    }
    for (let gy = startGy; gy < canvasSize.h; gy += gridStep) {
      ctx.moveTo(0, gy);
      ctx.lineTo(canvasSize.w, gy);
    }
    ctx.stroke();

    // 2. Visible tile bounds (culled strictly to viewport!)
    const minTx = Math.floor(-originX / tilePx) - 1;
    const maxTx = Math.ceil((canvasSize.w - originX) / tilePx) + 1;
    const minTy = Math.floor(-originY / tilePx) - 1;
    const maxTy = Math.ceil((canvasSize.h - originY) / tilePx) + 1;

    for (let ty = minTy; ty <= maxTy; ty += 1) {
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        if (!isTileFogRevealed(effectiveFog, tx, ty)) continue;
        const cell = getOverworldTileAt(world, tx, ty, anchors);
        const sx = originX + tx * tilePx;
        const sy = originY + ty * tilePx;

        let fill =
          (Math.abs(tx + ty)) % 2 === 0 ? palette.overworldGround : palette.overworldGroundAlt;
        if (cell.kind === 'border') fill = border.tileColor;
        else if (cell.kind === 'water') fill = palette.overworldWater;
        else if (cell.kind === 'road' || cell.kind === 'landmark') fill = palette.overworldRoad;

        ctx.fillStyle = fill;
        ctx.fillRect(sx, sy, tilePx + 0.6, tilePx + 0.6);

        if (cell.kind === 'prop') {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.beginPath();
          ctx.arc(sx + tilePx / 2, sy + tilePx / 2, Math.max(1.8, tilePx * 0.24), 0, Math.PI * 2);
          ctx.fill();
        } else if (cell.kind === 'border') {
          ctx.strokeStyle = `${border.accentColor}44`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(sx + 2, sy + tilePx * 0.65);
          ctx.lineTo(sx + tilePx - 2, sy + tilePx * 0.65);
          ctx.stroke();
        }
      }
    }

    // 3. Revealed Landmarks
    const nodeById = new Map((map?.nodes ?? []).map((n) => [n.id, n]));
    for (const a of anchors) {
      if (!a.visited && !isTileFogRevealed(effectiveFog, a.x, a.y)) continue;
      const sx = originX + (a.x + 0.5) * tilePx;
      const sy = originY + (a.y + 0.5) * tilePx;
      const node = nodeById.get(a.nodeId);
      const hasHostiles = Boolean(node?.enemies?.some((e) => !e.defeated));
      const isSelected = a.nodeId === selectedNodeId;
      const isHere = a.nodeId === myNode?.id;
      const r = Math.max(7, tilePx * 0.58);

      if (isSelected || isHere) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + 4, 0, Math.PI * 2);
        ctx.strokeStyle = isSelected ? '#fbbf24' : '#38bdf8';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = hasHostiles
        ? '#881337'
        : a.cleared
          ? '#065f46'
          : a.kind === 'camp'
            ? '#0f766e'
            : '#451a03';
      ctx.fill();
      ctx.strokeStyle = hasHostiles ? '#fb7185' : a.cleared ? '#34d399' : '#fbbf24';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Label
      const label = a.visited ? cleanRoomTitleForDisplay(a.title) : 'Unexplored Landmark';
      const short = label.length > 22 ? `${label.slice(0, 20)}…` : label;
      ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(9, 9, 11, 0.82)';
      const textW = ctx.measureText(short).width + 8;
      ctx.fillRect(sx - textW / 2, sy + r + 4, textW, 15);
      ctx.fillStyle = isHere ? '#fde68a' : '#e4e4e7';
      ctx.fillText(short, sx, sy + r + 15);
    }

    // 4. Persistent Roaming Overworld Entities (visible inside revealed fog)
    for (const ent of world.overworldEntities ?? []) {
      if (ent.defeated || ent.hp <= 0) continue;
      if (!isTileFogRevealed(effectiveFog, ent.x, ent.y)) continue;
      const sx = originX + (ent.x + 0.5) * tilePx;
      const sy = originY + (ent.y + 0.5) * tilePx;
      ctx.fillStyle = ent.kind === 'hostile' ? '#f43f5e' : '#38bdf8';
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (ent.kind === 'hostile') {
        ctx.moveTo(sx, sy - 6);
        ctx.lineTo(sx + 6, sy + 5);
        ctx.lineTo(sx - 6, sy + 5);
        ctx.closePath();
      } else {
        ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
    }

    // 5. Online Teammate & Self Pins
    const onlineSet = new Set(onlineAccountIds);
    for (const p of Object.values(participants)) {
      if (p.body?.deceased) continue;
      if (onlineSet.size > 0 && !onlineSet.has(p.accountId) && p.accountId !== myAccountId) continue;
      let px = 0;
      let py = 0;
      if (p.spatialPos?.mode === 'overworld') {
        px = p.spatialPos.x;
        py = p.spatialPos.y;
      } else {
        const nid = p.currentNodeId || map?.activeNodeId;
        const a = anchors.find((an) => an.nodeId === nid);
        if (a) {
          px = a.x;
          py = a.y;
        }
      }
      const sx = originX + (px + 0.5) * tilePx;
      const sy = originY + (py + 0.5) * tilePx;
      const isMe = p.accountId === myAccountId;
      ctx.beginPath();
      ctx.arc(sx, sy, isMe ? 6.5 : 5, 0, Math.PI * 2);
      ctx.fillStyle = isMe ? '#f59e0b' : p.color || '#38bdf8';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isMe ? 2 : 1.4;
      ctx.stroke();
    }
  }, [
    open,
    world,
    palette,
    border,
    canvasSize,
    zoom,
    pan,
    effectiveFog,
    anchors,
    map?.nodes,
    map?.activeNodeId,
    selectedNodeId,
    myNode?.id,
    onlineAccountIds,
    participants,
    myAccountId,
  ]);

  if (!open || !world || !map) return null;

  const nodeById = new Map(map.nodes.map((n) => [n.id, n]));
  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) ?? myNode : myNode;
  const selectedNpcs = selectedNode ? getNpcsInRoom(world.npcs, selectedNode.id) : [];
  const exploredChunksCount = Object.keys(effectiveFog).length;
  const revealedLandmarksCount = anchors.filter(
    (a) => a.visited || isTileFogRevealed(effectiveFog, a.x, a.y)
  ).length;
  const livingRoamingCount = (world.overworldEntities ?? []).filter(
    (e) => !e.defeated && e.hp > 0 && isTileFogRevealed(effectiveFog, e.x, e.y)
  ).length;

  const forecastAccess = checkForecastAccess(world, myProfile);
  const unlockedForecast = Boolean(forecastAccess?.unlocked);
  const maxForecastSlots = unlockedForecast
    ? Math.max(2, Math.min(8, Math.ceil((forecastAccess?.config.horizonHours ?? 24) / 6) + 1))
    : 1;
  const rawForecast = buildWeatherForecast({
    weatherSeed: deriveWeatherSeed(world),
    clock: world.clock,
    baseWeather: world.weather,
    schema: world.schema,
    slots: maxForecastSlots,
  });
  const forecast = unlockedForecast ? rawForecast : rawForecast.slice(0, 1);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragRef.current.moved) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const tilePx = BASE_TILE_PX * zoom;
    const originX = canvasSize.w / 2 + pan.x * zoom;
    const originY = canvasSize.h / 2 + pan.y * zoom;

    let closestId: string | null = null;
    let closestDist = 24;
    for (const a of anchors) {
      if (!a.visited && !isTileFogRevealed(effectiveFog, a.x, a.y)) continue;
      const sx = originX + (a.x + 0.5) * tilePx;
      const sy = originY + (a.y + 0.5) * tilePx;
      const d = Math.hypot(mx - sx, my - sy);
      if (d < closestDist) {
        closestDist = d;
        closestId = a.nodeId;
      }
    }
    if (closestId) setSelectedNodeId(closestId);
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
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/60 px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-sm font-bold text-amber-200">
              <Compass className="h-4 w-4 text-amber-400" />
              <span>{world.title} — Overworld Map</span>
              <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                {revealedLandmarksCount}/{anchors.length} landmarks · {exploredChunksCount} chunks
              </span>
              {border && (
                <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                  Border: {border.label}
                </span>
              )}
            </h2>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Drag to pan · Scroll to zoom · Shared party Fog of War reveals automatically as teammates explore.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setPan({ x: -myWorldCoord.x * BASE_TILE_PX, y: -myWorldCoord.y * BASE_TILE_PX })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
              title="Center map on your character"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Center
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.2).toFixed(2))))}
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
              onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.2).toFixed(2))))}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
              title="Zoom in"
            >
              <Plus className="h-3.5 w-3.5" />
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

        {/* 60fps Pannable & Zoomable Overworld Canvas with Fog of War */}
        <div
          ref={containerRef}
          className="relative min-h-[360px] flex-1 overflow-hidden bg-[#07070b]"
        >
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) =>
                Math.max(0.55, Math.min(2.4, Number((z + (e.deltaY < 0 ? 0.14 : -0.14)).toFixed(2))))
              );
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                origPanX: pan.x,
                origPanY: pan.y,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              if (!dragRef.current.active) return;
              const dx = e.clientX - dragRef.current.startX;
              const dy = e.clientY - dragRef.current.startY;
              if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
              setPan({
                x: dragRef.current.origPanX + dx / zoom,
                y: dragRef.current.origPanY + dy / zoom,
              });
            }}
            onPointerUp={(e) => {
              e.currentTarget.releasePointerCapture(e.pointerId);
              dragRef.current.active = false;
            }}
            className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
          />

          {/* Compact Legend Overlay */}
          <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800/90 bg-zinc-950/90 px-2.5 py-1.5 text-[10px] text-zinc-300 backdrop-blur-md">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400 ring-1 ring-white" /> You
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Cleared
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Hostiles
            </span>
            {livingRoamingCount > 0 && (
              <span className="font-mono text-rose-300">· {livingRoamingCount} roaming spotted</span>
            )}
          </div>
        </div>

        {/* Selected Landmark Inspection Footer (Strictly Read-Only) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-900/75 px-4 py-3">
          {selectedNode ? (
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-zinc-100">
                  {selectedNode.visited
                    ? cleanRoomTitleForDisplay(selectedNode.title)
                    : 'Unexplored Landmark'}
                </span>
                {selectedNode.id === myNode?.id && (
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                    You are here
                  </span>
                )}
                {selectedNode.cleared && (
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                    ✓ Cleared
                  </span>
                )}
                <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] text-zinc-300">
                  <Shield className="h-2.5 w-2.5 text-sky-400" />
                  {inferNodeShelter(selectedNode).replace('_', ' ')}
                </span>
                {selectedNode.enemies?.some((e) => !e.defeated) && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-950/60 px-2 py-0.5 text-[10px] text-rose-200">
                    <Skull className="h-2.5 w-2.5" /> Hostiles Present
                  </span>
                )}
                {selectedNpcs.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/35 bg-sky-950/40 px-2 py-0.5 text-[10px] text-sky-200">
                    <Users className="h-2.5 w-2.5" />
                    {selectedNpcs.map((n) => getNpcDisplayNameForActor(n, myAccountId || '')).join(', ')}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-zinc-400">
                Click any revealed landmark to inspect it — step out of doors and walk across the Overworld to travel.
              </div>
            </div>
          ) : null}

          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-950/40 px-3 py-1.5 text-[11px] font-medium text-emerald-200">
            <Footprints className="h-3.5 w-3.5 text-emerald-400" />
            Seeded Overworld · Read-Only Map
          </div>
        </div>
      </div>
    </div>
  );
}
