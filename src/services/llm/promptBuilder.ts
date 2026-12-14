import type {
  CharacterProfile,
  MechanicalDelta,
  RecalledMemory,
  RoundState,
  StoryEntry,
  WorldConfig,
} from '../../types/rpg';
import { getActiveMapNode } from '../rpg/campaignMap';
import { resolveWorldRuleset } from '../rpg/ruleset';
import { formatWorldClock, getDaylightPhase } from '../sim/clock';
import { formatRoomPopulationHint } from '../sim/ecosystem';
import { formatActiveGoalsForPrompt } from '../sim/goals';
import { formatRoomNpcsForPrompt } from '../sim/npcs';
import { formatExceptionOnlyStatus } from '../sim/physiology';
import { SKILL_CATALOG, SKILL_ORDER } from '../sim/skills';
import {
  getFogSafeNodeDisplay,
  getPlayerNodeId,
  getPlayerVisibleExits,
  hasActiveLightInRoom,
  inferNodeShelter,
} from '../sim/worldGraph';
import {
  isMeterVisibleToPlayer,
  resolveActiveWeatherDef,
} from '../sim/worldSchema';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface BuildPromptInput {
  world: WorldConfig;
  participants: CharacterProfile[];
  entries: StoryEntry[];
  roundState?: RoundState;
  recalledMemories?: RecalledMemory[];
  recentWindowEntries?: number;
  compactMode?: boolean;
  mode: 'respond' | 'continue';
  maxContextLength: number;
  maxLength: number;
  /** Optional 1-line surgical correction directive injected on a consistency retry. */
  correctionNote?: string;
}

export interface BuiltPrompt {
  /** Plain-text prompt for raw completion backends (AI Horde v2). */
  prompt: string;
  /** Structured chat messages for OpenAI-compatible /chat/completions backends. */
  messages: ChatMessage[];
  stopSequences: string[];
  estimatedTokens: number;
  includedEntries: number;
  recalledCount: number;
}

const CHARS_PER_TOKEN = 3.5;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/**
 * Returns a unique display label for each character so the Game Master
 * never confuses two players—even if both picked the same character name.
 */
export function buildSpeakerMap(participants: CharacterProfile[]): Map<string, string> {
  const nameCounts = new Map<string, number>();
  for (const p of participants) {
    const key = p.name.trim().toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }

  const map = new Map<string, string>();
  for (const p of participants) {
    const cleanName = p.name.trim() || p.handle.trim() || 'Adventurer';
    const isDuplicate = (nameCounts.get(cleanName.toLowerCase()) ?? 0) > 1;
    const label = isDuplicate && p.handle.trim() ? `${cleanName} (@${p.handle.trim()})` : cleanName;
    if (p.accountId) {
      map.set(`acct:${p.accountId}`, label);
    }
    if (p.peerId) {
      map.set(p.peerId, label);
    }
  }
  return map;
}

export function resolveEntrySpeaker(entry: StoryEntry, speakerMap: Map<string, string>): string {
  if (entry.authorAccountId && speakerMap.has(`acct:${entry.authorAccountId}`)) {
    return speakerMap.get(`acct:${entry.authorAccountId}`)!;
  }
  if (speakerMap.has(entry.authorPeerId)) {
    return speakerMap.get(entry.authorPeerId)!;
  }
  return entry.authorName.trim() || entry.authorHandle?.trim() || 'Adventurer';
}

function formatRollPromptTag(roll: NonNullable<StoryEntry['roll']>): string {
  const bandText = roll.band.toUpperCase();
  const diceNotation = roll.diceId || `${roll.dice.length}d${roll.sides || 6}`;
  const cat = roll.category ? ` (${roll.category})` : '';
  const faces = roll.dice.join('+');
  const callNote =
    roll.calledNumber !== undefined
      ? roll.callMatch === 'exact'
        ? ` | EXACT CALL ${roll.calledNumber}`
        : roll.callMatch === 'close'
          ? ` | Close Call ${roll.calledNumber}`
          : ` | Called ${roll.calledNumber}`
      : '';
  return `${diceNotation} Roll${cat}: ${roll.total} (${faces}) = ${bandText} (${roll.label}${callNote})`;
}

