'use client';

import { useState } from 'react';
import { getStoredLang, tt } from '../lib/lang';
import { ICON, sendReport } from '../lib/roadReports';

// One tap, while driving: the most common road reports as big buttons above the bottom panel.
// The current GPS position is attached automatically; "More" opens the full report sheet.
const QUICK = ['JAM', 'ACCIDENT', 'POTHOLE', 'OBSTRUCTION', 'CLOSURE'];

export default function QuickReport({ position, onClose, onSent, onMore }: { position: { lat: number; lng: number } | null; onClose: () => void; onSent: () => void; onMore: () => void }) {
  const lang = getStoredLang();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const send = async (kind: string) => {
    if (busy) return;
    if (!position) { setMsg(tt('Wait for your GPS position and try again.', lang)); return; }
    setBusy(true); setMsg(null);
    try {
      await sendReport(kind, position.lat, position.lng);
      setMsg(`${ICON[kind] ?? ''} ${tt(`report.${kind}`, lang)} · ${tt('Thank you. Other drivers will see it.', lang)}`);
      onSent();
      setTimeout(onClose, 1400);
    } catch (e: any) {
      setMsg(e?.message === 'LOCATION_MISMATCH' ? tt('Wait for your GPS position and try again.', lang) : tt('Could not send. Check your connection.', lang));
      setBusy(false);
    }
  };

  return (
    <div style={{ position: 'absolute', left: 8, right: 8, bottom: 250, zIndex: 45 }}>
      <div style={{ background: '#111827', borderRadius: 20, padding: 10, boxShadow: '0 6px 24px rgba(0,0,0,.5)' }}>
        {msg ? (
          <p style={{ color: '#fff', textAlign: 'center', fontWeight: 800, fontSize: 15, padding: '14px 6px' }}>{msg}</p>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
              {QUICK.map((k) => (
                <button key={k} type="button" disabled={busy} onClick={() => send(k)}
                  style={{ border: 'none', borderRadius: 14, background: '#1F2937', color: '#fff', padding: '10px 2px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minHeight: 72 }}>
                  <span style={{ fontSize: 28, lineHeight: 1 }}>{ICON[k]}</span>
                  <span style={{ fontSize: 10.5, fontWeight: 700, lineHeight: 1.1, textAlign: 'center' }}>{tt(`report.${k}`, lang)}</span>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="button" onClick={onMore} style={{ flex: 1, border: 'none', borderRadius: 12, background: '#374151', color: '#fff', fontWeight: 700, fontSize: 13, padding: '10px 0' }}>{tt('More', lang)}</button>
              <button type="button" onClick={onClose} style={{ flex: 1, border: 'none', borderRadius: 12, background: '#374151', color: '#fff', fontWeight: 700, fontSize: 13, padding: '10px 0' }}>{tt('Cancel', lang)}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
