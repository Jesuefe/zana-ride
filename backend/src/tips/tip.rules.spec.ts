import { validateTipAmount, withinTipWindow, tipFlagReason, displayName, TIP_WINDOW_MS } from './tip.rules';

describe('tip rules', () => {
  it('accepts whole amounts inside the limits', () => {
    expect(validateTipAmount(500)).toBe(500);
    expect(validateTipAmount(20000)).toBe(20000);
  });
  it('rejects too small, too large, and non-whole amounts', () => {
    expect(() => validateTipAmount(100)).toThrow('TIP_AMOUNT_TOO_SMALL');
    expect(() => validateTipAmount(20001)).toThrow('TIP_AMOUNT_TOO_LARGE');
    expect(() => validateTipAmount(500.5)).toThrow('TIP_AMOUNT_INVALID');
    expect(() => validateTipAmount('abc')).toThrow('TIP_AMOUNT_INVALID');
  });
  it('allows tipping only within 24 hours of completion', () => {
    const now = new Date('2026-12-29T12:00:00Z');
    expect(withinTipWindow(new Date(now.getTime() - 1000), now)).toBe(true);
    expect(withinTipWindow(new Date(now.getTime() - TIP_WINDOW_MS - 1), now)).toBe(false);
    expect(withinTipWindow(null, now)).toBe(false);
  });
  it('flags a tip bigger than the fare and repeated pairs', () => {
    expect(tipFlagReason({ amount: 3000, jobFare: 1500, samePairTipsThisWeek: 0 })).toBe('TIP_EXCEEDS_FARE');
    expect(tipFlagReason({ amount: 500, jobFare: 1500, samePairTipsThisWeek: 2 })).toBe('REPEAT_PAIR');
    expect(tipFlagReason({ amount: 500, jobFare: 1500, samePairTipsThisWeek: 0 })).toBeNull();
  });
  it('shows first name unless anonymous', () => {
    expect(displayName('Jane Doe', false)).toBe('Jane');
    expect(displayName('Jane', true)).toBe('A rider');
    expect(displayName(null, false)).toBe('A rider');
  });
});
