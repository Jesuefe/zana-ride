'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { API_BASE_URL } from '../lib/api/client';

type NativeBridge = { getVersionCode?: () => number; getVersionName?: () => string; openUrl?: (u: string) => void };
type Update = {
  updateAvailable: boolean; mandatory?: boolean; versionName?: string; versionCode?: number;
  notes?: string | null; sizeBytes?: number; downloadPath?: string;
};

const SNOOZE_KEY = 'zana_update_snooze';
const ORIGIN = API_BASE_URL.replace(/\/api\/v1$/, '');

/**
 * Tells the driver when a newer Zana Driver build is on the app store. Only runs inside
 * the Android app. Builds from before this feature have no version bridge, so they
 * count as version 0 and are always offered the update.
 */
export default function UpdatePrompt() {
  const path = usePathname();
  const [u, setU] = useState<Update | null>(null);

  useEffect(() => {
    const bridge = (window as unknown as { ZanaNative?: NativeBridge }).ZanaNative;
    if (!bridge) return; // browser: nothing to install
    let stopped = false;
    const check = async () => {
      try {
        const code = typeof bridge.getVersionCode === 'function' ? Number(bridge.getVersionCode()) || 0 : 0;
        const r = await fetch(`${API_BASE_URL}/downloads/driver/update?versionCode=${code}`, { cache: 'no-store' });
        if (!r.ok) return;
        const j: Update = await r.json();
        if (stopped || !j.updateAvailable) { if (!stopped) setU(null); return; }
        if (!j.mandatory) {
          const snooze = Number(localStorage.getItem(SNOOZE_KEY + ':' + j.versionCode) || 0);
          if (Date.now() < snooze) return;
        }
        setU(j);
      } catch { /* offline: try again next time */ }
    };
    check();
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stopped = true; document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  if (!u) return null;
  // Never cover the screen while a driver is on a ride or delivery.
  if (path === '/trip' || path === '/delivery') return null;

  const bridge = (window as unknown as { ZanaNative?: NativeBridge }).ZanaNative;
  const url = ORIGIN + (u.downloadPath ?? '');
  const mb = u.sizeBytes ? ` · ${(u.sizeBytes / 1048576).toFixed(0)} MB` : '';

  const install = () => {
    if (bridge?.openUrl) bridge.openUrl(url);
    else window.open(url, '_blank');
  };
  const later = () => {
    try { localStorage.setItem(SNOOZE_KEY + ':' + u.versionCode, String(Date.now() + 24 * 3600 * 1000)); } catch {}
    setU(null);
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-end bg-black/50 px-4 pb-6">
      <div className="w-full max-w-[480px] mx-auto rounded-3xl bg-white p-5 shadow-2xl">
        <p className="text-xs font-bold uppercase tracking-wide text-zana-primary">
          {u.mandatory ? 'Update required' : 'Update available'}
        </p>
        <p className="mt-1 text-lg font-black text-gray-900">Zana Driver {u.versionName}{mb}</p>
        <p className="mt-2 text-sm text-gray-600 whitespace-pre-line">
          {u.notes || 'A new version of the app is ready with fixes and improvements.'}
        </p>
        {u.mandatory && (
          <p className="mt-2 text-xs text-gray-500">This version is needed to keep receiving requests.</p>
        )}
        <button onClick={install} className="mt-4 w-full rounded-2xl bg-zana-primary py-3.5 text-sm font-bold text-white">
          Download &amp; install
        </button>
        <p className="mt-2 text-center text-[11px] text-gray-400">
          When the download finishes, open it and tap Install. Your account and data stay as they are.
        </p>
        {!u.mandatory && (
          <button onClick={later} className="mt-2 w-full py-2 text-sm font-semibold text-gray-500">Later</button>
        )}
      </div>
    </div>
  );
}
