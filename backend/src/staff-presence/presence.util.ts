import { createHash } from 'crypto';

export type Place = { ip: string | null; country: string | null; city: string | null; deviceKey: string | null };

/** Browser + system family only, hashed. It tells two devices apart without keeping the full user-agent. */
export function deviceKey(ua?: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua) ? 'edge' : /OPR\/|Opera/.test(ua) ? 'opera' : /Firefox\//.test(ua) ? 'firefox' : /Chrome\//.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
  const os = /Android/.test(ua) ? 'android' : /iPhone|iPad|iOS/.test(ua) ? 'ios' : /Windows/.test(ua) ? 'windows' : /Mac OS X|Macintosh/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : 'other';
  return createHash('sha256').update(`${browser}|${os}`).digest('hex').slice(0, 16);
}

/** Uses the headers Cloudflare adds. No outside lookup service, and nothing is stored beyond the network address, country and city. */
export function placeFromHeaders(h: Record<string, string | string[] | undefined>, ua?: string | null): Place {
  const one = (k: string) => { const v = h[k]; return (Array.isArray(v) ? v[0] : v) ?? null; };
  const ip = one('cf-connecting-ip') ?? one('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
  const c = one('cf-ipcountry');
  let city: string | null = null;
  try { const raw = one('cf-ipcity'); city = raw ? decodeURIComponent(raw).slice(0, 60) : null; } catch { city = null; }
  return { ip: ip ? ip.slice(0, 64) : null, country: c && /^[A-Za-z]{2}$/.test(c) ? c.toUpperCase() : null, city, deviceKey: deviceKey(ua) };
}

export type Presence = 'ACTIVE' | 'AWAY' | 'OFFLINE';
/** Heartbeats only arrive while the person is really using the page, so silence means away; a long silence ends the session. */
export function presenceOf(open: { lastSeenAt: Date; endedAt: Date | null } | null, now: Date, awaySec = 90, offlineSec = 20 * 60): Presence {
  if (!open || open.endedAt) return 'OFFLINE';
  const age = (now.getTime() - open.lastSeenAt.getTime()) / 1000;
  return age <= awaySec ? 'ACTIVE' : age <= offlineSec ? 'AWAY' : 'OFFLINE';
}

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export const validTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t));

/** Kigali is UTC+2 all year. Minutes past midnight in Kigali for an instant. */
export const kigaliMinutes = (d: Date) => { const k = new Date(d.getTime() + 2 * 3600_000); return k.getUTCHours() * 60 + k.getUTCMinutes(); };

export function attendanceFlags(sched: { startTime: string; endTime: string }, clockIn: Date | null, clockOut: Date | null, graceMin = 10) {
  const flags: string[] = [];
  if (!clockIn) return ['NO_CLOCK_IN'];
  if (kigaliMinutes(clockIn) > toMin(sched.startTime) + graceMin) flags.push('LATE');
  if (clockOut && kigaliMinutes(clockOut) < toMin(sched.endTime) - graceMin) flags.push('LEFT_EARLY');
  if (!clockOut) flags.push('NOT_CLOCKED_OUT');
  return flags;
}

export const isWorkDay = (workDays: string, ymd: string) => { const d = new Date(`${ymd}T12:00:00Z`).getUTCDay() || 7; return workDays.split(',').map(Number).includes(d); };

/** The 7 dates (Mon..Sun) of the week containing ymd. */
export function weekOf(ymd: string): string[] {
  const d = new Date(`${ymd}T12:00:00Z`); const dow = d.getUTCDay() || 7;
  const mon = new Date(d.getTime() - (dow - 1) * 86400_000);
  return Array.from({ length: 7 }, (_, i) => new Date(mon.getTime() + i * 86400_000).toISOString().slice(0, 10));
}
