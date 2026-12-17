// Pure rules for the security centre: who an address is, when to block, what counts as protected.

export type Req = { headers?: Record<string, any>; ip?: string; socket?: { remoteAddress?: string } };

/** The real visitor address: Cloudflare puts it in cf-connecting-ip, otherwise the first forwarded address. */
export function clientIp(req: Req): string {
  const h = req.headers || {};
  const cf = String(h['cf-connecting-ip'] || '').trim();
  if (cf) return cf;
  const xff = String(h['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.ip || req.socket?.remoteAddress || 'unknown';
}

/** Addresses we must never block: this machine, Docker, private ranges. */
export function isProtectedIp(ip: string): boolean {
  if (!ip || ip === 'unknown') return true;
  const v = ip.replace(/^::ffff:/, '');
  if (v === '::1' || v === 'localhost') return true;
  const m = v.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return v.startsWith('fe80') || v.startsWith('fc') || v.startsWith('fd');
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export const THRESHOLDS = {
  windowMs: 10 * 60_000,
  authFails: 25, // wrong codes / bad logins from one address
  rateLimited: 40, // requests refused for being too fast
  blockMs: 60 * 60_000,
  repeatBlockMs: 24 * 60 * 60_000, // second offence within a day
};

/** Decide whether an address has earned a block, given counts in the window. */
export function autoBlockReason(authFails: number, rateLimited: number): string | null {
  if (authFails >= THRESHOLDS.authFails) return `${authFails} failed sign-in attempts in 10 minutes`;
  if (rateLimited >= THRESHOLDS.rateLimited) return `${rateLimited} requests refused for speed in 10 minutes`;
  return null;
}

export function blockDuration(previousBlocksToday: number): number {
  return previousBlocksToday > 0 ? THRESHOLDS.repeatBlockMs : THRESHOLDS.blockMs;
}

/** A sliding window of timestamps per key. */
export class Window {
  private m = new Map<string, number[]>();
  hit(key: string, now = Date.now(), windowMs = THRESHOLDS.windowMs): number {
    const arr = (this.m.get(key) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    this.m.set(key, arr);
    if (this.m.size > 5000) for (const [k, v] of this.m) if (!v.length || now - v[v.length - 1] > windowMs) this.m.delete(k);
    return arr.length;
  }
  count(key: string, now = Date.now(), windowMs = THRESHOLDS.windowMs): number {
    return (this.m.get(key) || []).filter((t) => now - t < windowMs).length;
  }
  clear(key: string) { this.m.delete(key); }
}
