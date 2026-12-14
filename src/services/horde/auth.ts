import type { HordeAccountStatus } from '../../types/rpg';

export const HORDE_API_BASE = 'https://aihorde.net/api/v2';
export const HORDE_CLIENT_AGENT = 'ClankersRealm:0.14.0:web';
export const HORDE_ANON_KEY = '0000000000';
export const HORDE_ANON_DISPLAY = '00000';

/**
 * Normalizes any blank, `00000`, or all-zero placeholder key into AI Horde's
 * canonical 10-zero anonymous API key (`0000000000`).
 */
export function normalizeHordeApiKey(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || /^0+$/.test(trimmed)) {
    return HORDE_ANON_KEY;
  }
  return trimmed;
}

export function isAnonymousHordeKey(raw: string | undefined | null): boolean {
  return normalizeHordeApiKey(raw) === HORDE_ANON_KEY;
}

export async function fetchHordeUserInfo(rawApiKey: string): Promise<HordeAccountStatus> {
  const apiKey = normalizeHordeApiKey(rawApiKey);
  const res = await fetch(`${HORDE_API_BASE}/find_user`, {
    headers: {
      'Client-Agent': HORDE_CLIENT_AGENT,
      apikey: apiKey,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    let detail = `AI Horde key check failed (${res.status})`;
    try {
      const json = (await res.json()) as { message?: string };
      if (json.message) detail = json.message;
    } catch {
      // keep status message
    }
    throw new Error(detail);
  }

  const data = (await res.json()) as {
    username?: string;
    id?: number;
    kudos?: number;
    trusted?: boolean;
  };

  const anonymous = apiKey === HORDE_ANON_KEY || data.id === 0;
  return {
    username: data.username || (anonymous ? 'Anonymous#0' : 'Registered User'),
    kudos: typeof data.kudos === 'number' && Number.isFinite(data.kudos) ? Math.round(data.kudos) : 0,
    anonymous,
    trusted: Boolean(data.trusted),
    checkedAt: Date.now(),
  };
}
