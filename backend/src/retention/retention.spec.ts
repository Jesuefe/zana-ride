import { COHORT_WEEKS, DAY, Ev, churnRisk, cohortTable, profileOf, segmentOf } from './retention.rules';

const now = new Date('2026-12-16T10:00:00Z');
const ago = (d: number) => new Date(+now - d * DAY);
const ev = (...days: number[]): Ev[] => days.map(d => ({ at: ago(d), product: 'RIDE' as const }));
const weekOf = (d: Date) => d.toISOString().slice(0, 10); // test stand-in

describe('profile and segment', () => {
  it('prospect: signed up, never used', () => { expect(segmentOf(profileOf([], now), ago(20), now)).toBe('PROSPECT'); });
  it('new: first order within 30 days', () => { expect(segmentOf(profileOf(ev(5), now), ago(10), now)).toBe('NEW'); });
  it('active: regular, not overdue', () => { expect(segmentOf(profileOf(ev(3, 20, 45, 70), now), ago(200), now)).toBe('ACTIVE'); });
  it('loyal: six or more in 90 days', () => { expect(segmentOf(profileOf(ev(2, 10, 20, 30, 40, 55, 80), now), ago(300), now)).toBe('LOYAL'); });
  it('slipping: quiet longer than 30 days and 1.5x the usual gap', () => { expect(segmentOf(profileOf(ev(40, 47, 54, 61), now), ago(300), now)).toBe('SLIPPING'); });
  it('a weekly customer is slipping at 31 days, not before', () => { expect(segmentOf(profileOf(ev(29, 36, 43), now), ago(300), now)).toBe('ACTIVE'); expect(segmentOf(profileOf(ev(31, 38, 45), now), ago(300), now)).toBe('SLIPPING'); });
  it('lost after 90 days', () => { expect(segmentOf(profileOf(ev(100, 130), now), ago(300), now)).toBe('LOST'); });
  it('usual gap is the median, ignoring same-day repeats', () => { const p = profileOf([...ev(10, 10), ...ev(17, 24)], now); expect(p.usualGapDays).toBe(7); });
});

describe('churn risk', () => {
  const none = { badExperience14d: false, lowCsat30d: false };
  it('is low for someone on their usual rhythm', () => { const p = profileOf(ev(3, 10, 17, 24), now); expect(churnRisk(p, segmentOf(p, ago(100), now), none).level).toBe('NONE'); });
  it('rises when overdue, and again after a bad experience', () => {
    const p = profileOf(ev(25, 32, 39, 46), now); const seg = segmentOf(p, ago(100), now);
    const a = churnRisk(p, seg, none), b = churnRisk(p, seg, { badExperience14d: true, lowCsat30d: true });
    expect(b.score).toBeGreaterThan(a.score); expect(b.level).toBe('HIGH'); expect(b.reasons.length).toBeGreaterThan(1);
  });
  it('lost is high, prospect is none', () => {
    expect(churnRisk(profileOf(ev(120), now), 'LOST', none).level).toBe('HIGH');
    expect(churnRisk(profileOf([], now), 'PROSPECT', none).level).toBe('NONE');
  });
});

describe('cohorts', () => {
  it('reports a week only once it has fully passed, and counts who came back', () => {
    const users = [{ id: 'a', createdAt: ago(60) }, { id: 'b', createdAt: ago(60) }];
    const by = new Map<string, Ev[]>([['a', [{ at: new Date(+ago(60) + 8 * DAY), product: 'RIDE' }]], ['b', []]]);
    const t = cohortTable(users, by, weekOf, now);
    expect(t[0].size).toBe(2); expect((t[0] as any).w1).toBe(50); expect((t[0] as any).w2).toBe(0);
    const fresh = cohortTable([{ id: 'c', createdAt: ago(3) }], new Map(), weekOf, now);
    for (const w of COHORT_WEEKS) expect((fresh[0] as any)[`w${w}`]).toBeNull();
  });
});
