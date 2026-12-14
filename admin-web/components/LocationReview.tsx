'use client';
import { useEffect, useRef, useState } from 'react';
import { loadGoogleMaps } from '../lib/mapsLoader';
import { rejectMerchantLocation, verifyMerchantLocation } from '../lib/api/admin';

type Shop = { id: string; businessName: string; branch?: string | null; businessAddress?: string | null; businessLat: number; businessLng: number };

// The admin looks at the exact pin the merchant sent before deciding: is it a
// sensible place for a business, and can a bike get there?
export default function LocationReview({ shop, onClose, onDone }: { shop: Shop; onClose: () => void; onDone: (message: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pin = { lat: Number(shop.businessLat), lng: Number(shop.businessLng) };
  const mapsLink = `https://www.google.com/maps?q=${pin.lat},${pin.lng}`;

  useEffect(() => {
    let alive = true;
    setMapState('loading');
    (window as any).gm_authFailure = () => { if (alive) setMapState('failed'); };
    loadGoogleMaps().then(() => {
      if (!alive || !box.current) return;
      const g = (window as any).google;
      const map = new g.maps.Map(box.current, {
        center: pin, zoom: 18, mapTypeId: 'hybrid', gestureHandling: 'greedy',
        mapTypeControl: true, streetViewControl: true, fullscreenControl: true,
      });
      new g.maps.Marker({ position: pin, map, title: shop.businessName });
      setMapState('ready');
    }).catch(() => { if (alive) setMapState('failed'); });
    return () => { alive = false; };
  }, [shop.id]);

  const decide = async (accept: boolean) => {
    setBusy(true); setError('');
    try {
      const r = accept ? await verifyMerchantLocation(shop.id, pin) : await rejectMerchantLocation(shop.id, reason.trim(), pin);
      onDone(`${shop.businessName}: location ${accept ? 'verified' : 'rejected'}${r?.emailSent ? ', merchant emailed' : ', but the email was not sent'}`);
    } catch (e: any) {
      setError(e?.message ?? 'Could not save your decision');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Review shop location">
      <div className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-4 sm:rounded-3xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="font-bold text-gray-900">{shop.businessName}</p>
            <p className="text-xs text-gray-500">{[shop.businessAddress, shop.branch].filter(Boolean).join(' · ') || 'No written address'}</p>
            <p className="text-xs text-gray-400">{pin.lat.toFixed(6)}, {pin.lng.toFixed(6)}</p>
          </div>
          <button onClick={onClose} disabled={busy} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">Close</button>
        </div>

        <div className="relative h-[46vh] overflow-hidden rounded-2xl bg-gray-100">
          <div ref={box} className="h-full w-full" />
          {mapState !== 'ready' && (
            <div className="absolute inset-0 flex items-center justify-center bg-gray-100 p-6 text-center text-sm text-gray-600">
              {mapState === 'loading' ? 'Loading map…' : 'The map could not load here. Use “Open in Google Maps” below to see the pin.'}
            </div>
          )}
        </div>
        <a href={mapsLink} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-bold text-zana-primary">Open in Google Maps ↗</a>
        <p className="mt-2 text-xs text-gray-500">Check that this is a sensible place for a business and that our bikes can reach it.</p>

        {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

        {rejecting ? (
          <div className="mt-3">
            <label className="text-xs font-bold text-gray-700" htmlFor="reject-reason">Reason for rejection (the merchant gets this by email)</label>
            <textarea id="reject-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} rows={3}
              placeholder="e.g. The pin is in the middle of a field. Stand at your shop and send your location again."
              className="mt-1 w-full rounded-xl border border-gray-200 p-3 text-sm text-gray-900" />
            <div className="mt-2 flex gap-2">
              <button onClick={() => setRejecting(false)} disabled={busy} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-600">Back</button>
              <button onClick={() => decide(false)} disabled={busy || reason.trim().length < 5} className="flex-1 rounded-xl bg-rose-600 py-3 text-sm font-bold text-white disabled:opacity-50">
                {busy ? 'Sending…' : 'Reject and email merchant'}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex gap-2">
            <button onClick={() => setRejecting(true)} disabled={busy} className="flex-1 rounded-xl border border-rose-200 py-3 text-sm font-bold text-rose-700">Reject</button>
            <button onClick={() => decide(true)} disabled={busy} className="flex-1 rounded-xl bg-zana-primary py-3 text-sm font-bold text-white disabled:opacity-50">
              {busy ? 'Saving…' : 'Accept location'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
