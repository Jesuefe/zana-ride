import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TripStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { EmailService } from '../email/email.service';
import { noticeEmail } from '../email/notice-template';

const KIGALI = 2 * 3600_000;
const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LIVE: TripStatus[] = [TripStatus.REQUESTED, TripStatus.SEARCHING_DRIVER, TripStatus.DRIVER_ASSIGNED, TripStatus.DRIVER_EN_ROUTE, TripStatus.DRIVER_ARRIVED, TripStatus.RIDE_IN_PROGRESS];

// Kigali calendar month containing `d` (offset months back with `back`).
export function kigaliMonth(d = new Date(), back = 0) {
  const l = new Date(d.getTime() + KIGALI);
  const y = l.getUTCFullYear(), m = l.getUTCMonth() - back;
  const start = new Date(Date.UTC(y, m, 1) - KIGALI);
  const end = new Date(Date.UTC(y, m + 1, 1) - KIGALI);
  return { start, end, label: new Date(Date.UTC(y, m, 15)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
}

@Injectable()
export class BusinessService {
  private readonly logger = new Logger(BusinessService.name);
  constructor(private prisma: PrismaService, private redis: RedisService, private email: EmailService) {}

  private fare = (t: { finalFare: number | null; customerPayableFare: number | null; estimatedFare: number }) =>
    t.finalFare != null ? t.finalFare : t.customerPayableFare ?? t.estimatedFare;

  private async spent(where: any, start: Date) {
    const trips = await this.prisma.trip.findMany({
      where: { ...where, requestedAt: { gte: start }, status: { in: [...LIVE, TripStatus.RIDE_COMPLETED] } },
      select: { finalFare: true, customerPayableFare: true, estimatedFare: true },
    });
    return trips.reduce((s, t) => s + this.fare(t), 0);
  }

  // ── Riders ───────────────────────────────────────────────────────────
  async myAccounts(userId: string) {
    const { start } = kigaliMonth();
    const ms = await this.prisma.businessMember.findMany({
      where: { userId, active: true, business: { status: 'ACTIVE' } },
      select: { businessId: true, role: true, monthlyCap: true, business: { select: { name: true, monthlyCap: true } } },
    });
    return Promise.all(ms.map(async (m) => {
      const mine = await this.spent({ businessId: m.businessId, customerId: userId }, start);
      const company = await this.spent({ businessId: m.businessId }, start);
      const left = [m.monthlyCap != null ? m.monthlyCap - mine : null, m.business.monthlyCap != null ? m.business.monthlyCap - company : null]
        .filter((v): v is number => v !== null);
      return { businessId: m.businessId, name: m.business.name, role: m.role, remainingThisMonth: left.length ? Math.max(0, Math.min(...left)) : null };
    }));
  }

  /** Called by TripsService before creating rides billed to a company. */
  async authorizeRide(userId: string, businessId: string | undefined, amount: number) {
    if (!businessId) throw new BadRequestException('BUSINESS_ID_REQUIRED');
    const m = await this.prisma.businessMember.findUnique({
      where: { businessId_userId: { businessId, userId } },
      select: { active: true, monthlyCap: true, business: { select: { status: true, monthlyCap: true } } },
    });
    if (!m || !m.active) throw new ForbiddenException('NOT_A_BUSINESS_MEMBER');
    if (m.business.status !== 'ACTIVE') throw new ForbiddenException('BUSINESS_ACCOUNT_SUSPENDED');
    const { start } = kigaliMonth();
    if (m.monthlyCap != null && (await this.spent({ businessId, customerId: userId }, start)) + amount > m.monthlyCap) throw new ForbiddenException('BUSINESS_PERSONAL_LIMIT_REACHED');
    if (m.business.monthlyCap != null && (await this.spent({ businessId }, start)) + amount > m.business.monthlyCap) throw new ForbiddenException('BUSINESS_MONTHLY_LIMIT_REACHED');
  }

  // ── Managers (company side) ──────────────────────────────────────────
  async managerRides(userId: string, businessId: string, back = 0) {
    const m = await this.prisma.businessMember.findUnique({ where: { businessId_userId: { businessId, userId } }, select: { role: true, active: true } });
    if (!m?.active || m.role !== 'MANAGER') throw new ForbiddenException();
    return this.monthRides(businessId, Math.max(0, Math.min(12, back)));
  }

  async monthRides(businessId: string, back = 0) {
    const { start, end, label } = kigaliMonth(new Date(), back);
    const trips = await this.prisma.trip.findMany({
      where: { businessId, status: TripStatus.RIDE_COMPLETED, completedAt: { gte: start, lt: end } },
      orderBy: { completedAt: 'asc' },
      select: { id: true, completedAt: true, pickupAddress: true, destinationAddress: true, serviceType: true, distanceKm: true, finalFare: true, customerPayableFare: true, estimatedFare: true, customer: { select: { firstName: true, lastName: true, email: true } } },
    });
    const rows = trips.map((t) => ({
      id: t.id, completedAt: t.completedAt, rider: [t.customer?.firstName, t.customer?.lastName].filter(Boolean).join(' ') || t.customer?.email || 'Rider',
      from: t.pickupAddress, to: t.destinationAddress, serviceType: t.serviceType, distanceKm: t.distanceKm, fare: this.fare(t),
    }));
    return { month: label, start, end, rides: rows.length, total: rows.reduce((s, r) => s + r.fare, 0), rows };
  }

  // ── Admin ────────────────────────────────────────────────────────────
  list() {
    return this.prisma.businessAccount.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        members: { select: { id: true, role: true, monthlyCap: true, active: true, user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } },
        invoices: { orderBy: { periodStart: 'desc' }, take: 6 },
      },
    });
  }

  private clean(body: any, partial = false) {
    const data: any = {};
    if (!partial || body.name !== undefined) {
      const name = String(body.name ?? '').trim().slice(0, 120);
      if (!name) throw new BadRequestException('NAME_REQUIRED');
      data.name = name;
    }
    if (!partial || body.billingEmail !== undefined) {
      const e = String(body.billingEmail ?? '').trim().toLowerCase();
      if (!EMAIL_RE.test(e)) throw new BadRequestException('VALID_BILLING_EMAIL_REQUIRED');
      data.billingEmail = e;
    }
    if (body.taxId !== undefined) data.taxId = String(body.taxId ?? '').trim().slice(0, 40) || null;
    if (body.monthlyCap !== undefined) data.monthlyCap = body.monthlyCap === null || body.monthlyCap === '' ? null : Math.max(0, Math.round(Number(body.monthlyCap)) || 0);
    if (body.status !== undefined) {
      if (!['ACTIVE', 'SUSPENDED'].includes(body.status)) throw new BadRequestException('INVALID_STATUS');
      data.status = body.status;
    }
    return data;
  }

  create(body: any) { return this.prisma.businessAccount.create({ data: this.clean(body) }); }
  update(id: string, body: any) { return this.prisma.businessAccount.update({ where: { id }, data: this.clean(body, true) }); }

  async addMember(businessId: string, body: { identifier?: string; role?: string; monthlyCap?: number | null }) {
    const id = String(body.identifier ?? '').trim();
    if (!id) throw new BadRequestException('EMAIL_OR_PHONE_REQUIRED');
    const digits = id.replace(/[^\d]/g, '');
    const phone = digits.startsWith('250') ? `+${digits}` : digits.startsWith('0') ? `+250${digits.slice(1)}` : `+${digits}`;
    const user = await this.prisma.user.findFirst({ where: id.includes('@') ? { email: id.toLowerCase() } : { phone } , select: { id: true } });
    if (!user) throw new NotFoundException('USER_NOT_FOUND: they need a Zana account first');
    const role = body.role === 'MANAGER' ? 'MANAGER' : 'RIDER';
    const monthlyCap = body.monthlyCap == null || (body.monthlyCap as any) === '' ? null : Math.max(0, Math.round(Number(body.monthlyCap)) || 0);
    return this.prisma.businessMember.upsert({
      where: { businessId_userId: { businessId, userId: user.id } },
      create: { businessId, userId: user.id, role, monthlyCap },
      update: { role, monthlyCap, active: true },
    });
  }

  updateMember(memberId: string, body: { role?: string; monthlyCap?: number | null; active?: boolean }) {
    const data: any = {};
    if (body.role !== undefined) data.role = body.role === 'MANAGER' ? 'MANAGER' : 'RIDER';
    if (body.monthlyCap !== undefined) data.monthlyCap = body.monthlyCap === null || (body.monthlyCap as any) === '' ? null : Math.max(0, Math.round(Number(body.monthlyCap)) || 0);
    if (body.active !== undefined) data.active = !!body.active;
    return this.prisma.businessMember.update({ where: { id: memberId }, data });
  }

  // ── Invoices ─────────────────────────────────────────────────────────
  async invoice(businessId: string, back = 1, resend = false) {
    const biz = await this.prisma.businessAccount.findUnique({ where: { id: businessId } });
    if (!biz) throw new NotFoundException('Business not found');
    const m = await this.monthRides(businessId, back);
    if (!m.rides) return { skipped: true, reason: 'NO_RIDES', month: m.month };
    const ym = new Date(m.start.getTime() + KIGALI).toISOString().slice(0, 7).replace('-', '');
    const number = `ZB-${ym}-${businessId.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
    const inv = await this.prisma.businessInvoice.upsert({
      where: { businessId_periodStart: { businessId, periodStart: m.start } },
      create: { businessId, number, periodStart: m.start, periodEnd: m.end, rides: m.rides, total: m.total },
      update: { rides: m.rides, total: m.total },
    });
    if (inv.sentAt && !resend) return { invoice: inv, sent: false, reason: 'ALREADY_SENT' };
    const due = new Date(m.end.getTime() + 15 * 86_400_000);
    const day = (d: Date | null) => (d ? d.toLocaleDateString('en-GB', { timeZone: 'Africa/Kigali', day: '2-digit', month: 'short' }) : '');
    const html = noticeEmail({
      preheader: `${m.rides} rides in ${m.month}: ${rwf(m.total)} due by ${day(due)}.`,
      kicker: `Invoice ${number}`,
      title: `${biz.name}: ${rwf(m.total)} for ${m.month}`,
      paragraphs: [`This is the invoice for rides your team took with Zana in ${m.month}. Payment is due by ${due.toLocaleDateString('en-GB', { timeZone: 'Africa/Kigali', day: 'numeric', month: 'long', year: 'numeric' })}.`],
      rows: [
        { label: 'Invoice number', value: number },
        { label: 'Billing period', value: m.month },
        ...(biz.taxId ? [{ label: 'Your TIN', value: biz.taxId }] : []),
        { label: 'Rides', value: String(m.rides) },
        { label: 'Amount due', value: rwf(m.total), strong: true },
      ],
      table: {
        head: ['Date', 'Rider', 'Trip', 'Fare'],
        rows: m.rows.slice(0, 300).map((r) => [day(r.completedAt), r.rider, `${r.from.split(',')[0]} → ${r.to.split(',')[0]}`, rwf(r.fare)]),
        alignRight: [3],
      },
      note: `${m.rows.length > 300 ? `Showing the first 300 of ${m.rows.length} rides; reply for the full list. ` : ''}To pay or ask about this invoice, reply to this email or write to support@zanaride.rw quoting ${number}.`,
    });
    const sent = await this.email.send(biz.billingEmail, `Zana invoice ${number} · ${m.month} · ${rwf(m.total)}`, html, 'Zana Billing <support@zanaride.rw>');
    if (sent) await this.prisma.businessInvoice.update({ where: { id: inv.id }, data: { sentAt: new Date() } });
    return { invoice: inv, sent };
  }

  markPaid(invoiceId: string, paid: boolean) {
    return this.prisma.businessInvoice.update({ where: { id: invoiceId }, data: paid ? { status: 'PAID', paidAt: new Date() } : { status: 'ISSUED', paidAt: null } });
  }

  @Cron('0 5 1 * *') // 1st of the month, 07:00 Kigali
  async monthlyInvoices() {
    const accounts = await this.prisma.businessAccount.findMany({ select: { id: true } });
    let sent = 0;
    for (const a of accounts) {
      try {
        const r: any = await this.invoice(a.id, 1);
        if (r.sent) sent++;
      } catch (e: any) { this.logger.error(`Invoice for ${a.id} failed: ${e?.message}`); }
    }
    this.logger.log(`Monthly business invoices sent: ${sent}/${accounts.length}`);
    return { accounts: accounts.length, sent };
  }
}
