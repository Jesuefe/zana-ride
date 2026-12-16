'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { loadGoogleMaps } from '../lib/mapsLoader';
import { GOOGLE_MAP_ID } from '../lib/config';

type LatLng = { lat: number; lng: number };

type DriverPosition = {
  lat: number;
  lng: number;
  heading: number;
};

function haversineM(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(x));
}

// A point `m` metres from `from` in the direction `bearingDeg`.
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

// Previously this rendered a full in-app turn-by-turn navigation system —
// Directions API calls on a 20s timer plus on every meaningful position
// change, voice synthesis, step-by-step instruction tracking, tilt/heading
// 3D camera control. All of that is genuinely redundant now that Google's
// own Navigation app handles real turn-by-turn via the external "Get
// Directions" button, and was very likely the actual cause of the slow
// load — this now does exactly what the customer app's own map does:
// one route fetch, a simple marker, and an ETA pill.
export default function GoogleDriverMap({
  position,
  target,
  navigationMode = false,
  height = 200,
  lang = 'en',
}: {
  position: (LatLng & { speed?: number | null; heading?: number | null }) | null;
  target?: LatLng;
  navigationMode?: boolean;
  height?: number | string;
  lang?: 'en' | 'fr' | 'rw';
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const targetMarkerRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);
  const latestPosRef = useRef<DriverPosition | null>(null);
  const fetchedRef = useRef(false);
  const prevPosRef = useRef<LatLng | null>(null);
  const headingRef = useRef(0);
  const followingRef = useRef(true);
  const boundsFittedRef = useRef(false);
  const cameraMovedAt = useRef(0);
  const [renderInfo, setRenderInfo] = useState('');
  const pathRef = useRef<LatLng[]>([]);
  const pathIdxRef = useRef(0);
  const [speedKmh, setSpeedKmh] = useState<number | null>(null);

  const [eta, setEta] = useState<{ duration: string; distance: string } | null>(null);
  const [following, setFollowing] = useState(true);
  const [mapsReady, setMapsReady] = useState(false);
  const [etaClock, setEtaClock] = useState('');

  const updateCamera = useCallback((dPos: DriverPosition) => {
    const map = mapRef.current;
    if (!map || !followingRef.current) return;
    if (navigationMode && typeof map.moveCamera === 'function') {
      // Driver-view: close in, tilted, turned so the road ahead points up.
      // Aim the camera a little ahead of the car so the car sits low on the screen and more road shows.
      const ahead = pointAhead(dPos, dPos.heading, 70);
      cameraMovedAt.current = Date.now();
      map.moveCamera({ center: ahead, heading: dPos.heading, tilt: 60, zoom: 18 });
    } else {
      map.panTo({ lat: dPos.lat, lng: dPos.lng });
    }
  }, [navigationMode]);

  const updateMarker = useCallback((dPos: DriverPosition) => {
    const map = mapRef.current;
    const G = (window as any).google?.maps;
    if (!map || !G) return;

    const pos = { lat: dPos.lat, lng: dPos.lng };
    const icon = {
      path: 'M 0,-12 L 8,10 L 0,5 L -8,10 Z',
      fillColor: '#00A082',
      fillOpacity: 1,
      strokeColor: '#FFFFFF',
      strokeWeight: 3,
      scale: 1.6,
      rotation: navigationMode && followingRef.current ? 0 : dPos.heading,
      anchor: new G.Point(0, 0),
    };

    if (!markerRef.current) {
      markerRef.current = new G.Marker({ position: pos, map, icon, zIndex: 1000, optimized: false });
    } else {
      markerRef.current.setPosition(pos);
      markerRef.current.setIcon(icon);
    }
  }, [navigationMode]);

  // Only draw the road still to go: drop the part behind the driver as they pass it.
  const trimRoute = (dPos: DriverPosition) => {
    const line = polylineRef.current;
    const path = pathRef.current;
    if (!line || path.length < 2) return;
    let best = pathIdxRef.current, bestD = Infinity;
    const end = Math.min(path.length, pathIdxRef.current + 60);
    for (let i = pathIdxRef.current; i < end; i++) {
      const d = haversineM(dPos, path[i]);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (bestD > 60) return; // off the line; leave it until the route is replaced
    pathIdxRef.current = best;
    line.setPath([{ lat: dPos.lat, lng: dPos.lng }, ...path.slice(best + 1)]);
  };

  const onGpsUpdate = useCallback((dPos: DriverPosition) => {
    latestPosRef.current = dPos;
    updateMarker(dPos);
    updateCamera(dPos);
    trimRoute(dPos);
  }, [updateMarker, updateCamera]);

  // Fetches once per target, not on a repeated timer or every GPS tick —
  // this line is only ever a rough visual reference now, real turn-by-turn
  // guidance is Google's own Navigation app via "Get Directions".
  const fetchRoute = useCallback((from: LatLng, to: LatLng) => {
    const G = (window as any).google?.maps;
    const map = mapRef.current;
    if (!G || !map) return;
    fetchedRef.current = true;

    const svc = new G.DirectionsService();
    svc.route(
      { origin: new G.LatLng(from.lat, from.lng), destination: new G.LatLng(to.lat, to.lng), travelMode: G.TravelMode.DRIVING },
      (result: any, status: any) => {
        if (status !== 'OK') return;
        const leg = result.routes[0]?.legs[0];
        if (!leg) return;

        setEta({ duration: leg.duration.text, distance: leg.distance.text });
        setEtaClock(new Date(Date.now() + (leg.duration.value ?? 0) * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' }));

        const path: { lat: number; lng: number }[] = [];
        leg.steps.forEach((s: any) => {
          (s.path ?? []).forEach((ll: any) => path.push({ lat: ll.lat(), lng: ll.lng() }));
        });

        pathRef.current = path; pathIdxRef.current = 0;
        if (polylineRef.current) polylineRef.current.setMap(null);
        polylineRef.current = new G.Polyline({
          path, strokeColor: '#1A73E8', strokeWeight: navigationMode ? 9 : 6, strokeOpacity: 0.95, geodesic: true, map,
        });

        if (!targetMarkerRef.current) {
          targetMarkerRef.current = new G.Marker({
            position: to, map,
            icon: { path: G.SymbolPath.CIRCLE, scale: 8, fillColor: '#E6A82E', fillOpacity: 1, strokeColor: '#FFFFFF', strokeWeight: 3 },
          });
        }

        if (!boundsFittedRef.current && !navigationMode) {
          boundsFittedRef.current = true;
          const bounds = new G.LatLngBounds();
          path.forEach(p => bounds.extend(p));
          map.fitBounds(bounds, { top: 60, bottom: 80, left: 30, right: 30 });
          // A very short route would otherwise zoom in until the map is just one building.
          G.event.addListenerOnce(map, 'idle', () => { if ((map.getZoom() ?? 0) > 17) map.setZoom(17); });
        }
      }
    );
  }, [navigationMode]);

  useEffect(() => {
    loadGoogleMaps().then(() => {
      if (!containerRef.current || mapRef.current) return;
      const G = (window as any).google.maps;

      const initPos = latestPosRef.current ?? (position ? { ...position, heading: 0 } : { lat: -1.9536, lng: 30.0605, heading: 0 });

      const map = new G.Map(containerRef.current, {
        center: { lat: initPos.lat, lng: initPos.lng },
        zoom: navigationMode ? 18 : 14,
        ...(navigationMode ? { mapId: GOOGLE_MAP_ID, tilt: 60, renderingType: G.RenderingType?.VECTOR } : {}),
        disableDefaultUI: true,
        gestureHandling: 'greedy',
        clickableIcons: false,
        // A map ID brings its own styling; the style rules only apply to plain maps.
        ...(navigationMode ? {} : { mapTypeId: 'roadmap', styles: [
          { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
          { featureType: 'transit', stylers: [{ visibility: 'off' }] },
        ] }),
      });

      map.addListener('dragstart', () => {
        // The map's own camera moves can report a drag; only a real finger drag stops following.
        if (Date.now() - cameraMovedAt.current < 1500) return;
        followingRef.current = false;
        setFollowing(false);
      });

      mapRef.current = map;
      if (navigationMode) {
        G.event.addListenerOnce(map, 'idle', () => {
          try { setRenderInfo(`${map.getRenderingType?.() ?? '?'} · tilt ${map.getTilt?.() ?? '?'}`); } catch { /* diagnostic only */ }
        });
      }

      if (latestPosRef.current) {
        updateMarker(latestPosRef.current);
        updateCamera(latestPosRef.current);
      }

      setMapsReady(true);
    });
  }, []);

  useEffect(() => {
    if (!position) return;

    // GPS reports small phantom speeds while standing still; treat anything under 6 km/h as stopped.
    const raw = position.speed != null && position.speed >= 0 ? position.speed * 3.6 : null;
    const kmh = raw == null ? null : raw < 6 ? 0 : Math.round(raw);
    setSpeedKmh(kmh);
    if (position.heading != null && !Number.isNaN(position.heading) && (position.speed ?? 0) > 1) {
      headingRef.current = position.heading;
    } else if (prevPosRef.current) {
      const dist = haversineM(prevPosRef.current, position);
      if (dist > 2) headingRef.current = calcBearing(prevPosRef.current, position);
    }
    prevPosRef.current = position;

    onGpsUpdate({ lat: position.lat, lng: position.lng, heading: headingRef.current });
  }, [position?.lat, position?.lng, onGpsUpdate]);

  // A new destination (pickup, then drop-off, then a stop) needs a fresh route line and marker.
  useEffect(() => {
    fetchedRef.current = false;
    boundsFittedRef.current = false;
    pathRef.current = []; pathIdxRef.current = 0;
    if (polylineRef.current) { polylineRef.current.setMap(null); polylineRef.current = null; }
    if (targetMarkerRef.current) { targetMarkerRef.current.setMap(null); targetMarkerRef.current = null; }
  }, [target?.lat, target?.lng]);

  useEffect(() => {
    if (!mapsReady || !target || !position || fetchedRef.current) return;
    fetchRoute(position, target);
  }, [mapsReady, target?.lat, target?.lng, position, fetchRoute]);

  const recenter = () => {
    followingRef.current = true;
    setFollowing(true);
    if (latestPosRef.current) updateCamera(latestPosRef.current);
  };

  return (
    <div style={{ position: 'relative', width: '100%', height }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

      {!following && (
        <button onClick={recenter} style={{
          position: 'absolute', bottom: 12, right: 12, zIndex: 10,
          background: 'white', border: 'none', borderRadius: 12,
          padding: '8px 14px', cursor: 'pointer',
          boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
          fontSize: 13, fontWeight: 700, color: '#00A082',
          display: 'flex', alignItems: 'center', gap: 6,
        }}>
          📍 Recenter
        </button>
      )}

      {navigationMode && renderInfo && (
        <div style={{ position: 'absolute', top: 4, right: 4, zIndex: 10, fontSize: 9, color: '#6B7280', background: 'rgba(255,255,255,0.8)', borderRadius: 6, padding: '1px 5px' }}>{renderInfo}</div>
      )}

      {navigationMode && speedKmh != null && (
        <div style={{ position: 'absolute', bottom: 64, left: 12, zIndex: 10, background: 'white', borderRadius: 999, width: 56, height: 56, boxShadow: '0 2px 8px rgba(0,0,0,0.2)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontWeight: 900, fontSize: 18, color: '#111827', lineHeight: 1 }}>{speedKmh}</span>
          <span style={{ fontSize: 9, color: '#6B7280' }}>km/h</span>
        </div>
      )}

      {eta && (
        <div style={{
          position: 'absolute', bottom: 12, left: 12, zIndex: 10,
          background: 'white', borderRadius: 12, padding: '6px 12px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
          display: 'flex', gap: 8, alignItems: 'center', fontSize: 12,
        }}>
          <span style={{ fontWeight: 800, color: '#00A082' }}>{eta.duration}</span>
          <span style={{ color: '#9CA3AF' }}>·</span>
          <span style={{ color: '#6B7280' }}>{eta.distance}</span>
          {etaClock && <><span style={{ color: '#9CA3AF' }}>·</span><span style={{ color: '#6B7280' }}>{etaClock}</span></>}
        </div>
      )}
    </div>
  );
}
