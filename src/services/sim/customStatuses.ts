import type {
  ActiveStatusEffect,
  CharacterProfile,
  CustomStatusCategory,
  CustomStatusDef,
  WorldSchema,
} from '../../types/rpg';
import { ensureBodyState, syncBodySummary } from './body';
import { sanitizeUiIconSpec } from './svgSanitize';
import { adjustCharacterMeter, ensureCharacterMeters, slugifyMeterId } from './worldSchema';

const VALID_CATEGORIES = new Set<CustomStatusCategory>([
  'buff',
  'debuff',
  'ailment',
  'mental',
  'social',
]);

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export function sanitizeCustomStatusDef(raw: unknown): CustomStatusDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 40) : '';
  if (name.length < 2) return null;
  const id = slugifyMeterId(typeof r.id === 'string' && r.id.trim() ? r.id : name);
  if (!id) return null;
  const rawCat = String(r.category ?? 'debuff').toLowerCase().trim() as CustomStatusCategory;
  const category: CustomStatusCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'debuff';

  const meterDeltasPerHour: Record<string, number> = {};
  if (r.meterDeltasPerHour && typeof r.meterDeltasPerHour === 'object') {
    for (const [k, v] of Object.entries(r.meterDeltasPerHour as Record<string, unknown>)) {
      const mId = slugifyMeterId(k);
      if (mId && Number.isFinite(Number(v)) && Number(v) !== 0) {
        meterDeltasPerHour[mId] = clamp(Number(v), -25, 25);
      }
    }
  }

  const curesWithTags = Array.isArray(r.curesWithTags)
    ? r.curesWithTags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().toLowerCase().slice(0, 28))
        .slice(0, 6)
    : undefined;

  return {
    id,
    name,
    category,
    ...(sanitizeUiIconSpec(r.icon) ? { icon: sanitizeUiIconSpec(r.icon)! } : {}),
    ...(typeof r.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(r.color.trim())
      ? { color: r.color.trim() }
      : {}),
    ...(Number.isFinite(Number(r.durationMinutes)) && Number(r.durationMinutes) > 0
      ? { durationMinutes: clamp(Math.round(Number(r.durationMinutes)), 5, 10080) }
      : {}),
    ...(Number.isFinite(Number(r.skillCheckDelta)) && Number(r.skillCheckDelta) !== 0
      ? { skillCheckDelta: clamp(Math.round(Number(r.skillCheckDelta)), -25, 25) }
      : {}),
    ...(Number.isFinite(Number(r.staminaCapMult))
      ? { staminaCapMult: clamp(Number(r.staminaCapMult), 0.35, 1.25) }
      : {}),
    ...(Number.isFinite(Number(r.hpDeltaPerHour)) && Number(r.hpDeltaPerHour) !== 0
      ? { hpDeltaPerHour: clamp(Number(r.hpDeltaPerHour), -12, 12) }
      : {}),
    ...(Object.keys(meterDeltasPerHour).length > 0 ? { meterDeltasPerHour } : {}),
    ...(curesWithTags && curesWithTags.length > 0 ? { curesWithTags } : {}),
    ...(typeof r.narrativeCue === 'string' && r.narrativeCue.trim()
      ? { narrativeCue: r.narrativeCue.trim().slice(0, 140) }
      : {}),
  };
}

export function applyCustomStatusToActor(params: {
  actor: CharacterProfile;
  schema?: WorldSchema;
  statusId: string;
  currentMinute: number;
  durationMinutes?: number;
  source?: string;
}): { actor: CharacterProfile; applied: ActiveStatusEffect | null } {
  const def = (params.schema?.customStatuses ?? []).find(
    (s) => s.id.toLowerCase() === params.statusId.toLowerCase()
  );
  if (!def) return { actor: params.actor, applied: null };

  const dur = params.durationMinutes ?? def.durationMinutes;
  const nextEntry: ActiveStatusEffect = {
    statusId: def.id,
    name: def.name,
    category: def.category,
    ...(def.color ? { color: def.color } : {}),
    ...(def.icon ? { icon: def.icon } : {}),
    ...(dur && dur > 0 ? { remainingMinutes: dur } : {}),
    appliedAtMinute: params.currentMinute,
    ...(params.source ? { source: params.source } : {}),
  };

  const existing = (params.actor.activeStatuses ?? []).filter((s) => s.statusId !== def.id);
  return {
    actor: {
      ...params.actor,
      activeStatuses: [...existing, nextEntry],
    },
    applied: nextEntry,
  };
}

