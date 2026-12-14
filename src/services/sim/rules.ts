import type {
  CampaignMap,
  CampaignMapNode,
  CharacterProfile,
  DaylightPhase,
  GearItem,
  PhysiologyNeeds,
  RoomEnemy,
  RuleAction,
  RuleComparator,
  RuleCondition,
  RuleTraceEntry,
  RuleTriggerKind,
  UiIconSpec,
  WorldClock,
  WorldConfig,
  WorldRuleBlock,
  WorldSchema,
  WorldWeather,
  WoundArchetype,
} from '../../types/rpg';
import { extractReasoningAndContent } from '../llm/reasoning';
import { ensureBodyState, inflictWound, selectContextualBodyPart } from './body';
import { getDaylightPhase } from './clock';
import { ensurePhysiologyNeeds } from './physiology';
import { sanitizeHexColor, sanitizeInlineSvg, sanitizeUiIconSpec } from './svgSanitize';
import { sanitizeGoalDef } from './goals';
import { sanitizeJobDef, sanitizeRecurringBillDef } from './ecosystem';
import {
  adjustCharacterMeter,
  ensureCharacterMeters,
  ensureWorldSchema,
  guessMeterStyleLocal,
  resolveActiveWeatherDef,
  resolveTerminalLabels,
  sanitizeContentTone,
  sanitizeCustomAction,
  sanitizeCustomRecipe,
  sanitizeFateToken,
  sanitizeGmPersona,
  sanitizeInhabitantDef,
  sanitizeMeterDef,
  sanitizeOccupationDef,
  sanitizeStarterItemPool,
  sanitizeStatProfileDef,
  sanitizeTraitPool,
  sanitizeWeatherDef,
  slugifyMeterId,
} from './worldSchema';

const MAX_TRACE_ENTRIES = 60;
const ruleTraceLog: RuleTraceEntry[] = [];

export function getRuleTraceLog(): RuleTraceEntry[] {
  return [...ruleTraceLog];
}

export function clearRuleTraceLog(): void {
  ruleTraceLog.length = 0;
}

function recordRuleTrace(entry: RuleTraceEntry): void {
  ruleTraceLog.push(entry);
  if (ruleTraceLog.length > MAX_TRACE_ENTRIES) {
    ruleTraceLog.splice(0, ruleTraceLog.length - MAX_TRACE_ENTRIES);
  }
}

function compareNumbers(actual: number, op: RuleComparator, target: number): boolean {
  switch (op) {
    case '<':
      return actual < target;
    case '<=':
      return actual <= target;
    case '==':
      return Math.abs(actual - target) < 0.001;
    case '!=':
      return Math.abs(actual - target) >= 0.001;
    case '>=':
      return actual >= target;
    case '>':
      return actual > target;
  }
}

export interface RuleEvalContext {
  trigger: RuleTriggerKind;
  actor: CharacterProfile;
  schema: WorldSchema;
  room: CampaignMapNode | null;
  clock?: WorldClock;
  weather?: WorldWeather;
  daylight?: DaylightPhase;
  aloneInRoom: boolean;
  isDarkRoom: boolean;
  minutesElapsed: number;
  worldFlags?: string[];
  inCombat?: boolean;
  woundArchetype?: WoundArchetype;
  customActionId?: string;
  rng?: () => number;
}

export function evaluateRuleCondition(cond: RuleCondition, ctx: RuleEvalContext, depth = 0): boolean {
  const rng = ctx.rng ?? Math.random;
  const meters = ensureCharacterMeters(ctx.actor.customMeters, ctx.schema);
  const body = ensureBodyState(ctx.actor.body);
  const needs = ensurePhysiologyNeeds(ctx.actor.needs);
  const daylight = ctx.daylight ?? getDaylightPhase(ctx.clock);
  const activeWeatherId =
    ctx.weather?.customId ||
    resolveActiveWeatherDef(ctx.weather, ctx.schema)?.id ||
    ctx.weather?.kind ||
    'overcast';

  switch (cond.kind) {
    case 'meter': {
      const val = meters[cond.meterId] ?? 0;
      return compareNumbers(val, cond.op, cond.value);
    }
    case 'body_health':
      return compareNumbers(body.overallHealth, cond.op, cond.value);
    case 'body_bleeding':
      return compareNumbers(body.bleedingRate, cond.op, cond.value);
    case 'body_temp':
      return compareNumbers(ctx.actor.bodyTempC ?? 37.0, cond.op, cond.value);
    case 'need':
      return compareNumbers(needs[cond.needId] ?? 0, cond.op, cond.value);
    case 'room_dark':
      return ctx.isDarkRoom === cond.value;
    case 'room_indoor':
      return (ctx.room?.indoor ?? true) === cond.value;
    case 'room_heated':
      return Boolean(ctx.room?.heatSource) === cond.value;
    case 'room_noise':
      return compareNumbers(ctx.room?.noiseLevel ?? 0, cond.op, cond.value);
    case 'weather': {
      const match = activeWeatherId.toLowerCase() === cond.weatherId.toLowerCase();
      return cond.negate ? !match : match;
    }
    case 'is_night':
      return (daylight === 'night') === cond.value;
    case 'party_alone':
      return ctx.aloneInRoom === cond.value;
    case 'has_item_tag': {
      const tag = cond.tag.toLowerCase();
      const has = ctx.actor.gear.some(
        (g) =>
          (g.uses === undefined || g.uses > 0) &&
          (g.name.toLowerCase().includes(tag) || g.tags.some((t) => t.toLowerCase().includes(tag)))
      );
      return cond.negate ? !has : has;
    }
    case 'wearing_tag': {
      const tag = cond.tag.toLowerCase();
      const wearing = ctx.actor.gear.some(
        (g) =>
          Boolean(g.equipped) &&
          (g.name.toLowerCase().includes(tag) || g.tags.some((t) => t.toLowerCase().includes(tag)))
      );
      return cond.negate ? !wearing : wearing;
    }
    case 'chance':
      return rng() * 100 < cond.percent;
    case 'day':
      return compareNumbers(ctx.clock?.day ?? 1, cond.op, cond.value);
    case 'has_flag': {
      const target = cond.flag.toLowerCase();
      const has = (ctx.worldFlags ?? []).some((f) => f.toLowerCase() === target);
      return cond.negate ? !has : has;
    }
    case 'in_combat':
      return Boolean(ctx.inCombat) === cond.value;
    case 'wound_archetype': {
      const match = ctx.woundArchetype === cond.archetype;
      return cond.negate ? !match : match;
    }
    case 'action_id':
      return (ctx.customActionId || '').toLowerCase() === cond.actionId.toLowerCase();
    case 'room_shelter': {
      const actual = ctx.room?.shelter ?? (ctx.room?.indoor === false ? 'outdoor' : 'indoor_sealed');
      const match = actual === cond.shelter;
      return cond.negate ? !match : match;
    }
    case 'room_windows_broken':
      return Boolean(ctx.room?.windowsBroken) === cond.value;
    case 'room_roof_intact':
      return (ctx.room?.roofIntact ?? ctx.room?.indoor ?? true) === cond.value;
    case 'group': {
      if (depth >= 4 || !Array.isArray(cond.conditions) || cond.conditions.length === 0) return true;
      const matched =
        cond.logic === 'ANY'
          ? cond.conditions.some((sub) => evaluateRuleCondition(sub, ctx, depth + 1))
          : cond.conditions.every((sub) => evaluateRuleCondition(sub, ctx, depth + 1));
      return cond.negate ? !matched : matched;
    }
  }
}

export function ruleMatchesConditions(rule: WorldRuleBlock, ctx: RuleEvalContext): boolean {
  if (!rule.enabled) return false;
  if (rule.conditions.length === 0) return true;
  if (rule.logic === 'ANY') {
    return rule.conditions.some((c) => evaluateRuleCondition(c, ctx));
  }
  return rule.conditions.every((c) => evaluateRuleCondition(c, ctx));
}

export interface RuleToastDirective {
  text: string;
  tone: 'info' | 'warning' | 'error' | 'success';
}

export interface RuleEvaluationResult {
  actor: CharacterProfile;
  weatherShiftTo?: string;
  spawnedEnemies: RoomEnemy[];
  events: string[];
  firedRuleNames: string[];
  /** Interrupts long sleep/wait slicing immediately when a lethal or critical rule fires. */
  interruptSleep: boolean;
  flagsAdded?: string[];
  flagsRemoved?: string[];
  toasts?: RuleToastDirective[];
  hpDelta?: number;
  grantedItems?: string[];
  narrativeHints?: string[];
}

/**
 * Single non-recursive pass over `schema.rules` for a given trigger.
 * Enforces per-rule `cooldownMinutes`, Engine Law clamps, and logs traces for DebugPanel.
 */
