import { api, ApiError, setToken } from './client';

// "Remember this device": after a sign-in the server hands back a long random
// token that is only valid for this person's phone number, until the password is changed. It stays
// after signing out, so the next sign-in is one tap with no password or code.
const KEY = 'zana.trustedDevice.v1';

type Stored = { phone: string; token: string };

function read(): Stored | null {
  try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

export function storeTrustedDevice(phone: string, token: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ phone, token })); } catch { /* storage unavailable */ }
}

export function forgetTrustedDevice() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function deviceLabel() {
  if (typeof navigator === 'undefined') return undefined;
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : 'Device';
  const app = /Chrome/i.test(ua) ? 'Chrome' : /Safari/i.test(ua) ? 'Safari' : /Firefox/i.test(ua) ? 'Firefox' : 'browser';
  return `${os} ${app}`;
}

/** Sign in with the saved device token for this phone. Returns the login result, or null when a code is needed. */
export async function tryDeviceLogin<T extends { token?: string }>(phone: string): Promise<T | null> {
  const saved = read();
  if (!saved || saved.phone !== phone) return null;
  try {
    const result = await api.post<T>('/auth/device-login', { phone, deviceToken: saved.token });
    if (result?.token) { setToken(result.token); return result; }
    return null;
  } catch (error) {
    // Expired, revoked or never valid: forget it. A network or server problem
    // is not a reason to forget.
    if (error instanceof ApiError && error.status === 401) forgetTrustedDevice();
    return null;
  }
}

/** The remembered phone number with its middle hidden, or null. */
export function rememberedPhone(): string | null {
  const saved = read();
  return saved ? `${saved.phone.slice(0, 4)} ••• ••• ${saved.phone.slice(-3)}` : null;
}

export function tryRememberedLogin<T extends { token?: string }>(): Promise<T | null> {
  const saved = read();
  return saved ? tryDeviceLogin<T>(saved.phone) : Promise.resolve(null);
}

/** After a password sign-in: keep the new token, or drop the old one if the box was unticked. */
export function rememberSignIn(result: { deviceToken?: string; user?: { phone?: string | null } }, remember: boolean) {
  const phone = result.user?.phone;
  if (!phone) return;
  if (result.deviceToken) storeTrustedDevice(phone, result.deviceToken);
  else if (!remember && read()?.phone === phone) forgetTrustedDevice();
}
