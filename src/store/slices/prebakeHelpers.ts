import { getDaylightPhase } from '../../services/sim/clock';
import type { CampaignMapNode, RoomFeature, RoomLootSpot, WorldConfig } from '../../types/rpg';

export interface PrebakedObjectCopy {
  label?: string;
  look?: string;
  reveal?: string;
}

export interface RoomPrebakePayload {
  entry?: string;
  spots: Record<string, PrebakedObjectCopy>;
  features: Record<string, PrebakedObjectCopy>;
}

/**
 * Builds a single compact batched LLM prompt (~240 tokens) to pre-bake:
 * - First-visit arrival story (`entry`)
 * - Pure physical/sensory visual descriptions (`look`), evocative physical names (`label`),
 *   and opening/inspection reveals (`reveal`) for every container & feature,
 *   grounded in each container's predetermined `plannedLoot` and each feature's true physical secret!
 */
export function buildRoomPrebakePrompt(
  world: WorldConfig,
  node: CampaignMapNode
): { system: string; user: string } {
  const weatherLabel = world.weather?.customLabel || world.weather?.kind || 'overcast';
  const tempC = Math.round(world.weather?.ambientTempC ?? 17);
  const daylight = getDaylightPhase(world.clock);

  const spotsList = (node.spots ?? [])
    .filter((s) => !s.vignette || !s.searchVignette)
    .slice(0, 6)
    .map((s) => {
      const lootDesc =
        s.plannedLoot && s.plannedLoot.length > 0
          ? `predetermined contents: ${s.plannedLoot.map((g) => `${g.name} (${g.kind})`).join(', ')}`
          : 'predetermined contents: empty / stripped clean';
      return `  "${s.id}": "${s.name} [${s.category}] — ${lootDesc}"`;
    })
    .join('\n');

  const nodeById = new Map((world.campaignMap?.nodes ?? []).map((n) => [n.id, n]));
  const featsList = (node.features ?? [])
    .filter((f) => !f.vignette || !f.inspectVignette)
    .slice(0, 4)
    .map((f) => {
      const targetNode = f.revealsExitTo ? nodeById.get(f.revealsExitTo) : undefined;
      const foreshadow = targetNode
        ? `leads toward "${targetNode.title}" (foreshadow threat/vibe subtly: ${targetNode.threatLabel})`
        : f.clueText || 'leads to an adjacent area';
      const secret = f.containsKeyName
        ? `hides key: ${f.containsKeyName}`
        : f.revealsExitTo
          ? `physical passage: ${foreshadow}`
          : f.clueText || f.kind;
      return `  "${f.id}": "${f.name} [${f.kind}] — ${secret}"`;
    })
    .join('\n');

  const recentFacts = (world.worldFacts ?? []).slice(-4);
  const factsLine =
    recentFacts.length > 0 ? `Recent World Continuity: ${recentFacts.join(' | ')}` : '';

  const system = [
    `You are an evocative RPG world-description writer for "${world.title}" (${world.setting.slice(0, 180)}).`,
    `Location: "${node.title}" (${node.summary.slice(0, 140)}). Weather: ${weatherLabel}, ${tempC}°C, ${daylight}.`,
    ...(factsLine ? [factsLine] : []),
    'CRITICAL STYLE RULES:',
    '- Describe the PHYSICAL OBJECT OR PLACE ITSELF so the player can vividly picture it (material, wear, posture, lighting, smell, subtle visual hint of its predetermined contents or passage).',
    '- NEVER tell the player what they are doing or should do (NO "You pause beside...", NO "Check inside...", NO UI/mechanical jargon like "flanking route").',
    '- Give each object a natural, visual physical name in `label` (e.g. "A Semi-Open Hatch", "Splintered Pine Crates", "Dusty Canvas Pack").',
    '- Ground `look` (before opening) in subtle physical clues of its predetermined contents/secret, and `reveal` (upon opening/inspecting) in the exact predetermined contents or emptiness.',
    'Respond with ONLY a single valid JSON object (no markdown prose outside JSON):',
    '{"entry":"2 vivid sensory sentences describing the physical space on arrival","spots":{"<id>":{"label":"Evocative physical name","look":"1-2 sensory sentences describing the object itself","reveal":"1-2 sensory sentences when opened showing the exact predetermined contents or emptiness"}},"features":{"<id>":{"label":"Evocative physical name","look":"1-2 sensory sentences describing the physical feature","reveal":"1-2 sensory sentences describing what close inspection uncovers"}}}',
  ].join('\n');

  const user = [
    !node.entryVignette ? `Needs arrival description for "${node.title}".` : 'Arrival description already exists.',
    spotsList ? `Containers:\n${spotsList}` : 'No containers.',
    featsList ? `Features:\n${featsList}` : 'No features.',
  ].join('\n');

  return { system, user };
}

