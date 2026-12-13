import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  Bandage,
  Droplets,
  Flame,
  Hammer,
  Package,
  Scissors,
  Shield,
  Thermometer,
  Utensils,
} from 'lucide-react';
import pzAtlasRaw from '../../data/pzBodyAtlas.json';
import {
  BODY_PART_CATALOG,
  BODY_PART_ORDER,
  ensureBodyState,
  resolveBodyPartOverlaySprites,
} from '../../services/sim/body';
import { listCraftableRecipes } from '../../services/sim/crafting';
import {
  getCarryCapacityKg,
  getPartClothingProtection,
  getPartThermalGear,
  getTotalCarryWeightKg,
} from '../../services/sim/equipment';
import { ensurePhysiologyNeeds } from '../../services/sim/physiology';
import { ensureCharacterSkills, SKILL_CATALOG, SKILL_ORDER } from '../../services/sim/skills';
import { getPlayerNode } from '../../services/sim/worldGraph';
import { getActiveAccount, useRpgStore } from '../../store/useRpgStore';
import type { BodyPartId, GearItem, MedicalActionKind } from '../../types/rpg';
import { MoodleStrip } from '../MoodleStrip';

interface PzAtlasManifest {
  atlasWidth: number;
  atlasHeight: number;
  /** [dx, dy, w, h, ox, oy, tw, th] */
  sprites: Record<string, [number, number, number, number, number, number, number, number]>;
}

const ATLAS = pzAtlasRaw as unknown as PzAtlasManifest;
const ATLAS_URL = '/assets/pz/pz-body-atlas.png';
const CANVAS_W = 166;
const CANVAS_H = 304;
const BODY_W = 123;

type InspectorMode = 'health' | 'thermal' | 'gear' | 'craft';
type ThermalSubMode = 'temp' | 'insulation' | 'wetness';

function tempToRgb(tempC: number): [number, number, number] {
  if (tempC <= 34.0) return [37, 99, 235]; // Hypothermia deep blue
  if (tempC <= 35.5) return [56, 189, 248]; // Chilly cyan
  if (tempC <= 37.6) return [52, 211, 153]; // Comfortable emerald
  if (tempC <= 38.6) return [251, 191, 36]; // Warm amber
  return [244, 63, 94]; // Overheated / fever crimson
}

function pctToRgb(pct: number, mode: 'insulation' | 'wetness' | 'protection'): [number, number, number] {
  const ratio = Math.max(0, Math.min(1, pct / 100));
  if (mode === 'wetness') {
    if (ratio < 0.08) return [63, 63, 70];
    return [
      Math.round(56 * (1 - ratio) + 29 * ratio),
      Math.round(189 * (1 - ratio) + 78 * ratio),
      Math.round(248 * (1 - ratio) + 216 * ratio),
    ];
  }
  if (mode === 'insulation') {
    if (ratio < 0.08) return [59, 130, 246];
    return [
      Math.round(56 * (1 - ratio) + 245 * ratio),
      Math.round(189 * (1 - ratio) + 158 * ratio),
      Math.round(248 * (1 - ratio) + 11 * ratio),
    ];
  }
  // protection: slate -> emerald
  if (ratio < 0.05) return [71, 85, 105];
  return [
    Math.round(52 * ratio + 71 * (1 - ratio)),
    Math.round(211 * ratio + 85 * (1 - ratio)),
    Math.round(153 * ratio + 105 * (1 - ratio)),
  ];
}

