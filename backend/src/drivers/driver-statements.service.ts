import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { EmailService } from '../email/email.service';
import { noticeEmail } from '../email/notice-template';

// Weekly statement emailed to every driver who worked last week
// (Monday 00:00 → Sunday 24:00, Kigali time). Monday 08:00 Kigali.
// Figures come from the same ledger the app's earnings screen uses:
// gross fare/fee minus the recorded Commission row (15% fallback).

const KIGALI_OFFSET_MS = 2 * 3600_000;
const DAY = 86_400_000;
const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
const dayFmt = (d: Date) => d.toLocaleDateString('en-GB', { timeZone: 'Africa/Kigali', weekday: 'short', day: 'numeric', month: 'short' });
const DRIVER_URL = (process.env.DRIVER_APP_URL || 'https://driver.zanaride.rw').replace(/\/$/, '');

export function lastKigaliWeek(now = new Date()) {
  const local = new Date(now.getTime() + KIGALI_OFFSET_MS);
  const dow = (local.getUTCDay() + 6) % 7; // Mon=0
  const thisMonLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - dow * DAY;
  const end = new Date(thisMonLocal - KIGALI_OFFSET_MS);
  return { start: new Date(end.getTime() - 7 * DAY), end };
}

@Injectable()
export class DriverStatementsService {
  private readonly logger = new Logger(DriverStatementsService.name);
  constructor(private prisma: PrismaService, private redis: RedisService, private email: EmailService) {}

  async build(driverId: string, start: Date, end: Date) {
    const [trips, deliveries, debts, driver] = await Promise.all([
      this.prisma.trip.findMany({ where: { driverId, status: 'RIDE_COMPLETED', completedAt: { gte: start, lt: end } }, select: { id: true, finalFare: true, estimatedFare: true, paymentMethod: true, completedAt: true, surgeMultiplier: true } }),
      this.prisma.delivery.findMany({ where: { driverId, status: 'DELIVERED', deliveredAt: { gte: start, lt: end } }, select: { id: true, fee: true, paymentMethod: true, deliveredAt: true } }),
      this.prisma.commissionDebt.aggregate({ where: { driverId, paidAt: null }, _sum: { amount: true } }).catch(() => ({ _sum: { amount: 0 } } as any)),
      this.prisma.driver.findUnique({ where: { id: driverId }, select: { rating: true, user: { select: { firstName: true, email: true } } } }),
    ]);
    const commissions = await this.prisma.commission.findMany({
      where: { OR: [{ tripId: { in: trips.map((t) => t.id) } }, { deliveryId: { in: deliveries.map((d) => d.id) } }] },
      select: { tripId: true, deliveryId: true, amount: true },
    });
    const byTrip = new Map(commissions.filter((c) => c.tripId).map((c) => [c.tripId!, c.amount]));
    const byDel = new Map(commissions.filter((c) => c.deliveryId).map((c) => [c.deliveryId!, c.amount]));

    const days = Array.from({ length: 7 }, (_, i) => ({ date: new Date(start.getTime() + i * DAY), jobs: 0, gross: 0, net: 0 }));
    const slot = (d: Date) => days[Math.min(6, Math.max(0, Math.floor((d.getTime() - start.getTime()) / DAY)))];
    let gross = 0, commission = 0, cash = 0, surgeJobs = 0;
    for (const t of trips) {
      const g = t.finalFare ?? t.estimatedFare;
      const c = byTrip.get(t.id) ?? Math.round(g * 0.15);
      gross += g; commission += c;
      if (String(t.paymentMethod).toUpperCase() === 'CASH') cash += g;
      if ((t.surgeMultiplier ?? 1) > 1) surgeJobs++;
      const s = slot(t.completedAt!); s.jobs++; s.gross += g; s.net += g - c;
    }
    for (const d of deliveries) {
      const g = Number(d.fee);
      const c = byDel.get(d.id) ?? Math.round(g * 0.15);
      gross += g; commission += c;
      if (String(d.paymentMethod).toUpperCase() === 'CASH') cash += g;
      const s = slot(d.deliveredAt!); s.jobs++; s.gross += g; s.net += g - c;
    }
    return {
      name: driver?.user?.firstName || 'there', email: driver?.user?.email ?? null, rating: driver?.rating ?? 0,
      rides: trips.length, deliveries: deliveries.length, gross, commission, net: gross - commission, cash, surgeJobs,
      outstanding: Number(debts?._sum?.amount ?? 0), days,
    };
  }

