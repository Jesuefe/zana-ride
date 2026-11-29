'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { loadGoogleMaps } from '../../lib/mapsLoader';
import { ZANA_MAP_STYLE } from '../../lib/mapStyle';

const API = 'https://zana.ajumalink.com/api/v1';

type Point = { address: string; lat: number; lng: number };
type Shared = {
  status: string; finished: boolean; passenger: string; service: string;
  pickup: Point; destination: Point; startedAt: string | null; completedAt: string | null;
  driver: { firstName: string; vehicle: string; plate: string; rating: number | null; location: { lat: number; lng: number; at: string | null } | null } | null;
};

const STATUS: Record<string, string> = {
  REQUESTED: 'Looking for a driver',
  SEARCHING_DRIVER: 'Looking for a driver',
  DRIVER_ASSIGNED: 'Driver is on the way to the pickup',
  DRIVER_EN_ROUTE: 'Driver is on the way to the pickup',
  DRIVER_ARRIVED: 'Driver has arrived at the pickup',
  RIDE_IN_PROGRESS: 'On the way to the destination',
  RIDE_COMPLETED: 'Arrived. The trip has ended',
  CUSTOMER_CANCELLED: 'This trip was cancelled',
  DRIVER_CANCELLED: 'This trip was cancelled',
  NO_DRIVER_FOUND: 'No driver was found for this trip',
};

const ago = (iso: string | null) => {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
};

function SharedTrip() {
  const token = useSearchParams().get('t') ?? '';
  const [data, setData] = useState<Shared | null>(null);
  const [error, setError] = useState('');
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const car = useRef<any>(null);
  const fitted = useRef(false);

  useEffect(() => {
    if (!token) { setError('This link is incomplete.'); return; }
    let stop = false;
    const load = () => fetch(`${API}/public/trip-share/${encodeURIComponent(token)}`)
      .then(async r => {
        if (r.status === 404) throw new Error('expired');
        if (!r.ok) throw new Error('down');
        return r.json();
      })
      .then(d => { if (!stop) { setData(d); setError(''); } })
      .catch(e => { if (!stop) setError(e.message === 'expired' ? 'This trip link has expired. Links stop working 30 minutes after the trip ends.' : 'Could not load the trip. Retrying…'); });
    load();
    const id = setInterval(load, 8000);
    return () => { stop = true; clearInterval(id); };
  }, [token]);

  useEffect(() => {
    if (!data) return;
    loadGoogleMaps().then(() => {
      const G = (window as any).google?.maps;
      if (!G || !mapEl.current) return;
      if (!map.current) {
        map.current = new G.Map(mapEl.current, { center: data.pickup, zoom: 14, styles: ZANA_MAP_STYLE, disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy' });
        const dot = (pos: Point, color: string) => new G.Marker({ map: map.current, position: pos, icon: { path: G.SymbolPath.CIRCLE, scale: 7, fillColor: color, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } });
        dot(data.pickup, '#00A082');
        dot(data.destination, '#1A1D1F');
      }
      const loc = data.driver?.location;
      if (loc) {
        if (!car.current) car.current = new G.Marker({ map: map.current, position: loc, icon: { path: G.SymbolPath.FORWARD_CLOSED_ARROW, scale: 6, fillColor: '#FFC244', fillOpacity: 1, strokeColor: '#1A1D1F', strokeWeight: 1.5 }, zIndex: 10 });
        else car.current.setPosition(loc);
      }
      if (!fitted.current) {
        const b = new G.LatLngBounds();
        [data.pickup, data.destination, ...(loc ? [loc] : [])].forEach(p => b.extend(p));
        map.current.fitBounds(b, 60);
        fitted.current = true;
      }
    }).catch(() => {});
  }, [data]);

  return (
    <main className="min-h-screen bg-[#F7F5EF] flex flex-col">
      <header className="px-5 pt-5 pb-3 flex items-center gap-2">
        <img src="/zana-mark.png" alt="Zana" width={28} height={28} />
        <span className="font-bold text-gray-900">Shared trip</span>
      </header>

      {error && !data && <p className="mx-5 mt-6 text-sm text-gray-700 bg-white rounded-2xl p-4">{error}</p>}

      {data && (
        <>
          <div ref={mapEl} className="mx-5 rounded-2xl overflow-hidden bg-gray-200" style={{ height: '46vh' }} />
          <section className="mx-5 mt-4 bg-white rounded-2xl p-4 space-y-3">
            <div>
              <p className="text-xs text-gray-500">{data.passenger}&apos;s {data.service} trip</p>
              <p className="text-lg font-bold text-gray-900">{STATUS[data.status] ?? data.status}</p>
              {data.driver?.location?.at && !data.finished && <p className="text-xs text-gray-500">Location updated {ago(data.driver.location.at)}</p>}
            </div>
            {data.driver && (
              <div className="flex items-center justify-between border-t border-gray-100 pt-3">
                <div>
                  <p className="text-sm font-semibold text-gray-900">{data.driver.firstName}{data.driver.rating ? ` · ★ ${data.driver.rating.toFixed(1)}` : ''}</p>
                  <p className="text-xs text-gray-500">{data.driver.vehicle}</p>
                </div>
                <p className="text-base font-black tracking-widest text-gray-900 border-2 border-gray-900 rounded-md px-2 py-0.5">{data.driver.plate}</p>
              </div>
            )}
            <div className="border-t border-gray-100 pt-3 text-sm space-y-1.5">
              <p><span className="text-gray-500">From </span>{data.pickup.address}</p>
              <p><span className="text-gray-500">To </span>{data.destination.address}</p>
            </div>
          </section>
          <p className="mx-5 my-4 text-xs text-gray-500">
            If you think {data.passenger} is in danger, call 112. You can also reach Zana safety at support@zanaride.rw.
          </p>
        </>
      )}
    </main>
  );
}

export default function SharePage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#F7F5EF]" />}>
      <SharedTrip />
    </Suspense>
  );
}
