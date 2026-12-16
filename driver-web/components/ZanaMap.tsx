'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { api } from '../lib/api/client';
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
      map.easeTo({ center: pointAhead(d, d.heading, 70), bearing: d.heading, pitch: 60, zoom: 18, duration: 900, essential: true });
    } else {
      map.easeTo({ center: [d.lng, d.lat], duration: 600 });
    }
  }, [navigationMode]);

  const updateMarker = useCallback((d: DriverPosition) => {
    const map = mapRef.current, lib = libRef.current;
    if (!map || !lib) return;
    if (!markerRef.current) {
      const el = document.createElement('div');
      el.innerHTML = '<svg width="44" height="44" viewBox="-14 -16 28 30"><path d="M 0,-12 L 8,10 L 0,5 L -8,10 Z" fill="#00A082" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/></svg>';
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
          style: zanaStyle(`${API_BASE_URL}/maps/tiles`),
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
    setSpeedKmh(raw == null ? null : raw < 6 ? 0 : Math.round(raw));
    if (position.heading != null && !Number.isNaN(position.heading) && (position.speed ?? 0) > 1) {
      headingRef.current = position.heading;
    } else if (prevPosRef.current && haversineM(prevPosRef.current, position) > 2) {
      headingRef.current = calcBearing(prevPosRef.current, position);
    }
    prevPosRef.current = position;
    onGpsUpdate({ lat: position.lat, lng: position.lng, heading: headingRef.current });
  }, [position?.lat, position?.lng, onGpsUpdate]);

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

      <div style={{ position: 'absolute', top: 4, left: 4, zIndex: 10, fontSize: 9, color: '#6B7280', background: 'rgba(255,255,255,0.85)', borderRadius: 6, padding: '1px 5px', maxWidth: '70%' }}>{diag}</div>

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
