import type {
  CampaignMap,
  CampaignNpc,
  CharacterProfile,
  GoalCondition,
  GoalKind,
  GoalReward,
  GoalScope,
  GoalStatus,
  NpcRelationshipStage,
  NpcStance,
  RuleComparator,
  UiIconSpec,
  WorldClock,
  WorldConfig,
  WorldGoalDef,
} from '../../types/rpg';
import { sanitizeUiIconSpec } from './svgSanitize';
import { slugifyMeterId } from './worldSchema';

const VALID_GOAL_KINDS = new Set<GoalKind>(['main', 'side', 'personal', 'hidden']);
const VALID_GOAL_STATUS = new Set<GoalStatus>(['locked', 'active', 'completed', 'failed']);
const VALID_STANCES = new Set<NpcStance>(['hostile', 'wary', 'neutral', 'allied', 'intimate']);
const VALID_STAGES = new Set<NpcRelationshipStage>([
  'stranger',
  'acquaintance',
  'friend',
  'dating',
  'partner',
  'married',
  'rival',
]);
const STAGE_RANK: Record<NpcRelationshipStage, number> = {
  rival: -1,
  stranger: 0,
  acquaintance: 1,
  friend: 2,
  dating: 3,
  partner: 4,
  married: 5,
};
const VALID_OPS = new Set<RuleComparator>(['<=', '>=', '<', '>', '==', '!=']);

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function compareNum(actual: number, op: RuleComparator, target: number): boolean {
  switch (op) {
    case '<=':
      return actual <= target;
    case '>=':
      return actual >= target;
    case '<':
      return actual < target;
    case '>':
      return actual > target;
    case '==':
      return actual === target;
    case '!=':
      return actual !== target;
  }
}

