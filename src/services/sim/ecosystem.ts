import type {
  CampaignMap,
  CampaignMapNode,
  CampaignNpc,
  CharacterProfile,
  NpcRelationshipStage,
  NpcScheduleSlot,
  SkillId,
  WorldClock,
  WorldJobDef,
  WorldRecurringBillDef,
  WorldSchema,
} from '../../types/rpg';
import { SKILL_ORDER } from './skills';
import { sanitizeUiIconSpec } from './svgSanitize';
import { slugifyMeterId } from './worldSchema';

const VALID_SKILLS = new Set<SkillId>(SKILL_ORDER);

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function sanitizeScheduleSlot(raw: unknown): NpcScheduleSlot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const startHour = clamp(Math.round(Number(r.startHour ?? 8) || 0), 0, 23);
  const endHour = clamp(Math.round(Number(r.endHour ?? startHour + 4) || 12), 1, 24);
  const locationHint = String(r.locationHint ?? r.location ?? r.place ?? '').trim().slice(0, 48);
  const activity = String(r.activity ?? r.task ?? 'Going about their day').trim().slice(0, 64);
  if (!locationHint) return null;
  return { startHour, endHour, locationHint, activity };
}

export function sanitizeJobDef(raw: unknown): WorldJobDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, 40) : '';
  if (!title || title.length < 2) return null;
  const id = slugifyMeterId(typeof r.id === 'string' && r.id.trim() ? r.id : title) || `job-${Date.now().toString(36).slice(-3)}`;
  const payPerShift = clamp(Math.round(Number(r.payPerShift ?? r.payMoney ?? r.pay ?? 35) || 35), 1, 9999);
  const derivedHours =
    r.hoursSpent ?? r.hours ?? (Number.isFinite(Number(r.minutesSpent)) ? Math.max(1, Math.round(Number(r.minutesSpent) / 60)) : 4);
  const hoursSpent = clamp(Math.round(Number(derivedHours) || 4), 1, 12);
  const fatigueCost = clamp(Math.round(Number(r.fatigueCost ?? r.staminaCost ?? hoursSpent * 5) || hoursSpent * 5), 0, 60);
  const skill = typeof r.skill === 'string' && VALID_SKILLS.has(r.skill as SkillId) ? (r.skill as SkillId) : undefined;
  return {
    id,
    title,
    icon: sanitizeUiIconSpec(r.icon) ?? { kind: 'emoji', value: '💼' },
    ...(typeof r.locationHint === 'string' && r.locationHint.trim()
      ? { locationHint: r.locationHint.trim().slice(0, 48) }
      : {}),
    payPerShift,
    hoursSpent,
    ...(skill ? { skill } : {}),
    fatigueCost,
  };
}

export function sanitizeRecurringBillDef(raw: unknown): WorldRecurringBillDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const label = typeof r.label === 'string' ? r.label.trim().slice(0, 40) : '';
  if (!label || label.length < 2) return null;
  const id = slugifyMeterId(typeof r.id === 'string' && r.id.trim() ? r.id : label) || `bill-${Date.now().toString(36).slice(-3)}`;
  const amount = clamp(Math.round(Number(r.amount ?? 100) || 100), 1, 99999);
  const everyNDays = clamp(Math.round(Number(r.everyNDays ?? r.everyDays ?? r.intervalDays ?? 7) || 7), 1, 60);
  const lastPaidDay = Number.isFinite(Number(r.lastPaidDay)) ? Math.max(0, Math.round(Number(r.lastPaidDay))) : 1;
  const onUnpaidFlag =
    typeof r.onUnpaidFlag === 'string' && r.onUnpaidFlag.trim()
      ? slugifyMeterId(r.onUnpaidFlag)
      : `${id}_overdue`;
  return {
    id,
    label,
    icon: sanitizeUiIconSpec(r.icon) ?? { kind: 'emoji', value: '🧾' },
    amount,
    everyNDays,
    lastPaidDay,
    onUnpaidFlag,
  };
}