export function evaluateWorldRules(ctx: RuleEvalContext): RuleEvaluationResult {
  const rules = ctx.schema.rules ?? [];
  if (rules.length === 0) {
    return {
      actor: ctx.actor,
      spawnedEnemies: [],
      events: [],
      firedRuleNames: [],
      interruptSleep: false,
    };
  }

  let actor: CharacterProfile = {
    ...ctx.actor,
    customMeters: ensureCharacterMeters(ctx.actor.customMeters, ctx.schema),
    ruleCooldowns: { ...(ctx.actor.ruleCooldowns ?? {}) },
  };
  let weatherShiftTo: string | undefined;
  const spawnedEnemies: RoomEnemy[] = [];
  const events: string[] = [];
  const firedRuleNames: string[] = [];
  const flagsAdded: string[] = [];
  const flagsRemoved: string[] = [];
  const toasts: RuleToastDirective[] = [];
  const grantedItems: string[] = [];
  const narrativeHints: string[] = [];
  let hpDelta = 0;
  let interruptSleep = false;

  const nowMin = ctx.clock?.totalMinutes ?? 0;
  const hours = Math.max(0.05, ctx.minutesElapsed / 60);
  const terms = resolveTerminalLabels(ctx.schema);

  for (const rule of rules) {
    if (!rule.enabled || rule.trigger !== ctx.trigger) continue;

    // Respect per-rule cooldown
    if (rule.cooldownMinutes && rule.cooldownMinutes > 0) {
      const lastFired = actor.ruleCooldowns?.[rule.id];
      if (typeof lastFired === 'number' && nowMin - lastFired < rule.cooldownMinutes) {
        continue;
      }
    }

    // Evaluate against snapshot at pass start (strictly non-recursive)
    if (!ruleMatchesConditions(rule, ctx)) continue;

    const actionNotes: string[] = [];
    let ruleMutatedSomething = false;

    for (const act of rule.actions) {
      switch (act.kind) {
        case 'adjust_meter': {
          const delta = act.perHour ? act.delta * hours : act.delta;
          const res = adjustCharacterMeter({
            meters: actor.customMeters ?? {},
            schema: ctx.schema,
            meterId: act.meterId,
            delta,
          });
          actor = { ...actor, customMeters: res.meters };
          ruleMutatedSomething = true;
          actionNotes.push(`${act.meterId} ${delta >= 0 ? '+' : ''}${Math.round(delta)}`);
          if (res.boundaryEvent) {
            events.push(res.boundaryEvent.message);
            if (
              res.boundaryEvent.behavior === 'terminal' ||
              res.boundaryEvent.behavior === 'incapacitate'
            ) {
              interruptSleep = true;
            }
          }
          break;
        }
        case 'set_meter': {
          const res = adjustCharacterMeter({
            meters: actor.customMeters ?? {},
            schema: ctx.schema,
            meterId: act.meterId,
            delta: act.value,
            setExact: true,
          });
          actor = { ...actor, customMeters: res.meters };
          ruleMutatedSomething = true;
          actionNotes.push(`${act.meterId}=${act.value}`);
          break;
        }
        case 'trigger_terminal': {
          const body = ensureBodyState(actor.body);
          const lethal = act.forceLethal ?? terms.lethalMode;
          const updatedBody = {
            ...body,
            overallHealth: 0,
            incapacitated: true,
            deceased: lethal,
            deathCause: act.cause || terms.terminalLabel,
          };
          actor = {
            ...actor,
            body: updatedBody,
            hp: 0,
            condition: lethal ? terms.terminalLabel : terms.incapacitatedLabel,
          };
          ruleMutatedSomething = true;
          interruptSleep = true;
          const msg = `${terms.terminalLabel.toUpperCase()}: ${act.cause}`;
          events.push(msg);
          actionNotes.push(msg);
          break;
        }
        case 'incapacitate': {
          const body = ensureBodyState(actor.body);
          actor = {
            ...actor,
            body: { ...body, incapacitated: true },
            condition: terms.incapacitatedLabel,
          };
          ruleMutatedSomething = true;
          interruptSleep = true;
          events.push(`${terms.incapacitatedLabel}: ${act.reason}`);
          actionNotes.push(`${terms.incapacitatedLabel} (${act.reason})`);
          break;
        }
        case 'inflict_wound': {
          const partId = selectContextualBodyPart(act.label || rule.name, ctx.rng);
          const hit = inflictWound({
            body: ensureBodyState(actor.body),
            partId,
            baseType: act.archetype,
            severity: act.severity,
            cause: rule.name,
            displayName: act.label,
            currentMinute: nowMin,
            rng: ctx.rng,
          });
          actor = {
            ...actor,
            body: hit.body,
            hp: Math.round(hit.body.overallHealth),
            maxHp: 100,
          };
          ruleMutatedSomething = true;
          interruptSleep = true;
          events.push(`Rule [${rule.name}]: ${hit.summary}`);
          actionNotes.push(hit.summary);
          break;
        }
        case 'spawn_enemy': {
          const enemy: RoomEnemy = {
            id: `rule-en-${Date.now().toString(36).slice(-4)}-${spawnedEnemies.length}`,
            name: act.name.slice(0, 44),
            threatLevel: act.vitality >= 4 ? 3 : act.vitality >= 2 ? 2 : 1,
            vitality: Math.max(1, Math.min(8, Math.round(act.vitality))),
            maxVitality: Math.max(1, Math.min(8, Math.round(act.vitality))),
            defeated: false,
          };
          spawnedEnemies.push(enemy);
          ruleMutatedSomething = true;
          interruptSleep = true;
          events.push(`Rule [${rule.name}]: ${enemy.name} appeared!`);
          actionNotes.push(`spawned ${enemy.name}`);
          break;
        }
        case 'shift_weather': {
          weatherShiftTo = act.weatherId;
          ruleMutatedSomething = true;
          actionNotes.push(`weather -> ${act.weatherId}`);
          break;
        }
        case 'adjust_money': {
          const nextWallet = Math.max(0, Math.round((actor.wallet ?? 0) + act.delta));
          actor = { ...actor, wallet: nextWallet };
          ruleMutatedSomething = true;
          actionNotes.push(`wallet ${act.delta >= 0 ? '+' : ''}${act.delta}`);
          break;
        }
        case 'log_event': {
          events.push(act.text);
          ruleMutatedSomething = true;
          actionNotes.push(act.text);
          break;
        }
        case 'set_flag': {
          const fl = slugifyMeterId(act.flag);
          if (fl) {
            flagsAdded.push(fl);
            ruleMutatedSomething = true;
            actionNotes.push(`flag +${fl}`);
          }
          break;
        }
        case 'clear_flag': {
          const fl = slugifyMeterId(act.flag);
          if (fl) {
            flagsRemoved.push(fl);
            ruleMutatedSomething = true;
            actionNotes.push(`flag -${fl}`);
          }
          break;
        }
        case 'toast': {
          toasts.push({ text: act.text.slice(0, 120), tone: act.tone ?? 'warning' });
          ruleMutatedSomething = true;
          actionNotes.push(`toast("${act.text.slice(0, 40)}")`);
          break;
        }
        case 'adjust_hp': {
          const body = ensureBodyState(actor.body);
          const nextHp = Math.max(0, Math.min(100, Math.round(body.overallHealth + act.delta)));
          hpDelta += nextHp - Math.round(body.overallHealth);
          actor = {
            ...actor,
            body: {
              ...body,
              overallHealth: nextHp,
              ...(nextHp <= 0 ? { incapacitated: true, deceased: terms.lethalMode, deathCause: rule.name } : {}),
            },
            hp: nextHp,
            maxHp: 100,
          };
          ruleMutatedSomething = true;
          if (nextHp <= 0) interruptSleep = true;
          actionNotes.push(`HP ${act.delta >= 0 ? '+' : ''}${act.delta}`);
          break;
        }
        case 'grant_item': {
          const itemName = act.itemName.trim().slice(0, 40);
          if (itemName) {
            const newItem: GearItem = {
              id: `rule-item-${Date.now().toString(36).slice(-4)}-${grantedItems.length}`,
              name: itemName,
              kind: 'consumable',
              effect: 'utility',
              uses: 1,
              weightKg: 0.4,
              tags: [slugifyMeterId(itemName)],
            };
            actor = {
              ...actor,
              gear: [...actor.gear, newItem],
              inventory: [...actor.inventory, itemName],
            };
            grantedItems.push(itemName);
            ruleMutatedSomething = true;
            events.push(`Gained ${itemName} (${rule.name}).`);
            actionNotes.push(`+${itemName}`);
          }
          break;
        }
        case 'set_ui_icon':
        case 'set_accent':
        case 'roll_difficulty_mod':
          // Handled reactively by `computeReactiveUiOverrides` & `computeRuleRollDifficultyMod`
          break;
      }
    }

    if (ruleMutatedSomething) {
      if (actor.ruleCooldowns) {
        actor.ruleCooldowns[rule.id] = nowMin;
      }
      firedRuleNames.push(rule.name);
      if (rule.narrativeHint) {
        narrativeHints.push(rule.narrativeHint);
        if (!events.includes(rule.narrativeHint)) {
          events.push(rule.narrativeHint);
        }
      }
      recordRuleTrace({
        timestamp: Date.now(),
        ruleId: rule.id,
        ruleName: rule.name,
        actorName: actor.name,
        trigger: ctx.trigger,
        summary: actionNotes.join(', '),
      });
    }
  }

  return {
    actor,
    weatherShiftTo,
    spawnedEnemies,
    events,
    firedRuleNames,
    interruptSleep,
    ...(flagsAdded.length > 0 ? { flagsAdded } : {}),
    ...(flagsRemoved.length > 0 ? { flagsRemoved } : {}),
    ...(toasts.length > 0 ? { toasts } : {}),
    ...(hpDelta !== 0 ? { hpDelta } : {}),
    ...(grantedItems.length > 0 ? { grantedItems } : {}),
    ...(narrativeHints.length > 0 ? { narrativeHints } : {}),
  };
}

/**
 * Computes active reactive UI overrides (`set_ui_icon` / `set_accent`) cleanly from live state
 * so icons and accent colors automatically revert when the condition clears!
 */
export function computeReactiveUiOverrides(params: {
  actor: CharacterProfile | null | undefined;
  schema: WorldSchema | undefined;
  room: CampaignMapNode | null;
  clock?: WorldClock;
  weather?: WorldWeather;
  aloneInRoom?: boolean;
  isDarkRoom?: boolean;
}): {
  heartIcon?: UiIconSpec;
  accentHex?: string;
} {
  if (!params.actor || !params.schema) {
    return {
      heartIcon: params.schema?.uiTheme?.heartIcon,
      accentHex: params.schema?.uiTheme?.accentHex,
    };
  }

  let heartIcon: UiIconSpec | undefined = params.schema.uiTheme.heartIcon;
  let accentHex: string | undefined = params.schema.uiTheme.accentHex;

  const evalCtx: RuleEvalContext = {
    trigger: 'on_tick',
    actor: params.actor,
    schema: params.schema,
    room: params.room,
    clock: params.clock,
    weather: params.weather,
    aloneInRoom: params.aloneInRoom ?? false,
    isDarkRoom: params.isDarkRoom ?? false,
    minutesElapsed: 0,
  };

  for (const rule of params.schema.rules) {
    if (!rule.enabled) continue;
    const hasUiAct = rule.actions.some(
      (a) => a.kind === 'set_ui_icon' || a.kind === 'set_accent'
    );
    if (!hasUiAct) continue;
    // Skip chance-based conditions during pure render evaluation
    if (rule.conditions.some((c) => c.kind === 'chance')) continue;
    if (!ruleMatchesConditions(rule, evalCtx)) continue;

    for (const act of rule.actions) {
      if (act.kind === 'set_ui_icon' && act.target === 'heart') {
        heartIcon = act.icon;
      } else if (act.kind === 'set_accent') {
        accentHex = act.colorHex;
      }
    }
  }

  return { heartIcon, accentHex };
}

/**
 * Evaluates active `roll_difficulty_mod` rules for an upcoming dice roll.
 */
export function computeRuleRollDifficultyMod(params: {
  actor: CharacterProfile;
  schema: WorldSchema | undefined;
  room: CampaignMapNode | null;
  clock?: WorldClock;
  weather?: WorldWeather;
  category?: string | null;
  aloneInRoom?: boolean;
  isDarkRoom?: boolean;
}): { diceDelta: number; notes: string[] } {
  if (!params.schema || params.schema.rules.length === 0) {
    return { diceDelta: 0, notes: [] };
  }
  const evalCtx: RuleEvalContext = {
    trigger: 'on_turn_end',
    actor: params.actor,
    schema: params.schema,
    room: params.room,
    clock: params.clock,
    weather: params.weather,
    aloneInRoom: params.aloneInRoom ?? false,
    isDarkRoom: params.isDarkRoom ?? false,
    minutesElapsed: 0,
  };

  let diceDelta = 0;
  const notes: string[] = [];
  const catLower = (params.category || '').toLowerCase();

  for (const rule of params.schema.rules) {
    if (!rule.enabled) continue;
    const modActs = rule.actions.filter(
      (a): a is Extract<RuleAction, { kind: 'roll_difficulty_mod' }> =>
        a.kind === 'roll_difficulty_mod'
    );
    if (modActs.length === 0) continue;
    if (!ruleMatchesConditions(rule, evalCtx)) continue;

    for (const act of modActs) {
      if (act.category && catLower && !catLower.includes(act.category.toLowerCase())) {
        continue;
      }
      diceDelta += act.delta;
      notes.push(`${rule.name} (${act.delta > 0 ? `+${act.delta}d6` : `${act.delta}d6`})`);
    }
  }

  return {
    diceDelta: Math.max(-2, Math.min(2, diceDelta)),
    notes,
  };
}

// ---------------------------------------------------------------------------
// Compact `RULE:` DSL Parser & Formatter (Human + LLM Friendly)
// ---------------------------------------------------------------------------