export function formatEntryForPrompt(
  entry: StoryEntry,
  speakerMap: Map<string, string>,
  compressOlderGm = false
): string {
  let body = entry.content.trim();
  const speaker = resolveEntrySpeaker(entry, speakerMap);

  switch (entry.kind) {
    case 'gm': {
      if (!body) return '';
      if (compressOlderGm && body.length > 260) {
        const sentences = body.split(/(?<=[.!?])\s+/);
        body =
          sentences.length > 2
            ? `${sentences[0]} [...] ${sentences[sentences.length - 1]}`.slice(0, 260)
            : body.slice(0, 250) + '…';
      }
      return `GM: ${body}`;
    }
    case 'dialogue': {
      if (!body) return '';
      const quoted = body.startsWith('"') && body.endsWith('"') ? body : `"${body}"`;
      if (entry.roll) {
        return `[Speech by ${speaker} | ${formatRollPromptTag(entry.roll)}]: ${quoted}`;
      }
      return `[Speech by ${speaker}]: ${quoted}`;
    }
    case 'risky_action':
    case 'action': {
      if (!body) return '';
      if (entry.roll) {
        return `[Risky Attempt by ${speaker} | ${formatRollPromptTag(entry.roll)}]: "${body}"`;
      }
      return `[Attempted Action by ${speaker}]: "${body}"`;
    }
    case 'pass':
      return `[${speaker} holds position and watches cautiously]`;
    case 'system':
      return body ? `[Scene Event: ${body}]` : '';
    case 'ooc':
      return '';
  }
}

/**
 * Formats one player's sheet using Exception-Only serialization (~35-55 tokens instead of ~300):
 * Healthy body parts, mild needs, and Lv0 skills are omitted completely so the LLM focuses only
 * on real injuries, active moodles, worn clothing, carried items, and trained skills.
 */
function formatExceptionOnlyCharacterLine(
  p: CharacterProfile,
  speakerMap: Map<string, string>,
  world?: WorldConfig
): string {
  const label =
    (p.accountId && speakerMap.get(`acct:${p.accountId}`)) ||
    speakerMap.get(p.peerId) ||
    p.name.trim() ||
    'Adventurer';
  const genderTag = p.gender === 'female' ? 'F' : p.gender === 'male' ? 'M' : '';
  const roleTag = [genderTag, p.occupation].filter(Boolean).join(', ');
  const header = roleTag ? `${label} (${roleTag})` : label;

  const chunks: string[] = [];

  if (p.body) {
    const exceptionText = formatExceptionOnlyStatus({
      body: p.body,
      needs: p.needs,
      bodyTempC: p.bodyTempC,
      gear: p.gear,
      skills: p.skills,
      customMeters: p.customMeters,
      schema: world?.schema,
    });
    if (exceptionText) {
      chunks.push(exceptionText);
    } else if (p.condition.trim().toLowerCase() !== 'healthy') {
      chunks.push(p.condition.trim());
    } else {
      chunks.push('Healthy (no injuries)');
    }
  } else {
    // Fallback for lightweight/test profiles without initialized 17-part body
    const baseParts = [`HP ${p.hp}/${p.maxHp}`];
    if (p.condition.trim() && p.condition.trim().toLowerCase() !== 'healthy') {
      baseParts.push(p.condition.trim());
    } else {
      baseParts.push('Healthy (no injuries)');
    }
    chunks.push(baseParts.join(' | '));
  }

  // Always-visible Active Custom Stat Modules (skip dormant hiddenUntilTriggered bars -> 0 tokens until active!)
  if (world?.schema?.meters && world.schema.meters.length > 0) {
    const visibleMeters = world.schema.meters.filter((m) =>
      isMeterVisibleToPlayer(m, p.customMeters?.[m.id], world.worldFlags)
    );
    if (visibleMeters.length > 0) {
      const modBits = visibleMeters.map((m) => {
        const val = Math.round(p.customMeters?.[m.id] ?? m.initial);
        return `${m.label}[${m.id}]=${val}/${m.max}`;
      });
      chunks.push(`Modules: ${modBits.join(', ')}`);
    }
  }

  // Carried pack items (non-worn, compact comma list with stack counts & empty/broken tags only)
  const carried =
    p.gear && p.gear.length > 0
      ? p.gear
          .filter((g) => !(g.equipped && g.clothing))
          .map((g) => {
            const qty = g.uses !== undefined && g.uses > 1 ? `×${g.uses}` : '';
            const stateTag =
              g.kind === 'light' && g.equipped
                ? '[ON]'
                : g.kind === 'light' && g.lightMinutes === 0
                  ? '[dead]'
                  : typeof g.condition === 'number' && g.condition < 40
                    ? '[worn]'
                    : '';
            return `${g.name}${qty}${stateTag ? ` ${stateTag}` : ''}`;
          })
      : p.inventory;
  if (carried.length > 0) {
    const maxItems = 10;
    const shown = carried.slice(0, maxItems);
    const extra = carried.length - shown.length;
    chunks.push(`Pack: ${shown.join(', ')}${extra > 0 ? ` (+${extra} misc)` : ''}`);
  } else {
    chunks.push('Pack: none (unarmed)');
  }

  // Only list trained skills (Lv >= 1)
  if (p.skills) {
    const trained = SKILL_ORDER.filter((id) => (p.skills?.[id]?.level ?? 0) > 0).map(
      (id) => `${SKILL_CATALOG[id].shortLabel} ${p.skills![id].level}`
    );
    if (trained.length > 0) {
      chunks.push(`Skills: ${trained.join(', ')}`);
    }
  }

  if (p.traits && p.traits.length > 0) {
    chunks.push(
      `Traits: ${p.traits.map((t) => `${t.kind === 'strength' ? '+' : '-'}${t.name}`).join(', ')}`
    );
  }

  const bio = p.persona.trim() ? ` — ${p.persona.trim().slice(0, 90)}` : '';
  return `- ${header}${chunks.length > 0 ? ` | ${chunks.join(' | ')}` : ''}${bio}`;
}

