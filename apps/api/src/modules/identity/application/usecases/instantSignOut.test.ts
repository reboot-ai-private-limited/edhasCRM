import { describe, expect, it } from 'vitest';
import { isTokenRevoked, revokeAccessTokens, revokeDeviceAccess } from '@/shared/http/accessRevocations.js';

describe('a signed-out phone is refused at once (2026-12-08)', () => {
  const iat = Math.floor(Date.now() / 1000) - 5;

  it('refuses that device only, and a sign-in made afterwards works', () => {
    revokeDeviceAccess('u-one', 'phone-a');
    expect(isTokenRevoked({ sub: 'u-one', iat, did: 'phone-a' })).toBe(true);
    expect(isTokenRevoked({ sub: 'u-one', iat, did: 'phone-b' })).toBe(false);
    expect(isTokenRevoked({ sub: 'u-one', iat: iat + 60, did: 'phone-a' })).toBe(false);
  });

  it('ending all sessions refuses every device, old tokens without a device too', () => {
    revokeAccessTokens('u-all');
    expect(isTokenRevoked({ sub: 'u-all', iat, did: 'phone-a' })).toBe(true);
    expect(isTokenRevoked({ sub: 'u-all', iat })).toBe(true);
  });
});
