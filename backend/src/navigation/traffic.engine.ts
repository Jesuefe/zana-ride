/**
 * Zana Live Traffic: pure logic (no I/O) so it can be tested on its own.
 * Observations come only from Zana drivers, already matched to a road segment.
 */

export type Obs = { who: string; kmh: number; at: number };
export type Seg = { id: string; wayId: string; name: string; freeKmh: number; geom: [number, number][]; obs: Obs[] };
export type TrafficColor = 'green' | 'yellow' | 'orange' | 'red' | 'grey';
export type SegState = { color: TrafficColor; confidence: number; kmh: number | null; drivers: number; samples: number };

export const WINDOW_MS = 10 * 60 * 1000; // observations older than this no longer count
export const KEEP_MS = 15 * 60 * 1000; // and are deleted after this
export const MIN_DRIVERS = 2; // one driver crawling is not a traffic jam
export const MIN_SAMPLES = 3;
const HALF_LIFE_MS = 4 * 60 * 1000;
const DEDUPE_MS = 30 * 1000; // one driver counts once per 30 s on a segment

/** Decode a Valhalla encoded polyline (6 decimals) into [lng, lat] pairs. */
export function decodePolyline6(str: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const axis of [0, 1]) {
      let shift = 0, result = 0, b: number;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += d; else lng += d;
    }
    out.push([lng / 1e6, lat / 1e6]);
  }
  return out;
}

export function colorForRatio(ratio: number): TrafficColor {
  if (ratio >= 0.75) return 'green';
  if (ratio >= 0.5) return 'yellow';
  if (ratio >= 0.3) return 'orange';
  return 'red';
}

/** Adds one observation, rejecting impossible speeds and duplicate counts. Returns true when stored. */
export function addObs(seg: Seg, o: Obs): boolean {
  if (!Number.isFinite(o.kmh) || o.kmh < 3 || o.kmh > 110) return false;
  const last = [...seg.obs].reverse().find((x) => x.who === o.who);
  if (last && o.at - last.at < DEDUPE_MS) return false;
  seg.obs.push(o);
  return true;
}

export function prune(seg: Seg, now: number) {
  seg.obs = seg.obs.filter((o) => now - o.at <= KEEP_MS);
}

export function stateOf(seg: Seg, now: number): SegState {
  const recent = seg.obs.filter((o) => now - o.at <= WINDOW_MS);
  const drivers = new Set(recent.map((o) => o.who)).size;
  if (!recent.length) return { color: 'grey', confidence: 0, kmh: null, drivers: 0, samples: 0 };
  let w = 0, s = 0;
  for (const o of recent) { const k = Math.pow(0.5, (now - o.at) / HALF_LIFE_MS); w += k; s += k * o.kmh; }
  const kmh = s / w;
  const confidence = Math.min(1, drivers / 3) * Math.min(1, recent.length / 5);
  // too little evidence: show grey, never a colour
  if (drivers < MIN_DRIVERS || recent.length < MIN_SAMPLES) return { color: 'grey', confidence, kmh, drivers, samples: recent.length };
  return { color: colorForRatio(kmh / Math.max(seg.freeKmh, 10)), confidence, kmh, drivers, samples: recent.length };
}

const rad = (d: number) => (d * Math.PI) / 180;
export function distM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLng - aLng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** Adds points along long straight pieces so a nearby route point always finds its segment. */
export function densify(geom: [number, number][], stepM = 15): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < geom.length; i++) {
    out.push(geom[i]);
    if (i === geom.length - 1) break;
    const [aLng, aLat] = geom[i], [bLng, bLat] = geom[i + 1];
    const n = Math.floor(distM(aLat, aLng, bLat, bLng) / stepM);
    for (let k = 1; k <= n; k++) out.push([aLng + ((bLng - aLng) * k) / (n + 1), aLat + ((bLat - aLat) * k) / (n + 1)]);
  }
  return out;
}

const cellKey = (lat: number, lng: number) => `${Math.round(lat * 2000)}:${Math.round(lng * 2000)}`; // ~55 m

/**
 * Extra seconds a route will take because of confirmed slow segments it overlaps.
 * Only colour-confirmed (not grey) segments slower than 75% of free flow count. Capped at +150% of the base time.
 */
export function trafficDelay(route: [number, number][], baseSec: number, segs: Seg[], now: number): number {
  const slow: { seg: Seg; kmh: number }[] = [];
  for (const seg of segs) {
    const st = stateOf(seg, now);
    if (st.color === 'grey' || st.kmh == null) continue;
    if (st.kmh < seg.freeKmh * 0.75) slow.push({ seg, kmh: st.kmh });
  }
  if (!slow.length || route.length < 2) return 0;
  const idx = new Map<string, number[]>();
  const dense = slow.map((s) => densify(s.seg.geom));
  dense.forEach((g, si) => g.forEach(([lng, lat]) => { const k = cellKey(lat, lng); const a = idx.get(k); if (a) { if (!a.includes(si)) a.push(si); } else idx.set(k, [si]); }));
  const overlap = new Map<number, number>();
  for (let i = 1; i < route.length; i++) {
    const [aLng, aLat] = route[i - 1], [bLng, bLat] = route[i];
    const mLat = (aLat + bLat) / 2, mLng = (aLng + bLng) / 2;
    const len = distM(aLat, aLng, bLat, bLng);
    const cand = idx.get(cellKey(mLat, mLng));
    if (!cand) continue;
    let best = -1, bestD = 25;
    for (const si of cand) for (const [gLng, gLat] of dense[si]) { const d = distM(mLat, mLng, gLat, gLng); if (d < bestD) { bestD = d; best = si; } }
    if (best >= 0) overlap.set(best, (overlap.get(best) ?? 0) + len);
  }
  let delay = 0;
  for (const [si, m] of overlap) {
    const { seg, kmh } = slow[si];
    delay += (m / 1000) * (3600 / kmh - 3600 / Math.max(seg.freeKmh, 10));
  }
  return Math.max(0, Math.min(delay, baseSec * 1.5));
}
