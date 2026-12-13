'use client';

import { useEffect, useRef, useCallback, useState } from 'react';
import { loadGoogleMaps } from '../lib/mapsLoader';

type LatLng = { lat: number; lng: number };

function distanceToRouteMeters(point: LatLng, path: any[]) {
  if (path.length < 2) return null;
  const latScale = 111320;
  const lngScale = Math.cos((point.lat * Math.PI) / 180) * 111320;
  const px = point.lng * lngScale, py = point.lat * latScale;
  let minDistance = Number.POSITIVE_INFINITY;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const ax = a.lng() * lngScale, ay = a.lat() * latScale;
    const bx = b.lng() * lngScale, by = b.lat() * latScale;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const cx = ax + t * dx, cy = ay + t * dy;
    minDistance = Math.min(minDistance, Math.hypot(px - cx, py - cy));
  }
  return Math.round(minDistance);
}

// Top-down vehicle artwork (points up); the wrapper is rotated to the heading.
const BIKE_SVG = `<img src="/vehicles/bike.png" alt="" draggable="false" style="height:58px;width:auto;display:block;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35))"/>`;
const CAR_SVG = `<img src="/vehicles/car.png" alt="" draggable="false" style="height:62px;width:auto;display:block;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35))"/>`;

function headingDegrees(a: LatLng, b: LatLng) {
  const toRad = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * toRad) * Math.cos(b.lat * toRad);
  const x = Math.cos(a.lat * toRad) * Math.sin(b.lat * toRad) - Math.sin(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.cos((b.lng - a.lng) * toRad);
  return (Math.atan2(y, x) / toRad + 360) % 360;
}

function metersBetween(a: LatLng, b: LatLng) {
  const dLat = (b.lat - a.lat) * 111320;
  const dLng = (b.lng - a.lng) * 111320 * Math.cos(a.lat * Math.PI / 180);
  return Math.hypot(dLat, dLng);
}

