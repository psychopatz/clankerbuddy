import type {
  CampaignNpc,
  CharacterProfile,
  NpcMoodKind,
  NpcMoodState,
  WorldContentTone,
} from '../../types/rpg';
import { appendNpcMemoryEntry, getNpcTrust, trustToStance } from './npcs';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export const NPC_MOOD_META: Record<
  NpcMoodKind,
  { emoji: string; label: string; badgeClass: string }
> = {
  calm: { emoji: '🙂', label: 'Calm', badgeClass: 'bg-zinc-800 text-zinc-300' },
  warm: { emoji: '😊', label: 'Warm', badgeClass: 'bg-emerald-500/20 text-emerald-200' },
  flattered: { emoji: '😳', label: 'Flattered', badgeClass: 'bg-pink-500/20 text-pink-200' },
  amused: { emoji: '😏', label: 'Amused', badgeClass: 'bg-amber-500/20 text-amber-200' },
  awkward: { emoji: '😬', label: 'Awkward', badgeClass: 'bg-amber-950/60 text-amber-200' },
  guarded: { emoji: '🤨', label: 'Guarded', badgeClass: 'bg-zinc-800 text-amber-200' },
  offended: { emoji: '😒', label: 'Offended', badgeClass: 'bg-orange-500/20 text-orange-200' },
  furious: { emoji: '😡', label: 'Furious', badgeClass: 'bg-rose-500/25 text-rose-200' },
  afraid: { emoji: '😰', label: 'Afraid', badgeClass: 'bg-indigo-500/25 text-indigo-200' },
  grateful: { emoji: '🙏', label: 'Grateful', badgeClass: 'bg-emerald-500/25 text-emerald-100' },
};

/**
 * Typo-tolerant & slang-resilient speech normalizer so misspelled curses, apologies,
 * or crude remarks ("fuk", "btch", "sry", "ment", "fuuuuck") are detected reliably.
 */
export function normalizeSpeechForSentiment(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/([a-z])\1{2,}/g, '$1$1') // fuuuuck -> fuuck
    .replace(/\b(f+u+c*k+|fuk|fck|fk|f\*+k)\b/g, 'fuck')
    .replace(/\b(b+i*t*c+h+|btch|bich|b\*+ch)\b/g, 'bitch')
    .replace(/\b(s+h+i*t+|sht|sh\*t)\b/g, 'shit')
    .replace(/\b(a+s+h+o+l+e+|ashole|a\*+hole)\b/g, 'asshole')
    .replace(/\b(s+r+y+|sory|sorri|apologise)\b/g, 'sorry')
    .replace(/\b(thx|thnx|ty|tysm)\b/g, 'thanks')
    .replace(/\b(plz|pls)\b/g, 'please')
    .replace(/\bment\b/g, 'meant')
    .replace(/\bluv\b/g, 'love')
    .replace(/\bseks|s\*x\b/g, 'sex')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getNpcTrustForActor(npc: CampaignNpc, accountId?: string): number {
  if (accountId && npc.trustByAccount && typeof npc.trustByAccount[accountId] === 'number') {
    return clamp(Math.round(npc.trustByAccount[accountId]), -100, 100);
  }
  // If other players already have entries in trustByAccount, a brand-new player starts at a fresh neutral baseline
  // so Player 1 insulting an NPC does NOT contaminate Player 2's first impression!
  if (accountId && npc.trustByAccount && Object.keys(npc.trustByAccount).length > 0) {
    return 10;
  }
  return getNpcTrust(npc);
}

export function getNpcMoodForActor(npc: CampaignNpc, accountId?: string): NpcMoodState {
  if (accountId && npc.moodByAccount?.[accountId]) {
    return npc.moodByAccount[accountId];
  }
  return npc.mood ?? { mood: npc.stance === 'hostile' ? 'furious' : npc.stance === 'wary' ? 'guarded' : 'calm' };
}

export interface SpeechSentimentResult {
  mood: NpcMoodKind;
  trustDelta: number;
  reason: string;
  category: 'insult' | 'threat' | 'crude_advance' | 'romance' | 'apology' | 'kindness' | 'neutral';
  /** Short guidance hint for the narrator so the NPC's spoken reply & body language match humanly. */
  reactionDirective: string;
}

/**
 * Evaluates what a player said to a specific NPC, factoring in typos/slang, profanity,
 * threats, unwanted crude remarks vs consented romance, apologies, and current per-player trust.
 */
