import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { createHmac, randomBytes } from 'crypto';
import { Seg, addObs, decodePolyline6, distM, prune, stateOf, trafficDelay } from './traffic.engine';

type Bucket = { n: number; sum: number; max: number };

/** ~110 m grid cell id for a coordinate. */
export function trafficCell(lat: number, lng: number): string {
  return `${Math.round(lat * 1000)}:${Math.round(lng * 1000)}`;
}

/** Day of week (0=Sunday) and hour in Kigali time (UTC+2, no daylight saving). */
export function kigaliSlot(now = Date.now()): { dow: number; hour: number } {
  const k = new Date(now + 2 * 3600 * 1000);
  return { dow: k.getUTCDay(), hour: k.getUTCHours() };
}

/** Speed in km/h between two GPS pings, or null when the pair is not usable. */
export function speedBetween(a: { lat: number; lng: number; at: number }, b: { lat: number; lng: number; at: number }): number | null {
  const dt = (b.at - a.at) / 1000;
  if (dt < 2 || dt > 40) return null;
  const R = 6371000, rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  const m = 2 * R * Math.asin(Math.sqrt(h));
  const kmh = (m / dt) * 3.6;
  return kmh > 130 ? null : kmh;
}

/**
 * Collects anonymous speed samples from moving drivers and from customers during a ride.
 * Samples are summed in memory and written once a minute, so it adds almost no load.
 */
