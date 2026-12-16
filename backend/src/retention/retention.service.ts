import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { kigaliDay, weekStartOf } from '../staff-performance/performance.rules';
import { tierConfig } from './tier.helper';
import { Tier, mergeTierConfig, tierOf, TierConfig } from './tier.rules';
import { DAY, Ev, Product, Risk, Segment, Signals, churnRisk, cohortTable, profileOf, segmentOf } from './retention.rules';

export type CustomerRow = {
  tier: Tier; userId: string; name: string; phone: string; marketingConsent: boolean; signedUpAt: Date; segment: Segment; risk: Risk; riskScore: number; reasons: string[];
  flags: { bad: boolean; lowCsat: boolean }; orders: number; lastAt: Date | null; recencyDays: number | null; usualGapDays: number | null; products: Product[];
};
type Loaded = { rows: CustomerRow[]; eventsBy: Map<string, Ev[]>; users: { id: string; createdAt: Date }[]; at: number };

@Injectable()
export class RetentionService {
  private log = new Logger('Retention');
  private cache: Loaded | null = null;
  constructor(private prisma: PrismaService) {}

  async load(force = false): Promise<Loaded> {
    if (!force && this.cache && Date.now() - this.cache.at < 5 * 60_000) return this.cache;
    const now = new Date();
    const since = new Date(+now - 400 * DAY);
    const [users, trips, orders, parcels, badTrips, badOrders, lowChats] = await Promise.all([
      this.prisma.user.findMany({ where: { role: 'CUSTOMER' }, select: { id: true, firstName: true, lastName: true, phone: true, marketingConsent: true, createdAt: true } }),
      this.prisma.trip.findMany({ where: { status: 'RIDE_COMPLETED', requestedAt: { gte: since } }, select: { customerId: true, requestedAt: true }, take: 300000 }),
      this.prisma.order.findMany({ where: { status: 'DELIVERED', createdAt: { gte: since } }, select: { customerId: true, createdAt: true }, take: 300000 }),
      this.prisma.delivery.findMany({ where: { status: 'DELIVERED', orderId: null, customerId: { not: null }, createdAt: { gte: since } }, select: { customerId: true, createdAt: true }, take: 300000 }),
      this.prisma.trip.findMany({ where: { status: { in: ['DRIVER_CANCELLED', 'NO_DRIVER_FOUND'] }, requestedAt: { gte: new Date(+now - 14 * DAY) } }, select: { customerId: true } }),
      this.prisma.order.findMany({ where: { status: 'CANCELLED', createdAt: { gte: new Date(+now - 14 * DAY) }, NOT: { cancelledBy: 'CUSTOMER' } }, select: { customerId: true } }),
      this.prisma.supportChat.findMany({ where: { csatScore: { lte: 2, not: null }, csatAt: { gte: new Date(+now - 30 * DAY) } }, select: { userId: true } }),
    ]);
    const eventsBy = new Map<string, Ev[]>();
    const add = (id: string | null, at: Date, product: Product) => { if (id) (eventsBy.get(id) ?? eventsBy.set(id, []).get(id)!).push({ at, product }); };
    for (const t of trips) add(t.customerId, t.requestedAt, 'RIDE');
    for (const o of orders) add(o.customerId, o.createdAt, 'ORDER');
    for (const d of parcels) add(d.customerId, d.createdAt, 'DELIVERY');
    const bad = new Set([...badTrips.map(t => t.customerId), ...badOrders.map(o => o.customerId)]);
    const low = new Set(lowChats.map(c => c.userId));
    const tcfg = await tierConfig(this.prisma);
    const rows: CustomerRow[] = users.map(u => {
      const p = profileOf(eventsBy.get(u.id) ?? [], now);
      const seg = segmentOf(p, u.createdAt, now);
      const sig: Signals = { badExperience14d: bad.has(u.id), lowCsat30d: low.has(u.id) };
      const r = churnRisk(p, seg, sig);
      return { tier: tierOf(p.count90, tcfg), userId: u.id, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || 'Customer', phone: u.phone, marketingConsent: u.marketingConsent, signedUpAt: u.createdAt, segment: seg, risk: r.level, riskScore: r.score, reasons: r.reasons, flags: { bad: sig.badExperience14d, lowCsat: sig.lowCsat30d }, orders: p.count, lastAt: p.lastAt, recencyDays: p.recencyDays, usualGapDays: p.usualGapDays ? Math.round(p.usualGapDays) : null, products: p.products };
    });
    this.cache = { rows, eventsBy, users: users.map(u => ({ id: u.id, createdAt: u.createdAt })), at: Date.now() };
    return this.cache;
  }

