import type {
  CampaignMap,
  CampaignMapNode,
  CampaignNpc,
  CharacterProfile,
  DaylightPhase,
  DiceRoll,
  GearItem,
  RoomCorpse,
  RoomEnemy,
  RoomExit,
  RoomFeature,
  RoomLootSpot,
  RoomShelterKind,
  ScavengeLootTag,
  WorldConfig,
  WorldSchema,
} from '../../types/rpg';
import { diceIdForCount, rollDiceWithCall } from '../rpg/mechanics';
import { resolveWorldRuleset, toCoreGenreKey } from '../rpg/ruleset';
import {
  computeBodyImpairment,
  ensureBodyState,
  inflictWound,
  selectContextualBodyPart,
} from './body';
import { damageClothingOnPart, getPartClothingProtection } from './equipment';
import { resolveSkillCheck, skillCheckToRollResult } from './skillCheck';
import { awardSkillXp, ensureCharacterSkills } from './skills';
import { DEFAULT_WORLD_ODDS, resolveAfflictionDisplayName } from './worldSchema';

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).slice(-4)}-${Math.floor(Math.random() * 9999).toString(36)}`;
}

/**
 * Computes Fog-of-War visibility for the World Map:
 * Only explored (`visited` / `scouted`) nodes and discovered adjacent exits are revealed.
 */
export function getVisibleMapNodeIds(map: CampaignMap): Set<string> {
  const visible = new Set<string>();
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const active = map.nodes.find((n) => n.id === map.activeNodeId) ?? map.nodes[0];
  for (const node of map.nodes) {
    if (node.visited || node.scouted) {
      visible.add(node.id);
      for (const ex of node.exits ?? []) {
        if (ex.discovered) {
          visible.add(ex.toNodeId);
        }
      }
    }
  }
  if (active) {
    visible.add(active.id);
    for (const nextId of active.nextNodeIds) {
      const target = byId.get(nextId);
      const ex = (active.exits ?? []).find((e) => e.toNodeId === nextId);
      if (target?.visited || target?.scouted || ex?.discovered) {
        visible.add(nextId);
      }
    }
  }
  return visible;
}

export function inferNodeShelter(node: CampaignMapNode): RoomShelterKind {
  if (node.shelter) return node.shelter;
  const titleLow = node.title.toLowerCase();
  const hay = `${node.title} ${node.summary}`.toLowerCase();
  if (
    /\b(cave|cavern|grotto|mine|mineshaft|tunnel|sewer|catacomb|crypt|dungeon|cellar|subway|bunker|vault)\b/.test(
      hay
    )
  ) {
    return 'underground_cave';
  }
  if (
    node.kind === 'camp' ||
    /\b(campfire|campsite|encampment|tent|lean-to|bivouac|bonfire|camp clearing)\b/.test(hay)
  ) {
    return 'camp_shelter';
  }
  // Nature/outdoor titles (Grove, Forest, Park, Alley, Street, Road, etc.) ALWAYS classify as outdoor
  // even if their summary mentions "tree canopy" or "overhang".
  if (
    /\b(grove|forest|woods|clearing|meadow|park|marsh|swamp|shore|beach|cliff|trail|field|river|stream|creek|ridge|valley|courtyard|plaza|yard|street|alley|road|highway|bridge|convoy|helipad|roof)\b/.test(
      titleLow
    )
  ) {
    return 'outdoor';
  }
  if (
    /\b(underpass|canopy|awning|porch|overhang|loading bay|bus shelter|gas station|pavilion|arcade|portico|dock shed|gazebo|carport)\b/.test(
      hay
    )
  ) {
    return 'covered_open';
  }
  if (typeof node.indoor === 'boolean' && !node.indoor) {
    return 'outdoor';
  }
  if (
    /\b(roof|helipad|bridge|courtyard|street|alley|convoy|road|crossing|cliff|deck|plaza|yard|highway|clearing|woods|forest|grove|meadow|shore|beach|dock|trail)\b/.test(
      hay
    )
  ) {
    return 'outdoor';
  }
  return 'indoor_sealed';
}

/**
 * Single Canonical Shelter Resolver used across simulation (`simTick` / `physiology`),
 * UI (`WorldTab` / `ShelterPerceptionBadge` / `WorldStageCanvas`), and LLM prompts!
 * Guarantees that walking on the Overworld ALWAYS exposes the player to outdoor rain, wind & temperature.
 */
export function resolvePlayerEffectiveShelter(
  world: Pick<WorldConfig, 'campaignMap' | 'schema'> | null | undefined,
  player: Pick<CharacterProfile, 'currentNodeId' | 'spatialPos'> | null | undefined,
  fallbackNode?: CampaignMapNode | null
): {
  shelter: RoomShelterKind;
  isOverworld: boolean;
  roofIntact: boolean;
  heatSource: boolean;
  windowsBroken: boolean;
} {
  const defaultOutdoorStart =
    !player?.spatialPos && world?.schema?.geography?.startingShelter === 'outdoor';
  if (player?.spatialPos?.mode === 'overworld' || defaultOutdoorStart) {
    return {
      shelter: 'outdoor',
      isOverworld: true,
      roofIntact: false,
      heatSource: false,
      windowsBroken: false,
    };
  }
  const node = fallbackNode ?? getPlayerNode(world?.campaignMap, player ?? undefined);
  if (!node) {
    return {
      shelter: 'outdoor',
      isOverworld: false,
      roofIntact: false,
      heatSource: false,
      windowsBroken: false,
    };
  }
  const shelter = inferNodeShelter(node);
  return {
    shelter,
    isOverworld: false,
    roofIntact: node.roofIntact !== false && shelter !== 'outdoor',
    heatSource: Boolean(node.heatSource || shelter === 'camp_shelter'),
    windowsBroken: Boolean(node.windowsBroken),
  };
}

const PASSAGE_LEADS: Record<'survival' | 'fantasy' | 'scifi' | 'horror', string[]> = {
  survival: [
    'Rusted Service Door',
    'Wet Alleyway Ahead',
    'Dim Side Stairwell',
    'Chain-Link Side Gate',
    'Maintenance Corridor',
    'Cracked Concrete Passage',
  ],
  fantasy: [
    'Cracked Stone Archway',
    'Torchlit Side Passage',
    'Moss-Slick Stairwell',
    'Iron-Bound Cloister Door',
    'Narrow Vault Corridor',
    'Shadowed Under-Arch',
  ],
  scifi: [
    'Pressurized Bulkhead Hatch',
    'Dim Maintenance Conduit',
    'Flickering Service Corridor',
    'Side Access Airlock',
    'Sub-Deck Catwalk',
    'Unmarked Lift Shaft',
  ],
  horror: [
    'Creaking Timber Door',
    'Fog-Drifted Hallway',
    'Narrow Cellar Steps',
    'Barred Side Passage',
    'Drafty Back Stairwell',
    'Shutter-Lit Corridor',
  ],
};

function truncateAtWord(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace >= Math.floor(maxLen * 0.5) ? sliced.slice(0, lastSpace) : sliced).trim();
}

export function buildPassageLeadLabel(
  coreGenre: 'survival' | 'fantasy' | 'scifi' | 'horror',
  nodeId: string,
  idx: number,
  usedLabels?: Set<string>
): string {
  const pool = PASSAGE_LEADS[coreGenre] ?? PASSAGE_LEADS.survival;
  let hash = 17;
  for (let i = 0; i < nodeId.length; i += 1) {
    hash = (hash * 31 + nodeId.charCodeAt(i)) >>> 0;
  }
  const baseIdx = (hash + idx) % pool.length;
  if (usedLabels) {
    for (let offset = 0; offset < pool.length; offset += 1) {
      const candidate = pool[(baseIdx + offset) % pool.length];
      if (!usedLabels.has(candidate)) {
        usedLabels.add(candidate);
        return candidate;
      }
    }
  }
  return pool[baseIdx];
}

/**
 * Single source of truth for Fog-of-War display on Map, Composer, and Prompt:
 * Unvisited & unscouted rooms NEVER expose their real title, kind, summary, or threat!
 */
export function getFogSafeNodeDisplay(
  node: CampaignMapNode,
  exit?: Pick<RoomExit, 'passageLabel' | 'label'> | null
): {
  revealed: boolean;
  title: string;
  subtitle: string;
  badgeLabel: string;
} {
  const revealed = Boolean(node.visited || node.scouted);
  if (revealed) {
    return {
      revealed: true,
      title: node.title,
      subtitle: node.threatLabel,
      badgeLabel: node.kind === 'boss' ? 'Final Goal' : node.kind,
    };
  }
  const lead =
    exit?.passageLabel?.trim() ||
    (exit?.label && !/^route to /i.test(exit.label) ? exit.label : '') ||
    'Unexplored Passage';
  return {
    revealed: false,
    title: lead,
    subtitle: 'Unexplored — step inside or Scout (4 Dice) to reveal',
    badgeLabel: 'Unexplored',
  };
}

/**
 * Records a concise settled physical continuity fact on a room (deduped, capped at 4).
 */
export function appendRoomFact(
  map: CampaignMap,
  nodeId: string,
  rawFact: string
): CampaignMap {
  const clean = rawFact.replace(/\s+/g, ' ').trim().slice(0, 84);
  if (clean.length < 4) return map;
  const lower = clean.toLowerCase();
  return {
    ...map,
    nodes: map.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      const existing = n.roomFacts ?? [];
      if (existing.some((f) => f.toLowerCase() === lower)) return n;
      return {
        ...n,
        roomFacts: [...existing, clean].slice(-4),
      };
    }),
  };
}

function inferNodeLootTags(node: CampaignMapNode): ScavengeLootTag[] {
  if (node.scavengeLootTags && node.scavengeLootTags.length > 0) return node.scavengeLootTags;
  const hay = `${node.title} ${node.summary}`.toLowerCase();
  const tags = new Set<ScavengeLootTag>(['materials', 'food']);
  if (/\b(pharmacy|med|clinic|triage|hospital|apothecary|study)\b/.test(hay)) {
    tags.add('medical');
    tags.add('water');
  }
  if (/\b(camp|shelter|boiler|parlor|shrine|closet|home|locker)\b/.test(hay)) {
    tags.add('clothing');
    tags.add('food');
    tags.add('water');
  }
  if (/\b(garage|checkpoint|van|relay|server|workshop|vault|concourse|cellar)\b/.test(hay)) {
    tags.add('tools');
    tags.add('light');
    tags.add('materials');
  }
  if (node.kind === 'loot') {
    tags.add('medical');
    tags.add('clothing');
    tags.add('tools');
  }
  return Array.from(tags);
}

/**
 * Deterministically enriches a CampaignMap into a grounded, backtrackable World Graph:
 * - Inspection-gated forward exits (`discovered: false` until players search/inspect)
 * - Deterministic cross-room planted Key & Lock puzzle (zero LLM hallucination, always solvable)
 * - Hidden regenerating `scavengeResource` pool per room
 * - Darkness, indoor shelter, heat source, noise level, room enemies & corpse storage
 */
/**
 * Determines whether a room's loot spots renew over simulated time (e.g., Forest, River, Farm)
 * or stay finitely picked clean once searched (indoor houses, offices, basements, pharmacies).
 */
export function inferNodeRenewable(
  node: Pick<CampaignMapNode, 'title' | 'summary' | 'renewable'>,
  schema?: WorldSchema
): boolean {
  if (typeof node.renewable === 'boolean') return node.renewable;
  const hay = `${node.title} ${node.summary || ''}`.toLowerCase();
  for (const pt of schema?.geography?.renewablePlaceTypes ?? []) {
    const clean = pt.trim().toLowerCase();
    if (clean.length >= 3 && hay.includes(clean)) return true;
  }
  return /\b(forest|woods|woodland|river|riverbank|lake|creek|stream|park|farm|orchard|garden|wilderness|swamp|marsh|coast|shore|meadow|grove|jungle)\b/.test(
    hay
  );
}

/**
 * Deterministically builds 3–4 grounded searchable container spots for a room
 * based on its place type so scavenging & GM narration always agree on WHERE items were found.
 */
export function generateRoomSpotsForNode(
  node: Pick<CampaignMapNode, 'id' | 'title' | 'kind'>,
  schema?: WorldSchema
): RoomLootSpot[] {
  const hay = `${node.title} ${node.kind}`.toLowerCase();
  let specs: Array<{ name: string; category: RoomLootSpot['category'] }>;

  if (/\b(pharmacy|clinic|hospital|ward|triage|apothecary|med)\b/.test(hay)) {
    specs = [
      { name: 'Pharmacy Shelving', category: 'medical' },
      { name: 'Locked Med Cabinet', category: 'medical' },
      { name: 'Triage Supply Cart', category: 'materials' },
      { name: 'Staff Breakroom', category: 'food' },
    ];
  } else if (/\b(house|apartment|home|suburban|bedroom|kitchen|cabin|cottage|flat)\b/.test(hay)) {
    specs = [
      { name: 'Kitchen Cabinets', category: 'food' },
      { name: 'Bathroom Medicine Chest', category: 'medical' },
      { name: 'Hallway Linen Closet', category: 'materials' },
      { name: 'Utility Drawer', category: 'tools' },
    ];
  } else if (/\b(garage|warehouse|dock|workshop|shed|factory|depot|hangar)\b/.test(hay)) {
    specs = [
      { name: 'Metal Workbench', category: 'tools' },
      { name: 'Rolling Tool Chest', category: 'tools' },
      { name: 'Stacked Supply Crates', category: 'materials' },
      { name: 'Storage Locker', category: 'gear' },
    ];
  } else if (/\b(basement|closet|cellar|vault|bunker|corridor|stairwell|tunnel|sewer)\b/.test(hay)) {
    specs = [
      { name: 'Metal Shelving', category: 'materials' },
      { name: 'Dusty Footlocker', category: 'gear' },
      { name: 'Utility Fuse Box', category: 'tools' },
    ];
  } else if (/\b(police|station|office|civic|school|library|store|shop|pawn|market|gas)\b/.test(hay)) {
    specs = [
      { name: 'Back Counter & Register', category: 'gear' },
      { name: 'Storage Shelves', category: 'food' },
      { name: 'Staff First-Aid Box', category: 'medical' },
      { name: 'Supply Closet', category: 'tools' },
    ];
  } else if (/\b(grove|forest|woods|woodland|clearing|park|meadow|orchard|garden|jungle|swamp)\b/.test(hay)) {
    specs = [
      { name: 'Wild Herb Patch', category: 'medical' },
      { name: 'Berry Thicket', category: 'food' },
      { name: 'Fallen Hollow Log', category: 'materials' },
      { name: 'Mossy Stump', category: 'tools' },
    ];
  } else if (/\b(grotto|cave|cavern|pit|crypt|catacomb|ruin|ruins|mine|chasm)\b/.test(hay)) {
    specs = [
      { name: 'Bone Pile', category: 'gear' },
      { name: 'Stone Alcove', category: 'materials' },
      { name: 'Rotted Explorer Pack', category: 'food' },
      { name: 'Cracked Relic Urn', category: 'tools' },
    ];
  } else {
    specs = [
      { name: 'Abandoned Pack', category: 'gear' },
      { name: 'Rummaged Crates', category: 'materials' },
      { name: 'Sheltered Alcove', category: 'food' },
      { name: 'Salvage Pile', category: 'tools' },
    ];
  }

  const hashStr = (s: string): number => {
    let h = 2166136261;
    for (let idx = 0; idx < s.length; idx += 1) {
      h ^= s.charCodeAt(idx);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  return specs.map((sp, i) => {
    const id = `spot-${node.id}-${i}`;
    const seed = hashStr(`${id}:${node.title}:${sp.name}`);
    const hasLoot = (seed % 100) < 78;
    let plannedLoot: GearItem[] = [];
    if (hasLoot) {
      const customPool = schema?.customItems ?? [];
      if (customPool.length > 0 && (seed >>> 8) % 10 < 7) {
        const picked = customPool[(seed >>> 12) % customPool.length];
        plannedLoot = [
          {
            ...picked,
            id: `plan-${id}`,
            equipped: false,
            tags: [...(picked.tags ?? [])],
            ...(picked.meterDeltas ? { meterDeltas: { ...picked.meterDeltas } } : {}),
            ...(picked.nutrition ? { nutrition: { ...picked.nutrition } } : {}),
            ...(picked.clothing ? { clothing: { ...picked.clothing, covers: [...picked.clothing.covers] } } : {}),
          },
        ];
      } else {
        const tableKey =
          sp.category === 'tools' || sp.category === 'gear' ? 'materials' : sp.category;
        const builders = SCAVENGE_LOOT_TABLE[tableKey] ?? SCAVENGE_LOOT_TABLE.food;
        const built = builders[(seed >>> 12) % builders.length]();
        plannedLoot = [{ ...built, id: `plan-${id}` }];
      }
    }
    return {
      id,
      name: sp.name,
      category: sp.category,
      searched: false,
      plannedLoot,
    };
  });
}

export function ensureWorldGraph(
  map: CampaignMap,
  world?: Pick<WorldConfig, 'title' | 'setting' | 'location' | 'sceneThreat' | 'ruleset' | 'schema'>
): CampaignMap {
  if (!map || !Array.isArray(map.nodes) || map.nodes.length === 0) return map;

  const alreadyEnriched = map.nodes.every(
    (n) =>
      Array.isArray(n.exits) &&
      Array.isArray(n.features) &&
      typeof n.scavengeResource === 'number' &&
      Boolean(n.shelter) &&
      n.exits.every((ex) => Boolean(ex.passageLabel) || ex.toNodeId === n.id)
  );
  if (alreadyEnriched) return map;

  const sectorNum = map.sectorNumber ?? 1;
  const coreGenre = world ? toCoreGenreKey(resolveWorldRuleset(world).genre) : 'survival';
  const byId = new Map(map.nodes.map((n) => [n.id, n]));

  // Build reverse parent edges so players can ALWAYS backtrack to visited rooms
  const parentsMap = new Map<string, string[]>();
  for (const n of map.nodes) {
    for (const nextId of n.nextNodeIds) {
      const list = parentsMap.get(nextId) ?? [];
      if (!list.includes(n.id)) list.push(n.id);
      parentsMap.set(nextId, list);
    }
  }

  // Deterministic cross-room key/lock chain:
  // Plant the sector's key inside an inspectable feature in `node-start` (or `node-1b`),
  // and lock the entrance into `node-boss` with that exact keyId!
  const masterKeyId = `key-sector-${sectorNum}-master`;
  const masterKeyName =
    coreGenre === 'scifi'
      ? `Sector ${sectorNum} Override Keycard`
      : coreGenre === 'fantasy'
        ? `Sanctum Iron Key`
        : coreGenre === 'horror'
          ? `Brass Lantern Key`
          : `Master Access Key`;

  const keyCarrierNode =
    byId.get('node-1b') ??
    map.nodes.find((n) => n.layer === 1 && n.kind === 'loot') ??
    map.nodes.find((n) => n.layer === 1) ??
    map.nodes[0];
  const isSandbox = map.mapMode === 'sandbox';
  const lockedTargetNode = isSandbox
    ? map.nodes.find((n) => n.layer >= 2 && n.kind === 'loot') ?? null
    : map.nodes.find((n) => n.kind === 'boss') ?? map.nodes[map.nodes.length - 1];

  const enrichedNodes: CampaignMapNode[] = map.nodes.map((node) => {
    const shelter = inferNodeShelter(node);
    const indoor = shelter !== 'outdoor';
    const roofIntact = node.roofIntact ?? shelter !== 'outdoor';
    const heatSource = node.heatSource ?? node.kind === 'camp';
    const lightLevel: 'bright' | 'dim' | 'dark' =
      node.lightLevel ??
      (node.kind === 'camp'
        ? 'dim'
        : node.kind === 'monster' || node.kind === 'mystery' || node.layer >= 2
          ? 'dark'
          : 'dim');

    const scavengeMax =
      node.scavengeMax ??
      (node.kind === 'loot' ? 90 : node.kind === 'camp' ? 50 : node.kind === 'boss' ? 40 : 65);
    const scavengeResource = node.scavengeResource ?? scavengeMax;

    // Build forward exits (start undiscovered except camp/backtrack — forces Inspect loop!)
    const usedPassageLabels = new Set<string>();
    const forwardExits: RoomExit[] = node.nextNodeIds.map((toId, idx) => {
      const target = byId.get(toId);
      const isLockedDoor = Boolean(lockedTargetNode && toId === lockedTargetNode.id);
      const existingExit = node.exits?.find((e) => e.toNodeId === toId);
      if (existingExit) {
        const resolvedPassage =
          existingExit.passageLabel && !usedPassageLabels.has(existingExit.passageLabel)
            ? (usedPassageLabels.add(existingExit.passageLabel), existingExit.passageLabel)
            : buildPassageLeadLabel(coreGenre, `${node.id}->${toId}`, idx, usedPassageLabels);
        return {
          ...existingExit,
          passageLabel: resolvedPassage,
        };
      }
      const passageLabel = buildPassageLeadLabel(coreGenre, `${node.id}->${toId}`, idx, usedPassageLabels);

      return {
        toNodeId: toId,
        label: target && (target.visited || target.scouted) ? `Route to ${target.title}` : passageLabel,
        passageLabel,
        // First exit from a Camp is obvious; all other forward routes must be discovered by inspecting!
        discovered: node.kind === 'camp' || Boolean(target?.visited),
        locked: isLockedDoor,
        ...(isLockedDoor
          ? {
              lockType: 'key' as const,
              requiredKeyId: masterKeyId,
              requiredKeyName: masterKeyName,
              puzzleHint: `Sealed entrance — requires ${masterKeyName} or a tough tool bypass.`,
              unlocked: false,
            }
          : {}),
      };
    });

    // Build backtrack exits to parent nodes
    const backtrackExits: RoomExit[] = (parentsMap.get(node.id) ?? [])
      .filter((pid) => !forwardExits.some((e) => e.toNodeId === pid))
      .map((pid) => {
        const parent = byId.get(pid);
        return {
          toNodeId: pid,
          label: parent ? `Back to ${parent.title}` : 'Previous Area',
          passageLabel: parent ? `Back to ${parent.title}` : 'Previous Area',
          discovered: Boolean(parent?.visited),
          locked: false,
          unlocked: true,
        };
      });

    // Build 2-3 inspectable physical features per room
    const existingFeatures = node.features;
    const features: RoomFeature[] =
      existingFeatures && existingFeatures.length > 0
        ? existingFeatures
        : (() => {
            const list: RoomFeature[] = [];
            const firstForward = forwardExits[0];
            const secondForward = forwardExits[1];

            if (firstForward) {
              list.push({
                id: `feat-${node.id}-route1`,
                name: node.entities[2]?.name || 'A Partially Blocked Passage',
                kind: 'door',
                inspected: firstForward.discovered,
                revealsExitTo: firstForward.toNodeId,
                clueText: firstForward.locked
                  ? firstForward.puzzleHint
                  : `Leads toward ${firstForward.passageLabel || 'an unexplored passage'}.`,
              });
            }

            if (secondForward) {
              list.push({
                id: `feat-${node.id}-route2`,
                name: 'A Semi-Open Maintenance Hatch',
                kind: 'door',
                inspected: secondForward.discovered,
                revealsExitTo: secondForward.toNodeId,
                clueText: `Opens onto ${secondForward.passageLabel || 'a narrow side passage'}.`,
              });
            }

            const isKeyHolder = Boolean(lockedTargetNode && node.id === keyCarrierNode.id);
            const rawEntName = node.entities[0]?.name?.trim() || '';
            const isValidPhysicalFeature =
              rawEntName.length >= 3 &&
              rawEntName.toLowerCase() !== node.title.trim().toLowerCase() &&
              !/\b(is an|is a|are the|tend wounds|or reroute)\b/i.test(rawEntName) &&
              !/^(break through|escape|survive|find|secure|reach|defeat|clear|conquer|claim|explore|investigate|decode|override|hijack|extract|recharge|disable|salvage|locate|stabilize|unlock|hack|catch your breath|hold out|negotiate|parley|reroute|barter|persuade|immediate stakes|day \d+)/i.test(
                rawEntName
              );
            list.push({
              id: `feat-${node.id}-cache`,
              name: isKeyHolder
                ? coreGenre === 'scifi'
                  ? 'Supervisor Terminal & Locker'
                  : 'Locked Desk & Storage Cabinet'
                : isValidPhysicalFeature
                  ? rawEntName
                  : 'Cluttered Workbench & Debris',
              kind: isKeyHolder ? 'container' : 'clue',
              inspected: false,
              ...(isKeyHolder
                ? {
                    containsKeyId: masterKeyId,
                    containsKeyName: masterKeyName,
                    clueText: `Inside the compartment sits the ${masterKeyName} tagged for ${lockedTargetNode?.title || 'the sealed entrance'}.`,
                  }
                : {
                    clueText: `Examining ${node.title} clarifies local hazards: ${node.threatLabel}.`,
                  }),
            });

            return list;
          })();

    // Seed grounded room enemies on monster/boss/incident rooms (prefer WorldSchema bestiary!)
    const schemaInhabitants = world?.schema?.inhabitants ?? [];
    const schemaBosses = schemaInhabitants.filter((i) => i.faction === 'boss');
    const schemaEnemies = schemaInhabitants.filter((i) => i.faction === 'enemy');
    const enemyPool =
      node.kind === 'boss'
        ? schemaBosses.length > 0
          ? schemaBosses
          : schemaEnemies
        : schemaEnemies.length > 0
          ? schemaEnemies
          : schemaBosses;

    const enemies: RoomEnemy[] =
      node.enemies ??
      (node.kind === 'monster' || node.kind === 'boss'
        ? (() => {
            const template =
              enemyPool.length > 0
                ? enemyPool[(sectorNum + node.layer + node.id.length) % enemyPool.length]
                : null;
            const defaultVitality =
              node.kind === 'boss' ? 4 + sectorNum : 2 + Math.min(2, sectorNum);
            const vitality = template?.vitality
              ? Math.max(1, template.vitality + Math.max(0, sectorNum - 1))
              : defaultVitality;
            const threatLevel: 1 | 2 | 3 =
              template?.threatLevel ?? (node.kind === 'boss' ? 3 : 2);
            return [
              {
                id: `enemy-${node.id}`,
                inhabitantId: template?.id,
                name:
                  template?.name ||
                  truncateAtWord(node.threatLabel.split(/[;,.]/)[0], 44) ||
                  'Hostile Threat',
                icon: template?.icon,
                spriteDataUrl: template?.spriteDataUrl,
                signatureMoves: template?.signatureMoves,
                attackEffects: template?.attackEffects,
                threatLevel,
                vitality,
                maxVitality: vitality,
                defeated: node.cleared,
              },
            ];
          })()
        : []);

    const spots: RoomLootSpot[] =
      node.spots && node.spots.length > 0 ? node.spots : generateRoomSpotsForNode(node, world?.schema);
    const renewable = inferNodeRenewable(node, world?.schema);

    return {
      ...node,
      indoor,
      shelter,
      roofIntact,
      windowsBroken: node.windowsBroken ?? false,
      spots,
      renewable,
      renewHours: node.renewHours ?? 24,
      roomFacts: node.roomFacts ?? [],
      heatSource,
      lightLevel,
      noiseLevel: node.noiseLevel ?? 0,
      scavengeResource,
      scavengeMax,
      scavengeLootTags: inferNodeLootTags(node),
      exits: [...forwardExits, ...backtrackExits],
      features,
      corpses: node.corpses ?? [],
      enemies,
      floorItems: node.floorItems ?? [],
    };
  });

  return {
    ...map,
    nodes: enrichedNodes,
  };
}

export function getPlayerNodeId(
  map: CampaignMap | undefined,
  profile?: Pick<CharacterProfile, 'currentNodeId'> | null
): string {
  if (profile?.currentNodeId && map?.nodes.some((n) => n.id === profile.currentNodeId)) {
    return profile.currentNodeId;
  }
  return map?.activeNodeId || map?.nodes[0]?.id || 'node-start';
}

export function getPlayerNode(
  map: CampaignMap | undefined,
  profile?: Pick<CharacterProfile, 'currentNodeId'> | null
): CampaignMapNode | null {
  if (!map || !map.nodes.length) return null;
  const id = getPlayerNodeId(map, profile);
  return map.nodes.find((n) => n.id === id) ?? map.nodes[0];
}

export function hasActiveLightInRoom(
  participants: Record<string, CharacterProfile>,
  node: CampaignMapNode | null,
  daylight: DaylightPhase,
  options?: {
    moonlightFactor?: number;
    darknessMode?: 'forgiving' | 'standard' | 'hardcore';
  }
): { isDark: boolean; hasLight: boolean; moonlightLit: boolean; visionRadiusTiles: number } {
  const mode = options?.darknessMode ?? 'standard';
  if (!node) return { isDark: false, hasLight: true, moonlightLit: false, visionRadiusTiles: 6 };
  // Built safehouse power/lighting facilities (Generator, Solar Array, Hearth, Lamp, Reactor) light the building!
  const hasFacilityLight = (node.base?.facilities ?? []).some(
    (f) =>
      f.level > 0 &&
      /(generator|solar|power|light|lamp|hearth|fireplace|reactor|lantern|torch|floodlight)/i.test(
        f.facilityId
      )
  );
  if (node.lightSource === 'lit' || hasFacilityLight) {
    return { isDark: false, hasLight: true, moonlightLit: false, visionRadiusTiles: 6 };
  }

  const shelter = inferNodeShelter(node);
  const isOutdoor = shelter === 'outdoor';
  const explicitlyNoLight = node.lightSource === 'none';
  const naturallyDark =
    explicitlyNoLight ||
    node.lightLevel === 'dark' ||
    (isOutdoor && daylight === 'night') ||
    (!isOutdoor && daylight === 'night' && node.lightSource === 'unlit');

  if (!naturallyDark) {
    return { isDark: false, hasLight: true, moonlightLit: false, visionRadiusTiles: 6 };
  }

  const hasLight = Object.values(participants).some((p) => {
    if (p.body?.deceased) return false;
    if ((p.currentNodeId || 'node-start') !== node.id) return false;
    return p.gear.some(
      (g) => g.kind === 'light' && g.equipped && (g.lightMinutes === undefined || g.lightMinutes > 0)
    );
  });

  const moonlight = options?.moonlightFactor ?? 0.35;
  const moonlightLit = isOutdoor && daylight === 'night' && !explicitlyNoLight && moonlight >= 0.6;

  const visionRadiusTiles =
    mode === 'forgiving'
      ? hasLight
        ? 6.0
        : 4.4
      : mode === 'hardcore'
        ? hasLight
          ? 4.2
          : moonlightLit
            ? 2.4
            : 1.35
        : hasLight
          ? 4.8
          : moonlightLit
            ? 4.0
            : 2.5;

  return {
    isDark: mode === 'forgiving' && moonlightLit ? false : true,
    hasLight,
    moonlightLit,
    visionRadiusTiles,
  };
}

/**
 * Co-op room teamwork bonus: 2+ standing players OR a player + living follower in the same room
 * gain +1 Flanking/Teamwork on combat, breaching, and risky encounters.
 */
export function computeCoopRoomBonus(
  participants: Record<string, CharacterProfile>,
  nodeId: string,
  npcs?: CampaignNpc[]
): { standingCount: number; allyNames: string[]; bonus: number } {
  const standing = Object.values(participants).filter(
    (p) =>
      !p.body?.deceased &&
      !p.body?.incapacitated &&
      (p.currentNodeId || 'node-start') === nodeId
  );
  const followersHere = (npcs ?? []).filter(
    (n) =>
      n.alive &&
      Boolean(n.followingAccountId) &&
      (n.currentNodeId || n.homeNodeId) === nodeId
  );
  const totalCount = standing.length + followersHere.length;
  return {
    standingCount: totalCount,
    allyNames: [...standing.map((p) => p.name), ...followersHere.map((f) => `${f.name} (Follower)`)],
    bonus: totalCount >= 2 ? 1 : 0,
  };
}

/**
 * Returns discovered forward exits + any visited backtrack routes from `playerNodeId`.
 */
export function getPlayerVisibleExits(
  map: CampaignMap,
  playerNodeId: string
): (RoomExit & { targetNode: CampaignMapNode; isBacktrack: boolean })[] {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const current = byId.get(playerNodeId);
  if (!current) return [];

  const out: (RoomExit & { targetNode: CampaignMapNode; isBacktrack: boolean })[] = [];
  for (const ex of current.exits ?? []) {
    const target = byId.get(ex.toNodeId);
    if (!target) continue;
    const isBacktrack = target.layer < current.layer;
    if (!ex.discovered && !(isBacktrack && target.visited)) continue;
    out.push({ ...ex, targetNode: target, isBacktrack });
  }
  return out;
}

export interface InspectRoomResult {
  map: CampaignMap;
  actor: CharacterProfile;
  minutesSpent: number;
  discoveredExits: string[];
  foundKey?: GearItem;
  clueNotes: string[];
  xpGained: number;
  summary: string;
}

/**
 * Grounded room/feature inspection: uncovers hidden exits and deterministically planted
 * keys/clues without LLM hallucination!
 */
export function inspectRoomFeature(params: {
  map: CampaignMap;
  actor: CharacterProfile;
  featureId?: string;
}): InspectRoomResult {
  const nodeId = getPlayerNodeId(params.map, params.actor);
  const current = params.map.nodes.find((n) => n.id === nodeId);
  if (!current) {
    return {
      map: params.map,
      actor: params.actor,
      minutesSpent: 8,
      discoveredExits: [],
      clueNotes: ['Nothing unusual turned up.'],
      xpGained: 0,
      summary: 'Inspected the area but found nothing new.',
    };
  }

  const features = current.features ?? [];
  const targetFeature =
    (params.featureId ? features.find((f) => f.id === params.featureId) : undefined) ??
    features.find((f) => !f.inspected) ??
    features[0];

  if (!targetFeature) {
    return {
      map: params.map,
      actor: params.actor,
      minutesSpent: 8,
      discoveredExits: [],
      clueNotes: [`${current.title} has already been thoroughly searched.`],
      xpGained: 0,
      summary: `Surveyed ${current.title} — everything visible has been checked.`,
    };
  }

  const discoveredExits: string[] = [];
  const clueNotes: string[] = [];
  let foundKey: GearItem | undefined;
  let nextActor = { ...params.actor, gear: [...params.actor.gear] };

  const updatedFeatures = features.map((f) =>
    f.id === targetFeature.id ? { ...f, inspected: true } : f
  );

  // Reveal any exit tied to this feature (or if sweeping generally, reveal the first hidden exit)
  const revealTargetId =
    targetFeature.revealsExitTo ??
    (current.exits ?? []).find((e) => !e.discovered)?.toNodeId;

  const updatedExits = (current.exits ?? []).map((ex) => {
    if (revealTargetId && ex.toNodeId === revealTargetId && !ex.discovered) {
      discoveredExits.push(ex.label);
      return { ...ex, discovered: true };
    }
    return ex;
  });

  // Collect planted puzzle key if present & not yet taken
  if (targetFeature.containsKeyId && !targetFeature.inspected) {
    const keyName = targetFeature.containsKeyName || 'Access Key';
    const alreadyOwned = nextActor.gear.some((g) => g.keyId === targetFeature.containsKeyId);
    if (!alreadyOwned) {
      foundKey = {
        id: makeUid('key'),
        name: keyName,
        kind: 'key',
        effect: 'utility',
        weightKg: 0.05,
        keyId: targetFeature.containsKeyId,
        tags: ['key', 'access', 'unlock', 'puzzle'],
      };
      nextActor.gear.push(foundKey);
      nextActor.inventory = nextActor.gear.map((g) => g.name);
    }
  }

  if (targetFeature.clueText) {
    clueNotes.push(targetFeature.clueText);
  }

  const nextMap: CampaignMap = {
    ...params.map,
    nodes: params.map.nodes.map((n) =>
      n.id === current.id
        ? {
            ...n,
            features: updatedFeatures,
            exits: updatedExits,
            // Mark node cleared once all exits are discovered and no living enemies remain
            cleared:
              n.cleared ||
              (updatedExits.every((e) => e.discovered) &&
                (n.enemies ?? []).every((en) => en.defeated)),
          }
        : n
    ),
  };

  const parts: string[] = [`Inspected ${targetFeature.name}`];
  if (discoveredExits.length > 0) parts.push(`discovered ${discoveredExits.join(', ')}`);
  if (foundKey) parts.push(`found ${foundKey.name}`);
  if (clueNotes.length > 0 && discoveredExits.length === 0 && !foundKey) {
    parts.push(clueNotes[0]);
  }

  return {
    map: nextMap,
    actor: nextActor,
    minutesSpent: 12,
    discoveredExits,
    foundKey,
    clueNotes,
    xpGained: targetFeature.inspected ? 5 : 18,
    summary: parts.join(' — '),
  };
}

const SCAVENGE_LOOT_TABLE: Record<ScavengeLootTag, (() => GearItem)[]> = {
  medical: [
    () => ({
      id: makeUid('scav-band'),
      name: 'Clean Bandages',
      kind: 'medical',
      effect: 'heal',
      medicalAction: 'bandage',
      uses: 2,
      weightKg: 0.15,
      tags: ['medical', 'bandage', 'heal'],
    }),
    () => ({
      id: makeUid('scav-alc'),
      name: 'Rubbing Alcohol',
      kind: 'medical',
      effect: 'heal',
      medicalAction: 'disinfect',
      uses: 2,
      weightKg: 0.3,
      tags: ['medical', 'alcohol', 'disinfect', 'craft'],
    }),
    () => ({
      id: makeUid('scav-pain'),
      name: 'Painkillers',
      kind: 'medical',
      effect: 'heal',
      medicalAction: 'painkiller',
      uses: 2,
      weightKg: 0.1,
      tags: ['medical', 'painkiller', 'pills'],
    }),
    () => ({
      id: makeUid('scav-suture'),
      name: 'Suture Needle & Thread',
      kind: 'medical',
      effect: 'heal',
      medicalAction: 'stitch',
      uses: 2,
      weightKg: 0.08,
      tags: ['medical', 'stitch', 'suture', 'needle'],
    }),
  ],
  food: [
    () => ({
      id: makeUid('scav-apple'),
      name: 'Fresh Apple',
      kind: 'food',
      effect: 'utility',
      uses: 1,
      weightKg: 0.2,
      nutrition: { hungerDelta: -22, thirstDelta: -10, boredomDelta: -3 },
      tags: ['food', 'apple', 'fruit', 'eat'],
    }),
    () => ({
      id: makeUid('scav-beans'),
      name: 'Canned Beans',
      kind: 'food',
      effect: 'utility',
      uses: 2,
      weightKg: 0.45,
      nutrition: { hungerDelta: -36, thirstDelta: -4 },
      tags: ['food', 'canned', 'beans', 'eat'],
    }),
    () => ({
      id: makeUid('scav-jerky'),
      name: 'Dried Jerky',
      kind: 'food',
      effect: 'utility',
      uses: 2,
      weightKg: 0.2,
      nutrition: { hungerDelta: -28, thirstDelta: 8 },
      tags: ['food', 'jerky', 'eat'],
    }),
  ],
  water: [
    () => ({
      id: makeUid('scav-water'),
      name: 'Bottled Water',
      kind: 'water',
      effect: 'utility',
      uses: 2,
      weightKg: 0.5,
      nutrition: { hungerDelta: 0, thirstDelta: -42 },
      tags: ['water', 'drink', 'bottle'],
    }),
  ],
  clothing: [
    () => ({
      id: makeUid('scav-fur'),
      name: 'Heavy Fur Jacket',
      kind: 'clothing',
      effect: 'utility',
      weightKg: 2.1,
      condition: 85,
      equipped: false,
      clothing: {
        slot: 'torso',
        covers: ['Neck', 'Torso_Upper', 'Torso_Lower', 'UpperArm_L', 'UpperArm_R', 'ForeArm_L', 'ForeArm_R'],
        insulation: 88,
        waterproof: 58,
        protection: 42,
      },
      tags: ['clothing', 'jacket', 'fur', 'warm', 'coat'],
    }),
    () => ({
      id: makeUid('scav-beanie'),
      name: 'Wool Knit Beanie',
      kind: 'clothing',
      effect: 'utility',
      weightKg: 0.15,
      condition: 90,
      equipped: false,
      clothing: {
        slot: 'head',
        covers: ['Head'],
        insulation: 72,
        waterproof: 20,
        protection: 12,
      },
      tags: ['clothing', 'hat', 'beanie', 'warm'],
    }),
    () => ({
      id: makeUid('scav-gloves'),
      name: 'Leather Work Gloves',
      kind: 'clothing',
      effect: 'utility',
      weightKg: 0.3,
      condition: 90,
      equipped: false,
      clothing: {
        slot: 'hands',
        covers: ['Hand_L', 'Hand_R'],
        insulation: 48,
        waterproof: 35,
        protection: 55,
      },
      tags: ['clothing', 'gloves', 'hands'],
    }),
  ],
  tools: [
    () => ({
      id: makeUid('scav-twz'),
      name: 'Steel Tweezers',
      kind: 'medical',
      effect: 'utility',
      medicalAction: 'extract',
      weightKg: 0.1,
      tags: ['medical', 'tweezers', 'extract', 'tool'],
    }),
    () => ({
      id: makeUid('scav-crow'),
      name: 'Heavy Crowbar',
      kind: 'weapon',
      effect: 'boost',
      bonus: 1,
      weightKg: 2.0,
      condition: 90,
      tags: ['crowbar', 'pry', 'weapon', 'tool', 'melee'],
    }),
  ],
  materials: [
    () => ({
      id: makeUid('scav-tape'),
      name: 'Duct Tape',
      kind: 'material',
      effect: 'utility',
      uses: 2,
      weightKg: 0.25,
      tags: ['tape', 'craft', 'material', 'repair'],
    }),
    () => ({
      id: makeUid('scav-wood'),
      name: 'Sturdy Wood Plank',
      kind: 'material',
      effect: 'utility',
      uses: 1,
      weightKg: 1.2,
      tags: ['wood', 'plank', 'splint', 'craft', 'material'],
    }),
    () => ({
      id: makeUid('scav-scrap'),
      name: 'Scrap Metal Pipe',
      kind: 'material',
      effect: 'utility',
      uses: 1,
      weightKg: 1.4,
      tags: ['metal', 'pipe', 'scrap', 'craft', 'material'],
    }),
  ],
  light: [
    () => ({
      id: makeUid('scav-flash'),
      name: 'Hand Flashlight',
      kind: 'light',
      effect: 'utility',
      weightKg: 0.4,
      condition: 90,
      equipped: false,
      lightMinutes: 150,
      tags: ['flashlight', 'light', 'tool'],
    }),
  ],
};

export interface ScavengeRoomResult {
  map: CampaignMap;
  actor: CharacterProfile;
  roll: DiceRoll;
  minutesSpent: number;
  foundItem?: GearItem;
  woundSummary?: string;
  spawnedEnemy?: RoomEnemy;
  xpGained: number;
  summary: string;
}

/**
 * Risky grounded scavenging against a room's hidden `scavengeResource` pool.
 * Uses Nd6 difficulty scaled by darkness & scarcity; a bad roll can slice hands on debris
 * (checked against worn gloves) or trigger a random room encounter!
 */
export function scavengeCurrentRoom(params: {
  map: CampaignMap;
  actor: CharacterProfile;
  participants: Record<string, CharacterProfile>;
  daylight: DaylightPhase;
  currentMinute: number;
  schema?: WorldSchema;
  spotNameOrId?: string;
  /** True when the player spent 1 🍀 Fate Token to Push Luck (+22% surge & reroll an empty/missed search). */
  luckSurge?: boolean;
  rng?: () => number;
}): ScavengeRoomResult {
  const rng = params.rng ?? Math.random;
  const odds = params.schema?.odds ?? DEFAULT_WORLD_ODDS;
  const nodeId = getPlayerNodeId(params.map, params.actor);
  const current = params.map.nodes.find((n) => n.id === nodeId) ?? params.map.nodes[0];
  const pool = current.scavengeResource ?? 0;
  const spots: RoomLootSpot[] =
    current.spots && current.spots.length > 0
      ? current.spots.map((s) => ({ ...s, foundItemNames: s.foundItemNames ? [...s.foundItemNames] : undefined }))
      : generateRoomSpotsForNode(current, params.schema);

  const qSpot = (params.spotNameOrId || '').trim().toLowerCase();
  const targetSpot =
    (qSpot
      ? spots.find(
          (s) =>
            s.id === params.spotNameOrId ||
            s.name.toLowerCase() === qSpot ||
            s.name.toLowerCase().includes(qSpot) ||
            qSpot.includes(s.name.toLowerCase())
        )
      : undefined) ?? spots.find((s) => !s.searched);
  const spotLocationLabel = targetSpot
    ? `${targetSpot.name} in ${current.title}`
    : current.title;

  const { isDark, hasLight } = hasActiveLightInRoom(params.participants, current, params.daylight);
  const scavengeDifficulty = pool < 20 ? 'hard' : 'normal';
  const scavengeCheck = resolveSkillCheck({
    actor: params.actor,
    skillId: 'scavenging',
    difficulty: scavengeDifficulty,
    schema: params.schema,
    isDarkNoLight: isDark && !hasLight,
    extraMods: [
      ...(pool < 45 && pool >= 20 ? [{ label: 'Low Room Supply', delta: -8 }] : []),
      ...(params.luckSurge ? [{ label: '🍀 Fate Surge', delta: 22 }] : []),
    ],
    rng,
  });
  const roll = skillCheckToRollResult(scavengeCheck, 'Scavenging');

  const drawRoomLootItem = (preferCustom = true, ignorePlanned = false): GearItem => {
    if (!ignorePlanned && targetSpot?.plannedLoot && targetSpot.plannedLoot.length > 0) {
      const planned = targetSpot.plannedLoot[0];
      return {
        ...planned,
        id: makeUid('scav-plan'),
        equipped: false,
        tags: [...(planned.tags ?? [])],
        ...(planned.meterDeltas ? { meterDeltas: { ...planned.meterDeltas } } : {}),
        ...(planned.nutrition ? { nutrition: { ...planned.nutrition } } : {}),
        ...(planned.clothing ? { clothing: { ...planned.clothing, covers: [...planned.clothing.covers] } } : {}),
      };
    }
    const customPool = params.schema?.customItems ?? [];
    if (preferCustom && customPool.length > 0 && rng() < 0.8) {
      const picked = customPool[Math.floor(rng() * customPool.length)];
      return {
        ...picked,
        id: makeUid('scav-cust'),
        equipped: false,
        tags: [...(picked.tags ?? [])],
        ...(picked.meterDeltas ? { meterDeltas: { ...picked.meterDeltas } } : {}),
        ...(picked.nutrition ? { nutrition: { ...picked.nutrition } } : {}),
        ...(picked.clothing ? { clothing: { ...picked.clothing, covers: [...picked.clothing.covers] } } : {}),
      };
    }
    const tags = current.scavengeLootTags ?? ['food', 'materials', 'medical'];
    const tag = tags[Math.floor(rng() * tags.length)] ?? 'food';
    const builders = SCAVENGE_LOOT_TABLE[tag] ?? SCAVENGE_LOOT_TABLE.food;
    return builders[Math.floor(rng() * builders.length)]();
  };

  let nextActor: CharacterProfile = { ...params.actor, gear: [...params.actor.gear] };
  let foundItem: GearItem | undefined;
  let woundSummary: string | undefined;
  let spawnedEnemy: RoomEnemy | undefined;
  let drain = 15;
  let noiseAdd = 12;
  let summary = '';

  if (targetSpot && targetSpot.searched && !params.luckSurge) {
    drain = 0;
    noiseAdd = 2;
    summary = `${targetSpot.name} in ${current.title} has already been searched (${
      targetSpot.foundItemNames?.length
        ? `previously yielded ${targetSpot.foundItemNames.join(', ')}`
        : 'picked clean'
    }).`;
  } else if (pool <= 4 && !params.luckSurge) {
    drain = 0;
    if (targetSpot) {
      targetSpot.searched = true;
      targetSpot.pickedClean = true;
    }
    summary = `${spotLocationLabel} is completely picked clean — nothing salvageable remains right now.`;
  } else if (roll.band === 'hit' || roll.band === 'crit') {
    foundItem = drawRoomLootItem(true, false);
    nextActor.gear.push(foundItem);
    const bonusFind = roll.band === 'crit' ? drawRoomLootItem(true, true) : undefined;
    if (bonusFind) {
      nextActor.gear.push(bonusFind);
    }
    nextActor.inventory = nextActor.gear.map((g) => g.name);
    if (targetSpot) {
      targetSpot.searched = true;
      targetSpot.pickedClean = false;
      targetSpot.foundItemNames = [
        ...(targetSpot.foundItemNames ?? []),
        foundItem.name,
        ...(bonusFind ? [bonusFind.name] : []),
      ];
    }
    drain = roll.band === 'crit' ? 16 : 22;
    noiseAdd = roll.band === 'crit' ? 4 : 8;
    const gmStyle = params.schema?.gmPersona?.style ?? 'balanced';
    const fateChance = gmStyle === 'chaotic' || gmStyle === 'merciful' ? 0.09 : 0.06;
    const maxFate = params.schema?.fateToken?.maxCount ?? 5;
    const curFate = nextActor.fateTokens ?? params.schema?.fateToken?.startingCount ?? 3;
    const fateName = params.schema?.fateToken?.name || 'Fate Token';
    const foundDesc = bonusFind ? `${foundItem.name} + BONUS ${bonusFind.name}` : foundItem.name;
    const luckPrefix = params.luckSurge ? '🍀 Stroke of Luck! ' : '';
    if (curFate < maxFate && !params.luckSurge && rng() < fateChance) {
      nextActor = { ...nextActor, fateTokens: curFate + 1 };
      summary = `${luckPrefix}Searched ${spotLocationLabel} (${roll.label}) -> found ${foundDesc} + 1 rare ${fateName}!`;
    } else {
      summary = `${luckPrefix}Searched ${spotLocationLabel} (${roll.label}) -> found ${foundDesc}!`;
    }
  } else if (roll.band === 'mixed') {
    if (rng() * 100 < odds.scavengeFindChance) {
      foundItem = drawRoomLootItem(true);
      nextActor.gear.push(foundItem);
      nextActor.inventory = nextActor.gear.map((g) => g.name);
      if (targetSpot) {
        targetSpot.searched = true;
        targetSpot.foundItemNames = [...(targetSpot.foundItemNames ?? []), foundItem.name];
      }
      summary = `Searched ${spotLocationLabel} (${roll.label}) -> found ${foundItem.name}, making noticeable noise.`;
    } else {
      if (targetSpot) {
        targetSpot.searched = true;
        targetSpot.pickedClean = true;
      }
      summary = `Rummaged through ${spotLocationLabel} (${roll.label}) — came up empty and stirred up noise.`;
    }
    drain = 26;
    noiseAdd = 22;
  } else {
    // Miss! Tunable wound chance vs random encounter chance from `schema.odds`
    drain = 14;
    noiseAdd = 35;
    if (targetSpot) {
      targetSpot.searched = true;
      targetSpot.pickedClean = true;
    }
    if (rng() * 100 < odds.scavengeWoundChance) {
      const partId = selectContextualBodyPart('scavenge reach broken glass', rng);
      const prot = getPartClothingProtection(nextActor.gear, partId);
      const baseType = rng() < 0.5 ? 'embedded' : 'laceration';
      const customLabel = resolveAfflictionDisplayName(baseType, params.schema);
      const hit = inflictWound({
        body: ensureBodyState(nextActor.body),
        partId,
        baseType,
        severity: roll.total <= 4 ? 3 : 2,
        cause: `Botched rummaging in ${current.title}`,
        displayName: customLabel,
        clothingProtection: Math.round(prot.protection * odds.clothingProtectionScale),
        clothingItemName: prot.item?.name,
        currentMinute: params.currentMinute,
        rng,
      });
      const wornGear =
        hit.absorbedByClothing && prot.item
          ? damageClothingOnPart(nextActor.gear, prot.item.id, 16)
          : nextActor.gear;
      nextActor = {
        ...nextActor,
        body: hit.body,
        hp: Math.round(hit.body.overallHealth),
        maxHp: 100,
        gear: wornGear,
        inventory: wornGear.map((g) => g.name),
      };
      woundSummary = hit.summary;
      summary = `Scavenge misfired (${roll.label}) — ${hit.summary}`;
    } else if (rng() * 100 < odds.encounterChance) {
      spawnedEnemy = {
        id: makeUid('enc'),
        name: `Lurking Threat in ${current.title}`,
        threatLevel: 2,
        vitality: 2,
        maxVitality: 2,
        defeated: false,
      };
      summary = `Scavenge misfired (${roll.label}) — loud clatter drew ${spawnedEnemy.name}!`;
    } else {
      summary = `Scavenge misfired (${roll.label}) — knocked over debris and found nothing.`;
    }
  }

  const nextMap: CampaignMap = {
    ...params.map,
    nodes: params.map.nodes.map((n) =>
      n.id === current.id
        ? {
            ...n,
            scavengeResource: Math.max(0, (n.scavengeResource ?? 0) - drain),
            noiseLevel: Math.min(100, (n.noiseLevel ?? 0) + noiseAdd),
            spots,
            ...(spawnedEnemy ? { enemies: [...(n.enemies ?? []), spawnedEnemy] } : {}),
          }
        : n
    ),
  };

  return {
    map: nextMap,
    actor: nextActor,
    roll,
    minutesSpent: 20,
    foundItem,
    woundSummary,
    spawnedEnemy,
    xpGained: roll.band === 'miss' ? 10 : 20,
    summary,
  };
}

export function computeCorpseDecayStage(
  ageHours: number
): 'fresh' | 'stale' | 'rotten' | 'bones' | 'expired' {
  if (ageHours >= 144) return 'expired';
  if (ageHours >= 72) return 'bones';
  if (ageHours >= 36) return 'rotten';
  if (ageHours >= 12) return 'stale';
  return 'fresh';
}

/**
 * Advances corpse decay (`fresh -> stale -> rotten -> bones -> auto-GC after 6 days`)
 * across all rooms so multiplayer worlds stay bounded and atmospheric.
 */
export function tickCorpsesOverMinutes(map: CampaignMap, currentTotalMinute: number): CampaignMap {
  let anyChanged = false;
  const nextNodes = map.nodes.map((n) => {
    if (!n.corpses || n.corpses.length === 0) return n;
    const nextCorpses: RoomCorpse[] = [];
    let nodeChanged = false;
    for (const c of n.corpses) {
      if (c.disposed) {
        nodeChanged = true;
        continue;
      }
      const ageHours = Math.max(0, (currentTotalMinute - c.diedAtMinute) / 60);
      const stage = computeCorpseDecayStage(ageHours);
      if (stage === 'expired') {
        nodeChanged = true;
        continue;
      }
      if (c.decayStage !== stage) {
        nodeChanged = true;
        nextCorpses.push({ ...c, decayStage: stage });
      } else {
        nextCorpses.push(c);
      }
    }
    if (!nodeChanged) return n;
    anyChanged = true;
    return { ...n, corpses: nextCorpses };
  });
  return anyChanged ? { ...map, nodes: nextNodes } : map;
}

/**
 * Decays acoustic `noiseLevel` across all rooms, regenerates `scavengeResource` according to
 * `schema.geography.lootRegen` (`none` | `renewable_only` | `all_rooms`), and spends accumulated
 * `scavengeResource` points (`spotRespawnCost`) to replenish searched `spots[]` with freshly
 * re-rolled `plannedLoot` and cleared vignettes so the background LLM pre-baker writes fresh prose.
 */
export function regenWorldGraphOverMinutes(
  map: CampaignMap,
  minutes: number,
  schema?: WorldSchema
): CampaignMap {
  if (minutes <= 0) return map;
  const hours = minutes / 60;
  const noiseDecay = hours * 18;
  const regenCfg = schema?.geography?.lootRegen;
  const regenMode = regenCfg?.mode ?? 'renewable_only';
  const baseRegenPerDay = Math.max(0, Math.min(50, regenCfg?.regenPerDay ?? 26));
  const spotRespawnCost = Math.max(10, Math.min(40, regenCfg?.spotRespawnCost ?? 15));

  const hashSeed = (s: string): number => {
    let h = 2166136261;
    for (let idx = 0; idx < s.length; idx += 1) {
      h ^= s.charCodeAt(idx);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  return {
    ...map,
    nodes: map.nodes.map((n) => {
      const nextNoise = Math.max(0, Math.round((n.noiseLevel ?? 0) - noiseDecay));
      const canRegen =
        regenMode === 'all_rooms' || (regenMode === 'renewable_only' && Boolean(n.renewable));
      if (!canRegen) {
        return {
          ...n,
          noiseLevel: nextNoise,
        };
      }
      const rateMult = n.renewable ? 1 : 0.65;
      const scavengeRegen = (hours / 24) * baseRegenPerDay * rateMult;
      const cap = Math.min(n.scavengeMax ?? 75, 100);
      const cur = n.scavengeResource ?? 0;
      let nextPool = cur < cap ? Math.min(cap, Number((cur + scavengeRegen).toFixed(2))) : cur;

      const cooldownHours = regenCfg?.cooldownHours ?? Math.min(n.renewHours ?? 8, 24);
      const renewThresholdMins = Math.max(60, cooldownHours * 60);
      const hasSearchedSpot = Boolean(n.spots?.some((s) => s.searched));
      let nextAccum = hasSearchedSpot ? (n.renewAccumMinutes ?? 0) + minutes : 0;

      // Spend abstracted `scavengeResource` points to replenish searched spots with fresh predetermined loot!
      let nextSpots = n.spots;
      if (hasSearchedSpot && n.spots && nextAccum >= renewThresholdMins && nextPool >= spotRespawnCost) {
        const maxReplenish = Math.max(1, Math.floor(nextAccum / renewThresholdMins));
        const refreshed = n.spots.map((s) => ({ ...s }));
        let replenishedCount = 0;
        for (let idx = 0; idx < refreshed.length; idx += 1) {
          const sp = refreshed[idx];
          if (!sp.searched) continue;
          const isFull24hRenewable = Boolean(n.renewable) && nextAccum >= 24 * 60;
          if (!isFull24hRenewable && (replenishedCount >= maxReplenish || nextPool < spotRespawnCost)) {
            break;
          }
          if (nextPool >= spotRespawnCost) {
            nextPool = Number(Math.max(0, nextPool - spotRespawnCost).toFixed(2));
          }
          const seed = hashSeed(`${n.id}:${sp.id}:${Math.round(nextAccum)}:${Math.round(nextPool * 10)}:${idx}`);
          const customPool = schema?.customItems ?? [];
          let newLoot: GearItem[];
          if (customPool.length > 0 && (seed >>> 8) % 10 < 7) {
            const picked = customPool[(seed >>> 12) % customPool.length];
            newLoot = [
              {
                ...picked,
                id: `plan-${sp.id}-${(seed >>> 4) % 9999}`,
                equipped: false,
                tags: [...(picked.tags ?? [])],
                ...(picked.meterDeltas ? { meterDeltas: { ...picked.meterDeltas } } : {}),
                ...(picked.nutrition ? { nutrition: { ...picked.nutrition } } : {}),
                ...(picked.clothing
                  ? { clothing: { ...picked.clothing, covers: [...picked.clothing.covers] } }
                  : {}),
              },
            ];
          } else {
            const tableKey =
              sp.category === 'tools' || sp.category === 'gear' ? 'materials' : sp.category;
            const builders = SCAVENGE_LOOT_TABLE[tableKey] ?? SCAVENGE_LOOT_TABLE.food;
            const built = builders[(seed >>> 12) % builders.length]();
            newLoot = [{ ...built, id: `plan-${sp.id}-${(seed >>> 4) % 9999}` }];
          }
          refreshed[idx] = {
            ...sp,
            searched: false,
            pickedClean: false,
            foundItemNames: undefined,
            plannedLoot: newLoot,
            // Clear stale vignettes so the LLM pre-baker authors fresh sensory prose for the replenished spot
            vignette: undefined,
            searchVignette: undefined,
          };
          replenishedCount += 1;
        }
        if (replenishedCount > 0) {
          nextSpots = refreshed;
          nextAccum = 0;
          if (n.renewable && nextPool < 12) {
            nextPool = Math.min(cap, 15);
          }
        }
      }

      return {
        ...n,
        scavengeResource: nextPool,
        noiseLevel: nextNoise,
        renewAccumMinutes: nextAccum,
        ...(nextSpots !== n.spots ? { spots: nextSpots } : {}),
      };
    }),
  };
}

/**
 * Unlocks a locked room exit using a matching planted `keyId` or a crowbar/Mechanics bypass.
 */
export function unlockRoomExit(params: {
  map: CampaignMap;
  actor: CharacterProfile;
  toNodeId: string;
  keyItemId?: string;
}): { ok: boolean; map: CampaignMap; minutesSpent: number; summary: string; error?: string } {
  const nodeId = getPlayerNodeId(params.map, params.actor);
  const current = params.map.nodes.find((n) => n.id === nodeId);
  const exit = current?.exits?.find((e) => e.toNodeId === params.toNodeId);
  if (!current || !exit) {
    return { ok: false, map: params.map, minutesSpent: 0, summary: '', error: 'Exit not found.' };
  }
  if (!exit.locked || exit.unlocked) {
    return { ok: true, map: params.map, minutesSpent: 0, summary: `${exit.label} is already unlocked.` };
  }

  const keyItem =
    (params.keyItemId ? params.actor.gear.find((g) => g.id === params.keyItemId) : undefined) ??
    params.actor.gear.find((g) => exit.requiredKeyId && g.keyId === exit.requiredKeyId);

  const hasBypassTool = params.actor.gear.some((g) =>
    g.tags.some((t) => /^(crowbar|pry|lockpick|bypass|hack)$/.test(t.toLowerCase()))
  );
  const mechLevel = ensureCharacterSkills(params.actor.skills, params.actor.occupation).mechanics.level;

  if (!keyItem && !(hasBypassTool && mechLevel >= 2)) {
    return {
      ok: false,
      map: params.map,
      minutesSpent: 0,
      summary: '',
      error: exit.requiredKeyName
        ? `Requires ${exit.requiredKeyName} (or Mechanics Lv2 + Pry/Bypass tool). ${exit.puzzleHint || ''}`
        : 'Locked — find the key or a bypass tool.',
    };
  }

  const nextMap: CampaignMap = {
    ...params.map,
    nodes: params.map.nodes.map((n) =>
      n.id === current.id
        ? {
            ...n,
            exits: (n.exits ?? []).map((e) =>
              e.toNodeId === params.toNodeId ? { ...e, locked: false, unlocked: true, discovered: true } : e
            ),
          }
        : n
    ),
  };

  return {
    ok: true,
    map: nextMap,
    minutesSpent: keyItem ? 3 : 18,
    summary: keyItem
      ? `Unlocked ${exit.label} with ${keyItem.name}!`
      : `Bypassed ${exit.label} using Mechanics Lv${mechLevel} & tools!`,
  };
}

/**
 * Returns directly connected, unlocked neighbor node IDs reachable in 1 hop from `nodeId`.
 * Respects discovered forward exits AND bidirectional edges between visited rooms (never teleports!).
 */
export function getTraversableNeighbors(map: CampaignMap, nodeId: string): string[] {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const current = byId.get(nodeId);
  if (!current) return [];
  const out = new Set<string>();

  // 1. Outgoing exits from current node
  for (const ex of current.exits ?? []) {
    const target = byId.get(ex.toNodeId);
    if (!target) continue;
    const isLocked = Boolean(ex.locked && !ex.unlocked);
    if (isLocked) continue;
    if (ex.discovered || target.visited) {
      out.add(target.id);
    }
  }

  // 2. Reverse graph edges from any visited parent node whose nextNodeIds/exits point to current
  for (const other of map.nodes) {
    if (other.id === nodeId || !other.visited) continue;
    const pointsHere =
      other.nextNodeIds.includes(nodeId) ||
      (other.exits ?? []).some((e) => e.toNodeId === nodeId && !(e.locked && !e.unlocked));
    if (pointsHere) {
      out.add(other.id);
    }
  }

  return Array.from(out);
}

/**
 * Breadth-First Search shortest path between two nodes across traversable connected edges.
 * Returns the full node ID chain `[fromNodeId, ..., toNodeId]` or `null` if unreachable.
 */
export function findShortestRoomPath(
  map: CampaignMap,
  fromNodeId: string,
  toNodeId: string
): string[] | null {
  if (fromNodeId === toNodeId) return [fromNodeId];
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  if (!byId.has(fromNodeId) || !byId.has(toNodeId)) return null;

  const queue: string[][] = [[fromNodeId]];
  const seen = new Set<string>([fromNodeId]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const tail = path[path.length - 1];
    // Do not path *through* an unvisited room (you can end at an unvisited adjacent room, not skip past it)
    if (tail !== fromNodeId && !byId.get(tail)?.visited) continue;

    for (const nextId of getTraversableNeighbors(map, tail)) {
      if (seen.has(nextId)) continue;
      const nextPath = [...path, nextId];
      if (nextId === toNodeId) return nextPath;
      seen.add(nextId);
      queue.push(nextPath);
    }
  }

  return null;
}

/**
 * Per-player split-party travel across the World Graph following real connected paths (BFS).
 * Never teleports — walks hop-by-hop, advances travel time per hop, and stops early if an
 * intermediate room has an active hostile ambush!
 */
export function movePlayerToRoom(params: {
  map: CampaignMap;
  actor: CharacterProfile;
  toNodeId: string;
  /** True when the player physically walked up to this landmark on the 2D Overworld (no legacy graph-edge softlock). */
  allowDirectOverworldEntry?: boolean;
}): {
  ok: boolean;
  map: CampaignMap;
  actor: CharacterProfile;
  enteredNode?: CampaignMapNode;
  minutesSpent: number;
  pathNodeIds?: string[];
  pathTitles?: string[];
  haltedReason?: string;
  error?: string;
} {
  const fromId = getPlayerNodeId(params.map, params.actor);
  if (fromId === params.toNodeId) {
    return { ok: false, map: params.map, actor: params.actor, minutesSpent: 0, error: 'Already in that room.' };
  }

  const current = params.map.nodes.find((n) => n.id === fromId);
  const target = params.map.nodes.find((n) => n.id === params.toNodeId);
  if (!current || !target) {
    return { ok: false, map: params.map, actor: params.actor, minutesSpent: 0, error: 'Destination not found.' };
  }

  // Check if a direct locked exit is blocking the requested destination:
  // Unified pipeline: auto-unlock if actor carries the matching key/bypass tool, otherwise block with exact hint!
  let workingMap = params.map;
  const directExit = (current.exits ?? []).find((e) => e.toNodeId === params.toNodeId);
  if (directExit && directExit.locked && !directExit.unlocked) {
    const reqKeyId = directExit.requiredKeyId?.trim().toLowerCase();
    const reqKeyName = directExit.requiredKeyName?.trim().toLowerCase();
    const matchingKey = (params.actor.gear ?? []).find((g) => {
      if (g.uses !== undefined && g.uses <= 0) return false;
      if (reqKeyId && g.keyId?.toLowerCase() === reqKeyId) return true;
      if (reqKeyName && g.name.toLowerCase().includes(reqKeyName)) return true;
      if (!reqKeyId && !reqKeyName && (g.kind === 'key' || (g.tags ?? []).includes('lockpick'))) return true;
      return false;
    });
    if (matchingKey) {
      workingMap = {
        ...params.map,
        nodes: params.map.nodes.map((n) =>
          n.id === current.id
            ? {
                ...n,
                exits: (n.exits ?? []).map((ex) =>
                  ex.toNodeId === params.toNodeId ? { ...ex, unlocked: true, discovered: true } : ex
                ),
              }
            : n
        ),
      };
    } else {
      return {
        ok: false,
        map: params.map,
        actor: params.actor,
        minutesSpent: 0,
        error: directExit.puzzleHint || `Locked — requires ${directExit.requiredKeyName || 'a key'}.`,
      };
    }
  }
  const byId = new Map(workingMap.nodes.map((n) => [n.id, n]));
  let walkedIds: string[] = [fromId];
  let haltedReason: string | undefined;
  let finalNodeId = fromId;
  let minutesSpent = 2;

  if (params.allowDirectOverworldEntry) {
    // Adventure Mode physical Overworld entry: player already walked here on foot — enter directly with zero softlocks!
    walkedIds = [fromId, params.toNodeId];
    finalNodeId = params.toNodeId;
    minutesSpent = 2;
  } else {
    if (directExit && !directExit.discovered && !target.visited) {
      return {
        ok: false,
        map: params.map,
        actor: params.actor,
        minutesSpent: 0,
        error: 'Inspect the current room first to uncover this route.',
      };
    }

    const route = findShortestRoomPath(workingMap, fromId, params.toNodeId);
    if (!route || route.length < 2) {
      return {
        ok: false,
        map: workingMap,
        actor: params.actor,
        minutesSpent: 0,
        error: 'No connected unlocked path to that area yet.',
      };
    }

    const imp = computeBodyImpairment(params.actor.body, 'Athletics');
    const minsPerHop = Math.max(6, Math.round(12 * imp.travelTimeMultiplier));

    // Walk hop-by-hop along the route; stop early if an intermediate hop has active hostiles
    for (let i = 1; i < route.length; i += 1) {
      const hopId = route[i];
      const hopNode = byId.get(hopId);
      if (!hopNode) break;
      walkedIds.push(hopId);
      finalNodeId = hopId;
      const activeHostiles = (hopNode.enemies ?? []).filter((e) => !e.defeated);
      if (i < route.length - 1 && activeHostiles.length > 0) {
        haltedReason = `Stopped at ${hopNode.title} — hostile threat blocks the way!`;
        break;
      }
    }

    const hopsTaken = Math.max(1, walkedIds.length - 1);
    minutesSpent = hopsTaken * minsPerHop;
  }
  const walkedSet = new Set(walkedIds);

  const nextMap: CampaignMap = {
    ...workingMap,
    activeNodeId: finalNodeId,
    pathVotes: {},
    nodes: workingMap.nodes.map((n) => {
      if (!walkedSet.has(n.id)) return n;
      const idxInWalk = walkedIds.indexOf(n.id);
      const prevHopId = idxInWalk > 0 ? walkedIds[idxInWalk - 1] : null;
      const updatedExits = (n.exits ?? []).map((e) =>
        prevHopId && e.toNodeId === prevHopId
          ? { ...e, discovered: true, locked: false, unlocked: true }
          : e
      );
      return { ...n, visited: true, exits: updatedExits };
    }),
  };

  const nextActor: CharacterProfile = {
    ...params.actor,
    currentNodeId: finalNodeId,
  };

  const pathTitles = walkedIds.map((id) => byId.get(id)?.title || id);

  return {
    ok: true,
    map: nextMap,
    actor: nextActor,
    enteredNode: nextMap.nodes.find((n) => n.id === finalNodeId),
    minutesSpent,
    pathNodeIds: walkedIds,
    pathTitles,
    ...(haltedReason ? { haltedReason } : {}),
  };
}

export interface EnemyPursuitEvent {
  enemyId: string;
  enemyName: string;
  targetAccountId: string;
  targetName: string;
  fromNodeId: string;
  toNodeId: string;
  toNodeTitle: string;
  caughtUp: boolean;
  hopsRemaining: number;
}

/**
 * Time-driven BFS enemy pursuit / chase simulator.
 * Pursuing enemies accumulate elapsed simulated minutes and physically step hop-by-hop
 * along connected map paths toward their chased player (never teleporting!).
 */
export function tickEnemyPursuitOverMinutes(params: {
  map: CampaignMap | undefined;
  participants: Record<string, CharacterProfile>;
  minutes: number;
}): {
  map: CampaignMap | undefined;
  events: EnemyPursuitEvent[];
} {
  const { map, participants, minutes } = params;
  if (!map || minutes <= 0) return { map, events: [] };

  const nodeMap = new Map<string, CampaignMapNode>(
    map.nodes.map((n) => [n.id, { ...n, enemies: [...(n.enemies ?? [])] }])
  );
  const events: EnemyPursuitEvent[] = [];
  let changed = false;

  // Snapshot all active pursuing enemies across all nodes before moving
  const pursuers: { nodeId: string; enemy: RoomEnemy }[] = [];
  for (const node of nodeMap.values()) {
    for (const enemy of node.enemies ?? []) {
      if (!enemy.defeated && enemy.chasingAccountId) {
        pursuers.push({ nodeId: node.id, enemy });
      }
    }
  }

  for (const { nodeId: startNodeId, enemy } of pursuers) {
    const targetPlayer = enemy.chasingAccountId ? participants[enemy.chasingAccountId] : undefined;
    if (!targetPlayer || targetPlayer.body?.deceased) {
      // Stop chasing if target is gone or deceased
      const curNode = nodeMap.get(startNodeId);
      if (curNode) {
        curNode.enemies = (curNode.enemies ?? []).map((e) =>
          e.id === enemy.id ? { ...e, chasingAccountId: null, pursuitAccumMinutes: 0 } : e
        );
        changed = true;
      }
      continue;
    }

    const targetNodeId = getPlayerNodeId(map, targetPlayer);
    if (targetNodeId === startNodeId) continue;

    const stepMinutes = Math.max(5, enemy.pursuitSpeedMinutes ?? 20);
    let accum = (enemy.pursuitAccumMinutes ?? 0) + minutes;
    let curNodeId = startNodeId;
    let movedAny = false;

    while (accum >= stepMinutes && curNodeId !== targetNodeId) {
      const route = findShortestRoomPath(map, curNodeId, targetNodeId);
      if (!route || route.length < 2) break;
      const nextNodeId = route[1];
      accum -= stepMinutes;
      curNodeId = nextNodeId;
      movedAny = true;
      if (curNodeId === targetNodeId) {
        accum = 0;
        break;
      }
    }

    const originNode = nodeMap.get(startNodeId);
    const destNode = nodeMap.get(curNodeId);
    if (!originNode || !destNode) continue;

    const updatedEnemy: RoomEnemy = {
      ...enemy,
      pursuitAccumMinutes: Math.round(accum),
    };

    if (movedAny && curNodeId !== startNodeId) {
      originNode.enemies = (originNode.enemies ?? []).filter((e) => e.id !== enemy.id);
      destNode.enemies = [...(destNode.enemies ?? []), updatedEnemy];
      destNode.cleared = false;
      changed = true;

      const remainingRoute =
        curNodeId === targetNodeId ? [curNodeId] : findShortestRoomPath(map, curNodeId, targetNodeId);
      const hopsRemaining = remainingRoute ? Math.max(0, remainingRoute.length - 1) : 1;

      events.push({
        enemyId: enemy.id,
        enemyName: enemy.name,
        targetAccountId: targetPlayer.accountId,
        targetName: targetPlayer.name,
        fromNodeId: startNodeId,
        toNodeId: curNodeId,
        toNodeTitle: destNode.title,
        caughtUp: curNodeId === targetNodeId,
        hopsRemaining,
      });
    } else if (updatedEnemy.pursuitAccumMinutes !== enemy.pursuitAccumMinutes) {
      originNode.enemies = (originNode.enemies ?? []).map((e) =>
        e.id === enemy.id ? updatedEnemy : e
      );
      changed = true;
    }
  }

  if (!changed) return { map, events: [] };

  return {
    map: {
      ...map,
      nodes: map.nodes.map((n) => nodeMap.get(n.id) ?? n),
    },
    events,
  };
}

/**
 * Drops a deceased character's persistent corpse & carried gear (including planted puzzle keys!)
 * into the exact room where they died so death never soft-locks the run.
 */
export function dropCorpseInRoom(
  map: CampaignMap,
  deceased: CharacterProfile,
  currentMinute: number
): CampaignMap {
  const nodeId = getPlayerNodeId(map, deceased);
  const corpse: RoomCorpse = {
    id: makeUid('corpse'),
    characterName: deceased.name,
    occupation: deceased.occupation,
    gender: deceased.gender,
    diedAtMinute: currentMinute,
    cause: deceased.body?.deathCause || 'Succumbed to injuries',
    loot: deceased.gear.map((g) => ({ ...g, equipped: false })),
  };

  return {
    ...map,
    nodes: map.nodes.map((n) =>
      n.id === nodeId ? { ...n, corpses: [...(n.corpses ?? []), corpse] } : n
    ),
  };
}

/**
 * Recovers an item (or all items) from a fallen survivor's corpse in the same room.
 */
export function lootCorpseInRoom(params: {
  map: CampaignMap;
  actor: CharacterProfile;
  corpseId: string;
  itemId?: string;
}): { ok: boolean; map: CampaignMap; actor: CharacterProfile; taken: GearItem[] } {
  const nodeId = getPlayerNodeId(params.map, params.actor);
  const current = params.map.nodes.find((n) => n.id === nodeId);
  const corpse = current?.corpses?.find((c) => c.id === params.corpseId);
  if (!current || !corpse || corpse.loot.length === 0) {
    return { ok: false, map: params.map, actor: params.actor, taken: [] };
  }

  const taken = params.itemId
    ? corpse.loot.filter((g) => g.id === params.itemId)
    : [...corpse.loot];
  const remaining = params.itemId
    ? corpse.loot.filter((g) => g.id !== params.itemId)
    : [];

  if (taken.length === 0) {
    return { ok: false, map: params.map, actor: params.actor, taken: [] };
  }

  const nextGear = [...params.actor.gear, ...taken.map((g) => ({ ...g, equipped: false }))];
  const nextActor: CharacterProfile = {
    ...params.actor,
    gear: nextGear,
    inventory: nextGear.map((g) => g.name),
  };

  const nextMap: CampaignMap = {
    ...params.map,
    nodes: params.map.nodes.map((n) =>
      n.id === current.id
        ? {
            ...n,
            corpses: (n.corpses ?? []).map((c) =>
              c.id === corpse.id ? { ...c, loot: remaining } : c
            ),
          }
        : n
    ),
  };

  return { ok: true, map: nextMap, actor: nextActor, taken };
}

export interface ScoutRoomResult {
  ok: boolean;
  revealed: boolean;
  map: CampaignMap;
  actor: CharacterProfile;
  roll?: DiceRoll;
  minutesSpent: number;
  noiseAdded: number;
  summary: string;
}

/**
 * Very Hard (`4d6` base) Scouting skill reconnaissance on an unvisited adjacent room.
 * - Base difficulty is 4d6 (Brutal/Very Hard); trained Scouting Lv3+ drops it to 3d6,
 *   while pitch darkness adds +1d6 (up to 5d6).
 * - Hit/Crit: reveals the target room (`scouted: true`) with title, kind, and threat read.
 * - Mixed: reveals the room kind only, adding +15 acoustic noise.
 * - Miss: reveals nothing and spikes +25 acoustic noise.
 */
export function scoutAdjacentRoom(params: {
  map: CampaignMap;
  actor: CharacterProfile;
  targetNodeId: string;
  isDarkWithoutLight?: boolean;
  rng?: () => number;
}): ScoutRoomResult {
  const currentId = getPlayerNodeId(params.map, params.actor);
  const current = params.map.nodes.find((n) => n.id === currentId);
  const target = params.map.nodes.find((n) => n.id === params.targetNodeId);

  if (!current || !target) {
    return {
      ok: false,
      revealed: false,
      map: params.map,
      actor: params.actor,
      minutesSpent: 0,
      noiseAdded: 0,
      summary: 'No adjacent passage to scout.',
    };
  }

  const isAdjacent =
    current.nextNodeIds.includes(target.id) ||
    (current.exits ?? []).some((ex) => ex.toNodeId === target.id && ex.discovered);
  if (!isAdjacent) {
    return {
      ok: false,
      revealed: false,
      map: params.map,
      actor: params.actor,
      minutesSpent: 0,
      noiseAdded: 0,
      summary: 'That passage is not reachable from your current room.',
    };
  }

  if (target.visited || target.scouted) {
    return {
      ok: true,
      revealed: true,
      map: params.map,
      actor: params.actor,
      minutesSpent: 0,
      noiseAdded: 0,
      summary: `${target.title} is already known.`,
    };
  }

  const skills = ensureCharacterSkills(params.actor.skills, params.actor.occupation);
  const scoutLvl = skills.scouting?.level ?? 0;
  const perceptLvl = skills.perception?.level ?? 0;

  let diceCount = 4; // Very Hard baseline
  if (scoutLvl >= 3) diceCount = 3;
  if (params.isDarkWithoutLight) diceCount = Math.min(5, diceCount + 1);

  const mods: { label: string; value: number }[] = [];
  if (scoutLvl > 0) mods.push({ label: `Scouting Lv${scoutLvl}`, value: scoutLvl });
  else if (perceptLvl >= 2) mods.push({ label: `Perception Lv${perceptLvl}`, value: 1 });
  if (params.isDarkWithoutLight) mods.push({ label: 'Pitch Dark', value: -1 });

  const roll = rollDiceWithCall({
    diceId: diceIdForCount(diceCount),
    diceCount,
    category: 'Scouting',
    modifiers: mods,
    rng: params.rng,
  });

  const xpGain = roll.band === 'crit' ? 35 : roll.band === 'hit' ? 24 : roll.band === 'mixed' ? 16 : 10;
  const xpRes = awardSkillXp(skills, 'scouting', xpGain);
  const nextActor: CharacterProfile = {
    ...params.actor,
    skills: xpRes.skills,
  };

  let revealed = false;
  let noiseAdded = 0;
  let summary = '';

  if (roll.band === 'crit' || roll.band === 'hit') {
    revealed = true;
    summary = `${params.actor.name} scouted ahead (${roll.diceId} ${roll.total} = ${roll.label}): identified "${target.title}" [${target.kind.toUpperCase()}] — ${target.threatLabel}.`;
  } else if (roll.band === 'mixed') {
    revealed = true;
    noiseAdded = 15;
    summary = `${params.actor.name} caught a risky glimpse (${roll.diceId} ${roll.total} = Mixed): spotted "${target.title}" [${target.kind.toUpperCase()}], but made noise (+15%).`;
  } else {
    revealed = false;
    noiseAdded = 25;
    summary = `${params.actor.name} failed to scout the passage (${roll.diceId} ${roll.total} = Miss) — made noise (+25%) without spotting what lies ahead.`;
  }

  let nextMap: CampaignMap = {
    ...params.map,
    nodes: params.map.nodes.map((n) => {
      if (n.id === target.id && revealed) {
        return { ...n, scouted: true };
      }
      if (n.id === current.id) {
        const nextNoise = Math.min(100, (n.noiseLevel ?? 0) + noiseAdded);
        const nextExits = (n.exits ?? []).map((ex) =>
          ex.toNodeId === target.id && revealed
            ? { ...ex, label: `Route to ${target.title}` }
            : ex
        );
        return { ...n, noiseLevel: nextNoise, exits: nextExits };
      }
      return n;
    }),
  };

  if (revealed) {
    nextMap = appendRoomFact(nextMap, current.id, `Scouted passage leads to ${target.title}`);
  }

  return {
    ok: true,
    revealed,
    map: nextMap,
    actor: nextActor,
    roll,
    minutesSpent: 10,
    noiseAdded,
    summary,
  };
}
