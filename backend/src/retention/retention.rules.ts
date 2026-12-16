// Pure rules for customer retention: segments, churn risk and weekly cohorts.
// An "event" is a completed ride, a delivered order or a delivered parcel.
export type Product = 'RIDE' | 'ORDER' | 'DELIVERY';
export type Ev = { at: Date; product: Product };
export type Segment = 'PROSPECT' | 'NEW' | 'ACTIVE' | 'LOYAL' | 'SLIPPING' | 'LOST';
export type Risk = 'NONE' | 'MEDIUM' | 'HIGH';

export const DAY = 86400_000;
export const SLIPPING_AFTER_DAYS = 30; // quiet longer than this (and than 1.5 x their usual gap) means slipping
export const LOST_AFTER_DAYS = 90;
export const NEW_WINDOW_DAYS = 30;
export const LOYAL_MIN_90D = 6;

export type Profile = {
  count: number; firstAt: Date | null; lastAt: Date | null; recencyDays: number | null; count90: number;
  usualGapDays: number | null; products: Product[];
};

const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function profileOf(events: Ev[], now = new Date()): Profile {
  const evs = [...events].sort((a, b) => +a.at - +b.at);
  if (!evs.length) return { count: 0, firstAt: null, lastAt: null, recencyDays: null, count90: 0, usualGapDays: null, products: [] };
  const gaps: number[] = [];
  for (let i = 1; i < evs.length; i++) { const g = (+evs[i].at - +evs[i - 1].at) / DAY; if (g >= 0.5) gaps.push(g); } // same-day repeats are not a "gap"
  const last = evs[evs.length - 1].at;
  return {
    count: evs.length, firstAt: evs[0].at, lastAt: last, recencyDays: Math.max(0, Math.floor((+now - +last) / DAY)),
    count90: evs.filter(e => +now - +e.at <= 90 * DAY).length, usualGapDays: median(gaps), products: [...new Set(evs.map(e => e.product))],
  };
}

export function segmentOf(p: Profile, signedUpAt: Date, now = new Date()): Segment {
  if (p.count === 0) return 'PROSPECT';
  const rec = p.recencyDays ?? 0;
  if (rec > LOST_AFTER_DAYS) return 'LOST';
  const expected = Math.max(SLIPPING_AFTER_DAYS, (p.usualGapDays ?? 0) * 1.5);
  if (rec > expected) return 'SLIPPING';
  if (p.count90 >= LOYAL_MIN_90D) return 'LOYAL';
  if (+now - +(p.firstAt ?? signedUpAt) <= NEW_WINDOW_DAYS * DAY) return 'NEW';
  return 'ACTIVE';
}

export type Signals = { badExperience14d: boolean; lowCsat30d: boolean };
// 0-100. Mostly "how overdue are they", plus a push when something went wrong recently.
export function churnRisk(p: Profile, seg: Segment, s: Signals): { score: number; level: Risk; reasons: string[] } {
  if (seg === 'PROSPECT' || seg === 'LOST') return { score: seg === 'LOST' ? 100 : 0, level: seg === 'LOST' ? 'HIGH' : 'NONE', reasons: seg === 'LOST' ? ['No activity for over 90 days'] : [] };
  const reasons: string[] = [];
  const expected = Math.max(7, p.usualGapDays ?? 21);
  const ratio = (p.recencyDays ?? 0) / expected;
  let score = Math.min(70, Math.round(ratio * 35));
  if (ratio >= 1.5) reasons.push(`Quiet for ${p.recencyDays} days; they usually order every ~${Math.round(expected)}`);
  if (s.badExperience14d) { score += 20; reasons.push('A cancelled or unfulfilled request in the last 14 days'); }
  if (s.lowCsat30d) { score += 20; reasons.push('A low support rating in the last 30 days'); }
  if (seg === 'NEW' && p.count === 1 && (p.recencyDays ?? 0) >= 14) { score += 15; reasons.push('Only one order so far'); }
  score = Math.min(100, score);
  return { score, level: score >= 70 ? 'HIGH' : score >= 40 ? 'MEDIUM' : 'NONE', reasons };
}

// Weekly signup cohorts: of the people who signed up in week 0, how many did something in week N after signup?
export const COHORT_WEEKS = [1, 2, 4, 8, 12];
export function cohortTable(users: { id: string; createdAt: Date }[], eventsBy: Map<string, Ev[]>, weekStartOf: (d: Date) => string, now = new Date(), product?: Product) {
  const byWeek = new Map<string, { id: string; createdAt: Date }[]>();
  for (const u of users) { const k = weekStartOf(u.createdAt); (byWeek.get(k) ?? byWeek.set(k, []).get(k)!).push(u); }
  return [...byWeek.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 12).map(([week, us]) => {
    const retained: Record<string, number | null> = {};
    for (const w of COHORT_WEEKS) {
      // Only report a week once that whole week has passed for the newest person in the cohort.
      const newest = Math.max(...us.map(u => +u.createdAt));
      if (+now < newest + (w + 1) * 7 * DAY) { retained[`w${w}`] = null; continue; }
      let n = 0;
      for (const u of us) {
        const from = +u.createdAt + w * 7 * DAY, to = from + 7 * DAY;
        if ((eventsBy.get(u.id) ?? []).some(e => (!product || e.product === product) && +e.at >= from && +e.at < to)) n++;
      }
      retained[`w${w}`] = Math.round((n / us.length) * 100);
    }
    return { week, size: us.length, ...retained };
  });
}
