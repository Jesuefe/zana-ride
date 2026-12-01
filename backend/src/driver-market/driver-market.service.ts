import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EversendService } from '../wallet/eversend.service';
import { FinanceControlService, getMarketPayoutCost } from '../finance/finance-control.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { PushService } from '../push/push.service';
import { EmailService } from '../email/email.service';

const GEOFENCE_M = Number(process.env.MARKET_GEOFENCE_M || 400);
const DELIVERY_COMMISSION_PERCENT = 15;
const HIDDEN = ['UNAVAILABLE_PENDING', 'REFUNDED', 'REMOVED'];

function distM(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371000, r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(bLat - aLat), dLng = r(bLng - aLng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number) { return distM(aLat, aLng, bLat, bLng) / 1000; }

/**
 * Direct driver ↔ marketplace flow. There is no agent: a paid market order becomes a delivery that any
 * nearby driver can take; the driver gets the customer's goods money (the "float") on his MoMo once he is
 * physically at the market, shops, reconciles the real spend, delivers, and his earnings go straight to MoMo.
 */
@Injectable()
export class DriverMarketService {
  private readonly logger = new Logger(DriverMarketService.name);
  private lastAlertAt = 0;
  private busy = false;

  constructor(
    private prisma: PrismaService,
    private eversend: EversendService,
    private control: FinanceControlService,
    private gateway: ZanaGateway,
    private push: PushService,
    private email: EmailService,
  ) {}

  // ── Dispatch: paid market order → delivery for drivers ─────────────────
  @Cron('*/15 * * * * *')
  async dispatchPaidMarketOrders() {
    if (this.busy) return;
    this.busy = true;
    try {
      const orders = await this.prisma.order.findMany({
        where: { marketId: { not: null }, paid: true, status: { in: ['PENDING', 'CONFIRMED'] as any }, delivery: null, agentId: null } as any,
        include: { items: { include: { product: true } }, customer: { select: { id: true, firstName: true, phone: true } }, market: true },
        take: 20,
      });
      for (const o of orders) {
        try { await this.dispatchOrder(o); } catch (e: any) { this.logger.error(`dispatch ${o.id}: ${e?.message}`); }
      }
    } finally { this.busy = false; }
  }

  private async dispatchOrder(o: any) {
    const m = o.market;
    if (!m || m.lat == null || m.lng == null || o.dropoffLat == null || o.dropoffLng == null) return;
    const receiverPhone = o.receiverPhone?.trim() || o.customer?.phone;
    if (!receiverPhone) return;
    const desc = o.items.filter((i: any) => !HIDDEN.includes(i.status)).map((i: any) => `${i.product?.name ?? 'Item'} ×${i.quantity}`).join(', ') || 'Market order';
    await this.prisma.$transaction(async tx => {
      const claim = await tx.order.updateMany({ where: { id: o.id, status: { in: ['PENDING', 'CONFIRMED'] as any }, agentId: null } as any, data: { status: 'PREPARING' as any } });
      if (claim.count !== 1) return;
      const d = await tx.delivery.create({ data: {
        orderId: o.id, customerId: o.customerId, itemDescription: desc, weight: 'UNDER_1KG' as any,
        pickupAddress: m.name, pickupLat: m.lat, pickupLng: m.lng,
        dropoffAddress: o.dropoffAddress ?? 'Customer location', dropoffLat: o.dropoffLat, dropoffLng: o.dropoffLng,
        receiverName: o.customer?.firstName || 'Customer', receiverPhone,
        distanceKm: Math.round(haversineKm(m.lat, m.lng, o.dropoffLat, o.dropoffLng) * 10) / 10,
        fee: Number(o.deliveryFee ?? 0), status: 'REQUESTED' as any,
        trackingCode: 'ZD' + Math.random().toString(36).slice(2, 8).toUpperCase(),
        paymentMethod: o.paymentMethod, paid: true,
      } as any });
      await tx.auditLog.create({ data: { actorId: null as any, action: 'MARKET_ORDER_DISPATCHED_TO_DRIVERS', entityType: 'ORDER', entityId: o.id, metadataJson: JSON.stringify({ deliveryId: d.id }) } as any });
    }, { isolationLevel: 'Serializable' });
    this.logger.log(`Market order ${o.id} dispatched to drivers`);
  }

  // ── Driver-facing helpers ──────────────────────────────────────────────
  private async myRun(userId: string, deliveryId: string) {
    const driver = await this.prisma.driver.findUnique({ where: { userId }, include: { user: { select: { id: true, phone: true } } } });
    if (!driver) throw new ForbiddenException('Not a driver account');
    const delivery = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!delivery || !delivery.orderId) throw new NotFoundException('Market run not found');
    if (delivery.driverId !== driver.id) throw new ForbiddenException('This run is not assigned to you');
    const order = await this.prisma.order.findUnique({ where: { id: delivery.orderId }, include: { items: { include: { product: true } }, market: true } });
    if (!order || !order.marketId) throw new NotFoundException('Not a market order');
    return { driver, delivery, order };
  }

  private purchaseAmount(order: any) {
    return (order.items ?? []).filter((i: any) => !HIDDEN.includes(i.status)).reduce((s: number, i: any) => {
      const cost = Number(i.referenceCostAtOrder ?? i.product?.referenceCost ?? 0);
      if (!Number.isInteger(cost) || cost <= 0) throw new BadRequestException(`MISSING_MARKET_REFERENCE_COST:${i.id}`);
      return s + cost * Number(i.quantity);
    }, 0);
  }

  async getRun(userId: string, deliveryId: string) {
    const { driver, delivery, order } = await this.myRun(userId, deliveryId);
    const fund = await this.prisma.driverPurchaseFund.findUnique({ where: { deliveryId } });
    const m: any = order.market;
    const dist = driver.lastLat != null && driver.lastLng != null && m?.lat != null ? Math.round(distM(driver.lastLat, driver.lastLng, m.lat, m.lng)) : null;
    return {
      deliveryId, orderId: order.id, trackingCode: delivery.trackingCode, status: delivery.status,
      market: m ? { id: m.id, name: m.name, address: m.address, lat: m.lat, lng: m.lng } : null,
      items: order.items.map((i: any) => ({
        id: i.id, name: i.product?.name ?? 'Item', quantity: i.quantity, status: i.status,
        zanaPrice: i.price, purchaseCost: Number(i.referenceCostAtOrder ?? i.product?.referenceCost ?? 0), actualPurchasePrice: i.actualPurchasePrice ?? null,
      })),
      shoppingMoney: HIDDEN.length ? this.safeAmount(order) : 0,
      fund: fund ? { status: fund.status, authorizedAmount: fund.authorizedAmount, withdrawnAmount: fund.withdrawnAmount, actualSpend: fund.actualSpend, remainingAmount: fund.remainingAmount, payoutStatus: fund.payoutStatus } : null,
      distanceToMarketM: dist, geofenceM: GEOFENCE_M, atMarket: dist != null && dist <= GEOFENCE_M,
    };
  }
  private safeAmount(order: any) { try { return this.purchaseAmount(order); } catch { return 0; } }

  async markUnavailable(userId: string, deliveryId: string, itemId: string) {
    const { delivery, order } = await this.myRun(userId, deliveryId);
    if (!['COURIER_ASSIGNED'].includes(delivery.status as string)) throw new BadRequestException('ITEM_CAN_NO_LONGER_BE_CHANGED');
    const item = order.items.find((i: any) => i.id === itemId);
    if (!item) throw new NotFoundException('Order item not found');
    if ((item as any).status !== 'AVAILABLE') return this.getRun(userId, deliveryId);
    const marketName = (order.market as any)?.name ?? 'the market';
    const name = (item as any).product?.name ?? 'Item';
    await this.prisma.orderItem.update({ where: { id: itemId }, data: { status: 'UNAVAILABLE_PENDING', unavailableAt: new Date() } as any });
    const message = `${name} is currently unavailable at ${marketName}. What would you like us to do?`;
    await this.push.sendToUser(order.customerId, { title: 'Item unavailable — action needed', body: message }, { type: 'ORDER_ITEM_AVAILABILITY_CHOICE', orderId: order.id, itemId }).catch(() => {});
    this.gateway.sendToUser(order.customerId, 'order:item-availability-choice', { orderId: order.id, itemId, productName: name, marketName, message, options: ['REFUND', 'REPLACE', 'REMOVE'] });
    return this.getRun(userId, deliveryId);
  }

  // ── Float: customer's goods money → driver's MoMo, only at the market ───
  async withdrawFloat(userId: string, deliveryId: string) {
    const { driver, delivery, order } = await this.myRun(userId, deliveryId);
    if (delivery.status !== 'COURIER_ASSIGNED') throw new BadRequestException('RUN_NOT_ACTIVE');
    if (!(order as any).paid) throw new BadRequestException('ORDER_NOT_PAID');
    const m: any = order.market;
    if (driver.lastLat == null || driver.lastLng == null || m?.lat == null) throw new BadRequestException('LOCATION_REQUIRED');
    const away = distM(driver.lastLat, driver.lastLng, m.lat, m.lng);
    if (away > GEOFENCE_M) throw new BadRequestException(`NOT_AT_MARKET:${Math.round(away)}:${GEOFENCE_M}`);
    if (order.items.some((i: any) => i.status === 'UNAVAILABLE_PENDING')) throw new BadRequestException('CUSTOMER_ITEM_DECISION_REQUIRED');
    if (!driver.user.phone) throw new BadRequestException('DRIVER_MOMO_NUMBER_REQUIRED');
    const amount = this.purchaseAmount(order);
    if (amount <= 0) throw new BadRequestException('NO_PURCHASABLE_ITEMS');

    // One fund per run. Claim it atomically (AVAILABLE → PAYING) so a double tap can never pay twice.
    let fund = await this.prisma.driverPurchaseFund.findUnique({ where: { deliveryId } });
    if (!fund) {
      try {
        fund = await this.prisma.driverPurchaseFund.create({ data: { orderId: order.id, deliveryId, driverId: driver.id, driverUserId: userId, authorizedAmount: amount, destinationPhone: driver.user.phone } });
      } catch (e: any) { if (e?.code !== 'P2002') throw e; fund = await this.prisma.driverPurchaseFund.findUnique({ where: { deliveryId } }); }
    }
    if (!fund) throw new BadRequestException('FUND_NOT_AVAILABLE');
    if (['WITHDRAWN', 'RECONCILED'].includes(fund.status)) throw new BadRequestException('PURCHASE_FUNDS_ALREADY_WITHDRAWN');
    const claim = await this.prisma.driverPurchaseFund.updateMany({ where: { id: fund.id, status: 'AVAILABLE' }, data: { status: 'PAYING', authorizedAmount: amount, lastError: null } });
    if (claim.count !== 1) throw new BadRequestException('PAYOUT_IN_PROGRESS');

    try {
      const res = await this.eversend.cashout(driver.user.phone, amount, `FLOAT${fund.id}`);
      await this.prisma.driverPurchaseFund.update({ where: { id: fund.id }, data: { status: 'WITHDRAWN', withdrawnAmount: amount, withdrawnAt: new Date(), payoutRef: res.ref, payoutStatus: res.status } });
      await this.control.audit(userId, 'MARKET_FLOAT_PAID', 'DriverPurchaseFund', fund.id, null, { amount, phone: driver.user.phone, ref: res.ref });
      const masked = String(driver.user.phone).replace(/^(.{4}).*(.{3})$/, '$1•••$2');
      void this.notifyDriverMoney(userId, `Shopping money sent · ${amount.toLocaleString()} RWF`, [
        { label: 'Amount', value: `${amount.toLocaleString()} RWF` }, { label: 'Sent to', value: masked }, { label: 'Reference', value: String(res.ref) },
      ], `we sent ${amount.toLocaleString()} RWF of shopping money to your mobile money ${masked}. Use it only for the customer's goods.`);
    } catch (e: any) {
      await this.prisma.driverPurchaseFund.update({ where: { id: fund.id }, data: { status: 'AVAILABLE', lastError: String(e?.message ?? e).slice(0, 300) } });
      await this.maybeAlertLowBalance(e, `Shopping-money payout of RWF ${amount} for order ${order.id}`);
      throw new BadRequestException('PAYOUT_FAILED_TRY_AGAIN');
    }
    return this.getRun(userId, deliveryId);
  }

  async reconcile(userId: string, deliveryId: string, actualSpend: number, actualPrices?: Record<string, number>) {
    const { driver, order } = await this.myRun(userId, deliveryId);
    if (!Number.isInteger(actualSpend) || actualSpend < 0) throw new BadRequestException('INVALID_ACTUAL_SPEND');
    if (actualPrices) {
      for (const [itemId, raw] of Object.entries(actualPrices)) {
        const item = order.items.find((i: any) => i.id === itemId);
        const p = Number(raw);
        if (!item || !Number.isInteger(p) || p < 0) throw new BadRequestException('INVALID_PURCHASE_PRICE');
        const underlying = Number((item as any).referenceCostAtOrder ?? (item as any).product?.referenceCost ?? 0);
        if (underlying > 0 && p > underlying) throw new BadRequestException('PURCHASE_PRICE_EXCEEDS_REFERENCE_COST');
        await this.prisma.orderItem.update({ where: { id: itemId }, data: { actualPurchasePrice: p, referenceCostAtOrder: (item as any).referenceCostAtOrder ?? underlying } as any });
      }
    }
    await this.prisma.$transaction(async tx => {
      const rows = await tx.$queryRawUnsafe<any[]>(`SELECT * FROM "DriverPurchaseFund" WHERE "deliveryId"=$1 AND "status"='WITHDRAWN' FOR UPDATE`, deliveryId);
      if (!rows.length) throw new BadRequestException('PURCHASE_FUNDS_RECONCILIATION_INVALID');
      const fund = rows[0];
      const withdrawn = Number(fund.withdrawnAmount);
      if (actualSpend > withdrawn) throw new BadRequestException('PURCHASE_SPEND_EXCEEDS_WITHDRAWN_FUNDS');
      const remaining = withdrawn - actualSpend;
      await tx.driverPurchaseFund.update({ where: { id: fund.id }, data: { actualSpend, remainingAmount: remaining, status: 'RECONCILED', reconciledAt: new Date() } });
      if (remaining > 0) {
        // Unused goods money: back to the customer, recovered from the driver's earnings wallet (may go negative).
        const cw = await tx.wallet.upsert({ where: { userId: order.customerId }, create: { userId: order.customerId }, update: {} });
        const dw = await tx.wallet.upsert({ where: { userId }, create: { userId }, update: {} });
        const cAfter = await tx.wallet.update({ where: { id: cw.id }, data: { balance: { increment: remaining } } });
        const dAfter = await tx.wallet.update({ where: { id: dw.id }, data: { balance: { decrement: remaining } } });
        await tx.order.update({ where: { id: order.id }, data: { total: { decrement: remaining } } });
        await tx.walletTransaction.create({ data: { walletId: cw.id, amount: remaining, balanceBefore: cw.balance, balanceAfter: cAfter.balance, reference: 'MARKET_UNUSED_REFUND:' + order.id, description: 'Unused shopping money refunded', status: 'COMPLETED' } as any });
        await tx.walletTransaction.create({ data: { walletId: dw.id, amount: -remaining, balanceBefore: dw.balance, balanceAfter: dAfter.balance, reference: 'MARKET_UNUSED_RECOVERY:' + order.id, description: 'Unused shopping money recovered from driver', status: 'COMPLETED' } as any });
      }
    }, { isolationLevel: 'Serializable' });
    await this.control.audit(userId, 'MARKET_FLOAT_RECONCILED', 'DriverPurchaseFund', deliveryId, null, { actualSpend });
    return this.getRun(userId, deliveryId);
  }

  /** Pickup (leaving the market with the goods) needs the shopping money reconciled first. */
  async assertReadyForPickup(deliveryId: string) {
    const d = await this.prisma.delivery.findUnique({ where: { id: deliveryId }, select: { orderId: true } });
    if (!d?.orderId) return;
    const order = await this.prisma.order.findUnique({ where: { id: d.orderId }, include: { items: { include: { product: true } } } });
    if (!order?.marketId || (order as any).agentId) return; // legacy agent orders keep their old flow
    if (order.items.some((i: any) => i.status === 'UNAVAILABLE_PENDING')) throw new BadRequestException('CUSTOMER_ITEM_DECISION_REQUIRED');
    if (this.safeAmount(order) <= 0) return;
    const fund = await this.prisma.driverPurchaseFund.findUnique({ where: { deliveryId } });
    if (!fund || fund.status !== 'RECONCILED') throw new BadRequestException('MARKET_SHOPPING_NOT_RECONCILED');
  }

  isDirectMarketOrder(order: { marketId?: string | null; agentId?: string | null } | null | undefined) {
    return Boolean(order?.marketId && !order?.agentId);
  }

  // ── Settlement at delivery: earnings go straight to the driver's MoMo ───
  /** Proof of money for the driver: a push notification now, plus an email receipt with the reference. */
  private async notifyDriverMoney(userId: string, title: string, lines: { label: string; value: string }[], pushBody: string) {
    await this.push.sendToUser(userId, { title, body: pushBody }, { type: 'DRIVER_MONEY' }).catch(() => {});
    try {
      const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, firstName: true } });
      if (!u?.email) return;
      const rows = lines.map(l => `<tr><td style="padding:6px 0;color:#6b7280">${l.label}</td><td style="padding:6px 0;text-align:right;font-weight:700">${l.value}</td></tr>`).join('');
      await this.email.send(u.email, title, `<div style="font-family:Arial,sans-serif;max-width:480px"><h2 style="margin:0 0 8px">${title}</h2><p>Hi${u.firstName ? ' ' + u.firstName : ''}, ${pushBody}</p><table style="width:100%;border-top:1px solid #e5e7eb;margin-top:12px">${rows}</table><p style="color:#6b7280;font-size:12px">Zana · keep this email as your proof of payment.</p></div>`);
    } catch { /* receipts never block money */ }
  }

  async settleRun(deliveryId: string) {
    const delivery = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!delivery?.orderId || !delivery.driverId) return null;
    const order = await this.prisma.order.findUnique({ where: { id: delivery.orderId }, include: { items: { include: { product: true } } } });
    if (!order || !this.isDirectMarketOrder(order as any)) return null;
    const existing = await this.prisma.driverMarketSettlement.findUnique({ where: { orderId: order.id } });
    if (existing) return existing;
    const driver = await this.prisma.driver.findUnique({ where: { id: delivery.driverId }, include: { user: { select: { id: true, phone: true } } } });
    if (!driver) return null;

    let underlying = 0, customer = 0;
    for (const i of order.items.filter((x: any) => !HIDDEN.includes(x.status))) {
      const u = Number((i as any).referenceCostAtOrder ?? (i as any).product?.referenceCost ?? 0);
      underlying += u * i.quantity; customer += i.price * i.quantity;
    }
    const payoutCost = await getMarketPayoutCost(this.prisma);
    const markup = Math.max(0, customer - underlying - payoutCost); // the folded payout cost pays Eversend, it is not markup
    const cfg = await this.prisma.marketPriceConfig.findFirst();
    const share = cfg?.agentMarkupShare ?? 40;
    const driverShare = Math.round((markup * share) / 100);
    const fee = Number(delivery.fee ?? 0);
    const commission = Math.round((fee * DELIVERY_COMMISSION_PERCENT) / 100);
    let remaining = fee - commission;

    // Net any commission debt the driver already owes Zana against this run's delivery pay.
    let netted = 0;
    const debts = await this.prisma.commissionDebt.findMany({ where: { driverId: driver.id, paidAt: null }, orderBy: { createdAt: 'asc' } });
    for (const d of debts) {
      if (remaining <= 0) break;
      const owed = d.amount - (d.settledAmount ?? 0);
      const pay = Math.min(owed, remaining);
      if (pay <= 0) continue;
      await this.prisma.commissionDebt.update({ where: { id: d.id }, data: { settledAmount: { increment: pay }, ...(pay >= owed ? { paidAt: new Date(), settledVia: 'MARKET_RUN' } : {}) } });
      remaining -= pay; netted += pay;
    }
    const payout = remaining + driverShare;

    let row;
    try {
      row = await this.prisma.driverMarketSettlement.create({ data: {
        orderId: order.id, deliveryId, driverId: driver.id, driverUserId: driver.userId,
        markupAmount: markup, driverMarkupShare: driverShare, zanaMarkupShare: markup - driverShare,
        deliveryFee: fee, deliveryCommission: commission, debtsNetted: netted, payoutAmount: payout,
        payoutPhone: driver.user.phone, status: payout > 0 ? 'PENDING' : 'NO_PAYOUT',
      } });
    } catch (e: any) { if (e?.code === 'P2002') return null; throw e; }
    await this.prisma.commission.create({ data: { deliveryId, amount: commission, ratePercent: DELIVERY_COMMISSION_PERCENT, walletCoveredAmount: 0, debtCreatedAmount: 0 } }).catch(() => {});
    await this.control.audit(driver.userId, 'MARKET_RUN_SETTLED', 'DriverMarketSettlement', row.id, null, { payout, markup, driverShare, fee, commission, netted });
    // Earnings go to the driver's Zana balance, withdrawable whenever he wants (PIN + withdrawal fee).
    // That saves a separate Eversend payout per run. Set MARKET_EARNINGS_TO_WALLET=0 to pay straight to MoMo again.
    if (payout > 0) {
      if (process.env.MARKET_EARNINGS_TO_WALLET === '0') await this.attemptPayout(row.id);
      else await this.creditToWallet(row.id);
    }
    return row;
  }

  private async creditToWallet(id: string) {
    const out: { v?: { userId: string; amount: number; balance: number; orderId: string } } = {};
    await this.prisma.$transaction(async tx => {
      const claim = await tx.driverMarketSettlement.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'PAID', paidAt: new Date(), payoutRef: `WALLET:${id}` } });
      if (claim.count !== 1) return;
      const s = await tx.driverMarketSettlement.findUnique({ where: { id } });
      if (!s) return;
      const wallet = await tx.wallet.upsert({ where: { userId: s.driverUserId }, create: { userId: s.driverUserId, balance: 0 }, update: {} });
      const updated = await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: s.payoutAmount } } });
      await tx.walletTransaction.create({ data: {
        walletId: wallet.id, amount: s.payoutAmount, balanceBefore: wallet.balance, balanceAfter: updated.balance,
        reference: `MARKET_RUN:${s.orderId}`, description: 'Market run earnings', status: 'COMPLETED',
      } as any });
      out.v = { userId: s.driverUserId, amount: s.payoutAmount, balance: updated.balance, orderId: s.orderId };
    }).catch((e: any) => this.logger.error(`creditToWallet ${id}: ${e?.message}`));
    if (out.v) {
      const c = out.v;
      void this.notifyDriverMoney(c.userId, `Earnings added · ${c.amount.toLocaleString()} RWF`, [
        { label: 'Earned', value: `${c.amount.toLocaleString()} RWF` }, { label: 'Balance now', value: `${c.balance.toLocaleString()} RWF` }, { label: 'Order', value: c.orderId.slice(0, 8).toUpperCase() },
      ], `${c.amount.toLocaleString()} RWF from your market run was added to your Zana balance. Withdraw it any time from Earnings.`);
    }
  }

  private async attemptPayout(id: string) {
    const claim = await this.prisma.driverMarketSettlement.updateMany({ where: { id, status: { in: ['PENDING', 'RETRY'] } }, data: { status: 'PAYING', attempts: { increment: 1 } } });
    if (claim.count !== 1) return;
    const s = await this.prisma.driverMarketSettlement.findUnique({ where: { id } });
    if (!s) return;
    if (!s.payoutPhone) { await this.prisma.driverMarketSettlement.update({ where: { id }, data: { status: 'RETRY', lastError: 'NO_PHONE' } }); return; }
    try {
      const res = await this.eversend.cashout(s.payoutPhone, s.payoutAmount, `MKT${s.id}`);
      await this.prisma.driverMarketSettlement.update({ where: { id }, data: { status: res.status === 'successful' ? 'PAID' : 'SENT', payoutRef: res.ref, lastError: null, paidAt: res.status === 'successful' ? new Date() : null } });
    } catch (e: any) {
      await this.prisma.driverMarketSettlement.update({ where: { id }, data: { status: 'RETRY', lastError: String(e?.message ?? e).slice(0, 300) } });
      await this.maybeAlertLowBalance(e, `Market-run earnings payout of RWF ${s.payoutAmount} (order ${s.orderId})`);
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async processPayouts() {
    const retry = await this.prisma.driverMarketSettlement.findMany({ where: { status: 'RETRY', attempts: { lt: 30 } }, take: 10 });
    for (const r of retry) await this.attemptPayout(r.id);
    const sent = await this.prisma.driverMarketSettlement.findMany({ where: { status: 'SENT' }, take: 10 });
    for (const s of sent) {
      try {
        const t = await this.eversend.getTransaction(s.payoutRef || `MKT${s.id}`);
        if (t.status === 'successful') await this.prisma.driverMarketSettlement.update({ where: { id: s.id }, data: { status: 'PAID', paidAt: new Date() } });
        else if (t.status === 'failed') await this.prisma.driverMarketSettlement.update({ where: { id: s.id }, data: { status: 'RETRY', lastError: 'PROVIDER_FAILED' } });
      } catch { /* retry next minute */ }
    }
  }

  async earnings(userId: string) {
    const driver = await this.prisma.driver.findUnique({ where: { userId }, select: { id: true } });
    if (!driver) throw new ForbiddenException('Not a driver account');
    return this.prisma.driverMarketSettlement.findMany({ where: { driverId: driver.id }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  // ── Admin alert when the Eversend wallet can't cover a payout ──────────
  private async maybeAlertLowBalance(err: any, what: string) {
    const msg = String(err?.message ?? err);
    this.logger.error(`${what} failed: ${msg}`);
    if (!/insufficient|balance|not enough|fund|wallet/i.test(msg)) return;
    if (Date.now() - this.lastAlertAt < 30 * 60_000) return;
    this.lastAlertAt = Date.now();
    const to = String(process.env.FOUNDER_ADMIN_EMAILS || '').split(',').map(x => x.trim()).filter(Boolean);
    for (const addr of to) {
      await this.email.send(addr, 'Zana: Eversend balance too low for a payout', `<p><b>Action needed.</b> A payout could not be sent because the Eversend RWF wallet looks too low.</p><p>${what}</p><p>Provider message: ${msg.replace(/</g, '&lt;')}</p><p>Top up the Eversend wallet; Zana will retry automatically every minute.</p>`).catch(() => {});
    }
    await this.control.audit(null, 'EVERSEND_LOW_BALANCE_ALERT', 'Eversend', null, null, { what, msg });
  }
}