function normalizeCondition(raw: unknown): GoalCondition | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const kind = String(c.kind ?? c.type ?? '').toLowerCase().trim();
  if (!kind) return null;

  if (kind === 'reach_location' || kind === 'location' || kind === 'travel' || kind === 'destination') {
    const location = String(c.location ?? c.target ?? c.place ?? '').trim().slice(0, 64);
    if (!location) return null;
    return {
      kind: 'reach_location',
      location,
      ...(c.requireCleared ? { requireCleared: true } : {}),
    };
  }
  if (kind === 'survive_days' || kind === 'survive') {
    const days = clamp(Math.round(Number(c.days ?? c.day ?? c.count ?? c.value ?? 3) || 3), 1, 365);
    return { kind: 'survive_days', days };
  }
  if (kind === 'npc_survive_days' || kind === 'protect_npc' || kind === 'keep_npc_alive') {
    const npcName = String(c.npcName ?? c.npc ?? c.target ?? '').trim().slice(0, 48);
    if (!npcName) return null;
    const days = clamp(Math.round(Number(c.days ?? c.day ?? c.count ?? c.value ?? 3) || 3), 1, 365);
    return { kind: 'npc_survive_days', npcName, days };
  }
  if (kind === 'collect_items' || kind === 'collect_item' || kind === 'has_item' || kind === 'gather') {
    const itemNameOrTag = String(c.itemNameOrTag ?? c.item ?? c.tag ?? c.target ?? '').trim().slice(0, 48);
    if (!itemNameOrTag) return null;
    const count = clamp(Math.round(Number(c.count ?? c.qty ?? 1) || 1), 1, 99);
    return { kind: 'collect_items', itemNameOrTag, count };
  }
  if (kind === 'npc_has_item' || kind === 'deliver_item' || kind === 'give_npc_item') {
    const npcName = String(c.npcName ?? c.npc ?? '').trim().slice(0, 48);
    const itemNameOrTag = String(c.itemNameOrTag ?? c.item ?? c.tag ?? c.target ?? '').trim().slice(0, 48);
    if (!npcName || !itemNameOrTag) return null;
    const count = clamp(Math.round(Number(c.count ?? c.qty ?? 1) || 1), 1, 99);
    return { kind: 'npc_has_item', npcName, itemNameOrTag, count };
  }
  if (kind === 'defeat_target' || kind === 'kill_target' || kind === 'kill' || kind === 'eliminate') {
    const targetName = String(c.targetName ?? c.target ?? c.enemy ?? '').trim().slice(0, 48);
    if (!targetName) return null;
    const count = clamp(Math.round(Number(c.count ?? 1) || 1), 1, 99);
    return { kind: 'defeat_target', targetName, count };
  }
  if (kind === 'npc_relation' || kind === 'romance' || kind === 'bond' || kind === 'intimate' || kind === 'ally') {
    const npcName = String(c.npcName ?? c.npc ?? c.target ?? '').trim().slice(0, 48);
    if (!npcName) return null;
    const rawStance = String(c.stance ?? (kind === 'intimate' || kind === 'romance' ? 'intimate' : kind === 'ally' ? 'allied' : '')).toLowerCase().trim();
    const stance: NpcStance | undefined = VALID_STANCES.has(rawStance as NpcStance)
      ? (rawStance as NpcStance)
      : /intim|romanc|lover|sex/.test(rawStance)
        ? 'intimate'
        : /allied|ally|friend|trust/.test(rawStance)
          ? 'allied'
          : undefined;
    const rawStage = String(c.stage ?? c.relationshipStage ?? '').toLowerCase().trim();
    const stage: NpcRelationshipStage | undefined = VALID_STAGES.has(rawStage as NpcRelationshipStage)
      ? (rawStage as NpcRelationshipStage)
      : /marr|wed|spouse/.test(rawStage)
        ? 'married'
        : /partner|engaged|fiance/.test(rawStage)
          ? 'partner'
          : /dat|girlfriend|boyfriend|lover/.test(rawStage)
            ? 'dating'
            : /friend/.test(rawStage)
              ? 'friend'
              : undefined;
    const minTrust = Number.isFinite(Number(c.minTrust)) ? clamp(Math.round(Number(c.minTrust)), -100, 100) : undefined;
    const flag = typeof c.flag === 'string' && c.flag.trim() ? slugifyMeterId(c.flag) : undefined;
    return {
      kind: 'npc_relation',
      npcName,
      ...(stance ? { stance } : {}),
      ...(stage ? { stage } : {}),
      ...(minTrust !== undefined ? { minTrust } : {}),
      ...(flag ? { flag } : {}),
    };
  }
  if (kind === 'has_flag' || kind === 'flag') {
    const flag = slugifyMeterId(String(c.flag ?? c.target ?? c.value ?? ''));
    return flag ? { kind: 'has_flag', flag } : null;
  }
  if (kind === 'reach_meter' || kind === 'meter') {
    const meterId = slugifyMeterId(String(c.meterId ?? c.meter ?? c.target ?? ''));
    const value = Number(c.value ?? c.threshold ?? 50);
    const op = VALID_OPS.has(c.op as RuleComparator) ? (c.op as RuleComparator) : '>=';
    return meterId && Number.isFinite(value) ? { kind: 'reach_meter', meterId, op, value } : null;
  }
  if (kind === 'reach_currency' || kind === 'currency' || kind === 'money' || kind === 'gold') {
    const amount = clamp(Math.round(Number(c.amount ?? c.value ?? c.target ?? 100) || 100), 1, 999999);
    return { kind: 'reach_currency', amount };
  }
  if (kind === 'explore_nodes' || kind === 'visit_nodes' || kind === 'explore') {
    const count = clamp(Math.round(Number(c.count ?? c.value ?? c.target ?? 3) || 3), 1, 50);
    return { kind: 'explore_nodes', count };
  }
  if (kind === 'clear_nodes' || kind === 'clear_rooms' || kind === 'clear') {
    const count = clamp(Math.round(Number(c.count ?? c.value ?? c.target ?? 2) || 2), 1, 50);
    return { kind: 'clear_nodes', count };
  }
  return null;
}