export function evaluateSpeechSentiment(params: {
  text: string;
  npc: CampaignNpc;
  actorAccountId: string;
  contentTone?: WorldContentTone;
}): SpeechSentimentResult {
  const { text, npc, actorAccountId, contentTone } = params;
  const norm = normalizeSpeechForSentiment(text);
  const trust = getNpcTrustForActor(npc, actorAccountId);
  const prevMood = getNpcMoodForActor(npc, actorAccountId).mood;
  const isRomantic =
    npc.relationshipStage === 'dating' ||
    npc.relationshipStage === 'partner' ||
    npc.relationshipStage === 'married' ||
    trust >= 45;

  // 1. Direct insults, slurs, or hostile swearing
  if (
    /\b(bitch|asshole|bastard|whore|slut|cunt|idiot|moron|stupid|pathetic|coward|loser|scum|trash|shut up|fuck off|fuck you|go to hell|screw you|piss off|motherfucker|dickhead)\b/.test(
      norm
    )
  ) {
    const severe = /\b(bitch|whore|slut|cunt|fuck you|fuck off|motherfucker|asshole)\b/.test(norm);
    return {
      mood: severe ? 'furious' : 'offended',
      trustDelta: severe ? -16 : -10,
      reason: 'verbally insulted or cursed at',
      category: 'insult',
      reactionDirective: severe
        ? 'reacts with sharp anger or disgust (face flushing, voice snapping back, refusing to tolerate being spoken to like that)'
        : 'looks visibly offended and cold, pushing back sharply',
    };
  }

  // 2. Explicit threats or intimidation
  if (
    /\b(i'll kill|ill kill|kill you|shoot you|stab you|hurt you|break your|hand it over|or else|don't test me|dont test me|shut it or|watch your back)\b/.test(
      norm
    )
  ) {
    const toughRole = /\b(guard|cop|deputy|raider|soldier|mercenary|boss|hunter)\b/i.test(npc.role);
    return {
      mood: toughRole ? 'furious' : 'afraid',
      trustDelta: -15,
      reason: 'threatened directly',
      category: 'threat',
      reactionDirective: toughRole
        ? 'tenses defensively, hand drifting toward a weapon, voice hard and confrontational'
        : 'flinches back, voice tight with fear and wariness',
    };
  }

  // 3. Crude / explicit sexual remarks (reacts very differently for strangers vs consented romantic partners!)
  if (
    /\b(sex|fuck|naked|sleep with me|bed me|horny|boobs|tits|dick|cock|pussy|blowjob|make out|lovelife|love life|hook up)\b/.test(
      norm
    )
  ) {
    const hasExplicitWord = /\b(sex|fuck|naked|horny|boobs|tits|dick|cock|pussy|blowjob)\b/.test(norm);
    if (isRomantic && (contentTone === 'mature_18' || !hasExplicitWord)) {
      return {
        mood: 'flattered',
        trustDelta: 4,
        reason: 'intimate banter with a close partner',
        category: 'romance',
        reactionDirective: 'reacts warmly or playfully, matching the close relationship',
      };
    }
    return {
      mood: hasExplicitWord ? 'offended' : 'awkward',
      trustDelta: hasExplicitWord ? -11 : -4,
      reason: hasExplicitWord ? 'crude unwanted sexual remark from a stranger' : 'awkward personal question',
      category: 'crude_advance',
      reactionDirective: hasExplicitWord
        ? 'recoils in disgust or sharp annoyance at the crude question, shutting it down bluntly and stepping back'
        : 'looks visibly uncomfortable and guarded, deflecting the personal question',
    };
  }

  // 4. Sincere apology (cools down anger/offense!)
  if (/\b(sorry|apologize|my bad|forgive me|didn't mean|didnt mean|my fault)\b/.test(norm)) {
    const wasMad = prevMood === 'furious' || prevMood === 'offended' || prevMood === 'awkward';
    return {
      mood: wasMad ? 'guarded' : 'warm',
      trustDelta: wasMad ? 7 : 4,
      reason: 'received an apology',
      category: 'apology',
      reactionDirective: wasMad
        ? 'still cautious, but expression softens slightly at the apology'
        : 'nods appreciatively, tone easing',
    };
  }

  // 5. Gratitude, empathy, compliments, offering help
  if (
    /\b(thank|thanks|appreciate|grateful|are you okay|you okay|you alright|i can help|let me help|need anything|stay safe|glad you're|good job|well done|respect|please)\b/.test(
      norm
    )
  ) {
    return {
      mood: /\b(thank|thanks|grateful|appreciate)\b/.test(norm) ? 'grateful' : 'warm',
      trustDelta: 5,
      reason: 'spoken to with kindness and respect',
      category: 'kindness',
      reactionDirective: 'visibly relaxes a fraction, answering with genuine warmth or appreciation',
    };
  }

  // 6. Normal neutral speech/question
  return {
    mood: trust < 0 ? 'guarded' : prevMood === 'furious' || prevMood === 'offended' ? prevMood : 'calm',
    trustDelta: trust < 0 ? 0 : 1,
    reason: 'ordinary conversation',
    category: 'neutral',
    reactionDirective: 'answers directly and in-character to the exact question asked',
  };
}

/**
 * Applies a per-player emotional & trust reaction onto the target NPC without corrupting
 * other co-op players' relationships with that same NPC!
 */
export function applyNpcSocialReaction(params: {
  npcs: CampaignNpc[] | undefined;
  targetNameOrId: string;
  actor: CharacterProfile;
  text: string;
  clockTotalMinutes?: number;
  contentTone?: WorldContentTone;
}): {
  npcs: CampaignNpc[];
  matchedNpc?: CampaignNpc;
  sentiment?: SpeechSentimentResult;
  newTrust?: number;
} {
  const { npcs, targetNameOrId, actor, text, clockTotalMinutes = 0, contentTone } = params;
  if (!npcs || npcs.length === 0 || !targetNameOrId.trim()) {
    return { npcs: npcs ?? [] };
  }
  const key = targetNameOrId.trim().toLowerCase();
  const idx = npcs.findIndex(
    (n) =>
      n.id.toLowerCase() === key ||
      n.name.trim().toLowerCase() === key ||
      n.name.trim().toLowerCase().includes(key)
  );
  if (idx < 0) return { npcs };

  const prev = npcs[idx];
  const sentiment = evaluateSpeechSentiment({
    text,
    npc: prev,
    actorAccountId: actor.accountId,
    contentTone,
  });

  const prevActorTrust = getNpcTrustForActor(prev, actor.accountId);
  const nextActorTrust = clamp(prevActorTrust + sentiment.trustDelta, -100, 100);
  const nextTrustMap: Record<string, number> = {
    ...(prev.trustByAccount ?? {}),
    [actor.accountId]: nextActorTrust,
  };
  const nextMoodState: NpcMoodState = {
    mood: sentiment.mood,
    reason: `${actor.name}: ${sentiment.reason}`,
    updatedAtMinute: clockTotalMinutes,
  };
  const nextMoodMap: Record<string, NpcMoodState> = {
    ...(prev.moodByAccount ?? {}),
    [actor.accountId]: nextMoodState,
  };

  // Global trust reflects average across players who interacted (or single player's trust in solo)
  const vals = Object.values(nextTrustMap);
  const avgTrust = Math.round(vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length));
  const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 40);
  const memLine =
    sentiment.category !== 'neutral'
      ? `${actor.name} (${sentiment.mood}): "${snippet}"`
      : `${actor.name} said: "${snippet}"`;

  const updatedNpc: CampaignNpc = {
    ...prev,
    trust: avgTrust,
    stance: trustToStance(avgTrust),
    mood: nextMoodState,
    trustByAccount: nextTrustMap,
    moodByAccount: nextMoodMap,
    memory: appendNpcMemoryEntry(prev.memory, memLine, 3),
  };

  const nextList = [...npcs];
  nextList[idx] = updatedNpc;
  return {
    npcs: nextList,
    matchedNpc: updatedNpc,
    sentiment,
    newTrust: nextActorTrust,
  };
}

