import type {
  CampaignMap,
  CampaignMapNode,
  CharacterProfile,
  DaylightPhase,
  GearItem,
  RoomEnemy,
  RuleAction,
  RuleComparator,
  RuleCondition,
  RuleTraceEntry,
  RuleTriggerKind,
  UiIconSpec,
  WorldClock,
  WorldRuleBlock,
  WorldSchema,
  WorldWeather,
  WoundArchetype,
} from '../../types/rpg';
import { ensureBodyState, inflictWound, selectContextualBodyPart } from './body';
import { applyCustomStatusToActor, clearCustomStatusFromActor } from './customStatuses';
import { getDaylightPhase } from './clock';
import { ensurePhysiologyNeeds } from './physiology';
import {
  adjustCharacterMeter,
  ensureCharacterMeters,
  resolveActiveWeatherDef,
  resolveTerminalLabels,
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
    case 'need': {
      const rawVal = needs[cond.needId];
      return compareNumbers(typeof rawVal === 'number' ? rawVal : 0, cond.op, cond.value);
    }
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
    case 'hour':
      return compareNumbers(ctx.clock?.hour ?? 10, cond.op, cond.value);
    case 'room_is_safehouse':
      return Boolean(ctx.room?.base) === cond.value;
    case 'room_has_facility': {
      const targetId = cond.facilityId.trim().toLowerCase();
      const minLv = cond.minLevel ?? 1;
      const has = Boolean(
        ctx.room?.base?.facilities.some(
          (f) =>
            (f.facilityId.toLowerCase() === targetId || f.name.toLowerCase().includes(targetId)) &&
            f.level >= minLv &&
            f.condition > 10
        )
      );
      return cond.negate ? !has : has;
    }
    case 'room_barricade':
      return compareNumbers(ctx.room?.base?.barricade ?? 0, cond.op, cond.value);
    case 'room_condition':
      return compareNumbers(ctx.room?.base?.condition ?? 100, cond.op, cond.value);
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
  /** Mod-script mutations returned cleanly to the caller (barricade, condition, noise, pursuer damage). */
  barricadeDelta?: number;
  roomConditionDelta?: number;
  roomNoiseDelta?: number;
  pursuerDamage?: number;
  goalActions?: Array<{ kind: 'unlock_goal' | 'complete_goal' | 'fail_goal'; goalId: string }>;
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
  const goalActions: Array<{ kind: 'unlock_goal' | 'complete_goal' | 'fail_goal'; goalId: string }> = [];
  const grantedItems: string[] = [];
  const narrativeHints: string[] = [];
  let hpDelta = 0;
  let barricadeDelta = 0;
  let roomConditionDelta = 0;
  let roomNoiseDelta = 0;
  let pursuerDamage = 0;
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
        case 'consume_item': {
          const needle = act.itemNameOrTag.trim().toLowerCase();
          if (needle) {
            const idx = actor.gear.findIndex(
              (g) =>
                (g.uses === undefined || g.uses > 0) &&
                (g.name.toLowerCase().includes(needle) ||
                  g.tags.some((t) => t.toLowerCase().includes(needle)))
            );
            if (idx >= 0) {
              const targetItem = actor.gear[idx];
              const nextGear = actor.gear
                .map((g, i) => {
                  if (i !== idx) return g;
                  if (g.uses !== undefined && g.uses > 1) return { ...g, uses: g.uses - 1 };
                  return null;
                })
                .filter((g): g is GearItem => Boolean(g));
              actor = { ...actor, gear: nextGear, inventory: nextGear.map((g) => g.name) };
              ruleMutatedSomething = true;
              actionNotes.push(`-${targetItem.name}`);
            }
          }
          break;
        }
        case 'damage_pursuer': {
          const dmg = Math.max(1, Math.min(8, Math.round(act.amount)));
          pursuerDamage += dmg;
          ruleMutatedSomething = true;
          actionNotes.push(`pursuer -${dmg} vit`);
          break;
        }
        case 'adjust_barricade': {
          const d = Math.max(-50, Math.min(50, Math.round(act.delta)));
          if (d !== 0) {
            barricadeDelta += d;
            ruleMutatedSomething = true;
            actionNotes.push(`barricade ${d >= 0 ? '+' : ''}${d}`);
          }
          break;
        }
        case 'adjust_room_condition': {
          const d = Math.max(-50, Math.min(50, Math.round(act.delta)));
          if (d !== 0) {
            roomConditionDelta += d;
            ruleMutatedSomething = true;
            actionNotes.push(`cond ${d >= 0 ? '+' : ''}${d}`);
          }
          break;
        }
        case 'adjust_room_noise': {
          const d = Math.max(-40, Math.min(50, Math.round(act.delta)));
          if (d !== 0) {
            roomNoiseDelta += d;
            ruleMutatedSomething = true;
            actionNotes.push(`noise ${d >= 0 ? '+' : ''}${d}`);
          }
          break;
        }
        case 'unlock_goal':
        case 'complete_goal':
        case 'fail_goal': {
          const goalId = act.goalId?.trim();
          if (goalId) {
            goalActions.push({ kind: act.kind, goalId });
            ruleMutatedSomething = true;
            actionNotes.push(`${act.kind}(${goalId})`);
          }
          break;
        }
        case 'apply_status': {
          const applied = applyCustomStatusToActor({
            actor,
            schema: ctx.schema,
            statusId: act.statusId,
            currentMinute: nowMin,
            durationMinutes: act.durationMinutes,
            source: rule.name,
          });
          if (applied.applied) {
            actor = applied.actor;
            ruleMutatedSomething = true;
            actionNotes.push(`+${applied.applied.name}`);
            toasts.push({
              tone: applied.applied.category === 'buff' ? 'info' : 'warning',
              text: `${actor.name} gained status: ${applied.applied.name}`,
            });
          }
          break;
        }
        case 'clear_status': {
          const cleared = clearCustomStatusFromActor({
            actor,
            statusId: act.statusId,
            schema: ctx.schema,
          });
          if (cleared.clearedNames.length > 0) {
            actor = cleared.actor;
            ruleMutatedSomething = true;
            actionNotes.push(`-${cleared.clearedNames.join(',')}`);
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
    ...(barricadeDelta !== 0 ? { barricadeDelta } : {}),
    ...(roomConditionDelta !== 0 ? { roomConditionDelta } : {}),
    ...(roomNoiseDelta !== 0 ? { roomNoiseDelta } : {}),
    ...(pursuerDamage > 0 ? { pursuerDamage } : {}),
    ...(goalActions.length > 0 ? { goalActions } : {}),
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