export default function BrandedMap({
  origin,
  destination,
  driverPosition,
  height = 200,
  focusY = 0.5,
  nearbyDrivers,
  vehicleType,
  draggablePickup,
  gestureHandling,
  onPickupChange,
  onRouteInfo,
  navigationStart,
  navigationDestination,
  onRouteDeviation,
  onMapClick,
  arrived,
}: {
  origin?: LatLng;
  destination?: LatLng;
  driverPosition?: LatLng | null;
  height?: number | string;
  /** Where the pickup sits vertically (0 top, 1 bottom). Lower it when a sheet covers the map. */
  focusY?: number;
  nearbyDrivers?: { lat: number; lng: number; id: string }[];
  vehicleType?: string;
  draggablePickup?: boolean;
  /** Override map touch handling. 'cooperative' lets one-finger swipes scroll the page. */
  gestureHandling?: 'greedy' | 'cooperative' | 'none' | 'auto';
  onPickupChange?: (coords: LatLng) => void;
  onRouteInfo?: (info: { distanceText: string; durationText: string } | null) => void;
  navigationStart?: LatLng | null;
  navigationDestination?: LatLng | null;
  onRouteDeviation?: (info: { offRoute: boolean; distanceMeters: number } | null) => void;
  onMapClick?: (coords: LatLng) => void;
  /** Driver reached the pickup: the pickup pin drops and pulses. */
  arrived?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const mapRef = useRef<any>(null);
  const driverMarkerRef = useRef<any>(null);
  const driverShownRef = useRef<LatLng | null>(null);
  const driverRotRef = useRef<HTMLDivElement | null>(null);
  const driverHeadingRef = useRef(0);
  const driverAnimRef = useRef<number | null>(null);
  const driverFixAtRef = useRef(0);
  const routeDrawRef = useRef<number | null>(null);
  const drawnRouteKeyRef = useRef('');
  const vehicleRef = useRef(vehicleType);
  vehicleRef.current = vehicleType;
  const originMarkerRef = useRef<any>(null);
  const destMarkerRef = useRef<any>(null);
  const nearbyMarkersRef = useRef<any[]>([]);
  const initDone = useRef(false);
  const routeTimerRef = useRef<any>(null);
  const routePathRef = useRef<any[]>([]);
  const routePolylinesRef = useRef<any[]>([]);
  const offRouteCountRef = useRef(0);
  const mapClickRef = useRef(onMapClick);
  mapClickRef.current = onMapClick;

  // Keep live references so callbacks see current values
  const driverRef = useRef(driverPosition);
  const originRef = useRef(origin);
  const destRef = useRef(destination);
  const navigationStartRef = useRef(navigationStart);
  const navigationDestinationRef = useRef(navigationDestination);
  driverRef.current = driverPosition;
  originRef.current = origin;
  destRef.current = destination;
  navigationStartRef.current = navigationStart;
  navigationDestinationRef.current = navigationDestination;

  const makeMarker = (G: any, map: any, pos: LatLng, color: string, size = 14) => {
    const div = document.createElement('div');
    div.innerHTML = `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.3)"></div>`;
    try { return new G.marker.AdvancedMarkerElement({ position: pos, map, content: div }); }
    catch { return new G.Marker({ position: pos, map }); }
  };

  // Builds the moving vehicle: a bike (or car) that turns to face where it is heading.
  const buildDriverEl = () => {
    const wrap = document.createElement('div');
    wrap.id = 'cust-driver-dot';
    wrap.style.cssText = 'position:relative;width:64px;height:64px;display:flex;align-items:center;justify-content:center';
    const rot = document.createElement('div');
    rot.style.cssText = `transition:transform .4s linear;transform:rotate(${driverHeadingRef.current}deg);will-change:transform;line-height:0`;
    rot.innerHTML = vehicleRef.current?.toUpperCase() === 'BIKE' ? BIKE_SVG : CAR_SVG;
    wrap.innerHTML = '<div style="position:absolute;inset:8px;border-radius:50%;background:#00A082;opacity:.18;animation:zpulse 2s infinite"></div>';
    wrap.appendChild(rot);
    driverRotRef.current = rot;
    return wrap;
  };

  const setDriverMarkerPos = (pos: LatLng) => {
    const m = driverMarkerRef.current;
    if (!m) return;
    try { m.position = pos; } catch { m.setPosition?.(pos); }
  };

  // Glides the vehicle from where it is drawn to the newest GPS fix instead of jumping.
  const glideDriverTo = (target: LatLng) => {
    const from = driverShownRef.current;
    if (driverAnimRef.current) cancelAnimationFrame(driverAnimRef.current);
    if (!from || metersBetween(from, target) < 0.5 || metersBetween(from, target) > 2000) {
      driverShownRef.current = target;
      setDriverMarkerPos(target);
      return;
    }
    if (metersBetween(from, target) > 3 && driverRotRef.current) {
      driverHeadingRef.current = headingDegrees(from, target);
      driverRotRef.current.style.transform = `rotate(${driverHeadingRef.current}deg)`;
    }
    const start = performance.now();
    // Glide for about as long as fixes actually arrive apart (3 s polling for
    // rides, ~15 s for parcels), so the vehicle keeps moving between updates.
    const gap = driverFixAtRef.current ? start - driverFixAtRef.current : 3000;
    driverFixAtRef.current = start;
    const duration = Math.min(15000, Math.max(2500, gap));
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      const cur = { lat: from.lat + (target.lat - from.lat) * k, lng: from.lng + (target.lng - from.lng) * k };
      driverShownRef.current = cur;
      setDriverMarkerPos(cur);
      driverAnimRef.current = k < 1 ? requestAnimationFrame(step) : null;
    };
    driverAnimRef.current = requestAnimationFrame(step);
  };

  // Centres on a point, then shifts so it lands at focusY of the map height
  // (keeps the pin above a bottom sheet instead of hidden beneath it).
  const focusOn = (map: any, G: any, pos: LatLng, animate: boolean) => {
    const apply = () => {
      const h = containerRef.current?.clientHeight ?? 0;
      const offset = h * (0.5 - focusY);
      if (offset) map.panBy(0, offset);
    };
    if (animate) map.panTo(pos); else map.setCenter(pos);
    G.event.addListenerOnce(map, 'idle', apply);
  };

  // Creates the pickup marker (draggable when the screen lets the rider adjust it).
  const buildOriginMarker = (G: any, map: any, pos: LatLng) => {
    if (draggablePickup && onPickupChange) {
      const pickupDiv = document.createElement('div');
      pickupDiv.innerHTML = `<div style="width:22px;height:22px;border-radius:50%;background:#00A082;border:3px solid white;box-shadow:0 2px 10px rgba(0,160,130,0.5);cursor:grab"></div>`;
      try {
        const m = new G.marker.AdvancedMarkerElement({ position: pos, map, content: pickupDiv, gmpDraggable: true });
        m.addListener('dragend', (e: any) => onPickupChange({ lat: e.latLng.lat(), lng: e.latLng.lng() }));
        originMarkerRef.current = m;
      } catch {
        const m = new G.Marker({ position: pos, map, draggable: true });
        m.addListener('dragend', () => {
          const p = m.getPosition();
          if (p) onPickupChange({ lat: p.lat(), lng: p.lng() });
        });
        originMarkerRef.current = m;
      }
    } else {
      originMarkerRef.current = makeMarker(G, map, pos, '#00A082', 16);
    }
  };

  const fetchRoute = useCallback(async () => {
    const G = (window as any).google?.maps;
    const map = mapRef.current;
    const org = originRef.current;
    const dst = destRef.current;
    const navStart = navigationStartRef.current;
    const navDst = navigationDestinationRef.current;
    const routeOrigin = navStart ?? org;
    const routeDestination = navDst ?? dst;
    if (!G || !map || !routeOrigin || !routeDestination) return;

    try {
      // Use the modern Routes library so motorcycle trips use Google's
      // motorized TWO_WHEELER routing rather than ordinary car directions.
      const { Route } = await G.importLibrary('routes');
      const travelMode = vehicleType?.toUpperCase() === 'BIKE' ? 'TWO_WHEELER' : 'DRIVE';
      const result = await Route.computeRoutes({
        origin: { lat: routeOrigin.lat, lng: routeOrigin.lng },
        destination: { lat: routeDestination.lat, lng: routeDestination.lng },
        travelMode,
        routingPreference: 'TRAFFIC_AWARE',
        fields: ['path', 'distanceMeters', 'durationMillis', 'staticDurationMillis', 'viewport', 'warnings'],
      });
      const route = result?.routes?.[0];
      if (!route?.path?.length) throw new Error('Google returned no road route');

      routePolylinesRef.current.forEach(line => line.setMap(null));
      if (routeDrawRef.current) cancelAnimationFrame(routeDrawRef.current);
      const routeKey = `${routeOrigin.lat.toFixed(4)},${routeOrigin.lng.toFixed(4)}>${routeDestination.lat.toFixed(4)},${routeDestination.lng.toFixed(4)}`;
      const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const fullPath = route.path.map((p: any) => ({ lat: Number(p.lat), lng: Number(p.lng) }));
      if (!reduced && drawnRouteKeyRef.current !== routeKey && fullPath.length > 3 && !navStart) {
        // First time this trip's route appears: it draws itself from pickup to destination.
        drawnRouteKeyRef.current = routeKey;
        const line = new G.Polyline({ map, path: [fullPath[0]], strokeColor: '#00A082', strokeWeight: 5, strokeOpacity: 0.92 });
        routePolylinesRef.current = [line];
        const t0 = performance.now();
        const total = 1100;
        const tick = (now: number) => {
          const k = Math.min(1, (now - t0) / total);
          const eased = 1 - Math.pow(1 - k, 3);
          line.setPath(fullPath.slice(0, Math.max(2, Math.ceil(eased * fullPath.length))));
          routeDrawRef.current = k < 1 ? requestAnimationFrame(tick) : null;
        };
        routeDrawRef.current = requestAnimationFrame(tick);
      } else {
        drawnRouteKeyRef.current = routeKey;
        routePolylinesRef.current = route.createPolylines({
          polylineOptions: { strokeColor: '#00A082', strokeWeight: 5, strokeOpacity: 0.92 },
        });
        routePolylinesRef.current.forEach(line => line.setMap(map));
      }

      // Store Google Maps LatLng objects because route-deviation checks use
      // lat()/lng() accessors.
      routePathRef.current = route.path.map((point: any) =>
        new G.LatLng(Number(point.lat), Number(point.lng)),
      );
      offRouteCountRef.current = 0;

      const distanceMeters = Number(route.distanceMeters ?? 0);
      const durationMillis = Number(route.durationMillis ?? 0);
      if (onRouteInfo && distanceMeters > 0 && durationMillis > 0) {
        onRouteInfo({
          distanceText: `${(distanceMeters / 1000).toFixed(1)} km`,
          durationText: `~${Math.max(1, Math.ceil(durationMillis / 60000))} min`,
        });
      }

      const bounds = new G.LatLngBounds();
      routePathRef.current.forEach((point: any) => bounds.extend(point));
      const drv = driverRef.current;
      if (drv) bounds.extend(new G.LatLng(drv.lat, drv.lng));
      map.fitBounds(bounds, { top: 60, bottom: 60, left: 30, right: 30 });
    } catch (error) {
      routePolylinesRef.current.forEach(line => line.setMap(null));
      routePolylinesRef.current = [];
      routePathRef.current = [];
      offRouteCountRef.current = 0;
      onRouteDeviation?.(null);
      onRouteInfo?.(null);
      // Do not draw a straight line and present it as a road route.
      console.warn('[Zana map] Road route unavailable:', error instanceof Error ? error.message : 'Unknown routing error');
    }
  }, [onRouteInfo, onRouteDeviation, vehicleType]);

  // Init map once. Surface configuration/authentication failures instead
  // of leaving an unexplained blank map or an unhandled promise rejection.
  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps().then(() => {
      if (cancelled || !containerRef.current || initDone.current) return;
      initDone.current = true;
      const G = (window as any).google.maps;

      const center = originRef.current ?? driverPosition ?? { lat: -1.9536, lng: 30.0605 };
      mapRef.current = new G.Map(containerRef.current, {
        center, zoom: 14,
        mapId: 'zana_customer_map',
        disableDefaultUI: true,
        gestureHandling: gestureHandling ?? (draggablePickup || onMapClick ? 'greedy' : 'none'),
      });

      // Markers
      if (originRef.current) {
        buildOriginMarker(G, mapRef.current, originRef.current);
        focusOn(mapRef.current, G, originRef.current, false);
      }
      if (destination) destMarkerRef.current = makeMarker(G, mapRef.current, destination, '#E6A82E', 16);

      // Driver vehicle
      if (driverPosition) {
        const div = buildDriverEl();
        try { driverMarkerRef.current = new G.marker.AdvancedMarkerElement({ position: driverPosition, map: mapRef.current, content: div }); }
        catch { driverMarkerRef.current = new G.Marker({ position: driverPosition, map: mapRef.current }); }
        driverShownRef.current = { lat: driverPosition.lat, lng: driverPosition.lng };
      }

      // Let destination search select a point on the existing map.
      if (mapClickRef.current) {
        mapRef.current.addListener('click', (event: any) => {
          const point = event?.latLng;
          if (point) {
            mapRef.current.panTo(point);
            mapClickRef.current?.({ lat: point.lat(), lng: point.lng() });
          }
        });
      }
      // Fetch initial route
      fetchRoute();
    }).catch((error) => {
      if (cancelled) return;
      console.error('[Zana map] Google Maps failed to initialize:', error);
      setMapError(
        'Map unavailable. Please check the Google Maps key and website restrictions.',
      );
    });

    return () => {
      cancelled = true;
      clearTimeout(routeTimerRef.current);
    };
  }, []);

  // Live driver marker update — smooth animation
  useEffect(() => {
    if (!driverPosition) return;
    const G = (window as any).google?.maps;
    const map = mapRef.current;
    if (!G || !map) return;

    const pos = { lat: driverPosition.lat, lng: driverPosition.lng };

    if (onRouteDeviation && routePathRef.current.length > 1) {
      const distanceMeters = distanceToRouteMeters(pos, routePathRef.current);
      if (distanceMeters != null) {
        const isFar = distanceMeters > 150;
        offRouteCountRef.current = isFar ? offRouteCountRef.current + 1 : 0;
        onRouteDeviation({ offRoute: offRouteCountRef.current >= 2, distanceMeters });
      }
    }

    if (!driverMarkerRef.current) {
      const div = buildDriverEl();
      try { driverMarkerRef.current = new G.marker.AdvancedMarkerElement({ position: pos, map, content: div }); }
      catch { driverMarkerRef.current = new G.Marker({ position: pos, map }); }
      driverShownRef.current = pos;
    } else {
      glideDriverTo(pos);
    }
  }, [driverPosition?.lat, driverPosition?.lng, onRouteDeviation]);

  useEffect(() => () => { if (driverAnimRef.current) cancelAnimationFrame(driverAnimRef.current); }, []);

  // Arrival: drop + pulse the pickup pin once when the driver arrives.
  useEffect(() => {
    if (!arrived) return;
    const el: HTMLElement | undefined = originMarkerRef.current?.content;
    if (!el || !el.classList) return;
    el.style.position = 'relative';
    el.classList.remove('zm-pin-arrived');
    void el.offsetWidth;
    el.classList.add('zm-pin-arrived');
  }, [arrived]);

  // Nearby driver markers (search screen)
  useEffect(() => {
    const G = (window as any).google?.maps;
    const map = mapRef.current;
    if (!G || !map || !nearbyDrivers) return;
    nearbyMarkersRef.current.forEach(m => { try { m.map = null; } catch { m.setMap(null); } });
    nearbyMarkersRef.current = nearbyDrivers.map(d => {
      const div = document.createElement('div');
      div.innerHTML = `<div style="width:12px;height:12px;border-radius:50%;background:#00A082;border:2px solid white;opacity:0.8"></div>`;
      try { return new G.marker.AdvancedMarkerElement({ position: d, map, content: div }); }
      catch { return new G.Marker({ position: d, map }); }
    });
  }, [nearbyDrivers]);

  // Follow the pickup: when a live position arrives (or changes) after the map
  // has loaded, move/create the marker and recentre. Remove it if it's cleared.
  useEffect(() => {
    const G = (window as any).google?.maps;
    const map = mapRef.current;
    if (!G || !map || !initDone.current) return;
    const m = originMarkerRef.current;
    if (!origin) {
      if (m) { try { m.map = null; } catch { m.setMap?.(null); } originMarkerRef.current = null; }
      return;
    }
    if (!m) buildOriginMarker(G, map, origin);
    else { try { m.position = origin; } catch { m.setPosition?.(origin); } }
    focusOn(map, G, origin, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin?.lat, origin?.lng]);

  // Re-fetch the Google route whenever the trip endpoints or live navigation start changes.
  useEffect(() => {
    if (!initDone.current) return;
    clearTimeout(routeTimerRef.current);
    routeTimerRef.current = setTimeout(fetchRoute, 300);
  }, [origin?.lat, origin?.lng, destination?.lat, destination?.lng, navigationDestination?.lat, navigationDestination?.lng, fetchRoute]);

  // During an active trip, keep the customer's route aligned to the driver's latest
  // GPS position so the customer can compare the vehicle with Google's recommended route.
  useEffect(() => {
    if (!navigationStart || !navigationDestination || !initDone.current) return;
    const timer = setInterval(fetchRoute, 15000);
    return () => clearInterval(timer);
  }, [navigationStart?.lat, navigationStart?.lng, navigationDestination?.lat, navigationDestination?.lng, fetchRoute]);

  return (
    <div style={{ position: 'relative', width: '100%', height }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      {mapError && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'absolute', inset: 0, zIndex: 3,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 20, textAlign: 'center',
            background: '#f3f6f5', color: '#52615a',
            fontSize: 13, lineHeight: 1.5,
          }}
        >
          {mapError}
        </div>
      )}
      {vehicleType?.toUpperCase() === 'BIKE' && destination && (
        <div
          role="note"
          style={{
            position: 'absolute', left: 10, bottom: 10, zIndex: 2,
            maxWidth: 'calc(100% - 20px)', padding: '6px 9px',
            borderRadius: 9, background: 'rgba(255,255,255,.94)',
            color: '#52615a', fontSize: 10, lineHeight: 1.35,
            boxShadow: '0 1px 5px rgba(0,0,0,.14)',
          }}
        >
          Motorcycle routes are in beta. Follow local road signs and restrictions.
        </div>
      )}
      <style>{`@keyframes zpulse{0%,100%{transform:scale(1);opacity:0.3}50%{transform:scale(2.5);opacity:0}}`}</style>
    </div>
  );
}
