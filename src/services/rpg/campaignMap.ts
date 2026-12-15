import type {
  CampaignMap,
  CampaignMapNode,
  LlmSettings,
  MapNodeKind,
  SceneBeatPhase,
  SceneEntity,
  SceneState,
  WorldConfig,
} from '../../types/rpg';
import { generateGmResponse } from '../llm/client';
import type { ChatMessage } from '../llm/promptBuilder';
import { resolveWorldRuleset, toCoreGenreKey } from './ruleset';
import { trimAtWordBoundary } from './validator';

const VALID_KINDS = new Set<MapNodeKind>([
  'start',
  'monster',
  'incident',
  'loot',
  'camp',
  'mystery',
  'boss',
]);

export function mapNodeKindToPhase(kind: MapNodeKind): SceneBeatPhase {
  switch (kind) {
    case 'loot':
      return 'loot_round';
    case 'camp':
      return 'breather';
    case 'monster':
      return 'ambush';
    case 'boss':
      return 'climax';
    default:
      return 'standard';
  }
}

export function defaultProgressMaxForKind(kind: MapNodeKind): number {
  switch (kind) {
    case 'camp':
      return 1;
    case 'start':
    case 'loot':
    case 'incident':
    case 'mystery':
      return 2;
    case 'monster':
      return 3;
    case 'boss':
      return 4;
    default:
      return 2;
  }
}

export function extractCampaignGoal(
  world: Pick<WorldConfig, 'title' | 'memoryNotes' | 'sceneThreat'>
): string {
  const fromMemory = (world.memoryNotes || '')
    .split('\n')
    .map((l) =>
      l
        .replace(/^[-*•]\s*/, '')
        .replace(/^(?:goal|objective|contract|target|mission)\s*:\s*/i, '')
        .trim()
    )
    .find((l) => l.length >= 6);
  return (
    trimAtWordBoundary(fromMemory || `Conquer the heart of ${world.title || 'the campaign'}`, 64) ||
    'Reach the final objective'
  );
}

function makeEntities(
  prefix: string,
  objective: string,
  hazard: string,
  lead: string
): SceneEntity[] {
  return [
    { id: `${prefix}-obj`, name: trimAtWordBoundary(objective, 36) || 'Core Objective', kind: 'objective' },
    { id: `${prefix}-haz`, name: trimAtWordBoundary(hazard, 36) || 'Active Hazard', kind: 'hazard' },
    { id: `${prefix}-lead`, name: trimAtWordBoundary(lead, 34) || 'Passage Ahead', kind: 'lead' },
  ];
}

interface GenreNodeTemplates {
  l1a: { kind: MapNodeKind; title: string; summary: string; objective: string; threat: string; lead: string; reward: string };
  l1b: { kind: MapNodeKind; title: string; summary: string; objective: string; threat: string; lead: string; reward: string };
  l2a: { kind: MapNodeKind; title: string; summary: string; objective: string; threat: string; lead: string; reward: string };
  l2b: { kind: MapNodeKind; title: string; summary: string; objective: string; threat: string; lead: string; reward: string };
  l2c: { kind: MapNodeKind; title: string; summary: string; objective: string; threat: string; lead: string; reward: string };
  boss: { title: string; summary: string; threat: string; lead: string; reward: string };
}

