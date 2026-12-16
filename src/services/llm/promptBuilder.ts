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
import { BODY_PART_CATALOG } from '../sim/body';
import { formatWorldClock, getDaylightPhase, getLunarPhaseInfo } from '../sim/clock';
import { formatRoomPopulationHint } from '../sim/ecosystem';
import { formatActiveGoalsForPrompt } from '../sim/goals';
import { formatRoomNpcsForPrompt } from '../sim/npcs';
import { formatExceptionOnlyStatus } from '../sim/physiology';
import { formatMetabolismSensoryCue } from '../sim/metabolism';
import { formatSafehouseForPrompt, getActiveFacilityCatalog } from '../sim/safehouse';
import { SKILL_CATALOG, SKILL_ORDER } from '../sim/skills';
import { formatSpatialProjectionForPrompt } from '../sim/spatialWorld';
import {
  getFogSafeNodeDisplay,
  getPlayerNodeId,
  getPlayerVisibleExits,
  hasActiveLightInRoom,
  inferNodeShelter,
} from '../sim/worldGraph';
import {
  NARRATOR_VOICE_PRESETS,
  isMeterVisibleToPlayer,
  resolveActiveWeatherDef,
} from '../sim/worldSchema';
import {
  getNpcMoodForActor,
  getNpcTrustForActor,
  isNpcNameKnownByActor,
} from '../sim/socialFeelings';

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
  const cat = roll.category ? `${roll.category}, ` : '';
  const bandPhrase =
    roll.band === 'miss'
      ? 'failed — tangible setback'
      : roll.band === 'mixed'
        ? 'partial success — succeeds at a cost'
        : roll.band === 'crit'
          ? 'breakthrough — decisive advantage'
          : 'clean success';
  return `Outcome: ${cat}${bandPhrase}`;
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
      if (compressOlderGm && body.length > 180) {
        const sentences = body.split(/(?<=[.!?])\s+/);
        body =
          sentences.length > 2
            ? `${sentences[0]} [...] ${sentences[sentences.length - 1]}`.slice(0, 180)
            : body.slice(0, 175) + '…';
      }
      return `Narrator: ${body}`;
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
        return `[Action by ${speaker} | ${formatRollPromptTag(entry.roll)}]: "${body}"`;
      }
      return `[Action by ${speaker}]: "${body}"`;
    }
    case 'pass':
      return `[${speaker} holds position and watches cautiously]`;
    case 'system':
      return body ? `[World Event: ${body}]` : '';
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
      chunks.push('UNINJURED (0 wounds — DO NOT narrate cuts, bleeding, or bandaging)');
    }
  } else {
    // Fallback for lightweight/test profiles without initialized 17-part body
    const baseParts = [`HP ${p.hp}/${p.maxHp}`];
    if (p.condition.trim() && p.condition.trim().toLowerCase() !== 'healthy') {
      baseParts.push(p.condition.trim());
    } else {
      baseParts.push('UNINJURED (0 wounds — DO NOT narrate cuts, bleeding, or bandaging)');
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

  // Only list trained core & scenario custom skills (Lv >= 1)
  const trainedSkills: string[] = [];
  if (p.skills) {
    for (const id of SKILL_ORDER) {
      if ((p.skills[id]?.level ?? 0) > 0) {
        trainedSkills.push(`${SKILL_CATALOG[id].shortLabel} ${p.skills[id].level}`);
      }
    }
  }
  if (p.customSkills) {
    for (const [cid, prog] of Object.entries(p.customSkills)) {
      if (prog && prog.level > 0) {
        const def = world?.schema?.skills?.find((s) => s.id === cid);
        trainedSkills.push(`${def?.shortLabel || def?.label || cid} ${prog.level}`);
      }
    }
  }
  if (trainedSkills.length > 0) {
    chunks.push(`Skills: ${trainedSkills.join(', ')}`);
  }

  if (p.entryAfflictions && p.entryAfflictions.length > 0) {
    chunks.push(`Setbacks: ${p.entryAfflictions.map((a) => a.label).join(', ')}`);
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
    'PROSE & SPATIAL LAW: (1) ONLY narrate NPCs/enemies explicitly listed inside a player’s [ROOM: ...] block—NEVER teleport off-screen NPCs or blend split-party rooms. (2) NEVER invent loot pickups, healing, or bandage/antibiotic applications not listed in SETTLED THIS TURN. (3) Write natural, diegetic 3rd-person fiction—refer to worn gear and props in natural lowercase (e.g. "his heavy fur jacket", "the bathroom cabinet", NOT Title-Cased inventory IDs), and express wounds, fever, stress, and hunger through physical sensation rather than reciting raw numbers like "15/100".',
  ];

  if (world.campaignMap?.goalSummary) {
    parts.push(`Campaign Goal: ${world.campaignMap.goalSummary}`);
  }

  // WorldSchema static definitions (KV-cached at top; 0 tokens for UI icons/SVGs/startup pools)
  const schema = world.schema;
  if (schema) {
    if (schema.narratorVoice) {
      const voiceText =
        schema.narratorVoice.presetId === 'custom' && schema.narratorVoice.customPrompt?.trim()
          ? schema.narratorVoice.customPrompt.trim()
          : (NARRATOR_VOICE_PRESETS.find((v) => v.id === schema.narratorVoice?.presetId)?.instruction ??
            NARRATOR_VOICE_PRESETS[0].instruction);
      parts.push(`NARRATOR VOICE (MANDATORY): ${voiceText}`);
    }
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
        schema.geography.forbiddenMotifs.length > 0
          ? `Forbidden: ${schema.geography.forbiddenMotifs.slice(0, 8).join(', ')}`
          : '',
      ].filter(Boolean);
      parts.push(`Geography: ${geoBits.join(' | ')}`);
    }
    if (schema.meters.length > 0) {
      const meterIds = schema.meters
        .map((m) => `${m.id}(${m.label})`)
        .join(', ');
      parts.push(`Scenario Meters: ${meterIds}`);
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
    'Rules: Bracketed player lines are attempted actions only. Use ONLY items, gear, skills, NPCs, and exits in LIVE WORLD TRUTH. Honor every settled outcome, address every occupied location, and never echo headers, dice math, or "What do you do?".'
  );

  return parts.join('\n');
}