/**
 * Applies an LLM-authored `NPC_FEELING:` director adjustment (Layer 3 nuance) to a specific player-NPC pair.
 */
export function applyDirectorNpcFeeling(params: {
  npcs: CampaignNpc[] | undefined;
  npcName: string;
  actorAccountId?: string;
  mood: NpcMoodKind;
  trustDelta: number;
  reason?: string;
  clockTotalMinutes?: number;
}): CampaignNpc[] {
  const { npcs, npcName, actorAccountId, mood, trustDelta, reason, clockTotalMinutes = 0 } = params;
  if (!npcs || npcs.length === 0 || !npcName.trim()) return npcs ?? [];
  const key = npcName.trim().toLowerCase();
  const clampedDelta = clamp(Math.round(trustDelta), -15, 15);

  return npcs.map((n) => {
    if (n.name.trim().toLowerCase() !== key && !n.name.trim().toLowerCase().includes(key)) {
      return n;
    }
    const prevTrust = getNpcTrustForActor(n, actorAccountId);
    const nextTrust = clamp(prevTrust + clampedDelta, -100, 100);
    const moodObj: NpcMoodState = { mood, ...(reason ? { reason } : {}), updatedAtMinute: clockTotalMinutes };
    const trustByAccount = actorAccountId
      ? { ...(n.trustByAccount ?? {}), [actorAccountId]: nextTrust }
      : n.trustByAccount;
    const moodByAccount = actorAccountId
      ? { ...(n.moodByAccount ?? {}), [actorAccountId]: moodObj }
      : n.moodByAccount;
    const globalTrust = trustByAccount
      ? Math.round(
          Object.values(trustByAccount).reduce((a, b) => a + b, 0) /
            Math.max(1, Object.values(trustByAccount).length)
        )
      : nextTrust;
    return {
      ...n,
      trust: globalTrust,
      stance: trustToStance(globalTrust),
      mood: moodObj,
      ...(trustByAccount ? { trustByAccount } : {}),
      ...(moodByAccount ? { moodByAccount } : {}),
      ...(reason ? { memory: appendNpcMemoryEntry(n.memory, reason, 3) } : {}),
    };
  });
}

