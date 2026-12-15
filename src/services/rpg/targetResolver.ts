import type {
  CampaignMap,
  CampaignMapNode,
  CampaignNpc,
  CharacterProfile,
  SubmitEntryKind,
} from '../../types/rpg';
import { cleanRoomTitleForDisplay } from './storybook';
import { findShortestRoomPath, getPlayerNode } from '../sim/worldGraph';

export interface AtSuggestionItem {
  id: string;
  insertText: string;
  label: string;
  sublabel: string;
  group: 'action' | 'actor' | 'object' | 'place';
  emoji: string;
  targetLabel?: string;
  targetAccountId?: string;
}

export interface ResolvedTurnIntent {
  /** When set, the turn is a direct path-following travel intent (skips fake Stunt dice rolls!). */
  travelTargetNodeId?: string;
  travelTargetTitle?: string;
  /** Resolved entity target (NPC, Player, Enemy, or Room Object). */
  targetLabel?: string;
  targetAccountId?: string;
  targetKind?: 'npc' | 'player' | 'enemy' | 'object';
  /** Cleaned text with leading `@walk` etc. normalized for natural display. */
  cleanedText: string;
}

export interface ExtractedNpcReply {
  npcName: string;
  text: string;
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches a destination phrase against visited/revealed map nodes and current room exits,
 * returning the best reachable node via BFS shortest path.
 */
export function matchTravelDestinationNode(params: {
  phrase: string;
  map?: CampaignMap | null;
  actor?: CharacterProfile | null;
}): CampaignMapNode | null {
  const { map, actor } = params;
  if (!map) return null;
  const current = getPlayerNode(map, actor);
  if (!current) return null;

  const q = norm(params.phrase);
  if (q.length < 3) return null;

  let best: { node: CampaignMapNode; score: number } | null = null;
  for (const node of map.nodes) {
    if (node.id === current.id) continue;
    // Only allow matching revealed/visited rooms OR immediate discovered exits (including locked/gated ones!)
    const directExit = (current.exits ?? []).find((e) => e.toNodeId === node.id && e.discovered);
    if (!node.visited && !node.scouted && !directExit) continue;

    const cleanTitle = norm(cleanRoomTitleForDisplay(node.title));
    const fullTitle = norm(node.title);
    const exitLabel = directExit ? norm(directExit.passageLabel || directExit.label || '') : '';
    const qWords = q.split(' ').filter((w) => w.length >= 3);

    let score = 0;
    if (cleanTitle === q || fullTitle === q) score = 100;
    else if (exitLabel && exitLabel === q) score = 98;
    else if (exitLabel && (exitLabel.includes(q) || q.includes(exitLabel))) score = 88;
    else if (cleanTitle.includes(q) || q.includes(cleanTitle)) score = 80;
    else {
      if (exitLabel) {
        const eWords = new Set(exitLabel.split(' '));
        const eOverlap = qWords.filter((w) => eWords.has(w)).length;
        if (eOverlap >= 1 && eOverlap >= Math.ceil(qWords.length * 0.5)) {
          score = Math.max(score, 58 + eOverlap * 12);
        }
      }
      const tWords = new Set(cleanTitle.split(' '));
      const overlap = qWords.filter((w) => tWords.has(w)).length;
      if (overlap >= 1 && overlap >= Math.ceil(qWords.length * 0.5)) {
        score = Math.max(score, 45 + overlap * 12);
      }
    }

    if (score > 0 && (!best || score > best.score)) {
      // Direct discovered exits (even locked/gated ones!) always resolve into the unified travel/unlock pipeline
      if (directExit) {
        best = { node, score };
      } else {
        const route = findShortestRoomPath(map, current.id, node.id);
        if (route && route.length >= 2) {
          best = { node, score };
        }
      }
    }
  }

  return best?.node ?? null;
}

/**
 * Unified smart target & intent resolver shared by Composer preview and Host submission.
 * Handles BOTH explicit `@walk` / `@Name` syntax AND natural language seamlessly (zero split systems!).
 */
export function resolveTurnIntent(params: {
  kind: SubmitEntryKind;
  text: string;
  explicitTargetLabel?: string;
  explicitTargetAccountId?: string;
  map?: CampaignMap | null;
  actor?: CharacterProfile | null;
  participants: Record<string, CharacterProfile>;
  npcs?: CampaignNpc[];
  inCombat?: boolean;
}): ResolvedTurnIntent {
  const raw = params.text.trim();
  const out: ResolvedTurnIntent = {
    cleanedText: raw,
    ...(params.explicitTargetLabel ? { targetLabel: params.explicitTargetLabel } : {}),
    ...(params.explicitTargetAccountId ? { targetAccountId: params.explicitTargetAccountId } : {}),
  };

  if (!raw || params.kind === 'ooc' || params.kind === 'pass') return out;

  const current = getPlayerNode(params.map ?? undefined, params.actor);
  const currentId = current?.id;

  // 1. Travel Intent Detection (`@walk <dest>`, `@go <dest>`, OR natural language "go back to <dest>")
  if (params.kind === 'action' && params.map && !params.inCombat) {
    const atWalk = /^@(?:walk|go|move|travel|head|enter)\s+(.+)$/i.exec(raw);
    const nlWalk =
      /^(?:i(?:'?ll| will|'?m going to| want to)?\s+)?(?:walk|go|head|return|travel|move|jog|sprint|run|sneak|drive|ride|bike|enter|take|climb|descend|step|follow)\s+(?:back\s+)?(?:(?:to|into|toward|towards|over to|through|down|up)\s+)?(?:the\s+)?(.+?)[.!?]*$/i.exec(
        raw
      );
    const destPhrase = atWalk?.[1] || nlWalk?.[1];
    if (destPhrase) {
      const matchedNode = matchTravelDestinationNode({
        phrase: destPhrase,
        map: params.map,
        actor: params.actor,
      });
      if (matchedNode) {
        out.travelTargetNodeId = matchedNode.id;
        out.travelTargetTitle = cleanRoomTitleForDisplay(matchedNode.title);
        return out;
      }
    }
  }

  // 2. Smart Actor / Object Target Resolution (if user didn't already pin a target)
  if (!out.targetLabel && current) {
    const roomNpcs = (params.npcs ?? []).filter((n) => n.currentNodeId === currentId);
    const roomEnemies = (current.enemies ?? []).filter((e) => !e.defeated);
    const roomPlayers = Object.values(params.participants).filter(
      (p) =>
        p.accountId !== params.actor?.accountId &&
        (p.currentNodeId || params.map?.activeNodeId) === currentId
    );
    const roomFeatures = current.features ?? [];
    const low = raw.toLowerCase();

    // Check explicit @mention or natural name match against People first, then Enemies, then Objects
    for (const npc of roomNpcs) {
      const firstWord = npc.name.split(/\s+/)[0].toLowerCase();
      if (low.includes(`@${npc.name.toLowerCase()}`) || (firstWord.length >= 3 && new RegExp(`\\b${firstWord}\\b`, 'i').test(low))) {
        out.targetLabel = npc.name;
        out.targetKind = 'npc';
        return out;
      }
    }
    for (const pl of roomPlayers) {
      const firstWord = pl.name.split(/\s+/)[0].toLowerCase();
      if (
        low.includes(`@${pl.name.toLowerCase()}`) ||
        low.includes(`@${pl.handle.toLowerCase()}`) ||
        (firstWord.length >= 3 && new RegExp(`\\b${firstWord}\\b`, 'i').test(low))
      ) {
        out.targetLabel = pl.name;
        out.targetAccountId = pl.accountId;
        out.targetKind = 'player';
        return out;
      }
    }
    for (const enemy of roomEnemies) {
      const firstWord = enemy.name.split(/\s+/)[0].toLowerCase();
      if (low.includes(`@${enemy.name.toLowerCase()}`) || (firstWord.length >= 3 && new RegExp(`\\b${firstWord}\\b`, 'i').test(low))) {
        out.targetLabel = enemy.name;
        out.targetKind = 'enemy';
        return out;
      }
    }
    for (const feat of roomFeatures) {
      const cleanName = feat.name.toLowerCase();
      if (low.includes(`@${cleanName}`) || (cleanName.length >= 4 && low.includes(cleanName))) {
        out.targetLabel = feat.name;
        out.targetKind = 'object';
        return out;
      }
    }

    // Auto-inference for existing `Say` mode: if only 1 NPC or 1 other player is present, bind automatically!
    if (params.kind === 'dialogue') {
      if (roomNpcs.length === 1 && roomPlayers.length === 0) {
        out.targetLabel = roomNpcs[0].name;
        out.targetKind = 'npc';
      } else if (roomPlayers.length === 1 && roomNpcs.length === 0) {
        out.targetLabel = roomPlayers[0].name;
        out.targetAccountId = roomPlayers[0].accountId;
        out.targetKind = 'player';
      }
    } else if (params.inCombat && roomEnemies.length > 0) {
      out.targetLabel = roomEnemies[0].name;
      out.targetKind = 'enemy';
    }
  }

  return out;
}

/**
 * Builds live `@` autocomplete items for the Composer (Actions, People here, Objects, Reachable Places).
 */
export function buildAtSuggestions(params: {
  query: string;
  map?: CampaignMap | null;
  actor?: CharacterProfile | null;
  participants: Record<string, CharacterProfile>;
  npcs?: CampaignNpc[];
}): AtSuggestionItem[] {
  const q = params.query.trim().toLowerCase();
  const current = getPlayerNode(params.map ?? undefined, params.actor);
  const currentId = current?.id;
  const items: AtSuggestionItem[] = [];
  const templateItems: AtSuggestionItem[] = [
    { id: 'act-walk', insertText: '@walk ', label: '@walk <place>', sublabel: 'Move to connected room', group: 'action', emoji: '👣' },
    { id: 'act-search', insertText: '@search ', label: '@search <spot>', sublabel: 'Loot a room container', group: 'action', emoji: '🔎' },
    { id: 'act-inspect', insertText: '@inspect ', label: '@inspect <object>', sublabel: 'Examine room features', group: 'action', emoji: '👁️' },
    { id: 'act-attack', insertText: '@attack ', label: '@attack <target>', sublabel: 'Engage a hostile', group: 'action', emoji: '⚔️' },
    { id: 'act-rest', insertText: '@rest 1 hour', label: '@rest <duration>', sublabel: 'Rest & recover', group: 'action', emoji: '☕' },
  ];

  if (current && params.map) {
    // Concrete unsearched RoomLootSpots first so `@search` and `@` are immediately actionable!
    for (const spot of (current.spots ?? []).filter((s) => !s.searched)) {
      items.push({
        id: `spot-${spot.id}`,
        insertText: `Search ${spot.name} for supplies`,
        label: `@search ${spot.name}`,
        sublabel: `Unsearched · ${spot.category}`,
        group: 'object',
        emoji: '🔎',
        targetLabel: spot.name,
      });
    }
    for (const feat of (current.features ?? []).filter((f) => !f.inspected)) {
      items.push({
        id: `ft-${feat.id}`,
        insertText: `Inspect ${feat.name}`,
        label: `@inspect ${feat.name}`,
        sublabel: 'Unchecked feature',
        group: 'object',
        emoji: '👁️',
        targetLabel: feat.name,
      });
    }
    for (const npc of (params.npcs ?? []).filter((n) => n.currentNodeId === currentId)) {
      items.push({
        id: `npc-${npc.id}`,
        insertText: `@${npc.name} `,
        label: npc.name,
        sublabel: `${npc.role} (here)`,
        group: 'actor',
        emoji: '🤝',
        targetLabel: npc.name,
      });
    }
    for (const pl of Object.values(params.participants).filter(
      (p) =>
        p.accountId !== params.actor?.accountId &&
        (p.currentNodeId || params.map?.activeNodeId) === currentId
    )) {
      items.push({
        id: `pl-${pl.accountId}`,
        insertText: `@${pl.name} `,
        label: pl.name,
        sublabel: `Player @${pl.handle} (here)`,
        group: 'actor',
        emoji: '👤',
        targetLabel: pl.name,
        targetAccountId: pl.accountId,
      });
    }
    for (const enemy of (current.enemies ?? []).filter((e) => !e.defeated)) {
      items.push({
        id: `en-${enemy.id}`,
        insertText: `@${enemy.name} `,
        label: enemy.name,
        sublabel: `Hostile (${enemy.vitality}/${enemy.maxVitality})`,
        group: 'actor',
        emoji: '💀',
        targetLabel: enemy.name,
      });
    }
    // Include direct discovered exits AND unlocked nextNodeIds when room is cleared (matches Path Unlocked!)
    const suggestedNodeIds = new Set<string>();
    for (const ex of current.exits ?? []) {
      if (!ex.discovered && !current.cleared) continue;
      const destNode = params.map.nodes.find((n) => n.id === ex.toNodeId);
      if (!destNode) continue;
      suggestedNodeIds.add(destNode.id);
      const label = destNode.visited
        ? cleanRoomTitleForDisplay(destNode.title)
        : ex.passageLabel || ex.label || 'Unknown Passage';
      const isLocked = Boolean(ex.locked && !ex.unlocked);
      items.push({
        id: `exit-${ex.toNodeId}`,
        insertText: `@walk ${label}`,
        label: isLocked ? `🔒 ${label}` : label,
        sublabel: isLocked
          ? `Locked · requires ${ex.requiredKeyName || 'key'}`
          : `1 hop · ~12m`,
        group: 'place',
        emoji: isLocked ? '🔒' : '🚪',
      });
    }
    if (current.cleared) {
      for (const nextId of current.nextNodeIds ?? []) {
        if (suggestedNodeIds.has(nextId)) continue;
        const destNode = params.map.nodes.find((n) => n.id === nextId);
        if (!destNode) continue;
        suggestedNodeIds.add(destNode.id);
        const ex = (current.exits ?? []).find((e) => e.toNodeId === nextId);
        const label = destNode.visited
          ? cleanRoomTitleForDisplay(destNode.title)
          : ex?.passageLabel || cleanRoomTitleForDisplay(destNode.title);
        items.push({
          id: `next-${nextId}`,
          insertText: `@walk ${label}`,
          label,
          sublabel: '1 hop · ~12m',
          group: 'place',
          emoji: '🚪',
        });
      }
    }
    for (const node of params.map.nodes) {
      if (node.id === currentId || !node.visited || suggestedNodeIds.has(node.id)) continue;
      const route = findShortestRoomPath(params.map, currentId!, node.id);
      if (!route || route.length < 2) continue;
      const title = cleanRoomTitleForDisplay(node.title);
      const hops = route.length - 1;
      items.push({
        id: `loc-${node.id}`,
        insertText: `@walk ${title}`,
        label: title,
        sublabel: `${hops} ${hops === 1 ? 'hop' : 'hops'} · ~${hops * 12}m`,
        group: 'place',
        emoji: '🗺️',
      });
    }
  }

  const allItems = [...items, ...templateItems];

  if (!q) return allItems.slice(0, 10);

  // When typing `@walk`, `@search`, or `@inspect`, prioritize concrete matching targets directly!
  if (/^walk(?:\s+(.*))?$/i.test(q)) {
    const placeQuery = (q.replace(/^walk\s*/i, '') || '').trim();
    const places = allItems.filter((it) => it.group === 'place');
    const matchedPlaces = placeQuery
      ? places.filter(
          (p) =>
            p.label.toLowerCase().includes(placeQuery) ||
            p.insertText.toLowerCase().includes(placeQuery)
        )
      : places;
    if (matchedPlaces.length > 0) {
      return matchedPlaces.slice(0, 10);
    }
  }
  if (/^(?:search|scavenge)(?:\s+(.*))?$/i.test(q)) {
    const spotQuery = (q.replace(/^(?:search|scavenge)\s*/i, '') || '').trim();
    const spots = allItems.filter((it) => it.id.startsWith('spot-'));
    const matchedSpots = spotQuery
      ? spots.filter((s) => s.label.toLowerCase().includes(spotQuery))
      : spots;
    if (matchedSpots.length > 0) return matchedSpots.slice(0, 8);
  }
  if (/^inspect(?:\s+(.*))?$/i.test(q)) {
    const featQuery = (q.replace(/^inspect\s*/i, '') || '').trim();
    const feats = allItems.filter((it) => it.id.startsWith('ft-'));
    const matchedFeats = featQuery
      ? feats.filter((f) => f.label.toLowerCase().includes(featQuery))
      : feats;
    if (matchedFeats.length > 0) return matchedFeats.slice(0, 8);
  }

  return allItems
    .filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.sublabel.toLowerCase().includes(q) ||
        it.insertText.toLowerCase().includes(q)
    )
    .slice(0, 10);
}