const VALID_TRIGGERS = new Set<RuleTriggerKind>([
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

// ---------------------------------------------------------------------------
// External AI Prompt Kit & Forgiving Smart Paste Importer (Merge / Replace)
// ---------------------------------------------------------------------------

export type PromptKitScope = 'full' | 'rules' | 'meters' | 'weather' | 'items';

export function buildExternalAiPromptKit(params: {
  scope: PromptKitScope;
  /** 'guided' (default) instructs ChatGPT/Claude/Gemini to interview & guide the user first before outputting JSON. */
  mode?: 'guided' | 'instant';
  /** When true, omits current world context so the AI helps design a brand-new world from scratch! */
  startFresh?: boolean;
  /** Optional premise (for New World) or revision directive (for Refine Current World). */
  seedIdea?: string;
  /** Kept for backward compatibility; always routes through the single unified prompt pipeline. */
  urlCompact?: boolean;
  worldTitle?: string;
  worldSetting?: string;
  existingSchema?: WorldSchema;
}): string {
  const isFresh = Boolean(params.startFresh);
  const cleanSeed = params.seedIdea?.trim().slice(0, 260) || '';
  const ctxHeader =
    !isFresh && params.worldTitle
      ? `Current World to Refine: "${params.worldTitle}"\nCurrent Setting: ${params.worldSetting || '(custom)'}\n`
      : '';
  const seedHeader = cleanSeed
    ? isFresh
      ? `Player's Chosen Premise (Q1 already answered — build directly on this): "${cleanSeed}"\n`
      : `Player's Requested Changes / Premise Focus for Refinement: "${cleanSeed}"\n`
    : '';
  const existingMeters =
    !isFresh && params.existingSchema?.meters?.length
      ? `Existing stat modules: ${params.existingSchema.meters.map((m) => `${m.id} (${m.label})`).join(', ')}\n`
      : '';

  if (params.scope === 'rules') {
    return `You are designing declarative World Logic Blocks for ClankerBuddy RPG.
${ctxHeader}${seedHeader}${existingMeters}
First, ask me 2 quick questions about the house rules I want (or generate immediately if I already pasted my idea below).
When ready, output ONLY valid \`RULE:\` lines (or a fenced \`\`\`json\`\`\` block with {"rules":[...]}).
Valid ON triggers: on_tick, on_turn_end, on_roll_miss, on_roll_crit, on_enter_room, on_scavenge, on_item_used
Valid IF conditions (join with AND or OR, prefix NOT):
  meter.<id> <op> <num>, body.health <op> <num>, body.tempC <op> <num>, needs.hunger/thirst/fatigue/boredom <op> <num>,
  room.dark, room.indoor, room.heated, room.noise <op> <num>, weather.id == <id>, clock.isNight, party.alone,
  has_item_tag(<tag>), wearing_tag(<tag>), chance(<1..100>%)
Valid DO actions:
  adjust_meter(<id>, +/-N/hr), set_meter(<id>, N), trigger_terminal("cause", lethal|nonlethal),
  incapacitate("reason"), inflict_wound(scratch|laceration|deep_wound|bite|fracture|burn|embedded|projectile|blunt, 1..4, "Label"),
  roll_difficulty_mod(-1|+1, "Category"), spawn_enemy("Name", 2), shift_weather(<weatherId>),
  adjust_money(+/-N), set_ui_icon(heart, "❤️" or "svg:<svg viewBox='0 0 24 24'>...</svg>"), set_accent(#hex), log_event("msg")

Example:
RULE: Pitch-Black Terror | ON: on_tick | IF: meter.light <= 0 AND room.dark | DO: adjust_meter(sanity, -15/hr), log_event("Darkness closes in!")

IDEA: `;
  }

  const isGuided = params.mode !== 'instant';
  const q1Step = cleanSeed
    ? isFresh
      ? `- Q1: Acknowledge the player's premise ("${cleanSeed}") in 1 sentence and confirm the starting room & tone — then ask Q2 right away!`
      : `- Q1: Acknowledge the current world ("${params.worldTitle || 'Current World'}") and the requested refinement ("${cleanSeed}"), confirm what to keep vs. change, and ask Q2!`
    : `- Q1: World genre, vibe & starting room (e.g. Arctic survival, dark fantasy dungeon, cyberpunk heist, cozy town life-sim, zombie outbreak)`;

  const headerInstructions = isGuided
    ? `You are a friendly, interactive World Co-Designer for ClankerBuddy RPG.
${ctxHeader}${seedHeader}${existingMeters}
IMPORTANT INTERACTION WORKFLOW (DO NOT SKIP):
1. **DO NOT output JSON on your first reply** (unless the user explicitly says "skip questions" or already pasted a complete spec).
2. First, greet the user warmly with emojis and guide them through **6 short, easy questions — strictly ONE question per turn** so the flow stays effortless and reliable:
   - **If your chat UI supports native clickable choice buttons / quick-reply widgets, use them for that ONE question ONLY** with 4–6 concise options plus an **\`✏️ Custom / Add More (I'll type in chat)\`** option. **NEVER bundle multiple questions into one widget and NEVER render embedded textboxes/forms without a submit button** — if the user picks Custom or wants to add extra items/goals/modules, they will just type it in normal chat!
   - If your UI does not support native clickable buttons, present crisp emoji-labeled **A / B / C / D + Custom** Markdown options (still 1 short question at a time).
   ${q1Step}
   - Q2: Which Stat Modules to enable? (Explain that **Overall Health / HP is always the fixed base life buffer**, and empty critical modules like Hunger, Thirst, Freezing, Oxygen, Radiation, or Lantern Fuel drain HP over time instead of instant-kill — AND let them add any custom modules they want!)
   - Q3: Difficulty, GM pacing style & content tone (relaxed story vs. gritty survival vs. mature 18+ sandbox, magic enabled or grounded?)
   - Q4: Map style & region anchor (5–24 rooms, linear Expedition to a Final Goal vs. Open Living Sandbox)
   - Q5: **Goals, Contracts & Living Ecosystem** — What main/side/personal goals should the game track (e.g. survive X days, reach a location, collect/deliver items, hunt a target, keep an NPC alive, befriend/romance/marry an NPC, earn wealth)? Should NPCs have daily schedules & gift tastes, plus repeatable jobs and recurring rent/upkeep bills?
   - Q6: Any signature custom weather, items, recipes, or special house rules?
3. After the user answers, summarize the world in 5–6 plain-English bullets and ask: *"Want to add or tweak anything (extra modules, goals, NPCs, jobs, or rules), or should I generate your ClankerBuddy JSON now?"*
4. Once confirmed, output **ONLY** a single fenced \`\`\`json\`\`\` block matching the exact contract below so the user can 1-click paste it into ClankerBuddy!

SCHEMA RULES TO FOLLOW WHEN GENERATING JSON (AIM FOR 95+/100 DEPTH SCORE):
- **Populate EVERY Section:** Include \`memoryNotes\` (2–3 concise lorebook bullets), \`gmPersona\`, \`contentTone\`, \`lootLore\`, \`fateToken\`, \`geography\` (with 5+ \`allowedPlaceTypes\`), \`meters\` (2–4 setting-specific meters with \`thresholds\` & \`onZero\`/\`onMax\` — NEVER create a redundant \`Health\` or \`HP\` meter!), \`weathers\` (3–5), \`inhabitants\` (3–6: at least 2 \`"faction": "enemy"\` with \`attackEffects\`, \`drops[]\` (\`{ itemName, chancePercent, moneyMin, moneyMax }\`), \`respawnable\`, optional \`requiresFlag\`, and \`pursuitSpeedMinutes\` (10–30 min/hop for chasing players!) + 1+ \`"friendly"\`/\`"neutral"\` with optional \`schedule[]\` & \`likes[]\`/\`dislikes[]\`), \`occupations\` (3–6 with skill map \`{ firstAid: 2 }\`), \`statProfiles\` (3–4), \`traitPool\` (4+ strengths & 4+ flaws), \`starterItemPool\` (8–12 common/uncommon/rare), \`customItems\` (3–6 with \`meterDeltas\`), \`customRecipes\` (2–4), \`customActions\` (2–5), \`goals\` (2–5 main/side/personal goals using the Goals API below!), optional \`jobs\` & \`recurringBills\` for living-ecosystem worlds, and \`rules\` (3–6 across 2+ triggers!).
- **Exact Rule Keys:** Use \`trigger\`: \`"on_tick" | "on_turn_end" | "on_enter_room" | "on_wound_inflicted" | "on_combat_round"\`; condition objects use \`"kind"\` (NOT \`"type"\`), action objects use \`"kind"\`, \`"meterId"\`, \`"delta"\`, \`"text"\` (NOT \`"type"\`/\`"meter"\`/\`"amount"\`/\`"message"\`).
- **Emojis Everywhere:** Include an emoji icon on EVERY meter, weather, currency, inhabitant, occupation, trait, customAction, and starterItem.
- **Overall Health (HP, 0-100)** is a non-overridable base primitive — never add a custom \`Health\` or \`HP\` meter.
- For lethal/critical stat modules (Oxygen, Radiation, Infection, Lantern Fuel, etc.), use \`"onZero": "drain_hp"\` (or \`"onMax": "drain_hp"\`) with \`"hpDrainPerHour": 15..25\` (or \`"hiddenUntilTriggered": true\` for dormant countdown bars like infection/curses).`
    : `You are a World Mold Architect for ClankerBuddy RPG.
${ctxHeader}${seedHeader}${existingMeters}
Generate a single fenced \`\`\`json\`\`\` block matching this exact WorldSchema contract (respond with ONLY the JSON block, no extra prose).
- **Overall Health (HP, 0-100)** is a non-overridable base primitive (never rename or replace it).
- For lethal/critical stat modules, use \`"onZero": "drain_hp"\` (or \`"onMax": "drain_hp"\`) with \`"hpDrainPerHour": 15..25\` so empty modules drain HP as a real life buffer.
- You may include emoji (\`{"kind":"emoji","value":"☢️"}\`) or compact safe 24x24 inline SVGs for icons.`;

  const closingCta = isGuided
    ? cleanSeed
      ? `Now greet me warmly, build directly on my premise above, and ask your next single question! (Do NOT output JSON yet.)`
      : `Now greet me warmly and ask Question 1! (Do NOT output JSON yet.)`
    : `Now build a complete, cohesive World Mold for my idea below:\nIDEA: ${cleanSeed}`;

  return `${headerInstructions}

Schema structure (include any or all keys):
\`\`\`json
{
  "title": "Optional Campaign Title",
  "location": "Optional Starting Room",
  "sceneThreat": "Optional Opening Stakes",
  "setting": "Optional 2-sentence world premise",
  "openingScene": "Optional 3-sentence opening scene",
  "schema": {
    "schemaVersion": 1,
    "coreNeeds": { "hunger": true, "thirst": true, "fatigue": true, "boredom": true, "temperature": true, "lethalMode": true },
    "odds": { "needsPace": 1.0, "scavengeFindChance": 65, "scavengeWoundChance": 55, "encounterChance": 45, "clothingProtectionScale": 1.0, "weatherShiftChance": 35 },
    "uiTheme": {
      "accentHex": "#f59e0b",
      "heartIcon": { "kind": "emoji", "value": "❤️" },
      "incapacitatedLabel": "Incapacitated",
      "terminalLabel": "Deceased"
    },
    "afflictions": { "toneHint": "clinical trauma", "archetypeLabels": { "laceration": "Jagged Cut" } },
    "geography": {
      "regionAnchor": "Exact city/region anchor to prevent biome drift",
      "allowedPlaceTypes": ["Type 1", "Type 2", "Type 3"],
      "forbiddenMotifs": ["No unrelated biomes"],
      "mapRoomCount": 12,
      "mapMode": "expedition"
    },
    "currency": { "name": "Gold", "symbol": "G", "startingBalance": 40, "icon": { "kind": "emoji", "value": "🪙" }, "barterOnly": false },
    "occupations": [
      {
        "id": "ember_apothecary",
        "label": "Ember Apothecary",
        "tagline": "Field healer brewing salves and tonics under pressure.",
        "icon": { "kind": "emoji", "value": "⚗️" },
        "startingSkills": { "firstAid": 2, "perception": 1, "scavenging": 1 },
        "starterGearNames": ["Healing Salve", "Herb Satchel"]
      }
    ],
    "statProfiles": [
      { "id": "spellblade", "label": "Spellblade (+2/+1/0)", "stats": { "body": 2, "mind": 1, "craft": 0 } },
      { "id": "archmage", "label": "Archmage (-1/+3/+1)", "stats": { "body": -1, "mind": 3, "craft": 1 } }
    ],
    "inhabitants": [
      {
        "id": "local_trader",
        "name": "Quartermaster Mara",
        "faction": "friendly",
        "role": "Supply Trader",
        "description": "Weathered local quartermaster trading fuel and remedies.",
        "icon": { "kind": "emoji", "value": "🧑‍🔧" },
        "schedule": [
          { "startHour": 8, "endHour": 18, "locationHint": "Supply Post", "activity": "Trading rations behind the counter" },
          { "startHour": 18, "endHour": 24, "locationHint": "Back Quarters", "activity": "Inventorying crates by lantern" }
        ],
        "likes": ["coffee", "fuel", "medical"],
        "dislikes": ["junk"]
      },
      {
        "id": "apex_stalker",
        "name": "Frostbite Wolf Pack",
        "faction": "enemy",
        "role": "Pack Hunter",
        "description": "Pale frost-rimmed wolves stalking dark corridors.",
        "icon": { "kind": "emoji", "value": "🐺" },
        "vitality": 3,
        "threatLevel": 2,
        "respawnable": true,
        "pursuitSpeedMinutes": 14,
        "signatureMoves": ["Lunging Bite · Heavy", "Circling Flank · Quick"],
        "attackEffects": [
          { "kind": "adjust_meter", "meterId": "mana", "delta": -10, "chance": 60 },
          { "kind": "set_flag", "flag": "frostbitten", "chance": 40 }
        ],
        "drops": [
          { "itemName": "Wolf Pelt", "kind": "material", "chancePercent": 65, "moneyMin": 0, "moneyMax": 12 }
        ]
      }
    ],
    "meters": [
      {
        "id": "mana",
        "label": "Mana",
        "description": "Arcane fuel",
        "colorHex": "#818cf8",
        "icon": { "kind": "emoji", "value": "🔮" },
        "min": 0, "max": 100, "initial": 80,
        "polarity": "higher_good",
        "driftPerHour": 8,
        "thresholds": [{ "at": 20, "label": "Low Mana", "rollMod": -1 }],
        "onZero": "drain_hp", "hpDrainPerHour": 15, "onMax": "none"
      }
    ],
    "weathers": [
      {
        "id": "mana_drain",
        "label": "Mana Drain Fog",
        "description": "Violet mist siphoning spellcasters outdoors.",
        "accentHex": "#a78bfa",
        "icon": { "kind": "emoji", "value": "🌫️" },
        "tempOffsetC": -3, "wind": 25, "wetnessPerHour": 10,
        "ambienceStyle": "eerie",
        "meterEffects": [{ "meterId": "mana", "deltaPerHour": -16 }]
      }
    ],
    "customItems": [
      {
        "id": "item-tonic",
        "name": "Mana Tonic",
        "kind": "consumable",
        "effect": "utility",
        "uses": 2,
        "weightKg": 0.3,
        "meterDeltas": { "mana": 40 },
        "baseValue": 18,
        "tags": ["mana", "potion", "drink"]
      }
    ],
    "customRecipes": [
      {
        "id": "recipe-salve",
        "name": "Field Poultice",
        "description": "Improvised medical dressing crafted from cloth and herbs.",
        "minutesSpent": 15,
        "ingredientTags": ["cloth", "herb"],
        "outputItem": { "id": "field-poultice", "name": "Field Poultice", "kind": "consumable", "effect": "heal", "uses": 1, "tags": ["medical"] }
      }
    ],
    "customActions": [
      {
        "id": "barricade",
        "label": "Barricade Entry",
        "icon": "🪚",
        "keywords": ["barricade", "board", "fortify"],
        "skill": "mechanics",
        "difficultyDice": 2,
        "onSuccessMeters": { "stress": -5 },
        "onFailMeters": { "stress": 8 },
        "narrativeHint": "Requires tools/planks and makes noise while hammering."
      }
    ],
    "goals": [
      {
        "id": "goal-survive-week",
        "title": "Survive the First Week",
        "description": "Stay alive through Day 7 while the county collapses.",
        "icon": "🗓️",
        "kind": "main",
        "scope": "party",
        "status": "active",
        "endsCampaign": false,
        "logic": "ALL",
        "conditions": [{ "kind": "survive_days", "days": 7 }],
        "rewards": { "fateTokens": 1, "setFlag": "week_one_survived", "toast": "You endured the first seven days!" }
      },
      {
        "id": "goal-deliver-meds",
        "title": "Supply Dr. Evelyn",
        "description": "Bring medical supplies to Dr. Evelyn and keep her alive through Day 5.",
        "icon": "💉",
        "kind": "side",
        "scope": "party",
        "status": "active",
        "deadlineDay": 5,
        "logic": "ALL",
        "conditions": [
          { "kind": "npc_has_item", "npcName": "Dr. Evelyn", "itemNameOrTag": "medical", "count": 1 },
          { "kind": "npc_survive_days", "npcName": "Dr. Evelyn", "days": 5 }
        ],
        "rewards": { "money": 50, "setFlag": "clinic_supplied" }
      }
    ],
    "rules": [
      {
        "id": "rule-exposure",
        "name": "Unprotected Storm Exposure",
        "enabled": true,
        "trigger": "on_tick",
        "logic": "ALL",
        "conditions": [
          {
            "kind": "group",
            "logic": "ANY",
            "conditions": [
              { "kind": "room_shelter", "shelter": "outdoor" },
              { "kind": "room_windows_broken", "value": true }
            ]
          },
          { "kind": "weather", "weatherId": "mana_drain" }
        ],
        "actions": [
          { "kind": "adjust_meter", "meterId": "mana", "delta": -12, "perHour": true },
          { "kind": "toast", "text": "The mist seeps in through the exposure!", "tone": "warning" }
        ],
        "narrativeHint": "Only sealed shelter with intact windows blocks the mist."
      }
    ]
  }
}
\`\`\`

GOALS API REFERENCE (populate 2–5 goals for rich sandbox/expedition play):
Supported \`conditions[].kind\` values (all evaluated deterministically by the engine):
- \`{ "kind": "reach_location", "location": "Radio Tower", "requireCleared": false }\`
- \`{ "kind": "survive_days", "days": 7 }\`
- \`{ "kind": "npc_survive_days", "npcName": "Dr. Evelyn", "days": 5 }\` (auto-fails if NPC dies!)
- \`{ "kind": "collect_items", "itemNameOrTag": "Antibiotics", "count": 2 }\`
- \`{ "kind": "npc_has_item", "npcName": "Dr. Evelyn", "itemNameOrTag": "medical", "count": 1 }\`
- \`{ "kind": "defeat_target", "targetName": "Raider", "count": 3 }\`
- \`{ "kind": "npc_relation", "npcName": "Dr. Evelyn", "stance": "allied"|"intimate", "stage": "friend"|"dating"|"partner"|"married", "minTrust": 60, "flag": "optional_bond_flag" }\` (works for alliances, romance, marriage, 18+ encounters, betrayals!)
- \`{ "kind": "has_flag", "flag": "custom_milestone_flag" }\` (any bespoke narrative/roleplay milestone!)
- \`{ "kind": "reach_meter", "meterId": "reputation", "op": ">=", "value": 80 }\`
- \`{ "kind": "reach_currency", "amount": 250 }\`
Set \`"requiresFlag": "prev_flag"\` + \`"status": "locked"\` for multi-stage quest chains, \`"scope": "personal"\` for individual co-op goals, and \`"endsCampaign": false\` for open sandboxes!

LIVING ECOSYSTEM API (optional — ideal for life-sim, town, or deep sandbox worlds):
- On any \`inhabitants[]\` NPC, add \`"schedule": [{ "startHour": 8, "endHour": 17, "locationHint": "Bakery", "activity": "Working the counter" }]\`, \`"likes": ["coffee", "flowers", "ring"]\`, and \`"dislikes": ["junk"]\` so NPCs move across locations by time-of-day and react to gifts/proposals!
- Add \`"jobs": [{ "id": "barista", "title": "Café Shift", "icon": "☕", "locationHint": "Café", "payPerShift": 45, "hoursSpent": 4, "skill": "persuasion", "fatigueCost": 18 }]\` for repeatable day-to-day work shifts.
- Add \`"recurringBills": [{ "id": "rent", "label": "Apartment Rent", "icon": "🏠", "amount": 200, "everyNDays": 7, "onUnpaidFlag": "rent_overdue" }]\` for recurring rent, guild dues, or generator upkeep.

${closingCta}`;
}

export interface SmartPasteResult {
  ok: boolean;
  worldTextPatch?: Partial<
    Pick<WorldConfig, 'title' | 'location' | 'sceneThreat' | 'setting' | 'openingScene' | 'memoryNotes'>
  >;
  schemaPatch: Partial<WorldSchema>;
  repairs: string[];
  warnings: string[];
  error?: string;
}

function stripJsonChatter(raw: string): string {
  const { content: noThink } = extractReasoningAndContent(raw);
  // If multiple fenced blocks exist, pick the largest JSON-looking block
  const fences = Array.from(noThink.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi))
    .map((m) => (m[1] ?? '').trim())
    .filter((b) => b.includes('{') && b.includes('}'))
    .sort((a, b) => b.length - a.length);
  let text = fences[0] || noThink.trim();
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }
  // Remove block comments, JS line comments outside strings, & trailing commas
  text = text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*([}\]])/g, '$1');
  return text;
}

