import { ApplyCheck, DEFAULT_REFERRAL_CONFIG as cfg, canReward, checkApply, makeCode, mergeReferralConfig, normalizeCode } from './referral.rules';

const now = new Date('2026-12-16T10:00:00Z');
const base: ApplyCheck = { referrerId: 'a', refereeId: 'b', refereeSignedUpAt: new Date(+now - 2 * 86400_000), refereeHasActivity: false, alreadyReferred: false, sharedContact: false, recentAppliedToReferrer: 0, now };

describe('applying a code', () => {
  it('accepts a new customer with a real code', () => { expect(checkApply(base, cfg).result).toBe('OK'); });
  it.each([
    ['unknown code', { referrerId: null }], ['own code', { referrerId: 'b' }], ['already referred', { alreadyReferred: true }],
    ['already ordered', { refereeHasActivity: true }], ['signed up too long ago', { refereeSignedUpAt: new Date(+now - 30 * 86400_000) }],
  ])('rejects %s', (_n, o) => { expect(checkApply({ ...base, ...(o as any) }, cfg).result).toBe('REJECT'); });
  it('holds shared contacts and bursts for a person to review', () => {
    expect(checkApply({ ...base, sharedContact: true }, cfg).result).toBe('HOLD');
    expect(checkApply({ ...base, recentAppliedToReferrer: 3 }, cfg).result).toBe('HOLD');
  });
});
describe('rewards and budget', () => {
  it('stops at the per-referrer limit and the monthly budget', () => {
    expect(canReward({ referrerRewardsThisMonth: 10, pointsIssuedThisMonth: 0 }, cfg).ok).toBe(false);
    expect(canReward({ referrerRewardsThisMonth: 0, pointsIssuedThisMonth: 19990 }, cfg).ok).toBe(false);
    expect(canReward({ referrerRewardsThisMonth: 2, pointsIssuedThisMonth: 100 }, cfg).ok).toBe(true);
  });
  it('codes look like ZANA-XXXXXX with no confusing characters, and are cleaned up on entry', () => {
    expect(makeCode(() => 0.5)).toMatch(/^ZANA-[A-HJ-NP-Z2-9]{6}$/); expect(normalizeCode(' zana -ab12cd ')).toBe('ZANA-AB12CD');
  });
  it('config is bounded', () => { expect(mergeReferralConfig({ rewardPoints: 9999, applyWithinDays: 7 })).toEqual({ ...cfg, applyWithinDays: 7 }); });
});
