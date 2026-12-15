import type {
  CampaignNpc,
  CharacterProfile,
  NpcConversationPhase,
  NpcMoodKind,
  NpcMoodState,
  NpcRelationshipAxes,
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

/**
 * Project Hoomans-inspired Fog-of-War & Identity Reveal helpers.
 * Unmet NPCs in other rooms stay completely hidden until encountered in the same room.
 * Met NPCs display as `Stranger (Role)` until the player asks their name, trades/gifts/hires them,
 * or the NPC introduces themselves.
 */
export function isNpcMetByActor(npc: CampaignNpc, accountId?: string): boolean {
  if (!accountId) return true;
  if (npc.followingAccountId === accountId) return true;
  return Boolean(npc.metByAccount?.[accountId]);
}

export function isNpcNameKnownByActor(npc: CampaignNpc, accountId?: string): boolean {
  if (!accountId) return true;
  if (npc.followingAccountId === accountId) return true;
  return Boolean(npc.nameKnownByAccount?.[accountId]);
}

export function getNpcDisplayNameForActor(npc: CampaignNpc, accountId?: string): string {
  if (isNpcNameKnownByActor(npc, accountId)) return npc.name;
  const roleLabel = npc.role?.trim() || 'Local';
  return `Stranger (${roleLabel})`;
}

export function isAskingForNpcName(rawText: string): boolean {
  const norm = normalizeSpeechForSentiment(rawText);
  return /\b(what'?s your name|what is your name|who are you|who might you be|what do i call you|what should i call you|introduce yourself|know your name|catch your name|tell me your name|got a name|have a name)\b/.test(
    norm
  );
}

export function isAskingPersonalSecrets(rawText: string): boolean {
  const norm = normalizeSpeechForSentiment(rawText);
  return /\b(what drives you|why are you here|what are you afraid of|tell me about yourself|your story|your past|what motivates you|what matters to you|what'?s your goal|what is your goal|any weaknesses|what do you care about)\b/.test(
    norm
  );
}

export function isNpcSecretsKnownByActor(npc: CampaignNpc, accountId?: string): boolean {
  if (!accountId) return true;
  if (npc.followingAccountId === accountId) return true;
  if (npc.secretsKnownByAccount?.[accountId]) return true;
  const rel = getNpcRelationshipForActor(npc, accountId);
  return rel.phase === 'open_rapport' || rel.phase === 'close_bond';
}

export function revealNpcSecretsForActor(
  npcs: CampaignNpc[] | undefined,
  targetNameOrId: string,
  accountId: string
): { npcs: CampaignNpc[]; revealedNpc?: CampaignNpc } {
  if (!npcs || npcs.length === 0 || !targetNameOrId.trim() || !accountId) {
    return { npcs: npcs ?? [] };
  }
  const key = targetNameOrId.trim().toLowerCase();
  let revealedNpc: CampaignNpc | undefined;
  const next = npcs.map((n) => {
    const disp = getNpcDisplayNameForActor(n, accountId).toLowerCase();
    const matches =
      n.id.toLowerCase() === key ||
      n.name.trim().toLowerCase() === key ||
      n.name.trim().toLowerCase().includes(key) ||
      disp === key;
    if (!matches) return n;
    if (n.secretsKnownByAccount?.[accountId]) return n;
    const updated: CampaignNpc = {
      ...n,
      metByAccount: { ...(n.metByAccount ?? {}), [accountId]: true },
      secretsKnownByAccount: { ...(n.secretsKnownByAccount ?? {}), [accountId]: true },
    };
    revealedNpc = updated;
    return updated;
  });
  return { npcs: next, revealedNpc };
}

export function computeConversationPhase(
  axes: { trust: number; warmth: number; respect: number; tension: number },
  hasInteracted: boolean
): NpcConversationPhase {
  if (axes.tension >= 55 || axes.trust <= -20) return 'strained';
  if (axes.trust >= 50 && axes.warmth >= 55 && axes.tension <= 30) return 'close_bond';
  if (axes.trust >= 22 && axes.warmth >= 30 && axes.tension <= 40) return 'open_rapport';
  if (!hasInteracted) return 'first_contact';
  return 'guarded_talk';
}

export const CONVERSATION_PHASE_LABELS: Record<
  NpcConversationPhase,
  { label: string; badgeClass: string }
> = {
  first_contact: { label: 'First Contact', badgeClass: 'bg-zinc-800 text-zinc-300' },
  guarded_talk: { label: 'Guarded', badgeClass: 'bg-amber-950/60 text-amber-200' },
  open_rapport: { label: 'Open Rapport', badgeClass: 'bg-emerald-500/20 text-emerald-200' },
  strained: { label: 'Strained', badgeClass: 'bg-rose-500/25 text-rose-200' },
  close_bond: { label: 'Close Bond', badgeClass: 'bg-pink-500/20 text-pink-200' },
};

export function getNpcRelationshipForActor(
  npc: CampaignNpc,
  accountId?: string
): NpcRelationshipAxes {
  if (accountId && npc.relByAccount?.[accountId]) {
    return npc.relByAccount[accountId];
  }
  const trust = getNpcTrustForActor(npc, accountId);
  const warmth = clamp(Math.round(trust * 0.6), -100, 100);
  const respect = clamp(Math.round(trust * 0.5), -100, 100);
  const tension = trust < 0 ? clamp(Math.abs(trust), 15, 100) : npc.stance === 'wary' ? 30 : 12;
  const hasInteracted = Boolean(accountId && npc.trustByAccount && accountId in npc.trustByAccount);
  return {
    trust,
    warmth,
    respect,
    tension,
    phase: computeConversationPhase({ trust, warmth, respect, tension }, hasInteracted),
    topics: [],
  };
}

export function markRoomNpcsMet(
  npcs: CampaignNpc[] | undefined,
  nodeId: string,
  accountId: string
): CampaignNpc[] | undefined {
  if (!npcs || npcs.length === 0 || !nodeId || !accountId) return npcs;
  let changed = false;
  const next = npcs.map((n) => {
    if (!n.alive || n.currentNodeId !== nodeId) return n;
    if (n.metByAccount?.[accountId]) return n;
    changed = true;
    return {
      ...n,
      metByAccount: { ...(n.metByAccount ?? {}), [accountId]: true },
    };
  });
  return changed ? next : npcs;
}

export function revealNpcNameForActor(
  npcs: CampaignNpc[] | undefined,
  targetNameOrId: string,
  accountId: string
): { npcs: CampaignNpc[]; revealedNpc?: CampaignNpc } {
  if (!npcs || npcs.length === 0 || !targetNameOrId.trim() || !accountId) {
    return { npcs: npcs ?? [] };
  }
  const key = targetNameOrId.trim().toLowerCase();
  let revealedNpc: CampaignNpc | undefined;
  const next = npcs.map((n) => {
    const disp = getNpcDisplayNameForActor(n, accountId).toLowerCase();
    const matches =
      n.id.toLowerCase() === key ||
      n.name.trim().toLowerCase() === key ||
      n.name.trim().toLowerCase().includes(key) ||
      disp === key ||
      n.role.trim().toLowerCase() === key;
    if (!matches) return n;
    if (n.nameKnownByAccount?.[accountId] && n.metByAccount?.[accountId]) {
      return n;
    }
    const updated: CampaignNpc = {
      ...n,
      metByAccount: { ...(n.metByAccount ?? {}), [accountId]: true },
      nameKnownByAccount: { ...(n.nameKnownByAccount ?? {}), [accountId]: true },
    };
    revealedNpc = updated;
    return updated;
  });
  return { npcs: next, revealedNpc };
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

  // 3a. Physical social / intimate / rough gestures in Act mode (spank, slap, grope, hug, kiss, shove)
  if (/\b(spank|spanks|grope|gropes|pinch|pinches|smack|smacks)\b/.test(norm)) {
    if (isRomantic && contentTone === 'mature_18') {
      return {
        mood: 'flattered',
        trustDelta: 2,
        reason: 'playful physical teasing with a close partner',
        category: 'romance',
        reactionDirective: 'reacts with a startled gasp or sharp teasing retort, matching their close dynamic',
      };
    }
    if (isRomantic) {
      return {
        mood: 'awkward',
        trustDelta: -4,
        reason: 'sudden unwanted physical grab/spank during tense survival',
        category: 'crude_advance',
        reactionDirective:
          'whips around startled and visibly annoyed, swatting their hand away and snapping at them to focus',
      };
    }
    return {
      mood: 'furious',
      trustDelta: -18,
      reason: 'unwanted physical groping/spanking by a non-partner',
      category: 'crude_advance',
      reactionDirective:
        'recoils furiously, shoving them back or slapping their hand away with sharp anger and disgust',
    };
  }
  if (/\b(slap|slaps|shove|shoves|push|pushes|punch|punches|kick|kicks)\b/.test(norm)) {
    return {
      mood: 'furious',
      trustDelta: -16,
      reason: 'physically struck or shoved',
      category: 'threat',
      reactionDirective: 'staggers back, glaring furiously and raising their guard against further aggression',
    };
  }
  if (/\b(hug|hugs|embrace|embraces|kiss|kisses|hold|holds|comfort|comforts|pat|pats)\b/.test(norm)) {
    if (isRomantic || trust >= 25) {
      return {
        mood: 'warm',
        trustDelta: 4,
        reason: 'warm physical affection or comfort',
        category: 'kindness',
        reactionDirective: 'accepts the gesture warmly, tension easing slightly with a genuine human reaction',
      };
    }
    return {
      mood: 'awkward',
      trustDelta: -2,
      reason: 'unexpected physical closeness from someone they barely know',
      category: 'neutral',
      reactionDirective: 'stiffens slightly and steps back, maintaining polite but guarded personal space',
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
  nameRevealed?: boolean;
  secretsRevealed?: boolean;
} {
  const { npcs, targetNameOrId, actor, text, clockTotalMinutes = 0, contentTone } = params;
  if (!npcs || npcs.length === 0 || !targetNameOrId.trim()) {
    return { npcs: npcs ?? [] };
  }
  const key = targetNameOrId.trim().toLowerCase();
  const idx = npcs.findIndex((n) => {
    const disp = getNpcDisplayNameForActor(n, actor.accountId).toLowerCase();
    return (
      n.id.toLowerCase() === key ||
      n.name.trim().toLowerCase() === key ||
      n.name.trim().toLowerCase().includes(key) ||
      disp === key ||
      n.role.trim().toLowerCase() === key
    );
  });
  if (idx < 0) return { npcs };

  const prev = npcs[idx];
  const baseSentiment = evaluateSpeechSentiment({
    text,
    npc: prev,
    actorAccountId: actor.accountId,
    contentTone,
  });

  // Trait-aware emotional scaling so NPC traits mechanically shape social reactions!
  const traitHay = [...(prev.traits ?? []), prev.flaw ?? '', prev.personalityProfile?.temperament ?? '']
    .join(' ')
    .toLowerCase();
  const isHotTempered = /\b(hot[- ]?tempered|proud|volatile|irritable|abrasive|fierce)\b/.test(traitHay);
  const isSuspicious = /\b(suspicious|paranoid|guarded|cynical|distrustful|wary)\b/.test(traitHay);
  const isEmpathetic = /\b(empathetic|forgiving|kind|warm|gentle|compassionate|soft[- ]?hearted)\b/.test(traitHay);

  let scaledTrustDelta = baseSentiment.trustDelta;
  let tensionMult = 1;
  if (baseSentiment.category === 'insult' || baseSentiment.category === 'threat') {
    if (isHotTempered) {
      scaledTrustDelta = Math.round(scaledTrustDelta * 1.4);
      tensionMult = 1.35;
    }
  } else if (baseSentiment.category === 'apology' || baseSentiment.category === 'kindness') {
    if (isEmpathetic) {
      scaledTrustDelta = Math.round(scaledTrustDelta * 1.4);
      tensionMult = 1.35;
    } else if (isSuspicious) {
      scaledTrustDelta = Math.max(1, Math.round(scaledTrustDelta * 0.75));
      tensionMult = 0.75;
    }
  }
  const sentiment: SpeechSentimentResult = {
    ...baseSentiment,
    trustDelta: scaledTrustDelta,
  };

  const prevRel = getNpcRelationshipForActor(prev, actor.accountId);
  const prevActorTrust = getNpcTrustForActor(prev, actor.accountId);
  const nextActorTrust = clamp(prevActorTrust + sentiment.trustDelta, -100, 100);

  // 4-axis deltas driven by social category
  let warmthDelta = 0;
  let respectDelta = 0;
  let tensionDelta = 0;
  let topicTag: string | null = null;
  switch (sentiment.category) {
    case 'insult':
      warmthDelta = -14;
      respectDelta = -10;
      tensionDelta = 24;
      topicTag = 'insult';
      break;
    case 'threat':
      warmthDelta = -12;
      respectDelta = -6;
      tensionDelta = 28;
      topicTag = 'threat';
      break;
    case 'crude_advance':
      warmthDelta = -10;
      respectDelta = -12;
      tensionDelta = 18;
      topicTag = 'boundaries';
      break;
    case 'romance':
      warmthDelta = 8;
      respectDelta = 2;
      tensionDelta = -6;
      topicTag = 'romance';
      break;
    case 'apology':
      warmthDelta = 6;
      respectDelta = 5;
      tensionDelta = -14;
      topicTag = 'apology';
      break;
    case 'kindness':
      warmthDelta = 8;
      respectDelta = 6;
      tensionDelta = -8;
      topicTag = 'kindness';
      break;
    default:
      warmthDelta = 2;
      respectDelta = 1;
      tensionDelta = -3;
      break;
  }

  const nextWarmth = clamp(prevRel.warmth + warmthDelta, -100, 100);
  const nextRespect = clamp(prevRel.respect + respectDelta, -100, 100);
  const nextTension = clamp(prevRel.tension + Math.round(tensionDelta * tensionMult), 0, 100);
  const prevTopics = prevRel.topics ?? [];
  const nextTopics = topicTag
    ? [...prevTopics.filter((t) => t !== topicTag), topicTag].slice(-4)
    : prevTopics;
  const nextRel: NpcRelationshipAxes = {
    trust: nextActorTrust,
    warmth: nextWarmth,
    respect: nextRespect,
    tension: nextTension,
    phase: computeConversationPhase(
      { trust: nextActorTrust, warmth: nextWarmth, respect: nextRespect, tension: nextTension },
      true
    ),
    topics: nextTopics,
  };

  const askedName = isAskingForNpcName(text);
  const wasNameKnown = isNpcNameKnownByActor(prev, actor.accountId);
  const nameRevealed = askedName && !wasNameKnown;

  const wasSecretsKnown = isNpcSecretsKnownByActor(prev, actor.accountId);
  const unlockSecretsNow =
    !wasSecretsKnown &&
    (nextRel.phase === 'open_rapport' ||
      nextRel.phase === 'close_bond' ||
      (isAskingPersonalSecrets(text) && nextActorTrust >= 5));
  const nextSecretsMap: Record<string, boolean> = unlockSecretsNow
    ? { ...(prev.secretsKnownByAccount ?? {}), [actor.accountId]: true }
    : prev.secretsKnownByAccount ?? {};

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
  const nextRelMap: Record<string, NpcRelationshipAxes> = {
    ...(prev.relByAccount ?? {}),
    [actor.accountId]: nextRel,
  };
  const nextMetMap: Record<string, boolean> = {
    ...(prev.metByAccount ?? {}),
    [actor.accountId]: true,
  };
  const nextNameKnownMap: Record<string, boolean> = nameRevealed
    ? { ...(prev.nameKnownByAccount ?? {}), [actor.accountId]: true }
    : prev.nameKnownByAccount ?? {};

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
    relByAccount: nextRelMap,
    metByAccount: nextMetMap,
    ...(Object.keys(nextNameKnownMap).length > 0 ? { nameKnownByAccount: nextNameKnownMap } : {}),
    ...(Object.keys(nextSecretsMap).length > 0 ? { secretsKnownByAccount: nextSecretsMap } : {}),
    memory: appendNpcMemoryEntry(prev.memory, memLine, 3),
  };

  const nextList = [...npcs];
  nextList[idx] = updatedNpc;
  return {
    npcs: nextList,
    matchedNpc: updatedNpc,
    sentiment,
    newTrust: nextActorTrust,
    nameRevealed,
    ...(unlockSecretsNow ? { secretsRevealed: true } : {}),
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
