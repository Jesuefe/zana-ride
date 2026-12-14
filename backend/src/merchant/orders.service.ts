import { quotePackaging } from '../packaging/packaging.quote';
import { bikeFareForDistance, registerDeliveryRatesSource } from '../common/delivery-fee';
import { debitWalletForPurchase } from '../wallet/service-charge.util';
import { creditCancelledOrder, settleOrderPayment } from '../wallet/order-refund.util';
import { loadFinanceConfig, serviceChargeFor } from '../finance/finance-control.service';
import { getMarketPayoutCost, spreadCostAcrossLines } from '../finance/finance-control.service';
import { ReceiptsService } from '../email/receipts.service';

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)**2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

function calcDeliveryFee(distKm: number): number {
  return bikeFareForDistance(distKm);
}

function calcMarketDeliveryFee(distKm: number): number {
  return bikeFareForDistance(distKm);
}

import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EversendPaymentAdapter } from '../wallet/eversend-payment.adapter';
import { ZanaGateway } from '../gateway/zana.gateway';
import { OrderStatus } from '@prisma/client';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { FinanceService } from '../finance/finance.service';
import { PromoCodesService } from '../promotions/promo-codes.service';
import { notifyOrderPlaced } from './order-notify.util';
import { isOpenNow } from './open-hours';
import { PushService } from '../push/push.service';

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private deliveriesService: DeliveriesService,
    private eversendPayments: EversendPaymentAdapter,
    private gateway: ZanaGateway,
    private finance: FinanceService,
    private promoCodes: PromoCodesService,
    private receipts: ReceiptsService,
    private push: PushService,
  ) {
    registerDeliveryRatesSource(this.prisma);
  }

  // Shared by both order creation and status updates — a small, direct
  // reuse of the exact same per-user room mechanism already proven for
  // merchants and agents, not new infrastructure.
  private async notifyAdmins(event: string, payload: any) {
    try {
      const admins = await this.prisma.user.findMany({
        where: { role: 'ADMIN' as any },
        select: { id: true },
      });
      for (const a of admins) this.gateway.sendToUser(a.id, event, payload);
    } catch (e: any) {
      console.error('[ORDER] Admin notify failed:', e?.message);
    }
  }

  async validatePromoCode(customerId: string, code: string, merchantId: string | undefined, marketId: string | undefined, amount: number, deliveryFee: number) {
    let scope = 'SHOPPING';
    if (merchantId) {
      const merchant = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { category: true, status: true } });
      if (!merchant || merchant.status !== 'APPROVED') throw new BadRequestException('MERCHANT_NOT_AVAILABLE');
      scope = String(merchant.category).toUpperCase() === 'FOOD' ? 'FOOD' : 'SHOPPING';
    } else if (marketId) {
      const market = await this.prisma.market.findUnique({ where: { id: marketId }, select: { id: true } });
      if (!market) throw new BadRequestException('MARKET_NOT_AVAILABLE');
    } else {
      throw new BadRequestException('MERCHANT_OR_MARKET_REQUIRED');
    }
    const campaign = await this.prisma.promoCode.findUnique({ where: { code: String(code).trim().toUpperCase() }, select: { serviceScope: true } });
    const validationScope = campaign?.serviceScope === 'DELIVERIES' ? 'DELIVERIES' : scope;
    const result = await this.promoCodes.validate(customerId, code, validationScope, campaign?.serviceScope === 'DELIVERIES' ? deliveryFee : amount);
    return { code: result.promo.code, discountAmount: result.discountAmount, originalAmount: result.originalAmount, payableAmount: result.payableAmount };
  }

  async create(customerId: string, data: {
    merchantId?: string;
    marketId?: string;
    promotionId?: string;
    items: { productId: string; quantity: number; spiceLevel?: string }[];
    dropoffAddress?: string;
    dropoffLat?: number;
    dropoffLng?: number;
    locationCode?: string;
    receiverPhone?: string;
    note?: string;
    paymentMethod?: 'WALLET' | 'MOBILE_MONEY' | 'CASH';
    deliveryFee?: number;
    expectedPackagingFee?: number;
    promoCode?: string;
  }) {
    // Validate all products exist, are approved, and belong to the merchant.
    if (!data.merchantId && !data.marketId) {
      throw new BadRequestException('MERCHANT_OR_MARKET_REQUIRED');
    }

    // Previously only the product's own status/available flags were
    // checked here — a merchant suspended after their products were
    // already approved could still receive new orders indefinitely,
    // since nothing here ever looked at the merchant's own status at
    // all, only the individual product's.
    let merchantCategory = 'GOODS';
    if (data.merchantId) {
      const merchant = await this.prisma.merchant.findUnique({
        where: { id: data.merchantId }, select: { status: true, category: true, isOpen: true, openingHours: true },
      });
      if (!merchant || merchant.status !== 'APPROVED') {
        throw new BadRequestException('MERCHANT_NOT_AVAILABLE');
      }
      if (!isOpenNow(merchant)) throw new BadRequestException('MERCHANT_CLOSED');
      merchantCategory = String(merchant.category ?? 'GOODS');
    }

    const products = await this.prisma.product.findMany({
      where: {
        id: { in: data.items.map(i => i.productId) },
        ...(data.marketId ? { marketId: data.marketId } : { merchantId: data.merchantId }),
        status: 'APPROVED',
        available: true,
      },
    });

    if (products.length !== new Set(data.items.map(i => i.productId)).size) {
      throw new BadRequestException('One or more products are unavailable');
    }

    // Dishes that offer spice levels need a valid choice; other dishes ignore it.
    const SPICE = ['NONE', 'MILD', 'MEDIUM', 'HOT', 'EXTRA_HOT'];
    const spiceFor = (item: { productId: string; spiceLevel?: string }) => {
      const p = products.find(x => x.id === item.productId) as any;
      if (!p?.spiceLevels) return null;
      const lvl = String(item.spiceLevel ?? 'MEDIUM').toUpperCase();
      if (!SPICE.includes(lvl)) throw new BadRequestException('INVALID_SPICE_LEVEL');
      return lvl;
    };
    const itemPriceOverrides = new Map<string, number>();
    if (data.promotionId) {
      if (!data.merchantId) throw new BadRequestException('PROMOTIONS_REQUIRE_A_MERCHANT_ORDER');
      const promotion = await this.prisma.merchantPromotion.findFirst({
        where: { id: data.promotionId, merchantId: data.merchantId, status: 'APPROVED', startsAt: { lte: new Date() }, endsAt: { gt: new Date() } },
        include: { items: { include: { product: true } } },
      });
      if (!promotion) throw new BadRequestException('PROMOTION_NOT_AVAILABLE');
      if (promotion.items.length < 2) throw new BadRequestException('PROMOTION_COMBO_INVALID');
      const selected = new Map(data.items.map(item => [item.productId, item.quantity]));
      for (const promoItem of promotion.items) {
        if (selected.get(promoItem.productId) !== 1) throw new BadRequestException('ADD_EACH_COMBO_PRODUCT_ONCE_TO_USE_THIS_PROMOTION');
      }
      const regularComboTotal = promotion.items.reduce((sum, item) => sum + item.product.price, 0);
      if (promotion.comboPrice <= 0 || promotion.comboPrice >= regularComboTotal) throw new BadRequestException('PROMOTION_PRICE_INVALID');
      let allocated = 0;
      promotion.items.forEach((item, index) => {
        const adjusted = index === promotion.items.length - 1
          ? promotion.comboPrice - allocated
          : Math.floor(item.product.price * promotion.comboPrice / regularComboTotal);
        itemPriceOverrides.set(item.productId, adjusted);
        allocated += adjusted;
      });
    }
    // Market orders: the Eversend payout cost (float + earnings payouts) is folded into product prices.
    if (data.marketId) {
      const uplift = spreadCostAcrossLines(
        data.items.map(i => ({ productId: i.productId, unitPrice: products.find(p => p.id === i.productId)!.price, quantity: i.quantity })),
        await getMarketPayoutCost(this.prisma),
      );
      for (const [pid, extra] of uplift) itemPriceOverrides.set(pid, products.find(p => p.id === pid)!.price + extra);
    }
    const total = data.items.reduce((sum, item) => {
      const product = products.find(p => p.id === item.productId)!;
      return sum + (itemPriceOverrides.get(product.id) ?? product.price) * item.quantity;
    }, 0);

    // Never trust a fee sent by the client — recompute it from the
    // merchant's own coordinates to the drop-off point.
    let originLat: number | null = null;
    let originLng: number | null = null;
    let sellerName: string | undefined;
    let prepMinutes = 20;

    if (data.marketId) {
      const market = await this.prisma.market.findUnique({
        where: { id: data.marketId },
        select: { lat: true, lng: true, name: true, prepMinutes: true },
      });
      originLat = market?.lat ?? null;
      originLng = market?.lng ?? null;
      sellerName = market?.name;
      prepMinutes = (market as any)?.prepMinutes ?? 20;
    } else {
      const merchantRecord = await this.prisma.merchant.findUnique({
        where: { id: data.merchantId! },
        select: { businessLat: true, businessLng: true, businessName: true, prepMinutes: true },
      });
      originLat = merchantRecord?.businessLat ?? null;
      originLng = merchantRecord?.businessLng ?? null;
      sellerName = merchantRecord?.businessName;
      prepMinutes = merchantRecord?.prepMinutes ?? 20;
    }

    let distKm = 3; // fallback when the seller hasn't set a location yet
    if (originLat != null && originLng != null && data.dropoffLat != null && data.dropoffLng != null) {
      distKm = haversineKm(originLat, originLng, data.dropoffLat, data.dropoffLng);
    }

    const deliveryFee = data.marketId ? calcMarketDeliveryFee(distKm) : calcDeliveryFee(distKm);
    const originalGrandTotal = total + deliveryFee;
    const serviceScope = merchantCategory.toUpperCase() === 'FOOD' ? 'FOOD' : 'SHOPPING';
    const promoBase = data.promoCode
      ? (await this.prisma.promoCode.findUnique({ where: { code: String(data.promoCode).trim().toUpperCase() }, select: { serviceScope: true } }))?.serviceScope === 'DELIVERIES'
        ? deliveryFee
        : serviceScope === 'FOOD' || serviceScope === 'SHOPPING' ? total : originalGrandTotal
      : originalGrandTotal;
    const promo = data.promoCode
      ? await this.promoCodes.validate(customerId, data.promoCode, (await this.prisma.promoCode.findUnique({ where: { code: String(data.promoCode).trim().toUpperCase() }, select: { serviceScope: true } }))?.serviceScope === 'DELIVERIES' ? 'DELIVERIES' : serviceScope, promoBase)
      : null;
    const promoDiscount = promo?.discountAmount ?? 0;
    // Packaging is priced here from the merchant's rules and Zana's catalog - never from the client.
    // It sits outside the promo base, so existing promo and commission maths are unchanged.
    const packaging = data.merchantId
      ? await quotePackaging(this.prisma, data.merchantId, data.items.map(i => ({ productId: i.productId, quantity: i.quantity, productName: products.find(p => p.id === i.productId)?.name })))
      : { lines: [], total: 0, merchantType: null };
    if (data.expectedPackagingFee != null && data.expectedPackagingFee !== packaging.total) {
      throw new BadRequestException(`PACKAGING_CHANGED:${packaging.total}`);
    }
    const grandTotal = Math.max(0, originalGrandTotal - promoDiscount) + packaging.total;
    const paymentMethod = data.paymentMethod ?? 'WALLET';

    // Food, shop and gift orders are online-payment only.
    if (paymentMethod === 'CASH') {
      throw new BadRequestException('CASH_NOT_ACCEPTED_FOR_ORDERS');
    }

    // ── Wallet: check the balance and debit before the order exists ────────
    const serviceCharge = paymentMethod === 'WALLET' ? serviceChargeFor(grandTotal, await loadFinanceConfig(this.prisma)) : 0;
    // Mobile money carries the same processing fee on top, so Eversend collects exactly what the checkout showed.
    const momoCharge = paymentMethod === 'MOBILE_MONEY' ? serviceChargeFor(grandTotal, await loadFinanceConfig(this.prisma)) : 0;
    if (paymentMethod === 'WALLET') {
      const wallet = await this.prisma.wallet.findUnique({ where: { userId: customerId } });
      const balance = wallet?.balance ?? 0;
      if (!wallet || balance < grandTotal + serviceCharge) {
        throw new BadRequestException(
          `INSUFFICIENT_WALLET_BALANCE:${balance}:${grandTotal + serviceCharge}`,
        );
      }
    }

    const trackingCode = 'ZN' + Math.random().toString(36).slice(2, 8).toUpperCase();

    const order = await this.prisma.$transaction(async tx => {
      const createdOrder = await tx.order.create({
        data: {
          customerId,
          merchantId: data.merchantId ?? null,
          marketId: data.marketId ?? null,
          promotionId: data.promotionId ?? null,
          total: grandTotal,
          serviceCharge: momoCharge,
          promoCode: promo?.promo.code ?? null,
          promoDiscount,
          deliveryFee,
          packagingFee: packaging.total,
          status: OrderStatus.PENDING,
          prepMinutes,
          paymentMethod,
          trackingCode,
          dropoffAddress: data.dropoffAddress,
          dropoffLat: data.dropoffLat,
          dropoffLng: data.dropoffLng,
          receiverPhone: data.receiverPhone,
          note: data.note,
          items: {
            create: data.items.map(item => ({
              productId: item.productId,
              quantity: item.quantity,
              price: itemPriceOverrides.get(item.productId) ?? products.find(p => p.id === item.productId)!.price,
              referenceCostAtOrder: products.find(p => p.id === item.productId)!.referenceCost,
              spiceLevel: spiceFor(item),
            })),
          },
      } as any,
        include: { items: { include: { product: true } }, merchant: true },
      });
      if (packaging.lines.length) {
        await tx.orderPackagingLine.createMany({ data: packaging.lines.map(l => ({ ...l, orderId: createdOrder.id })) });
      }
      if (promo) {
        await this.promoCodes.reserve(tx, {
          promo: promo.promo, userId: customerId, serviceScope: promo.promo.serviceScope,
          originalAmount: promo.originalAmount, discountAmount: promo.discountAmount,
          payableAmount: promo.payableAmount, orderId: createdOrder.id,
        });
      }
      return createdOrder;
    }, { isolationLevel: 'Serializable' });

    // ── Take the money ─────────────────────────────────────────────────────
    let paymentPending = false;
    if (paymentMethod === 'WALLET') {
      await this.debitWallet(customerId, grandTotal, order.id, sellerName, serviceCharge);
      await this.prisma.order.update({
        where: { id: order.id }, data: { paid: true } as any,
      });
      console.log(`[ORDER] ${trackingCode} paid from wallet | ${grandTotal} RWF`);
    } else if (paymentMethod === 'MOBILE_MONEY') {
      const customer = await this.prisma.user.findUnique({
        where: { id: customerId }, select: { phone: true },
      });
      if (customer?.phone) {
        try {
          const res = await this.eversendPayments.collectMobileMoney(customer.phone, grandTotal + momoCharge, `ZANA-ORDER-${order.id}`);
          await this.prisma.order.update({
            where: { id: order.id }, data: { momoRef: res.ref } as any,
          });
          console.log(`[ORDER] ${trackingCode} MoMo prompt sent to ${customer.phone} | ${grandTotal + momoCharge} RWF (incl. ${momoCharge} fee)`);
        } catch (e: any) {
          if (this.eversendPayments.isOtpRequired(e)) {
            // Eversend needs the customer's one-time code first. The order stays unpaid and the
            // customer's app opens the payment screen to take the code and finish paying.
            paymentPending = true;
            console.log(`[ORDER] ${trackingCode} waiting for the customer to confirm payment (code needed)`);
          } else {
            console.error('[ORDER] MoMo charge failed:', e?.message);
            throw new BadRequestException('MOMO_CHARGE_FAILED');
          }
        }
      }
    }

    // Ring recipients only after payment is confirmed (wallet now, MoMo once Eversend confirms).
    if (paymentMethod === 'WALLET') await notifyOrderPlaced(this.prisma, this.gateway, order.id, this.push);

    return { ...order, trackingCode, paymentPending };
  }

  // Debit the customer's wallet, guarded by an atomic conditional decrement
  // rather than a $transaction wrapping a plain read-then-write — the
  // latter looks safe but Postgres's default isolation does not lock the
  // row just because the statements sit inside a transaction block, so two
  // orders racing for the same wallet could otherwise both pass a stale
  // balance check and both succeed.
  private async debitWallet(userId: string, amount: number, orderId: string, merchantName?: string, charge = 0) {
    const r = await debitWalletForPurchase(this.prisma, {
      userId, price: amount, charge, reference: orderId,
      description: merchantName ? `Order — ${merchantName}` : 'Marketplace order',
    });
    console.log(`[WALLET] Order ${orderId} | -${amount} RWF${charge ? ` (+${charge} service charge)` : ''} | ${r.before} → ${r.after}`);
  }

  /** Tell the seller (or market agents) and admins a paid order has arrived. */
  /** The customer's unpaid MoMo order waiting for them to confirm the payment (if any). */
  async pendingPaymentFor(customerId: string) {
    const o: any = await this.prisma.order.findFirst({
      where: { customerId, paymentMethod: 'MOBILE_MONEY', paid: false, momoRef: null, status: OrderStatus.PENDING, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } } as any,
      orderBy: { createdAt: 'desc' },
      include: { customer: { select: { phone: true } } },
    });
    if (!o) return null;
    return { kind: 'order', id: o.id, amount: o.total + (o.serviceCharge ?? 0), phone: o.customer?.phone ?? '' };
  }

  /** Customer pays a MoMo order from their own app: starts the charge, asking for Eversend's code first if needed. */
  async payOrderMomo(orderId: string, customerId: string, phone?: string, otp?: { pinId: string; pin: string }) {
    const o: any = await this.prisma.order.findUnique({ where: { id: orderId }, include: { customer: { select: { phone: true } } } });
    if (!o) throw new NotFoundException('Order not found');
    if (o.customerId !== customerId) throw new ForbiddenException('Not your order');
    if (o.paid) return { ref: o.momoRef, status: 'already_paid' };
    if (o.status === OrderStatus.CANCELLED) throw new BadRequestException('ORDER_CANCELLED');
    const chargePhone = phone?.trim() || o.customer?.phone;
    if (!chargePhone) throw new BadRequestException('NO_PHONE_NUMBER');
    try {
      const res = await this.eversendPayments.collectMobileMoney(chargePhone, o.total + (o.serviceCharge ?? 0), `ZANA-ORDER-${o.id}${otp ? '-' + Date.now() % 100000 : ''}`, otp);
      await this.prisma.order.update({ where: { id: o.id }, data: { momoRef: res.ref } as any });
      return { ref: res.ref, status: 'pending' };
    } catch (e: any) {
      if (!otp && this.eversendPayments.isOtpRequired(e)) {
        const sent = await this.eversendPayments.requestCollectionOtp(chargePhone);
        return { otpRequired: true, pinId: sent.pinId, status: 'otp_required' };
      }
      console.error('[ORDER] MoMo charge failed:', e?.message);
      throw new BadRequestException(`MOMO_CHARGE_FAILED: ${e?.message ?? 'unknown'}`);
    }
  }

  // Poll Eversend for a MoMo order and mark it paid once it settles.
  async checkOrderPayment(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    const ref = (order as any).momoRef;
    if ((order as any).paid) return { paid: true, status: 'successful' };
    if (!ref) return { paid: false, status: 'NOT_STARTED' };

    try {
      const res = await this.eversendPayments.getCollectionStatus(ref);
      if (res.status === 'successful') {
        const outcome = await settleOrderPayment(this.prisma, orderId);
        if (outcome === 'paid') await notifyOrderPlaced(this.prisma, this.gateway, orderId, this.push);
        if ((order as any).status === OrderStatus.CANCELLED || outcome === 'refunded') {
          return { paid: false, status: 'refunded' };
        }
        return { paid: true, status: res.status };
      }
      return { paid: false, status: res.status };
    } catch {
      return { paid: false, status: 'pending' };
    }
  }

  async findForCustomer(customerId: string) {
    return this.prisma.order.findMany({
      where: { customerId },
      include: {
        items: { include: { product: true } },
        merchant: true,
        delivery: {
          include: {
            driver: { select: { id: true, lastLat: true, lastLng: true, vehicle: true, plate: true, rating: true, user: { select: { firstName: true, phone: true } } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findForMerchant(merchantId: string) {
    return this.prisma.order.findMany({
      // An order paid by mobile money is not the merchant's until the payment is confirmed.
      where: { merchantId, NOT: { paymentMethod: 'MOBILE_MONEY', paid: false } } as any,
      include: {
        items: { include: { product: true } },
        packagingLines: true,
        customer: true,
        merchant: { select: { businessName: true, prepMinutes: true, deliveryMinutes: true } },
        delivery: {
          include: {
            driver: {
              select: {
                id: true, vehicle: true, plate: true,
                user: { select: { firstName: true, phone: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findForMerchantById(merchantId: string, id: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, merchantId, NOT: { paymentMethod: 'MOBILE_MONEY', paid: false } } as any,
      include: {
        items: { include: { product: true } },
        packagingLines: true,
        customer: true,
        merchant: { select: { businessName: true, prepMinutes: true, deliveryMinutes: true } },
        delivery: {
          include: {
            driver: {
              select: {
                id: true, vehicle: true, plate: true,
                user: { select: { firstName: true, phone: true } },
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async findById(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { items: { include: { product: true } }, merchant: true, customer: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async updateStatus(id: string, status: OrderStatus, opts: { reason?: string; by?: 'MERCHANT' | 'CUSTOMER' | 'ADMIN' | 'SYSTEM' } = {}) {
    // Every cancellation, including a merchant rejecting an order, has to
    // refund: never just write the status.
    if (status === OrderStatus.CANCELLED) return this.cancelOrder(id, opts.reason, opts.by ?? 'SYSTEM');
    const cur: any = await this.prisma.order.findUnique({ where: { id }, select: { paid: true, paymentMethod: true } as any });
    if (cur && cur.paymentMethod === 'MOBILE_MONEY' && !cur.paid) throw new BadRequestException('ORDER_NOT_PAID');
    const order = await this.prisma.order.update({
      where: { id },
      data: { status, updatedAt: new Date() },
      include: {
        market: true,
        merchant: { include: { user: true } },
        customer: true,
        items: { include: { product: true } },
      },
    });

    // Financial settlement is idempotent and owns the merchant/agent ledger + wallet credit.
    if (status === OrderStatus.DELIVERED) {
      await this.promoCodes.completeReservation(undefined, id).catch(() => {});
      try {
        await this.finance.settleOrder(id);
      } catch (e: any) {
        console.error(`[ORDER] Settlement failed for ${id}:`, e?.message);
        throw e;
      }
      this.receipts.orderCompleted(id);
    }

    // Admin's order screen previously had no live path at all for this —
    // manual refresh only, regardless of what changed.
    await this.notifyAdmins('order:status', { orderId: id, status });

    // When merchant marks READY_FOR_PICKUP — auto-dispatch a Zana driver
    if (status === OrderStatus.READY_FOR_PICKUP) {
      try {
        const seller: any = (order as any).market ?? order.merchant;
        const isMarket = !!(order as any).marketId;
        const pickupAddress = isMarket
          ? (seller?.address ?? seller?.name ?? 'Market')
          : (seller?.businessAddress ?? seller?.businessName ?? 'Merchant');
        const pickupLat = (isMarket ? seller?.lat : seller?.businessLat) ?? -1.9536;
        const pickupLng = (isMarket ? seller?.lng : seller?.businessLng) ?? 30.0605;
        const itemDesc = order.items.map(i => `${i.product.name} ×${i.quantity}`).join(', ');
        const totalRwf = order.items.reduce((s, i) => s + i.product.price * i.quantity, 0);

        const distKm = Math.max(0.5, haversineKm(pickupLat, pickupLng, order.dropoffLat ?? -1.97, order.dropoffLng ?? 30.12));
        // The customer already paid the authoritative order delivery fee.
        // Never recalculate a second fee at dispatch time; that could make
        // the delivery ledger disagree with what the customer was charged.
        const fee = order.deliveryFee ?? 0;
        const dispatchedDelivery = await this.prisma.delivery.create({
          data: {
            customerId: order.customerId,
            orderId: order.id,
            merchantId: order.merchantId ?? null,
            status: 'REQUESTED',
            trackingCode: 'ZD' + Math.random().toString(36).slice(2, 8).toUpperCase(),
            paid: true, // the customer already paid for the order up front
            // The delivery fee is part of the already-paid marketplace
            // order. Preserve the order's payment method for the delivery
            // commission ledger; do not charge the customer again.
            paymentMethod: order.paymentMethod,
            pickupAddress,
            pickupLat,
            pickupLng,
            dropoffAddress: order.dropoffAddress ?? 'Customer location',
            dropoffLat: order.dropoffLat ?? -1.97,
            dropoffLng: order.dropoffLng ?? 30.12,
            itemDescription: itemDesc,
            receiverPhone: order.customer.phone,
            weight: 'UNDER_1KG',
            distanceKm: Math.round(distKm * 10) / 10,
            fee,
          },
        });
        await this.notifyAdmins('order:delivery-created', {
          orderId: id, deliveryId: dispatchedDelivery.id,
        });
      } catch (e) {
        // Non-fatal — delivery dispatch failure doesn't block order update
        console.error('Delivery dispatch failed:', e);
      }
    }

    return order;
  }

  // order.agentId stores the Agent model's own id, not the underlying
  // User id the wallet actually lives on — one extra lookup to reach
  // the payable account.
  private async resolveAgentPayeeUserId(agentId?: string | null): Promise<string | null> {
    if (!agentId) return null;
    const agent = await this.prisma.agent.findUnique({ where: { id: agentId }, select: { userId: true } });
    return agent?.userId ?? null;
  }

  async cancelOrder(id: string, reason?: string, by: 'MERCHANT' | 'CUSTOMER' | 'ADMIN' | 'SYSTEM' = 'SYSTEM') {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Order not found');
    if (!['PENDING', 'CONFIRMED'].includes(order.status)) {
      throw new BadRequestException('ORDER_CAN_NO_LONGER_BE_CANCELLED');
    }
    // A mobile-money payment can succeed before anything has asked Eversend.
    // If Eversend cannot be reached, the reconcile sweep refunds it later.
    const momoRef = (order as any).momoRef;
    if (!(order as any).paid && order.paymentMethod === 'MOBILE_MONEY' && momoRef) {
      try {
        const res = await this.eversendPayments.getCollectionStatus(momoRef);
        if (res.status === 'successful') await settleOrderPayment(this.prisma, id);
      } catch { /* left to the sweep */ }
    }
    const result = await this.prisma.$transaction(async tx => {
      // Claim first: only one caller can cancel, and the row stays locked
      // while we read whether it was paid.
      const claimed = await tx.order.updateMany({
        where: { id, status: { in: [OrderStatus.PENDING, OrderStatus.CONFIRMED] } },
        data: { status: OrderStatus.CANCELLED, cancelReason: reason?.slice(0, 200) ?? null, cancelledBy: by } as any,
      });
      if (claimed.count !== 1) throw new BadRequestException('ORDER_CAN_NO_LONGER_BE_CANCELLED');
      const current: any = await tx.order.findUnique({ where: { id } });
      if (current.paid && ['WALLET', 'MOBILE_MONEY'].includes(current.paymentMethod)) {
        await creditCancelledOrder(tx, current);
      }
      return tx.order.update({ where: { id }, data: { paid: false, updatedAt: new Date() } as any, include: { items: { include: { product: true } }, customer: true, market: true, merchant: true } });
    });
    await this.promoCodes.cancelReservation(undefined, id).catch(() => {});
    await this.notifyAdmins('order:status', { orderId: id, status: OrderStatus.CANCELLED });
    if (by === 'MERCHANT' || by === 'ADMIN') {
      // Tell the customer straight away, with the reason given.
      const who = by === 'ADMIN' ? 'Zana cancelled your order' : 'The shop could not take your order';
      this.push.sendToUser(order.customerId, { title: 'Your order was declined', body: reason ? `${who}: ${reason}. You have been refunded.` : `${who}. You have been refunded.` }, { type: 'ORDER_DECLINED', orderId: id }).catch(() => {});
      this.gateway.sendToUser(order.customerId, 'order:status', { orderId: id, status: 'CANCELLED', reason: reason ?? null });
    }
    if (order.marketId) {
      const agents = await this.prisma.agent.findMany({ where: { marketId: order.marketId, active: true }, select: { userId: true } });
      for (const a of agents) this.gateway.sendToUser(a.userId, 'order:cancelled', { orderId: id });
    }
    return result;
  }

  /** Admin nudge: push the merchant about an order that is waiting. */
  async nudgeMerchantAboutOrder(orderId: string) {
    const o: any = await this.prisma.order.findUnique({ where: { id: orderId }, include: { merchant: { select: { userId: true, businessName: true } } } });
    if (!o?.merchant) throw new NotFoundException('Order not found');
    if (o.status !== 'PENDING') throw new BadRequestException('ORDER_NOT_WAITING');
    const r = await this.push.sendCallToUser(o.merchant.userId, { type: 'order_alert', orderId, title: 'Order waiting', body: 'A customer is waiting for you to confirm their order.' }, 120);
    this.gateway.sendToUser(o.merchant.userId, 'order:new', { orderId, reminder: true });
    return { pushed: r.sent };
  }

  /** Latest delivered restaurant order (last 14 days) the customer has not rated. */
  async ratingPendingFor(userId: string) {
    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const order = await this.prisma.order.findFirst({
      where: {
        customerId: userId, status: 'DELIVERED', merchantId: { not: null }, createdAt: { gte: since },
        NOT: { id: { in: (await this.prisma.review.findMany({ where: { fromUserId: userId, target: 'MERCHANT' as any, orderId: { not: null } }, select: { orderId: true } })).map(r => r.orderId as string) } },
      },
      orderBy: { createdAt: 'desc' },
      include: { merchant: { select: { id: true, businessName: true, branch: true, logoUrl: true } }, items: { include: { product: { select: { name: true } } }, take: 3 } },
    });
    if (!order?.merchant) return null;
    return {
      orderId: order.id,
      merchantId: order.merchant.id,
      businessName: order.merchant.businessName,
      branch: order.merchant.branch,
      logoUrl: order.merchant.logoUrl,
      items: order.items.map((i: any) => i.product?.name).filter(Boolean),
      deliveredAt: order.createdAt,
    };
  }

  // Fetches approved products grouped by merchant for the marketplace.
  async getMarketplace(category?: string, customerLat?: number, customerLng?: number) {
    const now = new Date();
    const merchants = await this.prisma.merchant.findMany({
      where: {
        status: 'APPROVED',
        products: { some: { status: 'APPROVED', available: true, ...(category ? { category: category as any } : {}) } },
      },
      include: {
        products: {
          where: { status: 'APPROVED', available: true, ...(category ? { category: category as any } : {}) },
          orderBy: { createdAt: 'desc' },
        },
        promotions: {
          where: { status: 'APPROVED', startsAt: { lte: now }, endsAt: { gt: now } },
          include: { items: { include: { product: true } } },
        },
      },
    });

    const ids = merchants.map(m => m.id);
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [ratingRows, recent] = ids.length
      ? await Promise.all([
          this.prisma.review.groupBy({ by: ['merchantId'], where: { merchantId: { in: ids }, target: 'MERCHANT' as any }, _avg: { rating: true }, _count: { rating: true } }),
          this.prisma.order.findMany({
            where: { merchantId: { in: ids }, status: 'DELIVERED', actualPrepMinutes: { not: null }, createdAt: { gte: since } },
            select: { merchantId: true, actualPrepMinutes: true },
            orderBy: { createdAt: 'desc' },
            take: ids.length * 10,
          }),
        ])
      : [[], []];
    const ratingByMerchant = new Map<string, { avg: number; count: number }>();
    for (const r of ratingRows as any[]) if (r.merchantId) ratingByMerchant.set(r.merchantId, { avg: r._avg.rating ?? 0, count: r._count.rating });
    const prepSamples = new Map<string, number[]>();
    for (const o of recent as any[]) {
      const list = prepSamples.get(o.merchantId) ?? [];
      if (list.length < 10 && o.actualPrepMinutes > 0 && o.actualPrepMinutes <= 240) list.push(o.actualPrepMinutes);
      prepSamples.set(o.merchantId, list);
    }

    // Featured is automatic: the best-rated open restaurants, highest rating first (ties: more reviews).
    // The old manual featured flag is ignored.
    const autoFeatured = merchants
      .filter(m => (ratingByMerchant.get(m.id)?.count ?? 0) > 0 && isOpenNow(m))
      .sort((a, b) => {
        const ra = ratingByMerchant.get(a.id)!, rb = ratingByMerchant.get(b.id)!;
        return rb.avg - ra.avg || rb.count - ra.count;
      })
      .slice(0, 6);
    const featuredRankById = new Map(autoFeatured.map((m, i) => [m.id, i + 1]));

    return merchants.map(m => {
      // Real coordinates only: no merchant location (or no customer location) means no distance.
      const hasDistance = Number.isFinite(customerLat) && Number.isFinite(customerLng) && m.businessLat != null && m.businessLng != null;
      const distKm = hasDistance ? haversineKm(customerLat!, customerLng!, m.businessLat!, m.businessLng!) : null;
      // deliveryFee stays a number (existing apps format it); without a distance it is the minimum fare.
      const deliveryFee = calcDeliveryFee(distKm ?? 0);
      const distanceText = distKm == null ? '' : distKm < 1 ? `${Math.round(distKm * 1000)}m` : `${distKm.toFixed(1)}km`;
      const rating = ratingByMerchant.get(m.id);
      const samples = prepSamples.get(m.id) ?? [];
      // Prep time customers see: what this shop really took lately (3+ recent orders), else what the shop says.
      const useHistory = samples.length >= 3;
      const prepMinutes = useHistory ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length) : (m.prepMinutes ?? 20);
      const deliveryMinutes = m.deliveryMinutes ?? 25;
      return {
        ...m,
        deliveryFee,
        distanceText,
        distKm: distKm == null ? null : Math.round(distKm * 10) / 10,
        deliveryFeeIsMinimum: distKm == null,
        prepMinutes,
        deliveryMinutes,
        etaMinutes: prepMinutes + deliveryMinutes,
        prepTimeSource: useHistory ? 'RECENT_ORDER_HISTORY' : 'MERCHANT_DEFAULT',
        prepSampleCount: samples.length,
        averageRating: rating && rating.count > 0 ? Math.round(rating.avg * 10) / 10 : null,
        reviewCount: rating?.count ?? 0,
        isOpenNow: isOpenNow(m),
        featured: featuredRankById.has(m.id),
        featuredRank: featuredRankById.get(m.id) ?? null,
        locationVerified: (m as any).locationStatus === 'VERIFIED',
      };
    });
  }

  // Completed orders and what they earned. Merchants had live orders only,
  // with no way to answer "what did I make this week".
  async merchantHistory(merchantId: string, limit = 100) {
    return this.prisma.order.findMany({
      where: { merchantId, status: { in: ['DELIVERED', 'CANCELLED'] } },
      include: {
        items: { include: { product: true } },
        customer: { select: { firstName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async merchantStats(merchantId: string) {
    const orders = await this.prisma.order.findMany({
      where: { merchantId },
      select: { status: true, total: true, deliveryFee: true, createdAt: true } as any,
    });

    const delivered = orders.filter((o: any) => o.status === 'DELIVERED');
    // The merchant keeps the goods value; the delivery fee is Zana's.
    const goodsValue = (o: any) => (o.total ?? 0) - (o.deliveryFee ?? 0);

    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const today = delivered.filter((o: any) => new Date(o.createdAt) >= startOfDay);
    const week = delivered.filter((o: any) => new Date(o.createdAt) >= startOfWeek);

    return {
      totalOrders: delivered.length,
      totalRevenue: delivered.reduce((s, o: any) => s + goodsValue(o), 0),
      todayOrders: today.length,
      todayRevenue: today.reduce((s, o: any) => s + goodsValue(o), 0),
      weekOrders: week.length,
      weekRevenue: week.reduce((s, o: any) => s + goodsValue(o), 0),
      cancelled: orders.filter((o: any) => o.status === 'CANCELLED').length,
      active: orders.filter((o: any) =>
        ['PENDING','CONFIRMED','PREPARING','READY_FOR_PICKUP','OUT_FOR_DELIVERY'].includes(o.status)).length,
    };
  }

}