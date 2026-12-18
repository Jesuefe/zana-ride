'use client';

import { useEffect, useState } from 'react';

const API = 'https://zana.ajumalink.com';

type AppRow = {
  app: string; name: string; versionName: string; versionCode: number; sizeBytes: number;
  notes: string | null; mandatory: boolean; publishedAt: string; downloadPath: string;
};

const BLURB: Record<string, string> = {
  customer: 'Order food, send parcels and shop across Kigali.',
  driver: 'Accept rides and deliveries and track your earnings.',
  merchant: 'Run your shop: orders, menu, opening hours and payouts.',
  admin: 'Zana staff operations console.',
};

export default function AppStore() {
  const [rows, setRows] = useState<AppRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch(`${API}/api/v1/downloads/apps`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then((j: AppRow[]) => setRows(j.filter(a => a.app !== 'admin')))
      .catch(() => setFailed(true));
  }, []);

  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '48px 20px 80px', fontFamily: 'inherit' }}>
      <a href="/" style={{ fontSize: 14, color: '#00A082', textDecoration: 'none' }}>← zanaride.rw</a>
      <h1 style={{ fontSize: 36, fontWeight: 900, margin: '16px 0 6px' }}>Zana apps</h1>
      <p style={{ color: '#555', margin: '0 0 28px' }}>
        Download the latest Android builds straight from Zana. After the download finishes, open the file and tap Install
        (Android may ask you to allow installs from your browser the first time).
      </p>

      {failed && <p style={{ color: '#b00020' }}>Could not load the app list right now. Please try again in a moment.</p>}
      {!rows && !failed && <p style={{ color: '#777' }}>Loading…</p>}
      {((rows && rows.length === 0) || failed) && (
        <div style={{ display: 'grid', gap: 12, marginBottom: 12 }}>
          <a href="https://cloud.173-212-255-134.sslip.io/driver/zana-driver.apk" style={{ color: '#00A082', fontWeight: 700 }}>Zana Driver (Android) ↓</a>
          <a href="https://cloud.173-212-255-134.sslip.io/merchant/zana-merchant.apk" style={{ color: '#00A082', fontWeight: 700 }}>Zana Merchant (Android) ↓</a>
        </div>
      )}

      <div style={{ display: 'grid', gap: 16 }}>
        {rows?.map(a => (
          <div key={a.app} style={{ border: '1px solid #e5e7eb', borderRadius: 20, padding: 20, background: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>{a.name}</h2>
              <span style={{ fontSize: 13, color: '#777' }}>
                v{a.versionName} · {(a.sizeBytes / 1048576).toFixed(0)} MB · {new Date(a.publishedAt).toLocaleDateString()}
              </span>
            </div>
            <p style={{ color: '#555', margin: '8px 0' }}>{BLURB[a.app]}</p>
            {a.notes && (
              <p style={{ whiteSpace: 'pre-line', fontSize: 14, color: '#333', background: '#f6f8f7', borderRadius: 12, padding: 12, margin: '8px 0' }}>
                <strong>What’s new</strong>{'\n'}{a.notes}
              </p>
            )}
            <a
              href={`${API}${a.downloadPath}`}
              style={{ display: 'inline-block', marginTop: 8, background: '#00A082', color: '#fff', fontWeight: 700, padding: '12px 22px', borderRadius: 14, textDecoration: 'none' }}
            >
              Download for Android ↓
            </a>
          </div>
        ))}
      </div>
      <p style={{ fontSize: 12, color: '#888', marginTop: 28 }}>
        Already installed? Drivers are told inside the app when a new version is ready.
      </p>
    </main>
  );
}
