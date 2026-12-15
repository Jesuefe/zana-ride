'use client';

import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { loadGoogleMaps } from '../../lib/mapsLoader';
import { SosAlert, alertCoord, validCoord } from './types';

/** One map instance per mount; markers and centre update when the incident changes. */
export default function SafetyMap({ alert, height = 240 }: { alert: SosAlert; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const markers = useRef<any[]>([]);
  const [error, setError] = useState('');
  const pos = alertCoord(alert);
  const driverLat = alert.trip?.driver?.lastLat;
  const driverLng = alert.trip?.driver?.lastLng;
  const hasDriver = validCoord(driverLat, driverLng);

  useEffect(() => {
    if (!pos) return;
    let cancelled = false;
    loadGoogleMaps().then(() => {
      if (cancelled || !el.current) return;
      const G = (window as any).google.maps;
      if (!map.current) map.current = new G.Map(el.current, { center: pos, zoom: 15, disableDefaultUI: true, zoomControl: true, clickableIcons: false });
      markers.current.forEach(m => m.setMap(null));
      markers.current = [new G.Marker({ position: pos, map: map.current, title: 'Incident', icon: { path: G.SymbolPath.CIRCLE, scale: 9, fillColor: '#DC2626', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 } })];
      if (hasDriver) markers.current.push(new G.Marker({ position: { lat: driverLat as number, lng: driverLng as number }, map: map.current, title: 'Driver', icon: { path: G.SymbolPath.CIRCLE, scale: 7, fillColor: '#2563EB', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } }));
      map.current.panTo(pos);
      setError('');
    }).catch((e: Error) => setError(e.message));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert.id, pos?.lat, pos?.lng, driverLat, driverLng]);

  if (!pos) return <div className="flex items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-500" style={{ height }}>No location was captured with this alert</div>;
  return (
    <div>
      {error ? <div className="flex items-center justify-center rounded-xl border border-amber-300 bg-amber-50 p-4 text-center text-xs text-amber-800" style={{ height }}>{error}</div> : <div ref={el} className="overflow-hidden rounded-xl border border-slate-200" style={{ height }} />}
      <a href={`https://www.google.com/maps/search/?api=1&query=${pos.lat},${pos.lng}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#00806A] hover:underline"><MapPin size={12} /> Open in Google Maps</a>
      <p className="mt-1 text-[11px] text-slate-500">{pos.lat.toFixed(5)}, {pos.lng.toFixed(5)}{hasDriver ? ' · blue marker = driver last known position' : ''}</p>
    </div>
  );
}
