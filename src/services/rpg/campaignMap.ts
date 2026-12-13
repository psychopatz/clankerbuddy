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

/**
 * Builds an instant, zero-dead-end 4-layer FTL/Isaac branching campaign DAG (8 rooms)
 * anchored to the campaign's real starting scene and end goal.
 */
export function buildProceduralCampaignMap(
  world: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat' | 'memoryNotes' | 'ruleset'>
): CampaignMap {
  const ruleset = resolveWorldRuleset(world);
  const core = toCoreGenreKey(ruleset.genre);
  const tpl = GENRE_TEMPLATES[core];
  const goalSummary = extractCampaignGoal(world);

  const startLoc = trimAtWordBoundary(world.location || 'Starting Area', 42) || 'Starting Area';
  const startThreat =
    trimAtWordBoundary(world.sceneThreat || 'Immediate danger closing in', 58) ||
    'Immediate danger closing in';

  const nodes: CampaignMapNode[] = [
    // Layer 0: Start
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
    // Layer 1: 2 branching rooms (Monster vs Loot)
    {
      id: 'node-1a',
      layer: 1,
      lane: 0,
      nextNodeIds: ['node-2a', 'node-2b'],
      kind: tpl.l1a.kind,
      title: tpl.l1a.title,
      summary: tpl.l1a.summary,
      objectiveLabel: tpl.l1a.objective,
      threatLabel: tpl.l1a.threat,
      entities: makeEntities('1a', tpl.l1a.objective, tpl.l1a.threat, tpl.l1a.lead),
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
      title: tpl.l1b.title,
      summary: tpl.l1b.summary,
      objectiveLabel: tpl.l1b.objective,
      threatLabel: tpl.l1b.threat,
      entities: makeEntities('1b', tpl.l1b.objective, tpl.l1b.threat, tpl.l1b.lead),
      progressMax: defaultProgressMaxForKind(tpl.l1b.kind),
      rewardHint: tpl.l1b.reward,
      visited: false,
      cleared: false,
    },
    // Layer 2: 3 branching rooms (Incident / Camp / Mystery) converging on Boss
    {
      id: 'node-2a',
      layer: 2,
      lane: 0,
      nextNodeIds: ['node-boss'],
      kind: tpl.l2a.kind,
      title: tpl.l2a.title,
      summary: tpl.l2a.summary,
      objectiveLabel: tpl.l2a.objective,
      threatLabel: tpl.l2a.threat,
      entities: makeEntities('2a', tpl.l2a.objective, tpl.l2a.threat, tpl.l2a.lead),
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
      title: tpl.l2b.title,
      summary: tpl.l2b.summary,
      objectiveLabel: tpl.l2b.objective,
      threatLabel: tpl.l2b.threat,
      entities: makeEntities('2b', tpl.l2b.objective, tpl.l2b.threat, tpl.l2b.lead),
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
      title: tpl.l2c.title,
      summary: tpl.l2c.summary,
      objectiveLabel: tpl.l2c.objective,
      threatLabel: tpl.l2c.threat,
      entities: makeEntities('2c', tpl.l2c.objective, tpl.l2c.threat, tpl.l2c.lead),
      progressMax: defaultProgressMaxForKind(tpl.l2c.kind),
      rewardHint: tpl.l2c.reward,
      visited: false,
      cleared: false,
    },
    // Layer 3: Final Boss / Goal Room
    {
      id: 'node-boss',
      layer: 3,
      lane: 1,
      nextNodeIds: [],
      kind: 'boss',
      title: tpl.boss.title,
      summary: tpl.boss.summary,
      objectiveLabel: goalSummary,
      threatLabel: tpl.boss.threat,
      entities: makeEntities('boss', goalSummary, tpl.boss.threat, tpl.boss.lead),
      progressMax: defaultProgressMaxForKind('boss'),
      rewardHint: tpl.boss.reward,
      visited: false,
      cleared: false,
    },
  ];

  return {
    source: 'procedural',
    goalSummary,
    activeNodeId: 'node-start',
    nodes,
    completed: false,
  };
}

/**
 * Parses compact AI-generated room blueprint lines into the campaign DAG while preserving
 * topology, Layer 0 start node, and any already-visited nodes/artwork.
 * Format per line:
 *   `NODE_1A: monster | Flooded Subway | Objective | Active threat | Summary | Reward`
 */
