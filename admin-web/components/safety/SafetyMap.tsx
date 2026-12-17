'use client';

import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { addDot, createZanaMap, type Dot } from '../../lib/zanaMap';
import { SosAlert, alertCoord, validCoord } from './types';

/** One map instance per mount; markers and centre update when the incident changes. */
export default function SafetyMap({ alert, height = 240 }: { alert: SosAlert; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const lib = useRef<any>(null);
  const markers = useRef<Dot[]>([]);
  const [error, setError] = useState('');
  const pos = alertCoord(alert);
  const driverLat = alert.trip?.driver?.lastLat;
  const driverLng = alert.trip?.driver?.lastLng;
  const hasDriver = validCoord(driverLat, driverLng);

  useEffect(() => {
    if (!pos) return;
    let cancelled = false;
    (async () => {
      if (!el.current) return;
      if (!map.current) {
        const r = await createZanaMap(el.current, pos, 15);
        if (cancelled || map.current) { r.map.remove(); if (cancelled) return; } else { map.current = r.map; lib.current = r.lib; }
      }
      markers.current.forEach(m => m.remove());
      markers.current = [addDot(lib.current, map.current, pos, { color: '#DC2626', size: 20, title: 'Incident', zIndex: 5 })];
      if (hasDriver) markers.current.push(addDot(lib.current, map.current, { lat: driverLat as number, lng: driverLng as number }, { color: '#2563EB', size: 16, title: 'Driver' }));
      map.current.easeTo({ center: [pos.lng, pos.lat] });
      setError('');
    })().catch((e: Error) => setError(e.message));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert.id, pos?.lat, pos?.lng, driverLat, driverLng]);

  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  if (!pos) return <div className="flex items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-500" style={{ height }}>No location was captured with this alert</div>;
  return (
    <div>
      {error ? <div className="flex items-center justify-center rounded-xl border border-amber-300 bg-amber-50 p-4 text-center text-xs text-amber-800" style={{ height }}>{error}</div> : <div ref={el} className="overflow-hidden rounded-xl border border-slate-200" style={{ height }} />}
      <a href={`https://www.google.com/maps/search/?api=1&query=${pos.lat},${pos.lng}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#00806A] hover:underline"><MapPin size={12} /> Open in Google Maps</a>
      <p className="mt-1 text-[11px] text-slate-500">{pos.lat.toFixed(5)}, {pos.lng.toFixed(5)}{hasDriver ? ' · blue marker = driver last known position' : ''}</p>
    </div>
  );
}
