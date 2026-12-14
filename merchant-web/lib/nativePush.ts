import { api } from './api/client';

// Inside the Zana Merchant Android app, ask for notification permission and give the
// server this phone's push token, so a new order can ring it even when the app is closed.
// Does nothing in a normal browser.
let started = false;

// First merchant Android release that ships google-services.json. On older installed
// copies PushNotifications.register() crashes the app natively (it cannot be caught
// here), so they must never call it.
const FIRST_FIREBASE_BUILD = 26121401;

async function hasFirebase(cap: any): Promise<boolean> {
  if (cap.getPlatform?.() !== 'android') return false;
  try {
    const info = await cap.Plugins?.App?.getInfo();
    return Number(info?.build) >= FIRST_FIREBASE_BUILD;
  } catch {
    return false; // unknown version: stay safe
  }
}

export async function registerNativePush() {
  if (started || typeof window === 'undefined') return;
  const cap = (window as any).Capacitor;
  if (!cap?.isNativePlatform?.()) return;
  const push = cap.Plugins?.PushNotifications;
  if (!push) return;
  started = true;
  if (!(await hasFirebase(cap))) return;
  try {
    let perm = await push.checkPermissions();
    if (perm?.receive !== 'granted') perm = await push.requestPermissions();
    if (perm?.receive !== 'granted') { started = false; return; }
    await push.addListener('registration', (t: { value: string }) => {
      void api.post('/push/register', { token: t.value, platform: 'android' }).catch(() => {});
    });
    await push.register();
  } catch {
    started = false;
  }
}
