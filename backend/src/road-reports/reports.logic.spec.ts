import { assess, distanceM, expiryFor, extendedExpiry, inRwanda, KINDS } from './reports.logic';

describe('road report rules', () => {
  it('has no police or enforcement category and every kind has an expiry', () => {
    expect(Object.keys(KINDS).some((k) => /POLICE|CHECKPOINT/.test(k))).toBe(false);
    for (const k of Object.values(KINDS)) expect(k.ttlMin).toBeGreaterThan(0);
  });
  it('needs two independent confirmations to count as confirmed', () => {
    expect(assess(0, 0, 0).verification).toBe('UNVERIFIED');
    expect(assess(1, 0, 0).verification).toBe('UNVERIFIED');
    expect(assess(2, 0, 0).verification).toBe('CONFIRMED');
    expect(assess(2, 2, 0).verification).toBe('UNVERIFIED');
  });
  it('hides a report that others say is gone or wrong', () => {
    expect(assess(0, 2, 0).hide).toBe(true);
    expect(assess(2, 2, 0).hide).toBe(false);
    expect(assess(0, 0, 3).hide).toBe(true);
    expect(assess(1, 0, 1).hide).toBe(false);
  });
  it('raises confidence with confirmations and lowers it with doubts', () => {
    expect(assess(3, 0, 0).confidence).toBe(1);
    expect(assess(0, 0, 0).confidence).toBeCloseTo(0.25);
    expect(assess(0, 1, 0).confidence).toBe(0);
  });
  it('expires by kind and extends on confirmation', () => {
    const now = 1_000_000;
    expect(expiryFor('SLOW', now).getTime()).toBe(now + 30 * 60_000);
    expect(expiryFor('POTHOLE', now).getTime()).toBeGreaterThan(expiryFor('JAM', now).getTime());
    const soon = new Date(now + 5 * 60_000);
    expect(extendedExpiry('SLOW', soon, now).getTime()).toBe(now + 15 * 60_000);
  });
  it('measures distance and checks Rwanda bounds', () => {
    expect(distanceM(-1.95, 30.06, -1.95, 30.0609)).toBeGreaterThan(90);
    expect(distanceM(-1.95, 30.06, -1.95, 30.0609)).toBeLessThan(110);
    expect(inRwanda(-1.95, 30.06)).toBe(true);
    expect(inRwanda(6.5, 3.4)).toBe(false);
  });
});
