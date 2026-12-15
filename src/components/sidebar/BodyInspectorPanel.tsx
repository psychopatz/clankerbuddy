import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  Bandage,
  Briefcase,
  Droplets,
  Flame,
  Hammer,
  Package,
  Scissors,
  Shield,
  Target,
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
import {
  computePhysiologyHpDrainPerHour,
  ensurePhysiologyNeeds,
} from '../../services/sim/physiology';
import { StomachMetabolismWidget } from '../SurvivalPerceptionHud';
import { computeReactiveUiOverrides } from '../../services/sim/rules';
import {
  isAntibioticItem,
  isDrinkItem,
  isFoodOrDrinkItem,
  isPainkillerItem,
} from '../../services/sim/metabolism';
import {
  computeEffectivePrimitives,
  getActorStaminaState,
  PRIMITIVE_CATALOG,
  PRIMITIVE_ORDER,
} from '../../services/sim/primitives';
import { ensureCharacterSkills, SKILL_CATALOG, SKILL_ORDER } from '../../services/sim/skills';
import { cleanRoomTitleForDisplay } from '../../services/rpg/storybook';
import { deriveRelationshipStage, RELATIONSHIP_STAGE_META } from '../../services/sim/ecosystem';
import { getNpcTrust } from '../../services/sim/npcs';
import {
  CONVERSATION_PHASE_LABELS,
  getNpcDisplayNameForActor,
  getNpcRelationshipForActor,
  isNpcMetByActor,
} from '../../services/sim/socialFeelings';
import { NpcTraitRow } from './NpcTraitRow';
import { findShortestRoomPath, getPlayerNode } from '../../services/sim/worldGraph';
import {
  DEFAULT_CORE_NEEDS,
  DEFAULT_FATE_TOKEN,
  ensureCharacterMeters,
  getActiveMeterThreshold,
  isMeterVisibleToPlayer,
  resolveTerminalLabels,
  resolveTreatmentLabel,
} from '../../services/sim/worldSchema';
import { getActiveAccount, useRpgStore } from '../../store/useRpgStore';
import type { BodyPartId, GearItem, MedicalActionKind } from '../../types/rpg';
import { SchemaIcon } from '../SchemaIcon';

interface PzAtlasManifest {
  atlasWidth: number;
  atlasHeight: number;
  /** [dx, dy, w, h, ox, oy, tw, th] */
  sprites: Record<string, [number, number, number, number, number, number, number, number]>;
}

const ATLAS = pzAtlasRaw as unknown as PzAtlasManifest;
const ATLAS_URL = '/assets/pz/pz-body-atlas.png';
const CANVAS_W = 124;
const CANVAS_H = 304;

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [56, 189, 248];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

