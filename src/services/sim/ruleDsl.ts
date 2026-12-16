import type {
  PhysiologyNeeds,
  RuleAction,
  RuleComparator,
  RuleCondition,
  RuleTriggerKind,
  WorldRuleBlock,
  WoundArchetype,
} from '../../types/rpg';
import { sanitizeHexColor, sanitizeInlineSvg } from './svgSanitize';
import { slugifyMeterId } from './worldSchema';

// ---------------------------------------------------------------------------
// Compact `RULE:` DSL Parser & Formatter (Human + LLM Friendly)
// ---------------------------------------------------------------------------

export const VALID_TRIGGERS = new Set<RuleTriggerKind>([
  'on_tick',
  'on_turn_end',
  'on_roll_miss',
  'on_roll_crit',
  'on_enter_room',
  'on_scavenge',
  'on_item_used',
  'on_combat_start',
  'on_combat_round',
  'on_weather_change',
  'on_wound_inflicted',
  'on_custom_action',
  'on_craft',
  'on_sleep',
  'on_barricade_hit',
  'on_facility_built',
]);

const VALID_NEEDS = new Set<keyof PhysiologyNeeds>([
  'hunger',
  'thirst',
  'fatigue',
  'exertion',
  'boredom',
  'stress',
  'pain',
  'wetness',
  'sickness',
]);

const VALID_ARCHETYPES = new Set<WoundArchetype>([
  'scratch',
  'laceration',
  'deep_wound',
  'bite',
  'fracture',
  'burn',
  'embedded',
  'projectile',
  'blunt',
]);

