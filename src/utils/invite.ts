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
}

export function buildInviteUrl(roomId: string, passphrase?: string, includePassphrase = false): string {
  const base =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';

  const params = new URLSearchParams();
  params.set('room', roomId.trim());
  if (includePassphrase && passphrase && passphrase.trim()) {
    params.set('pass', passphrase.trim());
  }
  return `${base}#${params.toString()}`;
}

export function parseInviteInput(raw: string): ParsedInvite | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hashIndex = trimmed.indexOf('#');
  const fragment = hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : trimmed;

  if (fragment.includes('room=')) {
    const params = new URLSearchParams(fragment.replace(/^#/, ''));
    const roomId = params.get('room')?.trim();
    if (!roomId) return null;
    return {
      roomId,
      passphrase: params.get('pass')?.trim() ?? '',
    };
  }

  return {
    roomId: trimmed,
    passphrase: '',
  };
}

export function parseInviteFromHash(hash: string): ParsedInvite | null {
  const cleaned = hash.replace(/^#/, '').trim();
  if (!cleaned) return null;

  const params = new URLSearchParams(cleaned);
  const roomId = params.get('room')?.trim();
  if (!roomId) return null;

  return {
    roomId,
    passphrase: params.get('pass')?.trim() ?? '',
  };
}
