import { BadRequestException, ForbiddenException, HttpException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CLEARED, CLEAR_RADIUS_M, DUPLICATE_M, KINDS, MAX_DRIFT_M, MAX_REPORTS_PER_HOUR, TRAFFIC_KINDS,
  assess, distanceM, expiryFor, extendedExpiry, inRwanda,
} from './reports.logic';

export type VoteKind = 'CONFIRM' | 'GONE' | 'WRONG';

@Injectable()
export class RoadReportsService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private valhalla = (process.env.VALHALLA_URL || '').replace(/\/$/, '');
  constructor(private prisma: PrismaService) {}

  onModuleInit() { this.timer = setInterval(() => void this.cleanup(), 60 * 60 * 1000); this.timer.unref?.(); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Marks expired reports and deletes anything older than 90 days. */
  async cleanup() {
    try {
      await this.prisma.roadReport.updateMany({ where: { status: 'ACTIVE', expiresAt: { lt: new Date() } }, data: { status: 'EXPIRED' } });
      await this.prisma.roadReport.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 90 * 24 * 3600 * 1000) } } });
    } catch { /* retried next hour */ }
  }

  private async driverOf(userId: string) {
    const d = await this.prisma.driver.findUnique({ where: { userId }, select: { id: true, approvalStatus: true, lastLat: true, lastLng: true, lastLocationAt: true } });
    if (!d || d.approvalStatus !== 'APPROVED') throw new ForbiddenException('Only approved drivers can use road reports');
    return d;
  }

  /** Best effort: which road segment the report belongs to. Never blocks a report. */
  private async segmentAt(lat: number, lng: number): Promise<string | null> {
    if (!this.valhalla) return null;
    try {
      const r = await fetch(`${this.valhalla}/locate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(2000), body: JSON.stringify({ locations: [{ lat, lon: lng }], costing: 'motor_scooter', verbose: true }) });
      if (!r.ok) return null;
      const j: any = await r.json();
      const e = j?.[0]?.edges?.[0];
      const id = e?.edge_id?.value ?? e?.edge_id;
      return id != null ? String(id) : e?.way_id != null ? `way:${e.way_id}` : null;
    } catch { return null; }
  }

  private view(r: any, driverId: string) {
    const confirms = r.votes.filter((v: any) => v.vote === 'CONFIRM').length;
    const gone = r.votes.filter((v: any) => v.vote === 'GONE').length;
    const wrong = r.votes.filter((v: any) => v.vote === 'WRONG').length;
    const a = assess(confirms, gone, wrong);
    return {
      id: r.id, kind: r.kind, group: KINDS[r.kind]?.group, lat: r.lat, lng: r.lng,
      createdAt: r.createdAt, expiresAt: r.expiresAt, confirms, gone, wrong,
      verification: a.verification, confidence: a.confidence,
      mine: r.reporterDriverId === driverId, myVote: r.votes.find((v: any) => v.driverId === driverId)?.vote ?? null,
    };
  }

  async create(userId: string, body: { kind?: string; lat?: number; lng?: number }) {
    const driver = await this.driverOf(userId);
    const kind = String(body?.kind ?? '').toUpperCase();
    const lat = Number(body?.lat), lng = Number(body?.lng);
    if (kind !== CLEARED && !KINDS[kind]) throw new BadRequestException('Unknown report type');
    if (!inRwanda(lat, lng)) throw new BadRequestException('Invalid location');
    // the report must be made where the driver really is
    if (driver.lastLat == null || driver.lastLng == null || !driver.lastLocationAt || Date.now() - driver.lastLocationAt.getTime() > 3 * 60_000
      || distanceM(driver.lastLat, driver.lastLng, lat, lng) > MAX_DRIFT_M) {
      throw new BadRequestException('LOCATION_MISMATCH');
    }
    const recent = await this.prisma.roadReport.count({ where: { reporterDriverId: driver.id, createdAt: { gte: new Date(Date.now() - 3600_000) } } });
    if (recent >= MAX_REPORTS_PER_HOUR) throw new HttpException('Too many reports. Try again later.', 429);

    const dLat = CLEAR_RADIUS_M / 111000, dLng = CLEAR_RADIUS_M / (111000 * Math.cos((lat * Math.PI) / 180));
    const near = await this.prisma.roadReport.findMany({
      where: { status: 'ACTIVE', expiresAt: { gt: new Date() }, lat: { gte: lat - dLat, lte: lat + dLat }, lng: { gte: lng - dLng, lte: lng + dLng } },
      include: { votes: true },
    });

    if (kind === CLEARED) {
      // "traffic cleared": counts as a "gone" vote on nearby traffic reports
      let n = 0;
      for (const r of near) {
        if (!TRAFFIC_KINDS.includes(r.kind) || r.reporterDriverId === driver.id) continue;
        await this.vote(userId, r.id, 'GONE'); n++;
      }
      return { ok: true, cleared: n };
    }

    const same = near.find((r) => r.kind === kind && distanceM(r.lat, r.lng, lat, lng) <= DUPLICATE_M);
    if (same) {
      if (same.reporterDriverId !== driver.id) await this.vote(userId, same.id, 'CONFIRM');
      const fresh = await this.prisma.roadReport.findUnique({ where: { id: same.id }, include: { votes: true } });
      return { ok: true, merged: true, report: this.view(fresh, driver.id) };
    }
    const segId = await this.segmentAt(lat, lng);
    const created = await this.prisma.roadReport.create({ data: { kind, lat, lng, segId, reporterDriverId: driver.id, expiresAt: expiryFor(kind) }, include: { votes: true } });
    return { ok: true, merged: false, report: this.view(created, driver.id) };
  }

  async nearby(userId: string, lat: number, lng: number, radiusKm: number) {
    const driver = await this.driverOf(userId);
    if (!inRwanda(lat, lng)) return [];
    const r = Math.min(Math.max(radiusKm || 3, 0.5), 8);
    const dLat = r / 111, dLng = r / (111 * Math.max(Math.cos((lat * Math.PI) / 180), 0.2));
    const rows = await this.prisma.roadReport.findMany({
      where: { status: 'ACTIVE', expiresAt: { gt: new Date() }, lat: { gte: lat - dLat, lte: lat + dLat }, lng: { gte: lng - dLng, lte: lng + dLng } },
      include: { votes: true }, take: 100, orderBy: { createdAt: 'desc' },
    });
    return rows.map((x) => this.view(x, driver.id));
  }

  async vote(userId: string, reportId: string, vote: string) {
    const driver = await this.driverOf(userId);
    const v = String(vote).toUpperCase() as VoteKind;
    if (!['CONFIRM', 'GONE', 'WRONG'].includes(v)) throw new BadRequestException('Unknown vote');
    const report = await this.prisma.roadReport.findUnique({ where: { id: reportId }, include: { votes: true } });
    if (!report || report.status !== 'ACTIVE') throw new NotFoundException('Report not found');
    if (report.reporterDriverId === driver.id) throw new BadRequestException('You made this report');
    await this.prisma.roadReportVote.upsert({
      where: { reportId_driverId: { reportId, driverId: driver.id } },
      create: { reportId, driverId: driver.id, vote: v }, update: { vote: v },
    });
    const fresh = await this.prisma.roadReport.findUnique({ where: { id: reportId }, include: { votes: true } });
    const confirms = fresh!.votes.filter((x) => x.vote === 'CONFIRM').length;
    const a = assess(confirms, fresh!.votes.filter((x) => x.vote === 'GONE').length, fresh!.votes.filter((x) => x.vote === 'WRONG').length);
    if (a.hide) {
      await this.prisma.roadReport.update({ where: { id: reportId }, data: { status: 'DISMISSED', dismissReason: 'AUTO' } });
      return { ok: true, hidden: true };
    }
    if (v === 'CONFIRM') await this.prisma.roadReport.update({ where: { id: reportId }, data: { expiresAt: extendedExpiry(fresh!.kind, fresh!.expiresAt) } });
    const after = await this.prisma.roadReport.findUnique({ where: { id: reportId }, include: { votes: true } });
    return { ok: true, hidden: false, report: this.view(after, driver.id) };
  }

  // ---- admin ----
  async adminList(days = 7) {
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const rows = await this.prisma.roadReport.findMany({ where: { createdAt: { gte: since } }, include: { votes: true }, orderBy: { createdAt: 'desc' }, take: 300 });
    return rows.map((r) => ({ ...this.view(r, ''), status: r.status, dismissReason: r.dismissReason, segId: r.segId, reporterDriverId: r.reporterDriverId }));
  }

  async adminDismiss(id: string, adminId: string, reason?: string) {
    const r = await this.prisma.roadReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Report not found');
    await this.prisma.roadReport.update({ where: { id }, data: { status: 'DISMISSED', dismissReason: `ADMIN:${adminId}${reason ? `:${reason.slice(0, 80)}` : ''}` } });
    return { ok: true };
  }

  async adminConfirm(id: string) {
    const r = await this.prisma.roadReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Report not found');
    await this.prisma.roadReport.update({ where: { id }, data: { status: 'ACTIVE', expiresAt: expiryFor(r.kind), dismissReason: null } });
    return { ok: true };
  }

  async adminSetExpiry(id: string, minutes: number) {
    const m = Math.min(Math.max(Number(minutes) || 0, 1), 30 * 24 * 60);
    const r = await this.prisma.roadReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Report not found');
    await this.prisma.roadReport.update({ where: { id }, data: { expiresAt: new Date(Date.now() + m * 60_000) } });
    return { ok: true };
  }

  /** Drivers whose reports keep getting rejected by other drivers or admins (last 30 days). */
  async adminFalseReporters() {
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const rows = await this.prisma.roadReport.groupBy({ by: ['reporterDriverId'], where: { createdAt: { gte: since }, status: 'DISMISSED' }, _count: { _all: true }, orderBy: { _count: { reporterDriverId: 'desc' } }, take: 20 });
    return rows.filter((r) => r._count._all >= 3).map((r) => ({ driverId: r.reporterDriverId, dismissed: r._count._all }));
  }
}