function sanitizeRewards(raw: unknown): GoalReward | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: GoalReward = {};
  if (Number.isFinite(Number(r.money)) && Number(r.money) !== 0) {
    out.money = clamp(Math.round(Number(r.money)), -9999, 99999);
  }
  if (Number.isFinite(Number(r.fateTokens)) && Number(r.fateTokens) > 0) {
    out.fateTokens = clamp(Math.round(Number(r.fateTokens)), 1, 3);
  }
  if (typeof r.setFlag === 'string' && r.setFlag.trim()) {
    out.setFlag = slugifyMeterId(r.setFlag);
  }
  if (typeof r.itemName === 'string' && r.itemName.trim()) {
    out.itemName = r.itemName.trim().slice(0, 44);
  }
  if (typeof r.toast === 'string' && r.toast.trim()) {
    out.toast = r.toast.trim().slice(0, 120);
  }
  if (r.meterDeltas && typeof r.meterDeltas === 'object') {
    const deltas: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.meterDeltas as Record<string, unknown>)) {
      const id = slugifyMeterId(k);
      if (id && Number.isFinite(Number(v)) && Number(v) !== 0) {
        deltas[id] = clamp(Math.round(Number(v)), -100, 100);
      }
    }
    if (Object.keys(deltas).length > 0) out.meterDeltas = deltas;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function sanitizeGoalDef(raw: Partial<WorldGoalDef> | Record<string, unknown>): WorldGoalDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 56) : '';
  if (!title || title.length < 2) return null;
  const id =
    slugifyMeterId(typeof obj.id === 'string' && obj.id.trim() ? obj.id : title) ||
    `goal-${Date.now().toString(36).slice(-4)}`;
  const rawKind = String(obj.kind ?? 'side').toLowerCase().trim();
  const kind: GoalKind = VALID_GOAL_KINDS.has(rawKind as GoalKind) ? (rawKind as GoalKind) : 'side';
  const scope: GoalScope = obj.scope === 'personal' || kind === 'personal' ? 'personal' : 'party';
  const requiresFlag =
    typeof obj.requiresFlag === 'string' && obj.requiresFlag.trim()
      ? slugifyMeterId(obj.requiresFlag)
      : undefined;
  const rawStatus = String(obj.status ?? (requiresFlag ? 'locked' : 'active')).toLowerCase().trim();
  const status: GoalStatus = VALID_GOAL_STATUS.has(rawStatus as GoalStatus)
    ? (rawStatus as GoalStatus)
    : requiresFlag
      ? 'locked'
      : 'active';

  const rawConds = Array.isArray(obj.conditions)
    ? obj.conditions
    : obj.condition
      ? [obj.condition]
      : [];
  const conditions = rawConds
    .map(normalizeCondition)
    .filter((c): c is GoalCondition => Boolean(c))
    .slice(0, 6);
  if (conditions.length === 0) return null;

  const icon: UiIconSpec =
    sanitizeUiIconSpec(obj.icon) ??
    ({
      kind: 'emoji',
      value: kind === 'main' ? '🎯' : kind === 'personal' ? '⭐' : kind === 'hidden' ? '🗝️' : '📌',
    } as UiIconSpec);

  const deadlineDay = Number.isFinite(Number(obj.deadlineDay))
    ? clamp(Math.round(Number(obj.deadlineDay)), 1, 365)
    : undefined;
  const rewards = sanitizeRewards(obj.rewards);

  return {
    id,
    title,
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim().slice(0, 180)
        : title,
    icon,
    kind,
    scope,
    ...(typeof obj.ownerAccountId === 'string' && obj.ownerAccountId.trim()
      ? { ownerAccountId: obj.ownerAccountId.trim() }
      : {}),
    status,
    ...(requiresFlag ? { requiresFlag } : {}),
    ...(deadlineDay !== undefined ? { deadlineDay } : {}),
    ...(obj.endsCampaign ? { endsCampaign: true } : {}),
    logic: obj.logic === 'ANY' ? 'ANY' : 'ALL',
    conditions,
    ...(rewards ? { rewards } : {}),
    ...(typeof obj.progressLabel === 'string' && obj.progressLabel.trim()
      ? { progressLabel: obj.progressLabel.trim().slice(0, 96) }
      : {}),
    source: obj.source === 'gm' || obj.source === 'player' ? obj.source : 'schema',
  };
}

function findNpcByName(npcs: CampaignNpc[], query: string): CampaignNpc | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  return (
    npcs.find((n) => n.name.toLowerCase() === q) ??
    npcs.find((n) => n.name.toLowerCase().includes(q) || q.includes(n.name.toLowerCase()))
  );
}

function countMatchingItems(items: { name: string; tags?: string[] }[], query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  let total = 0;
  for (const it of items) {
    const nameMatch = it.name.toLowerCase().includes(q);
    const tagMatch = (it.tags ?? []).some((t) => t.toLowerCase() === q || t.toLowerCase().includes(q));
    if (nameMatch || tagMatch) total += 1;
  }
  return total;
}