const GENRE_TEMPLATES: Record<'survival' | 'fantasy' | 'scifi' | 'horror', GenreNodeTemplates> = {
  survival: {
    l1a: {
      kind: 'monster',
      title: 'Flooded Underpass',
      summary: 'Waist-deep runoff chokes the overpass while scavengers and infected prowl the concrete ribs.',
      objective: 'Break through the choked underpass barricade',
      threat: 'Stalking pack closing in from the drainage tunnels',
      lead: 'Rusted Service Catwalk',
      reward: 'Salvaged Medical Kit',
    },
    l1b: {
      kind: 'loot',
      title: 'Stalled Emergency Convoy',
      summary: 'An overturned triage van and locked supply crates sit untouched beneath flickering streetlamps.',
      objective: 'Crack open the sealed emergency supply cache',
      threat: 'Motion alarms and unstable wreckage',
      lead: 'Locked Rear Ambulance Doors',
      reward: 'Field Trauma Pack',
    },
    l2a: {
      kind: 'incident',
      title: 'Collapsed Checkpoint',
      summary: 'Live power cables whip across an armored gate guarded by desperate holdouts.',
      objective: 'Negotiate passage or reroute the checkpoint lock',
      threat: 'Armed lookout squad and arcing storm cables',
      lead: 'Junction Control Booth',
      reward: 'Bypass Keycard',
    },
    l2b: {
      kind: 'camp',
      title: 'Boiler Room Shelter',
      summary: 'A heavy steel hatch seals off a dry maintenance refuge with clean water and quiet walls.',
      objective: 'Catch your breath, tend wounds, and plan the final push',
      threat: 'Distant sirens echoing outside the steel door',
      lead: 'Roof Access Ladder',
      reward: 'Restored Stamina & Bandages',
    },
    l2c: {
      kind: 'mystery',
      title: 'Abandoned Relay Van',
      summary: 'A military signal truck hums on backup batteries with scrambled distress chatter.',
      objective: 'Decode the relay coordinates and shortcut route',
      threat: 'Signal ping drawing nearby hostiles',
      lead: 'Encrypted Radio Console',
      reward: 'Signal Booster Coil',
    },
    boss: {
      title: 'Final Stronghold Roof',
      summary: 'The final objective waits across an exposed concrete deck under heavy storm clouds.',
      threat: 'Apex prowler and failing structural defenses',
      lead: 'Primary Beacon Array',
      reward: 'Campaign Victory',
    },
  },
  fantasy: {
    l1a: {
      kind: 'monster',
      title: 'Sunken Watchbridge',
      summary: 'Cracked basalt arches span an ash-choked gorge patrolled by cursed sentinels.',
      objective: 'Fight or slip past the bridge guardians',
      threat: 'Armored revenants blocking the bridge span',
      lead: 'Broken Gatehouse Arch',
      reward: 'Runed Oil Flask',
    },
    l1b: {
      kind: 'loot',
      title: 'Collapsed Reliquary Vault',
      summary: 'Toppled stone pews hide an iron-bound pilgrim chest still humming with faint wards.',
      objective: 'Unseal the forgotten reliquary strongbox',
      threat: 'Hair-trigger ward glyphs etched on the lock',
      lead: 'Iron-Bound Pilgrim Chest',
      reward: 'Blessed Draught',
    },
    l2a: {
      kind: 'incident',
      title: 'Ashen Toll Crossing',
      summary: 'Rival mercenaries have strung spiked chains across the road and demand tribute.',
      objective: 'Outwit, bribe, or break the rival toll line',
      threat: 'Crossbowmen perched atop the shattered wall',
      lead: 'Smuggler Cliff Path',
      reward: 'Guild Signet Pass',
    },
    l2b: {
      kind: 'camp',
      title: 'Hearthstone Shrine',
      summary: 'A sheltered wayside alcove still radiates gentle warmth untouched by falling ash.',
      objective: 'Bind wounds, recover Mana, and ready for the sanctum',
      threat: 'Howling wind beyond the sanctum steps',
      lead: 'Torchlit Inner Cloister',
      reward: 'Restored Vigor',
    },
    l2c: {
      kind: 'mystery',
      title: 'Whispering Belltower',
      summary: 'A crooked belfry holds a blind archivist trading secrets about the final chamber.',
      objective: 'Uncover the weakness guarding the final vault',
      threat: 'Unstable bell rigging and creeping shadows',
      lead: 'Inscribed Bell Clapper',
      reward: 'Ward-Breaker Charm',
    },
    boss: {
      title: 'Inner Sanctum Nave',
      summary: 'Shattered stained glass bathes the altar where the final prize rests under ancient guard.',
      threat: 'Awakened sanctum guardian unleashing cursed fire',
      lead: 'High Reliquary Altar',
      reward: 'Campaign Victory',
    },
  },
  scifi: {
    l1a: {
      kind: 'monster',
      title: 'Security Drone Concourse',
      summary: 'Crimson laser grids sweep a rain-slick atrium patrolled by autonomous hunter drones.',
      objective: 'Disable or slip past the hunter drone patrol',
      threat: 'Turret lock-on and sweeping hunter drones',
      lead: 'Maintenance Conduit Hatch',
      reward: 'EMP Capacitor',
    },
    l1b: {
      kind: 'loot',
      title: 'Quarantined Med-Bay Locker',
      summary: 'Emergency strobes blink over cracked bio-stasis pods and an intact corp supply safe.',
      objective: 'Override the biometric lock on the supply locker',
      threat: 'Silent intrusion trace countdown',
      lead: 'Biometric Supply Safe',
      reward: 'Nano-Stim Injector',
    },
    l2a: {
      kind: 'incident',
      title: 'Pressurized Airlock Junction',
      summary: 'A rival strike team holds the main bulkhead while coolant pipes vent scalding mist.',
      objective: 'Hijack the bulkhead override or strike a deal',
      threat: 'Rival mercs and venting thermal conduits',
      lead: 'Bulkhead Override Terminal',
      reward: 'Security Clearance Chip',
    },
    l2b: {
      kind: 'camp',
      title: 'Dead-Zone Server Closet',
      summary: 'Faraday shielding hides this quiet diagnostics room from facility sensors.',
      objective: 'Recharge systems, patch trauma, and sync before the core',
      threat: 'Patrol sweep scheduled on the outer corridor',
      lead: 'Core Elevator Shaft',
      reward: 'Full Charge & Calibration',
    },
    l2c: {
      kind: 'mystery',
      title: 'Glitching AI Sub-Node',
      summary: 'A fragmented facility sub-routine flickers across cracked monitors offering a backdoor.',
      objective: 'Extract the backdoor cipher from the rogue node',
      threat: 'Feedback spikes threatening connected decks',
      lead: 'Holographic Core Terminal',
      reward: 'Admin Root Exploit',
    },
    boss: {
      title: 'Central Core Vault',
      summary: 'Rotating blast doors open onto the humming central core where the final target sits.',
      threat: 'Heavy security mech and lethal lockdown protocol',
      lead: 'Master Data Core',
      reward: 'Campaign Victory',
    },
  },
  horror: {
    l1a: {
      kind: 'monster',
      title: 'Flooded Cellar Corridor',
      summary: 'Black water laps against iron pipes while something drags heavy chains just out of lantern range.',
      objective: 'Escape the cellar stalker and unbolt the upper stairs',
      threat: 'Unseen stalker lunging from the flooded shadows',
      lead: 'Bolted Iron Stairway',
      reward: 'Silver-Etched Flare',
    },
    l1b: {
      kind: 'loot',
      title: 'Caretaker Study',
      summary: 'Scattered journals and a brass apothecary cabinet sit beneath a stopped grandfather clock.',
      objective: 'Ransack the apothecary cabinet for remedies and wards',
      threat: 'Creaking floorboards drawing attention from the hall',
      lead: 'Brass Apothecary Cabinet',
      reward: 'Restorative Tonic',
    },
    l2a: {
      kind: 'incident',
      title: 'Portrait Gallery',
      summary: 'A panicked witness bars the exit while cold fog pours through cracked casement windows.',
      objective: 'Calm the witness and unbar the gallery shutters',
      threat: 'Spreading dread and encroaching fog shapes',
      lead: 'Barred Casement Doors',
      reward: 'Master Brass Key',
    },
    l2b: {
      kind: 'camp',
      title: 'Salt-Warded Parlor',
      summary: 'A dry ring of sea salt surrounds a dim hearth where the whispers cannot reach.',
      objective: 'Steady nerves, bind wounds, and prepare for the final room',
      threat: 'Scratching at the shutters outside the ward',
      lead: 'Lantern-Lit Attic Steps',
      reward: 'Steadied Resolve',
    },
    l2c: {
      kind: 'mystery',
      title: 'Clockwork Archive',
      summary: 'Whispering wax cylinders spin on their own, revealing the true name of the terror ahead.',
      objective: 'Piece together the counter-ritual from the archive',
      threat: 'Maddening resonance rattling the glass cases',
      lead: 'Brass Phonograph Desk',
      reward: 'Counter-Sigil Folio',
    },
    boss: {
      title: 'Lantern Dome Apex',
      summary: 'Wind howls through shattered prism glass as the source of the nightmare manifests in full.',
      threat: 'The manifested presence shattering composure and light',
      lead: 'Central Prism Hearth',
      reward: 'Campaign Victory',
    },
  },
};

