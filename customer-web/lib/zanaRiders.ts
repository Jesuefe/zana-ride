'use client';

import { useEffect, useState } from 'react';
import { api } from './api/client';

type Dot = { lat: number; lng: number; id: string };

/** Anonymous dots for Zana riders near a point. Only a rounded position, never a name or id. */
export function useNearbyRiders(center: { lat: number; lng: number } | null | undefined): Dot[] {
  const [dots, setDots] = useState<Dot[]>([]);
  const lat = center?.lat, lng = center?.lng;
  useEffect(() => {
    if (lat == null || lng == null) return;
    let stop = false;
    const pull = async () => {
      if (stop || document.hidden) return;
      try {
        const fc = await api.get<any>(`/maps/riders?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}&radiusKm=2`);
        if (stop || !fc?.features) return;
        setDots(fc.features.map((f: any, i: number) => ({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], id: String(i) })));
      } catch { /* a bonus layer: ignore failures */ }
    };
    void pull();
    const t = setInterval(pull, 10000);
    return () => { stop = true; clearInterval(t); };
  }, [lat != null ? lat.toFixed(3) : null, lng != null ? lng.toFixed(3) : null]);
  return dots;
}

/**
 * While a ride is in progress, report speed and position anonymously so Zana can see where traffic is slow.
 * Runs only during the ride, at most once every 10 seconds, and stores no identity.
 */
export function useRideTrafficProbe(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !navigator.geolocation) return;
    let last = 0;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        const sp = pos.coords.speed;
        if (now - last < 10000 || sp == null || Number.isNaN(sp)) return;
        last = now;
        api.post('/maps/probe', { lat: pos.coords.latitude, lng: pos.coords.longitude, speed: sp }).catch(() => {});
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active]);
}