function evaluateSingleGoalCondition(
  c: GoalCondition,
  ctx: {
    world: Pick<WorldConfig, 'location' | 'campaignMap' | 'npcs' | 'worldFlags' | 'defeatedTargets'>;
    participants: CharacterProfile[];
    clock?: WorldClock;
  }
): { met: boolean; failed?: boolean; label: string } {
  const day = ctx.clock?.day ?? 1;
  const flags = new Set((ctx.world.worldFlags ?? []).map((f) => f.toLowerCase()));
  const npcs = ctx.world.npcs ?? [];
  const map: CampaignMap | undefined = ctx.world.campaignMap;

  switch (c.kind) {
    case 'reach_location': {
      const target = c.location.trim().toLowerCase();
      const matchingNodes = (map?.nodes ?? []).filter((n) => n.title.toLowerCase().includes(target));
      const inCurrent = (ctx.world.location || '').toLowerCase().includes(target);
      const met = c.requireCleared
        ? matchingNodes.some((n) => n.cleared)
        : inCurrent || matchingNodes.some((n) => n.visited);
      return {
        met,
        label: met ? `Reached ${c.location}` : `${c.requireCleared ? 'Clear' : 'Reach'} ${c.location}`,
      };
    }
    case 'survive_days': {
      const met = day >= c.days;
      return { met, label: `Day ${Math.min(day, c.days)}/${c.days}` };
    }
    case 'npc_survive_days': {
      const npc = findNpcByName(npcs, c.npcName);
      if (npc && !npc.alive) {
        return { met: false, failed: true, label: `${npc.name} died` };
      }
      const met = day >= c.days && (!npc || npc.alive);
      return { met, label: `${c.npcName} alive · Day ${Math.min(day, c.days)}/${c.days}` };
    }
    case 'collect_items': {
      const need = c.count ?? 1;
      const allGear = ctx.participants.flatMap((p) => p.gear ?? []);
      const have = countMatchingItems(allGear, c.itemNameOrTag);
      return {
        met: have >= need,
        label: `${c.itemNameOrTag} ${Math.min(have, need)}/${need}`,
      };
    }
    case 'npc_has_item': {
      const need = c.count ?? 1;
      const npc = findNpcByName(npcs, c.npcName);
      if (npc && !npc.alive) {
        return { met: false, failed: true, label: `${npc.name} died` };
      }
      const npcItems = [
        ...(npc?.pack ?? []),
        ...(npc?.stock ?? []).filter((s) => s.qty > 0).map((s) => s.item),
      ];
      const have = countMatchingItems(npcItems, c.itemNameOrTag);
      return {
        met: have >= need,
        label: `${c.npcName}: ${c.itemNameOrTag} ${Math.min(have, need)}/${need}`,
      };
    }
    case 'defeat_target': {
      const need = c.count ?? 1;
      const q = c.targetName.trim().toLowerCase();
      let kills = 0;
      for (const [k, v] of Object.entries(ctx.world.defeatedTargets ?? {})) {
        if (k.toLowerCase().includes(q) || q.includes(k.toLowerCase())) {
          kills += v;
        }
      }
      return {
        met: kills >= need,
        label: `Defeat ${c.targetName} ${Math.min(kills, need)}/${need}`,
      };
    }
    case 'npc_relation': {
      const npc = findNpcByName(npcs, c.npcName);
      if (npc && !npc.alive) {
        return { met: false, failed: true, label: `${npc.name} died` };
      }
      const flagMet = c.flag ? flags.has(c.flag.toLowerCase()) : false;
      const stanceMet = c.stance ? npc?.stance === c.stance : true;
      const stageMet = c.stage
        ? STAGE_RANK[npc?.relationshipStage ?? 'stranger'] >= STAGE_RANK[c.stage]
        : true;
      const trustMet = c.minTrust !== undefined ? (npc?.trust ?? 0) >= c.minTrust : true;
      const hasCriterion = Boolean(c.stance || c.stage || c.minTrust !== undefined);
      const met = flagMet || (Boolean(npc) && stanceMet && stageMet && trustMet && hasCriterion);
      const targetDesc = c.stage
        ? c.stage
        : c.stance
          ? c.stance
          : c.minTrust !== undefined
            ? `Trust ${c.minTrust}+`
            : c.flag || 'bond';
      return {
        met,
        label: `${c.npcName}: ${npc?.relationshipStage || npc?.stance || 'unknown'} → ${targetDesc}`,
      };
    }
    case 'has_flag': {
      const met = flags.has(c.flag.toLowerCase());
      return { met, label: met ? `Milestone: ${c.flag}` : `Pending: ${c.flag.replace(/_/g, ' ')}` };
    }
    case 'reach_meter': {
      const vals = ctx.participants.map((p) => p.customMeters?.[c.meterId] ?? 0);
      const best = vals.length > 0 ? Math.max(...vals) : 0;
      const met = vals.some((v) => compareNum(v, c.op, c.value));
      return { met, label: `${c.meterId} ${best} (${c.op} ${c.value})` };
    }
    case 'reach_currency': {
      const totalMoney = ctx.participants.reduce((sum, p) => sum + (p.wallet ?? 0), 0);
      return {
        met: totalMoney >= c.amount,
        label: `Wealth ${Math.min(totalMoney, c.amount)}/${c.amount}`,
      };
    }
    case 'explore_nodes': {
      const visited = (ctx.world.campaignMap?.nodes ?? []).filter((n) => n.visited).length;
      return {
        met: visited >= c.count,
        label: `Explore landmarks ${Math.min(visited, c.count)}/${c.count}`,
      };
    }
    case 'clear_nodes': {
      const cleared = (ctx.world.campaignMap?.nodes ?? []).filter((n) => n.cleared).length;
      return {
        met: cleared >= c.count,
        label: `Clear landmarks ${Math.min(cleared, c.count)}/${c.count}`,
      };
    }
  }
}