/**
 * Extracts structured `[NPC_REPLY: <Name>] "..."` direct speech lines from GM output
 * so NPCs speak in dedicated first-person reply bubbles while the GM passively narrates the scene.
 *
 * Handles BOTH multi-line (`[NPC_REPLY: Name] "speech"\n3rd-person prose`) AND same-line
 * (`[NPC_REPLY: Name] "speech" 3rd-person prose`) formats without bleeding narrator prose
 * into the NPC's speech bubble or leaking raw `[NPC_REPLY:]` tags into the GM card.
 */
export function extractNpcRepliesFromGmText(rawText: string): {
  npcReplies: ExtractedNpcReply[];
  cleanedNarrative: string;
} {
  const npcReplies: ExtractedNpcReply[] = [];
  const keptLines: string[] = [];

  for (const line of rawText.split(/\r?\n/)) {
    // Match [NPC_REPLY: Name] anywhere at start of line (or after brief prefix)
    const tagMatch = /^\s*\[NPC_REPLY:\s*([^\]]+)\]\s*(.+)\s*$/i.exec(line);
    if (tagMatch) {
      const npcName = tagMatch[1].trim();
      const rest = tagMatch[2].trim();

      // Case 1: Quoted speech followed by optional same-line 3rd-person narrator prose
      // e.g. `"My stomach has been empty..." Irena shifts her weight, glancing at the wall.`
      const quotedSplit = /^["“]([^"”]+)["”]\s*(.*)$/.exec(rest);
      if (quotedSplit) {
        const spoken = quotedSplit[1].trim();
        const trailingProse = quotedSplit[2]
          .trim()
          .replace(/^["”]+\s*/, '')
          .replace(/\s*["”]+$/, (m) => (quotedSplit[2].includes('"') && !quotedSplit[2].startsWith('"') ? '' : m))
          .trim();
        if (npcName && spoken) {
          npcReplies.push({ npcName, text: spoken });
          if (trailingProse.length > 0) {
            keptLines.push(trailingProse);
          }
          continue;
        }
      }

      // Case 2: Unquoted speech on its own line
      const spoken = rest.replace(/^["“]+|["”]+$/g, '').trim();
      if (npcName && spoken) {
        npcReplies.push({ npcName, text: spoken });
        continue;
      }
    }

    // Defensively strip any stray mid-line [NPC_REPLY: ...] marker so protocol tags never leak to UI
    const sanitizedLine = line.replace(/\[NPC_REPLY:\s*[^\]]+\]\s*/gi, '');
    keptLines.push(sanitizedLine);
  }

  return {
    npcReplies,
    cleanedNarrative: keptLines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
  };
}
