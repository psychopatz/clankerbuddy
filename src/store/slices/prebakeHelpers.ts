import { getDaylightPhase } from '../../services/sim/clock';
import type { CampaignMapNode, WorldConfig } from '../../types/rpg';

export interface RoomPrebakePayload {
  entry?: string;
  spots: Record<string, string>;
  features: Record<string, string>;
}

/**
 * Builds a single compact batched LLM prompt (~180 tokens) to pre-bake:
 * - First-visit arrival story (`entry`)
 * - Atmospheric 1-2 sentence inspection vignettes for every container (`spots[]`) & feature (`features[]`)
 * Runs silently in the background (distributed via Resource Router when peers share compute)
 * so interacting with any room object feels 0ms snappy!
 */
export function buildRoomPrebakePrompt(
  world: WorldConfig,
  node: CampaignMapNode
): { system: string; user: string } {
  const weatherLabel = world.weather?.customLabel || world.weather?.kind || 'overcast';
  const tempC = Math.round(world.weather?.ambientTempC ?? 17);
  const daylight = getDaylightPhase(world.clock);
  const spotsList = (node.spots ?? [])
    .filter((s) => !s.vignette)
    .slice(0, 6)
    .map((s) => `  "${s.id}": "${s.name} (${s.category})"`)
    .join('\n');
  const featsList = (node.features ?? [])
    .filter((f) => !f.vignette)
    .slice(0, 4)
    .map((f) => `  "${f.id}": "${f.name} (${f.kind})"`)
    .join('\n');

  const system = [
    `You are a concise RPG scene writer for "${world.title}" (${world.setting.slice(0, 180)}).`,
    `Location: "${node.title}" (${node.summary.slice(0, 140)}). Weather: ${weatherLabel}, ${tempC}°C, ${daylight}.`,
    'Respond with ONLY a single valid JSON object (no markdown prose outside JSON):',
    '{"entry":"2 vivid atmospheric sentences describing arriving here (3rd-person, grounded, no meta text)","spots":{"<id>":"1-2 sensory sentences describing inspecting this container before opening it"},"features":{"<id>":"1-2 sensory sentences describing examining this feature"}}',
    'Never invent items inside containers (loot is rolled by the engine). Keep every value under 200 chars.',
  ].join('\n');

  const user = [
    !node.entryVignette ? `Needs entry story for "${node.title}".` : 'Entry story already exists.',
    spotsList ? `Containers needing vignettes:\n${spotsList}` : 'No containers.',
    featsList ? `Features needing vignettes:\n${featsList}` : 'No features.',
  ].join('\n');

  return { system, user };
}

/**
 * Tolerant JSON parser for background room pre-bake responses.
 */
export function parseRoomPrebakeJson(raw: string): RoomPrebakePayload | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    const spots: Record<string, string> = {};
    const features: Record<string, string> = {};
    if (parsed.spots && typeof parsed.spots === 'object') {
      for (const [k, v] of Object.entries(parsed.spots as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim().length >= 8) {
          spots[k] = v.trim().slice(0, 240);
        }
      }
    }
    if (parsed.features && typeof parsed.features === 'object') {
      for (const [k, v] of Object.entries(parsed.features as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim().length >= 8) {
          features[k] = v.trim().slice(0, 240);
        }
      }
    }
    const entry =
      typeof parsed.entry === 'string' && parsed.entry.trim().length >= 12
        ? parsed.entry.trim().slice(0, 340)
        : undefined;
    if (!entry && Object.keys(spots).length === 0 && Object.keys(features).length === 0) {
      return null;
    }
    return { entry, spots, features };
  } catch {
    return null;
  }
}

export function nodeNeedsPrebake(node: CampaignMapNode | undefined): boolean {
  if (!node) return false;
  if (!node.entryVignette) return true;
  if ((node.spots ?? []).some((s) => !s.vignette)) return true;
  if ((node.features ?? []).some((f) => !f.vignette)) return true;
  return false;
}