const UNIQUE_QUALIFIERS = [
  'North Wing',
  'East Annex',
  'Back Wing',
  'Upper Level',
  'Lower Vault',
  'South Wing',
  'West Wing',
  'Service Wing',
];

function normalizePlaceTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\b(the|a|an|shuttered|abandoned|collapsed|flooded|old|broken)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Guarantees every room on a CampaignMap has a unique title (never duplicating `node-start`
 * or any sibling room, catching both exact matches and normalized overlaps like
 * "Shuttered Ranger Supply Depot" vs "Ranger Supply Depot").
 */
export function deduplicateMapNodeTitles(
  nodes: CampaignMapNode[],
  fallbackPool: string[] = []
): CampaignMapNode[] {
  const usedExact = new Set<string>();
  const usedNorm = new Set<string>();
  let fallbackCursor = 0;

  return nodes.map((node, idx) => {
    const exactKey = node.title.trim().toLowerCase();
    const normKey = normalizePlaceTitleKey(node.title);

    // Keep layer-0 / already-visited nodes verbatim and register them first
    if (idx === 0 || node.layer === 0 || node.visited) {
      usedExact.add(exactKey);
      if (normKey) usedNorm.add(normKey);
      return node;
    }

    const isCollision =
      usedExact.has(exactKey) || (normKey.length >= 4 && usedNorm.has(normKey));

    if (!isCollision) {
      usedExact.add(exactKey);
      if (normKey) usedNorm.add(normKey);
      return node;
    }

    // Try an unused candidate from fallbackPool first
    let chosen: string | null = null;
    while (fallbackCursor < fallbackPool.length) {
      const cand = trimAtWordBoundary(fallbackPool[fallbackCursor], 40);
      fallbackCursor += 1;
      const cExact = cand.toLowerCase();
      const cNorm = normalizePlaceTitleKey(cand);
      if (cand && !usedExact.has(cExact) && (!cNorm || !usedNorm.has(cNorm))) {
        chosen = cand;
        break;
      }
    }

    // Otherwise append a grounded wing/level qualifier
    if (!chosen) {
      for (const q of UNIQUE_QUALIFIERS) {
        const cand = trimAtWordBoundary(`${node.title} — ${q}`, 40);
        if (!usedExact.has(cand.toLowerCase())) {
          chosen = cand;
          break;
        }
      }
    }
    const finalTitle = chosen || trimAtWordBoundary(`${node.title} #${idx + 1}`, 40);
    usedExact.add(finalTitle.toLowerCase());
    const finalNorm = normalizePlaceTitleKey(finalTitle);
    if (finalNorm) usedNorm.add(finalNorm);

    return {
      ...node,
      title: finalTitle,
    };
  });
}

/**
 * Builds an instant, zero-dead-end configurable N-room branching World Graph (5..24 rooms)
 * supporting both `expedition` (converging on a final Boss/Goal room) and `sandbox`
 * (interconnected living district loops), anchored strictly to `schema.geography` when set.
 */