/**
 * Tier 1 — STATIC KV-CACHEABLE SYSTEM PROMPT (Top of prompt).
 * Contains only campaign-static rules, setting, and pinned lore so inference engines
 * (AI Horde koboldcpp, OpenRouter, local ONNX) reuse the KV cache across turns!
 */
export function buildStaticSystemContext(
  world: WorldConfig,
  compactMode = false
): string {
  const ruleset = resolveWorldRuleset(world);
  const parts: string[] = [
    world.gmInstructions.trim(),
    '',
    `Campaign: ${world.title.trim() || 'Untitled Campaign'} (${ruleset.genre}, ${
      ruleset.magicAllowed ? 'magic allowed' : 'no magic'
    })`,
    `Setting: ${world.setting.trim()}`,
  ];

  if (world.campaignMap?.goalSummary) {
    parts.push(`Campaign Goal: ${world.campaignMap.goalSummary}`);
  }

  // WorldSchema static definitions (KV-cached at top; 0 tokens for UI icons/SVGs/startup pools)
  const schema = world.schema;
  if (schema) {
    if (schema.gmPersona) {
      parts.push(
        `GM Storyteller: ${schema.gmPersona.name} (${schema.gmPersona.style}) — ${schema.gmPersona.demeanor}`
      );
    }
    if (schema.contentTone) {
      parts.push(
        `Content Tone: ${
          schema.contentTone === 'mature_18'
            ? 'Mature 18+ sandbox (adult social/romantic themes allowed within consent)'
            : schema.contentTone
        }`
      );
    }
    if (schema.lootLore) {
      parts.push(`Item & Loot Palette: ${schema.lootLore}`);
    }
    if (schema.geography.regionAnchor) {
      const geoBits = [
        `Region: ${schema.geography.regionAnchor}`,
        schema.geography.allowedPlaceTypes.length > 0
          ? `Allowed places: ${schema.geography.allowedPlaceTypes.join(', ')}`
          : '',
        schema.geography.forbiddenMotifs.length > 0
          ? `Forbidden: ${schema.geography.forbiddenMotifs.join(', ')}`
          : '',
      ].filter(Boolean);
      parts.push(`Geography Boundary: ${geoBits.join(' | ')}`);
    }
    if (schema.meters.length > 0) {
      const meterDefs = schema.meters
        .map((m) => `${m.id} ("${m.label}", ${m.min}-${m.max}: ${m.description})`)
        .join('; ');
      parts.push(`Scenario Meters: ${meterDefs}`);
    }
    if (schema.afflictions.toneHint) {
      parts.push(`Injury/Affliction Tone: ${schema.afflictions.toneHint}`);
    }
    const enabledRules = schema.rules.filter((r) => r.enabled).slice(0, 12);
    if (enabledRules.length > 0) {
      parts.push(`WORLD LAWS: ${enabledRules.map((r) => r.name).join('; ')}`);
    }
    if (schema.inhabitants && schema.inhabitants.length > 0) {
      const friendlies = schema.inhabitants
        .filter((i) => i.faction === 'friendly' || i.faction === 'neutral')
        .slice(0, 6)
        .map((i) => `${i.name} (${i.role || i.faction})`)
        .join(', ');
      const hostiles = schema.inhabitants
        .filter((i) => i.faction === 'enemy' || i.faction === 'boss')
        .slice(0, 6)
        .map((i) => `${i.name}${i.faction === 'boss' ? ' [BOSS]' : ''}`)
        .join(', ');
      const castBits = [
        friendlies ? `Friendlies/Neutrals: ${friendlies}` : '',
        hostiles ? `Hostiles/Bestiary: ${hostiles}` : '',
      ].filter(Boolean);
      if (castBits.length > 0) {
        parts.push(`Regional Inhabitants: ${castBits.join(' | ')}`);
      }
    }
  }

  if (world.memoryNotes.trim()) {
    const notes = compactMode
      ? world.memoryNotes.trim().slice(0, 380)
      : world.memoryNotes.trim();
    parts.push('', 'Story memory:', notes);
  }

  parts.push(
    '',
    'Rules: Bracketed player entries are attempted actions only. Characters may ONLY use the items, worn gear, skills, and discovered features listed in LIVE WORLD TRUTH — never invent unowned weapons, magic, or undiscovered exits. Honor every settled mechanical outcome, address every occupied room and active player by name, and never repeat headers or meta notes.'
  );

  return parts.join('\n');
}

