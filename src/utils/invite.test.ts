import { describe, expect, it } from 'vitest';
import { buildInviteUrl, parseInviteFromHash, parseInviteInput } from './invite';

describe('invite utils', () => {
  it('embeds passphrase by default and flags locked=1 when omitted', () => {
    const withPass = buildInviteUrl('ashen-lantern-4k9p', 'secret-123', true);
    expect(withPass).toBe('#room=ashen-lantern-4k9p&pass=secret-123');
    expect(parseInviteFromHash(withPass)).toEqual({
      roomId: 'ashen-lantern-4k9p',
      passphrase: 'secret-123',
      requiresPassphrase: true,
    });

    const lockedLink = buildInviteUrl('ashen-lantern-4k9p', 'secret-123', false);
    expect(lockedLink).toBe('#room=ashen-lantern-4k9p&locked=1');
    expect(parseInviteFromHash(lockedLink)).toEqual({
      roomId: 'ashen-lantern-4k9p',
      passphrase: '',
      requiresPassphrase: true,
    });

    const openLink = buildInviteUrl('ashen-lantern-4k9p', '', true);
    expect(openLink).toBe('#room=ashen-lantern-4k9p');
    expect(parseInviteFromHash(openLink)).toEqual({
      roomId: 'ashen-lantern-4k9p',
      passphrase: '',
      requiresPassphrase: false,
    });
  });

  it('extracts room, passphrase, and lock flag from full URLs or bare room codes', () => {
    expect(parseInviteInput('iron-citadel-9a2f')).toEqual({
      roomId: 'iron-citadel-9a2f',
      passphrase: '',
      requiresPassphrase: false,
    });

    expect(parseInviteInput('http://localhost:5173/#room=iron-citadel-9a2f&pass=abc-99')).toEqual({
      roomId: 'iron-citadel-9a2f',
      passphrase: 'abc-99',
      requiresPassphrase: true,
    });

    expect(parseInviteInput('http://localhost:5173/#room=iron-citadel-9a2f&locked=1')).toEqual({
      roomId: 'iron-citadel-9a2f',
      passphrase: '',
      requiresPassphrase: true,
    });
  });
});