/**
 * Forgiving Smart Paste Importer for External AI recipes (Gemini / ChatGPT / Claude).
 * Accepts:
 * 1) Full World + Schema JSON
 * 2) Partial WorldSchema JSON (e.g. only `{ meters, rules, weathers, uiTheme }`)
 * 3) Plain-text `RULE:` DSL lines
 * Auto-repairs missing meters referenced by rules, sanitizes all inline SVGs & hex colors.
 */
export function parseAndLintSchemaPaste(
  rawText: string,
  existingSchema?: WorldSchema
): SmartPasteResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, schemaPatch: {}, repairs: [], warnings: [], error: 'Nothing to import.' };
  }

  const repairs: string[] = [];
  const warnings: string[] = [];

  // Path A: Plain-text RULE: DSL lines (no JSON object)
  if (!trimmed.includes('{') && /^RULE\s*:/im.test(trimmed)) {
    const dsl = parseWorldRuleDsl(trimmed);
    if (dsl.rules.length === 0) {
      return {
        ok: false,
        schemaPatch: {},
        repairs,
        warnings: dsl.warnings,
        error: 'Could not parse any valid RULE: blocks.',
      };
    }
    const autoMeters = autoHealMissingRuleMeters(dsl.rules, existingSchema?.meters ?? [], repairs);
    return {
      ok: true,
      schemaPatch: {
        rules: dsl.rules,
        ...(autoMeters.length > 0 ? { meters: autoMeters } : {}),
      },
      repairs,
      warnings: dsl.warnings,
    };
  }

  // Path B: JSON (full or partial)
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(stripJsonChatter(trimmed)) as Record<string, unknown>;
  } catch (err) {
    // Last-resort check for embedded RULE: lines inside noisy text
    if (/^RULE\s*:/im.test(trimmed)) {
      const dsl = parseWorldRuleDsl(trimmed);
      if (dsl.rules.length > 0) {
        const autoMeters = autoHealMissingRuleMeters(dsl.rules, existingSchema?.meters ?? [], repairs);
        return {
          ok: true,
          schemaPatch: {
            rules: dsl.rules,
            ...(autoMeters.length > 0 ? { meters: autoMeters } : {}),
          },
          repairs,
          warnings: dsl.warnings,
        };
      }
    }
    return {
      ok: false,
      schemaPatch: {},
      repairs,
      warnings,
      error: `Invalid JSON: ${err instanceof Error ? err.message : 'parse error'}`,
    };
  }

  const worldTextPatch: SmartPasteResult['worldTextPatch'] = {};
  for (const k of ['title', 'location', 'sceneThreat', 'setting', 'openingScene', 'memoryNotes'] as const) {
    if (typeof parsed[k] === 'string' && (parsed[k] as string).trim()) {
      worldTextPatch[k] = (parsed[k] as string).trim();
    }
  }

  const rawSchemaObj =
    parsed.schema && typeof parsed.schema === 'object'
      ? (parsed.schema as Record<string, unknown>)
      : parsed;

  // Support `rulesDsl: string` or `rules: string[]` convenience from external LLMs
  let normalizedRules: WorldRuleBlock[] | undefined;
  if (typeof rawSchemaObj.rulesDsl === 'string') {
    const dsl = parseWorldRuleDsl(rawSchemaObj.rulesDsl);
    normalizedRules = dsl.rules;
    warnings.push(...dsl.warnings);
  } else if (Array.isArray(rawSchemaObj.rules)) {
    const normalizeTrigger = (rawTrig: unknown): RuleTriggerKind => {
      if (typeof rawTrig === 'string' && VALID_TRIGGERS.has(rawTrig as RuleTriggerKind)) {
        return rawTrig as RuleTriggerKind;
      }
      const t = String(rawTrig ?? '').toLowerCase().trim();
      if (/wound|bite|injur|hit/.test(t)) return 'on_wound_inflicted';
      if (/combat/.test(t)) return 'on_combat_round';
      if (/enter|room|travel|move/.test(t)) return 'on_enter_room';
      if (/miss|fail/.test(t)) return 'on_roll_miss';
      if (/crit/.test(t)) return 'on_roll_crit';
      if (/action|turn|complet/.test(t)) return 'on_turn_end';
      return 'on_tick';
    };

    const normalizeCond = (raw: unknown): RuleCondition | null => {
      if (!raw || typeof raw !== 'object') return null;
      const c = raw as Record<string, unknown>;
      // Handle `{ group: "ALL"|"ANY", conditions: [...] }` LLM dialect
      if ((c.group === 'ALL' || c.group === 'ANY' || c.kind === 'group' || c.type === 'group') && Array.isArray(c.conditions)) {
        const inner = c.conditions.map(normalizeCond).filter((x): x is RuleCondition => Boolean(x));
        if (inner.length === 0) return null;
        if (inner.length === 1 && !c.negate) return inner[0];
        const logic: 'ALL' | 'ANY' = c.logic === 'ANY' || c.group === 'ANY' ? 'ANY' : 'ALL';
        return { kind: 'group', logic, conditions: inner, ...(c.negate ? { negate: true } : {}) };
      }
      const kind = String(c.kind ?? c.type ?? '').toLowerCase().trim();
      if (!kind) return null;

      if (kind === 'meter') {
        const meterId = slugifyMeterId(String(c.meterId ?? c.meter ?? ''));
        const val = Number(c.value ?? c.threshold ?? 0);
        const op = (['<=', '>=', '<', '>', '==', '!='].includes(String(c.op)) ? c.op : '>=') as RuleComparator;
        return meterId ? { kind: 'meter', meterId, op, value: Number.isFinite(val) ? val : 0 } : null;
      }
      if (kind === 'room_shelter') {
        if (typeof c.shelter === 'string') {
          const rawSh = c.shelter.toLowerCase();
          const sh =
            rawSh === 'outdoor'
              ? 'outdoor'
              : rawSh.includes('cover')
                ? 'covered_open'
                : 'indoor_sealed';
          return { kind: 'room_shelter', shelter: sh, ...(c.negate ? { negate: true } : {}) };
        }
        if (typeof c.value === 'boolean') {
          return {
            kind: 'room_shelter',
            shelter: c.value ? 'indoor_sealed' : 'outdoor',
            ...(c.negate ? { negate: true } : {}),
          };
        }
        return { kind: 'room_shelter', shelter: 'indoor_sealed' };
      }
      if (kind === 'weather') {
        const vals = Array.isArray(c.value)
          ? c.value.map((v) => slugifyMeterId(String(v))).filter(Boolean)
          : [slugifyMeterId(String(c.weatherId ?? c.value ?? ''))].filter(Boolean);
        if (vals.length === 0) return null;
        if (vals.length === 1) {
          return { kind: 'weather', weatherId: vals[0], ...(c.negate ? { negate: true } : {}) };
        }
        return {
          kind: 'group',
          logic: 'ANY',
          conditions: vals.map((w) => ({ kind: 'weather' as const, weatherId: w })),
          ...(c.negate ? { negate: true } : {}),
        };
      }
      if (kind === 'wound_archetype') {
        const vals = Array.isArray(c.value)
          ? c.value.map((v) => String(v).toLowerCase().trim()).filter(Boolean)
          : [String(c.archetype ?? c.value ?? '').toLowerCase().trim()].filter(Boolean);
        const mapWound = (w: string): WoundArchetype =>
          (['scratch', 'laceration', 'deep_wound', 'bite', 'fracture', 'burn', 'embedded', 'projectile', 'blunt'].includes(w)
            ? w
            : /bite/.test(w)
              ? 'bite'
              : /burn/.test(w)
                ? 'burn'
                : /fracture/.test(w)
                  ? 'fracture'
                  : /blunt/.test(w)
                    ? 'blunt'
                    : /scratch/.test(w)
                      ? 'scratch'
                      : 'laceration') as WoundArchetype;
        if (vals.length === 0) return null;
        if (vals.length === 1) {
          return { kind: 'wound_archetype', archetype: mapWound(vals[0]), ...(c.negate ? { negate: true } : {}) };
        }
        return {
          kind: 'group',
          logic: 'ANY',
          conditions: vals.map((w) => ({ kind: 'wound_archetype' as const, archetype: mapWound(w) })),
        };
      }
      if (kind === 'has_flag') {
        const flag = slugifyMeterId(String(c.flag ?? c.value ?? ''));
        if (!flag) return null;
        if (flag === 'not_in_combat') return { kind: 'in_combat', value: false };
        if (flag === 'in_combat') return { kind: 'in_combat', value: true };
        if (flag === 'outdoors' || flag === 'outdoor') return { kind: 'room_shelter', shelter: 'outdoor' };
        if (flag === 'indoors' || flag === 'indoor') return { kind: 'room_indoor', value: true };
        return { kind: 'has_flag', flag, ...(c.negate ? { negate: true } : {}) };
      }
      if (kind === 'wearing_tag') {
        const tag = slugifyMeterId(String(c.tag ?? c.value ?? ''));
        return tag ? { kind: 'wearing_tag', tag, ...(c.negate ? { negate: true } : {}) } : null;
      }
      if (kind === 'has_item_tag') {
        const tag = slugifyMeterId(String(c.tag ?? c.value ?? ''));
        return tag ? { kind: 'has_item_tag', tag, ...(c.negate ? { negate: true } : {}) } : null;
      }
      if (kind === 'day') {
        const val = Number(c.value ?? 1);
        const op = (['<=', '>=', '<', '>', '==', '!='].includes(String(c.op)) ? c.op : '>=') as RuleComparator;
        return { kind: 'day', op, value: Number.isFinite(val) ? val : 1 };
      }
      if (
        kind === 'body_health' ||
        kind === 'body_bleeding' ||
        kind === 'body_temp' ||
        kind === 'need' ||
        kind === 'room_dark' ||
        kind === 'room_indoor' ||
        kind === 'room_heated' ||
        kind === 'room_noise' ||
        kind === 'is_night' ||
        kind === 'party_alone' ||
        kind === 'chance' ||
        kind === 'in_combat' ||
        kind === 'action_id' ||
        kind === 'room_windows_broken' ||
        kind === 'room_roof_intact'
      ) {
        return { ...(c as unknown as RuleCondition), kind } as RuleCondition;
      }
      return null;
    };

    const normalizeAction = (raw: unknown, ruleName: string): RuleAction | null => {
      if (!raw || typeof raw !== 'object') return null;
      const a = raw as Record<string, unknown>;
      const kind = String(a.kind ?? a.type ?? '').toLowerCase().trim();
      if (!kind) return null;

      if (kind === 'set_ui_icon') {
        const cleanIcon = sanitizeUiIconSpec(a.icon);
        if (cleanIcon) return { kind: 'set_ui_icon', target: 'heart', icon: cleanIcon };
        warnings.push(`Removed unsafe SVG/icon inside rule "${ruleName}".`);
        return null;
      }
      if (kind === 'set_accent') {
        return { kind: 'set_accent', colorHex: sanitizeHexColor(a.colorHex) };
      }
      if (kind === 'adjust_meter') {
        const meterId = slugifyMeterId(String(a.meterId ?? a.meter ?? ''));
        const delta = Number(a.delta ?? a.amount ?? 0);
        if (!meterId || !Number.isFinite(delta) || delta === 0) return null;
        return { kind: 'adjust_meter', meterId, delta, ...(a.perHour ? { perHour: true } : {}) };
      }
      if (kind === 'set_meter') {
        const meterId = slugifyMeterId(String(a.meterId ?? a.meter ?? ''));
        const value = Number(a.value ?? 0);
        return meterId && Number.isFinite(value) ? { kind: 'set_meter', meterId, value } : null;
      }
      if (kind === 'toast') {
        const text = String(a.text ?? a.message ?? '').trim().slice(0, 120);
        const tone =
          a.tone === 'info' || a.tone === 'warning' || a.tone === 'error' || a.tone === 'success'
            ? a.tone
            : 'warning';
        return text ? { kind: 'toast', text, tone } : null;
      }
      if (kind === 'log_event') {
        const text = String(a.text ?? a.message ?? '').trim().slice(0, 140);
        return text ? { kind: 'log_event', text } : null;
      }
      if (kind === 'set_flag' || kind === 'clear_flag') {
        const flag = slugifyMeterId(String(a.flag ?? a.name ?? ''));
        return flag ? { kind, flag } : null;
      }
      if (kind === 'spawn_enemy') {
        const name = String(a.name ?? a.enemyId ?? 'Hostile Threat')
          .replace(/_/g, ' ')
          .trim()
          .slice(0, 40);
        const vitality = Number.isFinite(Number(a.vitality)) ? Math.max(2, Math.min(8, Math.round(Number(a.vitality)))) : 3;
        return { kind: 'spawn_enemy', name, vitality };
      }
      if (kind === 'adjust_hp') {
        const delta = Number(a.delta ?? a.amount ?? 0);
        return Number.isFinite(delta) && delta !== 0 ? { kind: 'adjust_hp', delta } : null;
      }
      if (kind === 'grant_item') {
        const itemName = String(a.itemName ?? a.item ?? a.name ?? '').trim().slice(0, 40);
        return itemName ? { kind: 'grant_item', itemName } : null;
      }
      if (
        kind === 'trigger_terminal' ||
        kind === 'incapacitate' ||
        kind === 'inflict_wound' ||
        kind === 'roll_difficulty_mod' ||
        kind === 'shift_weather' ||
        kind === 'adjust_money'
      ) {
        return { ...(a as unknown as RuleAction), kind } as RuleAction;
      }
      return null;
    };

    const collected: WorldRuleBlock[] = [];
    for (const item of rawSchemaObj.rules) {
      if (typeof item === 'string') {
        const dsl = parseWorldRuleDsl(item);
        collected.push(...dsl.rules);
        warnings.push(...dsl.warnings);
      } else if (item && typeof item === 'object') {
        const obj = item as Partial<WorldRuleBlock>;
        if (typeof obj.name === 'string' && Array.isArray(obj.actions)) {
          const safeActions = obj.actions
            .map((a) => normalizeAction(a, obj.name!))
            .filter((a): a is RuleAction => Boolean(a));
          const safeConditions = Array.isArray(obj.conditions)
            ? obj.conditions.map(normalizeCond).filter((c): c is RuleCondition => Boolean(c))
            : [];
          if (safeActions.length > 0) {
            collected.push({
              id: obj.id || `rule-${slugifyMeterId(obj.name)}-${collected.length}`,
              name: obj.name.trim().slice(0, 48),
              enabled: obj.enabled !== false,
              trigger: normalizeTrigger(obj.trigger),
              logic: obj.logic === 'ANY' ? 'ANY' : 'ALL',
              conditions: safeConditions,
              actions: safeActions,
              ...(typeof obj.cooldownMinutes === 'number' ? { cooldownMinutes: obj.cooldownMinutes } : {}),
              ...(typeof obj.narrativeHint === 'string' ? { narrativeHint: obj.narrativeHint.slice(0, 120) } : {}),
            });
          }
        }
      }
    }
    normalizedRules = collected.slice(0, 16);
  }

  const REDUNDANT_HP_METER_IDS = new Set([
    'hp',
    'health',
    'overall_health',
    'base_hp',
    'hit_points',
    'life',
  ]);
  const sanitizedMeters = Array.isArray(rawSchemaObj.meters)
    ? rawSchemaObj.meters
        .map((m) => sanitizeMeterDef(m as Record<string, unknown>))
        .filter((m): m is NonNullable<typeof m> => {
          if (!m) return false;
          const normId = m.id.toLowerCase().trim();
          const normLabel = m.label.toLowerCase().trim();
          if (
            REDUNDANT_HP_METER_IDS.has(normId) ||
            normLabel === 'health' ||
            normLabel === 'overall health' ||
            normLabel === 'hp' ||
            normLabel === 'hit points'
          ) {
            repairs.push(
              `Removed redundant "${m.label}" meter (Overall Health / Base HP 0–100 is always built-in).`
            );
            return false;
          }
          return true;
        })
        .slice(0, 6)
    : undefined;

  const sanitizedWeathers = Array.isArray(rawSchemaObj.weathers)
    ? rawSchemaObj.weathers
        .map((w) => sanitizeWeatherDef(w as Record<string, unknown>))
        .filter((w): w is NonNullable<typeof w> => Boolean(w))
        .slice(0, 8)
    : undefined;

  // Check if a pasted SVG in uiTheme.heartIcon was rejected by the XSS sanitizer
  if (
    rawSchemaObj.uiTheme &&
    typeof rawSchemaObj.uiTheme === 'object' &&
    (rawSchemaObj.uiTheme as Record<string, unknown>).heartIcon &&
    typeof (rawSchemaObj.uiTheme as Record<string, unknown>).heartIcon === 'object'
  ) {
    const rawHeart = (rawSchemaObj.uiTheme as Record<string, unknown>).heartIcon as Record<
      string,
      unknown
    >;
    if (rawHeart.kind === 'svg' && !sanitizeInlineSvg(rawHeart.svg)) {
      warnings.push('Stripped unsafe or invalid SVG from uiTheme.heartIcon.');
    }
  }

  const schemaPatch: Partial<WorldSchema> = {};
  if (rawSchemaObj.coreNeeds && typeof rawSchemaObj.coreNeeds === 'object') {
    schemaPatch.coreNeeds = ensureWorldSchema({ coreNeeds: rawSchemaObj.coreNeeds as WorldSchema['coreNeeds'] }).coreNeeds;
  }
  if (rawSchemaObj.odds && typeof rawSchemaObj.odds === 'object') {
    schemaPatch.odds = ensureWorldSchema({ odds: rawSchemaObj.odds as WorldSchema['odds'] }).odds;
  }
  if (rawSchemaObj.uiTheme && typeof rawSchemaObj.uiTheme === 'object') {
    schemaPatch.uiTheme = ensureWorldSchema({ uiTheme: rawSchemaObj.uiTheme as WorldSchema['uiTheme'] }).uiTheme;
  }
  if (rawSchemaObj.afflictions && typeof rawSchemaObj.afflictions === 'object') {
    schemaPatch.afflictions = rawSchemaObj.afflictions as WorldSchema['afflictions'];
  }
  if (rawSchemaObj.geography && typeof rawSchemaObj.geography === 'object') {
    schemaPatch.geography = ensureWorldSchema({ geography: rawSchemaObj.geography as WorldSchema['geography'] }).geography;
  }
  if (rawSchemaObj.currency && typeof rawSchemaObj.currency === 'object') {
    schemaPatch.currency = ensureWorldSchema({ currency: rawSchemaObj.currency as WorldSchema['currency'] }).currency;
  }
  const cleanGmPersona = sanitizeGmPersona(rawSchemaObj.gmPersona as Partial<NonNullable<WorldSchema['gmPersona']>>);
  if (cleanGmPersona) schemaPatch.gmPersona = cleanGmPersona;
  const cleanTone = sanitizeContentTone(rawSchemaObj.contentTone);
  if (cleanTone) schemaPatch.contentTone = cleanTone;
  if (typeof rawSchemaObj.lootLore === 'string' && rawSchemaObj.lootLore.trim()) {
    schemaPatch.lootLore = rawSchemaObj.lootLore.trim().slice(0, 260);
  }
  const cleanFate = sanitizeFateToken(rawSchemaObj.fateToken as Partial<NonNullable<WorldSchema['fateToken']>>);
  if (cleanFate) schemaPatch.fateToken = cleanFate;
  const cleanTraits = sanitizeTraitPool(rawSchemaObj.traitPool as Partial<NonNullable<WorldSchema['traitPool']>>);
  if (cleanTraits) schemaPatch.traitPool = cleanTraits;
  const cleanStarters = sanitizeStarterItemPool(rawSchemaObj.starterItemPool);
  if (cleanStarters) schemaPatch.starterItemPool = cleanStarters;
  if (Array.isArray(rawSchemaObj.customActions)) {
    const cleanActs = rawSchemaObj.customActions
      .map((a) => sanitizeCustomAction(a as Partial<NonNullable<WorldSchema['customActions']>[number]>))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .slice(0, 6);
    if (cleanActs.length > 0) schemaPatch.customActions = cleanActs;
  }
  if (sanitizedMeters) schemaPatch.meters = sanitizedMeters;
  if (sanitizedWeathers) schemaPatch.weathers = sanitizedWeathers;
  if (Array.isArray(rawSchemaObj.customItems)) {
    schemaPatch.customItems = (rawSchemaObj.customItems as GearItem[])
      .filter((i) => i && typeof i.name === 'string' && i.name.trim())
      .map((i, idx) => ({
        ...i,
        id: i.id || `custom-item-${idx}-${slugifyMeterId(i.name)}`,
        kind: i.kind || 'consumable',
        effect: i.effect || 'utility',
        tags: Array.isArray(i.tags) ? i.tags : [slugifyMeterId(i.name)],
      }))
      .slice(0, 32);
  }
  if (Array.isArray(rawSchemaObj.customRecipes)) {
    const cleanRecs = rawSchemaObj.customRecipes
      .map((r) => sanitizeCustomRecipe(r as Partial<WorldSchema['customRecipes'][number]>))
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
      .slice(0, 16);
    if (cleanRecs.length > 0) schemaPatch.customRecipes = cleanRecs;
  }
  if (Array.isArray(rawSchemaObj.inhabitants)) {
    const cleanInh = rawSchemaObj.inhabitants
      .map((h) => sanitizeInhabitantDef(h as Partial<WorldSchema['inhabitants'] extends (infer U)[] | undefined ? U : never>))
      .filter((h): h is NonNullable<typeof h> => Boolean(h))
      .slice(0, 12);
    if (cleanInh.length > 0) schemaPatch.inhabitants = cleanInh;
  }
  if (Array.isArray(rawSchemaObj.occupations)) {
    const cleanOcc = rawSchemaObj.occupations
      .map((o) => sanitizeOccupationDef(o as Partial<NonNullable<WorldSchema['occupations']>[number]>))
      .filter((o): o is NonNullable<typeof o> => Boolean(o))
      .slice(0, 6);
    if (cleanOcc.length > 0) schemaPatch.occupations = cleanOcc;
  }
  if (Array.isArray(rawSchemaObj.statProfiles)) {
    const cleanProf = rawSchemaObj.statProfiles
      .map((sp) => sanitizeStatProfileDef(sp as Partial<NonNullable<WorldSchema['statProfiles']>[number]>))
      .filter((sp): sp is NonNullable<typeof sp> => Boolean(sp))
      .slice(0, 4);
    if (cleanProf.length > 0) schemaPatch.statProfiles = cleanProf;
  }
  if (Array.isArray(rawSchemaObj.goals)) {
    const cleanGoals = rawSchemaObj.goals
      .map((g) => sanitizeGoalDef(g as Record<string, unknown>))
      .filter((g): g is NonNullable<typeof g> => Boolean(g))
      .slice(0, 12);
    if (cleanGoals.length > 0) schemaPatch.goals = cleanGoals;
  }
  if (Array.isArray(rawSchemaObj.jobs)) {
    const cleanJobs = rawSchemaObj.jobs
      .map((j) => sanitizeJobDef(j))
      .filter((j): j is NonNullable<typeof j> => Boolean(j))
      .slice(0, 8);
    if (cleanJobs.length > 0) schemaPatch.jobs = cleanJobs;
  }
  if (Array.isArray(rawSchemaObj.recurringBills)) {
    const cleanBills = rawSchemaObj.recurringBills
      .map((b) => sanitizeRecurringBillDef(b))
      .filter((b): b is NonNullable<typeof b> => Boolean(b))
      .slice(0, 6);
    if (cleanBills.length > 0) schemaPatch.recurringBills = cleanBills;
  }
  if (normalizedRules) {
    schemaPatch.rules = normalizedRules;
    const knownMeters = [...(existingSchema?.meters ?? []), ...(sanitizedMeters ?? [])];
    const autoMeters = autoHealMissingRuleMeters(normalizedRules, knownMeters, repairs);
    if (autoMeters.length > 0) {
      schemaPatch.meters = [...(schemaPatch.meters ?? []), ...autoMeters].slice(0, 6);
    }
  }

  return {
    ok: true,
    ...(Object.keys(worldTextPatch).length > 0 ? { worldTextPatch } : {}),
    schemaPatch,
    repairs,
    warnings,
  };
}