export function buildProceduralCampaignMap(
  world: Pick<
    WorldConfig,
    'title' | 'setting' | 'location' | 'sceneThreat' | 'memoryNotes' | 'ruleset' | 'schema'
  >
): CampaignMap {
  const ruleset = resolveWorldRuleset(world);
  const core = toCoreGenreKey(ruleset.genre);
  const tpl = GENRE_TEMPLATES[core];
  const goalSummary = extractCampaignGoal(world);

  const geo = world.schema?.geography;
  const requestedCount = geo?.mapRoomCount ?? 7;
  const roomCount = Math.max(5, Math.min(24, Math.round(requestedCount)));
  const mapMode: 'expedition' | 'sandbox' = geo?.mapMode === 'sandbox' ? 'sandbox' : 'expedition';
  const regionAnchor = geo?.regionAnchor?.trim() || '';
  const allowedPlaces = (geo?.allowedPlaceTypes ?? []).filter((p) => p.trim().length > 0);

  const startLoc =
    trimAtWordBoundary(world.location?.trim() || regionAnchor || 'Arrival Point', 42) ||
    'Arrival Point';
  const startThreat =
    trimAtWordBoundary(world.sceneThreat || 'Immediate danger closing in', 58) ||
    'Immediate danger closing in';

  // Fast-path classic 7-room Expedition topology (preserves exact IDs for backward compatibility & tests)
  if (roomCount === 7 && mapMode === 'expedition') {
    const pickGeoTitle = (fallback: string, idx: number): string => {
      if (allowedPlaces.length === 0) return fallback;
      return trimAtWordBoundary(allowedPlaces[idx % allowedPlaces.length], 40);
    };
    const pickGeoSummary = (fallback: string, title: string): string => {
      if (!regionAnchor && allowedPlaces.length === 0) return fallback;
      return trimAtWordBoundary(
        `${title}${regionAnchor ? ` in ${regionAnchor}` : ''} — search carefully for supplies and routes.`,
        125
      );
    };

    const t1a = pickGeoTitle(tpl.l1a.title, 0);
    const t1b = pickGeoTitle(tpl.l1b.title, 1);
    const t2a = pickGeoTitle(tpl.l2a.title, 2);
    const t2b = pickGeoTitle(tpl.l2b.title, 3);
    const t2c = pickGeoTitle(tpl.l2c.title, 4);
    const tBoss =
      allowedPlaces.length > 5
        ? trimAtWordBoundary(allowedPlaces[5], 40)
        : regionAnchor
          ? trimAtWordBoundary(`${regionAnchor.split('—')[0].trim()} Core`, 40)
          : tpl.boss.title;

    const nodes: CampaignMapNode[] = [
      {
        id: 'node-start',
        layer: 0,
        lane: 1,
        nextNodeIds: ['node-1a', 'node-1b'],
        kind: 'start',
        title: startLoc,
        summary: `Opening staging point for ${world.title || 'the adventure'}.`,
        objectiveLabel: trimAtWordBoundary(`Break out of ${startLoc} toward ${goalSummary}`, 60),
        threatLabel: startThreat,
        entities: makeEntities('start', goalSummary, startThreat.split(';')[0], startLoc),
        progressMax: defaultProgressMaxForKind('start'),
        visited: true,
        cleared: false,
      },
      {
        id: 'node-1a',
        layer: 1,
        lane: 0,
        nextNodeIds: ['node-2a', 'node-2b'],
        kind: tpl.l1a.kind,
        title: t1a,
        summary: pickGeoSummary(tpl.l1a.summary, t1a),
        objectiveLabel: tpl.l1a.objective,
        threatLabel: tpl.l1a.threat,
        entities: makeEntities('1a', tpl.l1a.objective, tpl.l1a.threat, t1a),
        progressMax: defaultProgressMaxForKind(tpl.l1a.kind),
        rewardHint: tpl.l1a.reward,
        visited: false,
        cleared: false,
      },
      {
        id: 'node-1b',
        layer: 1,
        lane: 2,
        nextNodeIds: ['node-2b', 'node-2c'],
        kind: tpl.l1b.kind,
        title: t1b,
        summary: pickGeoSummary(tpl.l1b.summary, t1b),
        objectiveLabel: tpl.l1b.objective,
        threatLabel: tpl.l1b.threat,
        entities: makeEntities('1b', tpl.l1b.objective, tpl.l1b.threat, t1b),
        progressMax: defaultProgressMaxForKind(tpl.l1b.kind),
        rewardHint: tpl.l1b.reward,
        visited: false,
        cleared: false,
      },
      {
        id: 'node-2a',
        layer: 2,
        lane: 0,
        nextNodeIds: ['node-boss'],
        kind: tpl.l2a.kind,
        title: t2a,
        summary: pickGeoSummary(tpl.l2a.summary, t2a),
        objectiveLabel: tpl.l2a.objective,
        threatLabel: tpl.l2a.threat,
        entities: makeEntities('2a', tpl.l2a.objective, tpl.l2a.threat, t2a),
        progressMax: defaultProgressMaxForKind(tpl.l2a.kind),
        rewardHint: tpl.l2a.reward,
        visited: false,
        cleared: false,
      },
      {
        id: 'node-2b',
        layer: 2,
        lane: 1,
        nextNodeIds: ['node-boss'],
        kind: tpl.l2b.kind,
        title: t2b,
        summary: pickGeoSummary(tpl.l2b.summary, t2b),
        objectiveLabel: tpl.l2b.objective,
        threatLabel: tpl.l2b.threat,
        entities: makeEntities('2b', tpl.l2b.objective, tpl.l2b.threat, t2b),
        progressMax: defaultProgressMaxForKind(tpl.l2b.kind),
        rewardHint: tpl.l2b.reward,
        visited: false,
        cleared: false,
      },
      {
        id: 'node-2c',
        layer: 2,
        lane: 2,
        nextNodeIds: ['node-boss'],
        kind: tpl.l2c.kind,
        title: t2c,
        summary: pickGeoSummary(tpl.l2c.summary, t2c),
        objectiveLabel: tpl.l2c.objective,
        threatLabel: tpl.l2c.threat,
        entities: makeEntities('2c', tpl.l2c.objective, tpl.l2c.threat, t2c),
        progressMax: defaultProgressMaxForKind(tpl.l2c.kind),
        rewardHint: tpl.l2c.reward,
        visited: false,
        cleared: false,
      },
      {
        id: 'node-boss',
        layer: 3,
        lane: 1,
        nextNodeIds: [],
        kind: 'boss',
        title: tBoss,
        summary: pickGeoSummary(tpl.boss.summary, tBoss),
        objectiveLabel: goalSummary,
        threatLabel: tpl.boss.threat,
        entities: makeEntities('boss', goalSummary, tpl.boss.threat, tBoss),
        progressMax: defaultProgressMaxForKind('boss'),
        rewardHint: tpl.boss.reward,
        visited: false,
        cleared: false,
      },
    ];

    const dedupedNodes = deduplicateMapNodeTitles(nodes, [
      tpl.l1a.title,
      tpl.l1b.title,
      tpl.l2a.title,
      tpl.l2b.title,
      tpl.l2c.title,
      tpl.boss.title,
    ]);

    return {
      source: 'procedural',
      mapMode: 'expedition',
      goalSummary,
      activeNodeId: 'node-start',
      nodes: dedupedNodes,
      completed: false,
    };
  }

  // Dynamic Configurable N-Room Topology (5..24 rooms, Expedition OR Open Living Sandbox)
  const middleBudget = mapMode === 'expedition' ? Math.max(3, roomCount - 2) : Math.max(4, roomCount - 1);
  const middleLayerCount = Math.max(2, Math.min(8, Math.ceil(middleBudget / 2.6)));

  const layerSizes: number[] = [];
  let left = middleBudget;
  for (let i = 0; i < middleLayerCount; i += 1) {
    const remainingLayers = middleLayerCount - i;
    const avg = Math.ceil(left / remainingLayers);
    const sz = Math.max(1, Math.min(3, avg));
    layerSizes.push(sz);
    left -= sz;
  }

  const templatePool = [tpl.l1a, tpl.l1b, tpl.l2a, tpl.l2b, tpl.l2c];
  const kindCycle: MapNodeKind[] = ['monster', 'loot', 'incident', 'camp', 'mystery'];
  const laneLetters = ['a', 'b', 'c'];

  const layers: CampaignMapNode[][] = [];
  const startNode: CampaignMapNode = {
    id: 'node-start',
    layer: 0,
    lane: 1,
    nextNodeIds: [],
    kind: 'start',
    title: startLoc,
    summary: `Opening staging point for ${world.title || 'the adventure'}.`,
    objectiveLabel: trimAtWordBoundary(`Explore ${startLoc} and chart surrounding routes`, 60),
    threatLabel: startThreat,
    entities: makeEntities('start', goalSummary, startThreat.split(';')[0], startLoc),
    progressMax: defaultProgressMaxForKind('start'),
    visited: true,
    cleared: false,
  };
  layers.push([startNode]);

  let placeIdx = 0;
  for (let lIdx = 0; lIdx < layerSizes.length; lIdx += 1) {
    const layerNum = lIdx + 1;
    const count = layerSizes[lIdx];
    const lanePositions = count === 1 ? [1] : count === 2 ? [0, 2] : [0, 1, 2];
    const layerNodes: CampaignMapNode[] = [];

    for (let j = 0; j < count; j += 1) {
      const id = `node-${layerNum}${laneLetters[j]}`;
      const baseTpl = templatePool[placeIdx % templatePool.length];
      const kind: MapNodeKind =
        layerNum === 1 && j === 1
          ? 'loot'
          : layerNum >= 2 && j === 1 && layerNum % 2 === 0
            ? 'camp'
            : kindCycle[placeIdx % kindCycle.length];

      const rawPlace =
        allowedPlaces.length > 0
          ? allowedPlaces[placeIdx % allowedPlaces.length]
          : baseTpl.title;
      const suffix =
        allowedPlaces.length > 0 && placeIdx >= allowedPlaces.length
          ? ` #${Math.floor(placeIdx / allowedPlaces.length) + 1}`
          : '';
      const title = trimAtWordBoundary(`${rawPlace}${suffix}`, 40);
      const summary =
        regionAnchor || allowedPlaces.length > 0
          ? trimAtWordBoundary(
              `${title}${regionAnchor ? ` (${regionAnchor.split('—')[0].trim()})` : ''} — ${baseTpl.objective}.`,
              125
            )
          : baseTpl.summary;

      layerNodes.push({
        id,
        layer: layerNum,
        lane: lanePositions[j] ?? 1,
        nextNodeIds: [],
        kind,
        title,
        summary,
        objectiveLabel: baseTpl.objective,
        threatLabel: baseTpl.threat,
        entities: makeEntities(id, baseTpl.objective, baseTpl.threat, title),
        progressMax: defaultProgressMaxForKind(kind),
        rewardHint: baseTpl.reward,
        visited: false,
        cleared: false,
      });
      placeIdx += 1;
    }
    layers.push(layerNodes);
  }

  if (mapMode === 'expedition') {
    const bossLayer = layers.length;
    const bossTitle =
      allowedPlaces.length > 0
        ? trimAtWordBoundary(
            `${allowedPlaces[placeIdx % allowedPlaces.length]} — Final Objective`,
            40
          )
        : regionAnchor
          ? trimAtWordBoundary(`${regionAnchor.split('—')[0].trim()} Core`, 40)
          : tpl.boss.title;
    layers.push([
      {
        id: 'node-boss',
        layer: bossLayer,
        lane: 1,
        nextNodeIds: [],
        kind: 'boss',
        title: bossTitle,
        summary: regionAnchor
          ? trimAtWordBoundary(`Final stronghold in ${regionAnchor}: ${goalSummary}`, 125)
          : tpl.boss.summary,
        objectiveLabel: goalSummary,
        threatLabel: tpl.boss.threat,
        entities: makeEntities('boss', goalSummary, tpl.boss.threat, bossTitle),
        progressMax: defaultProgressMaxForKind('boss'),
        rewardHint: tpl.boss.reward,
        visited: false,
        cleared: false,
      },
    ]);
  }

  // Wire forward connections cleanly so every node has >=1 path in & >=1 path out (zero dead ends)
  for (let l = 0; l < layers.length - 1; l += 1) {
    const cur = layers[l];
    const nxt = layers[l + 1];
    for (let i = 0; i < cur.length; i += 1) {
      const from = cur[i];
      if (cur.length === 1) {
        from.nextNodeIds = nxt.map((n) => n.id);
      } else if (nxt.length === 1) {
        from.nextNodeIds = [nxt[0].id];
      } else {
        const primaryIdx = Math.min(nxt.length - 1, Math.round((i / Math.max(1, cur.length - 1)) * (nxt.length - 1)));
        const links = new Set<string>([nxt[primaryIdx].id]);
        if (primaryIdx + 1 < nxt.length) links.add(nxt[primaryIdx + 1].id);
        else if (primaryIdx - 1 >= 0) links.add(nxt[primaryIdx - 1].id);
        from.nextNodeIds = Array.from(links);
      }
    }
    // Guarantee every node in nxt has at least one incoming link
    for (let j = 0; j < nxt.length; j += 1) {
      const targetId = nxt[j].id;
      if (!cur.some((c) => c.nextNodeIds.includes(targetId))) {
        const fallbackFrom = cur[Math.min(cur.length - 1, j)];
        fallbackFrom.nextNodeIds.push(targetId);
      }
    }
  }

  // In Open Living Sandbox mode, add cross-lane neighborhood loops on the outer layer
  if (mapMode === 'sandbox' && layers.length >= 3) {
    const outer = layers[layers.length - 1];
    for (let j = 0; j < outer.length - 1; j += 1) {
      if (!outer[j].nextNodeIds.includes(outer[j + 1].id)) {
        outer[j].nextNodeIds.push(outer[j + 1].id);
      }
    }
  }

  const flatNodes = deduplicateMapNodeTitles(
    layers.flat(),
    [tpl.l1a.title, tpl.l1b.title, tpl.l2a.title, tpl.l2b.title, tpl.l2c.title, tpl.boss.title]
  );

  return {
    source: 'procedural',
    mapMode,
    goalSummary,
    activeNodeId: 'node-start',
    nodes: flatNodes,
    completed: false,
  };
}

