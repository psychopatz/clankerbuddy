import type { RoomRecord } from '../../types/rpg';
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
 * Derives a human-friendly campaign title from the save itself when `world.title`
 * is missing or left as `"Untitled World"`.
 */
export function deriveSavedCampaignTitle(room: RoomRecord): string {
  const rawTitle = (room.world?.title || '').trim();
  if (!isGenericTitle(rawTitle)) return rawTitle;

  const participants = Object.values(room.participants || {});
  const leadHero =
    participants.find((p) => (p.hp ?? 1) > 0)?.name?.trim() ||
    participants[0]?.name?.trim() ||
    '';

  const currentLoc = (room.world?.location || '').trim();
  const visitedNamedNode = (room.world?.campaignMap?.nodes || []).find(
    (n) => !isGenericLocation(n.title)
  )?.title?.trim();
  const bestLocation = !isGenericLocation(currentLoc)
    ? currentLoc
    : visitedNamedNode || '';

  const firstGoal = (room.world?.schema?.goals || [])
    .find((g) => g.title && g.title.trim().length >= 3)
    ?.title?.trim();

  if (bestLocation && leadHero) {
    return `${leadHero} — ${bestLocation}`;
  }
  if (bestLocation) {
    return bestLocation;
  }
  if (firstGoal) {
    return firstGoal;
  }
  if (leadHero) {
    const day = room.world?.clock?.day ?? 1;
    return `${leadHero}'s Journey · Day ${day}`;
  }
  const day = room.world?.clock?.day ?? 1;
  return currentLoc ? `${currentLoc} · Day ${day}` : `Expedition · Day ${day}`;
}

/**
 * Resolves the best compact image ref for a saved campaign:
 * 1. Explicit `room.previewThumb` (compact 240x120 WebP stored in IndexedDB)
 * 2. Latest generated scene image from `entries` or `campaignMap.nodes`
 */
export function findSavedCampaignImageRef(room: RoomRecord): string | undefined {
  if (room.previewThumb) return room.previewThumb;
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
 * Generates a compact 240x120 WebP visual snapshot of the current room's world state
 * (sky/lighting, weather, explored map nodes, hero/NPC markers) and stores it in IndexedDB.
 * Typical footprint: ~3-5 KB in IndexedDB, ~24 bytes (`idb://...`) in localStorage.
 */
export function renderRoomSnapshotThumb(room: RoomRecord): string | undefined {
  if (typeof document === 'undefined') return undefined;
  try {
    const w = 240;
    const h = 120;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const hour = room.world?.clock?.hour ?? 12;
    const rawWeather = room.world?.weather;
    const weather = (
      typeof rawWeather === 'string'
        ? rawWeather
        : rawWeather?.customLabel || rawWeather?.kind || 'clear'
    ).toLowerCase();
    const isNight = hour < 6 || hour >= 20;
    const isDusk = (hour >= 17 && hour < 20) || (hour >= 6 && hour < 8);

    // Atmospheric backdrop gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (isNight) {
      grad.addColorStop(0, '#090d1a');
      grad.addColorStop(1, '#161b2e');
    } else if (isDusk) {
      grad.addColorStop(0, '#1e162b');
      grad.addColorStop(1, '#3b242c');
    } else if (weather.includes('rain') || weather.includes('storm')) {
      grad.addColorStop(0, '#121a24');
      grad.addColorStop(1, '#1e293b');
    } else {
      grad.addColorStop(0, '#13222b');
      grad.addColorStop(1, '#1c2b24');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle isometric/tile grid
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Plot explored campaign map nodes & connections
    const nodes = room.world?.campaignMap?.nodes || [];
    const currentId = room.world?.campaignMap?.activeNodeId;
    if (nodes.length > 0) {
      const xs = nodes.map((n) => n.layer ?? 0);
      const ys = nodes.map((n) => n.lane ?? 0);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs, minX + 1);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys, minY + 1);
      const project = (x: number, y: number): [number, number] => [
        28 + ((x - minX) / (maxX - minX)) * (w - 56),
        24 + ((y - minY) / (maxY - minY)) * (h - 48),
      ];

      // Edges
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
      ctx.lineWidth = 1.5;
      for (const n of nodes) {
        const [x1, y1] = project(n.layer ?? 0, n.lane ?? 0);
        for (const targetId of n.nextNodeIds || []) {
          const target = nodes.find((t) => t.id === targetId);
          if (!target) continue;
          const [x2, y2] = project(target.layer ?? 0, target.lane ?? 0);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      }

      // Nodes
      for (const n of nodes) {
        const [px, py] = project(n.layer ?? 0, n.lane ?? 0);
        const isCurrent = n.id === currentId;
        if (isCurrent) {
          ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
          ctx.beginPath();
          ctx.arc(px, py, 12, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = isCurrent ? '#fbbf24' : n.visited ? '#38bdf8' : '#64748b';
        ctx.beginPath();
        ctx.arc(px, py, isCurrent ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Fallback central beacon
      ctx.fillStyle = 'rgba(251, 191, 36, 0.18)';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rain streaks if raining/storming
    if (weather.includes('rain') || weather.includes('storm')) {
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.28)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 18; i += 1) {
        const rx = (i * 19 + 7) % w;
        const ry = (i * 29 + 11) % h;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 4, ry + 11);
        ctx.stroke();
      }
    }

    const webp = canvas.toDataURL('image/webp', 0.55);
    const finalUrl = webp.startsWith('data:image/webp')
      ? webp
      : canvas.toDataURL('image/jpeg', 0.55);
    return putMediaDataUrl(finalUrl);
  } catch {
    return undefined;
  }
}
