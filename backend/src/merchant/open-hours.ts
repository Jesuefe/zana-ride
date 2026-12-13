// Weekly opening hours for a shop. Times are Kigali local time (UTC+2, no DST).
// openingHours = { "0": { open: "08:00", close: "20:00" }, ... "6": null }
// Day keys follow JS getDay(): 0 = Sunday. A missing/null whole value means "always open".
export type DayHours = { open: string; close: string } | null;
export type OpeningHours = Record<string, DayHours>;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

export function validateOpeningHours(input: unknown): OpeningHours | null {
  if (input == null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('OPENING_HOURS_INVALID');
  const out: OpeningHours = {};
  for (const [k, v] of Object.entries(input as Record<string, any>)) {
    if (!/^[0-6]$/.test(k)) throw new Error('OPENING_HOURS_INVALID');
    if (v == null) { out[k] = null; continue; }
    if (!HHMM.test(v.open) || !HHMM.test(v.close)) throw new Error('OPENING_HOURS_INVALID');
    out[k] = { open: v.open, close: v.close };
  }
  return out;
}

function kigaliParts(now: Date) {
  const k = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  return { day: k.getUTCDay(), minutes: k.getUTCHours() * 60 + k.getUTCMinutes() };
}

export function isOpenNow(m: { isOpen?: boolean | null; openingHours?: any }, now = new Date()): boolean {
  if (m.isOpen === false) return false;
  const hours = m.openingHours as OpeningHours | null | undefined;
  if (!hours || typeof hours !== 'object') return true;
  const { day, minutes } = kigaliParts(now);
  const today = hours[String(day)];
  // A day with no entry is treated as closed once hours are in use.
  if (!today) return false;
  const open = toMin(today.open), close = toMin(today.close);
  // Overnight shop (e.g. 18:00 - 02:00): open after `open`, or before `close` on the next morning.
  if (close > open) return minutes >= open && minutes < close;
  if (close < open) {
    if (minutes >= open) return true;
    const prev = hours[String((day + 6) % 7)];
    return !!prev && toMin(prev.close) < toMin(prev.open) && minutes < toMin(prev.close);
  }
  return true; // open == close: 24h
}
