'use client';

import { useState } from 'react';
import { getStoredLang, tt } from '../lib/lang';
import { ICON, PLACE_KINDS, REPORT_GROUPS, sendReport, suggestPlace } from '../lib/roadReports';

/** Two taps: pick what is on the road, confirm. The current GPS position is attached automatically. */
export default function ReportSheet({ position, speedKmh, onClose, onSent }: { position: { lat: number; lng: number } | null; speedKmh: number; onClose: () => void; onSent: () => void }) {
  const lang = getStoredLang();
  const [kind, setKind] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [placeKind, setPlaceKind] = useState<string | null>(null);
  const [placeName, setPlaceName] = useState('');
  const moving = speedKmh >= 15;

  const send = async () => {
    if (!kind) return;
    if (!position) { setMsg(tt('Wait for your GPS position and try again.', lang)); return; }
    setBusy(true); setMsg(null);
    try {
      await sendReport(kind, position.lat, position.lng);
      setMsg(tt('Thank you. Other drivers will see it.', lang));
      onSent();
      setTimeout(onClose, 1200);
    } catch (e: any) {
      setMsg(e?.message === 'LOCATION_MISMATCH' ? tt('Wait for your GPS position and try again.', lang) : tt('Could not send. Check your connection.', lang));
    } finally { setBusy(false); }
  };

  const sendPlace = async () => {
    if (!placeKind || placeName.trim().length < 2) return;
    if (!position) { setMsg(tt('Wait for your GPS position and try again.', lang)); return; }
    setBusy(true); setMsg(null);
    try {
      await suggestPlace(placeName.trim(), placeKind, position.lat, position.lng);
      setMsg(tt('Thank you. Zana will check it before it shows on the map.', lang));
      setTimeout(onClose, 1500);
    } catch (e: any) {
      setMsg(e?.message === 'LOCATION_MISMATCH' ? tt('Wait for your GPS position and try again.', lang) : tt('Could not send. Check your connection.', lang));
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-end bg-black/50" onClick={onClose}>
      <div className="max-h-[80vh] w-full overflow-y-auto rounded-t-3xl bg-white p-4 pb-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {moving ? (
          <div className="py-6 text-center">
            <p className="text-base font-extrabold text-gray-900">{tt('Stop safely before reporting', lang)}</p>
            <button onClick={onClose} className="mt-4 rounded-xl bg-gray-100 px-6 py-3 text-sm font-semibold text-gray-700">{tt('Cancel', lang)}</button>
          </div>
        ) : placeKind ? (
          <div className="py-2 text-center">
            <p className="text-5xl">{PLACE_KINDS.find((p) => p.kind === placeKind)?.icon}</p>
            <p className="mt-2 text-lg font-extrabold text-gray-900">{tt(`place.${placeKind}`, lang)}</p>
            <input value={placeName} onChange={(e) => setPlaceName(e.target.value)} maxLength={80} placeholder={tt('Name of the place', lang)}
              className="mt-3 w-full rounded-xl border border-gray-300 px-3 py-3 text-sm text-gray-900" />
            {msg && <p className="mt-2 text-sm font-semibold text-gray-700">{msg}</p>}
            <div className="mt-4 flex gap-3">
              <button disabled={busy} onClick={() => setPlaceKind(null)} className="flex-1 rounded-xl bg-gray-100 py-3.5 text-sm font-semibold text-gray-700">{tt('Cancel', lang)}</button>
              <button disabled={busy || placeName.trim().length < 2} onClick={sendPlace} className="flex-1 rounded-xl bg-zana-primary py-3.5 text-sm font-bold text-white disabled:opacity-50">{busy ? '…' : tt('Suggest place', lang)}</button>
            </div>
          </div>
        ) : kind ? (
          <div className="py-2 text-center">
            <p className="text-5xl">{ICON[kind]}</p>
            <p className="mt-2 text-lg font-extrabold text-gray-900">{tt(`report.${kind}`, lang)}</p>
            <p className="mt-1 text-sm text-gray-500">{tt('Report here?', lang)}</p>
            {msg && <p className="mt-2 text-sm font-semibold text-gray-700">{msg}</p>}
            <div className="mt-4 flex gap-3">
              <button disabled={busy} onClick={() => setKind(null)} className="flex-1 rounded-xl bg-gray-100 py-3.5 text-sm font-semibold text-gray-700">{tt('Cancel', lang)}</button>
              <button disabled={busy} onClick={send} className="flex-1 rounded-xl bg-zana-primary py-3.5 text-sm font-bold text-white">{busy ? '…' : tt('Send report', lang)}</button>
            </div>
          </div>
        ) : (
          <>
            <p className="mb-3 text-center text-base font-extrabold text-gray-900">{tt('What is on the road?', lang)}</p>
            {REPORT_GROUPS.map((g) => (
              <div key={g.key} className="mb-3">
                <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-gray-500">{tt(g.title, lang)}</p>
                <div className="grid grid-cols-3 gap-2">
                  {g.kinds.map((k) => (
                    <button key={k.kind} onClick={() => setKind(k.kind)} className="flex flex-col items-center gap-1 rounded-2xl bg-gray-50 px-2 py-3 text-center active:bg-gray-200">
                      <span className="text-2xl">{k.icon}</span>
                      <span className="text-[11px] font-semibold leading-tight text-gray-800">{tt(`report.${k.kind}`, lang)}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="mb-1">
              <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-gray-500">{tt('Add a place here', lang)}</p>
              <div className="grid grid-cols-5 gap-2">
                {PLACE_KINDS.map((k) => (
                  <button key={k.kind} onClick={() => setPlaceKind(k.kind)} className="flex flex-col items-center gap-1 rounded-2xl bg-gray-50 px-1 py-3 text-center active:bg-gray-200">
                    <span className="text-xl">{k.icon}</span>
                    <span className="text-[10px] font-semibold leading-tight text-gray-800">{tt(`place.${k.kind}`, lang)}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
