import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceControlService } from './finance-control.service';

type Row = { id: string; at: Date; type: string; direction: 'IN' | 'OUT' | 'REVENUE' | 'EXPOSURE'; amount: number; status: string; method: string; reference: string; party?: string | null; description: string; orderId?: string | null };

/**
 * One truthful view of money movement. Real money in/out is kept apart from revenue and from cash-ride exposure:
 * a cash ride is never counted as money received by Zana, it shows up as exposure until the driver settles it.
 */
@Controller('admin/finance-flow')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class FinanceFlowController {
  constructor(private prisma: PrismaService, private control: FinanceControlService) {}

  private async rows(from: Date, to: Date): Promise<Row[]> {
    const p: any = this.prisma;
    const range = { gte: from, lte: to };
    const cfg = await this.control.getConfig();
    const [wallet, funds, settlements, commissions, debts, orders, deliveries, trips] = await Promise.all([
      p.walletTransaction.findMany({ where: { createdAt: range }, orderBy: { createdAt: 'desc' }, take: 2000, include: { wallet: { select: { user: { select: { firstName: true, lastName: true, phone: true } } } } } }),
      p.driverPurchaseFund.findMany({ where: { withdrawnAt: range } }),
      p.driverMarketSettlement.findMany({ where: { createdAt: range } }),
      p.commission.findMany({ where: { createdAt: range } }),
      p.commissionDebt.findMany({ where: { paidAt: null } }),
      p.order.findMany({ where: { createdAt: range, paid: true, paymentMethod: 'MOBILE_MONEY' }, select: { id: true, total: true, createdAt: true, trackingCode: true } }),
      p.delivery.findMany({ where: { deliveredAt: range, status: 'DELIVERED', paymentMethod: 'MOBILE_MONEY' }, select: { id: true, fee: true, deliveredAt: true, trackingCode: true } }),
      p.trip.findMany({ where: { completedAt: range, status: 'RIDE_COMPLETED', paymentMethod: 'MOBILE_MONEY' }, select: { id: true, finalFare: true, estimatedFare: true, completedAt: true } }),
    ]);
    const out: Row[] = [];
    const who = (w: any) => [w?.user?.firstName, w?.user?.lastName].filter(Boolean).join(' ') || w?.user?.phone || null;
    for (const t of wallet) {
      const fee = Number(t.fee ?? 0);
      const isWithdrawal = t.amount < 0 && (fee > 0 || /^Withdrawal/i.test(t.reference ?? '') || /Withdrawal/i.test(t.description ?? ''));
      if (t.amount > 0 && t.providerRef) {
        out.push({ id: 'w' + t.id, at: t.createdAt, type: 'WALLET_TOPUP', direction: 'IN', amount: t.amount, status: t.status, method: 'MOBILE_MONEY', reference: t.providerRef, party: who(t.wallet), description: 'Customer wallet top-up' });
      } else if (isWithdrawal) {
        out.push({ id: 'w' + t.id, at: t.createdAt, type: 'WALLET_WITHDRAWAL', direction: 'OUT', amount: Math.abs(t.amount) - fee, status: t.status, method: 'MOBILE_MONEY', reference: t.providerRef ?? t.reference ?? t.id, party: who(t.wallet), description: 'Wallet withdrawal to MoMo' });
        if (fee > 0) {
          out.push({ id: 'f' + t.id, at: t.createdAt, type: 'WITHDRAWAL_FEE', direction: 'IN', amount: fee, status: t.status, method: 'WALLET', reference: t.providerRef ?? t.id, party: who(t.wallet), description: `Withdrawal fee (provider cost ${cfg.withdrawalProviderCost})` });
          if (t.status === 'COMPLETED') out.push({ id: 'fr' + t.id, at: t.createdAt, type: 'WITHDRAWAL_FEE_MARGIN', direction: 'REVENUE', amount: Math.max(0, fee - cfg.withdrawalProviderCost), status: t.status, method: 'WALLET', reference: t.providerRef ?? t.id, party: who(t.wallet), description: 'Zana margin on withdrawal fee' });
        }
      }
    }
    for (const f of funds) out.push({ id: 'pf' + f.id, at: f.withdrawnAt, type: 'MARKET_FLOAT_PAYOUT', direction: 'OUT', amount: f.withdrawnAmount, status: f.payoutStatus ?? f.status, method: 'MOBILE_MONEY', reference: f.payoutRef ?? f.id, party: f.destinationPhone, description: 'Shopping money paid to driver for a market run', orderId: f.orderId });
    for (const s of settlements) {
      out.push({ id: 'ms' + s.id, at: s.createdAt, type: 'MARKET_EARNINGS_PAYOUT', direction: 'OUT', amount: s.payoutAmount, status: s.status, method: 'MOBILE_MONEY', reference: s.payoutRef ?? s.id, party: s.payoutPhone, description: 'Market-run earnings paid straight to driver MoMo', orderId: s.orderId });
      out.push({ id: 'mr' + s.id, at: s.createdAt, type: 'MARKET_MARKUP_ZANA_SHARE', direction: 'REVENUE', amount: s.zanaMarkupShare, status: 'RECORDED', method: 'MARKETPLACE', reference: s.orderId, description: 'Zana share of market markup', orderId: s.orderId });
    }
    for (const c of commissions) out.push({ id: 'c' + c.id, at: c.createdAt, type: 'COMMISSION', direction: 'REVENUE', amount: c.amount, status: 'RECORDED', method: 'PLATFORM', reference: c.tripId ? `TRIP:${c.tripId}` : `DELIVERY:${c.deliveryId}`, description: `Commission ${c.ratePercent}%` });
    for (const d of debts) out.push({ id: 'd' + d.id, at: d.createdAt, type: 'CASH_EXPOSURE', direction: 'EXPOSURE', amount: Math.max(0, d.amount - (d.settledAmount ?? 0)), status: 'OUTSTANDING', method: 'CASH', reference: d.tripId ? `TRIP:${d.tripId}` : `DELIVERY:${d.deliveryId ?? ''}`, party: d.driverId, description: 'Cash collected by driver, commission owed to Zana' });
    for (const o of orders) out.push({ id: 'o' + o.id, at: o.createdAt, type: 'ORDER_PAYMENT', direction: 'IN', amount: o.total, status: 'COMPLETED', method: 'MOBILE_MONEY', reference: o.trackingCode ?? o.id, description: 'Customer mobile-money order payment', orderId: o.id });
    for (const d of deliveries) out.push({ id: 'dl' + d.id, at: d.deliveredAt, type: 'DELIVERY_PAYMENT', direction: 'IN', amount: d.fee, status: 'COMPLETED', method: 'MOBILE_MONEY', reference: d.trackingCode ?? d.id, description: 'Customer mobile-money delivery payment' });
    for (const t of trips) out.push({ id: 't' + t.id, at: t.completedAt, type: 'RIDE_PAYMENT', direction: 'IN', amount: t.finalFare ?? t.estimatedFare, status: 'COMPLETED', method: 'MOBILE_MONEY', reference: `TRIP:${t.id}`, description: 'Customer mobile-money ride payment' });
    return out.sort((a, b) => +new Date(b.at) - +new Date(a.at));
  }

  private range(from?: string, to?: string) {
    const end = to ? new Date(to) : new Date();
    const start = from ? new Date(from) : new Date(end.getTime() - 30 * 86400000);
    if (to && to.length <= 10) end.setHours(23, 59, 59, 999);
    return { start, end };
  }

  @Get('summary')
  async summary(@Query('from') from?: string, @Query('to') to?: string) {
    const { start, end } = this.range(from, to);
    const rows = await this.rows(start, end);
    const sum = (f: (r: Row) => boolean) => rows.filter(f).reduce((s, r) => s + r.amount, 0);
    const done = (r: Row) => ['COMPLETED', 'PAID', 'successful', 'WITHDRAWN', 'RECONCILED', 'RECORDED'].includes(r.status);
    const pendingStatuses = ['PENDING', 'SENT', 'PAYING', 'RETRY', 'pending'];
    const open = await (this.prisma as any).driverMarketSettlement.count({ where: { status: { in: pendingStatuses } } });
    return {
      from: start, to: end,
      moneyReceived: sum(r => r.direction === 'IN' && r.type !== 'WITHDRAWAL_FEE' && done(r)),
      moneyPaidOut: sum(r => r.direction === 'OUT' && done(r)),
      zanaRevenue: sum(r => r.direction === 'REVENUE'),
      pendingPayouts: sum(r => r.direction === 'OUT' && pendingStatuses.includes(r.status)),
      pendingPayoutCount: open,
      cashExposureOutstanding: sum(r => r.direction === 'EXPOSURE'),
      note: 'Cash rides are shown as driver exposure, never as money received.',
    };
  }

  @Get('transactions')
  async transactions(
    @Query('from') from?: string, @Query('to') to?: string, @Query('direction') direction?: string,
    @Query('type') type?: string, @Query('status') status?: string, @Query('q') q?: string, @Query('limit') limit?: string,
  ) {
    const { start, end } = this.range(from, to);
    let rows = await this.rows(start, end);
    if (direction) rows = rows.filter(r => r.direction === direction.toUpperCase());
    if (type) rows = rows.filter(r => r.type === type.toUpperCase());
    if (status) rows = rows.filter(r => String(r.status).toUpperCase() === status.toUpperCase());
    if (q) { const n = q.toLowerCase(); rows = rows.filter(r => [r.reference, r.party, r.description, r.orderId].some(x => String(x ?? '').toLowerCase().includes(n))); }
    return { total: rows.length, rows: rows.slice(0, Math.min(Number(limit) || 300, 1000)) };
  }
}
