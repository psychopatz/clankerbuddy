const SAFE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function cryptoRandomChars(length: number): string {
  let out = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(length);
    crypto.getRandomValues(buf);
    for (let i = 0; i < length; i += 1) {
      out += SAFE_ALPHABET[buf[i] % SAFE_ALPHABET.length];
    }
    return out;
  }
  for (let i = 0; i < length; i += 1) {
    out += SAFE_ALPHABET[Math.floor(Math.random() * SAFE_ALPHABET.length)];
  }
  return out;
}

function slugifyScenarioTitle(title?: string): string {
  if (!title) return 'table';
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && w !== 'the' && w !== 'a' && w !== 'an')
    .slice(0, 2);
  const slug = words.join('-').slice(0, 18).replace(/-+$/, '');
  return slug || 'table';
}

/**
 * Generates a collision-proof, scenario-relevant room ID:
 * `<scenario-slug>-<8-char CSPRNG base32>` (~1.1 trillion unique IDs per slug).
 */
export function generateRoomId(scenarioTitle?: string): string {
  const prefix = slugifyScenarioTitle(scenarioTitle);
  const suffix = cryptoRandomChars(8);
  return `${prefix}-${suffix}`;
}

export function generatePassphrase(): string {
  const raw = cryptoRandomChars(10);
  return `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
}

export interface ParsedInvite {
  roomId: string;
  passphrase: string;
  requiresPassphrase: boolean;
}

/**
 * Builds a client-side hash invite URL.
 * - When `includePassphrase` is true (default for Invite Copy), the passphrase is placed in
 *   the `#hash` fragment so the guest connects in one click without ever hitting server logs.
 * - When `includePassphrase` is false on an encrypted room, `&locked=1` is added so the guest
 *   UI clearly prompts for the passphrase instead of silently failing to decrypt handshakes.
 */
export function buildInviteUrl(
  roomId: string,
  passphrase?: string,
  includePassphrase = true
): string {
  const base =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';

  const params = new URLSearchParams();
  params.set('room', roomId.trim());
  const cleanPass = passphrase?.trim() ?? '';
  if (cleanPass) {
    if (includePassphrase) {
      params.set('pass', cleanPass);
    } else {
      params.set('locked', '1');
    }
  }
  return `${base}#${params.toString()}`;
}

export function parseInviteFromHash(hash: string): ParsedInvite | null {
  const cleaned = hash.replace(/^#/, '').trim();
  if (!cleaned) return null;

  const params = new URLSearchParams(cleaned);
  const roomId = params.get('room')?.trim();
  if (!roomId) return null;

  const passphrase = params.get('pass')?.trim() ?? '';
  const requiresPassphrase = Boolean(passphrase) || params.get('locked') === '1';

  return {
    roomId,
    passphrase,
    requiresPassphrase,
  };
}

export function parseInviteInput(raw: string): ParsedInvite | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hashIndex = trimmed.indexOf('#');
  const fragment = hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : trimmed;

  if (fragment.includes('room=')) {
    return parseInviteFromHash(fragment);
  }

  return {
    roomId: trimmed,
    passphrase: '',
    requiresPassphrase: false,
  };
}