  private counts(rows: CustomerRow[]) {
    const seg: Record<string, number> = { PROSPECT: 0, NEW: 0, ACTIVE: 0, LOYAL: 0, SLIPPING: 0, LOST: 0 };
    const risk: Record<string, number> = { NONE: 0, MEDIUM: 0, HIGH: 0 };
    for (const r of rows) { seg[r.segment]++; risk[r.risk]++; }
    return { segments: seg, risk };
  }

  async overview(product?: string) {
    const { rows, eventsBy, users } = await this.load();
    const now = new Date();
    const used = rows.filter(r => r.orders > 0);
    const active30 = used.filter(r => (r.recencyDays ?? 999) <= 30).length;
    const repeat = used.filter(r => r.orders >= 2).length;
    const multi = used.filter(r => r.products.length >= 2).length;
    const byProduct: Record<string, number> = { RIDE: 0, ORDER: 0, DELIVERY: 0 };
    for (const r of used) for (const p of r.products) byProduct[p]++;
    const cutoff = new Date(+now - 12 * 7 * DAY);
    const p = (['RIDE', 'ORDER', 'DELIVERY'] as string[]).includes(String(product)) ? (product as Product) : undefined;
    const cohorts = cohortTable(users.filter(u => u.createdAt >= cutoff), eventsBy, weekStartOf, now, p);
    const trend = await this.prisma.retentionSnapshot.findMany({ orderBy: { day: 'desc' }, take: 30 });
    const atRisk = rows.filter(r => r.risk === 'HIGH' && r.segment !== 'LOST');
    return {
      generatedAt: new Date(this.cache!.at), customers: rows.length, ...this.counts(rows),
      kpis: { everUsed: used.length, active30, active30Pct: used.length ? Math.round((active30 / used.length) * 100) : null, repeatPct: used.length ? Math.round((repeat / used.length) * 100) : null, multiProductPct: used.length ? Math.round((multi / used.length) * 100) : null, atRiskReachable: atRisk.filter(r => r.marketingConsent).length, atRiskTotal: atRisk.length },
      tiers: { MEMBER: rows.filter(r => r.tier === 'MEMBER').length, SILVER: rows.filter(r => r.tier === 'SILVER').length, GOLD: rows.filter(r => r.tier === 'GOLD').length },
      byProduct, cohorts, trend: trend.reverse().map(t => ({ day: t.day, ...JSON.parse(t.countsJson) })), product: p ?? 'ALL',
    };
  }

  async getTiers() { return tierConfig(this.prisma); }
  async setTiers(actorId: string, body: unknown): Promise<TierConfig> {
    const next = mergeTierConfig(body);
    await this.prisma.supportConfig.upsert({ where: { key: 'tiers' }, create: { key: 'tiers', value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
    await this.prisma.auditLog.create({ data: { actorId, action: 'TIER_CONFIG_CHANGED', entityType: 'SUPPORT_CONFIG', entityId: 'tiers', afterJson: JSON.stringify(next) } }).catch(() => undefined);
    this.cache = null;
    return next;
  }

  async customers(q: { segment?: string; risk?: string; search?: string; consent?: string; page?: number }) {
    const { rows } = await this.load();
    const s = String(q.search ?? '').trim().toLowerCase();
    let list = rows.filter(r => (!q.segment || r.segment === q.segment) && (!q.risk || r.risk === q.risk) && (q.consent !== '1' || r.marketingConsent) && (!s || r.name.toLowerCase().includes(s) || r.phone.includes(s)));
    list = list.sort((a, b) => b.riskScore - a.riskScore || (b.orders - a.orders));
    const page = Math.max(1, Number(q.page) || 1), size = 50;
    return { total: list.length, page, size, rows: list.slice((page - 1) * size, page * size) };
  }

  async customer(userId: string) {
    const { rows, eventsBy } = await this.load();
    const row = rows.find(r => r.userId === userId) ?? null;
    const recent = [...(eventsBy.get(userId) ?? [])].sort((a, b) => +b.at - +a.at).slice(0, 20);
    return { row, recent };
  }

  // One snapshot per Kigali day, so the dashboard can draw trends.
  @Interval(3600_000)
  async snapshot() {
    try {
      const day = kigaliDay(new Date());
      if (await this.prisma.retentionSnapshot.findUnique({ where: { day } })) return;
      const { rows } = await this.load(true);
      await this.prisma.retentionSnapshot.create({ data: { day, countsJson: JSON.stringify({ ...this.counts(rows), customers: rows.length }) } });
    } catch (e) { this.log.warn(`snapshot: ${(e as Error).message}`); }
  }
}
