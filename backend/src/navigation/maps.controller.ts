import { Body, Controller, Get, Logger, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { TrafficService } from './traffic.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';

export type PlaceFeature = { type: 'Feature'; properties: { id: string; name: string; kind: string; open: boolean }; geometry: { type: 'Point'; coordinates: [number, number] } };

/** Zana merchants and their branches as map points (GeoJSON). Only approved, location-verified businesses are shown. */
export function toPlaceFeatures(merchants: any[], branches: any[]): { type: 'FeatureCollection'; features: PlaceFeature[] } {
  const ok = (lat: any, lng: any) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  const features: PlaceFeature[] = [];
  for (const m of merchants) {
    if (!ok(m.businessLat, m.businessLng)) continue;
    features.push({ type: 'Feature', properties: { id: m.id, name: m.branch ? `${m.businessName} - ${m.branch}` : m.businessName, kind: String(m.category ?? ''), open: m.isOpen !== false }, geometry: { type: 'Point', coordinates: [m.businessLng, m.businessLat] } });
  }
  for (const b of branches) {
    if (!ok(b.lat, b.lng)) continue;
    features.push({ type: 'Feature', properties: { id: b.id, name: `${b.merchant?.businessName ?? ''} - ${b.name}`.trim(), kind: String(b.merchant?.category ?? ''), open: b.merchant?.isOpen !== false }, geometry: { type: 'Point', coordinates: [b.lng, b.lat] } });
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Zana Maps tiles. The Rwanda vector map lives in one PMTiles file served by our tile
 * container (go-pmtiles). This exposes it to the apps as ordinary z/x/y tiles, so the
 * map needs no special browser features or extra public hostname. Public OpenStreetMap data only.
 */
@Controller('maps')
@SkipThrottle({ short: true, long: true }) // tiles come in bursts; the app throttlers are named short/long
export class MapsController {
  constructor(private prisma: PrismaService, private traffic: TrafficService) {}

  private placesCache: { at: number; data: any } | null = null;

  @Get('places')
  @UseGuards(JwtAuthGuard)
  async places() {
    if (this.placesCache && Date.now() - this.placesCache.at < 5 * 60 * 1000) return this.placesCache.data;
    const [merchants, branches] = await Promise.all([
      this.prisma.merchant.findMany({
        where: { status: 'APPROVED', locationStatus: 'VERIFIED', businessLat: { not: null }, businessLng: { not: null } },
        select: { id: true, businessName: true, branch: true, category: true, isOpen: true, businessLat: true, businessLng: true },
        take: 3000,
      }),
      this.prisma.merchantBranch.findMany({
        where: { active: true, locationStatus: 'VERIFIED', lat: { not: null }, lng: { not: null }, merchant: { status: 'APPROVED' } },
        select: { id: true, name: true, lat: true, lng: true, merchant: { select: { businessName: true, category: true, isOpen: true } } },
        take: 3000,
      }),
    ]);
    const data = toPlaceFeatures(merchants, branches);
    // Zana's own approved landmarks and pickup points
    try {
      const own = await this.prisma.zanaPlace.findMany({ where: { status: 'APPROVED' }, select: { id: true, name: true, category: true, lat: true, lng: true }, take: 3000 });
      for (const p of own) data.features.push({ type: 'Feature', properties: { id: p.id, name: p.name, kind: p.category, open: true }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } });
    } catch { /* the merchant layer still works */ }
    this.placesCache = { at: Date.now(), data };
    return data;
  }

  private base = (process.env.TILES_URL || 'http://zana-tiles:8080').replace(/\/$/, '');

  private log = new Logger('ZanaMapClient');

  /** The driver app reports how the map is doing, so problems on real phones can be read from the server log. */
  @Post('log')
  @SkipThrottle({ short: false, long: false })
  @Throttle({ short: { limit: 10, ttl: 1000 }, long: { limit: 60, ttl: 60000 } })
  report(@Body() body: any, @Res() res: Response) {
    try {
      const line = JSON.stringify({ stage: String(body?.stage ?? '').slice(0, 40), msg: String(body?.msg ?? '').slice(0, 300), ua: String(body?.ua ?? '').slice(0, 160) });
      this.log.warn(line);
    } catch { /* never fail the app over a log line */ }
    return res.status(204).end();
  }

  /**
   * Other Zana riders near a point, for both the driver and the customer map.
   * Anonymous by design: only a rounded position and a vehicle type. No ids, names, plates or ratings.
   */
  @Get('riders')
  @UseGuards(JwtAuthGuard)
  @SkipThrottle({ short: false, long: false })
  @Throttle({ short: { limit: 5, ttl: 1000 }, long: { limit: 40, ttl: 60000 } })
  async riders(@Query('lat') lat: string, @Query('lng') lng: string, @Query('radiusKm') radiusKm: string, @CurrentUser() user: JwtPayload) {
    const la = Number(lat), ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return { type: 'FeatureCollection', features: [] };
    const r = Math.min(Math.max(Number(radiusKm) || 2, 0.5), 3);
    const dLat = r / 111, dLng = r / (111 * Math.max(Math.cos((la * Math.PI) / 180), 0.2));
    const rows = await this.prisma.driver.findMany({
      where: {
        approvalStatus: 'APPROVED',
        onlineStatus: { in: ['ONLINE', 'BUSY'] },
        lastLocationAt: { gte: new Date(Date.now() - 2 * 60 * 1000) },
        lastLat: { gte: la - dLat, lte: la + dLat },
        lastLng: { gte: ln - dLng, lte: ln + dLng },
        NOT: { userId: user.sub },
      },
      select: { serviceType: true, lastLat: true, lastLng: true },
      take: 60,
    });
    return {
      type: 'FeatureCollection',
      features: rows.map((d) => ({
        type: 'Feature',
        properties: { t: d.serviceType === 'BIKE' ? 'BIKE' : 'CAR' },
        // about 11 m precision: good enough to see who is around, not to follow anyone
        geometry: { type: 'Point', coordinates: [Math.round(d.lastLng! * 1e4) / 1e4, Math.round(d.lastLat! * 1e4) / 1e4] },
      })),
    };
  }

  /** Live traffic colours around a point. Built only from Zana driver GPS. Grey means too little recent data, never "clear". */
  @Get('traffic')
  @UseGuards(JwtAuthGuard)
  @SkipThrottle({ short: false, long: false })
  @Throttle({ short: { limit: 5, ttl: 1000 }, long: { limit: 30, ttl: 60000 } })
  trafficLayer(@Query('lat') lat: string, @Query('lng') lng: string, @Query('radiusKm') radiusKm: string) {
    const la = Number(lat), ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return { type: 'FeatureCollection', features: [] };
    return this.traffic.layer(la, ln, Math.min(Math.max(Number(radiusKm) || 3, 0.5), 6));
  }

  /** Counts only (no locations): how the traffic pipeline is doing. */
  @Get('traffic/health')
  @UseGuards(JwtAuthGuard)
  trafficHealth() {
    return this.traffic.health();
  }

  @Get('health')
  async health(@Res() res: Response) {
    try {
      const r = await fetch(`${this.base}/rwanda/metadata`, { signal: AbortSignal.timeout(3000) });
      return res.status(r.ok ? 200 : 503).json({ ok: r.ok });
    } catch {
      return res.status(503).json({ ok: false });
    }
  }

  @Get('tiles/:z/:x/:file')
  async tile(@Param('z') z: string, @Param('x') x: string, @Param('file') file: string, @Res() res: Response) {
    const y = file.replace(/\.(mvt|pbf)$/, '');
    if (![z, x, y].every((v) => /^\d{1,8}$/.test(v)) || Number(z) > 22) return res.status(400).end();
    try {
      const up = await fetch(`${this.base}/rwanda/${z}/${x}/${y}.mvt`, { signal: AbortSignal.timeout(8000) });
      if (up.status === 204 || up.status === 404) return res.status(204).end(); // empty tile: nothing to draw
      if (!up.ok) return res.status(502).end();
      const buf = Buffer.from(await up.arrayBuffer());
      res.status(200);
      res.setHeader('Content-Type', 'application/x-protobuf');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.end(buf);
    } catch {
      return res.status(502).end();
    }
  }
}