function findMedicalItem(gear: GearItem[], action: MedicalActionKind): GearItem | undefined {
  return gear.find((g) => {
    if (g.uses !== undefined && g.uses <= 0) return false;
    if (g.medicalAction === action) return true;
    const hay = `${g.name} ${g.tags.join(' ')}`.toLowerCase();
    if (action === 'bandage') return /\b(bandage|rag|sheet|gauze|dressing|cloth)\b/.test(hay);
    if (action === 'disinfect') return /\b(alcohol|antiseptic|wipe|disinfect|iodine|whiskey)\b/.test(hay);
    if (action === 'extract') return /\b(tweezer|plier|knife|forceps|blade)\b/.test(hay);
    if (action === 'stitch') return /\b(needle|suture|thread|stitch)\b/.test(hay);
    if (action === 'splint') return /\b(splint|plank|branch|brace)\b/.test(hay);
    if (action === 'painkiller') return /\b(painkiller|pill|ibuprofen|morphine|analgesic)\b/.test(hay);
    return false;
  });
}

let cachedAtlasImg: HTMLImageElement | null = null;
let atlasLoadingPromise: Promise<HTMLImageElement | null> | null = null;

function loadAtlasImage(): Promise<HTMLImageElement | null> {
  if (cachedAtlasImg && cachedAtlasImg.complete && cachedAtlasImg.naturalWidth > 0) {
    return Promise.resolve(cachedAtlasImg);
  }
  if (atlasLoadingPromise) return atlasLoadingPromise;
  atlasLoadingPromise = new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      cachedAtlasImg = img;
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = ATLAS_URL;
  });
  return atlasLoadingPromise;
}