function autoHealMissingRuleMeters(
  rules: WorldRuleBlock[],
  knownMeters: WorldSchema['meters'],
  repairs: string[]
): WorldSchema['meters'] {
  const knownIds = new Set(knownMeters.map((m) => m.id));
  const created: WorldSchema['meters'] = [];

  const ensureRef = (meterId: string) => {
    if (!meterId || knownIds.has(meterId)) return;
    knownIds.add(meterId);
    const pretty = meterId
      .split('_')
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ');
    const guessed = { ...guessMeterStyleLocal(pretty), id: meterId };
    created.push(guessed);
    repairs.push(`Auto-created missing meter "${guessed.label}" (${guessed.colorHex}) referenced by rule.`);
  };

  for (const r of rules) {
    for (const c of r.conditions) {
      if (c.kind === 'meter') ensureRef(c.meterId);
    }
    for (const a of r.actions) {
      if (a.kind === 'adjust_meter' || a.kind === 'set_meter') ensureRef(a.meterId);
    }
  }
  return created;
}

/**
 * Merges a validated `schemaPatch` onto an existing `WorldSchema` cleanly without losing unrelated fields.
 */
function upsertByKey<T extends object>(
  baseArr: T[] | undefined,
  patchArr: T[] | undefined,
  getKey: (item: T) => string,
  maxLen: number
): T[] {
  const out = [...(baseArr ?? [])];
  for (const incoming of patchArr ?? []) {
    const key = getKey(incoming).trim().toLowerCase();
    if (!key) continue;
    const idx = out.findIndex((x) => getKey(x).trim().toLowerCase() === key);
    if (idx >= 0) {
      out[idx] = { ...out[idx], ...incoming };
    } else if (out.length < maxLen) {
      out.push(incoming);
    }
  }
  return out;
}

