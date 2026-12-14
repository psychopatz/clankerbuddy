import type {
  ActionBeatCategory,
  CharacterProfile,
  StoryEntry,
  StorybookCardMeta,
  TravelMode,
  WorldConfig,
  WorldContentTone,
} from '../../types/rpg';

export interface TravelVerbResolution {
  mode: TravelMode;
  verb: string;
  emoji: string;
  isFootprint: boolean;
}

const TRAVEL_META: Record<TravelMode, Omit<TravelVerbResolution, 'mode'>> = {
  walk: { verb: 'walks', emoji: '👣', isFootprint: true },
  limp: { verb: 'limps', emoji: '🩹', isFootprint: true },
  crawl: { verb: 'crawls', emoji: '🐢', isFootprint: true },
  run: { verb: 'sprints', emoji: '🏃', isFootprint: true },
  sneak: { verb: 'sneaks', emoji: '🤫', isFootprint: true },
  bike: { verb: 'bikes', emoji: '🚲', isFootprint: false },
  motorcycle: { verb: 'rides a motorcycle', emoji: '🏍️', isFootprint: false },
  car: { verb: 'drives', emoji: '🚗', isFootprint: false },
  horse: { verb: 'rides', emoji: '🐎', isFootprint: false },
  boat: { verb: 'sails', emoji: '⛵', isFootprint: false },
  fly: { verb: 'flies', emoji: '🪽', isFootprint: false },
};

/**
 * Strips runaway parenthetical regionAnchor descriptions from room titles so banners & cards
 * never truncate mid-sentence (e.g. "Residential Neighborhood (Buffton, fictional modern...").
 */
export function cleanRoomTitleForDisplay(raw: string | undefined | null): string {
  if (!raw) return 'Unknown Location';
  let clean = raw.trim();
  // Strip overly long trailing parenthetical descriptions (usually leaked regionAnchor prose)
  clean = clean.replace(/\s*\([^)]{26,}\)?\s*$/, '').trim();
  // Strip unclosed trailing parentheticals from earlier hard slices
  clean = clean.replace(/\s*\([^)]*$/, '').trim();
  return clean.slice(0, 64) || raw.trim().slice(0, 64);
}

/**
 * Infers the actor's movement verb & animated icon from action text, owned transport gear,
 * and anatomical injuries (leg fractures -> limps, critically downed -> crawls).
 */
export function inferTravelMode(params: {
  actor?: CharacterProfile | null;
  actionText?: string;
}): TravelVerbResolution {
  const text = (params.actionText || '').toLowerCase();
  const gearHay = (params.actor?.gear ?? [])
    .map((g) => `${g.name} ${(g.tags ?? []).join(' ')}`)
    .join(' ')
    .toLowerCase();

  let mode: TravelMode = 'walk';

  // 1. Explicit verb in player's action text takes priority
  if (/\b(motorcycle|motorbike|chopper|scooter)\b/.test(text)) mode = 'motorcycle';
  else if (/\b(drive|car|truck|van|sedan|suv|jeep|vehicle)\b/.test(text)) mode = 'car';
  else if (/\b(bike|bicycle|pedal|cycle)\b/.test(text)) mode = 'bike';
  else if (/\b(horse|steed|mount|gallop)\b/.test(text)) mode = 'horse';
  else if (/\b(boat|raft|kayak|canoe|sail|row)\b/.test(text)) mode = 'boat';
  else if (/\b(fly|glide|soar|jetpack|hover)\b/.test(text)) mode = 'fly';
  else if (/\b(crawl|drag myself|inch)\b/.test(text)) mode = 'crawl';
  else if (/\b(sprint|run|dash|bolt|jog|rush)\b/.test(text)) mode = 'run';
  else if (/\b(sneak|creep|tiptoe|slip|stalk|quietly)\b/.test(text)) mode = 'sneak';
  else if (/\b(limp|hobble|stagger)\b/.test(text)) mode = 'limp';
  else {
    // 2. Check severe injuries first (can't casually walk with a shattered leg or 15 HP)
    const body = params.actor?.body;
    const hp = params.actor?.hp ?? 100;
    const legWounded = Boolean(
      body?.parts &&
        (['UpperLeg_L', 'UpperLeg_R', 'LowerLeg_L', 'LowerLeg_R', 'Foot_L', 'Foot_R'] as const).some(
          (pid) => (body.parts[pid]?.wounds?.length ?? 0) > 0
        )
    );
    if (hp <= 20 || params.actor?.condition?.toLowerCase() === 'downed') {
      mode = 'crawl';
    } else if (legWounded) {
      mode = 'limp';
    } else if (/\b(motorcycle|motorbike|scooter)\b/.test(gearHay)) {
      mode = 'motorcycle';
    } else if (/\b(car keys|truck|sedan|jeep|van)\b/.test(gearHay)) {
      mode = 'car';
    } else if (/\b(bicycle|bike)\b/.test(gearHay)) {
      mode = 'bike';
    } else if (/\b(horse|steed|saddle)\b/.test(gearHay)) {
      mode = 'horse';
    }
  }

  return { mode, ...TRAVEL_META[mode] };
}