export function BodyInspectorPanel() {
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const activeAccount = useRpgStore(getActiveAccount);
  const participants = useRpgStore((s) => s.participants);
  const world = useRpgStore((s) => s.world);
  const treatBodyWoundAction = useRpgStore((s) => s.treatBodyWoundAction);
  const toggleEquipItemAction = useRpgStore((s) => s.toggleEquipItemAction);
  const consumeItemAction = useRpgStore((s) => s.consumeItemAction);
  const tearClothingAction = useRpgStore((s) => s.tearClothingAction);
  const craftRecipeAction = useRpgStore((s) => s.craftRecipeAction);
  const respawnNewSurvivorAction = useRpgStore((s) => s.respawnNewSurvivorAction);

  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;

  const [targetAccountId, setTargetAccountId] = useState<string>('');
  const [mode, setMode] = useState<InspectorMode>('health');
  const [thermalSub, setThermalSub] = useState<ThermalSubMode>('temp');
  const [hoveredPart, setHoveredPart] = useState<BodyPartId | null>(null);
  const [selectedPart, setSelectedPart] = useState<BodyPartId | null>(null);
  const [atlasImg, setAtlasImg] = useState<HTMLImageElement | null>(() => cachedAtlasImg);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!atlasImg) {
      void loadAtlasImage().then((img) => {
        if (img) setAtlasImg(img);
      });
    }
  }, [atlasImg]);

  const sameRoomPlayers = useMemo(() => {
    const myNode = myProfile?.currentNodeId || world?.campaignMap?.activeNodeId || 'node-start';
    return Object.values(participants).filter(
      (p) => (p.currentNodeId || world?.campaignMap?.activeNodeId || 'node-start') === myNode
    );
  }, [participants, myProfile?.currentNodeId, world?.campaignMap?.activeNodeId]);

  const activeTarget =
    (targetAccountId && sameRoomPlayers.find((p) => p.accountId === targetAccountId)) ||
    myProfile ||
    sameRoomPlayers[0];

  const body = useMemo(() => ensureBodyState(activeTarget?.body), [activeTarget?.body]);
  const needs = useMemo(() => ensurePhysiologyNeeds(activeTarget?.needs), [activeTarget?.needs]);
  const skills = useMemo(
    () => ensureCharacterSkills(activeTarget?.skills, activeTarget?.occupation),
    [activeTarget?.skills, activeTarget?.occupation]
  );

  const sex: 'male' | 'female' = activeTarget?.gender === 'female' ? 'female' : 'male';
  const inspectingSelf = activeTarget?.accountId === myAccountId;
  const actorGear = myProfile?.gear ?? [];
  const targetGear = activeTarget?.gear ?? [];
  const inspectedPartId = selectedPart ?? hoveredPart;

  // Render exact PZ 123x302 BodyDamage / Thermal / Protection composite canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !atlasImg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    const drawSprite = (name: string, offsetX = 0, offsetY = 0, alpha = 1) => {
      const rect = ATLAS.sprites[name];
      if (!rect) return;
      const [sx, sy, sw, sh, ox, oy] = rect;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(atlasImg, sx, sy, sw, sh, offsetX + ox, offsetY + oy, sw, sh);
      ctx.restore();
    };

    const drawTintedPart = (
      name: string,
      rgb: [number, number, number],
      alpha = 0.85,
      offsetX = 0,
      offsetY = 0
    ) => {
      const rect = ATLAS.sprites[name];
      if (!rect) return;
      const [sx, sy, sw, sh, ox, oy] = rect;
      const off = document.createElement('canvas');
      off.width = sw;
      off.height = sh;
      const octx = off.getContext('2d');
      if (!octx) return;
      octx.drawImage(atlasImg, sx, sy, sw, sh, 0, 0, sw, sh);
      octx.globalCompositeOperation = 'source-in';
      octx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      octx.fillRect(0, 0, sw, sh);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(off, offsetX + ox, offsetY + oy);
      ctx.restore();
    };

    if (mode === 'health') {
      // 1. Base male/female silhouette
      drawSprite(`${sex}_base`, 0, 0, 1);

      // 2. Part injury red tint + exact 6-layer PZ wound/bandage/splint/burn/bullet/infection overlays
      for (const partId of BODY_PART_ORDER) {
        const part = body.parts[partId];
        const def = BODY_PART_CATALOG[partId];
        const bpsKey = `bps_${sex}_${def.bpsSuffix}`;

        if (part.health < 95) {
          const severityAlpha = Math.min(0.55, ((100 - part.health) / 100) * 0.65);
          drawTintedPart(bpsKey, [225, 29, 72], severityAlpha);
        }

        const overlays = resolveBodyPartOverlaySprites(sex, part, ATLAS.sprites);
        for (const layer of overlays) {
          drawSprite(layer.spriteName, 0, 0, layer.alpha);
        }

        // Hover / selection highlight
        if (partId === hoveredPart || partId === selectedPart) {
          drawTintedPart(
            bpsKey,
            part.wounds.length > 0 ? [251, 191, 36] : [56, 189, 248],
            partId === selectedPart ? 0.45 : 0.3
          );
        }
      }

      // 3. Native PZ Vertical Damage Bar + Heart_On on the right (matching ProjectHoomans)
      const barX = BODY_W + 14;
      const barY = 14;
      const barRect = ATLAS.sprites['DamageBar_Vert'];
      const fillRect = ATLAS.sprites['DamageBar_Vert_Fill'];
      if (barRect) {
        const [sx, sy, sw, sh] = barRect;
        ctx.drawImage(atlasImg, sx, sy, sw, sh, barX, barY, sw, sh);
      }
      if (fillRect && body.overallHealth > 0) {
        const [sx, sy, sw, sh] = fillRect;
        const ratio = Math.max(0, Math.min(1, body.overallHealth / 100));
        const visH = Math.round(sh * ratio);
        const cutTop = sh - visH;
        ctx.drawImage(atlasImg, sx, sy + cutTop, sw, visH, barX + 1, barY + cutTop + 1, sw, visH);
      }
      const heartRect = ATLAS.sprites['Heart_On'];
      if (heartRect) {
        const [sx, sy, sw, sh] = heartRect;
        ctx.drawImage(atlasImg, sx, sy, sw, sh, barX - 4, barY + 182, sw, sh);
      }
    } else {
      // Thermal / Insulation / Wetness OR Gear Protection Silhouette Mode (native PZ bps_* masks)
      drawSprite(`${sex}_base_white`, 20, 0, 0.22);

      for (const partId of BODY_PART_ORDER) {
        const part = body.parts[partId];
        const def = BODY_PART_CATALOG[partId];
        const bpsKey = `bps_${sex}_${def.bpsSuffix}`;

        let rgb: [number, number, number];
        if (mode === 'thermal') {
          if (thermalSub === 'temp') {
            rgb = tempToRgb(part.tempC);
          } else if (thermalSub === 'insulation') {
            rgb = pctToRgb(getPartThermalGear(targetGear, partId).insulation, 'insulation');
          } else {
            rgb = pctToRgb(part.wetness, 'wetness');
          }
        } else {
          rgb = pctToRgb(getPartClothingProtection(targetGear, partId).protection, 'protection');
        }

        const isFocus = partId === hoveredPart || partId === selectedPart;
        drawTintedPart(bpsKey, rgb, isFocus ? 1.0 : 0.82, 20, 0);
        if (isFocus) {
          drawTintedPart(bpsKey, [254, 243, 199], 0.3, 20, 0);
        }
      }

      drawSprite(`bps_${sex}_outlines`, 20, 0, 0.95);
    }
  }, [atlasImg, body, mode, thermalSub, sex, targetGear, hoveredPart, selectedPart]);

  // Hit-test pointer against exact PZ trimmed `bps_<sex>_*` bounding boxes + z-order
  const resolvePointerPart = (e: React.MouseEvent<HTMLCanvasElement>): BodyPartId | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const bounds = canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / bounds.width;
    const scaleY = CANVAS_H / bounds.height;
    const offsetX = mode === 'health' ? 0 : 20;
    const px = (e.clientX - bounds.left) * scaleX - offsetX;
    const py = (e.clientY - bounds.top) * scaleY;

    let best: BodyPartId | null = null;
    let bestZ = -1;

    for (const partId of BODY_PART_ORDER) {
      const def = BODY_PART_CATALOG[partId];
      const rect = ATLAS.sprites[`bps_${sex}_${def.bpsSuffix}`];
      if (!rect) continue;
      const [, , sw, sh, ox, oy] = rect;
      if (px >= ox && px <= ox + sw && py >= oy && py <= oy + sh && def.z >= bestZ) {
        best = partId;
        bestZ = def.z;
      }
    }
    return best;
  };

  if (!activeTarget) return null;

  const carryKg = getTotalCarryWeightKg(targetGear);
  const capKg = getCarryCapacityKg(targetGear, skills);
  const coreTemp = activeTarget.bodyTempC ?? 37.0;
  const ambientTemp = world?.weather?.ambientTempC ?? 17.0;

  const focusedPart = inspectedPartId ? body.parts[inspectedPartId] : null;
  const focusedDef = inspectedPartId ? BODY_PART_CATALOG[inspectedPartId] : null;
  const focusedProt = inspectedPartId ? getPartClothingProtection(targetGear, inspectedPartId) : null;
  const focusedTherm = inspectedPartId ? getPartThermalGear(targetGear, inspectedPartId) : null;

  // Available medical treatments for the selected/hovered wounded part
  const availableTreatments: {
    action: MedicalActionKind;
    label: string;
    item?: GearItem;
  }[] = [];

  if (focusedPart && focusedPart.wounds.length > 0 && myProfile && !myProfile.body?.deceased) {
    const needsBandage = focusedPart.wounds.some((w) => !w.bandaged || w.bandageDirty);
    const needsExtract = focusedPart.wounds.some((w) => Boolean(w.lodgedObject));
    const needsDisinfect = focusedPart.wounds.some((w) => !w.disinfected || w.infectionLevel > 0);
    const needsStitch = focusedPart.wounds.some(
      (w) => (w.baseType === 'deep_wound' || w.baseType === 'projectile' || w.severity >= 3) && !w.stitched && !w.lodgedObject
    );
    const needsSplint = focusedPart.wounds.some((w) => w.baseType === 'fracture' && !w.splinted);

    if (needsExtract) {
      availableTreatments.push({
        action: 'extract',
        label: 'Extract Debris',
        item: findMedicalItem(actorGear, 'extract'),
      });
    }
    if (needsBandage) {
      const dirty = focusedPart.wounds.some((w) => w.bandaged && w.bandageDirty);
      availableTreatments.push({
        action: 'bandage',
        label: dirty ? 'Change Bandage' : 'Apply Bandage',
        item: findMedicalItem(actorGear, 'bandage'),
      });
    }
    if (needsDisinfect) {
      availableTreatments.push({
        action: 'disinfect',
        label: 'Disinfect',
        item: findMedicalItem(actorGear, 'disinfect'),
      });
    }
    if (needsStitch) {
      availableTreatments.push({
        action: 'stitch',
        label: 'Stitch Wound',
        item: findMedicalItem(actorGear, 'stitch'),
      });
    }
    if (needsSplint) {
      availableTreatments.push({
        action: 'splint',
        label: 'Apply Splint',
        item: findMedicalItem(actorGear, 'splint'),
      });
    }
  }

  return (
    <div className="space-y-3 text-xs">
      {/* Permadeath Respawn Banner: fallen survivor leaves a lootable corpse; player rolls a fresh survivor at Map Start */}
      {inspectingSelf && body.deceased && (
        <div className="space-y-2 rounded-xl border border-rose-500/60 bg-rose-950/50 p-3 text-xs">
          <div className="font-bold text-rose-200">
            {activeTarget.name} Has Died
          </div>
          <p className="text-[11px] leading-snug text-rose-200/85">
            {body.deathCause || 'Succumbed to fatal trauma.'} Their body and carried gear remain in
            this room so survivors can recover key items. Roll a new survivor entering at the start
            of the map.
          </p>
          <button
            type="button"
            onClick={() => respawnNewSurvivorAction()}
            className="w-full rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400"
          >
            Create New Survivor (Spawn at Start)
          </button>
        </div>
      )}

      {/* Patient Selector (treat yourself or teammates in the same room) */}
      {sameRoomPlayers.length > 1 && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Inspecting
          </span>
          <select
            value={activeTarget.accountId}
            onChange={(e) => {
              setTargetAccountId(e.target.value);
              setSelectedPart(null);
            }}
            className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-xs font-medium text-zinc-100 focus:border-amber-500 focus:outline-none"
          >
            {sameRoomPlayers.map((p) => (
              <option key={p.accountId} value={p.accountId}>
                {p.name} {p.accountId === myAccountId ? '(You)' : '(Ally here)'}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 4-Mode PZ Body Switcher: Health | Temp | Gear | Craft */}
      <div className="grid grid-cols-4 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 text-[10px]">
        <button
          type="button"
          onClick={() => setMode('health')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
            mode === 'health'
              ? 'bg-rose-500/25 text-rose-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Activity className="h-3 w-3" />
          Health
        </button>
        <button
          type="button"
          onClick={() => setMode('thermal')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
            mode === 'thermal'
              ? 'bg-sky-500/25 text-sky-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Thermometer className="h-3 w-3" />
          Temp
        </button>
        <button
          type="button"
          onClick={() => setMode('gear')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
            mode === 'gear'
              ? 'bg-emerald-500/25 text-emerald-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Shield className="h-3 w-3" />
          Gear
        </button>
        <button
          type="button"
          onClick={() => setMode('craft')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
            mode === 'craft'
              ? 'bg-amber-500/25 text-amber-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Hammer className="h-3 w-3" />
          Craft
        </button>
      </div>

      {/* Live PZ Moodles */}
      <MoodleStrip profile={activeTarget} compact />

      {/* Thermal sub-view switcher */}
      {mode === 'thermal' && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-2.5 py-1.5 text-[10px]">
          <div className="flex gap-1">
            {(
              [
                ['temp', 'Thermal °C'],
                ['insulation', 'Insulation'],
                ['wetness', 'Wetness'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setThermalSub(k)}
                className={`rounded px-2 py-0.5 font-semibold ${
                  thermalSub === k
                    ? 'bg-sky-500/25 text-sky-200'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="font-mono text-zinc-300">
            Core {coreTemp.toFixed(1)}°C
          </span>
        </div>
      )}

      {/* Interactive PZ 17-Part Silhouette + Status Readout (shown in Health, Temp & Gear modes) */}
      {mode !== 'craft' && (
      <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3">
        <div className="flex items-start gap-3">
          <div className="relative shrink-0 rounded-lg border border-zinc-800/80 bg-zinc-950/90 p-1.5">
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              onMouseMove={(e) => setHoveredPart(resolvePointerPart(e))}
              onMouseLeave={() => setHoveredPart(null)}
              onClick={(e) => {
                const hit = resolvePointerPart(e);
                setSelectedPart((prev) => (prev === hit ? null : hit));
              }}
              className="h-[228px] w-[124px] cursor-crosshair select-none"
              title="Hover any body part to inspect wounds/temp; click to pin & treat"
            />
          </div>

          {/* Right-hand clinical / thermal readout */}
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Overall Status
              </div>
              <div
                className={`text-sm font-bold ${
                  body.deceased
                    ? 'text-rose-400'
                    : body.overallHealth < 40
                      ? 'text-rose-300'
                      : body.overallHealth < 78
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                }`}
              >
                {body.deceased
                  ? 'Deceased'
                  : body.incapacitated
                    ? `Incapacitated (${Math.round(body.overallHealth)}%)`
                    : `${Math.round(body.overallHealth)}% · ${activeTarget.condition}`}
              </div>
              {body.bleedingRate > 0 && (
                <div className="mt-0.5 text-[10px] font-semibold text-rose-300">
                  Active Bleeding: -{Math.round(body.bleedingRate)}/hr
                </div>
              )}
            </div>

            {/* Compact Survival Bars */}
            <div className="space-y-1 border-t border-zinc-800/80 pt-2 text-[10px]">
              {[
                { label: 'Hunger', val: needs.hunger, color: 'bg-amber-400' },
                { label: 'Thirst', val: needs.thirst, color: 'bg-sky-400' },
                { label: 'Fatigue', val: needs.fatigue, color: 'bg-violet-400' },
                { label: 'Boredom', val: needs.boredom, color: 'bg-zinc-400' },
              ].map((bar) => (
                <div key={bar.label} className="space-y-0.5">
                  <div className="flex justify-between text-zinc-400">
                    <span>{bar.label}</span>
                    <span className="font-mono text-zinc-300">{Math.round(bar.val)}%</span>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className={`h-full ${bar.val >= 75 ? 'bg-rose-500' : bar.color}`}
                      style={{ width: `${Math.max(3, Math.round(bar.val))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5 border-t border-zinc-800/80 pt-1.5 font-mono text-[10px] text-zinc-400">
              <span className="inline-flex items-center gap-0.5 text-sky-300">
                <Thermometer className="h-3 w-3" />
                {coreTemp.toFixed(1)}°C
              </span>
              <span className="inline-flex items-center gap-0.5 text-zinc-400">
                <Flame className="h-3 w-3 text-amber-400/70" />
                Air {ambientTemp.toFixed(0)}°C
              </span>
              {needs.wetness > 10 && (
                <span className="inline-flex items-center gap-0.5 text-sky-400">
                  <Droplets className="h-3 w-3" />
                  {Math.round(needs.wetness)}%
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Hovered / Selected Body Part Detail & Treatment Box */}
        <div className="mt-2.5 rounded-lg border border-zinc-800/85 bg-zinc-950/85 p-2.5">
          {focusedPart && focusedDef ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-amber-200">
                  {focusedDef.label}
                </span>
                <span className="font-mono text-[10px] text-zinc-400">
                  {Math.round(focusedPart.health)}% · {focusedPart.tempC.toFixed(1)}°C · Ins{' '}
                  {focusedTherm?.insulation ?? 0}% · Prot {focusedProt?.protection ?? 0}%
                </span>
              </div>

              {focusedPart.wounds.length === 0 ? (
                <div className="text-[11px] text-emerald-300/85">
                  No open injuries on {focusedDef.label}.
                  {focusedProt?.item ? ` Covered by ${focusedProt.item.name}.` : ' Bare / unarmored.'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {focusedPart.wounds.map((w) => (
                    <div
                      key={w.id}
                      className="rounded border border-rose-500/35 bg-rose-950/25 px-2 py-1 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-1 font-semibold text-rose-200">
                        <span>{w.displayName}</span>
                        <span className="font-mono text-[9px] uppercase">
                          {w.bandaged
                            ? w.bandageDirty
                              ? 'DIRTY BANDAGE'
                              : 'BANDAGED'
                            : w.bleedingRate > 0
                              ? 'BLEEDING'
                              : w.baseType}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400">
                        {w.cause}
                        {w.lodgedObject ? ` · Lodged: ${w.lodgedObject}` : ''}
                        {w.infectionLevel >= 20 ? ` · Infection ${Math.round(w.infectionLevel)}%` : ''}
                      </div>
                    </div>
                  ))}

                  {availableTreatments.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {availableTreatments.map((t) => (
                        <button
                          key={t.action}
                          type="button"
                          disabled={!t.item}
                          onClick={() =>
                            treatBodyWoundAction({
                              targetAccountId: activeTarget.accountId,
                              partId: focusedPart.partId,
                              action: t.action,
                              itemId: t.item?.id,
                            })
                          }
                          title={
                            t.item
                              ? `Use ${t.item.name}`
                              : `Requires ${t.action} supply in your pack`
                          }
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/45 bg-emerald-950/45 px-2 py-1 text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-900/60 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <Bandage className="h-3 w-3" />
                          {t.label}
                          {t.item ? ` (${t.item.name})` : ' (No Supply)'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="text-[11px] text-zinc-500">
              Hover any part of the body silhouette to inspect wounds, insulation, or protection.
              Click a limb to pin &amp; apply bandages or medical care.
            </div>
          )}
        </div>
      </div>
      )}

      {/* Pack, Clothing & Consume Controls (Gear Mode or quick access) */}
      {mode === 'gear' && (
        <div className="space-y-3">
          <div className="space-y-1.5 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                <Package className="h-3.5 w-3.5 text-amber-400" />
                Carry Weight
              </span>
              <span
                className={`font-mono font-semibold ${
                  carryKg > capKg ? 'text-rose-300' : 'text-zinc-300'
                }`}
              >
                {carryKg} / {capKg} kg
              </span>
            </div>
            <div className="space-y-1 pt-1">
              {targetGear.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-2 py-1.5 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-zinc-100">{item.name}</span>
                      {item.uses !== undefined && (
                        <span className="font-mono text-[9px] text-amber-300">×{item.uses}</span>
                      )}
                      {item.equipped && (
                        <span className="rounded bg-emerald-500/20 px-1 py-0.2 font-mono text-[9px] font-bold text-emerald-300">
                          WORN
                        </span>
                      )}
                    </div>
                    {item.clothing && (
                      <div className="text-[9px] text-zinc-500">
                        Ins {item.clothing.insulation}% · Prot {item.clothing.protection}% · Cond{' '}
                        {item.condition ?? 100}%
                      </div>
                    )}
                  </div>

                  {inspectingSelf && (
                    <div className="flex shrink-0 items-center gap-1">
                      {(item.clothing || item.kind === 'light') && (
                        <button
                          type="button"
                          onClick={() => toggleEquipItemAction(item.id)}
                          className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:border-amber-400"
                        >
                          {item.equipped ? 'Remove' : item.kind === 'light' ? 'Switch On' : 'Wear'}
                        </button>
                      )}
                      {(item.kind === 'food' || item.kind === 'water') && (
                        <button
                          type="button"
                          onClick={() => consumeItemAction(item.id)}
                          className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-900/55"
                        >
                          <Utensils className="h-2.5 w-2.5" />
                          {item.kind === 'water' ? 'Drink' : 'Eat'}
                        </button>
                      )}
                      {item.clothing &&
                        item.clothing.slot !== 'feet' &&
                        item.clothing.slot !== 'back' && (
                          <button
                            type="button"
                            onClick={() => tearClothingAction(item.id)}
                            title="Tear into Ripped Sheets (bandages)"
                            className="rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 hover:border-rose-500/50 hover:text-rose-200"
                          >
                            <Scissors className="h-2.5 w-2.5" />
                          </button>
                        )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 8 Practical Skills (Learn-by-Doing Lv 0..5 + XP Bar) */}
          <div className="space-y-1.5 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
              <Award className="h-3.5 w-3.5 text-amber-400" />
              Practical Skills
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SKILL_ORDER.map((id) => {
                const def = SKILL_CATALOG[id];
                const prog = skills[id];
                return (
                  <div
                    key={id}
                    title={def.description}
                    className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 px-2 py-1.5"
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="truncate font-medium text-zinc-200">{def.shortLabel}</span>
                      <span className="font-mono font-bold text-amber-300">Lv {prog.level}</span>
                    </div>
                    <div className="mt-1 flex gap-0.5">
                      {[1, 2, 3, 4, 5].map((pip) => (
                        <span
                          key={pip}
                          className={`h-1 flex-1 rounded-xs ${
                            pip <= prog.level ? 'bg-amber-400' : 'bg-zinc-800'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {/* Grounded Crafting Bench (uses real owned items + room heat source) */}
      {mode === 'craft' && (() => {
        const myNode = getPlayerNode(world?.campaignMap, myProfile);
        const recipes = listCraftableRecipes(actorGear, myProfile?.skills, myNode);
        return (
          <div className="space-y-2 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-200">
                <Hammer className="h-3.5 w-3.5 text-amber-400" />
                Field Crafting
              </span>
              <span className="font-mono text-[9px] text-zinc-400">
                {myNode?.heatSource ? 'Heat Source Available' : 'No Heat Here'}
              </span>
            </div>
            <p className="text-[10px] leading-snug text-zinc-400">
              Craft grounded supplies from real pack items, or describe improvised crafting in chat.
            </p>
            <div className="space-y-1.5">
              {recipes.map((ev) => (
                <div
                  key={ev.recipe.id}
                  className={`rounded-lg border p-2 text-[11px] ${
                    ev.canCraft
                      ? 'border-emerald-500/35 bg-emerald-950/20'
                      : 'border-zinc-800/80 bg-zinc-950/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-zinc-100">{ev.recipe.name}</div>
                      <div className="text-[10px] text-zinc-400">{ev.recipe.description}</div>
                    </div>
                    <button
                      type="button"
                      disabled={!ev.canCraft || Boolean(myProfile?.body?.deceased)}
                      onClick={() => craftRecipeAction(ev.recipe.id)}
                      className="shrink-0 rounded-md border border-amber-500/45 bg-amber-500/20 px-2 py-1 text-[10px] font-bold text-amber-200 transition hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      Craft ({ev.recipe.minutesSpent}m)
                    </button>
                  </div>
                  {ev.missingReasons.length > 0 && (
                    <div className="mt-1 font-mono text-[9px] text-zinc-500">
                      {ev.missingReasons.join(' · ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
