// Pure rules for staff performance: points, Kigali calendar ranges, who wins the week.
export type PointRules = {
  resolved: number; firstReplyOnTime: number; resolveOnTime: number;
  rating5: number; rating4: number; rating3: number; rating2: number; rating1: number; reopened: number;
};
export const DEFAULT_POINTS: PointRules = { resolved: 10, firstReplyOnTime: 3, resolveOnTime: 5, rating5: 10, rating4: 5, rating3: 0, rating2: -5, rating1: -10, reopened: -5 };
export const CSR_MIN_RESOLVED = 5;
export const CSR_MIN_RATINGS = 3;
export const INACTIVE_AFTER_SEC = 5 * 60; // the app stops reporting activity after this much silence
export const SESSION_GAP_SEC = 35 * 60; // a longer silence ends the session

export function mergePoints(over: unknown): PointRules {
  const out: any = { ...DEFAULT_POINTS };
  if (over && typeof over === 'object') for (const k of Object.keys(DEFAULT_POINTS)) { const v = Number((over as any)[k]); if (Number.isFinite(v) && Math.abs(v) <= 100) out[k] = Math.round(v); }
  return out;
}
export const ratingPoints = (r: PointRules, score: number) => ({ 5: r.rating5, 4: r.rating4, 3: r.rating3, 2: r.rating2, 1: r.rating1 } as Record<number, number>)[score] ?? 0;

// Kigali is UTC+2 all year, so calendar days are a fixed offset from UTC.
const OFFSET_MS = 2 * 3600_000;
const pad = (n: number) => String(n).padStart(2, '0');
export function kigaliDay(d: Date): string { const k = new Date(d.getTime() + OFFSET_MS); return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}`; }
const dayStart = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) - OFFSET_MS); };
export function weekStartOf(d: Date): string { const k = new Date(d.getTime() + OFFSET_MS); const dow = (k.getUTCDay() + 6) % 7; k.setUTCDate(k.getUTCDate() - dow); return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}`; }
export function rangeOf(period: string, anchor?: string, now = new Date()): { from: Date; to: Date; label: string; start: string } {
  const a = /^\d{4}-\d{2}-\d{2}$/.test(String(anchor)) ? String(anchor) : kigaliDay(now);
  const day = dayStart(a);
  if (period === 'day') return { from: day, to: new Date(day.getTime() + 86400_000), label: a, start: a };
  if (period === 'month') { const [y, m] = a.split('-').map(Number); const from = new Date(Date.UTC(y, m - 1, 1) - OFFSET_MS); const to = new Date(Date.UTC(y, m, 1) - OFFSET_MS); return { from, to, label: `${y}-${pad(m)}`, start: `${y}-${pad(m)}-01` }; }
  const ws = weekStartOf(day); const from = dayStart(ws);
  return { from, to: new Date(from.getTime() + 7 * 86400_000), label: `Week of ${ws}`, start: ws };
}
export const previousWeekStart = (now = new Date()) => weekStartOf(new Date(dayStart(weekStartOf(now)).getTime() - 3600_000));

export type Row = { userId: string; points: number; resolved: number; ratings: number; avgRating: number | null; avgFirstReplySeconds: number | null };
export function pickCsr(rows: Row[]): Row | null {
  const eligible = rows.filter(r => r.resolved >= CSR_MIN_RESOLVED && r.ratings >= CSR_MIN_RATINGS);
  eligible.sort((a, b) => b.points - a.points || (b.avgRating ?? 0) - (a.avgRating ?? 0) || (a.avgFirstReplySeconds ?? 1e12) - (b.avgFirstReplySeconds ?? 1e12));
  return eligible[0] ?? null;
}
