import { createHmac, timingSafeEqual } from 'crypto';
import { isIP } from 'net';

/** Event type for a delivery status. */
export const WEBHOOK_EVENT_FOR_STATUS: Record<string, string> = {
  REQUESTED: 'delivery.created',
  COURIER_ASSIGNED: 'delivery.assigned',
  PICKED_UP: 'delivery.picked_up',
  DELIVERED: 'delivery.delivered',
  CANCELLED: 'delivery.cancelled',
};

export const MAX_ATTEMPTS = 8;

/** Retry delays in seconds after the Nth failed attempt (1-based). */
export function backoffSeconds(attempt: number): number {
  const table = [10, 30, 120, 600, 1800, 3600, 7200, 21600];
  return table[Math.min(Math.max(attempt, 1), table.length) - 1];
}

/** Per-partner signing secret derived from a server master secret; nothing secret is stored per partner. */
export function deriveWebhookSecret(master: string, partnerId: string, version: number): string {
  return 'whsec_' + createHmac('sha256', master).update(`partner-webhook:${partnerId}:${version}`).digest('base64url');
}

/** Signature header value: "t=<unix>,v1=<hex hmac of `${t}.${body}`>". */
export function signWebhook(secret: string, body: string, unixSeconds: number): string {
  const v1 = createHmac('sha256', secret).update(`${unixSeconds}.${body}`).digest('hex');
  return `t=${unixSeconds},v1=${v1}`;
}

/** Reference verifier (what partners implement); rejects stale timestamps. */
export function verifyWebhook(secret: string, body: string, header: string, nowSeconds: number, toleranceSeconds = 300): boolean {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header || '');
  if (!m) return false;
  const t = Number(m[1]);
  if (Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const expected = Buffer.from(signWebhook(secret, body, t).split('v1=')[1], 'hex');
  const given = Buffer.from(m[2], 'hex');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:');
}

/** Webhook targets must be public https URLs (SSRF guard). Returns an error code or null if acceptable. */
export function webhookUrlError(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return 'WEBHOOK_URL_INVALID'; }
  if (u.protocol !== 'https:') return 'WEBHOOK_URL_MUST_BE_HTTPS';
  if (u.username || u.password) return 'WEBHOOK_URL_NO_CREDENTIALS';
  if (u.port && u.port !== '443') return 'WEBHOOK_URL_PORT_NOT_ALLOWED';
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.') && isIP(host) === 0) return 'WEBHOOK_URL_HOST_NOT_ALLOWED';
  if (isIP(host) && isPrivateIp(host)) return 'WEBHOOK_URL_HOST_NOT_ALLOWED';
  if (raw.length > 500) return 'WEBHOOK_URL_TOO_LONG';
  return null;
}
