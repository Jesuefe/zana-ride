'use client';

import { useEffect, useState } from 'react';
import { fetchTrafficSharing, saveTrafficSharing } from '../lib/api/driver';
import { getStoredLang, tt } from '../lib/lang';

const ASKED = 'zanaTrafficAsked';

/** One-time, plain-language request to share anonymous road speed. Nothing is used until the driver taps "I agree". */
export default function TrafficConsent() {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const lang = getStoredLang();

  useEffect(() => {
    let alive = true;
    try { if (localStorage.getItem(ASKED)) return; } catch { /* ignore */ }
    fetchTrafficSharing().then((s) => { if (alive && !s.enabled) setShow(true); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!show) return null;
  const answer = async (yes: boolean) => {
    setBusy(true);
    try { if (yes) await saveTrafficSharing(true); localStorage.setItem(ASKED, '1'); setShow(false); } catch { /* try again */ } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] rounded-t-3xl bg-white p-5 shadow-2xl">
      <p className="text-base font-extrabold text-gray-900">{tt('Help Zana show traffic', lang)}</p>
      <p className="mt-2 text-sm leading-relaxed text-gray-600">
        {tt('While you are online, Zana can use your speed and the road you drive on to show traffic on the map. Your name, phone number and trips are never stored with it. The data cannot be linked to you, and you can switch it off at any time in Profile.', lang)}
      </p>
      <div className="mt-4 flex gap-3">
        <button disabled={busy} onClick={() => answer(false)} className="flex-1 rounded-xl bg-gray-100 py-3 text-sm font-semibold text-gray-700">{tt('Not now', lang)}</button>
        <button disabled={busy} onClick={() => answer(true)} className="flex-1 rounded-xl bg-zana-primary py-3 text-sm font-bold text-white">{tt('I agree', lang)}</button>
      </div>
    </div>
  );
}