/**
 * Tier 3 — DYNAMIC LIVE WORLD TRUTH & SETTLED LEDGER (Bottom of prompt for recency focus + KV cache hits).
 * Groups split-party players by occupied room, hides undiscovered exits/keys strictly,
 * and serializes only abnormal physical/survival states.
 */
export function buildLiveWorldTruthBlock(params: {
  world: WorldConfig;
  participants: CharacterProfile[];
  speakerMap: Map<string, string>;
  roundState?: RoundState;
  recalledMemories?: RecalledMemory[];
  recentDeltas: MechanicalDelta[];
  newSurvivorArrivalNote?: string | null;
  compactMode?: boolean;
}): string {
  const {
    world,
    participants,
    speakerMap,
    roundState,
    recalledMemories,
    recentDeltas,
    newSurvivorArrivalNote,
    compactMode = false,
  } = params;

  const lines: string[] = ['LIVE WORLD TRUTH:'];
  if (world.worldFlags && world.worldFlags.length > 0) {
    lines.push(`Active World Flags: ${world.worldFlags.slice(0, 10).join(', ')}`);
  }
  const daylight = getDaylightPhase(world.clock);
  const weather = world.weather;
  const customWeatherDef = resolveActiveWeatherDef(weather, world.schema);
  const clockStr = formatWorldClock(world.clock);
  const weatherStr = customWeatherDef
    ? `${customWeatherDef.label} — ${customWeatherDef.description} (${weather?.ambientTempC.toFixed(0) ?? 17}°C)`
    : weather
      ? `${weather.kind} (${weather.ambientTempC.toFixed(0)}°C, wind ${weather.wind}%)`
      : 'overcast';

  lines.push(
    `- Clock & Climate: ${clockStr} (${daylight}) | Weather: ${weatherStr}${
      world.gameMode === 'round_robin' && roundState ? ` | Round ${roundState.roundNumber}` : ''
    }`
  );

  // Split-party room grouping: ONLY serialize rooms that currently have at least one player!
  const map = world.campaignMap;
  const partMap: Record<string, CharacterProfile> = {};
  for (const p of participants) partMap[p.accountId] = p;

  if (map && map.nodes.length > 0 && participants.length > 0) {
    const byNode = new Map<string, CharacterProfile[]>();
    for (const p of participants) {
      const nid = getPlayerNodeId(map, p);
      const list = byNode.get(nid) ?? [];
      list.push(p);
      byNode.set(nid, list);
    }

    const isSplitParty = byNode.size > 1;
    if (isSplitParty) {
      lines.push(
        `- SPLIT PARTY (${byNode.size} separate rooms — narrate one brief paragraph per occupied room; players in different rooms cannot hand items or hear whispers directly)`
      );
    }

    for (const [nodeId, roomPlayers] of byNode.entries()) {
      const node = map.nodes.find((n) => n.id === nodeId);
      if (!node) continue;
      const light = hasActiveLightInRoom(partMap, node, daylight);
      const shelter = inferNodeShelter(node);
      const roofIntact = node.roofIntact !== false;
      const shelterTag =
        shelter === 'indoor_sealed'
          ? roofIntact
            ? 'INDOOR (intact roof & walls — DRY, outdoor rain/wind stays outside)'
            : 'INDOOR (BREACHED ROOF — rain drips inside)'
          : shelter === 'covered_open'
            ? 'COVERED ROOF (overhead canopy blocks rain, open sides exposed to wind/cold)'
            : 'OUTDOOR (open sky — directly exposed to rain & wind)';
      const envTags = [
        shelterTag,
        node.windowsBroken ? 'BROKEN WINDOWS (drafty)' : '',
        node.heatSource ? 'HEATED' : '',
        light.isDark ? (light.hasLight ? 'DARK (lit by torch/flashlight)' : 'PITCH DARK (needs light)') : '',
        (node.noiseLevel ?? 0) >= 25 ? `NOISE ${node.noiseLevel}%` : '',
        node.cleared ? 'ROOM CLEARED' : '',
      ].filter(Boolean);

      lines.push(
        `- ROOM [${node.title} · ${envTags.join(' | ')}]: ${node.summary}`
      );

      if (node.roomFacts && node.roomFacts.length > 0) {
        lines.push(`  Settled room facts: ${node.roomFacts.join('; ')}`);
      }

      // Strictly ONLY discovered exits & visited backtracks — fogged exits use passageLabel ONLY (NEVER spoil unvisited room names!)
      const visibleExits = getPlayerVisibleExits(map, node.id);
      if (visibleExits.length > 0) {
        const exitList = visibleExits
          .map((ex) => {
            const fog = getFogSafeNodeDisplay(ex.targetNode, ex);
            const lockTag =
              ex.locked && !ex.unlocked
                ? ` [LOCKED: needs ${ex.requiredKeyName || 'key'}]`
                : ex.isBacktrack
                  ? ' [visited]'
                  : !fog.revealed
                    ? ' [unexplored — do NOT name destination]'
                    : '';
            return `${fog.title}${lockTag}`;
          })
          .join(', ');
        lines.push(`  Known exits: ${exitList}`);
      }

      const uncheckedCount = (node.features ?? []).filter((f) => !f.inspected).length;
      if (uncheckedCount > 0) {
        lines.push(
          `  Unsearched features (${uncheckedCount}): ${(node.features ?? [])
            .filter((f) => !f.inspected)
            .map((f) => f.name)
            .join(', ')} (do NOT reveal hidden exits or planted keys until inspected)`
        );
      }

      const activeEnemies = (node.enemies ?? []).filter((e) => !e.defeated);
      if (activeEnemies.length > 0) {
        lines.push(
          `  Active hostiles: ${activeEnemies
            .map(
              (e) =>
                `${e.name} (Vit ${e.vitality}/${e.maxVitality}${
                  e.intent ? `, Intent: ${e.intent.label}` : ''
                }${e.stance && e.stance !== 'aggressive' ? `, ${e.stance.toUpperCase()}` : ''})`
            )
            .join(', ')}`
        );
      }

      const corpses = (node.corpses ?? []).filter((c) => c.loot.length > 0);
      if (corpses.length > 0) {
        lines.push(
          `  Fallen survivors here: ${corpses.map((c) => `${c.characterName} (${c.loot.length} items)`).join(', ')}`
        );
      }

      // Room-scoped NPCs & Traders ONLY (unvisited NPCs in other rooms cost 0 tokens!)
      const roomNpcLines = formatRoomNpcsForPrompt(world.npcs, node.id, world.schema?.currency);
      for (const npcLine of roomNpcLines) {
        lines.push(npcLine);
      }

      if (roomPlayers.length >= 2) {
        lines.push(`  Co-op presence: ${roomPlayers.map((p) => p.name).join(' & ')} are together here.`);
      }
    }
  } else if (world.location.trim()) {
    lines.push(`- Location: ${world.location.trim()}`);
    if (world.sceneThreat.trim()) {
      lines.push(`- Threat: ${world.sceneThreat.trim()}`);
    }
    if (world.npcs && world.npcs.length > 0) {
      const npcList = world.npcs
        .slice(0, 5)
        .map(
          (n) =>
            `${n.name} (${n.alive ? (n.relationshipStage ? `${n.relationshipStage.toUpperCase()}/${n.stance.toUpperCase()}` : n.stance.toUpperCase()) : 'DECEASED'}${n.note ? ` — ${n.note}` : ''})`
        )
        .join('; ');
      lines.push(`- Known NPCs: ${npcList}`);
    }
    const popHint = formatRoomPopulationHint(
      getActiveMapNode(world.campaignMap),
      world.clock?.hour ?? 10
    );
    if (popHint) {
      lines.push(`- Local Activity: ${popHint}`);
    }
  }

  if (participants.length > 0) {
    lines.push(
      `Party roster (${participants.length} human player${participants.length === 1 ? '' : 's'}):`
    );
    for (const p of participants) {
      lines.push(formatExceptionOnlyCharacterLine(p, speakerMap, world));
    }
  }

  if (newSurvivorArrivalNote) {
    lines.push(`- NEW SURVIVOR ARRIVAL: ${newSurvivorArrivalNote}`);
  }

  if (recalledMemories && recalledMemories.length > 0) {
    const limited = compactMode ? recalledMemories.slice(0, 2) : recalledMemories.slice(0, 3);
    lines.push('Recalled earlier events:');
    for (const mem of limited) {
      const tag = mem.roundNumber !== undefined ? `[R${mem.roundNumber}] ` : '[Earlier] ';
      lines.push(`- ${tag}${mem.text.replace(/\n+/g, ' ').slice(0, compactMode ? 180 : 280)}`);
    }
  }

  if (world.combat?.active) {
    lines.push(
      `- ACTIVE COMBAT (Round ${world.combat.round}): Narrate tactical combat blow-by-blow; respect guarding allies and telegraphed enemy intent.`
    );
  }

  const goalsBlock = formatActiveGoalsForPrompt(world.goals ?? world.schema?.goals);
  if (goalsBlock) {
    lines.push(goalsBlock);
  }

  if (recentDeltas.length > 0) {
    lines.push('SETTLED THIS TURN (MUST HONOR — NEVER contradict these engine outcomes):');
    for (const d of recentDeltas) {
      lines.push(`- ${d.actorName}: ${d.summary}`);
      if (d.sceneEvent) {
        lines.push(`- Scene Event: ${d.sceneEvent}`);
      }
    }
  }

  return lines.join('\n');
}

