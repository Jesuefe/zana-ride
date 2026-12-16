import { DEFAULT_CAMPAIGN_CONFIG, Cust, eligibleFor, inQuietHours, isControl, lift, mergeCampaignConfig, rates, renderMessage } from './campaign.rules';

const now = new Date('2026-12-16T10:00:00Z');
const cust = (o: Partial<Cust> = {}): Cust => ({ marketingConsent: true, segment: 'ACTIVE', signedUpAt: new Date(+now - 3 * 86400_000), orders: 0, recencyDays: null, usualGapDays: null, flags: { bad: false, lowCsat: false }, ...o });

describe('eligibility', () => {
  it('never messages someone who has not opted in', () => { expect(eligibleFor('WELCOME', cust({ marketingConsent: false }), null, now)).toBe(false); expect(eligibleFor('RECOVERY', cust({ marketingConsent: false, flags: { bad: true, lowCsat: false } }), null, now)).toBe(false); });
  it('welcome: signed up 1-7 days ago, no order', () => { expect(eligibleFor('WELCOME', cust(), null, now)).toBe(true); expect(eligibleFor('WELCOME', cust({ orders: 1, recencyDays: 1 }), null, now)).toBe(false); expect(eligibleFor('WELCOME', cust({ signedUpAt: new Date(+now - 3600_000) }), null, now)).toBe(false); });
  it('second order: exactly one order, 1-10 days ago', () => { expect(eligibleFor('SECOND_ORDER', cust({ orders: 1, recencyDays: 4 }), null, now)).toBe(true); expect(eligibleFor('SECOND_ORDER', cust({ orders: 2, recencyDays: 4 }), null, now)).toBe(false); });
  it('habit: on the day their usual gap is reached', () => { const c = cust({ orders: 6, usualGapDays: 7, recencyDays: 7 }); expect(eligibleFor('HABIT', c, null, now)).toBe(true); expect(eligibleFor('HABIT', { ...c, recencyDays: 3 }, null, now)).toBe(false); expect(eligibleFor('HABIT', { ...c, recencyDays: 12 }, null, now)).toBe(false); });
  it('win-back bands do not overlap', () => {
    for (const rec of [14, 29, 30, 59, 60, 89]) { const hits = ['WINBACK_14', 'WINBACK_30', 'WINBACK_60'].filter(t => eligibleFor(t, cust({ orders: 3, recencyDays: rec }), null, now)); expect(hits.length).toBe(1); }
    expect(eligibleFor('WINBACK_60', cust({ orders: 3, recencyDays: 95 }), null, now)).toBe(false);
  });
  it('recovery needs a bad experience; segment needs a match', () => { expect(eligibleFor('RECOVERY', cust({ flags: { bad: true, lowCsat: false } }), null, now)).toBe(true); expect(eligibleFor('RECOVERY', cust(), null, now)).toBe(false); expect(eligibleFor('SEGMENT', cust({ segment: 'SLIPPING' }), 'SLIPPING', now)).toBe(true); expect(eligibleFor('SEGMENT', cust(), null, now)).toBe(false); });
});

describe('guardrails', () => {
  it('quiet hours wrap midnight in Kigali time', () => {
    const q = DEFAULT_CAMPAIGN_CONFIG;
    expect(inQuietHours(new Date('2026-12-16T20:00:00Z'), q)).toBe(true); // 22:00 Kigali
    expect(inQuietHours(new Date('2026-12-16T03:00:00Z'), q)).toBe(true); // 05:00
    expect(inQuietHours(new Date('2026-12-16T10:00:00Z'), q)).toBe(false); // 12:00
    expect(inQuietHours(new Date('2026-12-16T05:00:00Z'), q)).toBe(false); // 07:00 edge
  });
  it('control group is stable and about the right size', () => {
    expect(isControl('u1', 'c1', 10)).toBe(isControl('u1', 'c1', 10));
    let n = 0; for (let i = 0; i < 2000; i++) if (isControl(`user${i}`, 'camp', 10)) n++;
    expect(n).toBeGreaterThan(120); expect(n).toBeLessThan(280);
    expect(isControl('u', 'c', 0)).toBe(false);
  });
  it('config is bounded', () => { expect(mergeCampaignConfig({ weeklyCap: 99, quietStartHour: 30, allowSms: true })).toEqual({ ...DEFAULT_CAMPAIGN_CONFIG, allowSms: true }); });
});

describe('messages and lift', () => {
  it('fills the name and code', () => { expect(renderMessage('Hi {name}, use {code}.', { name: 'Aline Uwase', code: 'BACK10' })).toBe('Hi Aline, use BACK10.'); expect(renderMessage('Hi {name}', {})).toBe('Hi there'); });
  it('lift compares messaged and held-back groups, and needs a real control group', () => {
    expect(lift(rates(100, 30), rates(20, 4))).toBe(10);
    expect(lift(rates(100, 30), rates(3, 1))).toBeNull();
  });
});
