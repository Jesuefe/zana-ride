import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { EversendService } from '../wallet/eversend.service';
import {
  TIP_DAILY_LIMIT, TIP_MAX, TIP_MIN, TIP_PRESETS, TIP_WINDOW_MS,
  displayName, tipFlagReason, validateTipAmount, withinTipWindow,
} from './tip.rules';

export const TIP_REF = 'Tip';

type Job = { kind: 'trip' | 'delivery'; id: string; customerId: string; driverId: string | null; completedAt: Date | null; fare: number | null; done: boolean; inProgress: boolean };

/**
 * Tips are optional thank-yous from a customer to a driver. They go straight
 * to the driver's wallet: no commission, no processing fee, and they are not
 * Zana revenue. One tip per job, within 24 hours of completion.
 */
@Injectable()
export class TipsService {
  private readonly logger = new Logger('Tips');
  private sweeping = false;

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private push: PushService,
    private eversend: EversendService,
  ) {}

  get enabled(): boolean {
    return String(this.config.get('TIPS_ENABLED') ?? '').toLowerCase() === 'true';
  }

  private async loadJob(tripId?: string, deliveryId?: string): Promise<Job> {
    if (!!tripId === !!deliveryId) throw new BadRequestException('TIP_JOB_REQUIRED');
    if (tripId) {
      const t = await this.prisma.trip.findUnique({ where: { id: tripId } });
      if (!t) throw new NotFoundException('Trip not found');
      return { kind: 'trip', id: t.id, customerId: t.customerId, driverId: t.driverId, completedAt: t.completedAt, fare: t.finalFare ?? t.estimatedFare ?? null, done: t.status === 'RIDE_COMPLETED', inProgress: t.status === 'RIDE_IN_PROGRESS' };
    }
    const d = await this.prisma.delivery.findUnique({ where: { id: deliveryId! } });
    if (!d) throw new NotFoundException('Delivery not found');
    if (!d.customerId) throw new BadRequestException('TIP_NOT_AVAILABLE');
    return { kind: 'delivery', id: d.id, customerId: d.customerId, driverId: d.driverId, completedAt: d.deliveredAt, fare: d.fee ?? null, done: d.status === 'DELIVERED', inProgress: d.status === 'PICKED_UP' };
  }

  private whereJob(job: Job) {
    return job.kind === 'trip' ? { tripId: job.id } : { deliveryId: job.id };
  }

  /** What the customer app needs to decide whether to show the tip row. */
  async jobStatus(userId: string, tripId?: string, deliveryId?: string) {
    const base = { enabled: this.enabled, presets: TIP_PRESETS, min: TIP_MIN, max: TIP_MAX };
    if (!this.enabled) return { ...base, eligible: false, plannable: false, tipped: false };
    const job = await this.loadJob(tripId, deliveryId);
    if (job.customerId !== userId) throw new ForbiddenException();
    let tip = await this.prisma.tip.findFirst({ where: this.whereJob(job) });
    // A tip chosen during the ride is paid as soon as the ride is done.
    if (tip?.status === 'PLANNED' && job.done) {
      await this.settlePlanned(tip.id).catch((e: any) => this.logger.warn(`planned tip ${tip!.id}: ${e?.message}`));
      tip = await this.prisma.tip.findFirst({ where: this.whereJob(job) });
    }
    const failed = !tip || tip.status === 'FAILED';
    const open = job.done && !!job.driverId && withinTipWindow(job.completedAt);
    return {
      ...base,
      fare: job.fare ?? undefined,
      // During the ride the customer can choose a tip that is paid from the wallet afterwards.
      plannable: job.inProgress && !!job.driverId && (!tip || tip.status === 'FAILED' || tip.status === 'PLANNED'),
      planned: tip?.status === 'PLANNED' ? tip.amount : undefined,
      eligible: open && failed,
      tipped: !!tip && (tip.status === 'COMPLETED' || tip.status === 'PENDING'),
      pending: tip?.status === 'PENDING',
      amount: tip && (tip.status === 'COMPLETED' || tip.status === 'PENDING' || tip.status === 'PLANNED') ? tip.amount : undefined,
      expiresAt: job.completedAt ? new Date(job.completedAt.getTime() + TIP_WINDOW_MS) : undefined,
    };
  }

  /** Customer changes their mind during the ride. */
  async cancelPlan(userId: string, tripId?: string, deliveryId?: string) {
    const job = await this.loadJob(tripId, deliveryId);
    if (job.customerId !== userId) throw new ForbiddenException();
    await this.prisma.tip.deleteMany({ where: { ...this.whereJob(job), status: 'PLANNED' } });
    return { status: 'cancelled' };
  }

  async create(userId: string, body: { tripId?: string; deliveryId?: string; amount: number; method?: string; anonymous?: boolean; phone?: string; otp?: { pinId?: string; pin?: string } }) {
    if (!this.enabled) throw new BadRequestException('TIPS_DISABLED');
    let amount: number;
    try { amount = validateTipAmount(body.amount); } catch (e: any) { throw new BadRequestException(e.message); }
    const method = body.method === 'MOBILE_MONEY' ? 'MOBILE_MONEY' : 'WALLET';

    const job = await this.loadJob(body.tripId, body.deliveryId);
    if (job.customerId !== userId) throw new ForbiddenException();
    const planning = job.inProgress && !job.done;
    if (!planning) {
      if (!job.done || !job.driverId) throw new BadRequestException('TIP_NOT_AVAILABLE');
      if (!withinTipWindow(job.completedAt)) throw new BadRequestException('TIP_WINDOW_CLOSED');
    } else if (!job.driverId) {
      throw new BadRequestException('TIP_NOT_AVAILABLE');
    }

    const driver = await this.prisma.driver.findUnique({ where: { id: job.driverId } });
    if (!driver) throw new BadRequestException('TIP_NOT_AVAILABLE');
    if (driver.userId === userId) throw new BadRequestException('TIP_SELF');

    const dayAgo = new Date(Date.now() - 86400000);
    const todays = await this.prisma.tip.aggregate({ _sum: { amount: true }, where: { customerId: userId, status: { in: ['COMPLETED', 'PENDING', 'PLANNED'] }, createdAt: { gte: dayAgo } } });
    if ((todays._sum.amount ?? 0) + amount > TIP_DAILY_LIMIT) throw new BadRequestException('TIP_DAILY_LIMIT');

    const existing = await this.prisma.tip.findFirst({ where: this.whereJob(job) });
    if (existing && existing.status !== 'FAILED' && !(planning && existing.status === 'PLANNED')) throw new BadRequestException('TIP_ALREADY_SENT');

    const weekAgo = new Date(Date.now() - 7 * 86400000);
    const pairCount = await this.prisma.tip.count({ where: { customerId: userId, driverUserId: driver.userId, status: 'COMPLETED', createdAt: { gte: weekAgo } } });
    const flagReason = tipFlagReason({ amount, jobFare: job.fare, samePairTipsThisWeek: pairCount });
    const anonymous = !!body.anonymous;

    if (planning) {
      // Chosen during the ride, paid from the wallet when the ride ends. Check the wallet can cover it now.
      const w = await this.prisma.wallet.findUnique({ where: { userId } });
      if (!w || w.balance < amount) throw new BadRequestException('Insufficient wallet balance');
      const data = { customerId: userId, driverUserId: driver.userId, amount, method: 'WALLET', status: 'PLANNED', anonymous, flagged: false, flagReason: null as string | null, providerRef: null as string | null, completedAt: null as Date | null, ...(job.kind === 'trip' ? { tripId: job.id } : { deliveryId: job.id }) };
      const row = existing ? await this.prisma.tip.update({ where: { id: existing.id }, data }) : await this.prisma.tip.create({ data });
      return { status: 'planned', tipId: row.id, amount };
    }
    if (method === 'WALLET') return this.payFromWallet(job, userId, driver.userId, amount, anonymous, flagReason, existing?.id);
    return this.startMobileMoney(job, userId, driver.userId, amount, anonymous, flagReason, body.phone, body.otp, existing?.id);
  }

  private async ensureWallet(tx: any, userId: string) {
    return tx.wallet.upsert({ where: { userId }, update: {}, create: { userId } });
  }

  private async payFromWallet(job: Job, customerId: string, driverUserId: string, amount: number, anonymous: boolean, flagReason: string | null, reuseId?: string) {
    const tip = await this.prisma.$transaction(async (tx) => {
      // When settling an existing row, claim it inside the transaction so two
      // callers can never both pay it. A failed debit rolls the claim back too.
      if (reuseId) {
        const claim = await tx.tip.updateMany({ where: { id: reuseId, status: { in: ['PLANNED', 'FAILED'] } }, data: { status: 'COMPLETED' } });
        if (claim.count === 0) throw new BadRequestException('TIP_ALREADY_SENT');
      }
      const cw = await this.ensureWallet(tx, customerId);
      const dw = await this.ensureWallet(tx, driverUserId);
      // The WHERE is evaluated atomically with the write, so two racing tips
      // can never overdraw the wallet.
      const debit = await tx.wallet.updateMany({ where: { id: cw.id, balance: { gte: amount } }, data: { balance: { decrement: amount } } });
      if (debit.count === 0) throw new BadRequestException('Insufficient wallet balance');
      await tx.wallet.update({ where: { id: dw.id }, data: { balance: { increment: amount } } });
      const cAfter = await tx.wallet.findUnique({ where: { id: cw.id } });
      const dAfter = await tx.wallet.findUnique({ where: { id: dw.id } });
      const jobRef = `${job.kind}:${job.id}`;
      await tx.walletTransaction.create({ data: { walletId: cw.id, amount: -amount, balanceBefore: cAfter!.balance + amount, balanceAfter: cAfter!.balance, reference: TIP_REF, description: `Tip to driver (${jobRef})` } });
      await tx.walletTransaction.create({ data: { walletId: dw.id, amount, balanceBefore: dAfter!.balance - amount, balanceAfter: dAfter!.balance, reference: TIP_REF, description: `Tip received (${jobRef})` } });
      const data = { customerId, driverUserId, amount, method: 'WALLET', status: 'COMPLETED', anonymous, flagged: !!flagReason, flagReason, completedAt: new Date(), providerRef: null as string | null, ...(job.kind === 'trip' ? { tripId: job.id } : { deliveryId: job.id }) };
      return reuseId ? tx.tip.update({ where: { id: reuseId }, data }) : tx.tip.create({ data });
    });
    await this.notifyDriver(tip.id);
    return { status: 'completed', tipId: tip.id, amount };
  }

  private async startMobileMoney(job: Job, customerId: string, driverUserId: string, amount: number, anonymous: boolean, flagReason: string | null, phone?: string, otp?: { pinId?: string; pin?: string }, reuseId?: string) {
    const p = String(phone ?? '').trim();
    if (!/^\+?[0-9]{9,15}$/.test(p)) throw new BadRequestException('INVALID_MOBILE_MONEY_NUMBER');
    let cashin;
    try {
      // Customer is debited exactly the tip; Eversend's fee comes out of the collected amount, as for top-ups.
      const collect = await this.eversend.collectAmountForExactDebit(amount);
      cashin = await this.eversend.cashin(p, collect, `ZANA-TIP-${customerId}-${Date.now()}`, otp?.pinId && otp?.pin ? { pinId: otp.pinId, pin: otp.pin } : undefined);
    } catch (err) {
      if (!otp?.pin && this.eversend.isOtpRequired(err)) {
        const sent = await this.eversend.requestCollectionOtp(p);
        return { otpRequired: true, pinId: sent.pinId, status: 'otp_required' };
      }
      throw err;
    }
    const data = { customerId, driverUserId, amount, method: 'MOBILE_MONEY', status: 'PENDING', anonymous, flagged: !!flagReason, flagReason, providerRef: cashin.ref as string, completedAt: null as Date | null, ...(job.kind === 'trip' ? { tripId: job.id } : { deliveryId: job.id }) };
    const tip = reuseId ? await this.prisma.tip.update({ where: { id: reuseId }, data }) : await this.prisma.tip.create({ data });
    return { status: 'pending', tipId: tip.id, ref: cashin.ref };
  }

  /** Settle a mobile-money tip once Eversend has confirmed it. Safe to call twice. */
  private async settlePending(tipId: string): Promise<'completed' | 'failed' | 'pending'> {
    const tip = await this.prisma.tip.findUnique({ where: { id: tipId } });
    if (!tip) throw new NotFoundException('Tip not found');
    if (tip.status !== 'PENDING') return tip.status.toLowerCase() as any;
    if (!tip.providerRef) return 'pending';

    const remote = await this.eversend.getTransaction(tip.providerRef);
    const rs = remote.status?.toLowerCase();
    const failed = rs === 'failed' || rs === 'cancelled' || rs === 'canceled';
    if (failed) {
      await this.prisma.tip.updateMany({ where: { id: tip.id, status: 'PENDING' }, data: { status: 'FAILED' } });
      return 'failed';
    }
    if (rs === 'pending') return 'pending';

    // Only the call that flips PENDING to COMPLETED credits the driver.
    const credited = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.tip.updateMany({ where: { id: tip.id, status: 'PENDING' }, data: { status: 'COMPLETED', completedAt: new Date() } });
      if (claim.count === 0) return false;
      const dw = await this.ensureWallet(tx, tip.driverUserId);
      await tx.wallet.update({ where: { id: dw.id }, data: { balance: { increment: tip.amount } } });
      const after = await tx.wallet.findUnique({ where: { id: dw.id } });
      await tx.walletTransaction.create({ data: { walletId: dw.id, amount: tip.amount, balanceBefore: after!.balance - tip.amount, balanceAfter: after!.balance, reference: TIP_REF, description: 'Tip received (mobile money)', providerRef: null } });
      return true;
    });
    if (credited) await this.notifyDriver(tip.id);
    return 'completed';
  }

  async check(userId: string, tipId: string) {
    const tip = await this.prisma.tip.findUnique({ where: { id: tipId } });
    if (!tip || tip.customerId !== userId) throw new NotFoundException('Tip not found');
    return { status: await this.settlePending(tipId) };
  }

  /** Pay a tip chosen during the ride once the ride is done. If the wallet no longer covers it, the customer is asked again after the ride. */
  private async settlePlanned(tipId: string): Promise<void> {
    const tip = await this.prisma.tip.findUnique({ where: { id: tipId } });
    if (!tip || tip.status !== 'PLANNED') return;
    const job = await this.loadJob(tip.tripId ?? undefined, tip.deliveryId ?? undefined);
    if (!job.done) {
      // A ride that ended without completing (cancelled) never charges.
      if (!job.inProgress && Date.now() - tip.createdAt.getTime() > 6 * 3600 * 1000) await this.prisma.tip.deleteMany({ where: { id: tip.id, status: 'PLANNED' } });
      return;
    }
    const weekAgo = new Date(Date.now() - 7 * 86400000);
    const pairCount = await this.prisma.tip.count({ where: { customerId: tip.customerId, driverUserId: tip.driverUserId, status: 'COMPLETED', createdAt: { gte: weekAgo } } });
    const flagReason = tipFlagReason({ amount: tip.amount, jobFare: job.fare, samePairTipsThisWeek: pairCount });
    try {
      await this.payFromWallet(job, tip.customerId, tip.driverUserId, tip.amount, tip.anonymous, flagReason, tip.id);
    } catch {
      // Wallet no longer covers it (or someone else already paid it): the customer is asked again after the ride.
      await this.prisma.tip.updateMany({ where: { id: tip.id, status: 'PLANNED' }, data: { status: 'FAILED' } });
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const planned = await this.prisma.tip.findMany({ where: { status: 'PLANNED' }, take: 50 });
      for (const t of planned) {
        try { await this.settlePlanned(t.id); } catch (e: any) { this.logger.warn(`planned tip ${t.id}: ${e?.message}`); }
      }
      const pending = await this.prisma.tip.findMany({ where: { status: 'PENDING', method: 'MOBILE_MONEY', createdAt: { gte: new Date(Date.now() - 3 * 86400000) } }, take: 50 });
      for (const t of pending) {
        try { await this.settlePending(t.id); } catch (e: any) { this.logger.warn(`tip ${t.id}: ${e?.message}`); }
      }
    } finally { this.sweeping = false; }
  }

  private async notifyDriver(tipId: string) {
    try {
      const tip = await this.prisma.tip.findUnique({ where: { id: tipId } });
      if (!tip) return;
      const from = await this.prisma.user.findUnique({ where: { id: tip.customerId }, select: { firstName: true } });
      const who = displayName(from?.firstName, tip.anonymous);
      const money = `RWF ${tip.amount.toLocaleString('en-US')}`;
      await this.push.sendToUser(tip.driverUserId, { title: `Tip: ${money}`, body: `${who} says thank you. Murakoze!` }, { type: 'TIP', tipId: tip.id, amount: String(tip.amount) });
    } catch (e: any) {
      this.logger.warn(`tip notify failed: ${e?.message}`);
    }
  }

  // ---- driver and admin views ------------------------------------------------

  async driverSummary(userId: string) {
    const now = new Date();
    const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
    const weekAgo = new Date(now.getTime() - 7 * 86400000);
    const where = (since: Date) => ({ driverUserId: userId, status: 'COMPLETED', createdAt: { gte: since } });
    const [today, week, recent] = await Promise.all([
      this.prisma.tip.aggregate({ _sum: { amount: true }, _count: true, where: where(startOfDay) }),
      this.prisma.tip.aggregate({ _sum: { amount: true }, _count: true, where: where(weekAgo) }),
      this.prisma.tip.findMany({ where: { driverUserId: userId, status: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, take: 20 }),
    ]);
    const names = await this.prisma.user.findMany({ where: { id: { in: [...new Set(recent.map((r) => r.customerId))] } }, select: { id: true, firstName: true } });
    const nm = new Map(names.map((n) => [n.id, n.firstName]));
    return {
      today: { amount: today._sum.amount ?? 0, count: today._count },
      week: { amount: week._sum.amount ?? 0, count: week._count },
      recent: recent.map((r) => ({ id: r.id, amount: r.amount, at: r.createdAt, from: displayName(nm.get(r.customerId), r.anonymous) })),
    };
  }

  async adminList(opts: { days?: number; flaggedOnly?: boolean }) {
    const days = Math.min(365, Math.max(1, opts.days || 30));
    const since = new Date(Date.now() - days * 86400000);
    const where: any = { status: 'COMPLETED', createdAt: { gte: since } };
    if (opts.flaggedOnly) where.flagged = true;
    const [rows, total, flagged] = await Promise.all([
      this.prisma.tip.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 }),
      this.prisma.tip.aggregate({ _sum: { amount: true }, _count: true, where: { status: 'COMPLETED', createdAt: { gte: since } } }),
      this.prisma.tip.count({ where: { status: 'COMPLETED', flagged: true, createdAt: { gte: since } } }),
    ]);
    const ids = [...new Set(rows.flatMap((r) => [r.customerId, r.driverUserId]))];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, phone: true } });
    const u = new Map(users.map((x) => [x.id, x]));
    const nm = (id: string) => { const x = u.get(id); return x ? `${x.firstName ?? ''} ${x.lastName ?? ''}`.trim() || x.phone : id; };
    return {
      days,
      summary: { totalAmount: total._sum.amount ?? 0, count: total._count, flagged },
      tips: rows.map((r) => ({ id: r.id, at: r.createdAt, amount: r.amount, method: r.method, from: nm(r.customerId), to: nm(r.driverUserId), job: r.tripId ? `trip ${r.tripId}` : `delivery ${r.deliveryId}`, flagged: r.flagged, flagReason: r.flagReason })),
    };
  }
}