  render(s: Awaited<ReturnType<DriverStatementsService['build']>>, start: Date, end: Date) {
    const period = `${dayFmt(start)} – ${dayFmt(new Date(end.getTime() - 1))}`;
    const best = [...s.days].sort((a, b) => b.net - a.net)[0];
    return noticeEmail({
      preheader: `You earned ${rwf(s.net)} from ${s.rides + s.deliveries} jobs last week.`,
      kicker: `Weekly statement · ${period}`,
      title: `You earned ${rwf(s.net)} last week`,
      paragraphs: [
        `Hi ${s.name}, here is your Zana summary for ${period}.`,
        ...(best && best.net > 0 ? [`Your best day was ${dayFmt(best.date)} with ${rwf(best.net)}.`] : []),
      ],
      rows: [
        { label: 'Rides completed', value: String(s.rides) },
        { label: 'Deliveries completed', value: String(s.deliveries) },
        ...(s.surgeJobs ? [{ label: 'Jobs at a boosted fare', value: String(s.surgeJobs) }] : []),
        { label: 'Fares and fees', value: rwf(s.gross) },
        { label: 'Zana commission', value: `− ${rwf(s.commission)}`, muted: true },
        { label: 'Your earnings', value: rwf(s.net), strong: true },
        { label: 'Collected in cash', value: rwf(s.cash), muted: true },
        ...(s.outstanding > 0 ? [{ label: 'Commission still to pay', value: rwf(s.outstanding), strong: true }] : []),
        ...(s.rating > 0 ? [{ label: 'Your rating', value: `★ ${s.rating.toFixed(2)}` }] : []),
      ],
      table: {
        head: ['Day', 'Jobs', 'Earnings'],
        rows: s.days.map((d) => [dayFmt(d.date), String(d.jobs), d.jobs ? rwf(d.net) : '—']),
        alignRight: [1, 2],
      },
      button: { label: 'See full earnings', url: `${DRIVER_URL}/earnings` },
      note: s.outstanding > 0
        ? 'Commission on cash jobs is added to your balance. Pay it from Earnings in the app to keep going online.'
        : 'Questions about a fare? Reply to support@zanaride.rw with the day and time of the job.',
    });
  }

  @Cron('0 6 * * 1') // Monday 06:00 UTC = 08:00 Kigali
  async weekly() {
    const { start, end } = lastKigaliWeek();
    const [tripDrivers, delDrivers] = await Promise.all([
      this.prisma.trip.findMany({ where: { status: 'RIDE_COMPLETED', completedAt: { gte: start, lt: end }, driverId: { not: null } }, select: { driverId: true }, distinct: ['driverId'] }),
      this.prisma.delivery.findMany({ where: { status: 'DELIVERED', deliveredAt: { gte: start, lt: end }, driverId: { not: null } }, select: { driverId: true }, distinct: ['driverId'] }),
    ]);
    const ids = [...new Set([...tripDrivers, ...delDrivers].map((r) => r.driverId!).filter(Boolean))];
    let sent = 0;
    for (const id of ids) {
      try {
        const key = `stmt:${id}:${start.toISOString().slice(0, 10)}`;
        if (!(await this.redis.setIfAbsent(key, '1', 60 * 60 * 24 * 60).catch(() => false))) continue;
        const s = await this.build(id, start, end);
        if (!s.email) continue;
        if (await this.email.send(s.email, `Your Zana week: ${rwf(s.net)} earned`, this.render(s, start, end))) sent++;
        await new Promise((r) => setTimeout(r, 300)); // gentle on the local MTA
      } catch (e: any) {
        this.logger.error(`Statement for ${id} failed: ${e?.message}`);
      }
    }
    this.logger.log(`Weekly statements: ${sent}/${ids.length} sent`);
    return { drivers: ids.length, sent };
  }

  // Admin preview / resend for one driver (last week).
  async sendOne(driverId: string, to?: string) {
    const { start, end } = lastKigaliWeek();
    const s = await this.build(driverId, start, end);
    const target = to || s.email;
    if (!target) return { sent: false, reason: 'NO_EMAIL' };
    return { sent: await this.email.send(target, `Your Zana week: ${rwf(s.net)} earned`, this.render(s, start, end)), to: target, summary: { ...s, days: undefined } };
  }
}