/**
 * Returns up to `limit` unvisited, un-charted frontier nodes ahead of `currentLayer`
 * (layers `currentLayer + 1 .. currentLayer + 2`) for Just-in-Time AI Frontier Charting.
 */
export function getFrontierNodesToChart(
  map: CampaignMap | undefined,
  currentLayer: number,
  limit = 4
): CampaignMapNode[] {
  if (!map || !Array.isArray(map.nodes)) return [];
  return map.nodes
    .filter(
      (n) =>
        n.layer > currentLayer &&
        n.layer <= currentLayer + 2 &&
        !n.visited &&
        !n.aiCharted
    )
    .sort((a, b) => a.layer - b.layer || a.lane - b.lane)
    .slice(0, limit);
}

/**
 * Parses compact AI-generated room blueprint lines into any N-room campaign graph while
 * preserving topology, Layer 0 start node, and any already-visited nodes/artwork.
 * Accepts both legacy `NODE_1A` / `NODE_BOSS` keys and general `NODE_<ID>` / `<node.id>` keys.
 */
export function parseAiCampaignMapOutput(
  rawText: string,
  baseMap: CampaignMap,
  model: string
): CampaignMap {
  const slotToNodeId = new Map<string, string>();
  for (const n of baseMap.nodes) {
    const canonicalKey = n.id.replace(/^node-/i, 'NODE_').replace(/[^a-z0-9_]/gi, '_').toUpperCase();
    slotToNodeId.set(canonicalKey, n.id);
    slotToNodeId.set(n.id.toUpperCase(), n.id);
  }

  const cleaned = rawText
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const updates = new Map<string, Partial<CampaignMapNode>>();

  for (const rawLine of cleaned.split('\n')) {
    const line = rawLine.trim().replace(/^[-*•]\s*/, '');
    const m = /^(?:\*{0,2})((?:NODE_[A-Z0-9_-]+)|(?:node-[a-z0-9_-]+))(?:\*{0,2})\s*:\s*(.+)$/i.exec(
      line
    );
    if (!m) continue;
    const slotKey = m[1].toUpperCase();
    const targetId = slotToNodeId.get(slotKey);
    if (!targetId) continue;

    const parts = m[2].split('|').map((p) => p.trim());
    if (parts.length < 4) continue;

    const rawKind = parts[0].toLowerCase().replace(/[^a-z]/g, '') as MapNodeKind;
    const existingNode = baseMap.nodes.find((n) => n.id === targetId);
    const kind: MapNodeKind =
      targetId === 'node-boss'
        ? 'boss'
        : VALID_KINDS.has(rawKind) && rawKind !== 'start' && rawKind !== 'boss'
          ? rawKind
          : existingNode?.kind ?? 'incident';

    const title = trimAtWordBoundary(parts[1], 40);
    const objectiveLabel = trimAtWordBoundary(parts[2], 64);
    const threatLabel = trimAtWordBoundary(parts[3], 68);
    const summary = trimAtWordBoundary(parts[4] || `${title}: ${objectiveLabel}`, 130);
    const rewardHint = parts[5] ? trimAtWordBoundary(parts[5], 36) : undefined;

    if (!title || title.length < 3 || /^<[^>]+>$/.test(title)) continue;

    updates.set(targetId, {
      kind,
      title,
      objectiveLabel: objectiveLabel || title,
      threatLabel: threatLabel || 'Rising danger',
      summary,
      aiCharted: true,
      progressMax: defaultProgressMaxForKind(kind),
      entities: makeEntities(targetId, objectiveLabel || title, threatLabel || 'Hazard', title),
      ...(rewardHint ? { rewardHint } : {}),
    });
  }

  if (updates.size === 0) {
    return { ...baseMap, generating: false };
  }

  const rawNodes = baseMap.nodes.map((node) => {
    // Never overwrite already-visited nodes (keeps active room & its artwork intact!)
    if (node.visited || node.layer === 0) return node;
    const patch = updates.get(node.id);
    if (!patch) return node;
    return { ...node, ...patch };
  });
  const nodes = deduplicateMapNodeTitles(rawNodes);

  // Keep discovered exit labels aligned ONLY for visited/scouted targets (never spoil fogged rooms!)
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const syncedNodes = nodes.map((node) => {
    if (!node.exits || node.exits.length === 0) return node;
    return {
      ...node,
      exits: node.exits.map((ex) => {
        const target = nodeById.get(ex.toNodeId);
        if (!target) return ex;
        const isBack = ex.label.toLowerCase().startsWith('back to ');
        if (isBack) return { ...ex, label: `Back to ${target.title}` };
        if (target.visited || target.scouted) {
          return { ...ex, label: `Route to ${target.title}` };
        }
        return { ...ex, label: ex.passageLabel || ex.label };
      }),
    };
  });

  return {
    ...baseMap,
    source: 'ai',
    model,
    generating: false,
    nodes: syncedNodes,
  };
}

