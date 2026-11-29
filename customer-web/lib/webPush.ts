'use client';

import { api } from './api/client';

// Browser push for incoming calls. Registers /sw.js and, once the person
// has allowed notifications, stores the subscription on the server.
// `prompt` = true may show the browser's permission dialog, so only pass it
// from a button tap.

const urlBase64ToUint8Array = (base64: string) => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export function callAlertsSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function callAlertsPermission(): NotificationPermission | 'unsupported' {
  return callAlertsSupported() ? Notification.permission : 'unsupported';
}

export async function ensureCallAlerts(prompt: boolean): Promise<boolean> {
  if (!callAlertsSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    let permission = Notification.permission;
    if (permission === 'default' && prompt) permission = await Notification.requestPermission();
    if (permission !== 'granted') return false;
    const { publicKey } = await api.get<{ publicKey: string | null }>('/push/web/public-key');
    if (!publicKey) return false;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
    }
    await api.post('/push/web/subscribe', { subscription: sub.toJSON() });
    return true;
  } catch {
    return false;
  }
}
