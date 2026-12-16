import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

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

  constructor(private prisma: PrismaService) {}

  onModuleInit() { this.timer = setInterval(() => void this.flush(), 60_000); this.timer.unref?.(); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); void this.flush(); }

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
}
