import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RIDER_LIMIT } from '../trips/cancellation.service';

type Staff = { userId: string; admin: boolean; accessRole: string; accessRoles?: string[] };
const DAY = 24 * 60 * 60 * 1000;
const canView = (s: Staff) => s.admin || (s.accessRoles?.length ? s.accessRoles : [s.accessRole]).some(r => ['OPERATIONS', 'SUPPORT', 'CUSTOMER_SUPPORT'].includes(r));
const canAct = (s: Staff) => s.admin || (s.accessRoles?.length ? s.accessRoles : [s.accessRole]).includes('OPERATIONS');
const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const name = (u?: { firstName: string | null; lastName: string | null } | null) => [u?.firstName, u?.lastName].filter(Boolean).join(' ') || null;

@Injectable()
export class CancellationsService {
  constructor(private prisma: PrismaService) {}

  who(user: { sub: string; role: string; accessRole?: string; accessRoles?: string[] }): Staff {
    const admin = user.role === 'ADMIN';
    return { userId: user.sub, admin, accessRole: admin ? 'ADMIN' : user.accessRole || 'OPERATIONS', accessRoles: user.accessRoles };
  }

  async list(s: Staff, q: { by?: string; stage?: string; days?: string; limit?: string }) {
    if (!canView(s)) throw new ForbiddenException('Not allowed');
    const days = Math.min(365, Math.max(1, Number(q.days) || 7));
    const take = Math.min(200, Math.max(1, Number(q.limit) || 100));
    const rows = await this.prisma.tripCancellation.findMany({
      where: {
        createdAt: { gte: new Date(Date.now() - days * DAY) },
        ...(q.by === 'CUSTOMER' || q.by === 'DRIVER' ? { cancelledBy: q.by } : {}),
        ...(['BEFORE_ASSIGN', 'BEFORE_PICKUP', 'AFTER_ARRIVED', 'IN_PROGRESS'].includes(String(q.stage)) ? { stage: q.stage } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
    const customerIds = [...new Set(rows.map(r => r.customerId))];
    const driverIds = [...new Set(rows.map(r => r.driverId).filter((x): x is string => !!x))];
    const [customers, drivers] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: customerIds } }, select: { id: true, firstName: true, lastName: true, phone: true } }),
      this.prisma.driver.findMany({ where: { id: { in: driverIds } }, include: { user: { select: { firstName: true, lastName: true, phone: true } } } }),
    ]);
    const cMap = new Map(customers.map(c => [c.id, c]));
    const dMap = new Map(drivers.map(d => [d.id, d]));
    return rows.map(r => ({
      id: r.id,
      tripId: r.tripId,
      cancelledBy: r.cancelledBy,
      stage: r.stage,
      reason: r.reason,
      createdAt: r.createdAt,
      customerId: r.customerId,
      customerName: name(cMap.get(r.customerId)) ?? cMap.get(r.customerId)?.phone ?? null,
      driverId: r.driverId,
      driverName: r.driverId ? name(dMap.get(r.driverId)?.user) : null,
      driverPlate: r.driverId ? dMap.get(r.driverId)?.plate ?? null : null,
    }));
  }

  /** Who cancels most, split by stage, with their cancel rate over the same period. */
  async summary(s: Staff, daysRaw?: string) {
    if (!canView(s)) throw new ForbiddenException('Not allowed');
    const days = Math.min(365, Math.max(1, Number(daysRaw) || 30));
    const since = new Date(Date.now() - days * DAY);
    const all = await this.prisma.tripCancellation.findMany({ where: { createdAt: { gte: since } }, select: { cancelledBy: true, customerId: true, driverId: true, stage: true } });

    const stageCount = (stage: string) => all.filter(r => r.stage === stage).length;
    const totals = {
      total: all.length,
      byCustomer: all.filter(r => r.cancelledBy === 'CUSTOMER').length,
      byDriver: all.filter(r => r.cancelledBy === 'DRIVER').length,
      beforeAssign: stageCount('BEFORE_ASSIGN'),
      beforePickup: stageCount('BEFORE_PICKUP'),
      afterArrived: stageCount('AFTER_ARRIVED'),
      inProgress: stageCount('IN_PROGRESS'),
    };

    const group = (key: 'customerId' | 'driverId', by: 'CUSTOMER' | 'DRIVER') => {
      const m = new Map<string, { id: string; total: number; counted: number; beforePickup: number; afterArrived: number; inProgress: number }>();
      for (const r of all.filter(x => x.cancelledBy === by)) {
        const id = r[key];
        if (!id) continue;
        const e = m.get(id) ?? { id, total: 0, counted: 0, beforePickup: 0, afterArrived: 0, inProgress: 0 };
        e.total++;
        if (r.stage !== 'BEFORE_ASSIGN') e.counted++;
        if (r.stage === 'BEFORE_PICKUP') e.beforePickup++;
        if (r.stage === 'AFTER_ARRIVED') e.afterArrived++;
        if (r.stage === 'IN_PROGRESS') e.inProgress++;
        m.set(id, e);
      }
      return [...m.values()].sort((a, b) => b.counted - a.counted || b.total - a.total).slice(0, 20);
    };
    const topCustomers = group('customerId', 'CUSTOMER');
    const topDrivers = group('driverId', 'DRIVER');

    const [customers, drivers, custTrips, drvTrips] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: topCustomers.map(c => c.id) } }, select: { id: true, firstName: true, lastName: true, phone: true } }),
      this.prisma.driver.findMany({ where: { id: { in: topDrivers.map(d => d.id) } }, include: { user: { select: { firstName: true, lastName: true, phone: true } } } }),
      this.prisma.trip.groupBy({ by: ['customerId'], where: { customerId: { in: topCustomers.map(c => c.id) }, requestedAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.trip.groupBy({ by: ['driverId'], where: { driverId: { in: topDrivers.map(d => d.id) }, acceptedAt: { gte: since } }, _count: { _all: true } }),
    ]);
    const cMap = new Map(customers.map(c => [c.id, c]));
    const dMap = new Map(drivers.map(d => [d.id, d]));
    const cT = new Map(custTrips.map(t => [t.customerId, t._count._all]));
    const dT = new Map(drvTrips.map(t => [t.driverId as string, t._count._all]));
    const live = await this.prisma.tripCancellation.findMany({
      where: { customerId: { in: topCustomers.map(c => c.id) }, cancelledBy: 'CUSTOMER', stage: { not: 'BEFORE_ASSIGN' }, forgivenAt: null, createdAt: { gte: new Date(Date.now() - DAY) } },
      orderBy: { createdAt: 'asc' }, select: { customerId: true, createdAt: true },
    });
    const lockOf = (id: string) => {
      const mine = live.filter(r => r.customerId === id);
      return mine.length >= RIDER_LIMIT ? new Date(mine[mine.length - RIDER_LIMIT].createdAt.getTime() + DAY) : null;
    };
    const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

    return {
      days,
      totals,
      customers: topCustomers.map(c => ({ ...c, name: name(cMap.get(c.id)) ?? cMap.get(c.id)?.phone ?? null, phone: cMap.get(c.id)?.phone ?? null, rides: cT.get(c.id) ?? 0, lockedUntil: lockOf(c.id), cancelRate: pct(c.total, cT.get(c.id) ?? 0) })),
      drivers: topDrivers.map(d => ({
        ...d,
        name: name(dMap.get(d.id)?.user),
        plate: dMap.get(d.id)?.plate ?? null,
        accepted: dT.get(d.id) ?? 0,
        cancelRate: pct(d.counted, dT.get(d.id) ?? 0),
        holdUntil: dMap.get(d.id)?.holdUntil ?? null,
        approvalStatus: dMap.get(d.id)?.approvalStatus ?? null,
      })),
    };
  }

  /**
   * Support lifts a rider's cancellation lock so they can book now. It frees exactly one ride:
   * the oldest late cancellations stop counting, but the rider stays one cancellation away from
   * being locked again. Nothing is deleted; the records stay for reporting and the action is audited.
   */
  async liftRiderLock(s: Staff, customerId: string, body: { reason?: string }) {
    if (!canAct(s)) throw new ForbiddenException('Only operations or admins can lift a rider lock');
    const reason = clean(body?.reason, 300);
    if (reason.length < 5) throw new BadRequestException('Write the reason (at least 5 characters)');
    const rows = await this.prisma.tripCancellation.findMany({
      where: { customerId, cancelledBy: 'CUSTOMER', stage: { not: 'BEFORE_ASSIGN' }, forgivenAt: null, createdAt: { gte: new Date(Date.now() - DAY) } },
      orderBy: { createdAt: 'asc' }, select: { id: true },
    });
    if (rows.length < RIDER_LIMIT) throw new BadRequestException('This rider is not locked right now');
    const ids = rows.slice(0, rows.length - (RIDER_LIMIT - 1)).map(r => r.id);
    await this.prisma.$transaction([
      this.prisma.tripCancellation.updateMany({ where: { id: { in: ids } }, data: { forgivenAt: new Date(), forgivenBy: s.userId } }),
      this.prisma.auditLog.create({ data: {
        actorId: s.userId, action: 'RIDER_CANCEL_LOCK_LIFTED', entityType: 'User', entityId: customerId,
        beforeJson: JSON.stringify({ counted: rows.length }), afterJson: JSON.stringify({ counted: RIDER_LIMIT - 1 }),
        metadataJson: JSON.stringify({ reason, forgiven: ids }),
      } }),
    ]);
    return { ok: true, canBookNow: true, note: 'One more late cancellation locks this rider again.' };
  }

  /** Emergency control: take a driver offline now and keep them from going online for a set time. */
  async hold(s: Staff, driverId: string, body: { hours?: number; reason?: string }) {
    if (!canAct(s)) throw new ForbiddenException('Only operations or admins can put a driver on hold');
    const reason = clean(body?.reason, 300);
    if (reason.length < 5) throw new BadRequestException('Write the reason (at least 5 characters)');
    const hours = Math.min(24 * 30, Math.max(0.25, Number(body?.hours) || 24));
    const current = await this.prisma.driver.findUnique({ where: { id: driverId } });
    if (!current) throw new NotFoundException('Driver not found');
    const holdUntil = new Date(Date.now() + hours * 60 * 60 * 1000);
    const [updated] = await this.prisma.$transaction([
      this.prisma.driver.update({ where: { id: driverId }, data: { holdUntil, holdReason: reason, onlineStatus: 'OFFLINE', activeSessionId: null } }),
      this.prisma.auditLog.create({ data: {
        actorId: s.userId, action: 'DRIVER_HOLD_SET', entityType: 'Driver', entityId: driverId,
        beforeJson: JSON.stringify({ holdUntil: current.holdUntil, onlineStatus: current.onlineStatus }),
        afterJson: JSON.stringify({ holdUntil, onlineStatus: 'OFFLINE' }),
        metadataJson: JSON.stringify({ reason, hours }),
      } }),
    ]);
    return { id: updated.id, holdUntil: updated.holdUntil, holdReason: updated.holdReason, onlineStatus: updated.onlineStatus };
  }

  async release(s: Staff, driverId: string) {
    if (!canAct(s)) throw new ForbiddenException('Only operations or admins can lift a hold');
    const current = await this.prisma.driver.findUnique({ where: { id: driverId } });
    if (!current) throw new NotFoundException('Driver not found');
    await this.prisma.$transaction([
      this.prisma.driver.update({ where: { id: driverId }, data: { holdUntil: null, holdReason: null } }),
      this.prisma.auditLog.create({ data: {
        actorId: s.userId, action: 'DRIVER_HOLD_LIFTED', entityType: 'Driver', entityId: driverId,
        beforeJson: JSON.stringify({ holdUntil: current.holdUntil, holdReason: current.holdReason }), afterJson: JSON.stringify({ holdUntil: null }),
      } }),
    ]);
    return { ok: true };
  }
}
