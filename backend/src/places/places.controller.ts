import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { PrismaService } from '../prisma/prisma.service';
import { TrafficService } from '../navigation/traffic.service';
import { PlacesService } from './places.service';

@Controller('driver/places')
@UseGuards(JwtAuthGuard)
export class DriverPlacesController {
  constructor(private svc: PlacesService) {}
  @Post() suggest(@CurrentUser() user: JwtPayload, @Body() body: any) { return this.svc.suggest(user.sub, body); }
}

/** Designated pickup points near a location, for the driver and customer apps. */
@Controller('maps/pickup-points')
@UseGuards(JwtAuthGuard)
export class PickupPointsController {
  constructor(private svc: PlacesService) {}
  @Get() near(@Query('lat') lat: string, @Query('lng') lng: string, @Query('radiusKm') radiusKm: string) { return this.svc.pickupPoints(Number(lat), Number(lng), Number(radiusKm)); }
}

@Controller('admin/maps')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminMapsController {
  private valhalla = (process.env.VALHALLA_URL || '').replace(/\/$/, '');
  private tiles = (process.env.TILES_URL || 'http://zana-tiles:8080').replace(/\/$/, '');
  constructor(private svc: PlacesService, private prisma: PrismaService, private traffic: TrafficService) {}

  private async ping(url: string, init?: RequestInit): Promise<{ ok: boolean; ms: number | null }> {
    const t = Date.now();
    try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(3000) }); return { ok: r.ok, ms: Date.now() - t }; } catch { return { ok: false, ms: null }; }
  }

  /** One screen of status: routing, tiles, database, traffic pipeline, reports and places. No locations. */
  @Get('health')
  async health() {
    const [valhalla, tiles] = await Promise.all([
      this.valhalla ? this.ping(`${this.valhalla}/status`) : Promise.resolve({ ok: false, ms: null }),
      this.ping(`${this.tiles}/rwanda/metadata`),
    ]);
    let db = { ok: false, ms: null as number | null };
    const t0 = Date.now();
    try { await this.prisma.$queryRaw`SELECT 1`; db = { ok: true, ms: Date.now() - t0 }; } catch { /* reported below */ }
    const since = new Date(Date.now() - 24 * 3600_000);
    const [activeReports, reports24h, placesPending, placesApproved, driversSharing, historyRows] = await Promise.all([
      this.prisma.roadReport.count({ where: { status: 'ACTIVE', expiresAt: { gt: new Date() } } }),
      this.prisma.roadReport.count({ where: { createdAt: { gte: since } } }),
      this.prisma.zanaPlace.count({ where: { status: 'PENDING' } }),
      this.prisma.zanaPlace.count({ where: { status: 'APPROVED' } }),
      this.prisma.driver.count({ where: { trafficConsentAt: { not: null } } }),
      this.prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM "TrafficSegmentHour"`.then((r) => Number(r[0]?.n ?? 0)).catch(() => 0),
    ]);
    return { valhalla, tiles, db, traffic: { ...this.traffic.health(), driversSharing, historyRows }, reports: { active: activeReports, last24h: reports24h }, places: { pending: placesPending, approved: placesApproved }, checkedAt: new Date().toISOString() };
  }

  @Get('places') places(@Query('status') status: string) { return this.svc.adminList(status || undefined); }
  @Post('places') create(@CurrentUser() user: JwtPayload, @Body() body: any) { return this.svc.adminCreate(user.sub, body); }
  @Patch('places/:id') update(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: any) { return this.svc.adminUpdate(user.sub, id, body); }
  @Post('places/:id/approve') approve(@CurrentUser() user: JwtPayload, @Param('id') id: string) { return this.svc.adminSetStatus(user.sub, id, 'APPROVED'); }
  @Post('places/:id/reject') reject(@CurrentUser() user: JwtPayload, @Param('id') id: string) { return this.svc.adminSetStatus(user.sub, id, 'REJECTED'); }
  @Delete('places/:id') remove(@Param('id') id: string) { return this.svc.adminDelete(id); }
}
