import { DEFAULT_GATES, balancedScore, emptyExtra, evaluateGates, kpisFor, mergeGates, repeatedFixes } from './scorecard.rules';

const row = (o: any = {}) => ({ resolved: 0, reopened: 0, ratings: 0, avgRating: null, firstReplyOnTimePct: null, resolveOnTimePct: null, ...o });
const t = (h: number) => new Date(Date.UTC(2026, 11, 1, h));

describe('quality gates', () => {
  it('ignores a low rating when there are too few ratings', () => {
    expect(evaluateGates(DEFAULT_GATES, row({ ratings: 2, avgRating: 2 }), emptyExtra()).eligible).toBe(true);
  });
  it('fails a low average rating', () => {
    const g = evaluateGates(DEFAULT_GATES, row({ ratings: 6, avgRating: 3.4 }), emptyExtra());
    expect(g.eligible).toBe(false); expect(g.failed[0]).toMatch(/rating/i);
  });
  it('fails too many reopened chats, and low QA', () => {
    const x = { ...emptyExtra(), qaN: 4, qaPct: 60 };
    const g = evaluateGates(DEFAULT_GATES, row({ resolved: 10, reopened: 3 }), x);
    expect(g.failed.length).toBe(2);
  });
  it('fails reversed driver approvals only with enough cases', () => {
    const few = { ...emptyExtra(), drvApproved: 3, drvReversalPct: 33 };
    expect(evaluateGates(DEFAULT_GATES, row(), few).eligible).toBe(true);
    const many = { ...emptyExtra(), drvApproved: 10, drvReversalPct: 20 };
    expect(evaluateGates(DEFAULT_GATES, row(), many).eligible).toBe(false);
  });
  it('merges and bounds the gate settings', () => {
    expect(mergeGates({ minRating: 4.26, maxReopenPct: 500, minQaPct: 'x' })).toEqual({ ...DEFAULT_GATES, minRating: 4.3 });
  });
});

describe('balanced score', () => {
  it('is null with nothing to measure', () => { expect(balancedScore(row(), emptyExtra())).toBeNull(); });
  it('averages the parts that exist', () => {
    const x = { ...emptyExtra(), qaPct: 80, fcrPct: 90 };
    expect(balancedScore(row({ avgRating: 5, firstReplyOnTimePct: 100 }), x)).toBe(93);
  });
  it('punishes reversals for driver operations', () => {
    const good = balancedScore(row(), { ...emptyExtra(), drvReversalPct: 0, drvActivationPct: 80 });
    const bad = balancedScore(row(), { ...emptyExtra(), drvReversalPct: 20, drvActivationPct: 80 });
    expect(good!).toBeGreaterThan(bad!);
  });
});

describe('KPI lists', () => {
  it('shows a staff type its own KPIs even at zero, and others only when they have a value', () => {
    const keys = kpisFor('DRIVER_OPERATIONS', emptyExtra(), row()).map(k => k.key);
    expect(keys).toContain('drvTurn'); expect(keys).not.toContain('merTurn');
    const other = kpisFor('OPERATIONS', { ...emptyExtra(), finActions: 3 }, row()).map(k => k.key);
    expect(other).toContain('finActions');
  });
});

describe('repeated fixes', () => {
  it('counts a fix as repeated when the same entity is fixed again inside 24 hours', () => {
    const m = repeatedFixes([
      { actorId: 'a', entityId: 'o1', createdAt: t(1) }, { actorId: 'b', entityId: 'o1', createdAt: t(5) },
      { actorId: 'a', entityId: 'o2', createdAt: t(2) }, { actorId: 'a', entityId: 'o3', createdAt: t(3) }, { actorId: 'a', entityId: 'o3', createdAt: new Date(t(3).getTime() + 30 * 3600_000) },
    ]);
    expect(m.get('a')).toEqual({ fixes: 4, repeated: 1 });
    expect(m.get('b')).toEqual({ fixes: 1, repeated: 0 });
  });
});