function parseObjectCopyEntry(val: unknown): PrebakedObjectCopy | null {
  if (typeof val === 'string' && val.trim().length >= 8) {
    return { look: val.trim().slice(0, 260) };
  }
  if (val && typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    const label =
      typeof rec.label === 'string' && rec.label.trim().length >= 3
        ? rec.label.trim().slice(0, 64)
        : undefined;
    const look =
      typeof rec.look === 'string' && rec.look.trim().length >= 8
        ? rec.look.trim().slice(0, 260)
        : typeof rec.vignette === 'string' && rec.vignette.trim().length >= 8
          ? rec.vignette.trim().slice(0, 260)
          : undefined;
    const reveal =
      typeof rec.reveal === 'string' && rec.reveal.trim().length >= 8
        ? rec.reveal.trim().slice(0, 260)
        : typeof rec.open === 'string' && rec.open.trim().length >= 8
          ? rec.open.trim().slice(0, 260)
          : typeof rec.inspect === 'string' && rec.inspect.trim().length >= 8
            ? rec.inspect.trim().slice(0, 260)
            : undefined;
    if (label || look || reveal) {
      return { label, look, reveal };
    }
  }
  return null;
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
    const spots: Record<string, PrebakedObjectCopy> = {};
    const features: Record<string, PrebakedObjectCopy> = {};
    if (parsed.spots && typeof parsed.spots === 'object') {
      for (const [k, v] of Object.entries(parsed.spots as Record<string, unknown>)) {
        const entry = parseObjectCopyEntry(v);
        if (entry) spots[k] = entry;
      }
    }
    if (parsed.features && typeof parsed.features === 'object') {
      for (const [k, v] of Object.entries(parsed.features as Record<string, unknown>)) {
        const entry = parseObjectCopyEntry(v);
        if (entry) features[k] = entry;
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
  if ((node.spots ?? []).some((s) => !s.vignette || !s.searchVignette)) return true;
  if ((node.features ?? []).some((f) => !f.vignette || !f.inspectVignette)) return true;
  return false;
}

/**
 * Grounded physical/sensory fallback when running in Engine-Only mode or while LLM pre-bake is in-flight.
 * Always describes the physical object itself (never tells the player what to do!).
 */
export function buildGroundedObjectLookFallback(params: {
  kind: 'spot' | 'feature';
  label: string;
  spot?: RoomLootSpot;
  feature?: RoomFeature;
  subRoom?: string;
}): string {
  const loc = params.subRoom ? ` in the ${params.subRoom}` : '';
  const hay = params.label.toLowerCase();

  if (params.kind === 'spot') {
    const hasLoot = Boolean(params.spot?.plannedLoot && params.spot.plannedLoot.length > 0);
    const lootKind = params.spot?.plannedLoot?.[0]?.kind;
    const hint = params.spot?.searched
      ? 'Its interior sits ransacked and hollowed out.'
      : !hasLoot
        ? 'Dust coats its open seams, looking mostly picked over.'
        : lootKind === 'food' || lootKind === 'water'
          ? 'The faint heft of sealed provisions rests tucked beneath the outer clutter.'
          : lootKind === 'medical'
            ? 'A clean cloth corner and sterile wrapping peek out from beneath the lid.'
            : 'Something solid and salvageable catches the dim light inside.';

    if (/\b(pack|bag|satchel|backpack)\b/.test(hay)) {
      return `A weathered canvas pack slumped against the floor${loc}, its straps frayed and buckles half-unlatched. ${hint}`;
    }
    if (/\b(crate|box|chest|locker|cabinet|drawer)\b/.test(hay)) {
      return `Splintered storage crates stacked unevenly${loc}, their lids pried loose and damp at the corners. ${hint}`;
    }
    if (/\b(shelf|shelving|counter|cart)\b/.test(hay)) {
      return `Bent utility shelving lining the wall${loc}, cluttered with knocked-over tins and scattered debris. ${hint}`;
    }
    if (/\b(alcove|stump|log|herb|berry|bone|urn)\b/.test(hay)) {
      return `A recessed hollow${loc} shadowed by rubble and weathered scraps. ${hint}`;
    }
    return `A tangled heap of weathered salvage piled${loc}, darkened by dust and scuffed edges. ${hint}`;
  }

  // Feature fallback — pure physical description
  if (/\b(hatch|vent|grate)\b/.test(hay)) {
    return `A heavy metal hatch resting half-ajar on rusted hinges${loc}; a cool draft rises from the narrow gap beneath.`;
  }
  if (/\b(passage|door|corridor|stair|alley|exit)\b/.test(hay)) {
    return `A partially obstructed threshold${loc}, framed by cracked masonry and scuff marks along the floor.`;
  }
  if (/\b(workbench|desk|terminal|cabinet)\b/.test(hay)) {
    return `A scarred, cluttered surface${loc} strewn with tools, curled papers, and a jammed compartment underneath.`;
  }
  return `A worn structural fixture set into the room${loc}, marked by scratches and signs of recent disturbance.`;
}

export function buildGroundedObjectRevealFallback(params: {
  kind: 'spot' | 'feature';
  label: string;
  foundItemNames?: string[];
  feature?: RoomFeature;
}): string {
  if (params.kind === 'spot') {
    if (params.foundItemNames && params.foundItemNames.length > 0) {
      return `Prying open ${params.label} reveals ${params.foundItemNames.join(', ')} wedged beneath the loose debris.`;
    }
    return `Inside ${params.label} there is only dust, torn scraps, and empty space — nothing usable remains.`;
  }
  if (params.feature?.containsKeyName) {
    return `Tucked inside a recessed seam of ${params.label} lies ${params.feature.containsKeyName}.`;
  }
  if (params.feature?.clueText) {
    return params.feature.clueText;
  }
  return `Up close, ${params.label} shows weathered seams and faint marks left by whoever passed through before.`;
}