type InspectorMode = 'vitals' | 'gear' | 'craft' | 'life';
type VitalsOverlayMode = 'wounds' | 'temp' | 'insulation' | 'wetness';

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
  const usable = gear.filter((g) => !g.clothing && (g.uses === undefined || g.uses > 0));
  const exact = usable.find((g) => g.medicalAction === action);
  if (exact) return exact;
  return usable.find((g) => {
    const hay = `${g.name} ${g.tags.join(' ')}`.toLowerCase();
    if (action === 'bandage') return /\b(bandage|bandages|rag|rags|sheet|sheets|gauze|dressing)\b/.test(hay);
    if (action === 'disinfect') return /\b(alcohol|antiseptic|wipe|wipes|disinfect|iodine|whiskey)\b/.test(hay);
    if (action === 'extract') return /\b(tweezer|tweezers|plier|pliers|knife|forceps|blade)\b/.test(hay);
    if (action === 'stitch') return /\b(needle|suture|thread|stitch)\b/.test(hay);
    if (action === 'splint') return /\b(splint|plank|branch|brace)\b/.test(hay);
    if (action === 'painkiller') return /\b(painkiller|painkillers|pill|pills|ibuprofen|morphine|analgesic)\b/.test(hay);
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
  const catchBreathAction = useRpgStore((s) => s.catchBreathAction);
  const workJobShiftAction = useRpgStore((s) => s.workJobShiftAction);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const respawnNewSurvivorAction = useRpgStore((s) => s.respawnNewSurvivorAction);

  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;

  const [targetAccountId, setTargetAccountId] = useState<string>('');
  const [mode, setMode] = useState<InspectorMode>('vitals');
  const [vitalsOverlay, setVitalsOverlay] = useState<VitalsOverlayMode>('wounds');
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

    if (mode === 'vitals' && vitalsOverlay === 'wounds') {
      // 1. Base male/female silhouette (optionally tinted by WorldSchema uiTheme.silhouetteTintHex)
      const tintHex = world?.schema?.uiTheme?.silhouetteTintHex;
      if (tintHex) {
        drawTintedPart(`${sex}_base_white`, hexToRgbTuple(tintHex), 0.85);
        drawSprite(`bps_${sex}_outlines`, 0, 0, 0.75);
      } else {
        drawSprite(`${sex}_base`, 0, 0, 1);
      }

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
    } else {
      // Thermal / Insulation / Wetness OR Gear Protection Silhouette Mode (native PZ bps_* masks)
      drawSprite(`${sex}_base_white`, 0, 0, 0.22);

      for (const partId of BODY_PART_ORDER) {
        const part = body.parts[partId];
        const def = BODY_PART_CATALOG[partId];
        const bpsKey = `bps_${sex}_${def.bpsSuffix}`;

        let rgb: [number, number, number];
        if (mode === 'vitals') {
          if (vitalsOverlay === 'temp') {
            rgb = tempToRgb(part.tempC);
          } else if (vitalsOverlay === 'insulation') {
            rgb = pctToRgb(getPartThermalGear(targetGear, partId).insulation, 'insulation');
          } else {
            rgb = pctToRgb(part.wetness, 'wetness');
          }
        } else {
          rgb = pctToRgb(getPartClothingProtection(targetGear, partId).protection, 'protection');
        }

        const isFocus = partId === hoveredPart || partId === selectedPart;
        drawTintedPart(bpsKey, rgb, isFocus ? 1.0 : 0.82, 0, 0);
        if (isFocus) {
          drawTintedPart(bpsKey, [254, 243, 199], 0.3, 0, 0);
        }
      }

      drawSprite(`bps_${sex}_outlines`, 0, 0, 0.95);
    }
  }, [atlasImg, body, mode, vitalsOverlay, sex, targetGear, hoveredPart, selectedPart, world?.schema?.uiTheme?.silhouetteTintHex]);

  // Hit-test pointer against exact PZ trimmed `bps_<sex>_*` bounding boxes + z-order
  const resolvePointerPart = (e: React.MouseEvent<HTMLCanvasElement>): BodyPartId | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const bounds = canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / bounds.width;
    const scaleY = CANVAS_H / bounds.height;
    const px = (e.clientX - bounds.left) * scaleX;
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
  const schema = world?.schema;
  const coreNeeds = schema?.coreNeeds ?? DEFAULT_CORE_NEEDS;
  const terms = resolveTerminalLabels(schema);
  const uiTheme = schema?.uiTheme;
  const myRoomNode = getPlayerNode(world?.campaignMap, activeTarget);
  const reactiveUi = computeReactiveUiOverrides({
    actor: activeTarget,
    schema,
    room: myRoomNode,
    clock: world?.clock,
    weather: world?.weather,
    aloneInRoom: sameRoomPlayers.length <= 1,
    isDarkRoom: myRoomNode?.lightLevel === 'dark',
  });
  const customMeterVals = ensureCharacterMeters(activeTarget.customMeters, schema);
  const primaryPct = Math.max(0, Math.min(100, Math.round(body.overallHealth)));
  const barFillPct = primaryPct;
  const barHighHex = uiTheme?.primaryBarHighHex || '#34d399';
  const barMidHex = uiTheme?.primaryBarMidHex || '#f59e0b';
  const barLowHex = uiTheme?.primaryBarLowHex || '#f43f5e';
  const primaryBarColor =
    primaryPct >= 68 ? barHighHex : primaryPct >= 35 ? barMidHex : barLowHex;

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
        label: resolveTreatmentLabel('extract', 'Extract Debris', schema),
        item: findMedicalItem(actorGear, 'extract'),
      });
    }
    if (needsBandage) {
      const dirty = focusedPart.wounds.some((w) => w.bandaged && w.bandageDirty);
      availableTreatments.push({
        action: 'bandage',
        label: resolveTreatmentLabel('bandage', dirty ? 'Change Bandage' : 'Apply Bandage', schema),
        item: findMedicalItem(actorGear, 'bandage'),
      });
    }
    if (needsDisinfect) {
      availableTreatments.push({
        action: 'disinfect',
        label: resolveTreatmentLabel('disinfect', 'Disinfect', schema),
        item: findMedicalItem(actorGear, 'disinfect'),
      });
    }
    if (needsStitch) {
      availableTreatments.push({
        action: 'stitch',
        label: resolveTreatmentLabel('stitch', 'Stitch Wound', schema),
        item: findMedicalItem(actorGear, 'stitch'),
      });
    }
    if (needsSplint) {
      availableTreatments.push({
        action: 'splint',
        label: resolveTreatmentLabel('splint', 'Apply Splint', schema),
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

      {/* 4-Mode Character Switcher: Vitals | Gear | Craft | Life */}
      <div className="grid grid-cols-4 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 text-[10px]">
        <button
          type="button"
          onClick={() => setMode('vitals')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
            mode === 'vitals'
              ? 'bg-rose-500/25 text-rose-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Activity className="h-3 w-3" />
          Vitals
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
        <button
          type="button"
          onClick={() => setMode('life')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
            mode === 'life'
              ? 'bg-sky-500/25 text-sky-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Briefcase className="h-3 w-3" />
          Life
        </button>
      </div>

      {/* Unified Silhouette Overlay Selector inside Vitals (eliminates duplicate Health vs Temp tabs) */}
      {mode === 'vitals' && (
        <div className="flex items-center justify-between gap-1.5 rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-2 py-1 text-[10px]">
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['wounds', 'Wounds'],
                ['temp', 'Temp °C'],
                ['insulation', 'Insulation'],
                ['wetness', 'Wetness'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setVitalsOverlay(k)}
                className={`rounded px-1.5 py-0.5 font-semibold transition ${
                  vitalsOverlay === k
                    ? k === 'wounds'
                      ? 'bg-rose-500/25 text-rose-200'
                      : 'bg-sky-500/25 text-sky-200'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {coreNeeds.temperature && (
            <span className="shrink-0 font-mono text-zinc-300">
              {coreTemp.toFixed(1)}°C
            </span>
          )}
        </div>
      )}

      {/* Top-Anchored Full-Width Primitive Survival Strip (Vitals only — zero squishing or cross-tab bleeding!) */}
      {mode === 'vitals' && (() => {
        const stamina = getActorStaminaState(activeTarget);
        return (
          <div className="space-y-2.5 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3">
            {/* Row 1: Overall Health + Fate Tokens + Stamina (with 1-click Catch Breath) */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 p-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    {terms.primaryBarLabel}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-950/40 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200"
                    title={`${schema?.fateToken?.name || DEFAULT_FATE_TOKEN.name}: spend 1 to reroll a bad 3D dice outcome`}
                  >
                    <SchemaIcon icon={schema?.fateToken?.icon ?? DEFAULT_FATE_TOKEN.icon!} sizePx={11} />
                    {activeTarget.fateTokens ?? schema?.fateToken?.startingCount ?? 3}
                  </span>
                </div>
                <div
                  className="mt-0.5 text-sm font-bold"
                  style={{ color: body.deceased ? '#fb7185' : primaryBarColor }}
                >
                  {body.deceased
                    ? terms.terminalLabel
                    : body.incapacitated
                      ? `${terms.incapacitatedLabel} (${barFillPct}%)`
                      : `${barFillPct}% · ${activeTarget.condition}`}
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(0, Math.min(100, barFillPct))}%`,
                      backgroundColor: primaryBarColor,
                    }}
                  />
                </div>
                {body.bleedingRate > 0 && (
                  <div className="mt-1 text-[10px] font-semibold text-rose-300">
                    Active Bleeding: -{Math.round(body.bleedingRate)}/hr
                  </div>
                )}
                {(() => {
                  const physDrain = computePhysiologyHpDrainPerHour(
                    needs,
                    activeTarget.bodyTempC ?? 37
                  );
                  if (physDrain.reasons.length === 0) return null;
                  return (
                    <div className="mt-0.5 text-[10px] font-semibold text-amber-300">
                      {physDrain.reasons.map((r) => `${r.label} -${r.perHour}/hr`).join(' · ')}
                    </div>
                  );
                })()}
              </div>

              <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 p-2">
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90"
                    title="Short-term exertion pool spent by combat, travel, scavenging & crafting. Restored by Catch Breath / Wait."
                  >
                    ⚡ Stamina
                  </span>
                  {activeTarget.accountId === myAccountId && stamina.current < stamina.effectiveCap && !body.deceased && (
                    <button
                      type="button"
                      onClick={() => catchBreathAction(20)}
                      title="Rest 20 minutes to recover Stamina (does not clear sleep debt)"
                      className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      Rest 20m
                    </button>
                  )}
                </div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span
                    className={`font-mono text-sm font-bold ${
                      stamina.state === 'exhausted'
                        ? 'text-rose-400'
                        : stamina.state === 'winded'
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                    }`}
                  >
                    {stamina.current}/{stamina.max}
                  </span>
                  <span className="text-[9px] text-zinc-400">
                    {stamina.state === 'exhausted'
                      ? 'Exhausted (-2 SPD)'
                      : stamina.state === 'winded'
                        ? 'Winded (-1 SPD)'
                        : stamina.tiredCapPct < 100
                          ? `Cap ${stamina.tiredCapPct}% (Tired)`
                          : 'Fresh'}
                  </span>
                </div>
                <div className="relative mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      stamina.state === 'exhausted'
                        ? 'bg-rose-500'
                        : stamina.state === 'winded'
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.max(2, stamina.pct)}%` }}
                  />
                  {stamina.tiredCapPct < 100 && (
                    <div
                      className="absolute inset-y-0 right-0 bg-violet-950/80 border-l border-violet-400/70"
                      style={{ width: `${100 - stamina.tiredCapPct}%` }}
                      title={`Sleep debt caps Stamina at ${stamina.tiredCapPct}% — sleep to restore full capacity`}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Row 2: Full-width Stomach & Nutrients Widget (Hydration, Calories, Protein, Vitamin C) */}
            {(coreNeeds.hunger || coreNeeds.thirst) && (
              <StomachMetabolismWidget
                actor={activeTarget}
                enabled={true}
                showHydration={coreNeeds.thirst}
              />
            )}

            {/* Row 3: Tiredness (Sleep Debt) & Boredom */}
            {(coreNeeds.fatigue || coreNeeds.boredom) && (
              <div className="grid grid-cols-2 gap-2 text-[10px]">
                {coreNeeds.fatigue && (
                  <div className="space-y-0.5" title="Circadian sleep debt — cleared only by Sleep (high tiredness caps max Stamina)">
                    <div className="flex justify-between text-zinc-400">
                      <span>😴 Tiredness</span>
                      <span className="font-mono text-zinc-300">{Math.round(needs.fatigue)}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full ${needs.fatigue >= 70 ? 'bg-rose-500' : 'bg-violet-400'}`}
                        style={{ width: `${Math.max(3, Math.round(needs.fatigue))}%` }}
                      />
                    </div>
                    {activeTarget.accountId === myAccountId && !body.deceased && (
                      <div className="flex items-center gap-1 pt-1">
                        <span className="text-[9px] text-zinc-500">Sleep:</span>
                        {([2, 4, 8] as const).map((hrs) => (
                          <button
                            key={hrs}
                            type="button"
                            onClick={() => useRpgStore.getState().sleepInSafehouseAction(hrs)}
                            title={`Sleep ${hrs} hours (shelter-aware recovery)`}
                            className="rounded border border-violet-500/40 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-violet-200 transition hover:bg-violet-500/25"
                          >
                            {hrs}h
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {coreNeeds.boredom && (
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-zinc-400">
                      <span>Boredom</span>
                      <span className="font-mono text-zinc-300">{Math.round(needs.boredom)}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full ${needs.boredom >= 75 ? 'bg-rose-500' : 'bg-zinc-400'}`}
                        style={{ width: `${Math.max(3, Math.round(needs.boredom))}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Interactive PZ 17-Part Silhouette + Strictly Tab-Scoped Readout (Zero Cross-Tab Bleeding) */}
      {mode !== 'craft' && mode !== 'life' && (
      <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3">
        <div className="flex items-start gap-2.5">
          <div className="relative flex shrink-0 items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/90 p-1.5">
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
              className="h-[228px] w-[93px] cursor-crosshair select-none"
              title="Hover any body part to inspect wounds/temp; click to pin & treat"
            />
            {/* Crisp DOM Vertical Primary Bar + Reactive Heart (Wounds tab only) */}
            {mode === 'vitals' && vitalsOverlay === 'wounds' && (
              <div
                className="flex h-[222px] w-6 flex-col items-center justify-between py-1"
                title={`${terms.primaryBarLabel}: ${barFillPct}%`}
              >
                <div className="relative flex h-[178px] w-3.5 items-end overflow-hidden rounded-full border border-zinc-700/80 bg-zinc-900 p-[1px]">
                  <div
                    className="w-full rounded-full transition-all duration-300"
                    style={{
                      height: `${Math.max(0, Math.min(100, barFillPct))}%`,
                      backgroundColor: primaryBarColor,
                    }}
                  />
                </div>
                <div
                  className={`flex h-6 w-6 items-center justify-center ${
                    body.bleedingRate > 0 || primaryPct < 35 ? 'animate-pulse' : ''
                  }`}
                  style={reactiveUi.accentHex ? { color: reactiveUi.accentHex } : undefined}
                >
                  <SchemaIcon
                    icon={reactiveUi.heartIcon ?? { kind: 'emoji', value: '❤️' }}
                    alt={terms.primaryBarLabel}
                    sizePx={18}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Strictly Tab-Scoped Right Readout: renders ONLY what belongs to Wounds / Temp / Insulation / Wetness / Gear */}
          <div className="min-w-0 flex-1 space-y-2">
            {mode === 'gear' ? (
              <div className="space-y-1.5 text-[11px]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                  Equipped Armor &amp; Load
                </div>
                <div className="text-xs text-zinc-300">
                  Carry Weight:{' '}
                  <span className="font-mono font-bold text-zinc-100">
                    {carryKg.toFixed(1)} / {capKg.toFixed(1)} kg
                  </span>
                </div>
                <div className="space-y-1 pt-1">
                  {actorGear.filter((g) => g.equipped && g.clothing).length === 0 ? (
                    <div className="text-[10px] text-zinc-500">No protective clothing equipped.</div>
                  ) : (
                    actorGear
                      .filter((g) => g.equipped && g.clothing)
                      .map((g) => (
                        <div
                          key={g.id}
                          className="flex items-center justify-between rounded border border-zinc-800/80 bg-zinc-950/75 px-2 py-1 text-[10px]"
                        >
                          <span className="truncate font-medium text-zinc-200">{g.name}</span>
                          <span className="shrink-0 font-mono text-zinc-400">
                            Prot {g.clothing?.protection ?? 0}% · Ins {g.clothing?.insulation ?? 0}%
                          </span>
                        </div>
                      ))
                  )}
                </div>
              </div>
            ) : vitalsOverlay === 'wounds' ? (
              <div className="space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-300/90">
                  Trauma &amp; Scenario Meters
                </div>
                {body.openWoundCount === 0 && body.bandagedWoundCount === 0 ? (
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-2.5 py-1.5 text-[11px] text-emerald-300">
                    No active limb wounds.
                  </div>
                ) : (
                  <div className="rounded-lg border border-rose-500/35 bg-rose-950/25 px-2.5 py-1.5 text-[11px] text-rose-200">
                    {body.openWoundCount} open · {body.bandagedWoundCount} bandaged
                    {body.bleedingRate > 0 ? ` · Bleeding -${Math.round(body.bleedingRate)}/hr` : ''}
                  </div>
                )}

                {schema &&
                  schema.meters.some((m) =>
                    isMeterVisibleToPlayer(m, customMeterVals[m.id], world?.worldFlags)
                  ) && (
                    <div className="space-y-1.5 border-t border-zinc-800/80 pt-2 text-[10px]">
                      {schema.meters
                        .filter((m) =>
                          isMeterVisibleToPlayer(m, customMeterVals[m.id], world?.worldFlags)
                        )
                        .map((m) => {
                          const val = customMeterVals[m.id] ?? m.initial;
                          const pct = Math.max(
                            0,
                            Math.min(100, Math.round(((val - m.min) / Math.max(1, m.max - m.min)) * 100))
                          );
                          const thr = getActiveMeterThreshold(m, val);
                          return (
                            <div key={m.id} className="space-y-0.5" title={m.description}>
                              <div className="flex items-center justify-between gap-1 text-zinc-300">
                                <span className="inline-flex min-w-0 items-center gap-1 truncate font-medium">
                                  {m.icon && <SchemaIcon icon={m.icon} alt={m.label} sizePx={12} />}
                                  <span className="truncate">{m.label}</span>
                                </span>
                                <span className="shrink-0 font-mono text-[9px] text-zinc-300">
                                  {Math.round(val)}/{m.max}
                                  {thr ? ` · ${thr.label}` : ''}
                                </span>
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                                <div
                                  className="h-full rounded-full transition-all duration-300"
                                  style={{ width: `${Math.max(2, pct)}%`, backgroundColor: m.colorHex }}
                                />
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
              </div>
            ) : vitalsOverlay === 'temp' ? (
              <div className="space-y-2 text-[11px]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300/90">
                  Thermal Status
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/80 p-2">
                    <div className="text-[9px] uppercase text-zinc-500">Core Body</div>
                    <div className="mt-0.5 flex items-center gap-1 font-mono text-sm font-bold text-sky-300">
                      <Thermometer className="h-3.5 w-3.5" />
                      {coreTemp.toFixed(1)}°C
                    </div>
                  </div>
                  <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/80 p-2">
                    <div className="text-[9px] uppercase text-zinc-500">Ambient Air</div>
                    <div className="mt-0.5 flex items-center gap-1 font-mono text-sm font-bold text-amber-300">
                      <Flame className="h-3.5 w-3.5" />
                      {ambientTemp.toFixed(0)}°C
                    </div>
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 px-2.5 py-1.5 text-[10px] text-zinc-300">
                  {coreTemp < 35.5
                    ? 'Hypothermic — seek indoor shelter, fire, or dry insulation immediately.'
                    : coreTemp < 36.4
                      ? 'Chilly — layer warm clothing or stay near a heat source.'
                      : coreTemp > 38.2
                        ? 'Overheating — remove heavy layers and drink water.'
                        : 'Thermal balance normal (target 37.0°C).'}
                </div>
              </div>
            ) : vitalsOverlay === 'insulation' ? (
              <div className="space-y-2 text-[11px]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                  Insulation &amp; Protection
                </div>
                {actorGear.filter((g) => g.equipped && g.clothing).length === 0 ? (
                  <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 px-2.5 py-2 text-[10px] text-zinc-400">
                    No insulated garments worn. Equip jackets, boots, or armor in the Gear tab.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {actorGear
                      .filter((g) => g.equipped && g.clothing)
                      .map((g) => (
                        <div
                          key={g.id}
                          className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 px-2 py-1.5 text-[10px]"
                        >
                          <div className="flex items-center justify-between font-medium text-zinc-200">
                            <span className="truncate">{g.name}</span>
                            <span className="font-mono text-amber-300">
                              Ins {g.clothing?.insulation ?? 0}%
                            </span>
                          </div>
                          <div className="mt-0.5 flex justify-between text-[9px] text-zinc-500">
                            <span>Waterproof {g.clothing?.waterproof ?? 0}%</span>
                            <span>Protection {g.clothing?.protection ?? 0}%</span>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 text-[11px]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300/90">
                  Wetness &amp; Exposure
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/80 p-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-cyan-300">
                      <Droplets className="h-3.5 w-3.5" />
                      Overall Wetness
                    </span>
                    <span className="font-mono font-bold text-zinc-100">
                      {Math.round(needs.wetness)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-cyan-400 transition-all"
                      style={{ width: `${Math.max(2, Math.round(needs.wetness))}%` }}
                    />
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 px-2.5 py-1.5 text-[10px] text-zinc-300">
                  {needs.wetness >= 60
                    ? 'Soaked — rapid body heat loss in cold wind. Dry off indoors or near heat.'
                    : needs.wetness >= 25
                      ? 'Damp — mild chill penalty outdoors.'
                      : 'Dry and sheltered.'}
                </div>
              </div>
            )}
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
                      {(isFoodOrDrinkItem(item) ||
                        isPainkillerItem(item) ||
                        isAntibioticItem(item) ||
                        Boolean(item.meterDeltas)) && (
                        <button
                          type="button"
                          onClick={() => consumeItemAction(item.id)}
                          className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-900/55"
                        >
                          <Utensils className="h-2.5 w-2.5" />
                          {isDrinkItem(item)
                            ? 'Drink'
                            : isFoodOrDrinkItem(item)
                              ? 'Eat'
                              : isPainkillerItem(item) || isAntibioticItem(item)
                                ? 'Take'
                                : 'Use'}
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

          {/* 4 Universal Primitives (Live Effective Values + Affliction/Trait Modifiers) */}
          {(() => {
            const primState = computeEffectivePrimitives(myProfile);
            return (
              <div className="space-y-1.5 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3">
                <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-200">
                  <span>Core Primitives</span>
                  <span className="font-mono text-[10px] text-amber-300">
                    Init ⚡{Math.max(1, 4 + primState.effective.speed * 2)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {PRIMITIVE_ORDER.map((pid) => {
                    const meta = PRIMITIVE_CATALOG[pid];
                    const baseVal = primState.base[pid];
                    const effVal = primState.effective[pid];
                    const delta = effVal - baseVal;
                    const pidNotes = primState.notes
                      .filter((n) => n.primitive === pid)
                      .map((n) => `${n.delta > 0 ? '+' : ''}${n.delta} ${n.reason}`);
                    return (
                      <div
                        key={pid}
                        title={`${meta.description}${pidNotes.length > 0 ? `\nActive: ${pidNotes.join(', ')}` : ''}`}
                        className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 px-2 py-1.5"
                      >
                        <div className="flex items-center justify-between text-[10px]">
                          <span className={`font-medium ${meta.accentClass}`}>
                            {meta.emoji} {meta.label}
                          </span>
                          <span className="font-mono font-bold text-zinc-100">
                            {effVal}
                            {delta !== 0 && (
                              <span className={delta < 0 ? 'ml-1 text-rose-400' : 'ml-1 text-emerald-300'}>
                                ({delta > 0 ? `+${delta}` : delta})
                              </span>
                            )}
                          </span>
                        </div>
                        {pidNotes.length > 0 && (
                          <div className="mt-0.5 truncate text-[9px] text-zinc-400">
                            {pidNotes.join(' · ')}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Scenario-Authored Custom Skills (if defined in WorldSchema) */}
          {world?.schema?.skills && world.schema.skills.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-indigo-500/25 bg-indigo-950/15 p-3">
              <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-200">
                <span>Scenario Skills</span>
                <span className="text-[9px] text-indigo-300/70">World-Tailored</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {world.schema.skills.map((sk) => {
                  const prog = myProfile?.customSkills?.[sk.id] ?? { level: 0, xp: 0 };
                  const primMeta = PRIMITIVE_CATALOG[sk.linkedPrimitive];
                  return (
                    <div
                      key={sk.id}
                      title={`${sk.description}\nLinked Primitive: ${primMeta.label}`}
                      className="rounded-lg border border-zinc-800/80 bg-zinc-950/75 px-2 py-1.5"
                    >
                      <div className="flex items-center justify-between gap-1.5 text-[10px]">
                        <span className="min-w-0 truncate font-medium text-zinc-200">
                          {sk.icon?.kind === 'emoji' ? `${sk.icon.value} ` : ''}
                          {sk.shortLabel || sk.label}
                        </span>
                        <span className="shrink-0 font-mono font-bold text-indigo-300">Lv {prog.level}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1">
                        <div className="flex flex-1 gap-0.5">
                          {[1, 2, 3, 4, 5].map((pip) => (
                            <span
                              key={pip}
                              className={`h-1 flex-1 rounded-xs ${
                                pip <= prog.level ? 'bg-indigo-400' : 'bg-zinc-800'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[8px] text-zinc-500">{primMeta.shortLabel}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 9 Practical Skills (Learn-by-Doing Lv 0..5 + XP Bar) */}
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
        const recipes = listCraftableRecipes(actorGear, myProfile?.skills, myNode, world?.schema);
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

      {/* Character Life: Personal/Party Goals & Work / Recurring Bills */}
      {mode === 'life' && (() => {
        const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
        const isDead = Boolean(myProfile?.body?.deceased);
        const visibleGoals = (world?.goals ?? world?.schema?.goals ?? []).filter(
          (g) =>
            g.status !== 'locked' &&
            (g.kind !== 'hidden' || g.status !== 'active') &&
            (g.scope !== 'personal' || !g.ownerAccountId || g.ownerAccountId === myAccountId)
        );
        const jobs = world?.schema?.jobs ?? [];
        const bills = world?.recurringBills ?? world?.schema?.recurringBills ?? [];
        const currSym = world?.schema?.currency?.symbol || 'G';

        return (
          <div className="space-y-3">
            {/* Goals & Contracts */}
            <div className="space-y-2 rounded-xl border border-amber-500/30 bg-zinc-900/70 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-200">
                  <Target className="h-3.5 w-3.5 text-amber-400" />
                  Goals &amp; Contracts
                </div>
                <span className="font-mono text-[10px] text-zinc-400">
                  {visibleGoals.filter((g) => g.status === 'active').length} active
                </span>
              </div>
              {visibleGoals.length === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  No active contracts yet. Explore or talk to locals to pick up new goals.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {visibleGoals.map((g) => {
                    const badgeCls =
                      g.status === 'completed'
                        ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
                        : g.status === 'failed'
                          ? 'border-rose-500/40 bg-rose-950/35 text-rose-200 line-through opacity-75'
                          : 'border-zinc-800 bg-zinc-950/75 text-zinc-100';
                    return (
                      <div key={g.id} className={`rounded-lg border px-2.5 py-1.5 ${badgeCls}`}>
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-semibold">
                            {g.icon?.kind === 'emoji' ? `${g.icon.value} ` : ''}
                            {g.title}
                          </span>
                          <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[9px] uppercase text-zinc-300">
                            {g.status === 'active' ? g.kind : g.status}
                          </span>
                        </div>
                        {g.progressLabel && (
                          <div className="mt-0.5 font-mono text-[10px] text-amber-300/90">
                            {g.progressLabel}
                            {g.deadlineDay ? ` · by Day ${g.deadlineDay}` : ''}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Work Shifts & Recurring Bills */}
            {(jobs.length > 0 || bills.length > 0) && (
              <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-zinc-900/70 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-200">
                    <Briefcase className="h-3.5 w-3.5 text-emerald-400" />
                    Work &amp; Recurring Bills
                  </div>
                  <span className="font-mono text-[10px] text-amber-300">
                    Wallet: {activeTarget.wallet ?? world?.schema?.currency?.startingBalance ?? 40} {currSym}
                  </span>
                </div>
                {jobs.length > 0 && (
                  <div className="space-y-1">
                    {jobs.map((job) => (
                      <div
                        key={job.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/75 px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-zinc-100">
                            {job.icon?.kind === 'emoji' ? `${job.icon.value} ` : '💼 '}
                            {job.title}
                          </div>
                          <div className="font-mono text-[10px] text-zinc-400">
                            +{job.payPerShift} {currSym} · {job.hoursSpent}h shift
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={aiBusy || isDead}
                          onClick={() => workJobShiftAction(job.id)}
                          className="shrink-0 rounded-md border border-emerald-500/45 bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                        >
                          Work Shift
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {bills.length > 0 && (
                  <div className="space-y-1 border-t border-zinc-800/80 pt-1.5">
                    {bills.map((b) => {
                      const nextDue = (b.lastPaidDay ?? 1) + b.everyNDays;
                      return (
                        <div
                          key={b.id}
                          className="flex items-center justify-between text-[10px] text-amber-200/90"
                        >
                          <span>
                            {b.icon?.kind === 'emoji' ? `${b.icon.value} ` : '🧾 '}
                            {b.label} ({b.amount} {currSym})
                          </span>
                          <span className="font-mono text-zinc-400">Due Day {nextDue}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* People & Relationships Directory (Fog-of-War: only shows people you've actually met!) */}
            {(() => {
              const myNodeNow = getPlayerNode(world?.campaignMap, myProfile);
              const knownNpcs = (world?.npcs ?? []).filter(
                (n) =>
                  (myNodeNow && n.currentNodeId === myNodeNow.id) ||
                  isNpcMetByActor(n, myProfile?.accountId)
              );
              if (knownNpcs.length === 0) return null;
              return (
                <div className="space-y-2 rounded-xl border border-pink-500/25 bg-zinc-900/70 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-pink-200">
                      🤝 People &amp; Relationships
                    </div>
                    <span className="font-mono text-[10px] text-zinc-400">
                      {knownNpcs.length} met
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {knownNpcs.map((npc) => {
                      const trust = getNpcTrust(npc);
                      const displayName = getNpcDisplayNameForActor(npc, myProfile?.accountId);
                      const rel = getNpcRelationshipForActor(npc, myProfile?.accountId);
                      const phaseMeta = CONVERSATION_PHASE_LABELS[rel.phase];
                      const stage = deriveRelationshipStage(trust, npc.relationshipStage);
                      const stageMeta = RELATIONSHIP_STAGE_META[stage];
                      const npcNode = world?.campaignMap?.nodes.find(
                        (n) => n.id === npc.currentNodeId
                      );
                      const inSameRoom = Boolean(
                        myNodeNow && npc.currentNodeId && myNodeNow.id === npc.currentNodeId
                      );
                      const walkPath =
                        !inSameRoom && world?.campaignMap && myNodeNow && npcNode?.visited
                          ? findShortestRoomPath(world.campaignMap, myNodeNow.id, npcNode.id)
                          : null;
                      return (
                        <div
                          key={npc.id}
                          className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-950/75 px-2.5 py-2"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate font-semibold text-zinc-100">
                              {displayName}{' '}
                              <span className="font-normal text-zinc-400">· {npc.role}</span>
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${phaseMeta.badgeClass}`}
                                title={`Warmth ${rel.warmth} · Respect ${rel.respect} · Tension ${rel.tension}`}
                              >
                                {phaseMeta.label}
                              </span>
                              <span className="rounded-full border border-pink-500/35 bg-pink-950/35 px-1.5 py-0.5 text-[9px] font-semibold text-pink-200">
                                {stageMeta.emoji} {stageMeta.label} ({trust})
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-zinc-400">
                            <span className="truncate">
                              📍{' '}
                              {npcNode
                                ? cleanRoomTitleForDisplay(npcNode.title)
                                : 'Unknown location'}
                            </span>
                            {inSameRoom ? (
                              <span className="font-mono text-[9px] font-semibold text-emerald-300">
                                Here now
                              </span>
                            ) : walkPath && walkPath.length >= 2 ? (
                              <span className="font-mono text-[9px] text-amber-300/80">
                                {walkPath.length - 1} {walkPath.length - 1 === 1 ? 'area' : 'areas'} away
                              </span>
                            ) : null}
                          </div>
                          <NpcTraitRow
                            npc={npc}
                            accountId={myProfile?.accountId}
                            showSkills={false}
                            compact
                          />
                          {npc.likes && npc.likes.length > 0 && (
                            <div className="text-[9px] text-pink-200/75">
                              🎁 Likes: {npc.likes.slice(0, 3).join(', ')}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        );
      })()}
    </div>
  );
}