export interface GoalEvaluationResult {
  goals: WorldGoalDef[];
  newlyUnlocked: WorldGoalDef[];
  newlyCompleted: WorldGoalDef[];
  newlyFailed: WorldGoalDef[];
  addedFlags: string[];
  toasts: { title: string; description: string; variant: 'success' | 'warning' | 'info' }[];
  triggeredCampaignVictory: boolean;
  rewardMoneyDelta: number;
  rewardFateTokensDelta: number;
  rewardMeterDeltas: Record<string, number>;
  rewardItemNames: string[];
}

/**
 * Evaluates all active/locked goals deterministically against live world, NPC, clock, inventory,
 * and combat state. Safe to run on every turn, clock tick, and combat resolution.
 */
export function evaluateWorldGoals(params: {
  goals: WorldGoalDef[];
  world: Pick<WorldConfig, 'location' | 'campaignMap' | 'npcs' | 'worldFlags' | 'defeatedTargets'>;
  participants: CharacterProfile[];
  clock?: WorldClock;
}): GoalEvaluationResult {
  const flags = new Set((params.world.worldFlags ?? []).map((f) => f.toLowerCase()));
  const day = params.clock?.day ?? 1;

  const newlyUnlocked: WorldGoalDef[] = [];
  const newlyCompleted: WorldGoalDef[] = [];
  const newlyFailed: WorldGoalDef[] = [];
  const addedFlags: string[] = [];
  const toasts: GoalEvaluationResult['toasts'] = [];
  let triggeredCampaignVictory = false;
  let rewardMoneyDelta = 0;
  let rewardFateTokensDelta = 0;
  const rewardMeterDeltas: Record<string, number> = {};
  const rewardItemNames: string[] = [];

  const updated = params.goals.map((g) => {
    let next: WorldGoalDef = { ...g };

    // Unlock chained goals when requiresFlag is set
    if (next.status === 'locked' && next.requiresFlag && flags.has(next.requiresFlag.toLowerCase())) {
      next.status = 'active';
      newlyUnlocked.push(next);
      toasts.push({
        variant: 'info',
        title: `New Goal Unlocked: ${next.title}`,
        description: next.description,
      });
    }

    if (next.status !== 'active') return next;

    // Scope personal goals strictly to their owner when ownerAccountId is set
    const scopedParticipants =
      next.scope === 'personal' && next.ownerAccountId
        ? params.participants.filter((p) => p.accountId === next.ownerAccountId)
        : params.participants;
    const results = next.conditions.map((c) =>
      evaluateSingleGoalCondition(c, { ...params, participants: scopedParticipants })
    );
    next.progressLabel = results.map((r) => r.label).join(' · ').slice(0, 96);

    const anyFailed = results.some((r) => r.failed);
    const expired = next.deadlineDay !== undefined && day > next.deadlineDay;
    const isMet =
      next.logic === 'ANY' ? results.some((r) => r.met) : results.length > 0 && results.every((r) => r.met);

    if (isMet) {
      next.status = 'completed';
      newlyCompleted.push(next);
      if (next.endsCampaign) triggeredCampaignVictory = true;
      if (next.rewards?.setFlag) {
        addedFlags.push(next.rewards.setFlag);
        flags.add(next.rewards.setFlag.toLowerCase());
      }
      if (next.rewards?.money) rewardMoneyDelta += next.rewards.money;
      if (next.rewards?.fateTokens) rewardFateTokensDelta += next.rewards.fateTokens;
      if (next.rewards?.itemName) rewardItemNames.push(next.rewards.itemName);
      if (next.rewards?.meterDeltas) {
        for (const [k, v] of Object.entries(next.rewards.meterDeltas)) {
          rewardMeterDeltas[k] = (rewardMeterDeltas[k] ?? 0) + v;
        }
      }
      toasts.push({
        variant: 'success',
        title: `Goal Completed: ${next.title}`,
        description: next.rewards?.toast || next.description,
      });
    } else if (anyFailed || expired) {
      next.status = 'failed';
      newlyFailed.push(next);
      toasts.push({
        variant: 'warning',
        title: `Goal Failed: ${next.title}`,
        description: expired ? `Deadline (Day ${next.deadlineDay}) passed.` : next.progressLabel || next.description,
      });
    }

    return next;
  });

  return {
    goals: updated,
    newlyUnlocked,
    newlyCompleted,
    newlyFailed,
    addedFlags,
    toasts,
    triggeredCampaignVictory,
    rewardMoneyDelta,
    rewardFateTokensDelta,
    rewardMeterDeltas,
    rewardItemNames,
  };
}

