import type { RoomRecord } from '../../types/rpg';
import {
  getOverworldTileAt,
  getWorldLandmarkAnchors,
  isTileFogRevealed,
  resolveWorldBorder,
  revealFogRadius,
} from '../sim/overworldChunks';
import { resolveBiomePalette } from '../sim/spatialWorld';
import { getMediaDataUrl, isMediaRef, putMediaDataUrl } from './mediaDb';

const GENERIC_TITLES = new Set([
  '',
  'untitled world',
  'blank world mold',
  'new world',
  'custom world mold',
]);

const GENERIC_LOCATIONS = new Set([
  '',
  'arrival point',
  'starting area',
  'unknown',
  'starting location',
  'overworld',
]);

function isGenericTitle(raw: string | undefined | null): boolean {
  return GENERIC_TITLES.has((raw || '').trim().toLowerCase());
}

function isGenericLocation(raw: string | undefined | null): boolean {
  return GENERIC_LOCATIONS.has((raw || '').trim().toLowerCase());
}

/**
 * Returns the true latest activity timestamp for sorting saved campaigns newest-first.
 */
export function getRoomLatestActivityTs(room: RoomRecord): number {
  let latest = Math.max(room.updatedAt || 0, room.createdAt || 0);
  if (room.entries && room.entries.length > 0) {
    const lastEntry = room.entries[room.entries.length - 1];
    if (lastEntry?.timestamp && lastEntry.timestamp > latest) {
      latest = lastEntry.timestamp;
    }
  }
  return latest;
}

/**
 * Formats a compact human-friendly relative timestamp (e.g. "Just now", "12m ago", "3h ago", "Dec 16").
 */
