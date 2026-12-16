import type {
  GearItem,
  RuleAction,
  RuleComparator,
  RuleCondition,
  RuleTriggerKind,
  WorldConfig,
  WorldRuleBlock,
  WorldSchema,
  WoundArchetype,
} from '../../types/rpg';
import { extractReasoningAndContent } from '../llm/reasoning';
import { sanitizeGoalDef } from './goals';
import { sanitizeJobDef, sanitizeRecurringBillDef } from './ecosystem';
import { sanitizeFacilityDef } from './safehouse';
import { sanitizeHexColor, sanitizeInlineSvg, sanitizeUiIconSpec } from './svgSanitize';
import { parseWorldRuleDsl, VALID_TRIGGERS } from './ruleDsl';
import {
  SCHEMA_CAPS,
  ensureWorldSchema,
  guessMeterStyleLocal,
  sanitizeContentTone,
  sanitizeCustomAction,
  sanitizeCustomRecipe,
  sanitizeCustomSkillDef,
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
        kind === 'room_roof_intact' ||
        kind === 'hour' ||
        kind === 'room_is_safehouse' ||
        kind === 'room_has_facility' ||
        kind === 'room_barricade' ||
        kind === 'room_condition'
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
      if (kind === 'consume_item') {
        const itemNameOrTag = String(a.itemNameOrTag ?? a.item ?? a.tag ?? '').trim().slice(0, 40);
        return itemNameOrTag ? { kind: 'consume_item', itemNameOrTag } : null;
      }
      if (kind === 'damage_pursuer') {
        const amount = Number(a.amount ?? a.damage ?? 1);
        return Number.isFinite(amount) && amount > 0 ? { kind: 'damage_pursuer', amount: Math.round(amount) } : null;
      }
      if (kind === 'adjust_barricade' || kind === 'adjust_room_condition' || kind === 'adjust_room_noise') {
        const delta = Number(a.delta ?? a.amount ?? 0);
        return Number.isFinite(delta) && delta !== 0 ? { kind, delta: Math.round(delta) } : null;
      }
      if (kind === 'unlock_goal' || kind === 'complete_goal' || kind === 'fail_goal') {
        const goalId = String(a.goalId ?? a.goal ?? a.target ?? '').trim().slice(0, 64);
        return goalId ? { kind, goalId } : null;
      }
      if (kind === 'apply_status' || kind === 'clear_status') {
        const statusId = String(a.statusId ?? a.status ?? a.target ?? '').trim().slice(0, 64);
        if (!statusId) return null;
        if (kind === 'apply_status') {
          const dur = Number(a.durationMinutes ?? a.duration);
          return {
            kind,
            statusId,
            ...(Number.isFinite(dur) && dur > 0 ? { durationMinutes: Math.round(dur) } : {}),
          };
        }
        return { kind, statusId };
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
    schemaPatch.lootLore = rawSchemaObj.lootLore.trim().slice(0, SCHEMA_CAPS.lootLoreChars);
  }
  const cleanFate = sanitizeFateToken(rawSchemaObj.fateToken as Partial<NonNullable<WorldSchema['fateToken']>>);
  if (cleanFate) schemaPatch.fateToken = cleanFate;
  if (rawSchemaObj.forecastAccess && typeof rawSchemaObj.forecastAccess === 'object') {
    const fa = rawSchemaObj.forecastAccess as Record<string, unknown>;
    const label = typeof fa.label === 'string' ? fa.label.trim().slice(0, 64) : '';
    if (label) {
      const horizonHours = Math.max(6, Math.min(72, Math.round(Number(fa.horizonHours) || 18)));
      const mc = fa.meterCost && typeof fa.meterCost === 'object' ? (fa.meterCost as Record<string, unknown>) : null;
      const mcId = mc && typeof mc.meterId === 'string' ? mc.meterId.trim().slice(0, 32) : '';
      const mcCost = mc ? Math.max(1, Math.min(100, Math.round(Number(mc.cost) || 0))) : 0;
      schemaPatch.forecastAccess = {
        label,
        horizonHours,
        ...(typeof fa.requiredItemTag === 'string' && fa.requiredItemTag.trim()
          ? { requiredItemTag: fa.requiredItemTag.trim().slice(0, 40) }
          : {}),
        ...(typeof fa.requiredFacilityId === 'string' && fa.requiredFacilityId.trim()
          ? { requiredFacilityId: fa.requiredFacilityId.trim().slice(0, 40) }
          : {}),
        ...(typeof fa.requiredFlagOrAbility === 'string' && fa.requiredFlagOrAbility.trim()
          ? { requiredFlagOrAbility: fa.requiredFlagOrAbility.trim().slice(0, 40) }
          : {}),
        ...(mcId && mcCost > 0 ? { meterCost: { meterId: mcId, cost: mcCost } } : {}),
        lockedHint:
          typeof fa.lockedHint === 'string' && fa.lockedHint.trim()
            ? fa.lockedHint.trim().slice(0, 140)
            : `Requires ${label} to read the ${horizonHours}h weather forecast.`,
      };
    }
  }
  if (rawSchemaObj.narratorVoice && typeof rawSchemaObj.narratorVoice === 'object') {
    const nv = rawSchemaObj.narratorVoice as Record<string, unknown>;
    const presetRaw = typeof nv.presetId === 'string' ? nv.presetId.trim().toLowerCase() : '';
    const customPrompt =
      typeof nv.customPrompt === 'string' && nv.customPrompt.trim()
        ? nv.customPrompt.trim().slice(0, 500)
        : undefined;
    const presetId =
      presetRaw === 'gritty_realism' ||
      presetRaw === 'slice_of_life' ||
      presetRaw === 'noir_minimal' ||
      presetRaw === 'dry_camera' ||
      presetRaw === 'custom'
        ? presetRaw
        : customPrompt
          ? 'custom'
          : 'dry_camera';
    schemaPatch.narratorVoice = {
      presetId,
      ...(customPrompt ? { customPrompt } : {}),
    };
  }
  if (rawSchemaObj.characterCreation && typeof rawSchemaObj.characterCreation === 'object') {
    const cc = rawSchemaObj.characterCreation as Record<string, unknown>;
    const pts = Math.max(2, Math.min(12, Math.round(Number(cc.startingPrimitivePoints ?? 4)) || 4));
    const maxAtStart =
      typeof cc.maxPrimitiveAtStart === 'number' && Number.isFinite(cc.maxPrimitiveAtStart)
        ? Math.max(3, Math.min(5, Math.round(cc.maxPrimitiveAtStart)))
        : undefined;
    schemaPatch.characterCreation = {
      startingPrimitivePoints: pts,
      ...(maxAtStart !== undefined ? { maxPrimitiveAtStart: maxAtStart } : {}),
      ...(typeof cc.allowPrimitiveGamble === 'boolean'
        ? { allowPrimitiveGamble: cc.allowPrimitiveGamble }
        : {}),
    };
  }
  const cleanTraits = sanitizeTraitPool(rawSchemaObj.traitPool as Partial<NonNullable<WorldSchema['traitPool']>>);
  if (cleanTraits) schemaPatch.traitPool = cleanTraits;
  const cleanStarters = sanitizeStarterItemPool(rawSchemaObj.starterItemPool);
  if (cleanStarters) schemaPatch.starterItemPool = cleanStarters;
  if (Array.isArray(rawSchemaObj.customActions)) {
    const cleanActs = rawSchemaObj.customActions
      .map((a) => sanitizeCustomAction(a as Partial<NonNullable<WorldSchema['customActions']>[number]>))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .slice(0, SCHEMA_CAPS.customActions);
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
      .slice(0, SCHEMA_CAPS.customItems);
  }
  if (Array.isArray(rawSchemaObj.customRecipes)) {
    const cleanRecs = rawSchemaObj.customRecipes
      .map((r) => sanitizeCustomRecipe(r as Partial<WorldSchema['customRecipes'][number]>))
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
      .slice(0, SCHEMA_CAPS.customRecipes);
    if (cleanRecs.length > 0) schemaPatch.customRecipes = cleanRecs;
  }
  if (Array.isArray(rawSchemaObj.inhabitants)) {
    const cleanInh = rawSchemaObj.inhabitants
      .map((h) => sanitizeInhabitantDef(h as Partial<WorldSchema['inhabitants'] extends (infer U)[] | undefined ? U : never>))
      .filter((h): h is NonNullable<typeof h> => Boolean(h))
      .slice(0, SCHEMA_CAPS.inhabitants);
    if (cleanInh.length > 0) schemaPatch.inhabitants = cleanInh;
  }
  if (Array.isArray(rawSchemaObj.occupations)) {
    const cleanOcc = rawSchemaObj.occupations
      .map((o) => sanitizeOccupationDef(o as Partial<NonNullable<WorldSchema['occupations']>[number]>))
      .filter((o): o is NonNullable<typeof o> => Boolean(o))
      .slice(0, SCHEMA_CAPS.occupations);
    if (cleanOcc.length > 0) schemaPatch.occupations = cleanOcc;
  }
  if (Array.isArray(rawSchemaObj.statProfiles)) {
    const cleanProf = rawSchemaObj.statProfiles
      .map((sp) => sanitizeStatProfileDef(sp as Partial<NonNullable<WorldSchema['statProfiles']>[number]>))
      .filter((sp): sp is NonNullable<typeof sp> => Boolean(sp))
      .slice(0, SCHEMA_CAPS.statProfiles);
    if (cleanProf.length > 0) schemaPatch.statProfiles = cleanProf;
  }
  if (Array.isArray(rawSchemaObj.goals)) {
    const cleanGoals = rawSchemaObj.goals
      .map((g) => sanitizeGoalDef(g as Record<string, unknown>))
      .filter((g): g is NonNullable<typeof g> => Boolean(g))
      .slice(0, SCHEMA_CAPS.goals);
    if (cleanGoals.length > 0) schemaPatch.goals = cleanGoals;
  }
  if (Array.isArray(rawSchemaObj.jobs)) {
    const cleanJobs = rawSchemaObj.jobs
      .map((j) => sanitizeJobDef(j))
      .filter((j): j is NonNullable<typeof j> => Boolean(j))
      .slice(0, SCHEMA_CAPS.jobs);
    if (cleanJobs.length > 0) schemaPatch.jobs = cleanJobs;
  }
  if (Array.isArray(rawSchemaObj.recurringBills)) {
    const cleanBills = rawSchemaObj.recurringBills
      .map((b) => sanitizeRecurringBillDef(b))
      .filter((b): b is NonNullable<typeof b> => Boolean(b))
      .slice(0, SCHEMA_CAPS.recurringBills);
    if (cleanBills.length > 0) schemaPatch.recurringBills = cleanBills;
  }
  const rawFacilitiesPatch = Array.isArray(rawSchemaObj.facilities)
    ? rawSchemaObj.facilities
    : Array.isArray(rawSchemaObj.customFacilities)
      ? rawSchemaObj.customFacilities
      : null;
  if (rawFacilitiesPatch) {
    const cleanFacs = rawFacilitiesPatch
      .map((f) => sanitizeFacilityDef(f))
      .filter((f): f is NonNullable<typeof f> => Boolean(f))
      .slice(0, SCHEMA_CAPS.facilities);
    if (cleanFacs.length > 0) schemaPatch.facilities = cleanFacs;
  }
  if (Array.isArray(rawSchemaObj.skills)) {
    const cleanSkills = rawSchemaObj.skills
      .map((sk) => sanitizeCustomSkillDef(sk))
      .filter((sk): sk is NonNullable<typeof sk> => Boolean(sk))
      .slice(0, SCHEMA_CAPS.skills);
    if (cleanSkills.length > 0) schemaPatch.skills = cleanSkills;
  }
  if (normalizedRules) {
    schemaPatch.rules = normalizedRules;
    const knownMeters = [...(existingSchema?.meters ?? []), ...(sanitizedMeters ?? [])];
    const autoMeters = autoHealMissingRuleMeters(normalizedRules, knownMeters, repairs);
    if (autoMeters.length > 0) {
      schemaPatch.meters = [...(schemaPatch.meters ?? []), ...autoMeters].slice(0, SCHEMA_CAPS.meters);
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

  const mergedMeters = upsertByKey(base.meters, patch.meters, (x) => x.id || x.label, SCHEMA_CAPS.meters);
  const mergedWeathers = upsertByKey(base.weathers, patch.weathers, (x) => x.id || x.label, SCHEMA_CAPS.weathers);
  const mergedItems = upsertByKey(base.customItems, patch.customItems, (x) => x.name, SCHEMA_CAPS.customItems);
  const mergedRules = upsertByKey(base.rules, patch.rules, (x) => x.name || x.id, SCHEMA_CAPS.rules);
  const mergedRecipes = upsertByKey(base.customRecipes, patch.customRecipes, (x) => x.id || x.name, SCHEMA_CAPS.customRecipes);
  const mergedInhabitants = upsertByKey(base.inhabitants, patch.inhabitants, (x) => x.id || x.name, SCHEMA_CAPS.inhabitants);
  const mergedOccupations = upsertByKey(base.occupations, patch.occupations, (x) => x.id || x.label, SCHEMA_CAPS.occupations);
  const mergedStatProfiles = upsertByKey(base.statProfiles, patch.statProfiles, (x) => x.id || x.label, SCHEMA_CAPS.statProfiles);
  const mergedStarterPool = upsertByKey(base.starterItemPool, patch.starterItemPool, (x) => x.id || x.name, SCHEMA_CAPS.starterItemPool);
  const mergedActions = upsertByKey(base.customActions, patch.customActions, (x) => x.id || x.label, SCHEMA_CAPS.customActions);
  const mergedGoals = upsertByKey(base.goals, patch.goals, (x) => x.id || x.title, SCHEMA_CAPS.goals);
  const mergedJobs = upsertByKey(base.jobs, patch.jobs, (x) => x.id || x.title, SCHEMA_CAPS.jobs);
  const mergedBills = upsertByKey(base.recurringBills, patch.recurringBills, (x) => x.id || x.label, SCHEMA_CAPS.recurringBills);
  const mergedFacilities = upsertByKey(base.facilities, patch.facilities, (x) => x.id || x.name, SCHEMA_CAPS.facilities);
  const mergedSkills = upsertByKey(base.skills, patch.skills, (x) => x.id || x.label, SCHEMA_CAPS.skills);

  const mergedTraitPool =
    base.traitPool || patch.traitPool
      ? {
          strengths: upsertByKey(
            base.traitPool?.strengths,
            patch.traitPool?.strengths,
            (x) => x.id || x.name,
            SCHEMA_CAPS.traitsPerSide
          ),
          flaws: upsertByKey(
            base.traitPool?.flaws,
            patch.traitPool?.flaws,
            (x) => x.id || x.name,
            SCHEMA_CAPS.traitsPerSide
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
    ...(patch.forecastAccess ? { forecastAccess: patch.forecastAccess } : base.forecastAccess ? { forecastAccess: base.forecastAccess } : {}),
    ...(patch.narratorVoice ? { narratorVoice: patch.narratorVoice } : base.narratorVoice ? { narratorVoice: base.narratorVoice } : {}),
    ...(patch.characterCreation
      ? { characterCreation: { ...(base.characterCreation ?? { startingPrimitivePoints: 4 }), ...patch.characterCreation } }
      : base.characterCreation
        ? { characterCreation: base.characterCreation }
        : {}),
    ...(mergedTraitPool ? { traitPool: mergedTraitPool } : {}),
    ...(mergedStarterPool.length > 0 ? { starterItemPool: mergedStarterPool } : {}),
    ...(mergedActions.length > 0 ? { customActions: mergedActions } : {}),
    ...(mergedInhabitants.length > 0 ? { inhabitants: mergedInhabitants } : {}),
    ...(mergedOccupations.length > 0 ? { occupations: mergedOccupations } : {}),
    ...(mergedStatProfiles.length > 0 ? { statProfiles: mergedStatProfiles } : {}),
    ...(mergedGoals.length > 0 ? { goals: mergedGoals } : {}),
    ...(mergedJobs.length > 0 ? { jobs: mergedJobs } : {}),
    ...(mergedBills.length > 0 ? { recurringBills: mergedBills } : {}),
    ...(mergedFacilities.length > 0 ? { facilities: mergedFacilities } : {}),
    ...(mergedSkills.length > 0 ? { skills: mergedSkills } : {}),
    meters: mergedMeters,
    weathers: mergedWeathers,
    customItems: mergedItems,
    customRecipes: mergedRecipes,
    rules: mergedRules,
  });
}