function mergeUniqueStrings(
  baseArr: string[] | undefined,
  patchArr: string[] | undefined,
  maxLen: number
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of [...(baseArr ?? []), ...(patchArr ?? [])]) {
    const clean = s.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxLen) break;
  }
  return out;
}

export function mergeWorldSchemaPatch(
  base: WorldSchema,
  patch: Partial<WorldSchema>,
  mode: 'merge' | 'replace'
): WorldSchema {
  if (mode === 'replace') {
    return ensureWorldSchema(patch);
  }

  const mergedMeters = upsertByKey(base.meters, patch.meters, (x) => x.id || x.label, 6);
  const mergedWeathers = upsertByKey(base.weathers, patch.weathers, (x) => x.id || x.label, 8);
  const mergedItems = upsertByKey(base.customItems, patch.customItems, (x) => x.name, 32);
  const mergedRules = upsertByKey(base.rules, patch.rules, (x) => x.name || x.id, 16);
  const mergedRecipes = upsertByKey(base.customRecipes, patch.customRecipes, (x) => x.id || x.name, 16);
  const mergedInhabitants = upsertByKey(base.inhabitants, patch.inhabitants, (x) => x.id || x.name, 16);
  const mergedOccupations = upsertByKey(base.occupations, patch.occupations, (x) => x.id || x.label, 12);
  const mergedStatProfiles = upsertByKey(base.statProfiles, patch.statProfiles, (x) => x.id || x.label, 8);
  const mergedStarterPool = upsertByKey(base.starterItemPool, patch.starterItemPool, (x) => x.id || x.name, 24);
  const mergedActions = upsertByKey(base.customActions, patch.customActions, (x) => x.id || x.label, 12);
  const mergedGoals = upsertByKey(base.goals, patch.goals, (x) => x.id || x.title, 12);
  const mergedJobs = upsertByKey(base.jobs, patch.jobs, (x) => x.id || x.title, 10);
  const mergedBills = upsertByKey(base.recurringBills, patch.recurringBills, (x) => x.id || x.label, 10);

  const mergedTraitPool =
    base.traitPool || patch.traitPool
      ? {
          strengths: upsertByKey(
            base.traitPool?.strengths,
            patch.traitPool?.strengths,
            (x) => x.id || x.name,
            16
          ),
          flaws: upsertByKey(
            base.traitPool?.flaws,
            patch.traitPool?.flaws,
            (x) => x.id || x.name,
            16
          ),
        }
      : undefined;

  const mergedGeography = patch.geography
    ? {
        ...base.geography,
        ...patch.geography,
        allowedPlaceTypes: mergeUniqueStrings(
          base.geography?.allowedPlaceTypes,
          patch.geography.allowedPlaceTypes,
          24
        ),
        forbiddenMotifs: mergeUniqueStrings(
          base.geography?.forbiddenMotifs,
          patch.geography.forbiddenMotifs,
          16
        ),
      }
    : base.geography;

  return ensureWorldSchema({
    ...base,
    ...(patch.coreNeeds ? { coreNeeds: { ...base.coreNeeds, ...patch.coreNeeds } } : {}),
    ...(patch.odds ? { odds: { ...base.odds, ...patch.odds } } : {}),
    ...(patch.uiTheme
      ? {
          uiTheme: {
            ...base.uiTheme,
            ...patch.uiTheme,
            moodleOverrides: {
              ...(base.uiTheme.moodleOverrides ?? {}),
              ...(patch.uiTheme.moodleOverrides ?? {}),
            },
          },
        }
      : {}),
    ...(patch.afflictions
      ? {
          afflictions: {
            ...base.afflictions,
            ...patch.afflictions,
            archetypeLabels: {
              ...(base.afflictions.archetypeLabels ?? {}),
              ...(patch.afflictions.archetypeLabels ?? {}),
            },
            treatmentLabels: {
              ...(base.afflictions.treatmentLabels ?? {}),
              ...(patch.afflictions.treatmentLabels ?? {}),
            },
          },
        }
      : {}),
    ...(mergedGeography ? { geography: mergedGeography } : {}),
    ...(patch.currency ? { currency: { ...base.currency, ...patch.currency } } : {}),
    ...(patch.gmPersona ? { gmPersona: { ...base.gmPersona, ...patch.gmPersona } } : {}),
    ...(patch.contentTone ? { contentTone: patch.contentTone } : {}),
    ...(patch.lootLore ? { lootLore: patch.lootLore } : {}),
    ...(patch.fateToken ? { fateToken: { ...base.fateToken, ...patch.fateToken } } : {}),
    ...(mergedTraitPool ? { traitPool: mergedTraitPool } : {}),
    ...(mergedStarterPool.length > 0 ? { starterItemPool: mergedStarterPool } : {}),
    ...(mergedActions.length > 0 ? { customActions: mergedActions } : {}),
    ...(mergedInhabitants.length > 0 ? { inhabitants: mergedInhabitants } : {}),
    ...(mergedOccupations.length > 0 ? { occupations: mergedOccupations } : {}),
    ...(mergedStatProfiles.length > 0 ? { statProfiles: mergedStatProfiles } : {}),
    ...(mergedGoals.length > 0 ? { goals: mergedGoals } : {}),
    ...(mergedJobs.length > 0 ? { jobs: mergedJobs } : {}),
    ...(mergedBills.length > 0 ? { recurringBills: mergedBills } : {}),
    meters: mergedMeters,
    weathers: mergedWeathers,
    customItems: mergedItems,
    customRecipes: mergedRecipes,
    rules: mergedRules,
  });
}

