import { TripSafetyService } from '../trips/trip-safety.service';
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { PrismaService } from '../prisma/prisma.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { SmsService } from '../common/sms.service';
import { EmailService } from '../email/email.service';
import { WebPushService } from '../push/web-push.service';

const sosInclude = {
  customer: { select: { id: true, firstName: true, lastName: true, phone: true, role: true } },
  trip: {
    include: {
      driver: {
        include: {
          user: { select: { id: true, firstName: true, lastName: true, phone: true } },
        },
      },
    },
  },
} as const;

@Controller('sos')
@UseGuards(JwtAuthGuard)
export class SosController {
  constructor(
    private prisma: PrismaService,
    private gateway: ZanaGateway,
    private sms: SmsService,
    private email: EmailService,
    private webPush: WebPushService,
    private safety: TripSafetyService,
  ) {}

  private present<T extends { customer: { role: string } }>(alert: T) {
    return { ...alert, role: alert.customer.role };
  }

  // A customer or driver can trigger SOS. The authenticated account is the reporter.
  @Post()
  async trigger(
    @CurrentUser() user: JwtPayload,
    @Body() body: { tripId?: string; lat?: number; lng?: number },
  ) {
    if (body.lat !== undefined && (body.lat < -90 || body.lat > 90)) throw new BadRequestException('Invalid latitude');
    if (body.lng !== undefined && (body.lng < -180 || body.lng > 180)) throw new BadRequestException('Invalid longitude');

    const alert = await this.prisma.sosAlert.create({
      data: {
        customerId: user.sub,
        tripId: body.tripId,
        lat: body.lat,
        lng: body.lng,
        status: 'ACTIVE',
      },
      include: sosInclude,
    });

    const name = [alert.customer?.firstName, alert.customer?.lastName].filter(Boolean).join(' ') || 'A user';
    const mapUrl = body.lat != null && body.lng != null
      ? `https://maps.google.com/?q=${body.lat},${body.lng}`
      : null;

    // Persist an audit event before notifying responders. Existing AuditLog table
    // is deliberately reused so no production schema migration is needed.
    await this.prisma.auditLog.create({
      data: {
        actorId: user.sub,
        action: 'SOS_TRIGGERED',
        entityType: 'SOS_ALERT',
        entityId: alert.id,
        afterJson: JSON.stringify({ status: alert.status, lat: alert.lat, lng: alert.lng, tripId: alert.tripId }),
      },
    });

    try {
      const admins = await this.prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true, phone: true, email: true } });
      const payload = {
        id: alert.id,
        alertId: alert.id,
        alert: this.present(alert),
        role: alert.customer.role,
        customerName: name,
        customerPhone: alert.customer?.phone,
        tripId: alert.tripId,
        lat: alert.lat,
        lng: alert.lng,
        mapUrl,
        at: alert.createdAt.toISOString(),
      };
      for (const admin of admins) this.gateway.sendToUser(admin.id, 'sos:alert', payload);
      const smsText = `ZANA SOS: ${name} (${alert.customer?.phone ?? 'no phone'}) triggered an emergency alert. ${mapUrl ?? 'Location unavailable'}`;
      // Ops alerts go by email + browser push (no SMS cost); only the
      // passenger's own emergency contact still gets an SMS below.
      await Promise.all(admins.filter(a => a.email).map(a => this.email.sendCustom(a.email!, `SOS: ${name} needs help`, `${smsText}\n\nOpen the admin SOS page now.`).catch(() => false)));
      await Promise.all(admins.map(a => this.webPush.sendToUser(a.id, { type: 'sos', title: 'Zana SOS', body: `${name} triggered an emergency alert`, url: '/dashboard/sos' }, { ttl: 600, urgency: 'high' }).catch(() => undefined)));
      const owner = await this.prisma.user.findUnique({ where: { id: user.sub }, select: { emergencyContactPhone: true, emergencyContactName: true, emergencyContactEmail: true } });
      // Live trip link (if this SOS is tied to a ride) so the contact can see
      // where the vehicle is right now, not just where the button was pressed.
      let liveUrl: string | null = null;
      if (alert.tripId) liveUrl = this.safety.shareUrl(await this.safety.ensureShareToken(alert.tripId).catch(() => '')) ;
      if (liveUrl?.endsWith('t=')) liveUrl = null;
      if (owner?.emergencyContactEmail) {
        await this.safety.sendShareEmail(owner.emergencyContactEmail, name, liveUrl ?? mapUrl ?? 'https://app.zanaride.rw', true).catch(() => false);
      }
      if (owner?.emergencyContactPhone) {
        const when = alert.createdAt.toLocaleString('en-GB', { timeZone: 'Africa/Kigali', hour12: false });
        const contactText = `ZANA SOS: ${name} triggered an emergency alert at ${when} (Kigali). ${liveUrl ? 'Live trip: ' + liveUrl : mapUrl ? 'Location: ' + mapUrl : 'Location unavailable'}. Please call them or local emergency services (112).`;
        await this.sms.send(owner.emergencyContactPhone, contactText).catch(() => undefined);
        await this.prisma.auditLog.create({ data: { actorId: user.sub, action: 'SOS_CONTACT_NOTIFIED', entityType: 'SOS_ALERT', entityId: alert.id } }).catch(() => undefined);
      }
      console.error(`[SOS] ALERT ${alert.id} | ${name} | ${mapUrl ?? 'location unavailable'}`);
    } catch (error: any) {
      // The alert is already durable in PostgreSQL. Fan-out failure must not
      // make the caller believe the emergency was not recorded.
      console.error('[SOS] Alert fan-out failed:', error?.message);
    }

    return this.present(alert);
  }

  // Open queue deliberately includes ACKNOWLEDGED alerts. Acknowledgement is
  // not resolution and must never remove an emergency from the operators' queue.
  @Get('active')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async getActive(@Query('status') status?: string) {
    const allowed = ['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'];
    if (status && status !== 'ALL' && !allowed.includes(status)) throw new BadRequestException('Invalid status filter');
    const where = status === 'ALL' ? {} : status ? { status } : { status: { not: 'RESOLVED' } };
    const alerts = await this.prisma.sosAlert.findMany({
      where,
      include: sosInclude,
      orderBy: { createdAt: 'desc' },
      take: 250,
    });
    return alerts.map(alert => this.present(alert));
  }

  // ---- Safety Command Center read APIs (additive; no schema change) ----

  // Acknowledgement target in seconds. Configurable; shown to operators as the
  // target, never as an achieved figure on its own.
  private ackTargetSeconds() {
    const n = Number(process.env.SOS_ACK_TARGET_SECONDS);
    return Number.isFinite(n) && n > 0 ? n : 120;
  }

  @Get('overview')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async overview() {
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const [active, acknowledged, resolved, total, openReports, acked] = await Promise.all([
      this.prisma.sosAlert.count({ where: { status: 'ACTIVE' } }),
      this.prisma.sosAlert.count({ where: { status: 'ACKNOWLEDGED' } }),
      this.prisma.sosAlert.count({ where: { status: 'RESOLVED' } }),
      this.prisma.sosAlert.count(),
      this.prisma.tripReport.count({ where: { status: 'OPEN' } }),
      this.prisma.sosAlert.findMany({
        where: { acknowledgedAt: { not: null }, createdAt: { gte: since } },
        select: { createdAt: true, acknowledgedAt: true },
        take: 5000,
      }),
    ]);
    const secs = acked.map(a => Math.max(0, (a.acknowledgedAt!.getTime() - a.createdAt.getTime()) / 1000));
    const target = this.ackTargetSeconds();
    return {
      active, acknowledged, resolved, total, openReports,
      windowDays: 30,
      ackSample: secs.length,
      avgAckSeconds: secs.length ? Math.round(secs.reduce((a, b) => a + b, 0) / secs.length) : null,
      ackTargetSeconds: target,
      ackWithinTargetPct: secs.length ? Math.round((secs.filter(x => x <= target).length / secs.length) * 100) : null,
    };
  }

  // Server-side paginated incident list with search and filters.
  @Get('incidents')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async incidents(
    @Query('status') status?: string,
    @Query('role') role?: string,
    @Query('q') q?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') pageRaw?: string,
    @Query('pageSize') sizeRaw?: string,
  ) {
    const page = Math.max(1, parseInt(pageRaw ?? '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(sizeRaw ?? '25', 10) || 25));
    const allowed = ['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'];
    const where: any = {};
    if (status === 'OPEN') where.status = { not: 'RESOLVED' };
    else if (status && status !== 'ALL') {
      if (!allowed.includes(status)) throw new BadRequestException('Invalid status filter');
      where.status = status;
    }
    if (role) {
      if (!['CUSTOMER', 'DRIVER'].includes(role)) throw new BadRequestException('Invalid role filter');
      where.customer = { role };
    }
    const range: any = {};
    if (from) { const d = new Date(from); if (isNaN(d.getTime())) throw new BadRequestException('Invalid from date'); range.gte = d; }
    if (to) { const d = new Date(to); if (isNaN(d.getTime())) throw new BadRequestException('Invalid to date'); range.lte = d; }
    if (range.gte || range.lte) where.createdAt = range;
    const term = (q ?? '').trim().slice(0, 80);
    if (term) {
      where.OR = [
        { id: { contains: term, mode: 'insensitive' } },
        { tripId: { contains: term, mode: 'insensitive' } },
        { customer: { is: { OR: [
          { firstName: { contains: term, mode: 'insensitive' } },
          { lastName: { contains: term, mode: 'insensitive' } },
          { phone: { contains: term } },
        ] } } },
        { trip: { is: { driver: { is: { user: { is: { OR: [
          { firstName: { contains: term, mode: 'insensitive' } },
          { lastName: { contains: term, mode: 'insensitive' } },
          { phone: { contains: term } },
        ] } } } } } } },
      ];
    }
    const [total, rows] = await Promise.all([
      this.prisma.sosAlert.count({ where }),
      this.prisma.sosAlert.findMany({
        where, include: sosInclude, orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize, take: pageSize,
      }),
    ]);
    return { items: rows.map(r => this.present(r)), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  // Read-only safety audit trail (existing AuditLog table; nothing here can edit it).
  @Get('audit')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async audit(@Query('page') pageRaw?: string, @Query('pageSize') sizeRaw?: string) {
    const page = Math.max(1, parseInt(pageRaw ?? '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(sizeRaw ?? '30', 10) || 30));
    const where = { OR: [{ entityType: 'SOS_ALERT' }, { action: { startsWith: 'SOS_' } }, { action: { startsWith: 'TRIP_REPORT' } }] };
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const ids = [...new Set(rows.map(r => r.actorId).filter((v): v is string => Boolean(v)))];
    const actors = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, role: true } }) : [];
    const map = new Map(actors.map(a => [a.id, a]));
    return { items: rows.map(r => ({ ...r, actor: r.actorId ? map.get(r.actorId) ?? null : null })), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  @Get(':id/events')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async getEvents(@Param('id') id: string) {
    const alert = await this.prisma.sosAlert.findUnique({ where: { id }, select: { id: true } });
    if (!alert) throw new NotFoundException('SOS incident not found');
    const events = await this.prisma.auditLog.findMany({
      where: { entityType: 'SOS_ALERT', entityId: id },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    const actorIds = [...new Set(events.map(event => event.actorId).filter((value): value is string => Boolean(value)))];
    const actors = actorIds.length ? await this.prisma.user.findMany({
      where: { id: { in: actorIds } }, select: { id: true, firstName: true, lastName: true, phone: true, role: true },
    }) : [];
    const actorMap = new Map(actors.map(actor => [actor.id, actor]));
    return events.map(event => ({ ...event, actor: event.actorId ? actorMap.get(event.actorId) ?? null : null }));
  }

  @Patch(':id/acknowledge')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async acknowledge(@Param('id') id: string, @CurrentUser() user: JwtPayload, @Body() body: { note?: string }) {
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 2000) : '';
    const current = await this.prisma.sosAlert.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('SOS incident not found');
    if (current.status === 'RESOLVED') throw new BadRequestException('Resolved incidents cannot be acknowledged again');
    if (current.status === 'ACKNOWLEDGED') return this.prisma.sosAlert.findUnique({ where: { id }, include: sosInclude }).then(a => this.present(a!));

    const updated = await this.prisma.$transaction(async tx => {
      const alert = await tx.sosAlert.update({ where: { id }, data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date() }, include: sosInclude });
      await tx.auditLog.create({
        data: { actorId: user.sub, action: 'SOS_ACKNOWLEDGED', entityType: 'SOS_ALERT', entityId: id,
          beforeJson: JSON.stringify({ status: current.status }),
          afterJson: JSON.stringify({ status: alert.status, acknowledgedAt: alert.acknowledgedAt, note: note || null }) },
      });
      return alert;
    });
    this.broadcastStatus(id, updated.status, user.sub);
    return this.present(updated);
  }

  @Patch(':id/resolve')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async resolve(@Param('id') id: string, @CurrentUser() user: JwtPayload, @Body() body: { note?: string }) {
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 2000) : '';
    const current = await this.prisma.sosAlert.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('SOS incident not found');
    if (current.status === 'RESOLVED') return this.prisma.sosAlert.findUnique({ where: { id }, include: sosInclude }).then(a => this.present(a!));

    const updated = await this.prisma.$transaction(async tx => {
      const alert = await tx.sosAlert.update({ where: { id }, data: { status: 'RESOLVED' }, include: sosInclude });
      await tx.auditLog.create({
        data: { actorId: user.sub, action: 'SOS_RESOLVED', entityType: 'SOS_ALERT', entityId: id,
          beforeJson: JSON.stringify({ status: current.status }),
          afterJson: JSON.stringify({ status: alert.status, resolvedAt: new Date().toISOString(), note: note || null }) },
      });
      return alert;
    });
    this.broadcastStatus(id, updated.status, user.sub);
    return this.present(updated);
  }

  private async broadcastStatus(alertId: string, status: string, actorId: string) {
    try {
      const admins = await this.prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } });
      const payload = { id: alertId, alertId, status, actorId, at: new Date().toISOString() };
      for (const admin of admins) this.gateway.sendToUser(admin.id, 'sos:status', payload);
    } catch (error: any) {
      console.error('[SOS] Status broadcast failed:', error?.message);
    }
  }
}