export function formatRelativeSaveTime(ts: number, now = Date.now()): string {
  if (!ts || ts <= 0) return '';
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export interface SavedCampaignSummary {
  /** Primary scenario/world title (never duplicates location or hero name). */
  title: string;
  /** Short scenario/mode badge shown on the map banner (e.g., "Survival", "Sandbox", "Expedition"). */
  scenarioBadge: string;
  /** Current location (omitted if identical to title). */
  location: string;
  /** Relevant live context (active goal, current threat, or setting snippet). */
  contextLine: string;
  /** Lead hero name + party count (e.g. "Gideon" or "Gideon + 1"). */
  partyLabel: string;
}

function toTitleCase(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function cleanSnippet(raw: string | undefined | null, maxLen = 72): string {
  const s = (raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1).trim()}…`;
}

/**
 * Derives a human-friendly scenario title from the save itself when `world.title`
 * is missing or left as `"Untitled World"`. Never duplicates the location or hero name.
 */
export function deriveSavedCampaignTitle(room: RoomRecord): string {
  const rawTitle = (room.world?.title || '').trim();
  if (!isGenericTitle(rawTitle)) return rawTitle;

  const rawGenre = (room.world?.ruleset?.genre || '').trim();
  const genre = rawGenre ? toTitleCase(rawGenre) : '';
  const mapMode = room.world?.schema?.geography?.mapMode || room.world?.campaignMap?.mapMode;
  const modeLabel = mapMode === 'sandbox' ? 'Sandbox' : mapMode === 'expedition' ? 'Expedition' : '';

  // Check for a meaningful scenario-level goal or setting summary
  const activeGoal = (room.world?.goals || room.world?.schema?.goals || [])
    .find((g) => g.title && g.title.trim().length >= 3)
    ?.title?.trim();
  const mapGoal = (room.world?.campaignMap?.goalSummary || '').trim();

  if (genre && !isGenericTitle(genre)) {
    return modeLabel && !genre.toLowerCase().includes(modeLabel.toLowerCase())
      ? `${genre} ${modeLabel}`
      : genre;
  }
  if (activeGoal) {
    return cleanSnippet(activeGoal, 48);
  }
  if (mapGoal && !isGenericLocation(mapGoal)) {
    return cleanSnippet(mapGoal, 48);
  }
  if (modeLabel) {
    return `Blank World Mold · ${modeLabel}`;
  }
  return 'Blank World Mold';
}

/**
 * Builds a clean, non-duplicative summary of scenario, location, party, and live goal/threat
 * for Saved Campaign cards.
 */
export function deriveSavedCampaignSummary(room: RoomRecord): SavedCampaignSummary {
  const title = deriveSavedCampaignTitle(room);
  const rawGenre = (room.world?.ruleset?.genre || '').trim();
  const genre = rawGenre ? toTitleCase(rawGenre) : '';
  const mapMode = room.world?.schema?.geography?.mapMode || room.world?.campaignMap?.mapMode;
  const modeLabel = mapMode === 'sandbox' ? 'Sandbox' : mapMode === 'expedition' ? 'Expedition' : '';

  // Pick a scenario badge that doesn't repeat the title verbatim
  let scenarioBadge = '';
  if (genre && !title.toLowerCase().includes(genre.toLowerCase())) {
    scenarioBadge = cleanSnippet(genre, 20);
  } else if (modeLabel && !title.toLowerCase().includes(modeLabel.toLowerCase())) {
    scenarioBadge = modeLabel;
  } else if (isGenericTitle(room.world?.title)) {
    scenarioBadge = 'Blank Mold';
  }

  const rawLocation = (room.world?.location || '').trim();
  const location =
    rawLocation && rawLocation.toLowerCase() !== title.toLowerCase() ? rawLocation : '';

  const participants = Object.values(room.participants || {});
  const leadHero =
    participants.find((p) => !p.body?.deceased && (p.hp ?? 1) > 0)?.name?.trim() ||
    participants[0]?.name?.trim() ||
    '';
  const extraCount = Math.max(0, participants.length - 1);
  const partyLabel = leadHero
    ? extraCount > 0
      ? `${leadHero} + ${extraCount}`
      : leadHero
    : '';

  // Most relevant context line: active goal > non-generic threat > setting snippet
  const liveGoal = (room.world?.goals || room.world?.schema?.goals || []).find(
    (g) => g.status !== 'completed' && g.status !== 'failed' && g.title?.trim()
  );
  const rawThreat = (room.world?.sceneThreat || '').trim();
  const isGenericThreat =
    !rawThreat ||
    /^open exploration$/i.test(rawThreat) ||
    /^unknown threats?$/i.test(rawThreat) ||
    /^none$/i.test(rawThreat);

  const rawSetting = (room.world?.setting || '').trim();
  const isPlaceholderSetting = /^describe your world/i.test(rawSetting);

  let contextLine = '';
  if (liveGoal && liveGoal.title.trim().toLowerCase() !== title.toLowerCase()) {
    contextLine = `Goal: ${cleanSnippet(liveGoal.title, 58)}`;
  } else if (!isGenericThreat && rawThreat.toLowerCase() !== title.toLowerCase()) {
    contextLine = cleanSnippet(rawThreat, 64);
  } else if (rawSetting && !isPlaceholderSetting) {
    contextLine = cleanSnippet(rawSetting, 64);
  }

  return { title, scenarioBadge, location, contextLine, partyLabel };
}

/**
 * Finds the latest AI-generated scene illustration in a saved campaign (if any).
 */
export function findSavedCampaignImageRef(room: RoomRecord): string | undefined {
  for (let i = room.entries.length - 1; i >= 0; i -= 1) {
    const img = room.entries[i]?.imageDataUrl;
    if (img) return img;
  }
  const activeNodeId = room.world?.campaignMap?.activeNodeId;
  const activeNodeImg = room.world?.campaignMap?.nodes?.find(
    (n) => n.id === activeNodeId && n.imageDataUrl
  )?.imageDataUrl;
  if (activeNodeImg) return activeNodeImg;
  return room.world?.campaignMap?.nodes?.find((n) => n.imageDataUrl)?.imageDataUrl;
}

/**
 * Downscales any image data URL into a tiny 240x120 WebP/JPEG thumbnail (~3-6 KB)
 * and stores it in IndexedDB (returning an `idb://...` pointer so localStorage stays tiny).
 */
export async function compressImageToCompactThumb(sourceDataUrl: string): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  const resolved = isMediaRef(sourceDataUrl) ? await getMediaDataUrl(sourceDataUrl) : sourceDataUrl;
  if (!resolved) return undefined;

  return new Promise<string | undefined>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = 240;
        const h = 120;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(undefined);
        const scale = Math.max(w / img.width, h / img.height);
        const sw = img.width * scale;
        const sh = img.height * scale;
        ctx.drawImage(img, (w - sw) / 2, (h - sh) / 2, sw, sh);
        const webp = canvas.toDataURL('image/webp', 0.55);
        const finalUrl = webp.startsWith('data:image/webp')
          ? webp
          : canvas.toDataURL('image/jpeg', 0.55);
        resolve(putMediaDataUrl(finalUrl));
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = resolved;
  });
}

/**
 * Renders a compact 240x120 WebP Overworld Map snapshot directly from the save's
 * seeded chunked overworld terrain, shared fog-of-war, landmarks, and hero positions.
 * Typical footprint: ~3-6 KB in IndexedDB, ~24 bytes (`idb://...`) in localStorage.
 */