export const ACTION_BEAT_STYLE: Record<
  ActionBeatCategory,
  { emoji: string; label: string; borderCls: string; badgeCls: string }
> = {
  combat: {
    emoji: '⚔️',
    label: 'Combat',
    borderCls: 'border-rose-500/45 bg-rose-950/30',
    badgeCls: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
  },
  intimate: {
    emoji: '🔥',
    label: 'Intimate',
    borderCls: 'border-pink-500/45 bg-pink-950/30',
    badgeCls: 'bg-pink-500/20 text-pink-200 border-pink-500/40',
  },
  medical: {
    emoji: '🩹',
    label: 'Medical',
    borderCls: 'border-emerald-500/40 bg-emerald-950/25',
    badgeCls: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40',
  },
  craft: {
    emoji: '🔨',
    label: 'Crafting',
    borderCls: 'border-amber-500/40 bg-amber-950/25',
    badgeCls: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
  },
  gift: {
    emoji: '🎁',
    label: 'Gift & Bond',
    borderCls: 'border-fuchsia-500/40 bg-fuchsia-950/25',
    badgeCls: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-500/40',
  },
  work: {
    emoji: '💼',
    label: 'Work Shift',
    borderCls: 'border-teal-500/40 bg-teal-950/25',
    badgeCls: 'bg-teal-500/20 text-teal-200 border-teal-500/40',
  },
  stealth: {
    emoji: '🤫',
    label: 'Stealth',
    borderCls: 'border-indigo-500/40 bg-indigo-950/25',
    badgeCls: 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40',
  },
  social: {
    emoji: '💬',
    label: 'Social',
    borderCls: 'border-sky-500/40 bg-sky-950/25',
    badgeCls: 'bg-sky-500/20 text-sky-200 border-sky-500/40',
  },
  action: {
    emoji: '⚡',
    label: 'Action',
    borderCls: 'border-amber-500/35 bg-zinc-900/75',
    badgeCls: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
  },
};

/**
 * Unified beat classifier (combines deterministic rules + optional Decision Model category hint)
 * so fighting, intimate/erotic scenes, crafting, medical, gifts, shifts, and stealth all share
 * one consistent illustrated Storybook bubble pipeline.
 */