function isHourInSlot(hour: number, slot: NpcScheduleSlot): boolean {
  if (slot.startHour <= slot.endHour) {
    return hour >= slot.startHour && hour < slot.endHour;
  }
  // Overnight wrap (e.g. 22..6)
  return hour >= slot.startHour || hour < slot.endHour;
}

/**
 * Moves living, non-following NPCs across the World Graph based on their time-of-day schedule
 * so towns, bakeries, clinics, and homes feel genuinely alive and populated.
 */
export function tickNpcSchedules(
  npcs: CampaignNpc[] | undefined,
  map: CampaignMap | undefined,
  hour: number
): { npcs: CampaignNpc[]; movedSummaries: string[] } {
  if (!npcs || npcs.length === 0 || !map || map.nodes.length === 0) {
    return { npcs: npcs ?? [], movedSummaries: [] };
  }

  const movedSummaries: string[] = [];
  const nextNpcs = npcs.map((npc) => {
    if (!npc.alive || npc.followingAccountId || !npc.schedule || npc.schedule.length === 0) {
      return npc;
    }
    const activeSlot = npc.schedule.find((s) => isHourInSlot(hour, s));
    if (!activeSlot) return npc;

    const hint = activeSlot.locationHint.toLowerCase();
    const targetNode =
      map.nodes.find((n) => n.title.toLowerCase().includes(hint)) ??
      map.nodes.find((n) => (n.summary || '').toLowerCase().includes(hint)) ??
      (npc.homeNodeId ? map.nodes.find((n) => n.id === npc.homeNodeId) : undefined);

    if (!targetNode) return npc;
    const prevNodeId = npc.currentNodeId ?? npc.homeNodeId;
    if (prevNodeId === targetNode.id && npc.note === activeSlot.activity) {
      return npc;
    }
    if (prevNodeId !== targetNode.id) {
      movedSummaries.push(`${npc.name} moved to ${targetNode.title} (${activeSlot.activity}).`);
    }
    return {
      ...npc,
      currentNodeId: targetNode.id,
      lastSeenNodeId: targetNode.id,
      note: activeSlot.activity,
    };
  });

  return { npcs: nextNpcs, movedSummaries };
}

export function deriveRelationshipStage(
  trust: number,
  currentStage?: NpcRelationshipStage,
  stance?: CampaignNpc['stance']
): NpcRelationshipStage {
  if (currentStage === 'married') return 'married';
  if (trust <= -30 || stance === 'hostile') return 'rival';
  if (stance === 'intimate' && trust >= 75) return 'partner';
  if (trust >= 65 || stance === 'intimate') return 'dating';
  if (trust >= 35 || stance === 'allied') return 'friend';
  if (trust >= 10) return 'acquaintance';
  return currentStage && currentStage !== 'rival' ? currentStage : 'stranger';
}

export const RELATIONSHIP_STAGE_META: Record<NpcRelationshipStage, { emoji: string; label: string }> = {
  rival: { emoji: '💢', label: 'Rival' },
  stranger: { emoji: '👤', label: 'Stranger' },
  acquaintance: { emoji: '👋', label: 'Acquaintance' },
  friend: { emoji: '🤝', label: 'Friend' },
  dating: { emoji: '❤️', label: 'Dating' },
  partner: { emoji: '💞', label: 'Partner' },
  married: { emoji: '💍', label: 'Married' },
};

/**
 * Transfers an item from a player's gear to an NPC's pack, checks likes/dislikes,
 * adjusts trust & relationshipStage, and supports proposing marriage at high trust (e.g. Ring!).
 */