export function clearCustomStatusFromActor(params: {
  actor: CharacterProfile;
  statusId?: string;
  cureTags?: string[];
  schema?: WorldSchema;
}): { actor: CharacterProfile; clearedNames: string[] } {
  const active = params.actor.activeStatuses ?? [];
  if (active.length === 0) return { actor: params.actor, clearedNames: [] };

  const tagSet = new Set((params.cureTags ?? []).map((t) => t.toLowerCase()));
  const defsById = new Map((params.schema?.customStatuses ?? []).map((d) => [d.id, d]));
  const clearedNames: string[] = [];

  const remaining = active.filter((st) => {
    if (params.statusId && st.statusId.toLowerCase() === params.statusId.toLowerCase()) {
      clearedNames.push(st.name);
      return false;
    }
    if (tagSet.size > 0) {
      const def = defsById.get(st.statusId);
      if (def?.curesWithTags?.some((ct) => tagSet.has(ct.toLowerCase()))) {
        clearedNames.push(st.name);
        return false;
      }
    }
    return true;
  });

  if (clearedNames.length === 0) return { actor: params.actor, clearedNames: [] };
  return {
    actor: { ...params.actor, activeStatuses: remaining },
    clearedNames,
  };
}

export function tickCustomStatusesOverMinutes(params: {
  actor: CharacterProfile;
  schema?: WorldSchema;
  minutes: number;
}): { actor: CharacterProfile; expiredNames: string[] } {
  const active = params.actor.activeStatuses ?? [];
  if (active.length === 0 || params.minutes <= 0) {
    return { actor: params.actor, expiredNames: [] };
  }

  const hours = params.minutes / 60;
  const defsById = new Map((params.schema?.customStatuses ?? []).map((d) => [d.id, d]));
  const expiredNames: string[] = [];
  let hpDelta = 0;
  let nextMeters = params.actor.customMeters
    ? ensureCharacterMeters(params.actor.customMeters, params.schema)
    : undefined;

  const remaining: ActiveStatusEffect[] = [];
  for (const st of active) {
    const def = defsById.get(st.statusId);
    if (def?.hpDeltaPerHour) {
      hpDelta += def.hpDeltaPerHour * hours;
    }
    if (def?.meterDeltasPerHour && params.schema) {
      nextMeters = nextMeters ?? ensureCharacterMeters(params.actor.customMeters, params.schema);
      for (const [mId, perHr] of Object.entries(def.meterDeltasPerHour)) {
        nextMeters = adjustCharacterMeter({
          meters: nextMeters,
          schema: params.schema,
          meterId: mId,
          delta: perHr * hours,
        }).meters;
      }
    }
    if (st.remainingMinutes !== undefined) {
      const left = st.remainingMinutes - params.minutes;
      if (left <= 0) {
        expiredNames.push(st.name);
        continue;
      }
      remaining.push({ ...st, remainingMinutes: Math.round(left) });
    } else {
      remaining.push(st);
    }
  }

  let nextActor: CharacterProfile = {
    ...params.actor,
    activeStatuses: remaining,
    ...(nextMeters ? { customMeters: nextMeters } : {}),
  };

  if (Math.abs(hpDelta) >= 0.05) {
    const body = ensureBodyState(nextActor.body);
    const nextSys = Math.max(0, Math.min(100, (body.systemicDamage ?? 0) - hpDelta));
    const synced = syncBodySummary({ ...body, systemicDamage: nextSys });
    nextActor = {
      ...nextActor,
      body: synced,
      hp: Math.round(synced.overallHealth),
    };
  }

  return { actor: nextActor, expiredNames };
}

export function getCustomStatusSkillModifiers(
  actor: CharacterProfile,
  schema?: WorldSchema
): Array<{ label: string; delta: number }> {
  const active = actor.activeStatuses ?? [];
  if (active.length === 0 || !schema?.customStatuses?.length) return [];
  const defsById = new Map(schema.customStatuses.map((d) => [d.id, d]));
  const mods: Array<{ label: string; delta: number }> = [];
  for (const st of active) {
    const def = defsById.get(st.statusId);
    if (def?.skillCheckDelta) {
      mods.push({ label: st.name, delta: def.skillCheckDelta });
    }
  }
  return mods;
}