/**
 * Generates bespoke, geography-anchored room blueprints for a target batch of unvisited nodes
 * (supports both initial Layer 1..2 charting and Just-in-Time Layer L+2 frontier expansion).
 */
export async function generateCampaignMapWithAi(params: {
  world: WorldConfig;
  baseMap: CampaignMap;
  settings: LlmSettings;
  targetNodeIds?: string[];
  signal?: AbortSignal;
}): Promise<CampaignMap> {
  const ruleset = resolveWorldRuleset(params.world);
  const geo = params.world.schema?.geography;

  // Choose which unvisited nodes to chart in this compact call (max 6 per call to avoid truncation/drift)
  const targetNodes =
    params.targetNodeIds && params.targetNodeIds.length > 0
      ? params.baseMap.nodes.filter(
          (n) => params.targetNodeIds!.includes(n.id) && !n.visited && n.layer > 0
        )
      : params.baseMap.nodes
          .filter((n) => !n.visited && !n.aiCharted && n.layer > 0)
          .sort((a, b) => a.layer - b.layer || a.lane - b.lane)
          .slice(0, 6);

  if (targetNodes.length === 0) {
    return { ...params.baseMap, generating: false };
  }

  const slotLines = targetNodes.map((n) => {
    const slotKey = n.id.replace(/^node-/i, 'NODE_').replace(/[^a-z0-9_]/gi, '_').toUpperCase();
    return `${slotKey}: ${n.kind} | Room Name | Room Objective | Active Threat | 1-sentence description | Reward or clue`;
  });
  const firstSlot = targetNodes[0].id
    .replace(/^node-/i, 'NODE_')
    .replace(/[^a-z0-9_]/gi, '_')
    .toUpperCase();

  const geoConstraints = [
    geo?.regionAnchor ? `REGION ANCHOR (STRICT): ${geo.regionAnchor}` : '',
    geo?.allowedPlaceTypes && geo.allowedPlaceTypes.length > 0
      ? `ALLOWED PLACE TYPES: ${geo.allowedPlaceTypes.join(', ')}`
      : '',
    geo?.forbiddenMotifs && geo.forbiddenMotifs.length > 0
      ? `FORBIDDEN MOTIFS (NEVER GENERATE): ${geo.forbiddenMotifs.join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const visitedNeighbors = params.baseMap.nodes
    .filter((n) => n.visited || n.aiCharted)
    .slice(-6)
    .map((n) => `${n.title} (${n.kind})`)
    .join(', ');

  const system = `You are a grounded tabletop RPG location architect designing connected rooms strictly within the campaign's real geography.
${geoConstraints ? `${geoConstraints}\n` : ''}Output ONLY these ${targetNodes.length} plain-text lines (no intro, no markdown fences, no angle-bracket placeholders). Use pipe "|" separators:
${slotLines.join('\n')}`;

  const user = `Campaign: ${params.world.title} (${ruleset.genre}, magic ${
    ruleset.magicAllowed ? 'ON' : 'OFF'
  }, mode: ${params.baseMap.mapMode || 'expedition'})
Setting: ${params.world.setting}
Starting Location: ${params.world.location}
${visitedNeighbors ? `Already Explored Nearby Places (connect organically to these): ${visitedNeighbors}\n` : ''}Goal: ${params.baseMap.goalSummary}
Story Memory: ${params.world.memoryNotes}`;

  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const prompt = `${system}\n\n${user}\n\n${firstSlot}:`;

  const adjustedSettings: LlmSettings = {
    ...params.settings,
    maxLength: params.settings.provider === 'onnx' ? 260 : 420,
    temperature: 0.7,
  };

  const res = await generateGmResponse({
    prompt,
    messages,
    stopSequences: ['\n###', '\nUser:', '\nCampaign:'],
    settings: adjustedSettings,
    signal: params.signal,
    onStatus: () => {},
  });

  const startRx = new RegExp(`^\\s*${firstSlot}\\s*:`, 'i');
  const normalized = startRx.test(res.text) ? res.text : `${firstSlot}: ${res.text}`;
  return parseAiCampaignMapOutput(normalized, params.baseMap, res.model);
}

export function getActiveMapNode(map: CampaignMap | undefined): CampaignMapNode | null {
  if (!map || !Array.isArray(map.nodes) || map.nodes.length === 0) return null;
  return map.nodes.find((n) => n.id === map.activeNodeId) ?? map.nodes[0];
}

/**
 * Returns reachable next nodes ONLY when the active node is cleared (or is a `camp` node
 * where the party may depart whenever they are ready).
 */
export function getAvailableNextNodes(map: CampaignMap | undefined): CampaignMapNode[] {
  const active = getActiveMapNode(map);
  if (!map || !active) return [];
  if (!active.cleared && active.kind !== 'camp') return [];
  const nextSet = new Set(active.nextNodeIds);
  return map.nodes.filter((n) => nextSet.has(n.id));
}

export function syncSceneFromMapNode(
  node: CampaignMapNode,
  sceneNumber: number,
  prevThreat = 0
): SceneState {
  const phase = mapNodeKindToPhase(node.kind);
  const startThreat =
    node.kind === 'camp'
      ? 0
      : node.kind === 'loot'
        ? Math.min(1, prevThreat)
        : node.kind === 'boss'
          ? Math.max(2, Math.min(3, prevThreat))
          : Math.max(0, Math.min(2, prevThreat - 1));

  return {
    sceneNumber,
    objectiveLabel: node.objectiveLabel,
    objectiveProgress: node.cleared ? node.progressMax : 0,
    objectiveMax: node.progressMax,
    threatLabel: node.threatLabel,
    threatProgress: startThreat,
    threatMax: 6,
    entities: node.entities.map((e) => ({ ...e })),
    lastEvent: null,
    phase,
    phaseNote: node.summary,
    turnsInRoom: 0,
    pendingTransition: false,
  };
}

export function markActiveNodeCleared(map: CampaignMap): CampaignMap {
  const active = getActiveMapNode(map);
  if (!active) return map;
  const isBoss = active.kind === 'boss' || active.nextNodeIds.length === 0;
  return {
    ...map,
    completed: map.completed || isBoss,
    nodes: map.nodes.map((n) =>
      n.id === active.id
        ? {
            ...n,
            cleared: true,
            // Clearing a room uncovers its forward routes so "Path Unlocked" buttons are always clickable!
            ...(n.exits
              ? {
                  exits: n.exits.map((ex) =>
                    n.nextNodeIds.includes(ex.toNodeId) ? { ...ex, discovered: true } : ex
                  ),
                }
              : {}),
          }
        : n
    ),
  };
}

export function attachImageToActiveNode(
  map: CampaignMap | undefined,
  imageDataUrl: string
): CampaignMap | undefined {
  if (!map) return map;
  return {
    ...map,
    nodes: map.nodes.map((n) => (n.id === map.activeNodeId ? { ...n, imageDataUrl } : n)),
  };
}

/**
 * Host-authoritative room travel along the FTL campaign DAG.
 */
export function travelToCampaignNode(
  world: WorldConfig,
  targetNodeId: string
): { world: WorldConfig; enteredNode: CampaignMapNode } | null {
  const map = world.campaignMap;
  if (!map) return null;
  const current = getActiveMapNode(map);
  if (!current) return null;
  if (!current.cleared && current.kind !== 'camp') return null;
  if (!current.nextNodeIds.includes(targetNodeId)) return null;

  const target = map.nodes.find((n) => n.id === targetNodeId);
  if (!target) return null;

  const nextMap: CampaignMap = {
    ...map,
    activeNodeId: target.id,
    pathVotes: {},
    nodes: map.nodes.map((n) => {
      if (n.id === current.id) return { ...n, cleared: true };
      if (n.id === target.id) return { ...n, visited: true };
      return n;
    }),
  };

  const nextSceneNumber = (world.scene?.sceneNumber ?? 1) + 1;
  const nextScene = syncSceneFromMapNode(
    target,
    nextSceneNumber,
    world.scene?.threatProgress ?? 0
  );

  const nextWorld: WorldConfig = {
    ...world,
    location: target.title,
    sceneThreat: target.threatLabel,
    scene: nextScene,
    campaignMap: nextMap,
  };

  return { world: nextWorld, enteredNode: { ...target, visited: true } };
}

/**
 * Generates an escalated Sector N+1 FTL branching DAG after clearing the Boss node,
 * preserving character sheets, HP, gear, and persistent NPCs while raising the stakes.
 */
export function buildNextSectorMap(world: WorldConfig): {
  world: WorldConfig;
  sectorNumber: number;
} {
  const prevSector = world.campaignMap?.sectorNumber ?? 1;
  const nextSector = prevSector + 1;
  const base = buildProceduralCampaignMap({
    ...world,
    location: `Sector ${nextSector} Staging Point`,
    sceneThreat: `Escalated Sector ${nextSector} hostiles & hazards`,
  });

  const escalatedNodes = base.nodes.map((node) => {
    if (node.kind === 'monster' || node.kind === 'boss') {
      return {
        ...node,
        progressMax: Math.min(6, node.progressMax + Math.min(2, nextSector - 1)),
      };
    }
    return node;
  });

  const nextMap: CampaignMap = {
    ...base,
    sectorNumber: nextSector,
    goalSummary: `Sector ${nextSector}: ${base.goalSummary}`,
    pathVotes: {},
    completed: false,
    nodes: escalatedNodes,
  };

  const startNode = nextMap.nodes[0];
  const nextScene = syncSceneFromMapNode(
    startNode,
    (world.scene?.sceneNumber ?? 1) + 1,
    1
  );

  return {
    sectorNumber: nextSector,
    world: {
      ...world,
      location: startNode.title,
      sceneThreat: startNode.threatLabel,
      scene: nextScene,
      campaignMap: nextMap,
    },
  };
}

export interface CampaignStatsSummary {
  sectorNumber: number;
  roomsCleared: number;
  totalRounds: number;
  totalRolls: number;
  critsLanded: number;
  exactCalls: number;
  mvpName: string | null;
}

export function buildCampaignStatsSummary(
  entries: { kind: string; authorName?: string; roundNumber?: number; roll?: { band: string; callMatch?: string } }[],
  participants: Record<string, { name: string }>,
  world: WorldConfig | null
): CampaignStatsSummary {
  let totalRolls = 0;
  let critsLanded = 0;
  let exactCalls = 0;
  let maxRound = 1;
  const actorScores = new Map<string, number>();

  for (const e of entries) {
    if (typeof e.roundNumber === 'number' && e.roundNumber > maxRound) {
      maxRound = e.roundNumber;
    }
    if (e.roll) {
      totalRolls += 1;
      const name = e.authorName || 'Adventurer';
      const pts =
        e.roll.band === 'crit' ? 4 : e.roll.band === 'hit' ? 2 : e.roll.band === 'mixed' ? 1 : 0;
      actorScores.set(name, (actorScores.get(name) ?? 0) + pts);
      if (e.roll.band === 'crit') critsLanded += 1;
      if (e.roll.callMatch === 'exact') exactCalls += 1;
    }
  }

  let mvpName: string | null = null;
  let bestScore = -1;
  for (const [name, score] of actorScores.entries()) {
    if (score > bestScore) {
      bestScore = score;
      mvpName = name;
    }
  }
  if (!mvpName) {
    const first = Object.values(participants)[0];
    mvpName = first?.name ?? null;
  }

  const roomsCleared = (world?.campaignMap?.nodes ?? []).filter((n) => n.cleared).length;
  return {
    sectorNumber: world?.campaignMap?.sectorNumber ?? 1,
    roomsCleared,
    totalRounds: maxRound,
    totalRolls,
    critsLanded,
    exactCalls,
    mvpName,
  };
}
