const ADJECTIVES = [
  'ashen',
  'amber',
  'cobalt',
  'crimson',
  'hollow',
  'iron',
  'jade',
  'neon',
  'obsidian',
  'velvet',
];

const NOUNS = [
  'citadel',
  'compass',
  'dagger',
  'drifter',
  'ember',
  'harbor',
  'lantern',
  'relic',
  'signal',
  'tavern',
];

export function generateRoomId(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const code = Math.random().toString(36).slice(2, 6);
  return `${adj}-${noun}-${code}`;
}

export function generatePassphrase(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 10; i += 1) {
    if (i === 5) out += '-';
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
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