function parseSingleCondition(raw: string): RuleCondition | null {
  let expr = raw.trim();
  if (!expr) return null;
  let negate = false;
  if (/^NOT\s+/i.test(expr)) {
    negate = true;
    expr = expr.replace(/^NOT\s+/i, '').trim();
  }

  // Boolean flags
  if (/^room\.dark$/i.test(expr)) return { kind: 'room_dark', value: !negate };
  if (/^room\.indoor$/i.test(expr)) return { kind: 'room_indoor', value: !negate };
  if (/^room\.outdoor$/i.test(expr)) return { kind: 'room_indoor', value: negate };
  if (/^room\.heated$/i.test(expr)) return { kind: 'room_heated', value: !negate };
  if (/^clock\.isNight$/i.test(expr)) return { kind: 'is_night', value: !negate };
  if (/^party\.alone$/i.test(expr)) return { kind: 'party_alone', value: !negate };
  if (/^in_combat$/i.test(expr)) return { kind: 'in_combat', value: !negate };
  if (/^room\.windows_broken$/i.test(expr)) return { kind: 'room_windows_broken', value: !negate };
  if (/^room\.roof_intact$/i.test(expr)) return { kind: 'room_roof_intact', value: !negate };

  const shMatch = /^room\.shelter\s*(==|!=)\s*["']?(indoor_sealed|covered_open|outdoor)["']?$/i.exec(expr);
  if (shMatch) {
    const isNeq = shMatch[1] === '!=';
    return {
      kind: 'room_shelter',
      shelter: shMatch[2].toLowerCase() as 'indoor_sealed' | 'covered_open' | 'outdoor',
      negate: negate ? !isNeq : isNeq,
    };
  }

  // Function predicates: has_item_tag(x), wearing_tag(x), has_flag(x), chance(35%)
  const fnMatch = /^(has_item_tag|wearing_tag|has_flag|chance)\s*\(\s*([^)]+)\s*\)$/i.exec(expr);
  if (fnMatch) {
    const fn = fnMatch[1].toLowerCase();
    const arg = fnMatch[2].trim().replace(/^["']|["']$/g, '');
    if (fn === 'has_item_tag' && arg) return { kind: 'has_item_tag', tag: arg, negate };
    if (fn === 'wearing_tag' && arg) return { kind: 'wearing_tag', tag: arg, negate };
    if (fn === 'has_flag' && arg) return { kind: 'has_flag', flag: slugifyMeterId(arg), negate };
    if (fn === 'chance') {
      const pct = Number(arg.replace(/%$/, ''));
      if (Number.isFinite(pct)) return { kind: 'chance', percent: Math.max(1, Math.min(100, pct)) };
    }
  }

  // Wound archetype / custom action ID comparisons
  const woundMatch = /^wound\.archetype\s*(==|!=)\s*["']?([a-zA-Z0-9_-]+)["']?$/i.exec(expr);
  if (woundMatch) {
    const arch = woundMatch[2].toLowerCase() as WoundArchetype;
    if (VALID_ARCHETYPES.has(arch)) {
      const isNeq = woundMatch[1] === '!=';
      return { kind: 'wound_archetype', archetype: arch, negate: negate ? !isNeq : isNeq };
    }
  }
  const actMatch = /^action\.id\s*==\s*["']?([a-zA-Z0-9_-]+)["']?$/i.exec(expr);
  if (actMatch) {
    return { kind: 'action_id', actionId: slugifyMeterId(actMatch[1]) };
  }

  // Weather comparison: weather.id == nuclear_winter
  const wMatch = /^weather\.id\s*(==|!=)\s*["']?([a-zA-Z0-9_-]+)["']?$/i.exec(expr);
  if (wMatch) {
    const isNeq = wMatch[1] === '!=';
    return {
      kind: 'weather',
      weatherId: slugifyMeterId(wMatch[2]),
      negate: negate ? !isNeq : isNeq,
    };
  }

  // Numeric comparisons: meter.light <= 0, body.health < 30, needs.hunger >= 80
  const numMatch =
    /^([a-zA-Z0-9_.]+)\s*(<=|>=|==|!=|<|>)\s*(-?\d+(?:\.\d+)?)$/i.exec(expr);
  if (numMatch) {
    const lhs = numMatch[1].toLowerCase();
    const op = numMatch[2] as RuleComparator;
    const val = Number(numMatch[3]);
    if (lhs.startsWith('meter.')) {
      const meterId = slugifyMeterId(lhs.slice(6));
      if (meterId) return { kind: 'meter', meterId, op, value: val };
    }
    if (lhs === 'body.health' || lhs === 'hp') return { kind: 'body_health', op, value: val };
    if (lhs === 'body.bleeding') return { kind: 'body_bleeding', op, value: val };
    if (lhs === 'body.tempc' || lhs === 'body.temp') return { kind: 'body_temp', op, value: val };
    if (lhs === 'room.noise') return { kind: 'room_noise', op, value: val };
    if (lhs === 'day' || lhs === 'clock.day') return { kind: 'day', op, value: val };
    if (lhs.startsWith('needs.')) {
      const needId = lhs.slice(6) as keyof PhysiologyNeeds;
      if (VALID_NEEDS.has(needId)) return { kind: 'need', needId, op, value: val };
    }
  }

  return null;
}

function splitActionCalls(raw: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuote: string | null = null;
  let cur = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inQuote) {
      cur += ch;
      if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseSingleAction(raw: string): RuleAction | null {
  const m = /^([a-zA-Z_]+)\s*\(([\s\S]*)\)$/.exec(raw.trim());
  if (!m) return null;
  const fn = m[1].toLowerCase();
  const argStr = m[2].trim();

  // Split top-level args respecting quotes
  const args: string[] = [];
  let inQuote: string | null = null;
  let cur = '';
  for (let i = 0; i < argStr.length; i += 1) {
    const ch = argStr[i];
    if (inQuote) {
      if (ch === inQuote) inQuote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === ',') {
      args.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim() || args.length > 0) args.push(cur.trim());

  switch (fn) {
    case 'adjust_meter': {
      const meterId = slugifyMeterId(args[0] || '');
      const rawDelta = args[1] || '';
      const perHour = /\/hr|per_?hour/i.test(rawDelta) || /per_?hour/i.test(args[2] || '');
      const delta = Number(rawDelta.replace(/\/hr/i, '').trim());
      if (meterId && Number.isFinite(delta) && delta !== 0) {
        return { kind: 'adjust_meter', meterId, delta: Math.max(-60, Math.min(60, delta)), perHour };
      }
      return null;
    }
    case 'set_meter': {
      const meterId = slugifyMeterId(args[0] || '');
      const value = Number(args[1]);
      if (meterId && Number.isFinite(value)) return { kind: 'set_meter', meterId, value };
      return null;
    }
    case 'trigger_terminal': {
      const cause = (args[0] || 'Overwhelmed').slice(0, 80);
      const forceLethal =
        args[1] !== undefined
          ? /true|lethal|yes/i.test(args[1])
          : undefined;
      return { kind: 'trigger_terminal', cause, ...(forceLethal !== undefined ? { forceLethal } : {}) };
    }
    case 'incapacitate': {
      return { kind: 'incapacitate', reason: (args[0] || 'Incapacitated').slice(0, 80) };
    }
    case 'inflict_wound': {
      const rawArch = (args[0] || 'laceration').toLowerCase() as WoundArchetype;
      const archetype: WoundArchetype = VALID_ARCHETYPES.has(rawArch) ? rawArch : 'laceration';
      const sevNum = Math.max(1, Math.min(4, Math.round(Number(args[1]) || 2))) as 1 | 2 | 3 | 4;
      const label = args[2] ? args[2].slice(0, 44) : undefined;
      return { kind: 'inflict_wound', archetype, severity: sevNum, ...(label ? { label } : {}) };
    }
    case 'roll_difficulty_mod': {
      const d = Math.max(-2, Math.min(2, Math.round(Number(args[0]) || 0))) as -2 | -1 | 1 | 2;
      if (!d) return null;
      return { kind: 'roll_difficulty_mod', delta: d, ...(args[1] ? { category: args[1].slice(0, 28) } : {}) };
    }
    case 'spawn_enemy': {
      const name = (args[0] || 'Wandering Threat').slice(0, 44);
      const vitality = Math.max(1, Math.min(8, Math.round(Number(args[1]) || 2)));
      return { kind: 'spawn_enemy', name, vitality };
    }
    case 'shift_weather': {
      const weatherId = slugifyMeterId(args[0] || '');
      return weatherId ? { kind: 'shift_weather', weatherId } : null;
    }
    case 'adjust_money': {
      const delta = Math.round(Number(args[0]) || 0);
      return delta !== 0 ? { kind: 'adjust_money', delta } : null;
    }
    case 'set_ui_icon': {
      const target = (args[0] || '').toLowerCase();
      const val = (args[1] || '').trim();
      if (target !== 'heart' || !val) return null;
      if (val.toLowerCase().startsWith('svg:') || val.startsWith('<svg')) {
        const cleanSvg = sanitizeInlineSvg(val.replace(/^svg:/i, '').trim());
        if (!cleanSvg) return null;
        return { kind: 'set_ui_icon', target: 'heart', icon: { kind: 'svg', svg: cleanSvg } };
      }
      return { kind: 'set_ui_icon', target: 'heart', icon: { kind: 'emoji', value: val.slice(0, 8) } };
    }
    case 'set_accent': {
      return { kind: 'set_accent', colorHex: sanitizeHexColor(args[0], '#f59e0b') };
    }
    case 'log_event': {
      const text = (args[0] || '').slice(0, 110);
      return text ? { kind: 'log_event', text } : null;
    }
    case 'set_flag': {
      const flag = slugifyMeterId(args[0] || '');
      return flag ? { kind: 'set_flag', flag } : null;
    }
    case 'clear_flag': {
      const flag = slugifyMeterId(args[0] || '');
      return flag ? { kind: 'clear_flag', flag } : null;
    }
    case 'toast': {
      const text = (args[0] || '').slice(0, 110);
      const rawTone = (args[1] || 'warning').toLowerCase();
      const tone =
        rawTone === 'info' || rawTone === 'error' || rawTone === 'success' ? rawTone : 'warning';
      return text ? { kind: 'toast', text, tone } : null;
    }
    case 'adjust_hp': {
      const delta = Math.max(-100, Math.min(100, Math.round(Number(args[0]) || 0)));
      return delta !== 0 ? { kind: 'adjust_hp', delta } : null;
    }
    case 'grant_item': {
      const itemName = (args[0] || '').trim().slice(0, 40);
      return itemName ? { kind: 'grant_item', itemName } : null;
    }
    default:
      return null;
  }
}

/**
 * Parses compact 1-line `RULE:` DSL blocks emitted by players or AI Rule Forge:
 * `RULE: Pitch-Black Death | ON: on_tick | IF: meter.light <= 0 AND room.dark | DO: trigger_terminal("Swallowed by the pitch dark", lethal)`
 */
export function parseWorldRuleDsl(rawText: string): {
  rules: WorldRuleBlock[];
  warnings: string[];
} {
  const rules: WorldRuleBlock[] = [];
  const warnings: string[] = [];

  for (const rawLine of rawText.split('\n')) {
    const line = rawLine.trim().replace(/^[-*•]\s*/, '');
    if (!/^RULE\s*:/i.test(line)) continue;

    const segments = line.split('|').map((s) => s.trim());
    const name = segments[0].replace(/^RULE\s*:\s*/i, '').trim().slice(0, 48);
    let trigger: RuleTriggerKind = 'on_tick';
    let logic: 'ALL' | 'ANY' = 'ALL';
    const conditions: RuleCondition[] = [];
    const actions: RuleAction[] = [];
    let cooldownMinutes: number | undefined;
    let narrativeHint: string | undefined;

    for (const seg of segments.slice(1)) {
      if (/^ON\s*:/i.test(seg)) {
        const t = seg.replace(/^ON\s*:\s*/i, '').trim().toLowerCase() as RuleTriggerKind;
        if (VALID_TRIGGERS.has(t)) trigger = t;
      } else if (/^IF\s*:/i.test(seg)) {
        const body = seg.replace(/^IF\s*:\s*/i, '').trim();
        const isOr = /\s+OR\s+/i.test(body) && !/\s+AND\s+/i.test(body);
        logic = isOr ? 'ANY' : 'ALL';
        const parts = body.split(isOr ? /\s+OR\s+/i : /\s+AND\s+/i);
        for (const p of parts) {
          const parsed = parseSingleCondition(p);
          if (parsed) conditions.push(parsed);
          else if (p.trim()) warnings.push(`Skipped unknown condition "${p.trim()}" in "${name}".`);
        }
      } else if (/^DO\s*:/i.test(seg)) {
        const body = seg.replace(/^DO\s*:\s*/i, '').trim();
        for (const call of splitActionCalls(body)) {
          const parsed = parseSingleAction(call);
          if (parsed) actions.push(parsed);
          else if (call.trim()) warnings.push(`Skipped unknown action "${call.trim()}" in "${name}".`);
        }
      } else if (/^COOLDOWN\s*:/i.test(seg)) {
        const num = Number(seg.replace(/^COOLDOWN\s*:\s*/i, '').replace(/[^0-9]/g, ''));
        if (Number.isFinite(num) && num > 0) cooldownMinutes = Math.min(1440, num);
      } else if (/^HINT\s*:/i.test(seg)) {
        narrativeHint = seg.replace(/^HINT\s*:\s*/i, '').trim().slice(0, 120);
      }
    }

    if (name && actions.length > 0) {
      rules.push({
        id: `rule-${slugifyMeterId(name) || rules.length}-${rules.length}`,
        name,
        enabled: true,
        trigger,
        logic,
        conditions,
        actions,
        ...(cooldownMinutes ? { cooldownMinutes } : {}),
        ...(narrativeHint ? { narrativeHint } : {}),
      });
    } else if (name) {
      warnings.push(`Rule "${name}" had no valid DO actions and was ignored.`);
    }
  }

  return { rules: rules.slice(0, 16), warnings };
}

export function formatRuleConditionDsl(c: RuleCondition): string {
  switch (c.kind) {
    case 'meter':
      return `meter.${c.meterId} ${c.op} ${c.value}`;
    case 'body_health':
      return `body.health ${c.op} ${c.value}`;
    case 'body_bleeding':
      return `body.bleeding ${c.op} ${c.value}`;
    case 'body_temp':
      return `body.tempC ${c.op} ${c.value}`;
    case 'need':
      return `needs.${c.needId} ${c.op} ${c.value}`;
    case 'room_dark':
      return c.value ? 'room.dark' : 'NOT room.dark';
    case 'room_indoor':
      return c.value ? 'room.indoor' : 'NOT room.indoor';
    case 'room_heated':
      return c.value ? 'room.heated' : 'NOT room.heated';
    case 'room_noise':
      return `room.noise ${c.op} ${c.value}`;
    case 'weather':
      return `weather.id ${c.negate ? '!=' : '=='} ${c.weatherId}`;
    case 'is_night':
      return c.value ? 'clock.isNight' : 'NOT clock.isNight';
    case 'party_alone':
      return c.value ? 'party.alone' : 'NOT party.alone';
    case 'has_item_tag':
      return `${c.negate ? 'NOT ' : ''}has_item_tag(${c.tag})`;
    case 'wearing_tag':
      return `${c.negate ? 'NOT ' : ''}wearing_tag(${c.tag})`;
    case 'chance':
      return `chance(${c.percent}%)`;
    case 'day':
      return `day ${c.op} ${c.value}`;
    case 'has_flag':
      return `${c.negate ? 'NOT ' : ''}has_flag(${c.flag})`;
    case 'in_combat':
      return c.value ? 'in_combat' : 'NOT in_combat';
    case 'wound_archetype':
      return `wound.archetype ${c.negate ? '!=' : '=='} ${c.archetype}`;
    case 'action_id':
      return `action.id == ${c.actionId}`;
    case 'room_shelter':
      return `room.shelter ${c.negate ? '!=' : '=='} ${c.shelter}`;
    case 'room_windows_broken':
      return c.value ? 'room.windows_broken' : 'NOT room.windows_broken';
    case 'room_roof_intact':
      return c.value ? 'room.roof_intact' : 'NOT room.roof_intact';
    case 'hour':
      return `hour ${c.op} ${c.value}`;
    case 'room_is_safehouse':
      return c.value ? 'room.is_safehouse' : 'NOT room.is_safehouse';
    case 'room_has_facility':
      return `${c.negate ? 'NOT ' : ''}room.has_facility(${c.facilityId}${c.minLevel && c.minLevel > 1 ? `, lv>=${c.minLevel}` : ''})`;
    case 'room_barricade':
      return `room.barricade ${c.op} ${c.value}`;
    case 'room_condition':
      return `room.condition ${c.op} ${c.value}`;
    case 'group': {
      const inner = c.conditions.map(formatRuleConditionDsl).join(c.logic === 'ANY' ? ' OR ' : ' AND ');
      return `${c.negate ? 'NOT ' : ''}(${inner})`;
    }
  }
}

export function formatRuleActionDsl(a: RuleAction): string {
  switch (a.kind) {
    case 'adjust_meter':
      return `adjust_meter(${a.meterId}, ${a.delta > 0 ? `+${a.delta}` : a.delta}${a.perHour ? '/hr' : ''})`;
    case 'set_meter':
      return `set_meter(${a.meterId}, ${a.value})`;
    case 'trigger_terminal':
      return `trigger_terminal("${a.cause}"${a.forceLethal !== undefined ? `, ${a.forceLethal ? 'lethal' : 'nonlethal'}` : ''})`;
    case 'incapacitate':
      return `incapacitate("${a.reason}")`;
    case 'inflict_wound':
      return `inflict_wound(${a.archetype}, ${a.severity}${a.label ? `, "${a.label}"` : ''})`;
    case 'roll_difficulty_mod':
      return `roll_difficulty_mod(${a.delta > 0 ? `+${a.delta}` : a.delta}${a.category ? `, "${a.category}"` : ''})`;
    case 'spawn_enemy':
      return `spawn_enemy("${a.name}", ${a.vitality})`;
    case 'shift_weather':
      return `shift_weather(${a.weatherId})`;
    case 'adjust_money':
      return `adjust_money(${a.delta > 0 ? `+${a.delta}` : a.delta})`;
    case 'set_ui_icon':
      return a.icon.kind === 'svg'
        ? `set_ui_icon(${a.target}, "svg:${a.icon.svg}")`
        : a.icon.kind === 'emoji'
          ? `set_ui_icon(${a.target}, "${a.icon.value}")`
          : `set_ui_icon(${a.target}, "${a.icon.sprite}")`;
    case 'set_accent':
      return `set_accent(${a.colorHex})`;
    case 'log_event':
      return `log_event("${a.text}")`;
    case 'set_flag':
      return `set_flag(${a.flag})`;
    case 'clear_flag':
      return `clear_flag(${a.flag})`;
    case 'toast':
      return `toast("${a.text}", ${a.tone || 'warning'})`;
    case 'adjust_hp':
      return `adjust_hp(${a.delta > 0 ? `+${a.delta}` : a.delta})`;
    case 'grant_item':
      return `grant_item("${a.itemName}")`;
    case 'consume_item':
      return `consume_item("${a.itemNameOrTag}")`;
    case 'damage_pursuer':
      return `damage_pursuer(${a.amount})`;
    case 'adjust_barricade':
      return `barricade ${a.delta >= 0 ? '+' : ''}${a.delta}`;
    case 'adjust_room_condition':
      return `room_condition ${a.delta >= 0 ? '+' : ''}${a.delta}`;
    case 'adjust_room_noise':
      return `room_noise ${a.delta >= 0 ? '+' : ''}${a.delta}`;
    case 'unlock_goal':
      return `unlock_goal ${a.goalId}`;
    case 'complete_goal':
      return `complete_goal ${a.goalId}`;
    case 'fail_goal':
      return `fail_goal ${a.goalId}`;
    case 'apply_status':
      return `apply_status ${a.statusId}${a.durationMinutes ? ` (${a.durationMinutes}m)` : ''}`;
    case 'clear_status':
      return `clear_status ${a.statusId}`;
  }
}

export function formatWorldRuleDsl(rules: WorldRuleBlock[]): string {
  return rules
    .map((r) => {
      const joiner = r.logic === 'ANY' ? ' OR ' : ' AND ';
      const ifStr = r.conditions.map(formatRuleConditionDsl).join(joiner);
      const doStr = r.actions.map(formatRuleActionDsl).join(', ');
      const cd = r.cooldownMinutes ? ` | COOLDOWN: ${r.cooldownMinutes}` : '';
      return `RULE: ${r.name} | ON: ${r.trigger}${ifStr ? ` | IF: ${ifStr}` : ''} | DO: ${doStr}${cd}`;
    })
    .join('\n');
}

