import { DEFAULT_TIERS as c, mergeTierConfig, progressOf, spendWithTier, tierOf } from './tier.rules';

describe('tiers', () => {
  it('moves up at 4 and 10 completed in 90 days', () => { expect([0, 3, 4, 9, 10, 30].map(n => tierOf(n, c))).toEqual(['MEMBER', 'MEMBER', 'SILVER', 'SILVER', 'GOLD', 'GOLD']); });
  it('tells a customer what is next', () => { expect(progressOf(2, c)).toMatchObject({ tier: 'MEMBER', next: 'SILVER', needed: 2, multiplier: 1 }); expect(progressOf(12, c)).toMatchObject({ tier: 'GOLD', next: null, priorityHelp: true, multiplier: 1.5 }); });
  it('config stays sensible', () => { const m = mergeTierConfig({ silverMin: 8, goldMin: 5, goldMultiplier: 1.1, silverMultiplier: 1.4 }); expect(m.goldMin).toBe(9); expect(m.goldMultiplier).toBe(1.4); expect(mergeTierConfig({ silverMultiplier: 9 }).silverMultiplier).toBe(1.25); });
  it('multiplies spend, carries the remainder, and counts only the extra points as bonus', () => {
    expect(spendWithTier(20000, 0, 10000, 1)).toEqual({ earned: 2, bonus: 0, carry: 0 });
    expect(spendWithTier(20000, 0, 10000, 1.5)).toEqual({ earned: 3, bonus: 1, carry: 0 });
    expect(spendWithTier(4000, 0, 10000, 1.5)).toEqual({ earned: 0, bonus: 0, carry: 6000 });
    expect(spendWithTier(4000, 6000, 10000, 1.5)).toEqual({ earned: 1, bonus: 0, carry: 2000 }); // 6000+6000=12000
  });
});