export function classifyActionBeat(params: {
  text: string;
  decisionCategory?: string | null;
  inCombat?: boolean;
  usedItemName?: string;
  targetLabel?: string;
  worldTone?: WorldContentTone;
}): StorybookCardMeta {
  const hay = `${params.text} ${params.decisionCategory || ''} ${params.usedItemName || ''}`.toLowerCase();
  const dec = (params.decisionCategory || '').toLowerCase();

  let actionCategory: ActionBeatCategory = 'action';

  if (
    /\b(sex|make love|kiss|seduce|caress|undress|intimate|cuddle|embrace|flirt|bedroom|passion|romance|propose|marry)\b/.test(
      hay
    ) ||
    dec.includes('intimate') ||
    dec.includes('romance')
  ) {
    actionCategory = 'intimate';
  } else if (
    params.inCombat ||
    /\b(attack|strike|slash|shoot|stab|punch|kick|bash|smash|swing|fire at|ambush|fight|kill|tackle|grapple|guard|parry)\b/.test(
      hay
    ) ||
    dec.includes('combat')
  ) {
    actionCategory = 'combat';
  } else if (
    /\b(bandage|heal|treat|stitch|suture|splint|disinfect|antiseptic|medkit|first aid|triage|painkiller)\b/.test(
      hay
    ) ||
    dec.includes('medical') ||
    dec.includes('first')
  ) {
    actionCategory = 'medical';
  } else if (
    /\b(craft|build|barricade|repair|fix|forge|brew|assemble|duct tape|weld|board up)\b/.test(hay) ||
    dec.includes('craft') ||
    dec.includes('mech')
  ) {
    actionCategory = 'craft';
  } else if (/\b(gift|give|present|offer|deliver)\b/.test(hay)) {
    actionCategory = 'gift';
  } else if (/\b(shift|work at|clock in|job|barista|patrol duty)\b/.test(hay)) {
    actionCategory = 'work';
  } else if (
    /\b(sneak|hide|stealth|creep|lockpick|pickpocket|slip past|eavesdrop|scout)\b/.test(hay) ||
    dec.includes('stealth') ||
    dec.includes('scout')
  ) {
    actionCategory = 'stealth';
  } else if (
    /\b(talk|ask|persuade|negotiate|trade|barter|convince|interrogate|comfort|chat|greet)\b/.test(hay) ||
    dec.includes('social') ||
    dec.includes('persua')
  ) {
    actionCategory = 'social';
  }

  const style = ACTION_BEAT_STYLE[actionCategory];
  return {
    cardType: 'action_beat',
    actionCategory,
    emoji: style.emoji,
    ...(params.targetLabel ? { targetName: params.targetLabel } : {}),
  };
}

/**
 * Builds a rich, coherent image-generation prompt for ANY Storybook card
 * (Travel Bubble, World Event Bubble, Action/Combat/Intimate Beat, or GM Narrative).
 */
export function buildStorybookImagePrompt(entry: StoryEntry, world: WorldConfig): string {
  const settingCue = (world.setting || world.title || 'grounded tabletop RPG').slice(0, 140);
  const loc = cleanRoomTitleForDisplay(entry.cardMeta?.destination || world.location);
  const weather = entry.cardMeta?.weatherLabel || world.weather?.customLabel || world.weather?.kind || '';
  const meta = entry.cardMeta;

  if (meta?.cardType === 'travel') {
    return `Cinematic tabletop RPG travel illustration, ${entry.authorName} ${meta.travelVerb || 'traveling'} toward ${loc}${weather ? `, weather: ${weather}` : ''}, atmospheric perspective, expressive lighting, setting: ${settingCue}, painterly concept art, no text or watermark`;
  }

  if (meta?.cardType === 'event') {
    return `Dramatic tabletop RPG event illustration at ${loc}: ${meta.headline || entry.content.slice(0, 140)}${weather ? `, weather: ${weather}` : ''}, setting: ${settingCue}, rich moody lighting, painterly concept art, no text or watermark`;
  }

  if (meta?.cardType === 'action_beat') {
    const cat = meta.actionCategory || 'action';
    const moodCue =
      cat === 'combat'
        ? 'dynamic action combat pose, dramatic kinetic motion, tense shadows'
        : cat === 'intimate'
          ? 'warm candlelit intimate romantic moment, soft cinematic bokeh, tasteful artistic composition'
          : cat === 'medical'
            ? 'focused field triage moment, warm lantern light, emotional realism'
            : cat === 'craft'
              ? 'hands-on workshop crafting detail, warm sparks and tools'
              : cat === 'stealth'
                ? 'tense stealth silhouette in low light, atmospheric shadows'
                : 'vivid character action scene, expressive lighting';
    return `Tabletop RPG scene illustration at ${loc}, ${entry.authorName}${meta.targetName ? ` with ${meta.targetName}` : ''}: ${entry.content.slice(0, 150)}, ${moodCue}, setting: ${settingCue}, painterly concept art, no text or watermark`;
  }

  return `Cinematic tabletop RPG scene illustration at ${loc}${weather ? ` (${weather})` : ''}: ${entry.content.slice(0, 180)}, setting: ${settingCue}, painterly concept art, no text or watermark`;
}