/**
 * Applies custom WorldRuleBlock goal actions (`unlock_goal`, `complete_goal`, `fail_goal`)
 * cleanly so custom LLM scenario rules can drive quest progression directly.
 */
export function applyRuleGoalActions(
  goals: WorldGoalDef[],
  actions: Array<{ kind: 'unlock_goal' | 'complete_goal' | 'fail_goal'; goalId: string }>
): {
  goals: WorldGoalDef[];
  toasts: { title: string; description: string; variant: 'success' | 'warning' | 'info' }[];
} {
  if (!actions || actions.length === 0 || goals.length === 0) {
    return { goals, toasts: [] };
  }
  const toasts: { title: string; description: string; variant: 'success' | 'warning' | 'info' }[] = [];
  const nextGoals = goals.map((g) => {
    let next = g;
    for (const act of actions) {
      if (g.id.toLowerCase() !== act.goalId.toLowerCase()) continue;
      if (act.kind === 'unlock_goal' && next.status === 'locked') {
        next = { ...next, status: 'active' };
        toasts.push({
          variant: 'info',
          title: `Goal Unlocked: ${next.title}`,
          description: next.description,
        });
      } else if (act.kind === 'complete_goal' && next.status !== 'completed') {
        next = { ...next, status: 'completed' };
        toasts.push({
          variant: 'success',
          title: `Goal Completed: ${next.title}`,
          description: next.rewards?.toast || next.description,
        });
      } else if (act.kind === 'fail_goal' && next.status === 'active') {
        next = { ...next, status: 'failed' };
        toasts.push({
          variant: 'warning',
          title: `Goal Failed: ${next.title}`,
          description: next.description,
        });
      }
    }
    return next;
  });
  return { goals: nextGoals, toasts };
}

/**
 * Compact prompt line injected into LIVE WORLD TRUTH so the GM LLM tracks active goals without bloat.
 */
export function formatActiveGoalsForPrompt(goals: WorldGoalDef[] | undefined): string {
  const active = (goals ?? []).filter((g) => g.status === 'active').slice(0, 5);
  if (active.length === 0) return '';
  const lines = active.map(
    (g) =>
      `- [${g.kind.toUpperCase()}] ${g.title}${g.progressLabel ? ` (${g.progressLabel})` : ''}${g.deadlineDay ? ` [by Day ${g.deadlineDay}]` : ''}`
  );
  return `ACTIVE GOALS:\n${lines.join('\n')}`;
}