export function giveGiftToNpc(params: {
  actor: CharacterProfile;
  npc: CampaignNpc;
  itemId: string;
}): {
  ok: boolean;
  error?: string;
  updatedActor: CharacterProfile;
  updatedNpc: CampaignNpc;
  trustDelta: number;
  reaction: 'loved' | 'liked' | 'disliked' | 'proposal';
  summary: string;
} {
  const { actor, npc, itemId } = params;
  if (!npc.alive) {
    return {
      ok: false,
      error: `${npc.name} is no longer alive.`,
      updatedActor: actor,
      updatedNpc: npc,
      trustDelta: 0,
      reaction: 'disliked',
      summary: '',
    };
  }
  const gearIdx = (actor.gear ?? []).findIndex((g) => g.id === itemId);
  if (gearIdx < 0) {
    return {
      ok: false,
      error: 'Item not found in your pack.',
      updatedActor: actor,
      updatedNpc: npc,
      trustDelta: 0,
      reaction: 'disliked',
      summary: '',
    };
  }
  const item = actor.gear![gearIdx];
  const nextGear = [...(actor.gear ?? [])];
  nextGear.splice(gearIdx, 1);

  const hay = `${item.name} ${(item.tags ?? []).join(' ')}`.toLowerCase();
  const isLoved = (npc.likes ?? []).some((lk) => hay.includes(lk.toLowerCase()));
  const isDisliked = (npc.dislikes ?? []).some((dl) => hay.includes(dl.toLowerCase()));
  const isRing = /\b(ring|engagement|wedding|band)\b/i.test(hay);

  const curTrust = npc.trust ?? 0;
  let trustDelta = isDisliked ? -12 : isLoved ? 18 : 8;
  let reaction: 'loved' | 'liked' | 'disliked' | 'proposal' = isDisliked
    ? 'disliked'
    : isLoved
      ? 'loved'
      : 'liked';

  let nextTrust = clamp(curTrust + trustDelta, -100, 100);
  let nextStage = deriveRelationshipStage(nextTrust, npc.relationshipStage, npc.stance);
  let nextStance = npc.stance;

  if (isRing && curTrust >= 70 && !isDisliked) {
    trustDelta = 25;
    nextTrust = clamp(curTrust + trustDelta, -100, 100);
    nextStage = 'married';
    nextStance = 'intimate';
    reaction = 'proposal';
  } else if (nextTrust >= 40 && nextStance !== 'intimate') {
    nextStance = 'allied';
  } else if (nextTrust <= -25) {
    nextStance = 'hostile';
  }

  const updatedNpc: CampaignNpc = {
    ...npc,
    trust: nextTrust,
    stance: nextStance,
    relationshipStage: nextStage,
    pack: [...(npc.pack ?? []), item],
  };

  const summary =
    reaction === 'proposal'
      ? `${actor.name} proposed to ${npc.name} with ${item.name} — they said YES! (💍 Married · Trust ${nextTrust})`
      : reaction === 'loved'
        ? `${npc.name} loved the ${item.name}! (+${trustDelta} Trust → ${nextTrust}, ${RELATIONSHIP_STAGE_META[nextStage].label})`
        : reaction === 'disliked'
          ? `${npc.name} wasn't thrilled about ${item.name}. (${trustDelta} Trust → ${nextTrust})`
          : `${actor.name} gave ${item.name} to ${npc.name}. (+${trustDelta} Trust → ${nextTrust})`;

  return {
    ok: true,
    updatedActor: { ...actor, gear: nextGear },
    updatedNpc,
    trustDelta,
    reaction,
    summary,
  };
}

/**
 * Works a repeatable job shift: advances the world clock, pays wallet wages,
 * and applies realistic fatigue/hunger/thirst exertion.
 */
export function workJobShift(params: {
  actor: CharacterProfile;
  job: WorldJobDef;
  clock: WorldClock;
  schema?: WorldSchema;
}): {
  updatedActor: CharacterProfile;
  updatedClock: WorldClock;
  wagesEarned: number;
  summary: string;
} {
  const { actor, job, clock, schema } = params;
  const skillLvl = job.skill ? actor.skills?.[job.skill]?.level ?? 0 : 0;
  const wagesEarned = Math.round(job.payPerShift * (1 + skillLvl * 0.1));
  const nextTotal = clock.totalMinutes + job.hoursSpent * 60;
  const updatedClock: WorldClock = {
    totalMinutes: nextTotal,
    day: Math.floor(nextTotal / 1440) + 1,
    hour: Math.floor((nextTotal % 1440) / 60),
    minute: nextTotal % 60,
  };
  const fatigueAdd = job.fatigueCost ?? job.hoursSpent * 5;

  const nextNeeds = actor.needs
    ? {
        ...actor.needs,
        fatigue: clamp(actor.needs.fatigue + fatigueAdd, 0, 100),
        hunger: clamp(actor.needs.hunger + job.hoursSpent * 4, 0, 100),
        thirst: clamp(actor.needs.thirst + job.hoursSpent * 5, 0, 100),
      }
    : actor.needs;

  const currencyLabel = schema?.currency?.name || 'Gold';
  const updatedActor: CharacterProfile = {
    ...actor,
    wallet: (actor.wallet ?? 0) + wagesEarned,
    ...(nextNeeds ? { needs: nextNeeds } : {}),
  };

  return {
    updatedActor,
    updatedClock,
    wagesEarned,
    summary: `${actor.name} worked a ${job.hoursSpent}h ${job.title} shift and earned +${wagesEarned} ${currencyLabel}.`,
  };
}

