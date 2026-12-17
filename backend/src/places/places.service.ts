import { BadRequestException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { distanceM, inRwanda } from '../road-reports/reports.logic';
import { DRIVER_SUGGEST, MAX_SUGGESTIONS_PER_DAY, PLACE_CATEGORIES, SUGGEST_DRIFT_M, cleanName, cleanNote } from './places.logic';

@Injectable()
export class PlacesService {
  constructor(private prisma: PrismaService) {}

  /** A driver proposes a pickup point or landmark where they are standing. It stays hidden until staff approve it. */
  async suggest(userId: string, body: { name?: string; category?: string; lat?: number; lng?: number; instructions?: string }) {
    const driver = await this.prisma.driver.findUnique({ where: { userId }, select: { id: true, approvalStatus: true, lastLat: true, lastLng: true, lastLocationAt: true } });
    if (!driver || driver.approvalStatus !== 'APPROVED') throw new ForbiddenException('Only approved drivers can suggest places');
    const name = cleanName(body?.name);
    const category = String(body?.category ?? '').toUpperCase();
    const lat = Number(body?.lat), lng = Number(body?.lng);
    if (name.length < 2) throw new BadRequestException('Give the place a name');
    if (!(DRIVER_SUGGEST as readonly string[]).includes(category)) throw new BadRequestException('Unknown place type');
    if (!inRwanda(lat, lng)) throw new BadRequestException('Invalid location');
    if (driver.lastLat == null || driver.lastLng == null || !driver.lastLocationAt || Date.now() - driver.lastLocationAt.getTime() > 3 * 60_000 || distanceM(driver.lastLat, driver.lastLng, lat, lng) > SUGGEST_DRIFT_M) {
      throw new BadRequestException('LOCATION_MISMATCH');
    }
    const today = await this.prisma.zanaPlace.count({ where: { createdBy: driver.id, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } });
    if (today >= MAX_SUGGESTIONS_PER_DAY) throw new HttpException('Too many suggestions today', 429);
    const created = await this.prisma.zanaPlace.create({ data: { name, category, lat, lng, instructions: cleanNote(body?.instructions), createdBy: driver.id, createdByRole: 'DRIVER' } });
    return { ok: true, id: created.id, status: created.status };
  }

  /** Approved pickup points near a location, nearest first. */
  async pickupPoints(lat: number, lng: number, radiusKm: number) {
    if (!inRwanda(lat, lng)) return [];
    const r = Math.min(Math.max(radiusKm || 1, 0.2), 3);
    const dLat = r / 111, dLng = r / (111 * Math.max(Math.cos((lat * Math.PI) / 180), 0.2));
    const rows = await this.prisma.zanaPlace.findMany({
      where: { status: 'APPROVED', category: 'PICKUP_POINT', lat: { gte: lat - dLat, lte: lat + dLat }, lng: { gte: lng - dLng, lte: lng + dLng } },
      select: { id: true, name: true, lat: true, lng: true, instructions: true }, take: 50,
    });
    return rows.map((p) => ({ ...p, distanceM: Math.round(distanceM(lat, lng, p.lat, p.lng)) })).sort((a, b) => a.distanceM - b.distanceM).slice(0, 10);
  }

  // ---- admin ----
  adminList(status?: string) {
    return this.prisma.zanaPlace.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 500 });
  }

  async adminCreate(adminId: string, body: { name?: string; category?: string; lat?: number; lng?: number; instructions?: string }) {
    const name = cleanName(body?.name), category = String(body?.category ?? '').toUpperCase();
    const lat = Number(body?.lat), lng = Number(body?.lng);
    if (name.length < 2 || !(PLACE_CATEGORIES as readonly string[]).includes(category) || !inRwanda(lat, lng)) throw new BadRequestException('Name, type and a location in Rwanda are required');
    return this.prisma.zanaPlace.create({ data: { name, category, lat, lng, instructions: cleanNote(body?.instructions), createdBy: adminId, createdByRole: 'ADMIN', status: 'APPROVED', reviewedBy: adminId } });
  }

  async adminUpdate(adminId: string, id: string, body: { name?: string; category?: string; lat?: number; lng?: number; instructions?: string | null }) {
    const p = await this.prisma.zanaPlace.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Place not found');
    const data: any = { reviewedBy: adminId };
    if (body.name != null) { const n = cleanName(body.name); if (n.length < 2) throw new BadRequestException('Name is too short'); data.name = n; }
    if (body.category != null) { const c = String(body.category).toUpperCase(); if (!(PLACE_CATEGORIES as readonly string[]).includes(c)) throw new BadRequestException('Unknown type'); data.category = c; }
    if (body.lat != null || body.lng != null) { const la = Number(body.lat ?? p.lat), ln = Number(body.lng ?? p.lng); if (!inRwanda(la, ln)) throw new BadRequestException('Invalid location'); data.lat = la; data.lng = ln; }
    if (body.instructions !== undefined) data.instructions = cleanNote(body.instructions);
    return this.prisma.zanaPlace.update({ where: { id }, data });
  }

  async adminSetStatus(adminId: string, id: string, status: 'APPROVED' | 'REJECTED') {
    const p = await this.prisma.zanaPlace.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Place not found');
    return this.prisma.zanaPlace.update({ where: { id }, data: { status, reviewedBy: adminId } });
  }

  async adminDelete(id: string) {
    await this.prisma.zanaPlace.delete({ where: { id } }).catch(() => { throw new NotFoundException('Place not found'); });
    return { ok: true };
  }
}