export function applyRuleSpawnedEnemies(
  map: CampaignMap | undefined,
  nodeId: string,
  spawned: RoomEnemy[]
): CampaignMap | undefined {
  if (!map || spawned.length === 0) return map;
  return {
    ...map,
    nodes: map.nodes.map((n) =>
      n.id === nodeId ? { ...n, enemies: [...(n.enemies ?? []), ...spawned] } : n
    ),
  };
}

// ============================================================================
// Scenario Capability & Depth Scorer (100-point rubric + 1-click upgrade kit)
// ============================================================================

export type ScenarioScoreGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface ScenarioScorePillar {
  id: 'story' | 'meters' | 'rules' | 'cast' | 'character' | 'economy' | 'flavor' | 'cleanliness';
  label: string;
  score: number;
  max: number;
  status: 'rich' | 'partial' | 'missing';
  gaps: string[];
}

export interface ScenarioDepthReport {
  total: number;
  max: number;
  grade: ScenarioScoreGrade;
  pillars: ScenarioScorePillar[];
  topGaps: string[];
}

function hasNestedOrShelterCondition(conds: RuleCondition[]): boolean {
  for (const c of conds) {
    if (
      c.kind === 'group' ||
      c.kind === 'room_shelter' ||
      c.kind === 'room_roof_intact' ||
      c.kind === 'room_windows_broken' ||
      c.kind === 'weather' ||
      c.kind === 'has_flag' ||
      c.kind === 'day'
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministic 100-point capability utilization scorer for a ClankerBuddy scenario.
 * Shows players exactly how deeply an external LLM (or manual build) leveraged the engine
 * so they can spot thin areas and request targeted JSON patches.
 */
export function evaluateScenarioDepth(
  schema: WorldSchema,
  worldText?: {
    title?: string;
    setting?: string;
    openingScene?: string;
    location?: string;
  },
  lintMeta?: { warnings?: string[]; repairs?: string[] }
): ScenarioDepthReport {
  const pillars: ScenarioScorePillar[] = [];

  // 1. Story & World Identity (15 pts)
  {
    let s = 0;
    const gaps: string[] = [];
    const hasSetting = Boolean(worldText?.setting && worldText.setting.trim().length >= 35);
    const hasOpening = Boolean(worldText?.openingScene && worldText.openingScene.trim().length >= 40);
    if (hasSetting && hasOpening) s += 4;
    else if (hasSetting || hasOpening) {
      s += 2;
      gaps.push('Flesh out both world setting and opening scene prose');
    } else {
      gaps.push('Add a rich world setting and opening scene');
    }

    const hasGeo =
      Boolean(schema.geography?.regionAnchor?.trim()) &&
      (schema.geography?.allowedPlaceTypes?.length ?? 0) >= 3;
    if (hasGeo) s += 4;
    else if (schema.geography?.regionAnchor?.trim()) {
      s += 2;
      gaps.push('Add 3+ allowedPlaceTypes in geography to prevent biome drift');
    } else {
      gaps.push('Set geography.regionAnchor and allowedPlaceTypes');
    }

    if (schema.lootLore && schema.lootLore.trim().length >= 20) s += 3;
    else gaps.push('Add lootLore (era/material palette guide for grounded scavenging)');

    if (schema.gmPersona && schema.gmPersona.name && schema.gmPersona.demeanor) s += 3;
    else gaps.push('Pick a GM pacing persona (name, style & demeanor)');

    if ((schema.goals?.length ?? 0) >= 2) s += 2;
    else if ((schema.goals?.length ?? 0) === 1) {
      s += 1;
      gaps.push('Add 2+ sandbox/expedition goals[] (e.g. survive_days, reach_location, npc_relation, collect_items)');
    } else {
      gaps.push('Add declarative goals[] so the world tracks real objectives & contracts');
    }

    pillars.push({
      id: 'story',
      label: 'Story & Goals',
      score: Math.min(15, s),
      max: 15,
      status: s >= 12 ? 'rich' : s >= 6 ? 'partial' : 'missing',
      gaps,
    });
  }

  // 2. Stat Modules & Core Needs (15 pts)
  {
    let s = 0;
    const gaps: string[] = [];
    const meters = schema.meters ?? [];
    const redundantHp = meters.some((m) =>
      ['hp', 'health', 'overall_health', 'base_hp', 'hit_points'].includes(m.id.toLowerCase())
    );

    if (meters.length >= 2) s += 5;
    else if (meters.length === 1) {
      s += 3;
      gaps.push('Consider adding a second setting-specific stat module (e.g. Infection, Radiation, Sanity, Fuel)');
    } else {
      gaps.push('Add 1–3 setting-specific stat meters (meters[])');
    }

    const withThresholds = meters.filter((m) => (m.thresholds?.length ?? 0) > 0).length;
    if (withThresholds >= 1) s += 4;
    else if (meters.length > 0) gaps.push('Add thresholds (rollMod/warnings) on custom meters');

    const withConsequence = meters.filter(
      (m) =>
        (m.onZero && m.onZero !== 'none') ||
        (m.onMax && m.onMax !== 'none') ||
        Boolean(m.hiddenUntilTriggered)
    ).length;
    if (withConsequence >= 1) s += 3;
    else if (meters.length > 0) {
      gaps.push('Wire onZero/onMax (e.g. drain_hp) or hiddenUntilTriggered on critical meters');
    }

    const withEmoji = meters.filter(
      (m) => m.icon && (m.icon.kind !== 'emoji' || m.icon.value !== '📊')
    ).length;
    if (meters.length === 0 || withEmoji === meters.length) s += 3;
    else {
      s += 1;
      gaps.push('Give every meter a distinct emoji icon');
    }

    if (redundantHp) {
      s = Math.max(0, s - 4);
      gaps.unshift('Remove redundant Health/HP meter (Overall Health 0–100 is always built-in)');
    }

    pillars.push({
      id: 'meters',
      label: 'Stat Modules',
      score: Math.min(15, s),
      max: 15,
      status: s >= 12 ? 'rich' : s >= 6 ? 'partial' : 'missing',
      gaps,
    });
  }

  // 3. Living Rules & Automation (20 pts)
  {
    let s = 0;
    const gaps: string[] = [];
    const rules = (schema.rules ?? []).filter((r) => r.enabled !== false);
    if (rules.length >= 3) s += 7;
    else if (rules.length >= 1) {
      s += 3;
      gaps.push(`Add more living rules (${rules.length} found; 3–6 creates rich emergent events)`);
    } else {
      gaps.push('Add 3+ living rules (rules[]) so the world reacts automatically');
    }

    const triggers = new Set(rules.map((r) => r.trigger));
    if (triggers.size >= 2) s += 5;
    else if (rules.length > 0) {
      s += 2;
      gaps.push('Use multiple rule triggers (e.g. on_tick + on_wound_inflicted / on_combat_round / on_enter_room)');
    }

    const hasAdvancedConds = rules.some((r) => hasNestedOrShelterCondition(r.conditions));
    if (hasAdvancedConds) s += 4;
    else if (rules.length > 0) {
      gaps.push('Use shelter/weather/day/flag or nested group conditions in rules');
    }

    const hasHintsOrToasts = rules.some(
      (r) => Boolean(r.narrativeHint) || r.actions.some((a) => a.kind === 'toast' || a.kind === 'set_flag')
    );
    if (hasHintsOrToasts) s += 4;
    else if (rules.length > 0) {
      gaps.push('Add toast() alerts, set_flag() milestones, or narrativeHint to rules');
    }

    pillars.push({
      id: 'rules',
      label: 'Living Rules',
      score: Math.min(20, s),
      max: 20,
      status: s >= 15 ? 'rich' : s >= 8 ? 'partial' : 'missing',
      gaps,
    });
  }

  // 4. Cast & Bestiary (15 pts)
  {
    let s = 0;
    const gaps: string[] = [];
    const cast = schema.inhabitants ?? [];
    const enemies = cast.filter((i) => i.faction === 'enemy');
    const nonEnemies = cast.filter((i) => i.faction !== 'enemy');

    if (enemies.length >= 2) s += 4;
    else if (enemies.length === 1) {
      s += 2;
      gaps.push('Add at least 2 distinct enemy archetypes in inhabitants[]');
    } else {
      gaps.push('Add enemies to inhabitants[] so combat encounters feel bespoke');
    }

    if (nonEnemies.length >= 1) s += 3;
    else gaps.push('Add at least 1 friendly/merchant/neutral NPC in inhabitants[]');

    const withAttackEffects = enemies.filter((e) => (e.attackEffects?.length ?? 0) > 0).length;
    if (withAttackEffects >= 1) s += 3;
    else if (enemies.length > 0) {
      gaps.push('Add attackEffects (e.g. bite/bleed/meter drain/flag) to enemies');
    }

    const withDrops = enemies.filter((e) => (e.drops?.length ?? 0) > 0).length;
    if (withDrops >= 1) s += 3;
    else if (enemies.length > 0) {
      gaps.push('Add defeat loot drops[] (itemName, chancePercent, moneyMin/Max) to enemies');
    }

    const withMovesOrDesc = cast.filter(
      (c) => Boolean(c.description && c.description.length >= 15) && (c.faction !== 'enemy' || (c.signatureMoves?.length ?? 0) > 0)
    ).length;
    if (cast.length > 0 && withMovesOrDesc >= Math.ceil(cast.length / 2)) s += 2;
    else if (cast.length > 0) gaps.push('Add signatureMoves and vivid descriptions on cast members');

    pillars.push({
      id: 'cast',
      label: 'Cast & Bestiary',
      score: Math.min(15, s),
      max: 15,
      status: s >= 12 ? 'rich' : s >= 6 ? 'partial' : 'missing',
      gaps,
    });
  }

  // 5. Character Creation Depth (15 pts)
  {
    let s = 0;
    const gaps: string[] = [];
    const occs = schema.occupations ?? [];
    if (occs.length >= 3) s += 4;
    else if (occs.length >= 1) {
      s += 2;
      gaps.push(`Add more custom occupations (${occs.length} found; 3–6 gives great variety)`);
    } else {
      gaps.push('Add 3–6 setting-specific occupations[]');
    }

    const profiles = schema.statProfiles ?? [];
    if (profiles.length >= 2) s += 3;
    else if (profiles.length === 1) {
      s += 1;
      gaps.push('Add at least 2 statProfiles[] presets');
    } else {
      gaps.push('Add 2–4 statProfiles[] (e.g. Bruiser, Scout, Specialist)');
    }

    const strengths = schema.traitPool?.strengths?.length ?? 0;
    const flaws = schema.traitPool?.flaws?.length ?? 0;
    if (strengths >= 3 && flaws >= 3) s += 4;
    else if (strengths > 0 || flaws > 0) {
      s += 2;
      gaps.push('Expand traitPool to 3+ strengths and 3+ flaws for character creation');
    } else {
      gaps.push('Add curated traitPool (strengths & flaws) to prevent off-theme traits');
    }

    const starters = schema.starterItemPool?.length ?? 0;
    if (starters >= 6) s += 4;
    else if (starters >= 1) {
      s += 2;
      gaps.push(`Expand starterItemPool (${starters} found; 6–12 powers Greed-to-Dice startup)`);
    } else {
      gaps.push('Add starterItemPool (6–12 common/uncommon/rare items for Greed-to-Dice startup)');
    }

    pillars.push({
      id: 'character',
      label: 'Character Setup',
      score: Math.min(15, s),
      max: 15,
      status: s >= 12 ? 'rich' : s >= 6 ? 'partial' : 'missing',
      gaps,
    });
  }

  // 6. Weather, Economy & Loot (10 pts)
  {
    let s = 0;
    const gaps: string[] = [];
    const weathers = schema.weathers ?? [];
    if (weathers.length >= 3) s += 3;
    else if (weathers.length >= 1) {
      s += 1;
      gaps.push('Add 3+ custom weathers[] with distinct temperatures/wetness');
    } else {
      gaps.push('Add custom weathers[] tailored to this world');
    }

    const items = schema.customItems ?? [];
    if (items.length >= 3) s += 3;
    else if (items.length >= 1) {
      s += 1;
      gaps.push('Add 3+ customItems[] (ideally with meterDeltas to counter custom meters)');
    } else {
      gaps.push('Add customItems[] for scavenging and traders');
    }

    const recipes = schema.customRecipes ?? [];
    if (recipes.length >= 2) s += 3;
    else if (recipes.length === 1) {
      s += 1;
      gaps.push('Add 2+ customRecipes[] for setting-flavored crafting');
    } else {
      gaps.push('Add customRecipes[] so players can craft bespoke gear/remedies');
    }

    if (schema.currency?.name && schema.currency?.icon) s += 1;
    else gaps.push('Set currency name and emoji icon');

    pillars.push({
      id: 'economy',
      label: 'Weather & Loot',
      score: Math.min(10, s),
      max: 10,
      status: s >= 8 ? 'rich' : s >= 4 ? 'partial' : 'missing',
      gaps,
    });
  }

  // 7. Action Verbs & Tone (5 pts)
  {
    let s = 0;
    const gaps: string[] = [];
    if ((schema.customActions?.length ?? 0) >= 2) s += 3;
    else if ((schema.customActions?.length ?? 0) === 1) {
      s += 1;
      gaps.push('Add 2+ customActions[] verbs unique to this world');
    } else {
      gaps.push('Add customActions[] (setting-specific action verbs)');
    }

    if (schema.contentTone) s += 1;
    if (schema.fateToken?.name && schema.fateToken?.icon) s += 1;

    pillars.push({
      id: 'flavor',
      label: 'Verbs & Tone',
      score: Math.min(5, s),
      max: 5,
      status: s >= 4 ? 'rich' : s >= 2 ? 'partial' : 'missing',
      gaps,
    });
  }

  // 8. Cleanliness & Validity (5 pts)
  {
    const warnCount = lintMeta?.warnings?.length ?? 0;
    const repairCount = lintMeta?.repairs?.length ?? 0;
    const penalty = Math.min(5, warnCount * 2 + Math.floor(repairCount / 2));
    const s = Math.max(0, 5 - penalty);
    const gaps: string[] = [];
    if (warnCount > 0) gaps.push(`Resolve ${warnCount} schema lint warning${warnCount === 1 ? '' : 's'}`);
    if (repairCount > 0) gaps.push(`${repairCount} auto-repair${repairCount === 1 ? '' : 's'} applied on paste`);

    pillars.push({
      id: 'cleanliness',
      label: 'Schema Hygiene',
      score: s,
      max: 5,
      status: s >= 4 ? 'rich' : s >= 2 ? 'partial' : 'missing',
      gaps,
    });
  }

  const total = pillars.reduce((sum, p) => sum + p.score, 0);
  const grade: ScenarioScoreGrade =
    total >= 90 ? 'S' : total >= 80 ? 'A' : total >= 65 ? 'B' : total >= 50 ? 'C' : 'D';

  const topGaps = [
    ...pillars.filter((p) => p.status !== 'rich' && p.gaps.length > 0),
    ...pillars.filter((p) => p.status === 'rich' && p.score < p.max && p.gaps.length > 0),
  ]
    .flatMap((p) => p.gaps.map((g) => `[${p.label} ${p.score}/${p.max}] ${g}`))
    .slice(0, 6);

  return {
    total,
    max: 100,
    grade,
    pillars,
    topGaps,
  };
}

/**
 * Generates a concise, creative follow-up prompt that asks the external LLM to pitch
 * setting-fitting ideas/hints and output an additive `{ "schema": { ... } }` merge patch
 * for any remaining gaps (or expansion twists when already at 100/100).
 */
export function buildScoreUpgradePrompt(report: ScenarioDepthReport, worldTitle?: string): string {
  const imperfectPillars = [
    ...report.pillars.filter((p) => p.status !== 'rich' && p.gaps.length > 0),
    ...report.pillars.filter((p) => p.status === 'rich' && p.score < p.max && p.gaps.length > 0),
  ];
  const titleLabel = worldTitle?.trim() ? `"${worldTitle.trim()}"` : 'our ClankerBuddy scenario';
  if (imperfectPillars.length === 0) {
    return `Our ClankerBuddy scenario ${titleLabel} scored ${report.total}/100 (Rank ${report.grade})!
First, pitch 2–3 fun, setting-fitting expansion ideas (e.g., a new recurring NPC with a daily schedule & gift tastes, a chasing predator with \`pursuitSpeedMinutes\` + \`drops[]\`, a secret side goal, or a dramatic weather rule).
Then ask which idea I want — or if I say "add them", output a small additive \`\`\`json\`\`\` patch (\`{ "schema": { ... } }\`) so I can Merge it cleanly without overwriting anything we already built!`;
  }

  const bullets = imperfectPillars
    .flatMap((p) => p.gaps.slice(0, 2).map((g) => `- (${p.label} ${p.score}/${p.max}) ${g}`))
    .slice(0, 8)
    .join('\n');

  return `Great foundation for ${titleLabel}! ClankerBuddy scored it ${report.total}/100 (Rank ${report.grade}).
Here are the remaining areas we can polish to reach 100/100:
${bullets}

First, suggest 2–3 quick, thematic ideas/hints for how to fill these gaps in ${titleLabel}, and then provide a small **additive** fenced \`\`\`json\`\`\` patch (\`{ "schema": { ... } }\`) I can **Merge** straight into my current World Mold (you only need to include the new/updated fields — ClankerBuddy merges additively by \`id\` without deleting existing NPCs, traits, or rules!).

Reminders:
- Overall Health / Base HP (0–100) is already built-in — NEVER add a custom "Health" or "HP" meter.
- Include an emoji \`"icon": {"kind":"emoji","value":"..."}\` on every meter, weather, inhabitant, occupation, trait, customAction, and starterItem.`;
}
