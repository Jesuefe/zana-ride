// Pure rules for tipping, kept free of I/O so they are easy to test.
export const TIP_MIN = 200;
export const TIP_MAX = 20000;
export const TIP_DAILY_LIMIT = 50000;
export const TIP_WINDOW_MS = 24 * 60 * 60 * 1000;
export const TIP_PRESETS = [500, 1000, 2000];

export function validateTipAmount(amount: unknown): number {
  const n = Number(amount);
  if (!Number.isInteger(n)) throw new Error('TIP_AMOUNT_INVALID');
  if (n < TIP_MIN) throw new Error('TIP_AMOUNT_TOO_SMALL');
  if (n > TIP_MAX) throw new Error('TIP_AMOUNT_TOO_LARGE');
  return n;
}

export function withinTipWindow(completedAt: Date | null | undefined, now = new Date()): boolean {
  if (!completedAt) return false;
  const age = now.getTime() - completedAt.getTime();
  return age >= 0 && age <= TIP_WINDOW_MS;
}

/** Why an admin should look at a tip, or null if it looks ordinary. */
export function tipFlagReason(opts: { amount: number; jobFare?: number | null; samePairTipsThisWeek: number }): string | null {
  const reasons: string[] = [];
  if (opts.jobFare && opts.jobFare > 0 && opts.amount > opts.jobFare) reasons.push('TIP_EXCEEDS_FARE');
  if (opts.samePairTipsThisWeek >= 2) reasons.push('REPEAT_PAIR');
  return reasons.length ? reasons.join(',') : null;
}

export function displayName(first?: string | null, anonymous?: boolean): string {
  if (anonymous) return 'A rider';
  const f = (first ?? '').trim();
  return f ? f.split(/\s+/)[0] : 'A rider';
}