@Injectable()
export class TrafficService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Traffic');
  private timer?: NodeJS.Timeout;
  private buf = new Map<string, Bucket>();

  // ---- live road-segment traffic (driver GPS only, raw pings live in memory for ~2 minutes and are never stored) ----
  private salt = randomBytes(16);
  private saltDay = new Date().getUTCDate();
  private traces = new Map<string, { lat: number; lng: number; at: number }[]>();
  private segs = new Map<string, Seg>();
  private hist = new Map<string, { n: number; sum: number; free: number; way: string }>();
  private processing = false;
  private lastPurge = 0;
  private stats = { pings: 0, rejected: 0, matched: 0, failed: 0, lastRun: 0 };
  private valhalla = (process.env.VALHALLA_URL || '').replace(/\/$/, '');

  constructor(private prisma: PrismaService) {}

  private timer2?: NodeJS.Timeout;
  onModuleInit() {
    this.timer = setInterval(() => void this.flush(), 60_000); this.timer.unref?.();
    this.timer2 = setInterval(() => void this.process(), 30_000); this.timer2.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); if (this.timer2) clearInterval(this.timer2); void this.flush(); }

  record(lat: number, lng: number, speedKmh: number) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(speedKmh)) return;
    if (lat < -3 || lat > -0.5 || lng < 28.5 || lng > 31) return; // Rwanda only
    if (speedKmh < 3 || speedKmh > 130) return; // standing still is waiting, not traffic
    const { dow, hour } = kigaliSlot();
    const key = `${trafficCell(lat, lng)}|${dow}|${hour}`;
    const b = this.buf.get(key) ?? { n: 0, sum: 0, max: 0 };
    b.n += 1; b.sum += speedKmh; b.max = Math.max(b.max, speedKmh);
    this.buf.set(key, b);
    if (this.buf.size > 5000) void this.flush(); // safety valve
  }

  async flush() {
    try { await this.flushHistory(); } catch (e: any) { this.log.warn(`history flush failed: ${String(e?.message ?? e).slice(0, 160)}`); }
    if (!this.buf.size) return;
    const batch = this.buf;
    this.buf = new Map();
    try {
      for (const [key, b] of batch) {
        const [cell, dow, hour] = key.split('|');
        await this.prisma.$executeRaw(Prisma.sql`
          INSERT INTO "TrafficCell" ("cell","dow","hour","samples","speedSum","speedMax","updatedAt")
          VALUES (${cell}, ${Number(dow)}, ${Number(hour)}, ${b.n}, ${b.sum}, ${b.max}, NOW())
          ON CONFLICT ("cell","dow","hour") DO UPDATE SET
            "samples" = "TrafficCell"."samples" + EXCLUDED."samples",
            "speedSum" = "TrafficCell"."speedSum" + EXCLUDED."speedSum",
            "speedMax" = GREATEST("TrafficCell"."speedMax", EXCLUDED."speedMax"),
            "updatedAt" = NOW()`);
      }
    } catch (e: any) {
      this.log.warn(`flush failed: ${String(e?.message ?? e).slice(0, 160)}`);
    }
  }

  /** Anonymous, daily-rotating label for a driver. The same driver cannot be followed from one day to the next. */
  private pseudo(driverId: string): string {
    const day = new Date().getUTCDate();
    if (day !== this.saltDay) { this.salt = randomBytes(16); this.saltDay = day; }
    return createHmac('sha256', this.salt).update(driverId).digest('hex').slice(0, 12);
  }

  /** Receives one driver GPS ping. Bad readings are dropped here. */
  ingest(driverId: string, p: { lat: number; lng: number; accuracy?: number | null }) {
    this.stats.pings++;
    const { lat, lng } = p;
    const acc = p.accuracy;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -3 || lat > -0.5 || lng < 28.5 || lng > 31 || (acc != null && (acc > 40 || acc < 0))) { this.stats.rejected++; return; }
    const id = this.pseudo(driverId);
    const now = Date.now();
    const arr = (this.traces.get(id) ?? []).filter((x) => now - x.at < 120_000);
    const last = arr[arr.length - 1];
    if (last && now - last.at < 2000) return;
    if (last && distM(last.lat, last.lng, lat, lng) / Math.max((now - last.at) / 1000, 1) * 3.6 > 130) { this.stats.rejected++; return; } // GPS jump
    arr.push({ lat, lng, at: now });
    this.traces.set(id, arr.slice(-8));
    if (this.traces.size > 3000) this.traces.clear(); // safety valve
  }

  /** Every 30 s: snap each moving driver's recent trace to roads and record a speed per road segment. */
  async process() {
    if (this.processing || !this.valhalla) return;
    this.processing = true;
    const now = Date.now();
    this.stats.lastRun = now;
    try {
      let budget = 40;
      for (const [who, pts] of this.traces) {
        if (budget <= 0) break;
        const fresh = pts.filter((x) => now - x.at < 120_000);
        if (fresh.length < 4) { if (!fresh.length) this.traces.delete(who); continue; }
        let path = 0;
        for (let i = 1; i < fresh.length; i++) path += distM(fresh[i - 1].lat, fresh[i - 1].lng, fresh[i].lat, fresh[i].lng);
        if (path < 60) continue; // not really moving
        budget--;
        try {
          const r = await fetch(`${this.valhalla}/trace_attributes`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(4000),
            body: JSON.stringify({
              shape: fresh.map((x) => ({ lat: x.lat, lon: x.lng })), costing: 'motor_scooter', shape_match: 'map_snap',
              trace_options: { search_radius: 30, gps_accuracy: 15 },
              filters: { attributes: ['edge.id', 'edge.way_id', 'edge.speed', 'edge.names', 'edge.begin_shape_index', 'edge.end_shape_index', 'shape', 'matched.type', 'matched.edge_index'], action: 'include' },
            }),
          });
          if (!r.ok) { this.stats.failed++; continue; }
          const j: any = await r.json();
          this.consume(who, fresh, j, now);
          this.stats.matched++;
        } catch { this.stats.failed++; }
        this.traces.set(who, fresh.slice(-1)); // keep only the latest point; used pings are gone
      }
      for (const [id, seg] of this.segs) { prune(seg, now); if (!seg.obs.length) this.segs.delete(id); }
      if (this.segs.size > 6000) this.segs.clear();
    } finally { this.processing = false; }
  }

  private consume(who: string, pts: { lat: number; lng: number; at: number }[], j: any, now: number) {
    const shape = typeof j.shape === 'string' ? decodePolyline6(j.shape) : [];
    const mp = j.matched_points ?? [], edges = j.edges ?? [];
    const { dow, hour } = kigaliSlot(now);
    for (let i = 1; i < pts.length && i < mp.length; i++) {
      const m = mp[i];
      if (!m || m.type === 'unmatched' || m.edge_index == null) continue;
      const e = edges[m.edge_index];
      if (!e || e.id == null) continue;
      const dt = (pts[i].at - pts[i - 1].at) / 1000;
      const d = distM(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);
      if (dt < 2 || dt > 40 || d < 8) continue;
      const kmh = (d / dt) * 3.6;
      const id = String(e.id);
      let seg = this.segs.get(id);
      if (!seg) {
        seg = { id, wayId: String(e.way_id ?? ''), name: Array.isArray(e.names) ? e.names[0] ?? '' : '', freeKmh: Number(e.speed) || 25, geom: shape.slice(e.begin_shape_index ?? 0, (e.end_shape_index ?? 0) + 1), obs: [] };
        this.segs.set(id, seg);
      }
      if (!addObs(seg, { who, kmh, at: pts[i].at })) continue;
      const hk = `${id}|${dow}|${hour}`;
      const h = this.hist.get(hk) ?? { n: 0, sum: 0, free: seg.freeKmh, way: seg.wayId };
      h.n++; h.sum += kmh; this.hist.set(hk, h);
    }
  }

  /** Traffic layer for the map: colour per road segment near a point. Grey means too little recent data, never "clear". */
  layer(lat: number, lng: number, radiusKm: number) {
    const now = Date.now();
    const dLat = radiusKm / 111, dLng = radiusKm / (111 * Math.max(Math.cos((lat * Math.PI) / 180), 0.2));
    const features: any[] = [];
    for (const seg of this.segs.values()) {
      if (seg.geom.length < 2) continue;
      const [gLng, gLat] = seg.geom[0];
      if (Math.abs(gLat - lat) > dLat || Math.abs(gLng - lng) > dLng) continue;
      const st = stateOf(seg, now);
      if (st.samples === 0) continue;
      features.push({ type: 'Feature', properties: { c: st.color, k: st.kmh == null ? null : Math.round(st.kmh), n: st.drivers, name: seg.name }, geometry: { type: 'LineString', coordinates: seg.geom } });
      if (features.length >= 400) break;
    }
    return { type: 'FeatureCollection', features };
  }

  /** Extra seconds from confirmed slow traffic on a route (0 when we have no confirmed data). */
  delayFor(route: [number, number][], baseSec: number): number {
    if (!this.segs.size) return 0;
    try { return trafficDelay(route, baseSec, [...this.segs.values()], Date.now()); } catch { return 0; }
  }

  health() {
    return { segments: this.segs.size, tracking: this.traces.size, ...this.stats, valhalla: !!this.valhalla };
  }

  private async flushHistory() {
    if (!this.hist.size) return;
    const batch = this.hist; this.hist = new Map();
    for (const [key, h] of batch) {
      const [seg, dow, hour] = key.split('|');
      await this.prisma.$executeRaw(Prisma.sql`
        INSERT INTO "TrafficSegmentHour" ("segId","dow","hour","wayId","freeKmh","samples","speedSum","updatedAt")
        VALUES (${seg}, ${Number(dow)}, ${Number(hour)}, ${h.way}, ${h.free}, ${h.n}, ${h.sum}, NOW())
        ON CONFLICT ("segId","dow","hour") DO UPDATE SET
          "samples" = "TrafficSegmentHour"."samples" + EXCLUDED."samples",
          "speedSum" = "TrafficSegmentHour"."speedSum" + EXCLUDED."speedSum",
          "updatedAt" = NOW()`);
    }
    // retention: aggregated history older than 180 days is deleted, checked once a day
    if (Date.now() - this.lastPurge > 24 * 3600 * 1000) {
      this.lastPurge = Date.now();
      await this.prisma.$executeRaw(Prisma.sql`DELETE FROM "TrafficSegmentHour" WHERE "updatedAt" < NOW() - INTERVAL '180 days'`);
      await this.prisma.$executeRaw(Prisma.sql`DELETE FROM "TrafficCell" WHERE "updatedAt" < NOW() - INTERVAL '180 days'`);
    }
  }
}
