'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { api } from '../lib/api/client';
import { fetchMyDriverProfile } from '../lib/api/driver';
import { API_BASE_URL } from '../lib/api/client';
import { buildingHeight, zanaStyle, isNightInKigali } from '../lib/zanaStyle';
import { getStoredLang, tt } from '../lib/lang';
import ReportSheet from './ReportSheet';
import QuickReport from './QuickReport';
import { ICON, fetchReports, voteReport, type RoadReport } from '../lib/roadReports';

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
type NavStep = { instruction: string; name: string; type: string; modifier: string | null; lat: number; lng: number };
const GLYPH: Record<string, string> = {
  right: '<path d="M15 14l5-5-5-5"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>',
  left: '<path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  straight: '<path d="M12 19V5"/><path d="M5 12l7-7 7 7"/>',
  uturn: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
};
const glyphFor = (m: string | null) => (m?.includes('left') ? GLYPH.left : m?.includes('right') ? GLYPH.right : m === 'uturn' ? GLYPH.uturn : GLYPH.straight);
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
  const offRouteRef = useRef(0);
  const lastRerouteAtRef = useRef(0);
  const smoothKmhRef = useRef<number | null>(null);
  const prevPosRef = useRef<LatLng | null>(null);
  const headingRef = useRef(0);
  const compassRef = useRef<number | null>(null);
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
  const nightRef = useRef(isNightInKigali());
  const stepsRef = useRef<NavStep[]>([]);
  const cumRef = useRef<number[]>([]);
  const routeDurRef = useRef(0);
  const lastEtaAtRef = useRef(0);
  const wrongWayRef = useRef(0);
  const [turnAround, setTurnAround] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [reports, setReports] = useState<RoadReport[]>([]);
  const [card, setCard] = useState<{ r: RoadReport; dist: number | null } | null>(null);
  const reportMarkersRef = useRef<Map<string, any>>(new Map());
  const seenAlertRef = useRef<Set<string>>(new Set());
  const pullReportsRef = useRef<() => void>(() => {});
  const stepIdxRef = useRef(1);
  const turnMarkerRef = useRef<any>(null);
  const northUpRef = useRef(false);
  const [northUp, setNorthUp] = useState(false);
  const [bearing, setBearing] = useState(0);
  const vehicleRef = useRef<'moto' | 'car'>('moto');
  const vehicleElRef = useRef<HTMLImageElement | null>(null);

  const setLine = (coords: LatLng[]) => {
    const src = mapRef.current?.getSource('route');
    if (!src) return;
    src.setData(coords.length < 2 ? EMPTY_LINE : {
      type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords.map(p => [p.lng, p.lat]) },
    });
  };

  const updateCamera = useCallback((d: DriverPosition, instant = false) => {
    const map = mapRef.current;
    if (!map || !followingRef.current) return;
    cameraMovedAt.current = Date.now();
    if (navigationMode) {
      // Camera tuned to the vehicle: a bike sits closer and lower, a car sees further ahead.
      // Faster driving zooms out and looks further ahead, like a phone navigation app.
      const kmh = speedRef.current;
      const car = vehicleRef.current === 'car';
      const zoom = Math.max(16.4, (car ? 17.8 : 18.2) - kmh / 45);
      const pitch = nightRef.current ? (car ? 55 : 60) : 30;
      const ahead = (car ? 55 : 40) + Math.min(kmh, 80) * 1.1;
      // Padding keeps the vehicle in the part of the map not covered by the banner and the bottom panel.
      const h = containerRef.current?.clientHeight ?? 700;
      const cam = { center: pointAhead(d, d.heading, ahead), bearing: northUpRef.current ? 0 : d.heading, pitch, zoom, padding: { top: Math.round(h * 0.16), bottom: Math.round(h * 0.3), left: 0, right: 0 } };
      // Per-frame glide updates jump the camera (no stacked easings); one-off updates ease.
      if (instant) map.jumpTo(cam); else map.easeTo({ ...cam, duration: 900, essential: true });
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
      // Your own vehicle art, kept upright to the screen so the 3D tilt does not squash it; rotation still follows the map heading.
      const el = document.createElement('div');
      const img = document.createElement('img');
      img.alt = ''; img.draggable = false;
      img.style.cssText = 'display:block;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35));pointer-events:none';
      el.appendChild(img);
      vehicleElRef.current = img;
      applyVehicle();
      markerRef.current = new lib.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'viewport' })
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
    if (bestD > 60) {
      // Off the line: after a few fixes in a row (and not more than every 15 s) ask for a fresh route from here.
      offRouteRef.current += 1;
      if (offRouteRef.current >= 3 && Date.now() - lastRerouteAtRef.current > 15000) {
        offRouteRef.current = 0; lastRerouteAtRef.current = Date.now(); fetchedRef.current = false;
      }
      return;
    }
    offRouteRef.current = 0;
    pathIdxRef.current = best;
    setLine([{ lat: d.lat, lng: d.lng }, ...path.slice(best + 1)]);

    // Live remaining distance and time. The time follows the route's own estimate scaled by what is left.
    const cum = cumRef.current;
    if (cum.length === path.length && cum[cum.length - 1] > 0) {
      const total = cum[cum.length - 1];
      const remaining = Math.max(0, total - cum[best] + bestD);
      const secs = routeDurRef.current * (remaining / total);
      const now = Date.now();
      if (now - lastEtaAtRef.current > 2000) {
        lastEtaAtRef.current = now;
        const clock = new Date(now + secs * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' });
        const detail = { duration: fmtDuration(secs), distance: fmtDistance(remaining), clock };
        setEta({ duration: detail.duration, distance: detail.distance });
        setEtaClock(clock);
        try { window.dispatchEvent(new CustomEvent('zana-eta', { detail })); } catch { /* optional */ }
      }
    }

    // Turn-around: the route continues the opposite way to where the vehicle faces (needs 3 readings in a row).
    let j = best + 1;
    while (j < path.length - 1 && haversineM(path[best], path[j]) < 30) j++;
    if (j < path.length && bestD < 40 && speedRef.current < 25) {
      const want = calcBearing(path[best], path[j]);
      const diff = Math.abs((((want - d.heading) % 360) + 540) % 360 - 180);
      wrongWayRef.current = diff > 120 ? wrongWayRef.current + 1 : 0;
    } else wrongWayRef.current = 0;
    const wrong = wrongWayRef.current >= 3;
    setTurnAround((prev) => (prev === wrong ? prev : wrong));
  };

  const clearManeuver = () => { turnMarkerRef.current?.remove(); turnMarkerRef.current = null; };

  // Turn arrow and a street-name bubble at the next turn, like phone navigation apps.
  const updateManeuver = (d: DriverPosition) => {
    const map = mapRef.current, lib = libRef.current, steps = stepsRef.current;
    if (!navigationMode || !map || !lib || steps.length < 2) return;
    while (stepIdxRef.current < steps.length - 1 && haversineM(d, steps[stepIdxRef.current]) < 25) stepIdxRef.current++;
    const st = steps[Math.min(stepIdxRef.current, steps.length - 1)];
    if (!st || st.type === 'arrive') { clearManeuver(); return; }
    const night = nightRef.current;
    if (!turnMarkerRef.current) {
      const el = document.createElement('div');
      el.style.cssText = 'position:relative;width:46px;height:46px;border-radius:50%;background:#fff;border:3px solid #3A1FF0;box-shadow:0 2px 8px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;pointer-events:none';
      turnMarkerRef.current = new lib.Marker({ element: el }).setLngLat([st.lng, st.lat]).addTo(map);
    }
    const el: HTMLElement = turnMarkerRef.current.getElement();
    turnMarkerRef.current.setLngLat([st.lng, st.lat]);
    const bubble = st.name ? `<div style="position:absolute;left:50%;bottom:54px;transform:translateX(-50%);white-space:nowrap;max-width:210px;overflow:hidden;text-overflow:ellipsis;background:${night ? '#8FD6FF' : '#3A2CF0'};color:${night ? '#06223D' : '#fff'};font:700 13px system-ui,sans-serif;padding:6px 12px;border-radius:14px;box-shadow:0 2px 6px rgba(0,0,0,.35)">${st.name.replace(/[<>&]/g, '')}</div>` : '';
    el.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#3A1FF0" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${glyphFor(st.modifier)}</svg>${bubble}`;
  };

  // Smooth driving: GPS fixes arrive about once a second, so the vehicle and the camera glide
  // from the last drawn spot to each new fix instead of jumping, and the heading turns the short way round.
  const glideRef = useRef<{ raf: number; shown: DriverPosition | null; lastFixAt: number }>({ raf: 0, shown: null, lastFixAt: 0 });
  const onGpsUpdate = useCallback((d: DriverPosition) => {
    latestPosRef.current = d;
    trimRoute(d);
    updateManeuver(d);
    const g = glideRef.current;
    const now = performance.now();
    const from = g.shown;
    const dur = g.lastFixAt ? Math.min(1500, Math.max(250, now - g.lastFixAt)) : 0;
    g.lastFixAt = now;
    if (g.raf) cancelAnimationFrame(g.raf);
    if (!from || dur === 0 || haversineM(from, d) > 300) {
      g.shown = d; updateMarker(d); updateCamera(d); return;
    }
    const dh = (((d.heading - from.heading) % 360) + 540) % 360 - 180;
    const t0 = now;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const cur: DriverPosition = { lat: from.lat + (d.lat - from.lat) * k, lng: from.lng + (d.lng - from.lng) * k, heading: (from.heading + dh * k + 360) % 360 };
      g.shown = cur;
      updateMarker(cur);
      updateCamera(cur, true);
      if (k < 1) g.raf = requestAnimationFrame(step); else g.raf = 0;
    };
    g.raf = requestAnimationFrame(step);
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
          style: zanaStyle(`${API_BASE_URL}/maps/tiles`, `${window.location.origin}/fonts`, nightRef.current),
          center: [init.lng, init.lat],
          zoom: navigationMode ? 18 : 14,
          pitch: navigationMode ? 60 : 0,
          attributionControl: { compact: true },
          maxPitch: 70,
        });
        map.on('error', (e: any) => { lastDiag.current = `error: ${String(e?.error?.message ?? e?.message ?? e).slice(0, 120)}`; setDiag(lastDiag.current); report('error', lastDiag.current); if (!map.loaded() && !cancelled && /pmtiles|Failed to fetch|50\d/.test(String(e?.error?.message))) onUnavailable?.(); });
        map.on('rotate', () => setBearing(map.getBearing()));
        map.on('dragstart', (e: any) => {
          if (!e.originalEvent) return;
          followingRef.current = false;
          setFollowing(false);
        });
        map.on('load', () => {
          // Buildings rise into place instead of appearing as hard blocks.
          {
            const t0 = performance.now();
            const step = (now: number) => {
              const k = Math.min(1, (now - t0) / 1100);
              const e = 1 - Math.pow(1 - k, 3);
              try { if (map.getLayer('buildings-3d')) map.setPaintProperty('buildings-3d', 'fill-extrusion-height', buildingHeight(e)); } catch { /* map removed */ }
              if (k < 1) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }
          map.addSource('route', { type: 'geojson', data: EMPTY_LINE });
          map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': nightRef.current ? '#1B8FC4' : '#14086E', 'line-width': navigationMode ? 15 : 10, 'line-opacity': nightRef.current ? 0.55 : 1, 'line-blur': nightRef.current ? 2 : 0 } });
          map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': nightRef.current ? '#5CE1FF' : '#3A1FF0', 'line-width': navigationMode ? 10 : 6.5 } });
          // Live traffic from Zana drivers: green/yellow/orange/red; grey means too little recent data (never "clear").
          map.addSource('zana-traffic', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          map.addLayer({ id: 'zana-traffic-line', type: 'line', source: 'zana-traffic', minzoom: 11, layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 18, 8],
              'line-opacity': 0.9,
              'line-color': ['match', ['get', 'c'], 'green', '#22C55E', 'yellow', '#FACC15', 'orange', '#FB923C', 'red', '#EF4444', '#9CA3AF'],
            } }, 'route-casing');
          // Other Zana riders nearby: anonymous dots only, refreshed by the effect below.
          map.addSource('zana-riders', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          map.addLayer({ id: 'zana-riders-dot', type: 'circle', source: 'zana-riders', minzoom: 11,
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 18, 9],
              'circle-color': ['case', ['==', ['get', 't'], 'BIKE'], '#FFB020', '#38BDF8'],
              'circle-stroke-color': nightRef.current ? '#1B2740' : '#FFFFFF', 'circle-stroke-width': 2,
            } }, 'route-casing');
          // Zana merchants and their branches, under the route line.
          api.get<any>('/maps/places').then((fc) => {
            if (!fc?.features || !map.getStyle()) return;
            map.addSource('zana-places', { type: 'geojson', data: fc });
            map.addLayer({ id: 'zana-places-dot', type: 'circle', source: 'zana-places', minzoom: 11,
              paint: {
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 18, 9],
                'circle-color': ['case', ['get', 'open'], '#00A082', '#9CA3AF'],
                'circle-stroke-color': nightRef.current ? '#1B2740' : '#FFFFFF', 'circle-stroke-width': 2,
              } }, 'route-casing');
            map.addLayer({ id: 'zana-places-name', type: 'symbol', source: 'zana-places', minzoom: 14,
              layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-anchor': 'top', 'text-offset': [0, 0.9], 'text-max-width': 8, 'text-optional': true },
              paint: { 'text-color': nightRef.current ? '#7FE3C8' : '#006B58', 'text-halo-color': nightRef.current ? '#1B2740' : '#FFFFFF', 'text-halo-width': 1.8 } }, 'route-casing');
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
    // Smooth the speed so the readout and the speed-based zoom do not pump on a jittery feed.
    if (raw == null) smoothKmhRef.current = null;
    else smoothKmhRef.current = smoothKmhRef.current == null ? raw : smoothKmhRef.current + (raw - smoothKmhRef.current) * 0.2;
    const sm = smoothKmhRef.current;
    const shown = sm == null ? null : sm < 6 ? 0 : Math.round(sm);
    speedRef.current = shown ?? 0;
    setSpeedKmh(shown);
    if (position.heading != null && !Number.isNaN(position.heading) && (position.speed ?? 0) > 2.5) {
      headingRef.current = position.heading; // moving: GPS direction of travel is the truth
    } else if (compassRef.current != null) {
      headingRef.current = compassRef.current; // slow or stopped: GPS has no direction, use the phone compass
    } else if (prevPosRef.current && haversineM(prevPosRef.current, position) > 2) {
      headingRef.current = calcBearing(prevPosRef.current, position);
    }
    prevPosRef.current = position;
    onGpsUpdate({ lat: position.lat, lng: position.lng, heading: headingRef.current });
  }, [position?.lat, position?.lng, onGpsUpdate]);

  // Live traffic around you, refreshed every 20 s while the screen is visible.
  useEffect(() => {
    if (!ready) return;
    let stop = false;
    const pull = async () => {
      const map = mapRef.current, d = latestPosRef.current;
      if (stop || !map || !d || (typeof document !== 'undefined' && document.hidden)) return;
      try {
        const fc = await api.get<any>(`/maps/traffic?lat=${d.lat.toFixed(4)}&lng=${d.lng.toFixed(4)}&radiusKm=3`);
        const src = map.getSource('zana-traffic');
        if (fc?.features && src) src.setData(fc);
      } catch { /* the map works without the traffic layer */ }
    };
    void pull();
    const t = setInterval(pull, 20000);
    return () => { stop = true; clearInterval(t); };
  }, [ready]);

  // Other Zana riders around you (anonymous), refreshed every few seconds while the screen is visible.
  useEffect(() => {
    if (!ready) return;
    let stop = false;
    const pull = async () => {
      const map = mapRef.current, d = latestPosRef.current;
      if (stop || !map || !d || (typeof document !== 'undefined' && document.hidden)) return;
      try {
        const fc = await api.get<any>(`/maps/riders?lat=${d.lat.toFixed(4)}&lng=${d.lng.toFixed(4)}&radiusKm=2`);
        const src = map.getSource('zana-riders');
        if (fc?.features && src) src.setData(fc);
      } catch { /* riders are a bonus; the map works without them */ }
    };
    void pull();
    const t = setInterval(pull, 8000);
    return () => { stop = true; clearInterval(t); };
  }, [ready]);

  // Road reports from other drivers: pulled every 20 s, drawn as small markers, with a warning when one is ahead.
  useEffect(() => {
    if (!ready || !navigationMode) return;
    let stop = false;
    const pull = async () => {
      const d = latestPosRef.current;
      if (stop || !d || (typeof document !== 'undefined' && document.hidden)) return;
      try { const list = await fetchReports(d.lat, d.lng); if (!stop && Array.isArray(list)) setReports(list); } catch { /* optional layer */ }
    };
    pullReportsRef.current = () => void pull();
    void pull();
    const t = setInterval(pull, 20000);
    return () => { stop = true; clearInterval(t); };
  }, [ready, navigationMode]);

  useEffect(() => {
    const map = mapRef.current, lib = libRef.current;
    if (!map || !lib) return;
    const keep = new Set(reports.map((r) => r.id));
    for (const [id, m] of reportMarkersRef.current) if (!keep.has(id)) { m.remove(); reportMarkersRef.current.delete(id); }
    for (const r of reports) {
      let m = reportMarkersRef.current.get(r.id);
      if (!m) {
        const el = document.createElement('button');
        el.type = 'button';
        el.style.cssText = 'width:34px;height:34px;border-radius:50%;background:#fff;font-size:18px;line-height:30px;text-align:center;padding:0;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.4)';
        el.onclick = (e) => { e.stopPropagation(); setCard({ r, dist: null }); };
        m = new lib.Marker({ element: el }).setLngLat([r.lng, r.lat]).addTo(map);
        reportMarkersRef.current.set(r.id, m);
      }
      const el: HTMLElement = m.getElement();
      el.textContent = ICON[r.kind] ?? '⚠️';
      el.style.border = `3px solid ${r.verification === 'CONFIRMED' ? '#16A34A' : '#F59E0B'}`;
      el.onclick = (e) => { e.stopPropagation(); setCard({ r, dist: null }); };
    }
  }, [reports, ready]);

  useEffect(() => {
    if (!position || !reports.length || card) return;
    const heading = headingRef.current;
    let best: { r: RoadReport; dist: number } | null = null;
    for (const r of reports) {
      if (r.mine || r.myVote || seenAlertRef.current.has(r.id)) continue;
      const dist = haversineM({ lat: position.lat, lng: position.lng }, { lat: r.lat, lng: r.lng });
      if (dist > 350) continue;
      const diff = Math.abs((((calcBearing({ lat: position.lat, lng: position.lng }, { lat: r.lat, lng: r.lng }) - heading) % 360) + 540) % 360 - 180);
      if (diff > 70) continue;
      if (!best || dist < best.dist) best = { r, dist };
    }
    if (best) { seenAlertRef.current.add(best.r.id); setCard({ r: best.r, dist: Math.round(best.dist / 10) * 10 }); }
  }, [position?.lat, position?.lng, reports, card]);

  const answer = async (r: RoadReport, vote: 'CONFIRM' | 'GONE') => {
    setCard(null);
    try { await voteReport(r.id, vote); pullReportsRef.current(); } catch { /* ignore */ }
  };

  // Phone compass: when the rider is stopped or slow, GPS heading is stale, so face the way the phone faces.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let last = 0;
    const apply = (h: number) => {
      const prev = compassRef.current;
      // smooth on the circle so the bike does not jitter
      const next = prev == null ? h : (prev + ((((h - prev) % 360) + 540) % 360 - 180) * 0.35 + 360) % 360;
      compassRef.current = next;
      const now = Date.now();
      const d = latestPosRef.current;
      if (!d || now - last < 250 || speedRef.current >= 6) return;
      if (prev != null && Math.abs((((next - prev) % 360) + 540) % 360 - 180) < 2) return;
      last = now;
      headingRef.current = next;
      onGpsUpdate({ lat: d.lat, lng: d.lng, heading: next });
    };
    const onOrient = (e: any) => {
      let h: number | null = null;
      if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
      else if (e.alpha != null && e.beta != null && e.gamma != null && (e.absolute || e.type === 'deviceorientationabsolute')) {
        const r = Math.PI / 180, a = e.alpha * r, b = e.beta * r, g = e.gamma * r;
        const rotA = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
        const rotB = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
        h = Math.atan2(rotA, rotB) / r;
        h = (h + 360) % 360;
      }
      if (h != null && !Number.isNaN(h)) apply(h);
    };
    window.addEventListener('deviceorientationabsolute', onOrient as EventListener, true);
    window.addEventListener('deviceorientation', onOrient as EventListener, true);
    return () => {
      window.removeEventListener('deviceorientationabsolute', onOrient as EventListener, true);
      window.removeEventListener('deviceorientation', onOrient as EventListener, true);
    };
  }, [onGpsUpdate]);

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
    stepsRef.current = []; stepIdxRef.current = 1; clearManeuver();
  }, [target?.lat, target?.lng]);

  useEffect(() => {
    if (!ready || !target || !position || fetchedRef.current) return;
    fetchedRef.current = true;
    (async () => {
      try {
        const r = await api.get<{ distance: number; duration: number; geometry: [number, number][]; steps?: NavStep[] }>(
          `/driver/navigation/route?fromLat=${position.lat}&fromLng=${position.lng}&toLat=${target.lat}&toLng=${target.lng}`);
        const path = r.geometry.map(([lng, lat]) => ({ lat, lng }));
        pathRef.current = path; pathIdxRef.current = 0;
        { const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + haversineM(path[i - 1], path[i])); cumRef.current = cum; routeDurRef.current = r.duration; }
        setLine(path);
        stepsRef.current = r.steps ?? []; stepIdxRef.current = Math.min(1, Math.max(0, stepsRef.current.length - 1));
        if (latestPosRef.current) updateManeuver(latestPosRef.current);
        setEta({ duration: fmtDuration(r.duration), distance: fmtDistance(r.distance) });
        const clock = new Date(Date.now() + r.duration * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' });
        setEtaClock(clock);
        try { window.dispatchEvent(new CustomEvent('zana-eta', { detail: { duration: fmtDuration(r.duration), distance: fmtDistance(r.distance), clock } })); } catch { /* optional */ }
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
        <button onClick={recenter} style={{ position: 'absolute', bottom: navigationMode ? 236 : 12, right: 12, zIndex: 10, background: 'white', border: 'none', borderRadius: 12, padding: '8px 14px', cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,0.2)', fontSize: 13, fontWeight: 700, color: '#00A082', display: 'flex', alignItems: 'center', gap: 6 }}>
          📍 Recenter
        </button>
      )}

      {navigationMode && (
        <button type="button" aria-label={tt('Report', getStoredLang())} onClick={() => setQuickOpen(true)}
          style={{ position: 'absolute', top: 142, right: 12, zIndex: 10, width: 44, height: 44, borderRadius: 999, border: 'none', cursor: 'pointer', background: nightRef.current ? '#0B1220' : 'white', boxShadow: '0 2px 8px rgba(0,0,0,0.3)', fontSize: 20 }}>
          ⚠️
        </button>
      )}

      {card && (
        <div style={{ position: 'absolute', top: 168, left: 12, right: 70, zIndex: 36, background: '#111827', color: 'white', borderRadius: 16, padding: '10px 12px', boxShadow: '0 4px 14px rgba(0,0,0,.45)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 26 }}>{ICON[card.r.kind] ?? '⚠️'}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 15 }}>{tt(`report.${card.r.kind}`, getStoredLang())}{card.dist != null ? ` · ${card.dist} m ${tt('ahead', getStoredLang())}` : ''}</div>
              <div style={{ fontSize: 11, opacity: 0.7 }}>{card.r.verification === 'CONFIRMED' ? '✔ ' : ''}{card.r.confirms > 0 ? `${card.r.confirms} ✔` : ''}</div>
            </div>
            <button onClick={() => setCard(null)} aria-label="Close" style={{ background: 'transparent', color: 'white', border: 'none', fontSize: 18, opacity: 0.7 }}>✕</button>
          </div>
          {!card.r.mine && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button onClick={() => answer(card.r, 'GONE')} style={{ flex: 1, padding: '8px 0', borderRadius: 10, border: 'none', background: '#374151', color: 'white', fontWeight: 700, fontSize: 13 }}>{tt('Not there', getStoredLang())}</button>
              <button onClick={() => answer(card.r, 'CONFIRM')} style={{ flex: 1, padding: '8px 0', borderRadius: 10, border: 'none', background: '#16A34A', color: 'white', fontWeight: 700, fontSize: 13 }}>{tt('Still there', getStoredLang())}</button>
            </div>
          )}
        </div>
      )}

      {quickOpen && (
        <QuickReport position={latestPosRef.current ? { lat: latestPosRef.current.lat, lng: latestPosRef.current.lng } : null} onClose={() => setQuickOpen(false)} onSent={() => pullReportsRef.current()} onMore={() => { setQuickOpen(false); setReportOpen(true); }} />
      )}

      {reportOpen && (
        <ReportSheet position={latestPosRef.current ? { lat: latestPosRef.current.lat, lng: latestPosRef.current.lng } : null} speedKmh={speedKmh ?? 0} onClose={() => setReportOpen(false)} onSent={() => pullReportsRef.current()} />
      )}

      {navigationMode && turnAround && (
        <div style={{ position: 'absolute', bottom: 236, left: 80, right: 80, zIndex: 11, textAlign: 'center', background: '#F59E0B', color: '#1F1300', fontWeight: 800, fontSize: 14, padding: '10px 12px', borderRadius: 14, boxShadow: '0 2px 10px rgba(0,0,0,.35)' }}>
          {tt('Route is behind you. Turn around', getStoredLang())}
        </div>
      )}

      {navigationMode && (
        <button type="button" aria-label={northUp ? 'Follow my direction' : 'North up'} onClick={() => { northUpRef.current = !northUpRef.current; setNorthUp(northUpRef.current); if (latestPosRef.current) { followingRef.current = true; setFollowing(true); updateCamera(latestPosRef.current); } }}
          style={{ position: 'absolute', top: 88, right: 12, zIndex: 10, width: 44, height: 44, borderRadius: 999, border: 'none', cursor: 'pointer', background: nightRef.current ? '#0B1220' : 'white', boxShadow: '0 2px 8px rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="26" height="26" viewBox="-13 -13 26 26" style={{ transform: `rotate(${-bearing}deg)`, transition: 'transform 0.2s' }}>
            <path d="M0,-11 L5,0 L-5,0 Z" fill="#E5484D" /><path d="M0,11 L5,0 L-5,0 Z" fill={nightRef.current ? '#E5E7EB' : '#6B7280'} /><circle r="1.6" fill={nightRef.current ? '#0B1220' : '#fff'} />
          </svg>
        </button>
      )}

      {navigationMode && speedKmh != null && (
        <div style={{ position: 'absolute', bottom: 236, left: 12, zIndex: 10, background: nightRef.current ? '#0B1220' : 'white', borderRadius: 999, width: 56, height: 56, boxShadow: '0 2px 8px rgba(0,0,0,0.2)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontWeight: 900, fontSize: 18, color: nightRef.current ? '#F3F4F6' : '#111827', lineHeight: 1 }}>{speedKmh}</span>
          <span style={{ fontSize: 9, color: '#6B7280' }}>km/h</span>
        </div>
      )}

      {eta && !navigationMode && (
        <div style={{ position: 'absolute', bottom: 12, left: 12, zIndex: 10, background: nightRef.current ? '#0B1220' : 'white', borderRadius: 12, padding: '6px 12px', boxShadow: '0 2px 8px rgba(0,0,0,0.12)', display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
          <span style={{ fontWeight: 800, color: '#00A082' }}>{eta.duration}</span>
          <span style={{ color: '#9CA3AF' }}>·</span>
          <span style={{ color: nightRef.current ? '#C9D4EC' : '#6B7280' }}>{eta.distance}</span>
          {etaClock && <><span style={{ color: '#9CA3AF' }}>·</span><span style={{ color: nightRef.current ? '#C9D4EC' : '#6B7280' }}>{etaClock}</span></>}
        </div>
      )}
    </div>
  );
}
