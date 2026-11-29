'use client';
import { useEffect, useRef, useState } from 'react';
import { api } from './api/client';

export type SurgeZone = {
  id: string; name: string; level: 'MAIN' | 'MINI';
  boundary: any; centre: { lat: number; lng: number };
  multiplier: number; label: string | null; raining: boolean;
};

// Colour steps drivers can read at a glance: amber → orange → red.
export function surgeColour(m: number) {
  if (m >= 1.5) return '#DC2626';
  if (m >= 1.3) return '#EA580C';
  return '#F59E0B';
}

function rings(boundary: any): number[][][] {
  if (!boundary) return [];
  if (boundary.type === 'Polygon') return [boundary.coordinates?.[0] ?? []];
  if (boundary.type === 'MultiPolygon') return (boundary.coordinates ?? []).map((p: any) => p?.[0] ?? []);
  return [];
}

/**
 * Polls GET /surge/map every minute and paints boosted zones on the given
 * Google map. Returns the zone list for the "Busy areas" sheet.
 */
export function useSurgeMap(map: any, serviceType: string | undefined, visible: boolean) {
  const [zones, setZones] = useState<SurgeZone[]>([]);
  const shapes = useRef<any[]>([]);

  useEffect(() => {
    if (!serviceType) return;
    let stop = false;
    const load = () => api.get<{ zones: SurgeZone[] }>(`/surge/map?serviceType=${serviceType}`)
      .then(r => { if (!stop) setZones(r.zones ?? []); })
      .catch(() => {});
    load();
    const id = setInterval(load, 60_000);
    return () => { stop = true; clearInterval(id); };
  }, [serviceType]);

  useEffect(() => {
    shapes.current.forEach(s => s.setMap(null));
    shapes.current = [];
    const G = (window as any).google?.maps;
    if (!map || !G || !visible) return;
    for (const z of zones) {
      if (z.multiplier <= 1) continue;
      const colour = surgeColour(z.multiplier);
      for (const ring of rings(z.boundary)) {
        if (ring.length < 3) continue;
        shapes.current.push(new G.Polygon({
          map, paths: ring.map(([lng, lat]) => ({ lat, lng })),
          strokeColor: colour, strokeOpacity: 0.8, strokeWeight: 1.5,
          fillColor: colour, fillOpacity: z.level === 'MINI' ? 0.32 : 0.2,
          clickable: false, zIndex: z.level === 'MINI' ? 3 : 2,
        }));
      }
      const pill = document.createElement('div');
      pill.textContent = `×${z.multiplier.toFixed(1)}${z.raining ? ' ☔' : ''}`;
      pill.style.cssText = `background:${colour};color:#fff;font:700 12px system-ui;padding:3px 8px;border-radius:999px;box-shadow:0 1px 4px rgba(0,0,0,.25);white-space:nowrap`;
      const Overlay = class extends G.OverlayView {
        onAdd() { this.getPanes().overlayLayer.appendChild(pill); }
        draw() {
          const p = this.getProjection().fromLatLngToDivPixel(new G.LatLng(z.centre.lat, z.centre.lng));
          if (p) { pill.style.position = 'absolute'; pill.style.left = `${p.x - pill.offsetWidth / 2}px`; pill.style.top = `${p.y - 10}px`; }
        }
        onRemove() { pill.remove(); }
      };
      const o = new Overlay(); o.setMap(map); shapes.current.push(o);
    }
    return () => { shapes.current.forEach(s => s.setMap(null)); shapes.current = []; };
  }, [map, zones, visible]);

  return zones.filter(z => z.multiplier > 1);
}
