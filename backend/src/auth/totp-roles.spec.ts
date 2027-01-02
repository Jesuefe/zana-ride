import { TOTP_ROLES, totpSessionValid } from './totp-roles';

describe('authenticator requirement', () => {
  const enabledAt = new Date('2027-01-01T10:00:00Z');
  const user = { adminTotpEnabled: true, adminTotpEnabledAt: enabledAt };
  it('covers admins and staff only', () => {
    expect(TOTP_ROLES).toEqual(['ADMIN', 'STAFF']);
    expect(TOTP_ROLES.includes('CUSTOMER')).toBe(false);
    expect(TOTP_ROLES.includes('DRIVER')).toBe(false);
  });
  it('accepts a session verified after enabling', () => { expect(totpSessionValid({ adminTotpVerifiedAt: enabledAt.getTime() + 1 }, user)).toBe(true); });
  it('rejects a session with no second step', () => { expect(totpSessionValid({}, user)).toBe(false); });
  it('rejects a session from before the authenticator was reset and re-enabled', () => { expect(totpSessionValid({ adminTotpVerifiedAt: enabledAt.getTime() - 1 }, user)).toBe(false); });
  it('rejects when the authenticator is not set up at all (reset clears it)', () => { expect(totpSessionValid({ adminTotpVerifiedAt: Date.now() }, { adminTotpEnabled: false, adminTotpEnabledAt: null })).toBe(false); });
  it('rejects a non-numeric value', () => { expect(totpSessionValid({ adminTotpVerifiedAt: '9999999999999' }, user)).toBe(false); });
});
