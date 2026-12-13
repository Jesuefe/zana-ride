import { api, setToken } from './client';

// "Remember this device": after a code login the server hands back a long random
// token that is only valid for this person's phone number, for 30 days. Next time
// the person opens the app we trade it for a session and skip the code.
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
  } catch {
    // Expired, revoked or never valid: forget it and fall back to a code.
    forgetTrustedDevice();
    return null;
  }
}
