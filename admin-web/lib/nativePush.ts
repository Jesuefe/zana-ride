import { api } from './api/client';

// Inside the Zana Admin Android app (staff and admins), ask for notification permission and give the
// server this phone's push token, so alerts reach the phone even when the app is closed.
// Does nothing in a normal browser.
let started = false;

export async function registerNativePush() {
  if (started || typeof window === 'undefined') return;
  const cap = (window as any).Capacitor;
  if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== 'android') return;
  const push = cap.Plugins?.PushNotifications;
  if (!push) return;
  started = true;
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
