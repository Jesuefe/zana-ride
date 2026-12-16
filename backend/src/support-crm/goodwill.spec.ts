import { DEFAULT_GOODWILL as c, checkGoodwill, maxFor, mergeGoodwill } from './goodwill.rules';

const base = { amount: 2000, reason: 'Driver arrived 40 minutes late', issuedThisMonthRwf: 0, customerCreditsThisMonth: 0 };
describe('goodwill credits', () => {
  it('agents cannot give credits, supervisors and managers can within limits', () => {
    expect(checkGoodwill({ ...base, role: 'AGENT' }, c).ok).toBe(false);
    expect(checkGoodwill({ ...base, role: 'SUPERVISOR' }, c).ok).toBe(true);
    expect(checkGoodwill({ ...base, role: 'SUPERVISOR', amount: 6000 }, c).ok).toBe(false);
    expect(checkGoodwill({ ...base, role: 'MANAGER', amount: 20000 }, c).ok).toBe(true);
    expect(maxFor('MANAGER', c)).toBe(20000);
  });
  it('needs a real reason and a whole positive amount', () => {
    expect(checkGoodwill({ ...base, role: 'MANAGER', reason: 'late' }, c).ok).toBe(false);
    expect(checkGoodwill({ ...base, role: 'MANAGER', amount: 0 }, c).ok).toBe(false);
    expect(checkGoodwill({ ...base, role: 'MANAGER', amount: 10.5 }, c).ok).toBe(false);
  });
  it('limits a customer per month, except for a manager, and respects the monthly budget', () => {
    expect(checkGoodwill({ ...base, role: 'SUPERVISOR', customerCreditsThisMonth: 2 }, c).ok).toBe(false);
    expect(checkGoodwill({ ...base, role: 'MANAGER', customerCreditsThisMonth: 2 }, c).ok).toBe(true);
    expect(checkGoodwill({ ...base, role: 'MANAGER', issuedThisMonthRwf: 199000 }, c).ok).toBe(false);
  });
  it('config is bounded', () => { expect(mergeGoodwill({ supervisorMax: -5, managerMax: 30000 })).toEqual({ ...c, managerMax: 30000 }); });
});