/**
 * Gently cools heated/intense NPC moods back toward calm/guarded after ~3 simulated hours.
 */
export function coolNpcMoodsOverMinutes(
  npcs: CampaignNpc[] | undefined,
  currentTotalMinutes: number
): CampaignNpc[] | undefined {
  if (!npcs || npcs.length === 0) return npcs;
  let changed = false;
  const coolOne = (m: NpcMoodState | undefined, stance: CampaignNpc['stance']): NpcMoodState | undefined => {
    if (!m || m.mood === 'calm' || m.mood === 'guarded') return m;
    if (typeof m.updatedAtMinute === 'number' && currentTotalMinutes - m.updatedAtMinute >= 180) {
      changed = true;
      return {
        mood: stance === 'wary' || stance === 'hostile' ? 'guarded' : 'calm',
        updatedAtMinute: currentTotalMinutes,
      };
    }
    return m;
  };
  const next = npcs.map((n) => {
    const nextMood = coolOne(n.mood, n.stance);
    let nextByAcc = n.moodByAccount;
    if (n.moodByAccount) {
      const updatedMap: Record<string, NpcMoodState> = {};
      for (const [accId, ms] of Object.entries(n.moodByAccount)) {
        updatedMap[accId] = coolOne(ms, n.stance) ?? ms;
      }
      nextByAcc = updatedMap;
    }
    return nextMood !== n.mood || nextByAcc !== n.moodByAccount
      ? { ...n, ...(nextMood ? { mood: nextMood } : {}), ...(nextByAcc ? { moodByAccount: nextByAcc } : {}) }
      : n;
  });
  return changed ? next : npcs;
}

/**
 * Auto-Bubble Recovery:
 * If the LLM forgets to emit `[NPC_REPLY: <Name>] "..."` during a direct Say turn and instead
 * embeds quoted speech inside normal prose, extracts the spoken line(s) cleanly into the NPC's
 * dedicated `Says` bubble and leaves the passive body-language prose for the Narrator!
 */
export function extractFallbackNpcSpeech(
  prose: string,
  expectedNpcName: string
): { npcLine: string; remainingProse: string } | null {
  const clean = prose.trim();
  if (!clean || !expectedNpcName.trim()) return null;

  // Find quoted speech ("..." or “...”) of reasonable length
  const quoteMatches = Array.from(clean.matchAll(/["“]([^"”]{4,320})["”]/g));
  if (quoteMatches.length === 0) return null;

  const npcLine = quoteMatches
    .slice(0, 2)
    .map((m) => m[1].trim())
    .join(' ');

  // Remove the extracted quote segments and common "he/she says," glue to leave crisp body language
  let remaining = clean;
  for (const m of quoteMatches.slice(0, 2)) {
    remaining = remaining.replace(m[0], '');
  }
  remaining = remaining
    .replace(/\b(?:he|she|they)\s+(?:says?|replies?|snaps?|mutters?|asks?|answers?)[,.]?\s*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^\s*[,.:;—-]+\s*/, '')
    .trim();

  return {
    npcLine,
    remainingProse: remaining,
  };
}