/**
 * Backward-compatible helper returning combined static + dynamic context for inspections & tests.
 */
export function buildSystemContext(
  world: WorldConfig,
  participants: CharacterProfile[],
  speakerMap: Map<string, string>,
  roundState?: RoundState,
  recalledMemories?: RecalledMemory[],
  compactMode = false,
  recentDeltas: MechanicalDelta[] = []
): string {
  const staticTop = buildStaticSystemContext(world, compactMode);
  const liveTruth = buildLiveWorldTruthBlock({
    world,
    participants,
    speakerMap,
    roundState,
    recalledMemories,
    recentDeltas,
    compactMode,
  });
  return `${staticTop}\n\n${liveTruth}`;
}

export function buildRpgPrompt({
  world,
  participants,
  entries,
  roundState,
  recalledMemories = [],
  recentWindowEntries,
  compactMode = false,
  mode,
  maxContextLength,
  maxLength,
  correctionNote,
}: BuildPromptInput): BuiltPrompt {
  const speakerMap = buildSpeakerMap(participants);

  // Collect deterministic deltas & any new-survivor arrival events since the last GM message
  let lastGmIdx = -1;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].kind === 'gm') {
      lastGmIdx = i;
      break;
    }
  }
  const recentDeltas: MechanicalDelta[] = [];
  let newSurvivorArrivalNote: string | null = null;
  for (let i = lastGmIdx + 1; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.deltas && entry.deltas.length > 0) {
      recentDeltas.push(...entry.deltas);
    }
    if (entry.kind === 'system' && /NEW SURVIVOR ARRIVAL/i.test(entry.content)) {
      newSurvivorArrivalNote = entry.content;
    }
  }

  // KV-Cache-Friendly Layout:
  // Static rules + campaign setting stay at the top (`system`), while rapidly changing
  // clock/wounds/rooms/settled ledger sit right at the bottom for both cache reuse & recency focus!
  const staticSystemContext = buildStaticSystemContext(world, compactMode);
  const liveWorldTruth = buildLiveWorldTruthBlock({
    world,
    participants,
    speakerMap,
    roundState,
    recalledMemories,
    recentDeltas,
    newSurvivorArrivalNote,
    compactMode,
  });

  const partyNames = participants
    .map(
      (p) =>
        (p.accountId && speakerMap.get(`acct:${p.accountId}`)) ||
        speakerMap.get(p.peerId) ||
        p.name.trim()
    )
    .filter(Boolean);
  const multiActorNote =
    partyNames.length > 1
      ? ` React to all active players (${partyNames.join(', ')}) in their respective rooms.`
      : '';

  const hasNewWound = recentDeltas.some((d) => /wound|bleed|laceration|embedded|fracture|burn|bite/i.test(d.summary));
  const woundFlavorHint = hasNewWound
    ? ' A fresh wound landed this turn — include WOUND_DETAIL: PartId | Vivid Clinical Name | lodged object or none inside DIRECTOR:.'
    : '';

  // First-person Say dialogue targeting an NPC -> emit dedicated [NPC_REPLY: <Name>] "..." + brief passive scene prose
  const latestDialogueEntry = [...entries.slice(lastGmIdx + 1)]
    .reverse()
    .find((e) => e.kind === 'dialogue' && e.targetLabel && !e.targetAccountId);
  const directedSpeechHint = latestDialogueEntry?.targetLabel
    ? ` ${latestDialogueEntry.authorName} spoke directly to "${latestDialogueEntry.targetLabel}" — start your response with [NPC_REPLY: ${latestDialogueEntry.targetLabel}] "<their direct first-person spoken reply>" on its own line, then write 1 brief passive paragraph of body language and ambient scene.`
    : '';

  const occupiedNodeIds = new Set(
    participants.map((p) => getPlayerNodeId(world.campaignMap, p))
  );
  const occupiedNodes = (world.campaignMap?.nodes ?? []).filter((n) => occupiedNodeIds.has(n.id));
  const allOccupiedCleared =
    occupiedNodes.length > 0 && occupiedNodes.every((n) => Boolean(n.cleared));
  const activeNode = occupiedNodes[0] ?? getActiveMapNode(world.campaignMap);
  const turnsInRoom = world.scene?.turnsInRoom ?? 0;
  const pacingHint = allOccupiedCleared
    ? ' Current room is CLEARED — spotlight the discovered exits forward, resting, or scouting; do NOT stall on the cleared objective.'
    : turnsInRoom >= 2
      ? ` The party has spent ${turnsInRoom} turns in "${activeNode?.title || world.location}" — escalate concrete environmental consequences (shelter, darkness, noise, or enemy movement) without lecturing.`
      : ' Keep physical continuity tight (shelter/roof, light, injuries, and ONLY owned items).';

  const hasCustomMeters = Boolean(world.schema?.meters && world.schema.meters.length > 0);
  const hasCustomWeathers = Boolean(world.schema?.weathers && world.schema.weathers.length > 0);
  const meterIdsHint = hasCustomMeters
    ? `METER: Actor|${world.schema!.meters.map((m) => m.id).slice(0, 4).join('/')}|-15..+15|reason`
    : '';
  const extraDirectorTags = [
    meterIdsHint,
    hasCustomWeathers ? 'WEATHER:' : '',
  ]
    .filter(Boolean)
    .join(', ');

  // Slim per-turn format anchor (full schema lives once in the KV-cached static system prompt!)
  const schemaReminder = ` End with CHOICES: (2 grounded moves using ONLY owned gear + 1 "[SAFE] Open-ended:" hook) and optional DIRECTOR: only if state changed${
    extraDirectorTags ? ` (${extraDirectorTags}, ROOM_FACT:)` : ' (ROOM_FACT:)'
  }.`;

  const latestInChar = entries
    .filter((e) => e.kind !== 'ooc' && e.content.trim().length > 0)
    .slice(-1)[0];
  const isRoomArrival = Boolean(
    latestInChar?.kind === 'system' && /\bmoved to\b/i.test(latestInChar.content)
  );
  const lastGmTail =
    mode === 'continue' && latestInChar?.kind === 'gm'
      ? latestInChar.content.trim().slice(-140)
      : null;

  const correctionLine = correctionNote?.trim()
    ? ` CORRECTION (CRITICAL): ${correctionNote.trim()}`
    : '';

  const roundDirective =
    mode === 'continue' && lastGmTail
      ? `The previous GM narration cut off at: "...${lastGmTail}". Continue seamlessly from those exact words WITHOUT repeating earlier sentences.${woundFlavorHint}${correctionLine}${schemaReminder}`
      : isRoomArrival
        ? `ROOM ARRIVAL: Describe the party stepping into "${activeNode?.title || world.location}" for the first time in 2 concise, vivid paragraphs grounded in its exact shelter, lighting, and active threats.${multiActorNote}${pacingHint}${woundFlavorHint}${correctionLine}${schemaReminder}`
        : mode === 'continue'
          ? `Continue narrating the scene directly in-world as GM in 2 concise paragraphs without acting for any player.${multiActorNote}${pacingHint}${woundFlavorHint}${correctionLine}${schemaReminder}`
          : world.gameMode === 'round_robin' && roundState
            ? `Resolve Round ${roundState.roundNumber} in 2 concise, vivid in-world paragraphs honoring every settled fact and dice roll result, then set up the immediate physical situation for Round ${roundState.roundNumber + 1}.${multiActorNote}${pacingHint}${woundFlavorHint}${directedSpeechHint}${correctionLine}${schemaReminder}`
            : `Respond directly in-world in 2 concise, vivid paragraphs to the latest player actions and dialogue.${multiActorNote}${pacingHint}${woundFlavorHint}${directedSpeechHint}${correctionLine}${schemaReminder}`;

  const header = `${staticSystemContext}\n\nRecent story:\n`;
  const footer = `\n\n${liveWorldTruth}\n\n[${roundDirective}]\nGM:`;

  // Compact mode keeps context small (~1250 tokens) so <7B Fast Mode & small local ONNX stay focused
  const effectiveContextCap = compactMode
    ? Math.min(maxContextLength, 1250)
    : recentWindowEntries && recentWindowEntries > 0
      ? Math.min(maxContextLength, 2800)
      : maxContextLength;

  const effectiveWindow = compactMode
    ? Math.min(recentWindowEntries || 4, 4)
    : recentWindowEntries;

  const promptTokenBudget = Math.max(420, effectiveContextCap - maxLength - 180);
  const maxPromptChars = Math.floor(promptTokenBudget * CHARS_PER_TOKEN);
  const historyBudgetChars = Math.max(420, maxPromptChars - header.length - footer.length);

  // Exclude OOC banter so player strategy chat never contaminates narration
  const inCharacterAll = entries.filter(
    (e) => e.kind !== 'ooc' && (e.kind === 'pass' || e.content.trim().length > 0)
  );

  const inCharacterWindow =
    effectiveWindow && effectiveWindow > 0 && inCharacterAll.length > effectiveWindow
      ? inCharacterAll.slice(-effectiveWindow)
      : inCharacterAll;

  // Room-Boundary + Asymmetric History Compression:
  // Aggressively compress entries from *previous* rooms before the latest room-travel boundary
  // so old-room weather/hazards don't bleed into the newly entered room!
  let latestTravelIdx = -1;
  for (let i = inCharacterWindow.length - 1; i >= 0; i -= 1) {
    if (inCharacterWindow[i].kind === 'system' && /\bmoved to\b/i.test(inCharacterWindow[i].content)) {
      latestTravelIdx = i;
      break;
    }
  }

  let gmSeenFromEnd = 0;
  const formattedReversed: { entry: StoryEntry; line: string }[] = [];
  for (let i = inCharacterWindow.length - 1; i >= 0; i -= 1) {
    const entry = inCharacterWindow[i];
    let compressGm = false;
    if (entry.kind === 'gm') {
      gmSeenFromEnd += 1;
      compressGm = gmSeenFromEnd > 2 || (latestTravelIdx >= 0 && i < latestTravelIdx);
    }
    const line = formatEntryForPrompt(entry, speakerMap, compressGm);
    if (line.length > 0) {
      formattedReversed.push({ entry, line });
    }
  }
  const formattedPairs = formattedReversed.reverse();

  const selected: { entry: StoryEntry; line: string }[] = [];
  let usedChars = 0;

  for (let i = formattedPairs.length - 1; i >= 0; i -= 1) {
    const item = formattedPairs[i];
    const cost = item.line.length + 2;
    if (selected.length > 0 && usedChars + cost > historyBudgetChars) {
      break;
    }
    selected.push(item);
    usedChars += cost;
  }

  selected.reverse();

  // 1. Plain-text prompt (AI Horde raw completion fallback)
  const prompt = `${header}${selected.map((s) => s.line).join('\n\n')}${footer}`;

  // 2. Structured Chat Messages (OpenAI-compatible / AI Horde OAI SSE / Local ONNX)
  // Static `system` stays cacheable across turns; `liveWorldTruth` sits in the final `user` turn!
  const messages: ChatMessage[] = [{ role: 'system', content: staticSystemContext }];
  let pendingUserLines: string[] = [];

  const flushUserLines = () => {
    if (pendingUserLines.length > 0) {
      messages.push({ role: 'user', content: pendingUserLines.join('\n') });
      pendingUserLines = [];
    }
  };

  for (const { entry, line } of selected) {
    if (entry.kind === 'gm') {
      flushUserLines();
      messages.push({ role: 'assistant', content: entry.content.trim() });
    } else {
      pendingUserLines.push(line);
    }
  }
  flushUserLines();

  const finalTurnPayload = `${liveWorldTruth}\n\n${roundDirective}`;

  if (mode === 'continue') {
    messages.push({
      role: 'user',
      content: finalTurnPayload,
    });
  } else if (messages[messages.length - 1]?.role === 'user') {
    messages[messages.length - 1] = {
      role: 'user',
      content: `${messages[messages.length - 1].content}\n\n${finalTurnPayload}`,
    };
  } else {
    messages.push({
      role: 'user',
      content: finalTurnPayload,
    });
  }

  const stopSet = new Set<string>([
    '\n###',
    '\nPlayer:',
    '\nUser:',
    '\n[Attempted Action',
    '\nLIVE WORLD TRUTH:',
    '\nParty roster',
    '\nStory memory:',
  ]);
  for (const label of speakerMap.values()) {
    const clean = label.trim();
    if (clean) {
      stopSet.add(`\n${clean}:`);
      stopSet.add(`\n${clean} says:`);
    }
  }

  return {
    prompt,
    messages,
    stopSequences: Array.from(stopSet).slice(0, 12),
    estimatedTokens: estimateTokens(prompt),
    includedEntries: selected.length,
    recalledCount: recalledMemories.length,
  };
}

export function buildDigestPrompt(
  world: WorldConfig,
  participants: CharacterProfile[],
  entries: StoryEntry[]
): { prompt: string; messages: ChatMessage[] } {
  const speakerMap = buildSpeakerMap(participants);
  const ic = entries
    .filter((e) => e.kind !== 'ooc')
    .slice(-28)
    .map((e) => formatEntryForPrompt(e, speakerMap))
    .filter(Boolean)
    .join('\n');

  const system =
    'You are an RPG archivist. Compress the existing memory notes and recent story chronicle into 5 to 8 concise bullet points capturing concrete physical facts, discovered keys/routes, injuries, NPC stances, and survival goals. Return ONLY the bullet points starting with "- ".';

  const user = `Campaign: ${world.title}
Existing Memory:
${world.memoryNotes.trim() || '(none)'}

Recent Chronicle:
${ic || '(no entries yet)'}`;

  return {
    prompt: `${system}\n\n${user}\n\nUpdated Memory Bullets:\n- `,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };
}
