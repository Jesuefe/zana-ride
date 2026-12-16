'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { api } from '../lib/api/client';
import { fetchMyDriverProfile } from '../lib/api/driver';
import { API_BASE_URL } from '../lib/api/client';
import { zanaStyle } from '../lib/zanaStyle';

type LatLng = { lat: number; lng: number };
type DriverPosition = { lat: number; lng: number; heading: number };

function haversineM(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(x));
}

function pointAhead(from: LatLng, bearingDeg: number, m: number): LatLng {
  const d = m / 6371000, b = (bearingDeg * Math.PI) / 180;
  const lat1 = (from.lat * Math.PI) / 180, lng1 = (from.lng * Math.PI) / 180;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: (lat2 * 180) / Math.PI, lng: (lng2 * 180) / Math.PI };
}

function calcBearing(a: LatLng, b: LatLng): number {
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos((b.lat * Math.PI) / 180);
  const x = Math.cos((a.lat * Math.PI) / 180) * Math.sin((b.lat * Math.PI) / 180) -
    Math.sin((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const fmtDuration = (s: number) => (s < 60 ? '1 min' : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
const fmtDistance = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
const report = (stage: string, msg = '') => {
  try {
    fetch(`${API_BASE_URL}/maps/log`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage, msg, ua: navigator.userAgent }) }).catch(() => {});
  } catch { /* diagnostics only */ }
};
const EMPTY_LINE = { type: 'FeatureCollection', features: [] } as any;

/** Zana Maps driver map: MapLibre + our own OpenStreetMap tiles + Zana routing. Same props as the Google map. */
export default function ZanaMap({
  position,
  target,
  navigationMode = false,
  height = 200,
  onUnavailable,
}: {
  position: (LatLng & { speed?: number | null; heading?: number | null }) | null;
  target?: LatLng;
  navigationMode?: boolean;
  height?: number | string;
  lang?: 'en' | 'fr' | 'rw';
  onUnavailable?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const libRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const targetMarkerRef = useRef<any>(null);
  const latestPosRef = useRef<DriverPosition | null>(null);
  const fetchedRef = useRef(false);
  const prevPosRef = useRef<LatLng | null>(null);
  const headingRef = useRef(0);
  const followingRef = useRef(true);
  const boundsFittedRef = useRef(false);
  const cameraMovedAt = useRef(0);
  const pathRef = useRef<LatLng[]>([]);
  const pathIdxRef = useRef(0);
  const [speedKmh, setSpeedKmh] = useState<number | null>(null);
  const [eta, setEta] = useState<{ duration: string; distance: string } | null>(null);
  const [etaClock, setEtaClock] = useState('');
  const [following, setFollowing] = useState(true);
  const [ready, setReady] = useState(false);
  const [diag, setDiag] = useState('starting');
  const loadedRef = useRef(false);
  const lastDiag = useRef('');
  const speedRef = useRef(0);
  const vehicleRef = useRef<'moto' | 'car'>('moto');
  const vehicleElRef = useRef<HTMLImageElement | null>(null);

  const setLine = (coords: LatLng[]) => {
    const src = mapRef.current?.getSource('route');
    if (!src) return;
    src.setData(coords.length < 2 ? EMPTY_LINE : {
      type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords.map(p => [p.lng, p.lat]) },
    });
  };

  const updateCamera = useCallback((d: DriverPosition) => {
    const map = mapRef.current;
    if (!map || !followingRef.current) return;
    cameraMovedAt.current = Date.now();
    if (navigationMode) {
      // Camera tuned to the vehicle: a bike sits closer and lower, a car sees further ahead.
      // Faster driving zooms out and looks further ahead, like a phone navigation app.
      const kmh = speedRef.current;
      const car = vehicleRef.current === 'car';
      const zoom = Math.max(16.4, (car ? 17.8 : 18.2) - kmh / 45);
      const pitch = car ? 55 : 60;
      const ahead = (car ? 55 : 40) + Math.min(kmh, 80) * 1.1;
      // Padding keeps the vehicle in the part of the map not covered by the banner and the bottom panel.
      const h = containerRef.current?.clientHeight ?? 700;
      map.easeTo({ center: pointAhead(d, d.heading, ahead), bearing: d.heading, pitch, zoom, duration: 900, essential: true, padding: { top: Math.round(h * 0.16), bottom: Math.round(h * 0.3), left: 0, right: 0 } });
    } else {
      map.easeTo({ center: [d.lng, d.lat], duration: 600 });
    }
  }, [navigationMode]);

  const applyVehicle = () => {
    const img = vehicleElRef.current;
    if (!img) return;
    const car = vehicleRef.current === 'car';
    img.src = car ? '/vehicles/car.png' : '/vehicles/moto.png';
    img.style.height = car ? '104px' : '92px';
    img.style.width = 'auto';
  };

  const updateMarker = useCallback((d: DriverPosition) => {
    const map = mapRef.current, lib = libRef.current;
    if (!map || !lib) return;
    if (!markerRef.current) {
      // Your own vehicle art, lying flat on the map so it tilts with the camera.
      const el = document.createElement('div');
      const img = document.createElement('img');
      img.alt = ''; img.draggable = false;
      img.style.cssText = 'display:block;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35));pointer-events:none';
      el.appendChild(img);
      vehicleElRef.current = img;
      applyVehicle();
      markerRef.current = new lib.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' })
        .setLngLat([d.lng, d.lat]).addTo(map);
    }
    markerRef.current.setLngLat([d.lng, d.lat]).setRotation(d.heading);
  }, []);

  const trimRoute = (d: DriverPosition) => {
    const path = pathRef.current;
    if (path.length < 2) return;
    let best = pathIdxRef.current, bestD = Infinity;
    const end = Math.min(path.length, pathIdxRef.current + 60);
    for (let i = pathIdxRef.current; i < end; i++) {
      const dist = haversineM(d, path[i]);
      if (dist < bestD) { bestD = dist; best = i; }
    }
    if (bestD > 60) return;
    pathIdxRef.current = best;
    setLine([{ lat: d.lat, lng: d.lng }, ...path.slice(best + 1)]);
  };

  const onGpsUpdate = useCallback((d: DriverPosition) => {
    latestPosRef.current = d;
    updateMarker(d);
    updateCamera(d);
    trimRoute(d);
  }, [updateMarker, updateCamera]);

  // Map setup: tiles are checked first, so a missing tile server hands over to the Google map.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const ok = await fetch(`${API_BASE_URL}/maps/health`, { cache: 'no-store' }).then(r => r.ok).catch(() => false);
        if (!ok) throw new Error('tiles down');
        const ml = await import('maplibre-gl');
        if (cancelled || !containerRef.current || mapRef.current) return;
        const lib: any = (ml as any).default ?? ml;
        libRef.current = lib;
        // Load the worker from our own site: bundlers can break MapLibre's default worker path.
        try { lib.setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.mjs`); } catch (e: any) { report('worker-url-failed', String(e?.message ?? e)); }
        report('start', `lib ${lib.getVersion?.() ?? '?'}`);
        setDiag('map created');
        // Never leave a driver with a blank map: if it hasn't loaded in 10 s, hand over to Google.
        setTimeout(() => { if (!cancelled && !loadedRef.current) { report('timeout', lastDiag.current || 'no events'); setDiag('timeout, switching to Google'); try { sessionStorage.setItem('zanaMapWhy', lastDiag.current); } catch {} onUnavailable?.(); } }, 10000);

        const init = latestPosRef.current ?? (position ? { ...position, heading: 0 } : { lat: -1.9536, lng: 30.0605, heading: 0 });
        const map = new lib.Map({
          container: containerRef.current,
          style: zanaStyle(`${API_BASE_URL}/maps/tiles`, `${window.location.origin}/fonts`),
          center: [init.lng, init.lat],
          zoom: navigationMode ? 18 : 14,
          pitch: navigationMode ? 60 : 0,
          attributionControl: { compact: true },
          maxPitch: 70,
        });
        map.on('error', (e: any) => { lastDiag.current = `error: ${String(e?.error?.message ?? e?.message ?? e).slice(0, 120)}`; setDiag(lastDiag.current); report('error', lastDiag.current); if (!map.loaded() && !cancelled && /pmtiles|Failed to fetch|50\d/.test(String(e?.error?.message))) onUnavailable?.(); });
        map.on('dragstart', (e: any) => {
          if (!e.originalEvent) return;
          followingRef.current = false;
          setFollowing(false);
        });
        map.on('load', () => {
          map.addSource('route', { type: 'geojson', data: EMPTY_LINE });
          map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0B3D91', 'line-width': navigationMode ? 13 : 9 } });
          map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1A73E8', 'line-width': navigationMode ? 9 : 6 } });
          // Zana merchants and their branches, under the route line.
          api.get<any>('/maps/places').then((fc) => {
            if (!fc?.features || !map.getStyle()) return;
            map.addSource('zana-places', { type: 'geojson', data: fc });
            map.addLayer({ id: 'zana-places-dot', type: 'circle', source: 'zana-places', minzoom: 11,
              paint: {
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 18, 9],
                'circle-color': ['case', ['get', 'open'], '#00A082', '#9CA3AF'],
                'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2,
              } }, 'route-casing');
            map.addLayer({ id: 'zana-places-name', type: 'symbol', source: 'zana-places', minzoom: 14,
              layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-anchor': 'top', 'text-offset': [0, 0.9], 'text-max-width': 8, 'text-optional': true },
              paint: { 'text-color': '#006B58', 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.8 } }, 'route-casing');
          }).catch(() => { /* the map works without merchant pins */ });
          mapRef.current = map;
          loadedRef.current = true; setDiag('loaded'); report('loaded');
          if (latestPosRef.current) { updateMarker(latestPosRef.current); updateCamera(latestPosRef.current); }
          setReady(true);
        });
      } catch (e: any) {
        report('init-failed', String(e?.message ?? e));
        if (!cancelled) onUnavailable?.();
      }
    })();
    return () => { cancelled = true; try { mapRef.current?.remove(); } catch { /* ignore */ } mapRef.current = null; };
  }, []);

  useEffect(() => {
    if (!position) return;
    const raw = position.speed != null && position.speed >= 0 ? position.speed * 3.6 : null;
    const shown = raw == null ? null : raw < 6 ? 0 : Math.round(raw);
    speedRef.current = shown ?? 0;
    setSpeedKmh(shown);
    if (position.heading != null && !Number.isNaN(position.heading) && (position.speed ?? 0) > 1) {
      headingRef.current = position.heading;
    } else if (prevPosRef.current && haversineM(prevPosRef.current, position) > 2) {
      headingRef.current = calcBearing(prevPosRef.current, position);
    }
    prevPosRef.current = position;
    onGpsUpdate({ lat: position.lat, lng: position.lng, heading: headingRef.current });
  }, [position?.lat, position?.lng, onGpsUpdate]);

  // Which vehicle does this driver use? Bike drivers get the moto, everyone else the car.
  useEffect(() => {
    const set = (v: 'moto' | 'car') => { vehicleRef.current = v; applyVehicle(); if (latestPosRef.current) updateCamera(latestPosRef.current); };
    try { const c = sessionStorage.getItem('zanaVehicle'); if (c === 'moto' || c === 'car') set(c); } catch { /* ignore */ }
    fetchMyDriverProfile().then(p => {
      const text = `${p.vehicle ?? ''}`.toLowerCase();
      const v = p.serviceType === 'BIKE' || /moto|bike|scooter/.test(text) ? 'moto' : 'car';
      try { sessionStorage.setItem('zanaVehicle', v); } catch { /* ignore */ }
      set(v);
    }).catch(() => {});
  }, []);

  // New destination: clear the old line and marker.
  useEffect(() => {
    fetchedRef.current = false;
    boundsFittedRef.current = false;
    pathRef.current = []; pathIdxRef.current = 0;
    setLine([]);
    targetMarkerRef.current?.remove(); targetMarkerRef.current = null;
  }, [target?.lat, target?.lng]);

  useEffect(() => {
    if (!ready || !target || !position || fetchedRef.current) return;
    fetchedRef.current = true;
    (async () => {
      try {
        const r = await api.get<{ distance: number; duration: number; geometry: [number, number][] }>(
          `/driver/navigation/route?fromLat=${position.lat}&fromLng=${position.lng}&toLat=${target.lat}&toLng=${target.lng}`);
        const path = r.geometry.map(([lng, lat]) => ({ lat, lng }));
        pathRef.current = path; pathIdxRef.current = 0;
        setLine(path);
        setEta({ duration: fmtDuration(r.duration), distance: fmtDistance(r.distance) });
        setEtaClock(new Date(Date.now() + r.duration * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' }));
        const lib = libRef.current, map = mapRef.current;
        if (!targetMarkerRef.current && lib && map) {
          const el = document.createElement('div');
          el.style.cssText = 'width:18px;height:18px;border-radius:50%;background:#E6A82E;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)';
          targetMarkerRef.current = new lib.Marker({ element: el }).setLngLat([target.lng, target.lat]).addTo(map);
        }
        if (!boundsFittedRef.current && !navigationMode && map && path.length) {
          boundsFittedRef.current = true;
          const b = new lib.LngLatBounds();
          path.forEach(p => b.extend([p.lng, p.lat]));
          map.fitBounds(b, { padding: { top: 60, bottom: 80, left: 30, right: 30 }, maxZoom: 17, duration: 0 });
        }
      } catch { fetchedRef.current = false; }
    })();
  }, [ready, target?.lat, target?.lng, position]);

  const recenter = () => {
    followingRef.current = true;
    setFollowing(true);
    if (latestPosRef.current) updateCamera(latestPosRef.current);
  };

  return (
    <div style={{ position: 'relative', width: '100%', height }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />


      {!following && (
        <button onClick={recenter} style={{ position: 'absolute', bottom: 12, right: 12, zIndex: 10, background: 'white', border: 'none', borderRadius: 12, padding: '8px 14px', cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,0.2)', fontSize: 13, fontWeight: 700, color: '#00A082', display: 'flex', alignItems: 'center', gap: 6 }}>
          📍 Recenter
        </button>
      )}

      {navigationMode && speedKmh != null && (
        <div style={{ position: 'absolute', bottom: 64, left: 12, zIndex: 10, background: 'white', borderRadius: 999, width: 56, height: 56, boxShadow: '0 2px 8px rgba(0,0,0,0.2)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontWeight: 900, fontSize: 18, color: '#111827', lineHeight: 1 }}>{speedKmh}</span>
          <span style={{ fontSize: 9, color: '#6B7280' }}>km/h</span>
        </div>
      )}

      {eta && (
        <div style={{ position: 'absolute', bottom: 12, left: 12, zIndex: 10, background: 'white', borderRadius: 12, padding: '6px 12px', boxShadow: '0 2px 8px rgba(0,0,0,0.12)', display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
          <span style={{ fontWeight: 800, color: '#00A082' }}>{eta.duration}</span>
          <span style={{ color: '#9CA3AF' }}>·</span>
          <span style={{ color: '#6B7280' }}>{eta.distance}</span>
          {etaClock && <><span style={{ color: '#9CA3AF' }}>·</span><span style={{ color: '#6B7280' }}>{etaClock}</span></>}
        </div>
      )}
    </div>
  );
}