/**
 * Evaluates recurring bills/rent whenever the world day advances.
 * Automatically deducts from the party's shared/lead wallet when due, or raises `onUnpaidFlag`.
 */
export function processRecurringBills(params: {
  bills: WorldRecurringBillDef[];
  participants: CharacterProfile[];
  day: number;
  currencyName?: string;
}): {
  bills: WorldRecurringBillDef[];
  participants: CharacterProfile[];
  addedFlags: string[];
  toasts: { title: string; description: string; variant: 'info' | 'warning' }[];
} {
  const { day, currencyName = 'Gold' } = params;
  const nextParticipants = params.participants.map((p) => ({ ...p }));
  const addedFlags: string[] = [];
  const toasts: { title: string; description: string; variant: 'info' | 'warning' }[] = [];

  const nextBills = params.bills.map((bill) => {
    const lastPaid = bill.lastPaidDay ?? 1;
    if (day - lastPaid < bill.everyNDays) return bill;

    // Try deducting from wealthiest player first
    const payer = [...nextParticipants].sort((a, b) => (b.wallet ?? 0) - (a.wallet ?? 0))[0];
    if (payer && (payer.wallet ?? 0) >= bill.amount) {
      payer.wallet = (payer.wallet ?? 0) - bill.amount;
      toasts.push({
        variant: 'info',
        title: `Paid ${bill.label} (-${bill.amount} ${currencyName})`,
        description: `${payer.name} covered the Day ${day} bill. Next due Day ${day + bill.everyNDays}.`,
      });
      return { ...bill, lastPaidDay: day };
    }

    const flag = bill.onUnpaidFlag || `${bill.id}_overdue`;
    addedFlags.push(flag);
    toasts.push({
      variant: 'warning',
      title: `Overdue: ${bill.label} (${bill.amount} ${currencyName})`,
      description: `Not enough ${currencyName} on Day ${day}! Flag "${flag}" triggered.`,
    });
    return { ...bill, lastPaidDay: day };
  });

  return { bills: nextBills, participants: nextParticipants, addedFlags, toasts };
}

/**
 * Generates a realistic 1-line crowd & ambient activity hint for LIVE WORLD TRUTH based on time-of-day.
 */
export function formatRoomPopulationHint(node: CampaignMapNode | null | undefined, hour: number): string {
  if (!node) return '';
  const title = node.title.toLowerCase();
  const isCommercial = /caf|bakery|shop|store|market|tavern|inn|bar|office|clinic|hospital|station|plaza|mall|restaurant/.test(
    title
  );
  const isHome = /house|home|apartment|flat|cabin|dorm|bedroom|camp|shelter/.test(title);
  if (isHome) {
    return hour >= 22 || hour < 6
      ? 'Quiet residential hours — most neighbors are asleep.'
      : 'Quiet residential block with occasional footsteps outside.';
  }
  if (isCommercial) {
    if (hour >= 8 && hour < 18) return 'Active daytime hours — locals, regulars, and staff are around.';
    if (hour >= 18 && hour < 22) return 'Evening wind-down — a few patrons and staff remain.';
    return 'Late-night hours — shutters down, streets mostly empty.';
  }
  return hour >= 7 && hour < 19
    ? 'Daylight hours — moderate local foot traffic nearby.'
    : 'After dark — sparse visibility and few people out.';
}