export function parseAiCampaignMapOutput(
  rawText: string,
  baseMap: CampaignMap,
  model: string
): CampaignMap {
  const slotMap: Record<string, string> = {
    NODE_1A: 'node-1a',
    NODE_1B: 'node-1b',
    NODE_2A: 'node-2a',
    NODE_2B: 'node-2b',
    NODE_2C: 'node-2c',
    NODE_BOSS: 'node-boss',
  };

  const cleaned = rawText
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const updates = new Map<string, Partial<CampaignMapNode>>();

  for (const rawLine of cleaned.split('\n')) {
    const line = rawLine.trim().replace(/^[-*•]\s*/, '');
    const m = /^(?:\*{0,2})(NODE_(?:1A|1B|2A|2B|2C|BOSS))(?:\*{0,2})\s*:\s*(.+)$/i.exec(line);
    if (!m) continue;
    const slotKey = m[1].toUpperCase();
    const targetId = slotMap[slotKey];
    if (!targetId) continue;

    const parts = m[2].split('|').map((p) => p.trim());
    if (parts.length < 4) continue;

    const rawKind = parts[0].toLowerCase().replace(/[^a-z]/g, '') as MapNodeKind;
    const kind: MapNodeKind =
      targetId === 'node-boss'
        ? 'boss'
        : VALID_KINDS.has(rawKind) && rawKind !== 'start' && rawKind !== 'boss'
          ? rawKind
          : baseMap.nodes.find((n) => n.id === targetId)?.kind ?? 'incident';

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
      progressMax: defaultProgressMaxForKind(kind),
      entities: makeEntities(targetId, objectiveLabel || title, threatLabel || 'Hazard', title),
      ...(rewardHint ? { rewardHint } : {}),
    });
  }

  if (updates.size === 0) {
    return { ...baseMap, generating: false };
  }

  const nodes = baseMap.nodes.map((node) => {
    // Never overwrite already-visited nodes (keeps active room & its artwork intact!)
    if (node.visited || node.layer === 0) return node;
    const patch = updates.get(node.id);
    if (!patch) return node;
    return { ...node, ...patch };
  });

  return {
    ...baseMap,
    source: 'ai',
    model,
    generating: false,
    nodes,
  };
}

/**
 * Generates bespoke, lore-accurate FTL/Isaac room blueprints for Layers 1..3 in one compact LLM call.
 */
export async function generateCampaignMapWithAi(params: {
  world: WorldConfig;
  baseMap: CampaignMap;
  settings: LlmSettings;
  signal?: AbortSignal;
}): Promise<CampaignMap> {
  const ruleset = resolveWorldRuleset(params.world);

  const system = `You are a tabletop RPG dungeon/sector map architect designing a branching FTL-style route from the opening location to the final goal.
Output ONLY these 6 plain-text lines (no intro, no markdown code fences, no angle-bracket placeholders). Use pipe "|" separators:
NODE_1A: monster | Room Name | Room Objective | Active Threat | 1-sentence room description | Reward item
NODE_1B: loot | Room Name | Room Objective | Active Threat | 1-sentence room description | Reward item
NODE_2A: incident | Room Name | Room Objective | Active Threat | 1-sentence room description | Reward item
NODE_2B: camp | Safe Refuge Name | Regroup & tend wounds | Distant threat | 1-sentence safe refuge description | Recovery bonus
NODE_2C: mystery | Room Name | Room Objective | Active Threat | 1-sentence room description | Clue or tool
NODE_BOSS: boss | Final Location Name | Final Objective | Climactic Boss/Hazard | 1-sentence climactic room description | Campaign Victory`;

  const user = `Campaign: ${params.world.title} (${ruleset.genre}, magic ${
    ruleset.magicAllowed ? 'ON' : 'OFF'
  })
Setting: ${params.world.setting}
Starting Location: ${params.world.location}
Final Goal: ${params.baseMap.goalSummary}
Story Memory: ${params.world.memoryNotes}`;

  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const prompt = `${system}\n\n${user}\n\nNODE_1A:`;

  const adjustedSettings: LlmSettings = {
    ...params.settings,
    maxLength: params.settings.provider === 'onnx' ? 240 : 380,
    temperature: 0.72,
  };

  const res = await generateGmResponse({
    prompt,
    messages,
    stopSequences: ['\n###', '\nUser:', '\nCampaign:'],
    settings: adjustedSettings,
    signal: params.signal,
    onStatus: () => {},
  });

  const normalized = /^\s*NODE_1A\s*:/i.test(res.text) ? res.text : `NODE_1A: ${res.text}`;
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
    nodes: map.nodes.map((n) => (n.id === active.id ? { ...n, cleared: true } : n)),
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