export function renderRoomSnapshotThumb(room: RoomRecord): string | undefined {
  if (typeof document === 'undefined' || !room.world) return undefined;
  try {
    const w = 240;
    const h = 120;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const world = room.world;
    const anchors = getWorldLandmarkAnchors(world);
    const border = resolveWorldBorder(world);
    const palette = resolveBiomePalette(world);
    const participants = Object.values(room.participants || {});

    // Compute effective fog (same pipeline as MapModal)
    let effectiveFog = { ...(world.overworldFog ?? {}) };
    effectiveFog = revealFogRadius(effectiveFog, 0, 0, 5).nextFog;
    for (const p of participants) {
      if (p.body?.deceased) continue;
      if (p.spatialPos?.mode === 'overworld') {
        effectiveFog = revealFogRadius(effectiveFog, p.spatialPos.x, p.spatialPos.y, 5).nextFog;
      } else {
        const nid = p.currentNodeId || world.campaignMap?.activeNodeId;
        const a = anchors.find((an) => an.nodeId === nid);
        if (a) effectiveFog = revealFogRadius(effectiveFog, a.x, a.y, 4).nextFog;
      }
    }
    for (const a of anchors) {
      if (a.visited) effectiveFog = revealFogRadius(effectiveFog, a.x, a.y, 4).nextFog;
    }

    // Center camera on lead hero (or active landmark / origin)
    const leadHero =
      participants.find((p) => !p.body?.deceased && (p.hp ?? 1) > 0) || participants[0];
    let centerTx = 0;
    let centerTy = 0;
    if (leadHero?.spatialPos?.mode === 'overworld') {
      centerTx = leadHero.spatialPos.x;
      centerTy = leadHero.spatialPos.y;
    } else {
      const nid = leadHero?.currentNodeId || world.campaignMap?.activeNodeId;
      const a = anchors.find((an) => an.nodeId === nid);
      if (a) {
        centerTx = a.x;
        centerTy = a.y;
      }
    }

    const tilePx = 4;
    const originX = w / 2 - (centerTx + 0.5) * tilePx;
    const originY = h / 2 - (centerTy + 0.5) * tilePx;

    // 1. Unexplored fog-of-war backdrop + subtle cartography grid
    ctx.fillStyle = '#07070b';
    ctx.fillRect(0, 0, w, h);

    const gridStep = tilePx * 4;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 1;
    const startGx = ((originX % gridStep) + gridStep) % gridStep;
    const startGy = ((originY % gridStep) + gridStep) % gridStep;
    ctx.beginPath();
    for (let gx = startGx; gx < w; gx += gridStep) {
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
    }
    for (let gy = startGy; gy < h; gy += gridStep) {
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
    }
    ctx.stroke();

    // 2. Revealed Overworld Terrain Tiles
    const minTx = Math.floor(-originX / tilePx) - 1;
    const maxTx = Math.ceil((w - originX) / tilePx) + 1;
    const minTy = Math.floor(-originY / tilePx) - 1;
    const maxTy = Math.ceil((h - originY) / tilePx) + 1;

    for (let ty = minTy; ty <= maxTy; ty += 1) {
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        if (!isTileFogRevealed(effectiveFog, tx, ty)) continue;
        const cell = getOverworldTileAt(world, tx, ty, anchors);
        const sx = originX + tx * tilePx;
        const sy = originY + ty * tilePx;

        let fill =
          Math.abs(tx + ty) % 2 === 0 ? palette.overworldGround : palette.overworldGroundAlt;
        if (cell.kind === 'border') fill = border.tileColor;
        else if (cell.kind === 'water') fill = palette.overworldWater;
        else if (cell.kind === 'road' || cell.kind === 'landmark') fill = palette.overworldRoad;

        ctx.fillStyle = fill;
        ctx.fillRect(sx, sy, tilePx + 0.4, tilePx + 0.4);

        if (cell.kind === 'prop') {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
          ctx.fillRect(sx + 1, sy + 1, 2, 2);
        }
      }
    }

    // 3. Revealed Landmarks
    const activeNodeId = world.campaignMap?.activeNodeId;
    for (const a of anchors) {
      if (!a.visited && !isTileFogRevealed(effectiveFog, a.x, a.y)) continue;
      const sx = originX + (a.x + 0.5) * tilePx;
      const sy = originY + (a.y + 0.5) * tilePx;
      const isCurrent = a.nodeId === activeNodeId;
      ctx.fillStyle = isCurrent ? '#fbbf24' : a.visited ? '#38bdf8' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(sx, sy, isCurrent ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Living Player Position Marker
    const px = originX + (centerTx + 0.5) * tilePx;
    const py = originY + (centerTy + 0.5) * tilePx;
    ctx.fillStyle = 'rgba(52, 211, 153, 0.28)';
    ctx.beginPath();
    ctx.arc(px, py, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(px, py, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 1;
    ctx.stroke();

    const webp = canvas.toDataURL('image/webp', 0.55);
    const finalUrl = webp.startsWith('data:image/webp')
      ? webp
      : canvas.toDataURL('image/jpeg', 0.55);
    return putMediaDataUrl(finalUrl);
  } catch {
    return undefined;
  }
}