/**
 * 1-Hop Peripheral Radar (max 3 concise lines, 0 tokens when empty):
 * Surfaces adjacent scheduled NPCs, approaching pursuers, and nearby noise without spoiling unvisited rooms.
 */
function buildPeripheralRadarLines(
  world: WorldConfig,
  occupiedNodeIds: Set<string>,
  participants: CharacterProfile[] = []
): string[] {
  const map = world.campaignMap;
  if (!map || map.nodes.length === 0 || occupiedNodeIds.size === 0) return [];

  const nodeById = new Map(map.nodes.map((n) => [n.id, n]));
  const adjacentInfo = new Map<string, { label: string; visited: boolean }>();

  for (const occId of occupiedNodeIds) {
    const visibleExits = getPlayerVisibleExits(map, occId);
    for (const ex of visibleExits) {
      if (occupiedNodeIds.has(ex.targetNode.id)) continue;
      const fog = getFogSafeNodeDisplay(ex.targetNode, ex);
      adjacentInfo.set(ex.targetNode.id, {
        label: fog.revealed ? ex.targetNode.title : `past ${fog.title}`,
        visited: fog.revealed,
      });
    }
    const occNode = nodeById.get(occId);
    for (const nextId of occNode?.nextNodeIds ?? []) {
      if (occupiedNodeIds.has(nextId) || adjacentInfo.has(nextId)) continue;
      const target = nodeById.get(nextId);
      if (target) {
        adjacentInfo.set(nextId, {
          label: target.visited ? target.title : 'an adjacent passage',
          visited: Boolean(target.visited),
        });
      }
    }
    // Reverse edges so pursuers coming from behind are detected
    for (const candidate of map.nodes) {
      if (occupiedNodeIds.has(candidate.id) || adjacentInfo.has(candidate.id)) continue;
      if ((candidate.nextNodeIds ?? []).includes(occId)) {
        adjacentInfo.set(candidate.id, {
          label: candidate.visited ? candidate.title : 'a passage behind',
          visited: Boolean(candidate.visited),
        });
      }
    }
  }

  if (adjacentInfo.size === 0) return [];

  const radar: string[] = [];

  // 1. Approaching pursuers 1 hop away (highest priority)
  for (const [adjId, info] of adjacentInfo.entries()) {
    const adjNode = nodeById.get(adjId);
    if (!adjNode) continue;
    const pursuers = (adjNode.enemies ?? []).filter(
      (e) => !e.defeated && e.vitality > 0 && Boolean(e.chasingAccountId)
    );
    for (const p of pursuers) {
      const eta = Math.max(1, Math.round((p.pursuitSpeedMinutes ?? 12) - (p.pursuitAccumMinutes ?? 0)));
      radar.push(`Closing in (1 hop, ~${eta}m): ${p.name} from ${info.label}`);
      if (radar.length >= 3) return radar;
    }
  }

  // 2. Nearby living NPCs 1 hop away
  const npcs = world.npcs ?? [];
  for (const npc of npcs) {
    if (!npc.alive || npc.followingAccountId) continue;
    const npcNodeId = npc.currentNodeId || npc.homeNodeId;
    if (!npcNodeId || !adjacentInfo.has(npcNodeId)) continue;
    const info = adjacentInfo.get(npcNodeId)!;
    const activity = npc.schedule?.find((s) => {
      const h = world.clock?.hour ?? 10;
      return s.startHour <= s.endHour
        ? h >= s.startHour && h < s.endHour
        : h >= s.startHour || h < s.endHour;
    })?.activity;
    const isKnown = participants.some((p) => isNpcNameKnownByActor(npc, p.accountId));
    const radarNpcLabel = isKnown ? `${npc.name} (${npc.role})` : `Stranger (${npc.role})`;
    radar.push(
      `Nearby NPC (1 hop): ${radarNpcLabel} at ${info.label}${activity ? ` — ${activity}` : ''}`
    );
    if (radar.length >= 3) return radar;
  }

  // 3. Adjacent noisy/active disturbance
  for (const [adjId, info] of adjacentInfo.entries()) {
    if (radar.length >= 3) break;
    const adjNode = nodeById.get(adjId);
    if (adjNode && (adjNode.noiseLevel ?? 0) >= 35) {
      radar.push(`Adjacent noise (${adjNode.noiseLevel}%): commotion from ${info.label}`);
    }
  }

  return radar.slice(0, 3);
}

