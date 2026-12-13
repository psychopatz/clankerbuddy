import { describe, expect, it } from 'vitest';
import { buildInviteUrl, parseInviteFromHash, parseInviteInput } from './invite';

describe('invite utils', () => {
  it('builds and parses invite hash with and without passphrase', () => {
    const linkOnly = buildInviteUrl('ashen-lantern-4k9p', 'secret-123', false);
    expect(linkOnly).toBe('#room=ashen-lantern-4k9p');
    expect(parseInviteFromHash(linkOnly)).toEqual({
      roomId: 'ashen-lantern-4k9p',
      passphrase: '',
    });

    const withPass = buildInviteUrl('ashen-lantern-4k9p', 'secret-123', true);
    expect(withPass).toBe('#room=ashen-lantern-4k9p&pass=secret-123');
    expect(parseInviteFromHash(withPass)).toEqual({
      roomId: 'ashen-lantern-4k9p',
      passphrase: 'secret-123',
    });
  });

  it('extracts room and passphrase from a pasted full URL or bare room code', () => {
    expect(parseInviteInput('iron-citadel-9a2f')).toEqual({
      roomId: 'iron-citadel-9a2f',
      passphrase: '',
    });

    expect(parseInviteInput('http://localhost:5173/#room=iron-citadel-9a2f&pass=abc-99')).toEqual({
      roomId: 'iron-citadel-9a2f',
      passphrase: 'abc-99',
    });
  });
});
