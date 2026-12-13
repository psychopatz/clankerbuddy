import type {
  CharacterProfile,
  MechanicalDelta,
  RecalledMemory,
  RoundState,
  StoryEntry,
  WorldConfig,
} from '../../types/rpg';
import { getActiveMapNode, getAvailableNextNodes } from '../rpg/campaignMap';
import { resolveWorldRuleset } from '../rpg/ruleset';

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
  speakerMap: Map<string, string>
): string {
  const body = entry.content.trim();
  const speaker = resolveEntrySpeaker(entry, speakerMap);

  switch (entry.kind) {
    case 'gm':
      return body ? `GM: ${body}` : '';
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

export function buildSystemContext(
  world: WorldConfig,
  participants: CharacterProfile[],
  speakerMap: Map<string, string>,
  roundState?: RoundState,
  recalledMemories?: RecalledMemory[],
  compactMode = false,
  recentDeltas: MechanicalDelta[] = []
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

  const activeNode = getActiveMapNode(world.campaignMap);
  const unlockedExits = getAvailableNextNodes(world.campaignMap);

  const sceneLines: string[] = [];
  if (world.gameMode === 'round_robin' && roundState) {
    sceneLines.push(`Round ${roundState.roundNumber} resolution`);
  }
  if (activeNode) {
    sceneLines.push(
      `Active Map Room [Stage ${activeNode.layer + 1}/4 · ${activeNode.kind.toUpperCase()}]: ${activeNode.title} — ${activeNode.summary}`
    );
    if (world.campaignMap?.goalSummary) {
      sceneLines.push(`Campaign Final Goal: ${world.campaignMap.goalSummary}`);
    }
    if (unlockedExits.length > 0) {
      sceneLines.push(
        `Unlocked paths ahead (room cleared): ${unlockedExits
          .map((n) => `[${n.kind.toUpperCase()}] ${n.title}`)
          .join(' OR ')}`
      );
    }
  } else if (world.campaignMap?.goalSummary) {
    sceneLines.push(`Campaign Final Goal: ${world.campaignMap.goalSummary}`);
  }
  if (world.npcs && world.npcs.length > 0) {
    const npcList = world.npcs
      .slice(0, 5)
      .map(
        (n) =>
          `${n.name} (${n.role}, ${n.alive ? n.stance.toUpperCase() : 'DECEASED'}${
            n.note ? ` — ${n.note}` : ''
          })`
      )
      .join('; ');
    sceneLines.push(`Recurring NPCs & Factions: ${npcList}`);
  }
  if (world.location.trim()) {
    sceneLines.push(`Location: ${world.location.trim()}`);
  }
  if (world.scene) {
    const phase = world.scene.phase || 'standard';
    sceneLines.push(
      `Objective (Scene ${world.scene.sceneNumber}): ${world.scene.objectiveLabel} (${world.scene.objectiveProgress}/${world.scene.objectiveMax})`
    );
    sceneLines.push(
      `Threat: ${world.scene.threatLabel} (${world.scene.threatProgress}/${world.scene.threatMax})`
    );
    if (phase !== 'standard') {
      sceneLines.push(
        `Active round beat: ${phase.toUpperCase()}${world.scene.phaseNote ? ` — ${world.scene.phaseNote}` : ''}`
      );
    }
    if (world.scene.entities.length > 0) {
      sceneLines.push(
        `Visible objects & targets: ${world.scene.entities.map((e) => e.name).join(', ')}`
      );
    }
  } else if (world.sceneThreat.trim()) {
    sceneLines.push(`Active threat: ${world.sceneThreat.trim()}`);
  }
  if (sceneLines.length > 0) {
    parts.push('', 'Scene state:', ...sceneLines.map((l) => `- ${l}`));
  }

  if (participants.length > 0) {
    parts.push(
      '',
      `Party roster (${participants.length} human player${participants.length === 1 ? '' : 's'}):`
    );
    for (const p of participants) {
      const label =
        (p.accountId && speakerMap.get(`acct:${p.accountId}`)) ||
        speakerMap.get(p.peerId) ||
        p.name.trim() ||
        'Adventurer';
      const handleNote =
        p.handle.trim() && !label.includes(`@${p.handle.trim()}`)
          ? ` [@${p.handle.trim()}]`
          : '';
      const statusParts = [
        `HP ${p.hp}/${p.maxHp}`,
        `${ruleset.resourceLabel} ${p.energy ?? 4}/${p.maxEnergy ?? 4}`,
      ];
      if (p.stats) {
        statusParts.push(
          `${ruleset.statLabels.body} ${p.stats.body >= 0 ? `+${p.stats.body}` : p.stats.body}, ${ruleset.statLabels.mind} ${p.stats.mind >= 0 ? `+${p.stats.mind}` : p.stats.mind}, ${ruleset.statLabels.craft} ${p.stats.craft >= 0 ? `+${p.stats.craft}` : p.stats.craft}`
        );
      }
      if (p.condition.trim() && p.condition.trim().toLowerCase() !== 'healthy') {
        statusParts.push(p.condition.trim());
      }
      if (p.traits && p.traits.length > 0) {
        statusParts.push(
          `Traits: ${p.traits.map((t) => `${t.kind === 'strength' ? '+' : '-'}${t.name}`).join(', ')}`
        );
      }
      const gearNames =
        p.gear && p.gear.length > 0
          ? p.gear.map((g) => (g.uses !== undefined ? `${g.name} (${g.uses})` : g.name))
          : p.inventory;
      if (gearNames.length > 0) {
        statusParts.push(`Items: ${gearNames.join(', ')}`);
      }
      if (p.abilities && p.abilities.length > 0) {
        statusParts.push(`Skills: ${p.abilities.map((a) => a.name).join(', ')}`);
      }
      const bio = p.persona.trim() ? ` — ${p.persona.trim()}` : '';
      parts.push(`- ${label}${handleNote} (${statusParts.join(' | ')})${bio}`);
    }
  }

  // Canonical Pre-Adjudicated Outcome Ledger (already decided by Host engine!)
  if (recentDeltas.length > 0) {
    parts.push('', 'Resolved outcomes (already decided — narrate these exact facts):');
    for (const d of recentDeltas) {
      parts.push(`- ${d.actorName}: ${d.summary}`);
      if (d.sceneEvent) {
        parts.push(`- Triggered scene event: ${d.sceneEvent}`);
      }
    }
  }

  if (world.memoryNotes.trim()) {
    const notes = compactMode
      ? world.memoryNotes.trim().slice(0, 380)
      : world.memoryNotes.trim();
    parts.push('', 'Story memory:', notes);
  }

  // Tier 3: Compact RAG Recalled Past Beats (only relevant older memories!)
  if (recalledMemories && recalledMemories.length > 0) {
    const limitedMems = compactMode ? recalledMemories.slice(0, 2) : recalledMemories;
    parts.push('', 'Recalled earlier events:');
    for (const mem of limitedMems) {
      const roundTag = mem.roundNumber !== undefined ? `[Round ${mem.roundNumber}] ` : '[Earlier] ';
      const compactText = mem.text
        .replace(/\n+/g, ' | ')
        .slice(0, compactMode ? 240 : 460);
      parts.push(`- ${roundTag}${compactText}`);
    }
  }

  parts.push(
    '',
    'Rules: Bracketed player entries are attempted actions only. Characters may ONLY use the items, skills, and visible objects listed above — never invent unowned weapons, gadgets, or magic. Stay grounded in the current location, honor every resolved outcome, address every active player by name, and never repeat these headers or meta notes.'
  );

  return parts.join('\n');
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
}: BuildPromptInput): BuiltPrompt {
  const speakerMap = buildSpeakerMap(participants);

  // Collect deterministic deltas since the last GM message so the LLM narrates settled facts
  let lastGmIdx = -1;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].kind === 'gm') {
      lastGmIdx = i;
      break;
    }
  }
  const recentDeltas: MechanicalDelta[] = [];
  for (let i = lastGmIdx + 1; i < entries.length; i += 1) {
    const entryDeltas = entries[i].deltas;
    if (entryDeltas && entryDeltas.length > 0) {
      recentDeltas.push(...entryDeltas);
    }
  }

  const systemContext = buildSystemContext(
    world,
    participants,
    speakerMap,
    roundState,
    recalledMemories,
    compactMode,
    recentDeltas
  );
  const header = `${systemContext}\n\nRecent story:\n`;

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
      ? ` React to all active players (${partyNames.join(', ')}) and end with a concrete shared pressure.`
      : '';

  const turnsInRoom = world.scene?.turnsInRoom ?? 0;
  const activeNode = getActiveMapNode(world.campaignMap);
  const roomNeedsOrganicPush =
    Boolean(world.scene && activeNode && !activeNode.cleared && turnsInRoom >= 2);

  const sceneShiftHint = world.scene?.pendingTransition
    ? ' The previous Scene Objective was cleared — transition cleanly into a new beat (consider PHASE: loot_round or breather) and include LOCATION:, OBJECTIVE:, THREAT:, and TARGETS: (3 comma-separated objects/hazards) inside DIRECTOR:.'
    : activeNode?.cleared
      ? ' This room is now CLEARED — narrate the clean breakthrough and spotlight the visible routes forward (do NOT keep stalling in old hazards).'
      : roomNeedsOrganicPush
        ? ` The party has already spent ${turnsInRoom} rounds in "${world.location}" — push the scene decisively toward resolution through in-world consequences (crumbling cover, forced opening, enemy faltering, or unlocked exit) without lecturing the players; emit PROGRESS: +1 or ROOM_CLEARED: yes inside DIRECTOR: if their moves overcome or bypass the room.`
        : world.scene && world.scene.objectiveProgress >= world.scene.objectiveMax - 1
          ? ' The room Objective is 1 step from completion — bring the encounter to a crisp climax and emit ROOM_CLEARED: yes inside DIRECTOR: if the party breaks through.'
          : world.scene && world.scene.threatProgress >= 4
            ? ' Threat is high — escalate pressure visibly (consider PHASE: ambush or climax) without breaking location continuity.'
            : ' Keep strong narrative momentum toward the room Objective; emit PROGRESS: +1 inside DIRECTOR: when clever non-combat roleplay meaningfully advances the goal, or ROOM_CLEARED: yes once the room is overcome.';

  const schemaReminder =
    ' Immediately after the 2 concise paragraphs (~120-180 words), output CHOICES: listing 2 concrete moves tagged [ROLL: Nd6|Category] (N=1..6 difficulty gauge: 1d6 Easy, 2d6 Standard, 3d6 Hard, 4d6 Brutal, 5d6-6d6 Extreme; or [SAFE]) and 1 "[SAFE] Open-ended:" hook, followed by a compact DIRECTOR: block (PHASE: standard|loot_round|bonus_round|breather|ambush|climax; optional PROGRESS: +1, ROOM_CLEARED: yes, NPC_STANCE: Name|hostile/wary/neutral/allied|note, NOTE:, REWARD:).';

  const latestInChar = entries
    .filter((e) => e.kind !== 'ooc' && e.content.trim().length > 0)
    .slice(-1)[0];
  const lastGmTail =
    mode === 'continue' && latestInChar?.kind === 'gm'
      ? latestInChar.content.trim().slice(-140)
      : null;

  const roundDirective =
    mode === 'continue' && lastGmTail
      ? `The previous GM narration cut off at: "...${lastGmTail}". Continue seamlessly from those exact words WITHOUT repeating earlier sentences. Finish the scene concisely in 1 short paragraph, then output CHOICES: and DIRECTOR:.${sceneShiftHint}${schemaReminder}`
      : mode === 'continue'
        ? `Continue narrating the scene directly in-world as GM in 2 concise paragraphs without acting for any player.${multiActorNote}${sceneShiftHint}${schemaReminder}`
        : world.gameMode === 'round_robin' && roundState
          ? `Resolve Round ${roundState.roundNumber} in 2 concise, vivid in-world paragraphs honoring every dice roll result, then set up the immediate situation for Round ${roundState.roundNumber + 1}.${multiActorNote}${sceneShiftHint}${schemaReminder}`
          : `Respond directly in-world in 2 concise, vivid paragraphs to the latest player actions and dialogue.${multiActorNote}${sceneShiftHint}${schemaReminder}`;

  const footer = `\n[${roundDirective}]\nGM:`;

  // Compact mode keeps context small (~1150 tokens) so <7B Fast Mode & small local ONNX stay focused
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
  const historyBudgetChars = Math.max(500, maxPromptChars - header.length - footer.length);

  // Exclude OOC banter so player strategy chat never contaminates narration
  const inCharacterAll = entries.filter(
    (e) => e.kind !== 'ooc' && (e.kind === 'pass' || e.content.trim().length > 0)
  );

  // If a sliding window is configured, only verbatim-include the newest N turns (older ones are covered by RAG!)
  const inCharacterWindow =
    effectiveWindow && effectiveWindow > 0 && inCharacterAll.length > effectiveWindow
      ? inCharacterAll.slice(-effectiveWindow)
      : inCharacterAll;

  const formattedPairs = inCharacterWindow
    .map((entry) => ({
      entry,
      line: formatEntryForPrompt(entry, speakerMap),
    }))
    .filter((item) => item.line.length > 0);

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

  // 1. Plain-text prompt (AI Horde raw completion)
  const prompt = `${header}${selected.map((s) => s.line).join('\n\n')}${footer}`;

  // 2. Structured Chat Messages (OpenAI-compatible /chat/completions)
  const messages: ChatMessage[] = [{ role: 'system', content: systemContext }];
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

  if (mode === 'continue') {
    messages.push({
      role: 'user',
      content: roundDirective,
    });
  } else if (messages[messages.length - 1]?.role === 'user') {
    messages[messages.length - 1] = {
      role: 'user',
      content: `${messages[messages.length - 1].content}\n\n${roundDirective}`,
    };
  } else {
    messages.push({
      role: 'user',
      content: roundDirective,
    });
  }

  const stopSet = new Set<string>([
    '\n###',
    '\nPlayer:',
    '\nUser:',
    '\n[Attempted Action',
    '\nScene state:',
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
    stopSequences: Array.from(stopSet).slice(0, 10),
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
  const recentLines = entries
    .filter((e) => e.kind !== 'ooc')
    .slice(-40)
    .map((e) => formatEntryForPrompt(e, speakerMap))
    .filter(Boolean)
    .join('\n');

  const system =
    'You are a tabletop RPG archivist. Compress the existing memory notes and story log into 5 to 8 concise bullet points covering: current location, active quests/threats, key NPCs met, important items acquired/lost, and major consequences. Output ONLY plain bullet points starting with "- ".';

  const user = `EXISTING MEMORY:\n${world.memoryNotes.trim() || '(none)'}\n\nCHRONICLE EXCERPT:\n${recentLines || '(empty)'}\n\nUPDATED STORY MEMORY BULLETS:`;

  return {
    prompt: `${system}\n\n${user}\n- `,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };
}
