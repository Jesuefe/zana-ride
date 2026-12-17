import 'maplibre-gl/dist/maplibre-gl.css';
import { zanaStyle } from './zanaStyle';

/** Zana Maps for the admin dashboard: MapLibre with our own OpenStreetMap tiles. No Google key needed. */
const API = 'https://zana.ajumalink.com/api/v1';

export type LatLng = { lat: number; lng: number };

export async function createZanaMap(el: HTMLElement, center: LatLng, zoom: number): Promise<{ map: any; lib: any }> {
  const ok = await fetch(`${API}/maps/health`, { cache: 'no-store' }).then((r) => r.ok).catch(() => false);
  if (!ok) throw new Error('Zana Maps tile server is not responding. Check Zana Maps → System health.');
  const ml: any = await import('maplibre-gl');
  const lib = ml.default ?? ml;
  // Load the worker from our own site: bundlers can break MapLibre's default worker path.
  lib.setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.mjs`);
  // MapLibre's CSS forces `position: relative` on its container, which would collapse an
  // absolutely positioned element, so the map gets its own full-size child.
  const box = document.createElement('div');
  box.style.cssText = 'width:100%;height:100%';
  el.replaceChildren(box);
  const map = new lib.Map({
    container: box,
    style: zanaStyle(`${API}/maps/tiles`, `${window.location.origin}/fonts`, false),
    center: [center.lng, center.lat],
    zoom,
    attributionControl: { compact: true },
  });
  map.addControl(new lib.NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new lib.FullscreenControl(), 'top-right');
  return { map, lib };
}

export type Dot = {
  move(pos: LatLng): void;
  style(color: string, size: number): void;
  text(label: string, color?: string): void;
  title(value: string): void;
  popup(html: string): void;
  remove(): void;
};

/** A round map marker with an optional caption, popup and click handler. */
export function addDot(lib: any, map: any, pos: LatLng, opts: { color: string; size: number; title?: string; zIndex?: number; onClick?: () => void; draggable?: boolean; onDragEnd?: (p: LatLng) => void }): Dot {
  const root = document.createElement('div');
  root.style.cssText = `cursor:pointer;z-index:${opts.zIndex ?? 1}`;
  const dot = document.createElement('div');
  const caption = document.createElement('div');
  caption.style.cssText = 'position:absolute;top:100%;left:50%;transform:translateX(-50%);white-space:nowrap;font-size:12px;font-weight:700;text-shadow:0 0 3px #fff,0 0 3px #fff;pointer-events:none';
  root.append(dot, caption);
  const paint = (color: string, size: number) => {
    dot.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)`;
  };
  paint(opts.color, opts.size);
  if (opts.title) root.title = opts.title;
  if (opts.onClick) root.addEventListener('click', opts.onClick);
  const marker = new lib.Marker({ element: root, draggable: !!opts.draggable }).setLngLat([pos.lng, pos.lat]).addTo(map);
  if (opts.onDragEnd) marker.on('dragend', () => { const p = marker.getLngLat(); opts.onDragEnd!({ lat: p.lat, lng: p.lng }); });
  return {
    move: (p) => { marker.setLngLat([p.lng, p.lat]); },
    style: paint,
    text: (label, color) => { caption.textContent = label; if (color) caption.style.color = color; },
    title: (value) => { root.title = value; },
    popup: (html) => { if (!marker.getPopup()) marker.setPopup(new lib.Popup({ offset: 14 })); marker.getPopup().setHTML(html); },
    remove: () => { marker.remove(); },
  };
}