/**
 * Compact 1-line physical sensory anchor for severe conditions (0 tokens when healthy).
 */
function buildSensoryAnchors(participants: CharacterProfile[], world: WorldConfig): string | null {
  const cues: string[] = [];
  for (const p of participants) {
    if (p.body) {
      const woundDetails: string[] = [];
      for (const pt of Object.values(p.body.parts)) {
        for (const w of pt.wounds) {
          const partLabel = BODY_PART_CATALOG[pt.partId]?.label ?? pt.partId;
          const flags = [
            w.bandaged ? (w.bandageDirty ? 'dirty bandage' : 'bandaged') : w.bleedingRate > 0 ? 'bleeding, unbandaged' : 'unbandaged',
            w.lodgedObject ? `lodged: ${w.lodgedObject}` : '',
            w.stitched ? 'stitched' : '',
            w.splinted ? 'splinted' : '',
            w.infectionLevel >= 25 ? 'infected' : '',
          ].filter(Boolean);
          woundDetails.push(`${partLabel}: ${w.displayName} (${flags.join(', ')})`);
        }
      }
      if (woundDetails.length > 0) {
        cues.push(`${p.name} wounds: ${woundDetails.slice(0, 3).join('; ')}`);
      }
    }
    if (typeof p.bodyTempC === 'number') {
      if (p.bodyTempC <= 35.6) cues.push(`${p.name}: shivering from cold`);
      else if (p.bodyTempC >= 38.4) cues.push(`${p.name}: feverish heat`);
    }
    if (p.needs) {
      if (p.needs.wetness >= 60) cues.push(`${p.name}: soaked clothes clinging`);
      if (p.needs.fatigue >= 75) cues.push(`${p.name}: heavy exhaustion`);
      if (p.needs.pain >= 55) cues.push(`${p.name}: sharp throbbing pain`);
      if (world.schema?.coreNeeds?.hunger !== false || world.schema?.coreNeeds?.thirst !== false) {
        const metaCue = formatMetabolismSensoryCue(p.needs);
        if (metaCue) cues.push(`${p.name}: ${metaCue}`);
      }
    }
    const dyingLight = (p.gear ?? []).find(
      (g) => g.kind === 'light' && g.equipped && typeof g.lightMinutes === 'number' && g.lightMinutes <= 20
    );
    if (dyingLight) cues.push(`${dyingLight.name} flickering dim`);
  }
  if (world.weather?.kind === 'storm') {
    cues.push('distant thunder rattles glass');
  }
  if (cues.length === 0) return null;
  return `SENSORY: ${cues.slice(0, 5).join('; ')}`;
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
  spotlightNodeId?: string | null;
  compactMode?: boolean;
}): string {
  const {
    world,
    participants,
    speakerMap,
    recalledMemories,
    recentDeltas,
    newSurvivorArrivalNote,
    spotlightNodeId,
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

  const lunarInfo = getLunarPhaseInfo(world.clock?.day);
  const moonTag =
    daylight === 'night' || daylight === 'dusk'
      ? ` | Moon: ${lunarInfo.label}${
          (weather?.moonlightFactor ?? 0.35) >= 0.6
            ? ' (bright moonlight outdoors)'
            : ' (dark/cloud-dimmed)'
        }`
      : '';

  lines.push(
    `- Clock & Climate: ${clockStr} (${daylight}) | Weather: ${weatherStr}${moonTag}`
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
        `- SPLIT PARTY (${byNode.size} separate rooms — STRICT SPATIAL WALL: characters in different [ROOM: ...] blocks CANNOT see, hear, assist, or teleport to each other)`
      );
    }

    for (const [nodeId, roomPlayers] of byNode.entries()) {
      const node = map.nodes.find((n) => n.id === nodeId);
      if (!node) continue;
      const light = hasActiveLightInRoom(partMap, node, daylight, {
        moonlightFactor: weather?.moonlightFactor,
        darknessMode: world.schema?.darknessMode,
      });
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

      const roomSpotlightTag =
        isSplitParty && spotlightNodeId
          ? node.id === spotlightNodeId
            ? ' — ACTIVE SPOTLIGHT'
            : ' — DIFFERENT LOCATION (DO NOT MERGE INTO SPOTLIGHT)'
          : '';
      lines.push(
        `- [ROOM: ${node.title}${roomSpotlightTag}] (${envTags.join(' | ')}): ${node.summary}`
      );

      const baseLine = formatSafehouseForPrompt(node, getActiveFacilityCatalog(world.schema));
      if (baseLine) {
        lines.push(baseLine);
      }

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

      if (node.spots && node.spots.length > 0) {
        const spotSummary = node.spots
          .map((sp) =>
            sp.searched
              ? sp.foundItemNames && sp.foundItemNames.length > 0
                ? `${sp.name} [Searched: found ${sp.foundItemNames.join(', ')}]`
                : `${sp.name} [Picked Clean]`
              : `${sp.name} [Unsearched]`
          )
          .join(', ');
        const renewTag = node.renewable ? ' (Renewable foraging area)' : ' (Finite — stays picked clean)';
        lines.push(`  Searchable containers (storage ONLY, NOT exits/routes)${renewTag}: ${spotSummary}`);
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
      const roomNpcLines = formatRoomNpcsForPrompt(world.npcs, node.id, world.schema?.currency, roomPlayers);
      for (const npcLine of roomNpcLines) {
        lines.push(npcLine);
      }
      const absentNpcs = (world.npcs ?? [])
        .filter((n) => n.alive && (n.currentNodeId || n.homeNodeId) !== node.id)
        .map((n) => n.name)
        .slice(0, 6);
      if (absentNpcs.length > 0) {
        lines.push(`  NOT IN THIS ROOM (DO NOT NARRATE HERE): ${absentNpcs.join(', ')}`);
      }

      for (const rp of roomPlayers) {
        const spatialLine = formatSpatialProjectionForPrompt(world, rp);
        if (spatialLine) {
          lines.push(spatialLine);
        }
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

  // 1-Hop Peripheral Radar (adjacent NPCs, approaching pursuers, nearby noise — 0 tokens when empty)
  if (map && map.nodes.length > 0 && participants.length > 0) {
    const occupiedSet = new Set(participants.map((p) => getPlayerNodeId(map, p)));
    const radarLines = buildPeripheralRadarLines(world, occupiedSet, participants);
    if (radarLines.length > 0) {
      lines.push('NEARBY RADAR (1 hop away — weave naturally as sights/sounds, never spoil unvisited rooms):');
      for (const r of radarLines) {
        lines.push(`- ${r}`);
      }
    }
  }

  // Offscreen living-world transitions queued since last narration
  if (world.pendingWorldCues && world.pendingWorldCues.length > 0) {
    lines.push(`WORLD CUES: ${world.pendingWorldCues.slice(-3).join(' | ')}`);
  }

  // Physical sensory anchors for active severe conditions (0 tokens when healthy)
  const sensoryLine = buildSensoryAnchors(participants, world);
  if (sensoryLine) {
    lines.push(sensoryLine);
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

  const worldFacts = (world.worldFacts ?? []).slice(-8);
  if (worldFacts.length > 0) {
    lines.push('RECENT WORLD FACTS (CANONICAL CONTINUITY — honor these established events):');
    for (const fact of worldFacts) {
      lines.push(`- ${fact}`);
    }
  }

  if (recentDeltas.length > 0) {
    lines.push(
      'SETTLED THIS TURN (MUST HONOR — NEVER contradict these engine outcomes; if an item was found in a spot, narrate finding that exact item there and NEVER say "nothing left to loot"):'
    );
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

  // Identify the latest active player beat since the last GM message (for strict room spotlighting)
  const postGmEntries = entries.slice(lastGmIdx + 1);
  const latestBeat = [...postGmEntries]
    .reverse()
    .find(
      (e) =>
        e.kind === 'action' ||
        e.kind === 'dialogue' ||
        (e.kind === 'system' && /\bmoved to\b/i.test(e.content))
    );
  const spotlightActor = latestBeat
    ? participants.find(
        (p) =>
          (latestBeat.authorAccountId && p.accountId === latestBeat.authorAccountId) ||
          (latestBeat.authorPeerId && p.peerId === latestBeat.authorPeerId)
      )
    : undefined;

  const occupiedNodeIds = new Set(
    participants.map((p) => getPlayerNodeId(world.campaignMap, p))
  );
  const occupiedNodes = (world.campaignMap?.nodes ?? []).filter((n) => occupiedNodeIds.has(n.id));
  const allOccupiedCleared =
    occupiedNodes.length > 0 && occupiedNodes.every((n) => Boolean(n.cleared));
  const fallbackActiveNode = occupiedNodes[0] ?? getActiveMapNode(world.campaignMap);
  const spotlightNodeId = spotlightActor
    ? getPlayerNodeId(world.campaignMap, spotlightActor)
    : fallbackActiveNode?.id;
  const activeNode =
    (spotlightNodeId && world.campaignMap?.nodes.find((n) => n.id === spotlightNodeId)) ||
    fallbackActiveNode;

  // Partition participants into same-room vs other-room relative to activeNode
  const getSpeakerName = (p: CharacterProfile): string =>
    (p.accountId && speakerMap.get(`acct:${p.accountId}`)) ||
    speakerMap.get(p.peerId) ||
    p.name.trim();

  const sameRoomPlayers = activeNode
    ? participants.filter((p) => getPlayerNodeId(world.campaignMap, p) === activeNode.id)
    : participants;
  const otherRoomPlayers = activeNode
    ? participants.filter((p) => getPlayerNodeId(world.campaignMap, p) !== activeNode.id)
    : [];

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
    spotlightNodeId: activeNode?.id ?? null,
    compactMode,
  });

  const sameRoomNames = sameRoomPlayers.map(getSpeakerName).filter(Boolean);
  const perspectiveHint =
    sameRoomNames.length <= 1
      ? ` Use strict 3rd-person by character name (${sameRoomNames[0] || 'the character'}) — NEVER use 2nd-person ("you").`
      : ` Use strict 3rd-person by name for the characters present in "${activeNode?.title || world.location}" (${sameRoomNames.join(', ')}).`;

  const hasNewWound = recentDeltas.some((d) => /wound|bleed|laceration|embedded|fracture|burn|bite/i.test(d.summary));
  const woundFlavorHint = hasNewWound
    ? ' Fresh wound: include WOUND_DETAIL: PartId | Vivid Name | lodged or none in DIRECTOR:.'
    : '';

  const stayInRoomLock = ` STAY STRICTLY IN "${activeNode?.title || world.location}" — NEVER move characters to another room, NEVER mention or teleport players from other rooms, and NEVER invent items not in Pack.`;

  // Direct NPC interaction (Say OR physical Act targeting an NPC) -> snappy [NPC_REPLY: <Name>] "..." + grounded 3rd-person reaction
  const latestDialogueEntry = [...entries.slice(lastGmIdx + 1)]
    .reverse()
    .find((e) => (e.kind === 'dialogue' || e.kind === 'action') && e.targetLabel && !e.targetAccountId);
  const targetNpcObj = latestDialogueEntry?.targetLabel
    ? (world.npcs ?? []).find(
        (n) =>
          n.alive &&
          (n.currentNodeId || n.homeNodeId) === activeNode?.id &&
          (n.name.trim().toLowerCase() === latestDialogueEntry.targetLabel!.trim().toLowerCase() ||
            n.name.trim().toLowerCase().includes(latestDialogueEntry.targetLabel!.trim().toLowerCase()))
      )
    : undefined;
  const isDirectNpcDialogue = Boolean(
    latestDialogueEntry?.targetLabel && (latestDialogueEntry.kind === 'dialogue' || targetNpcObj)
  );
  const targetNpcMood = targetNpcObj
    ? getNpcMoodForActor(targetNpcObj, latestDialogueEntry?.authorAccountId)
    : undefined;
  const targetNpcTrust = targetNpcObj
    ? getNpcTrustForActor(targetNpcObj, latestDialogueEntry?.authorAccountId)
    : undefined;
  const interactionVerb =
    latestDialogueEntry?.kind === 'action' ? 'physically acted toward' : 'said to';
  const dialogueLockDetail = isDirectNpcDialogue
    ? ` EXACT BEAT: ${latestDialogueEntry!.authorName} ${interactionVerb} ${latestDialogueEntry!.targetLabel}: "${latestDialogueEntry!.content.trim().slice(0, 140)}".${
        targetNpcObj
          ? ` SETTLED FEELING: ${targetNpcObj.name} is ${targetNpcMood?.mood.toUpperCase() || 'CALM'} toward ${latestDialogueEntry!.authorName} (Trust ${
              (targetNpcTrust ?? 0) >= 0 ? `+${targetNpcTrust}` : targetNpcTrust
            }${targetNpcMood?.reason ? `, ${targetNpcMood.reason}` : ''}).`
          : ''
      } They are ALREADY standing face-to-face in "${activeNode?.title || world.location}" — do NOT re-introduce them, move rooms, or invent unowned gear.`
    : '';
  const turnsInRoom = world.scene?.turnsInRoom ?? 0;
  const hasWorldEventCue = Boolean(
    (world.pendingWorldCues && world.pendingWorldCues.length > 0) ||
    recentDeltas.some((d) => Boolean(d.sceneEvent))
  );
  const pacingHint = allOccupiedCleared
    ? ' Area is cleared — highlight discovered exits, nearby leads, or rest.'
    : turnsInRoom >= 2
      ? ` ${turnsInRoom} turns here — advance pressure (noise, weather, time, or nearby movement).`
      : '';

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

  // Slim per-turn format anchor (full rules live once in Tier 1 KV-cached system prompt; no CHOICES: spam)
  const schemaReminder = extraDirectorTags
    ? ` Output DIRECTOR: ONLY if state changed (${extraDirectorTags}, ROOM_FACT:). Do NOT output CHOICES:.`
    : ' Output DIRECTOR: ONLY if state changed. Do NOT output CHOICES:.';

  // Post-History Mandatory Beat Anchor — keeps 7B-32B local models locked to the exact acting player, room & settled outcome
  const mandatoryBeatLines: string[] = [];
  if (latestBeat && mode !== 'continue') {
    const actorLabel =
      (spotlightActor ? getSpeakerName(spotlightActor) : latestBeat.authorName) || 'Character';
    const roomTitle = activeNode?.title || world.location;
    mandatoryBeatLines.push('[MANDATORY BEAT TO NARRATE — ALREADY HAPPENED]');
    mandatoryBeatLines.push(`- Active Room: [ROOM: ${roomTitle}]`);
    mandatoryBeatLines.push(
      `- Acting Character: ${actorLabel} (${latestBeat.kind === 'dialogue' ? `said to ${latestBeat.targetLabel || 'room'}` : 'acted'}) -> "${latestBeat.content.trim().slice(0, 180)}"`
    );
    mandatoryBeatLines.push(
      '- Storytelling Rule: Narrate vividly in 3rd-person HOW the acting character carries out this exact action inside the room, grounded in physical props, remains, lighting, weather, witnesses, and the settled outcome. Never ignore the action or replace it with generic ambient filler.'
    );
    if (recentDeltas.length > 0) {
      mandatoryBeatLines.push(
        `- Settled Mechanical Outcome (HONOR EXACTLY): ${recentDeltas
          .slice(0, 5)
          .map((d) => d.summary)
          .join(' | ')}`
      );
    } else if (latestBeat.roll) {
      mandatoryBeatLines.push(
        `- Settled Roll Outcome: ${latestBeat.roll.label.toUpperCase()} (${latestBeat.roll.explanation || `${latestBeat.roll.total}% odds`})`
      );
    }
    if (otherRoomPlayers.length > 0) {
      const awayList = otherRoomPlayers
        .map((p) => {
          const awayNode = world.campaignMap?.nodes.find(
            (n) => n.id === getPlayerNodeId(world.campaignMap, p)
          );
          return `${getSpeakerName(p)} (in ${awayNode?.title || 'another room'})`;
        })
        .join(', ');
      mandatoryBeatLines.push(
        `- NOT IN THIS ROOM (DO NOT MENTION, INCLUDE, OR TELEPORT HERE): ${awayList}`
      );
    }
  }
  const mandatoryBeatBlock =
    mandatoryBeatLines.length > 0 ? `\n\n${mandatoryBeatLines.join('\n')}` : '';

  const latestInChar = entries
    .filter((e) => e.kind !== 'ooc' && e.content.trim().length > 0)
    .slice(-1)[0];
  const isRoomArrival = Boolean(
    latestInChar?.kind === 'system' && /\b(moved to|walks to|walked to|entered|arrived at)\b/i.test(latestInChar.content)
  );
  const lastGmTail =
    mode === 'continue' && latestInChar?.kind === 'gm'
      ? latestInChar.content.trim().slice(-140)
      : null;

  const correctionLine = correctionNote?.trim()
    ? ` CORRECTION: ${correctionNote.trim()}`
    : '';

  // Dynamic Beat Sheet: adapts tone, focus & word budget to what actually happened
  const roundDirective =
    mode === 'continue' && lastGmTail
      ? `BEAT [CONTINUE]: Seamless 3rd-person continuation from "...${lastGmTail}" without repeating earlier lines.${woundFlavorHint}${correctionLine}${schemaReminder}`
      : isDirectNpcDialogue
        ? `BEAT [DIALOGUE]:${dialogueLockDetail} Line 1 MUST be [NPC_REPLY: ${latestDialogueEntry!.targetLabel}] "<direct human spoken reaction to those exact words>" on its own line, then 1 short 3rd-person sentence of facial expression/body language (~50-75 words total).${perspectiveHint}${correctionLine}${schemaReminder}`
        : isRoomArrival
          ? `BEAT [ARRIVAL]: Characters just stepped into a NEW location "${activeNode?.title || world.location}" — describe ONLY this new room in 1-2 tight, hallucination-free 3rd-person paragraphs (~90-130 words) using its exact shelter, lighting, weather, present people/threats, and containers (in natural lowercase). NEVER carry over furniture, counters, or props from the previous room!${perspectiveHint}${pacingHint}${woundFlavorHint}${correctionLine}${schemaReminder}`
          : world.combat?.active
            ? `BEAT [COMBAT]: Punchy 3rd-person blow-by-blow exchange (~80-110 words) honoring settled hits, wounds, and telegraphed enemy intent.${stayInRoomLock}${perspectiveHint}${woundFlavorHint}${correctionLine}${schemaReminder}`
            : mode === 'continue'
              ? `CHRONICLE [SCENE]: Continue in-world as a 3rd-person adventure chronicle (2-4 vivid sentences, ~55-85 words) without acting for any player.${stayInRoomLock}${perspectiveHint}${pacingHint}${woundFlavorHint}${correctionLine}${schemaReminder}`
              : hasWorldEventCue
                ? `CHRONICLE [EVENT]: Log the party's settled action and spotlight the active WORLD CUE / scene shift in 2-4 grounded 3rd-person sentences (~60-95 words).${stayInRoomLock}${perspectiveHint}${pacingHint}${woundFlavorHint}${correctionLine}${schemaReminder}`
                : `CHRONICLE [SCENE]: Log the party's latest settled action in 2-4 grounded 3rd-person sentences (~55-85 words) honoring every settled outcome, ending on a concrete sensory detail or nearby lead.${stayInRoomLock}${perspectiveHint}${pacingHint}${woundFlavorHint}${correctionLine}${schemaReminder}`;

  const header = `${staticSystemContext}\n\nRecent chronicle:\n`;
  const footer = `\n\n${liveWorldTruth}${mandatoryBeatBlock}\n\n[${roundDirective}]\nChronicle:`;

  // Compact mode keeps context small (~1150 tokens); standard Adventure Chronicle stays lean (~2100 tokens)
  const effectiveContextCap = compactMode
    ? Math.min(maxContextLength, 1150)
    : recentWindowEntries && recentWindowEntries > 0
      ? Math.min(maxContextLength, 2100)
      : Math.min(maxContextLength, 2400);

  const effectiveWindow = compactMode
    ? Math.min(recentWindowEntries || 4, 4)
    : recentWindowEntries && recentWindowEntries > 0
      ? Math.min(recentWindowEntries, 8)
      : 8;

  const promptTokenBudget = Math.max(420, effectiveContextCap - maxLength - 180);
  const maxPromptChars = Math.floor(promptTokenBudget * CHARS_PER_TOKEN);
  const historyBudgetChars = Math.max(420, maxPromptChars - header.length - footer.length);

  // Exclude OOC banter so player strategy chat never contaminates narration
  const inCharacterAll = entries.filter(
    (e) => e.kind !== 'ooc' && (e.kind === 'pass' || e.content.trim().length > 0)
  );

  // Spatial Context Reset on Room Arrival: keep only the travel beat(s) so previous-room furniture never bleeds in!
  const inCharacterWindow = isRoomArrival
    ? inCharacterAll.slice(-2)
    : effectiveWindow && effectiveWindow > 0 && inCharacterAll.length > effectiveWindow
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
      compressGm = gmSeenFromEnd > 1 || (latestTravelIdx >= 0 && i < latestTravelIdx);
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

  const finalTurnPayload = `${liveWorldTruth}${mandatoryBeatBlock}\n\n${roundDirective}`;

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
