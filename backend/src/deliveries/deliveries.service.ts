import { bicycleFareForDistance, bicycleLimits, bikeFareForDistance, registerDeliveryRatesSource } from '../common/delivery-fee';
import { BICYCLE_WEIGHTS, courierMayTake } from './bicycle.rules';
import { debitWalletForPurchase } from '../wallet/service-charge.util';
import { creditCancelledDelivery } from '../wallet/delivery-refund.util';
import { loadFinanceConfig, serviceChargeFor } from '../finance/finance-control.service';
import { assertCashAllowed } from '../finance/finance-control.service';
import { ReceiptsService } from '../email/receipts.service';
import { RedisService } from '../redis/redis.service';
import { Optional, Injectable, NotFoundException, BadRequestException, BadGatewayException, ForbiddenException, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DeliveryStatus, PackageWeight } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from './storage.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { EversendPaymentAdapter } from '../wallet/eversend-payment.adapter';
import { LocationCodeService } from './location-code.service';
import { PushService } from '../push/push.service';
import { haversineKm, estimateDurationMinutes } from '../trips/fare.util';
import { CommissionDebtService } from '../trips/commission-debt.service';
import { assertValidDeliveryTransition } from './delivery-state-machine';
import { FinanceService } from '../finance/finance.service';
import { DriverMarketService } from '../driver-market/driver-market.service';
import { PointsService } from '../trips/points.service';
import { FareService } from '../trips/fare.service';
import { PromoCodesService } from '../promotions/promo-codes.service';

// Deliveries are priced on distance like rides, with a multiplier for heavier
// packages — a 20kg load is a different job from an envelope even over the
// same route.
// Vehicle the customer asks for. MOTO is the standard bike price; a car costs more per trip.
// Mini and big trucks are coming soon and are not accepted yet.
export type DeliveryVehicle = 'MOTO' | 'CAR' | 'BICYCLE';
const normalizeVehicle = (v?: string): DeliveryVehicle => {
  const x = String(v ?? 'MOTO').toUpperCase();
  if (x === 'MOTO' || x === 'CAR' || x === 'BICYCLE') return x;
  throw new BadRequestException('VEHICLE_NOT_AVAILABLE_YET');
};

const WEIGHT_MULTIPLIER: Record<PackageWeight, number> = {
  UNDER_1KG: 1,
  KG_1_TO_5: 1.15,
  KG_5_TO_10: 1.35,
  KG_10_TO_20: 1.6,
  OVER_20KG: 2,
};


export type CreateDeliveryInput = {
  itemDescription: string;
  weight: PackageWeight;
  imageBase64?: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress?: string;
  dropoffLat?: number;
  dropoffLng?: number;
  locationCode?: string;
  receiverName?: string;
  receiverPhone: string;
  // The customer's own MoMo number for MOBILE_MONEY payment — previously
  // never collected at all, so the backend silently charged whatever
  // phone number happened to be on the account, with no way for the
  // customer to use a different number or even see which one would be
  // charged. Matches how a driver can already correct the phone before
  // charging a ride via momo-charge; a customer deserves the same.
  momoPhone?: string;
  promoCode?: string;
  vehicleType?: string;
};

@Injectable()
export class DeliveriesService {
  private readonly logger = new Logger(DeliveriesService.name);

  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private gateway: ZanaGateway,
    private eversendPayments: EversendPaymentAdapter,
    private locationCodes: LocationCodeService,
    private commissionDebt: CommissionDebtService,
    private finance: FinanceService,
    private promos: PromoCodesService,
    private receipts: ReceiptsService,
    private driverMarket: DriverMarketService,
    private points: PointsService,
    private fares: FareService,
    private redis: RedisService,
    @Optional() private push?: PushService,
  ) {
    registerDeliveryRatesSource(this.prisma);
  }

  quote(pickupLat: number, pickupLng: number, dropoffLat: number, dropoffLng: number, weight: PackageWeight, vehicle?: string) {
    const vehicleType = normalizeVehicle(vehicle);
    const distanceKm = Math.max(0.8, haversineKm(pickupLat, pickupLng, dropoffLat, dropoffLng));
    const durationMin = vehicleType === 'BICYCLE' ? Math.round(estimateDurationMinutes(distanceKm) * 1.6) : estimateDurationMinutes(distanceKm);
    // Same price as a ride over this distance (Moto = bike rate, Car = Basic Car rate card);
    // heavier packages add a multiplier.
    if (vehicleType === 'BICYCLE') {
      const lim = bicycleLimits();
      if (distanceKm > lim.maxKm) throw new BadRequestException(`BICYCLE_TOO_FAR:${lim.maxKm}`);
      if (!BICYCLE_WEIGHTS.includes(weight)) throw new BadRequestException('BICYCLE_TOO_HEAVY');
    }
    const base = vehicleType === 'CAR'
      ? this.fares.estimateFare('ECONOMY', distanceKm, durationMin)
      : vehicleType === 'BICYCLE'
        ? bicycleFareForDistance(distanceKm)
        : bikeFareForDistance(distanceKm);
    const raw = base * WEIGHT_MULTIPLIER[weight];
    return {
      vehicleType,
      distanceKm: Math.round(distanceKm * 10) / 10,
      durationMinutes: durationMin,
      fee: Math.round(raw),
    };
  }

  async validatePromo(userId: string, input: { pickupLat: number; pickupLng: number; dropoffLat: number; dropoffLng: number; weight: PackageWeight; code: string; vehicleType?: string }) {
    const { fee } = this.quote(input.pickupLat, input.pickupLng, input.dropoffLat, input.dropoffLng, input.weight, input.vehicleType);
    const result = await this.promos.validate(userId, input.code, 'DELIVERIES', fee);
    return { code: result.promo.code, discountAmount: result.discountAmount, originalAmount: fee, payableAmount: result.payableAmount };
  }

  async create(input: CreateDeliveryInput, owner: { customerId?: string; merchantId?: string }) {
    if (!input.receiverPhone?.trim()) throw new BadRequestException('RECEIVER_PHONE_REQUIRED');
    if (input.receiverPhone.replace(/\D/g, '').length < 9) throw new BadRequestException('INVALID_RECEIVER_PHONE');
    // The dropoff can come either from a map selection or from a Zana
    // location code the receiver shared.
    let dropoffLat = input.dropoffLat;
    let dropoffLng = input.dropoffLng;
    let dropoffAddress = input.dropoffAddress;

    if (input.locationCode) {
      const resolved = await this.locationCodes.resolve(input.locationCode);
      dropoffLat = resolved.lat;
      dropoffLng = resolved.lng;
      dropoffAddress = resolved.address ?? `Shared location (${resolved.code})`;
    }

    if (dropoffLat === undefined || dropoffLng === undefined) {
      throw new BadRequestException('A delivery location or location code is required');
    }

    const { distanceKm, fee, vehicleType } = this.quote(
      input.pickupLat,
      input.pickupLng,
      dropoffLat,
      dropoffLng,
      input.weight,
      input.vehicleType,
    );

    let imageUrl: string | null = null;
    if (input.imageBase64) {
      imageUrl = await this.storage.uploadPackageImage(input.imageBase64);
    }

    // ── Take payment before the delivery exists ───────────────────────────
    // A courier should never be dispatched for an unpaid job.
    const paymentMethod = owner.merchantId ? 'WALLET' : ((input as any).paymentMethod ?? 'WALLET');
    const payerId = owner.customerId;
    const merchantPayerId = owner.merchantId ? (await this.prisma.merchant.findUnique({ where: { id: owner.merchantId }, select: { userId: true } }))?.userId : undefined;
    const chargeUserId = payerId ?? merchantPayerId;
    const promo = input.promoCode && payerId
      ? await this.promos.validate(payerId, input.promoCode, 'DELIVERIES', fee)
      : null;
    const promoDiscount = promo?.discountAmount ?? 0;
    const payableFee = fee - promoDiscount;

    const serviceCharge = paymentMethod === 'WALLET' && chargeUserId ? serviceChargeFor(payableFee, await loadFinanceConfig(this.prisma)) : 0;
    if (paymentMethod === 'WALLET' && chargeUserId) {
      const wallet = await this.prisma.wallet.findUnique({ where: { userId: chargeUserId } });
      const balance = wallet?.balance ?? 0;
      if (!wallet || balance < payableFee + serviceCharge) {
        throw new BadRequestException(`INSUFFICIENT_WALLET_BALANCE:${balance}:${payableFee + serviceCharge}`);
      }
    }

    const delivery = await this.prisma.delivery.create({
      data: {
        customerId: owner.customerId,
        merchantId: owner.merchantId,
        itemDescription: input.itemDescription,
        weight: input.weight,
        vehicleType,
        imageUrl,
        pickupAddress: input.pickupAddress,
        pickupLat: input.pickupLat,
        pickupLng: input.pickupLng,
        dropoffAddress: dropoffAddress ?? 'Shared location',
        dropoffLat,
        dropoffLng,
        receiverName: input.receiverName,
        receiverPhone: input.receiverPhone,
        distanceKm,
        fee,
        promoDiscount,
        status: DeliveryStatus.REQUESTED,
        trackingCode: 'ZD' + Math.random().toString(36).slice(2, 8).toUpperCase(),
        paymentMethod,
      } as any,
    });

    if (promo && payerId) {
      try {
        await this.prisma.$transaction(tx => this.promos.reserve(tx, {
          promo: promo.promo, userId: payerId, serviceScope: 'DELIVERIES',
          originalAmount: fee, discountAmount: promoDiscount, payableAmount: payableFee,
          deliveryId: delivery.id,
        }));
      } catch (e) {
        await this.prisma.delivery.update({ where: { id: delivery.id }, data: { status: DeliveryStatus.CANCELLED } }).catch(() => {});
        throw e;
      }
    }

    // ── Settle the fee ────────────────────────────────────────────────────
    if (chargeUserId && fee > 0) {
      if (payableFee === 0) {
        await this.prisma.delivery.update({ where: { id: delivery.id }, data: { paid: true } as any });
      } else if (paymentMethod === 'WALLET') {
        try {
          await this.debitWallet(chargeUserId, payableFee, delivery.id, serviceCharge);
        } catch (e) {
          // Never leave a merchant delivery sitting in REQUESTED after a
          // failed wallet debit. It must not look dispatchable or remain as
          // an unpaid ghost delivery after the request has already failed.
          await this.prisma.delivery.update({
            where: { id: delivery.id }, data: { status: DeliveryStatus.CANCELLED } as any,
          }).catch(() => {});
          await this.promos.cancelReservation(undefined, undefined, delivery.id).catch(() => {});
          throw e;
        }
        await this.prisma.delivery.update({
          where: { id: delivery.id }, data: { paid: true } as any,
        });
        this.logger.log(`[DELIVERY] ${(delivery as any).trackingCode} paid from wallet | ${payableFee} RWF`);
      } else if (paymentMethod === 'MOBILE_MONEY') {
        const customer = await this.prisma.user.findUnique({
          where: { id: payerId }, select: { phone: true },
        });
        // A customer-entered number takes priority — previously this
        // always silently used the account's own registered phone with
        // no way to charge a different number at all.
        const chargePhone = input.momoPhone?.trim() || customer?.phone;
        if (!chargePhone) {
          // Previously silently did nothing here — no charge attempted,
          // no error thrown, but the delivery still got created and
          // would then sit permanently stuck (never payable, so never
          // dispatchable) with no explanation to the customer at all.
          await this.prisma.delivery.update({ where: { id: delivery.id }, data: { status: DeliveryStatus.CANCELLED } }).catch(() => {});
          await this.promos.cancelReservation(undefined, undefined, delivery.id).catch(() => {});
          throw new BadRequestException('NO_PHONE_NUMBER');
        }
        try {
            const res = await this.eversendPayments.collectMobileMoney(chargePhone, payableFee, `ZANA-DELIVERY-${delivery.id}`);
            await this.prisma.delivery.update({
              where: { id: delivery.id }, data: { momoRef: res.ref } as any,
            });
            this.logger.log(`[DELIVERY] MoMo prompt sent to ${chargePhone} | ${payableFee} RWF`);
          } catch (e: any) {
            if (this.eversendPayments.isOtpRequired(e)) {
              // Eversend needs the customer's one-time code. Keep the delivery unpaid; the customer's app opens the payment screen.
              this.logger.log(`[DELIVERY] ${(delivery as any).trackingCode} waiting for the customer to confirm payment (code needed)`);
              return delivery;
            }
            this.logger.error(`[DELIVERY] MoMo charge failed: ${e?.message}`);
            await this.prisma.delivery.update({ where: { id: delivery.id }, data: { status: DeliveryStatus.CANCELLED } as any }).catch(() => {});
            await this.promos.cancelReservation(undefined, undefined, delivery.id).catch(() => {});
            throw new BadRequestException('MOMO_CHARGE_FAILED');
          }
      }
      // CASH is settled with the rider on handover — nothing to do here.
    }

    // Only burn the code once a delivery actually exists for it.
    if (input.locationCode) {
      await this.locationCodes.consume(input.locationCode).catch(() => {});
    }

    return delivery;
  }

  // Mirrors checkTopUpStatus's exact proven pattern — same real Eversend
  // poll, same atomic-claim guard against a double-process race, adapted
  // to this model's plain `paid` boolean instead of a status enum. This
  // is what actually closes the gap where a delivery was previously
  // dispatchable the instant a MoMo charge was *initiated*, regardless
  // of whether the customer ever approved it.
  async checkDeliveryPaymentStatus(deliveryId: string, customerId: string) {
    const delivery = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!delivery) throw new NotFoundException('Delivery not found');
    if (delivery.customerId !== customerId) throw new ForbiddenException('Not your delivery');

    if ((delivery as any).paid || (delivery as any).paymentMethod === 'CASH') {
      return { status: 'confirmed' };
    }
    if (delivery.status === 'CANCELLED') {
      return { status: 'failed' };
    }
    const ref = (delivery as any).momoRef;
    if (!ref) return { status: 'pending' };

    const remote = await this.eversendPayments.getCollectionStatus(ref);
    const remoteStatus = remote.status?.toLowerCase();
    const isFailed = remoteStatus === 'failed' || remoteStatus === 'cancelled' || remoteStatus === 'canceled';
    const isStillPending = remoteStatus === 'pending';

    if (!isFailed && !isStillPending) {
      // Same double-process protection as the wallet flow — the
      // customer's own poll and any future background reconciler could
      // both observe paid: false at nearly the same moment.
      const claimed = await this.prisma.delivery.updateMany({
        where: { id: deliveryId, paid: false } as any,
        data: { paid: true } as any,
      });
      if (claimed.count === 0) {
        const current = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
        return { status: (current as any)?.paid ? 'confirmed' : 'pending' };
      }
      return { status: 'confirmed' };
    }

    if (isFailed) {
      // No point holding a delivery around that can never actually be
      // paid for and dispatched.
      await this.prisma.delivery.update({
        where: { id: deliveryId },
        data: { status: 'CANCELLED' as any },
      }).catch(() => {});
      await this.promos.cancelReservation(undefined, undefined, deliveryId).catch(() => {});
      return { status: 'failed' };
    }

    return { status: 'pending' };
  }

  /** The customer's unpaid MoMo delivery waiting for them to confirm the payment (if any). */
  async pendingPaymentFor(customerId: string) {
    const d: any = await this.prisma.delivery.findFirst({
      where: { customerId, paymentMethod: 'MOBILE_MONEY', paid: false, momoRef: null, status: { not: DeliveryStatus.CANCELLED }, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } } as any,
      orderBy: { createdAt: 'desc' },
      include: { customer: { select: { phone: true } } },
    });
    if (!d) return null;
    return { kind: 'delivery', id: d.id, amount: Math.max(0, d.fee - (d.promoDiscount ?? 0)), phone: d.customer?.phone ?? '' };
  }

  async payDeliveryMomo(deliveryId: string, customerId: string, phone?: string, otp?: { pinId: string; pin: string }) {
    const d: any = await this.prisma.delivery.findUnique({ where: { id: deliveryId }, include: { customer: { select: { phone: true } } } });
    if (!d) throw new NotFoundException('Delivery not found');
    if (d.customerId !== customerId) throw new ForbiddenException('Not your delivery');
    if (d.paid) return { ref: d.momoRef, status: 'already_paid' };
    const chargePhone = phone?.trim() || d.customer?.phone;
    if (!chargePhone) throw new BadRequestException('NO_PHONE_NUMBER');
    const amount = Math.max(0, d.fee - (d.promoDiscount ?? 0));
    try {
      const res = await this.eversendPayments.collectMobileMoney(chargePhone, amount, `ZANA-DELIVERY-${d.id}${otp ? '-' + Date.now() % 100000 : ''}`, otp);
      await this.prisma.delivery.update({ where: { id: d.id }, data: { momoRef: res.ref } as any });
      return { ref: res.ref, status: 'pending' };
    } catch (e: any) {
      if (!otp && this.eversendPayments.isOtpRequired(e)) {
        const sent = await this.eversendPayments.requestCollectionOtp(chargePhone);
        return { otpRequired: true, pinId: sent.pinId, status: 'otp_required' };
      }
      throw new BadRequestException(`MOMO_CHARGE_FAILED: ${e?.message ?? 'unknown'}`);
    }
  }

  async findById(id: string) {
    const delivery = await this.prisma.delivery.findUnique({
      where: { id },
      include: { driver: { include: { user: true } } },
    });
    if (!delivery) throw new NotFoundException('Delivery not found');
    return delivery;
  }

  async findForCustomer(customerId: string) {
    return this.prisma.delivery.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      include: { driver: { include: { user: true } } },
    });
  }

  async findForMerchant(merchantId: string) {
    return this.prisma.delivery.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
      include: { driver: { include: { user: true } } },
    });
  }

  async updateStatus(id: string, status: DeliveryStatus) {
    const current = await this.prisma.delivery.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Delivery not found');

    // The one place every status mutation in the system now passes
    // through — driver pickup/complete, admin override, anything added
    // later. Previously nothing stopped a delivery jumping straight from
    // REQUESTED to DELIVERED with no real pickup ever happening.
    assertValidDeliveryTransition(current.status, status);

    const data: any = { status };
    if (status === DeliveryStatus.PICKED_UP) data.pickedUpAt = new Date();
    if (status === DeliveryStatus.DELIVERED) {
      data.deliveredAt = new Date();
      // Schedule the package photo for removal a week after confirmation.
      data.imageDeleteAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    }

    // Atomic, conditional on the status this call actually validated
    // against — two concurrent requests both reading REQUESTED and both
    // trying to write COURIER_ASSIGNED can now only have one actually
    // succeed; the second finds count === 0 and knows someone else won.
    const { count } = await this.prisma.delivery.updateMany({
      where: { id, status: current.status },
      data,
    });
    if (count === 0) {
      throw new BadRequestException('STATUS_ALREADY_CHANGED');
    }

    const updated = await this.prisma.delivery.findUnique({
      where: { id },
      include: { order: { include: { merchant: true } }, merchant: { select: { userId: true } } },
    });
    if (status === DeliveryStatus.CANCELLED) this.notifyOffersGone(id, 'CANCELLED');
    if (status === DeliveryStatus.CANCELLED) await this.promos.cancelReservation(undefined, undefined, id).catch(() => {});
    if (status === DeliveryStatus.DELIVERED) await this.promos.completeReservation(undefined, undefined, id).catch(() => {});
    if (status === DeliveryStatus.DELIVERED) this.receipts.deliveryCompleted(id);

    // Genuinely shouldn't happen — this row was just the target of the
    // atomic update above — but TypeScript is right that findUnique's
    // return type allows it, and a silent null here would be worse than
    // a clear failure.
    if (!updated) throw new NotFoundException('Delivery not found after update');

    // Tell everyone who cares that the parcel moved
    try {
      const payload = {
        deliveryId: id,
        status,
        trackingCode: (updated as any).trackingCode,
      };
      if (updated.customerId) this.gateway.sendToUser(updated.customerId, 'delivery:status', payload);
      const merchantUserId = (updated as any).merchant?.userId ?? (updated as any).order?.merchant?.userId;
      if (merchantUserId) this.gateway.sendToUser(merchantUserId, 'delivery:status', payload);

      // Admin previously had no live path for this at all — same small,
      // direct reuse of sendToUser as everywhere else, not new
      // infrastructure, just a new set of recipients.
      const admins = await this.prisma.user.findMany({
        where: { role: 'ADMIN' as any }, select: { id: true },
      });
      for (const a of admins) this.gateway.sendToUser(a.id, 'delivery:status', payload);
    } catch (e: any) {
      console.error('[DELIVERY] Status notify failed:', e?.message);
    }

    // Whatever the driver is still carrying just changed — the stop that
    // was just picked up or delivered is done either way, but everything
    // still remaining should reflect the driver's position now, not
    // wherever they were when they first accepted these jobs.
    if ((status === DeliveryStatus.PICKED_UP || status === DeliveryStatus.DELIVERED) && updated.driverId) {
      await this.reorderRoute(updated.driverId).catch(() => {});
    }

    return updated;
  }

  // The audit's Critical Issue #1 — pickup and complete previously wrote
  // directly to the database inside the controller with no check that
  // the caller was actually the assigned driver. Both now resolve the
  // real driver record from the authenticated user, verify ownership,
  // then delegate to the same validated, atomic updateStatus every other
  // caller — including admin — goes through, rather than duplicating
  // the write.
  async pickupDelivery(deliveryId: string, userId: string) {
    const driver = await this.prisma.driver.findUnique({ where: { userId } });
    if (!driver) throw new ForbiddenException('Not a driver account');

    const delivery = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!delivery) throw new NotFoundException('Delivery not found');
    if (delivery.driverId !== driver.id) {
      throw new ForbiddenException('This delivery is not assigned to you');
    }

    // Market runs: the shopping money must be reconciled before the driver leaves the market.
    await this.driverMarket.assertReadyForPickup(deliveryId);

    return this.updateStatus(deliveryId, DeliveryStatus.PICKED_UP);
  }

  async completeDelivery(deliveryId: string, userId: string) {
    const driver = await this.prisma.driver.findUnique({ where: { userId } });
    if (!driver) throw new ForbiddenException('Not a driver account');

    const delivery = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!delivery) throw new NotFoundException('Delivery not found');
    if (delivery.driverId !== driver.id) {
      throw new ForbiddenException('This delivery is not assigned to you');
    }

    // updateStatus's own atomic guard is what actually makes this
    // idempotent — a second, near-simultaneous complete call reads the
    // same starting status, loses the race on the conditional write, and
    // gets STATUS_ALREADY_CHANGED before ever reaching the payment step
    // below. That ordering is what prevents a driver being paid twice
    // for one delivery, not a separate check here.
    const updated = await this.updateStatus(deliveryId, DeliveryStatus.DELIVERED);

    if (delivery.driverId) {
      // For cash promotions the customer hands the courier the discounted cash.
      // Credit the Zana-funded discount first so the courier's gross fare and
      // commission calculation remain based on the original delivery fee.
      if (delivery.paymentMethod === 'CASH' && Number((delivery as any).promoDiscount ?? 0) > 0) {
        const driver = await this.prisma.driver.findUnique({ where: { id: delivery.driverId }, include: { user: { include: { wallet: true } } } });
        if (driver?.user?.wallet) await this.prisma.wallet.update({ where: { id: driver.user.wallet.id }, data: { balance: { increment: Number((delivery as any).promoDiscount) } } });
      }
      const marketOrder = (delivery as any).orderId
        ? await this.prisma.order.findUnique({ where: { id: (delivery as any).orderId }, select: { marketId: true, agentId: true } })
        : null;
      if (this.driverMarket.isDirectMarketOrder(marketOrder)) {
        // Market run: delivery pay + markup share go straight to the driver's MoMo, never his wallet.
        await this.driverMarket.settleRun(deliveryId)
          .catch((e) => console.error('[DELIVERY] Market run settlement failed:', e?.message));
      } else {
        await this.commissionDebt
          .handleDeliveryCompletion(deliveryId, delivery.fee, delivery.driverId, delivery.paymentMethod)
          .catch((e) => console.error('[DELIVERY] Commission settlement failed:', e?.message));
      }
    }

    // The old force-set-paid-at-completion fallback that lived here is
    // gone — it existed to paper over deliveries that reached completion
    // without ever having their MoMo payment actually confirmed. Now
    // that acceptDelivery() itself refuses an unpaid, non-cash delivery
    // before a driver can ever take it, a delivery genuinely cannot
    // reach this point unless paid is already correctly true (or it's
    // cash, settled separately). Silently flipping it here again would
    // just resurrect the exact bug this whole fix closes.

    // Preserved from the old controller-side write — a delivery that
    // originated from a merchant food order needs that order marked
    // delivered too, not just the delivery record itself.
    if ((delivery as any).orderId) {
      await this.prisma.order.update({
        where: { id: (delivery as any).orderId },
        data: { status: 'DELIVERED' },
      }).then(() => this.receipts.orderCompleted((delivery as any).orderId)).catch(() => {});
    }

    // Zana Points: 1 point per 10,000 RWF spent. A restaurant order earns on its total; a plain
    // parcel earns on the delivery fee actually paid. Counted once per purchase.
    try {
      if ((delivery as any).orderId) {
        const o = await this.prisma.order.findUnique({ where: { id: (delivery as any).orderId }, select: { customerId: true, total: true } });
        if (o?.customerId) await this.points.earnForSpend(o.customerId, o.total, { orderId: (delivery as any).orderId });
      } else if (delivery.customerId) {
        await this.points.earnForSpend(delivery.customerId, Math.max(0, Number(delivery.fee ?? 0) - Number((delivery as any).promoDiscount ?? 0)), { deliveryId });
      }
    } catch (e: any) {
      this.logger.warn(`Points not credited for delivery ${deliveryId}: ${e?.message}`);
    }

    // Market-agent markup is released only after the rider has completed the
    // delivery. FinanceService is idempotent on orderId, so a retry cannot
    // credit the agent twice.
    if ((delivery as any).orderId) {
      await this.finance.settleOrder((delivery as any).orderId)
        .catch((e) => console.error('[FINANCE] Order settlement failed:', e?.message));
    }

    return updated;
  }

  // Admin Delivery KPIs — one authoritative aggregation layer, all done
  // in the database rather than loading records into memory. Financial
  // figures are summed from the same Commission/CommissionDebt records
  // the completion flow itself writes — never recalculated independently
  // here, so there's no way for this to disagree with what actually
  // happened.
  async getAdminKpis(from: Date, to: Date) {
    const dateFilter = { gte: from, lte: to };

    const [statusCounts, deliveredAgg, cashAgg, digitalAgg, commissionSumRow, debtOutstanding, debtSettled, durationRow] =
      await Promise.all([
        this.prisma.delivery.groupBy({
          by: ['status'],
          where: { createdAt: dateFilter },
          _count: { _all: true },
        }),
        this.prisma.delivery.aggregate({
          where: { status: 'DELIVERED', createdAt: dateFilter },
          _sum: { fee: true },
          _avg: { fee: true },
          _count: { _all: true },
        }),
        this.prisma.delivery.aggregate({
          where: { status: 'DELIVERED', createdAt: dateFilter, paymentMethod: 'CASH' },
          _sum: { fee: true },
        }),
        this.prisma.delivery.aggregate({
          where: { status: 'DELIVERED', createdAt: dateFilter, paymentMethod: { not: 'CASH' } },
          _sum: { fee: true },
        }),
        // Commission has no real relation to Delivery (same gap found
        // earlier this session), so this joins them directly in SQL
        // rather than pulling every delivery commission ever into
        // memory and filtering there — the same result, but the
        // database does the filtering, not the application.
        this.prisma.$queryRaw<{ total: bigint | null }[]>`
          SELECT SUM(c.amount) as total
          FROM "Commission" c
          JOIN "Delivery" d ON d.id = c."deliveryId"
          WHERE d.status = 'DELIVERED' AND d."createdAt" >= ${from} AND d."createdAt" <= ${to}
        `,
        this.prisma.commissionDebt.aggregate({
          where: { deliveryId: { not: null }, paidAt: null },
          _sum: { amount: true },
        }),
        this.prisma.commissionDebt.aggregate({
          where: { deliveryId: { not: null }, paidAt: { not: null }, createdAt: dateFilter },
          _sum: { amount: true },
        }),
        this.prisma.$queryRaw<{ avg_total: number | null; avg_assign: number | null; avg_pickup_to_delivery: number | null }[]>`
          SELECT
            AVG(EXTRACT(EPOCH FROM ("deliveredAt" - "createdAt")) / 60) as avg_total,
            AVG(EXTRACT(EPOCH FROM ("assignedAt" - "createdAt")) / 60) as avg_assign,
            AVG(EXTRACT(EPOCH FROM ("deliveredAt" - "pickedUpAt")) / 60) as avg_pickup_to_delivery
          FROM "Delivery"
          WHERE status = 'DELIVERED' AND "createdAt" >= ${from} AND "createdAt" <= ${to}
        `,
      ]);

    const countFor = (s: string) => statusCounts.find(c => c.status === s)?._count._all ?? 0;
    const totalRequested = statusCounts.reduce((sum, c) => sum + c._count._all, 0);
    const deliveredCount = deliveredAgg._count._all;
    const totalCommission = Number(commissionSumRow[0]?.total ?? 0);

    const gmv = deliveredAgg._sum.fee ?? 0;
    const duration = durationRow[0];

    return {
      range: { from, to },
      volume: {
        totalRequested,
        requested: countFor('REQUESTED'),
        assigned: countFor('COURIER_ASSIGNED'),
        pickedUp: countFor('PICKED_UP'),
        delivered: countFor('DELIVERED'),
        cancelled: countFor('CANCELLED'),
      },
      financial: {
        gmv,
        zanaCommission: totalCommission,
        driverEarnings: gmv - totalCommission,
        cashGmv: cashAgg._sum.fee ?? 0,
        digitalGmv: digitalAgg._sum.fee ?? 0,
        outstandingCommissionDebt: debtOutstanding._sum.amount ?? 0,
        commissionDebtSettled: debtSettled._sum.amount ?? 0,
      },
      performance: {
        completionRate: totalRequested > 0 ? Math.round((deliveredCount / totalRequested) * 1000) / 10 : null,
        averageDeliveryValue: deliveredCount > 0 ? Math.round(deliveredAgg._avg.fee ?? 0) : null,
        // Minutes, rounded — null rather than 0 or NaN when there's
        // nothing completed yet in this range to average.
        averageDeliveryDurationMinutes: duration?.avg_total != null ? Math.round(Number(duration.avg_total)) : null,
        averageAssignmentTimeMinutes: duration?.avg_assign != null ? Math.round(Number(duration.avg_assign)) : null,
        averagePickupToDeliveryMinutes: duration?.avg_pickup_to_delivery != null ? Math.round(Number(duration.avg_pickup_to_delivery)) : null,
      },
    };
  }

  // and clears out location codes that were never redeemed.
  private static readonly pushed = new Map<string, number>();

  /**
   * Wakes the phones of nearby online drivers (screen off / app in the background) the
   * first time a delivery becomes available. The app's own 4-second check only runs
   * while the screen is on, so without this a driver would miss it.
   */
  @Cron('*/6 * * * * *')
  async pushNewDeliveries() {
    if (!this.push) return;
    try {
      const now = Date.now();
      for (const [id, ts] of DeliveriesService.pushed) if (now - ts > 15 * 60_000) DeliveriesService.pushed.delete(id);
      const open = await this.prisma.delivery.findMany({
        where: {
          status: 'REQUESTED', driverId: null,
          OR: [{ paymentMethod: 'CASH' } as any, { paid: true } as any],
          createdAt: { gte: new Date(now - 10 * 60_000) },
        } as any,
        select: { id: true, itemDescription: true, pickupAddress: true, pickupLat: true, pickupLng: true, fee: true, vehicleType: true, orderId: true, merchantId: true, distanceKm: true, weight: true } as any,
        take: 20,
      });
      const fresh = (open as any[]).filter(d => !DeliveriesService.pushed.has(d.id));
      if (fresh.length === 0) return;
      const drivers = await this.prisma.driver.findMany({
        where: {
          onlineStatus: 'ONLINE', approvalStatus: 'APPROVED',
          lastLocationAt: { gte: new Date(now - 3 * 60_000) },
        } as any,
        select: { userId: true, serviceType: true, isBicycle: true, lastLat: true, lastLng: true },
      });
      const maxKm = bicycleLimits().maxKm;
      for (const d of fresh) {
        DeliveriesService.pushed.set(d.id, now);
        for (const dr of drivers) {
          if (dr.lastLat == null || dr.lastLng == null) continue;
          if (!courierMayTake(dr as any, d, maxKm)) continue;
          if (haversineKm(dr.lastLat, dr.lastLng, d.pickupLat, d.pickupLng) > 10) continue;
          this.push.sendCallToUser(dr.userId, {
            type: 'new_request',
            kind: 'delivery',
            title: 'New delivery request',
            body: `${d.itemDescription ?? 'Delivery'} · ${Number(d.fee ?? 0).toLocaleString()} RWF`,
          }, 20).catch(() => {});
        }
      }
    } catch { /* best effort */ }
  }


  // ── Cancelling a delivery nobody has picked up ────────────────────────────
  // A request waits this long for a courier before the system cancels and refunds it.
  static readonly UNCLAIMED_MINUTES = 30;

  /**
   * Cancel a delivery that has no courier yet and give the money back to the payer's wallet.
   * Safe to call twice: the status change is atomic and the refund checks its own ledger row.
   * Deliveries that belong to a shop/market order are left to the order's own cancel and refund.
   */
  private async cancelUnclaimed(id: string, ownerCheck?: (d: any) => boolean | Promise<boolean>): Promise<{ refunded: number; customerId: string | null }> {
    const d: any = await this.prisma.delivery.findUnique({ where: { id }, include: { merchant: { select: { userId: true } } } });
    if (!d) throw new NotFoundException('Delivery not found');
    if (ownerCheck && !(await ownerCheck(d))) throw new ForbiddenException('Not your delivery');
    if (d.orderId) throw new BadRequestException('ORDER_DELIVERY_CANCEL_THE_ORDER');
    if (d.status === DeliveryStatus.CANCELLED) throw new BadRequestException('ALREADY_CANCELLED');
    if (d.status !== DeliveryStatus.REQUESTED || d.driverId) throw new BadRequestException('COURIER_ALREADY_ASSIGNED');
    const payerUserId: string | undefined = d.customerId ?? d.merchant?.userId;
    const refunded = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.delivery.updateMany({ where: { id, status: DeliveryStatus.REQUESTED, driverId: null }, data: { status: DeliveryStatus.CANCELLED } });
      if (count === 0) throw new BadRequestException('STATUS_ALREADY_CHANGED');
      if (!payerUserId) return 0;
      return creditCancelledDelivery(tx, { id, payerUserId, fee: d.fee, promoDiscount: d.promoDiscount, paid: !!d.paid });
    });
    this.notifyOffersGone(id, 'CANCELLED');
    await this.promos.cancelReservation(undefined, undefined, id).catch(() => {});
    return { refunded, customerId: payerUserId ?? null };
  }

  /** The customer (or the business that placed it) cancels before a courier accepts. */
  async cancelByCustomer(id: string, userId: string) {
    const r = await this.cancelUnclaimed(id, (d) => d.customerId === userId || d.merchant?.userId === userId);
    this.gateway.sendToUser(userId, 'delivery:cancelled', { deliveryId: id, reason: 'CUSTOMER', refunded: r.refunded });
    return { status: 'CANCELLED', refunded: r.refunded };
  }

  /** Every minute: requests nobody took within the wait are cancelled and refunded. */
  @Cron(CronExpression.EVERY_MINUTE)
  async cancelUnclaimedDeliveries() {
    try {
      const cutoff = new Date(Date.now() - DeliveriesService.UNCLAIMED_MINUTES * 60_000);
      const stale: any[] = await this.prisma.delivery.findMany({
        where: {
          status: DeliveryStatus.REQUESTED, driverId: null, orderId: null, createdAt: { lt: cutoff },
          OR: [{ paid: true }, { paymentMethod: 'CASH' }],
        } as any,
        select: { id: true, customerId: true, merchant: { select: { userId: true } } } as any,
        take: 25,
      });
      for (const d of stale) {
        try {
          const r = await this.cancelUnclaimed(d.id);
          const who = r.customerId;
          this.logger.log(`[DELIVERY] ${d.id} auto-cancelled (no courier in ${DeliveriesService.UNCLAIMED_MINUTES} min), refunded ${r.refunded} RWF`);
          if (who) {
            const body = r.refunded > 0 ? `No courier was available. ${r.refunded.toLocaleString()} RWF is back in your Zana wallet.` : 'No courier was available, so the request was cancelled.';
            this.gateway.sendToUser(who, 'delivery:cancelled', { deliveryId: d.id, reason: 'NO_COURIER', refunded: r.refunded });
            this.push?.sendToUser(who, { title: 'Delivery cancelled', body }, { type: 'delivery_cancelled', deliveryId: d.id }).catch(() => {});
          }
        } catch (e: any) {
          if (!/STATUS_ALREADY_CHANGED|COURIER_ALREADY_ASSIGNED|ALREADY_CANCELLED/.test(e?.message ?? '')) this.logger.warn(`[DELIVERY] auto-cancel ${d.id}: ${e?.message}`);
        }
      }
    } catch (e: any) {
      this.logger.warn(`[DELIVERY] auto-cancel sweep: ${e?.message}`);
    }
  }

  @Cron(CronExpression.EVERY_HOUR)
  async cleanupExpiredData() {
    const due = await this.prisma.delivery.findMany({
      where: { imageDeleteAfter: { lte: new Date() }, imageUrl: { not: null } },
      select: { id: true, imageUrl: true },
    });

    for (const d of due) {
      if (!d.imageUrl) continue;
      try {
        await this.storage.deleteByUrl(d.imageUrl);
        await this.prisma.delivery.update({
          where: { id: d.id },
          data: { imageUrl: null, imageDeleteAfter: null },
        });
      } catch (err) {
        this.logger.warn(`Failed to clean up image for delivery ${d.id}: ${err}`);
      }
    }

    await this.prisma.locationCode.deleteMany({
      where: { expiresAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
    });
  }

  // Target for a job to be claimed before it starts shouting for attention.
  private static readonly ACCEPT_TARGET_MS = 5 * 60 * 1000;

  /**
   * The open pool a rider chooses from. Sorted by urgency rather than pure
   * distance, so a parcel that has been waiting does not sit unclaimed just
   * because something closer keeps arriving.
   *
   * When the rider already holds jobs we also mark which ones fit their run,
   * so they can see at a glance what they are allowed to take.
   */
  async findPendingForDriver(lat: number, lng: number, radiusKm = 10, driverId?: string) {
    // A bike rider sees motorbike jobs; a car driver sees car jobs.
    const riderRow = driverId
      ? await this.prisma.driver.findUnique({ where: { id: driverId }, select: { serviceType: true, userId: true, isBicycle: true } })
      : null;
    const riderType = riderRow?.serviceType;
    const maxKm = bicycleLimits().maxKm;
    const vehicleFilter: any = !riderType ? {}
      : riderRow.isBicycle ? { OR: [{ vehicleType: 'BICYCLE' }, { vehicleType: 'MOTO', OR: [{ orderId: { not: null } }, { merchantId: { not: null } }] }] }
      : { vehicleType: riderType === 'BIKE' ? 'MOTO' : 'CAR' };
    const deliveries = await this.prisma.delivery.findMany({
      where: {
        status: 'REQUESTED',
        driverId: null,
        ...(vehicleFilter.OR ? { AND: [{ OR: vehicleFilter.OR }] } : vehicleFilter),
        // A driver shouldn't see something they'd immediately be
        // rejected for accepting — a digital payment that hasn't
        // actually been confirmed yet shouldn't appear as available,
        // even though acceptDelivery() itself also blocks it directly.
        OR: [{ paymentMethod: 'CASH' } as any, { paid: true } as any],
      },
      include: {
        customer: { select: { firstName: true, phone: true } },
        merchant: { select: { businessName: true } },
        order: { include: { market: { select: { name: true } } } },
      },
    });

    // Jobs this rider already said no to never come back to them.
    const declined = new Set<string>();
    if (driverId) {
      await Promise.all(deliveries.map(async d => {
        try { if (await this.redis.get(DeliveriesService.declinedKey(driverId, d.id))) declined.add(d.id); } catch { /* Redis down: show it */ }
      }));
    }

    const held = driverId
      ? await this.prisma.delivery.findMany({
          where: { driverId, status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } },
        })
      : [];

    const atCapacity = held.length >= DeliveriesService.MAX_CONCURRENT;
    const now = Date.now();

    // Remember who is looking at which job right now, so "offered to N other drivers"
    // is real and so those drivers can be told the instant someone else takes it.
    if (riderRow) {
      for (const d of deliveries) {
        if (declined.has(d.id)) continue;
        let m = DeliveriesService.viewers.get(d.id);
        if (!m) { m = new Map(); DeliveriesService.viewers.set(d.id, m); }
        m.set(riderRow.userId, now);
      }
    }

    return deliveries
      .filter(d => !declined.has(d.id))
      .filter(d => !riderRow || courierMayTake(riderRow as any, d as any, maxKm))
      .map(d => {
        const waitingMs = now - new Date(d.createdAt).getTime();
        const overdue = waitingMs > DeliveriesService.ACCEPT_TARGET_MS;
        const detourKm = held.length > 0 ? this.detourFromRoute(held, d) : 0;

        // Phone numbers and payment references stay private until a rider
        // has accepted; the pool only needs the job's facts.
        const { receiverPhone: _rp, receiverName: _rn, momoRef: _mr, ...publicFields } = d as any;
        return {
          ...publicFields,
          customer: d.customer ? { firstName: d.customer.firstName } : null,
          distanceKm: Math.round(haversineKm(lat, lng, d.pickupLat, d.pickupLng) * 10) / 10,
          offeredToOthers: this.viewersOf(d.id, riderRow?.userId).length,
          waitingMinutes: Math.floor(waitingMs / 60000),
          overdue,
          detourKm: Math.round(detourKm * 10) / 10,
          // Why the rider can or cannot take this one
          canAccept: !atCapacity && (held.length === 0 || detourKm <= DeliveriesService.MAX_DETOUR_KM),
          blockedReason: atCapacity
            ? 'AT_CAPACITY'
            : held.length > 0 && detourKm > DeliveriesService.MAX_DETOUR_KM
              ? 'OFF_ROUTE'
              : null,
        };
      })
      .filter(d => d.distanceKm <= radiusKm)
      .sort((a, b) => {
        // Anything past the 5 minute target jumps the queue.
        if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
        // Then jobs that fit the rider's existing run.
        if (a.canAccept !== b.canAccept) return a.canAccept ? -1 : 1;
        // Then whatever is closest.
        return a.distanceKm - b.distanceKm;
      })
      .slice(0, 12);
  }

  // How many jobs one rider may hold, and how far a new job may pull them
  // off the run they already committed to.
  private static readonly MAX_CONCURRENT = 3;
  private static readonly MAX_DETOUR_KM = 3.5;

  // deliveryId -> (driver userId -> last time that driver's app was shown the job)
  private static readonly viewers = new Map<string, Map<string, number>>();
  private static readonly VIEW_WINDOW_MS = 12000;

  /** Other drivers who have been shown this job in the last few seconds. */
  private viewersOf(deliveryId: string, exceptUserId?: string): string[] {
    const m = DeliveriesService.viewers.get(deliveryId);
    if (!m) return [];
    const cutoff = Date.now() - DeliveriesService.VIEW_WINDOW_MS;
    const out: string[] = [];
    for (const [uid, ts] of m) {
      if (ts < cutoff) m.delete(uid);
      else if (uid !== exceptUserId) out.push(uid);
    }
    if (m.size === 0) DeliveriesService.viewers.delete(deliveryId);
    return out;
  }

  /** Tell every other driver looking at this job that it is gone, then forget it. */
  private notifyOffersGone(deliveryId: string, reason: 'TAKEN' | 'CANCELLED', exceptUserId?: string) {
    try {
      for (const uid of this.viewersOf(deliveryId, exceptUserId)) {
        this.gateway.sendToUser(uid, 'delivery:offer-cancelled', { deliveryId, reason });
      }
    } catch { /* best effort: the 4s poll still removes it */ }
    DeliveriesService.viewers.delete(deliveryId);
  }

  private static declinedKey(driverId: string, deliveryId: string) { return `delivery:declined:${driverId}:${deliveryId}`; }

  /** The rider said no (or let the offer run out): this job is never shown to them again. */
  async declineDelivery(deliveryId: string, driverId: string) {
    try { await this.redis.set(DeliveriesService.declinedKey(driverId, deliveryId), '1', 24 * 60 * 60); } catch { /* best effort */ }
    return { ok: true };
  }

  async acceptDelivery(deliveryId: string, driverId: string) {
    const delivery = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!delivery) throw new NotFoundException('Delivery not found');
    if (delivery.driverId) throw new BadRequestException('ALREADY_ACCEPTED');
    // A cancelled (or otherwise finished) delivery has no rider either, so without
    // this it could be accepted and brought back to life.
    if (delivery.status !== DeliveryStatus.REQUESTED) throw new BadRequestException('DELIVERY_NO_LONGER_AVAILABLE');

    // Cash is collected in person at dropoff, so there's nothing to
    // confirm up front. But a digital payment only ever had its charge
    // *initiated* here (eversend.cashin only starts the MoMo prompt) —
    // nothing previously verified the customer actually approved it
    // before a courier could be dispatched, picked up, and completed
    // for a payment that may never have gone through at all.
    if ((delivery as any).paymentMethod !== 'CASH' && !(delivery as any).paid) {
      throw new BadRequestException('PAYMENT_NOT_CONFIRMED');
    }

    // Same gap found and fixed on the ride side this morning — the
    // display already hides delivery offers from an offline driver, but
    // nothing here ever actually verified it.
    const acceptingDriver = await this.prisma.driver.findUnique({
      where: { id: driverId }, select: { onlineStatus: true, serviceType: true, isBicycle: true },
    });
    if (acceptingDriver && !courierMayTake(acceptingDriver as any, delivery as any, bicycleLimits().maxKm)) {
      throw new BadRequestException('WRONG_VEHICLE_FOR_THIS_DELIVERY');
    }
    if (acceptingDriver?.onlineStatus !== 'ONLINE') {
      throw new BadRequestException('You must be online to accept a delivery');
    }

    await assertCashAllowed(this.prisma, driverId, (delivery as any).paymentMethod, Number(delivery.fee ?? 0));

    // What is this rider already carrying?
    const held = await this.prisma.delivery.findMany({
      where: { driverId, status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } },
      orderBy: { routeSequence: 'asc' },
    });

    if (held.length >= DeliveriesService.MAX_CONCURRENT) {
      throw new BadRequestException(
        `TOO_MANY_ACTIVE:${held.length}:${DeliveriesService.MAX_CONCURRENT}`,
      );
    }

    // A second or third job must sit roughly along the run already accepted,
    // otherwise the rider ends up criss-crossing the city and everything
    // arrives late.
    if (held.length > 0) {
      const detour = this.detourFromRoute(held, delivery);
      if (detour > DeliveriesService.MAX_DETOUR_KM) {
        throw new BadRequestException(
          `OFF_ROUTE:${detour.toFixed(1)}:${DeliveriesService.MAX_DETOUR_KM}`,
        );
      }
    }

    // The earlier "if (delivery.driverId) throw" check above only ever
    // caught the ordinary, non-racing case — it reads the row, but
    // doesn't hold any lock on it, so two drivers both passing that
    // check at nearly the same moment could both reach this exact write.
    // A plain unconditional update here meant whichever request the
    // database happened to process second would silently overwrite the
    // first driver's real, successful acceptance — the identical bug
    // already found and fixed on the ride side this morning, just never
    // caught here despite this delivery-batching feature having been
    // built the same day. This only succeeds if the delivery is still
    // genuinely unclaimed at the moment of the actual write itself.
    const { count } = await this.prisma.delivery.updateMany({
      where: { id: deliveryId, driverId: null, status: DeliveryStatus.REQUESTED },
      data: {
        driverId,
        status: 'COURIER_ASSIGNED',
        assignedAt: new Date(),
        routeSequence: held.length + 1, // placeholder — reorderRoute fixes this right below
      } as any,
    });

    if (count === 0) {
      throw new BadRequestException('ALREADY_ACCEPTED');
    }

    const updated = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });

    const acceptor = await this.prisma.driver.findUnique({ where: { id: driverId }, select: { userId: true } });
    this.notifyOffersGone(deliveryId, 'TAKEN', acceptor?.userId);

    // Was previously left at pure acceptance order — now recomputed by
    // actual distance from wherever the driver currently is.
    await this.reorderRoute(driverId);

    this.logger.log(
      `[DELIVERY] ${(updated as any).trackingCode} accepted — rider now holds ${held.length + 1}`,
    );
    return updated;
  }

  // Shortest distance from the candidate's pickup and drop-off to any point
  // already on the rider's route. Straight-line, which is good enough to
  // reject obviously wrong jobs without paying for a routing API call.
  private detourFromRoute(held: any[], candidate: any): number {
    const routePoints: { lat: number; lng: number }[] = [];
    for (const d of held) {
      if (d.status === 'COURIER_ASSIGNED') {
        routePoints.push({ lat: d.pickupLat, lng: d.pickupLng });
      }
      routePoints.push({ lat: d.dropoffLat, lng: d.dropoffLng });
    }
    if (routePoints.length === 0) return 0;

    const nearest = (lat: number, lng: number) =>
      Math.min(...routePoints.map(p => haversineKm(lat, lng, p.lat, p.lng)));

    return Math.max(
      nearest(candidate.pickupLat, candidate.pickupLng),
      nearest(candidate.dropoffLat, candidate.dropoffLng),
    );
  }

  // Recomputes the run order for everything a rider currently holds, using
  // a straightforward nearest-next-stop pass from their current position —
  // not full route optimization (no traffic, no deadlines, no capacity
  // weighting yet), just picking whichever remaining stop is genuinely
  // closest each time, rather than the previous behavior of ordering
  // purely by which delivery happened to be accepted first. A driver who
  // accepted a far pickup first and a much closer one second was
  // previously told to go to the far one first regardless.
  //
  // Only ever reorders what the driver hasn't reached yet — called right
  // after a new delivery joins the held set, and again right after a
  // pickup or dropoff completes, never on a timer or continuously while
  // the driver is already en route to their current next stop.
  private async reorderRoute(driverId: string) {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { lastLat: true, lastLng: true },
    });
    const held = await this.prisma.delivery.findMany({
      where: { driverId, status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } },
    });
    if (held.length === 0) return;

    let fromLat = driver?.lastLat ?? held[0].pickupLat;
    let fromLng = driver?.lastLng ?? held[0].pickupLng;
    const remaining = [...held];
    const ordered: typeof held = [];

    while (remaining.length > 0) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const d = remaining[i];
        // Not yet picked up → the relevant next point is its pickup;
        // already on board → the relevant next point is its dropoff.
        const targetLat = d.status === 'PICKED_UP' ? d.dropoffLat : d.pickupLat;
        const targetLng = d.status === 'PICKED_UP' ? d.dropoffLng : d.pickupLng;
        const dist = haversineKm(fromLat, fromLng, targetLat, targetLng);
        if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
      const next = remaining.splice(bestIdx, 1)[0];
      ordered.push(next);
      fromLat = next.status === 'PICKED_UP' ? next.dropoffLat : next.pickupLat;
      fromLng = next.status === 'PICKED_UP' ? next.dropoffLng : next.pickupLng;
    }

    await Promise.all(
      ordered.map((d, i) =>
        this.prisma.delivery.update({ where: { id: d.id }, data: { routeSequence: i + 1 } as any }),
      ),
    );
  }

  // Every job the rider is currently carrying, in the order they should run it.
  async activeForDriver(driverId: string) {
    const rows = await this.prisma.delivery.findMany({
      where: { driverId, status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } },
      orderBy: [{ routeSequence: 'asc' }, { assignedAt: 'asc' }],
      include: {
        customer: { select: { firstName: true, lastName: true, phone: true } },
        merchant: { select: { businessName: true, businessAddress: true, businessLat: true, businessLng: true, user: { select: { phone: true, firstName: true, lastName: true } } } },
        order: { include: { market: true } },
      },
    });
    const agentIds = rows.map(r => (r as any).order?.agentId).filter(Boolean);
    const agents = agentIds.length ? await this.prisma.agent.findMany({ where: { id: { in: agentIds } }, include: { user: { select: { firstName: true, lastName: true, phone: true } } } }) : [];
    const byId = new Map(agents.map(a => [a.id, a]));
    return rows.map(d => {
      const order = (d as any).order;
      const agent = order?.agentId ? byId.get(order.agentId) : null;
      const merchantName = [d.merchant?.user?.firstName, d.merchant?.user?.lastName].filter(Boolean).join(' ');
      const pickupContactName = agent ? ([agent.user.firstName, agent.user.lastName].filter(Boolean).join(' ') || 'Market agent') : (order?.market?.pickupContactName || merchantName || d.merchant?.businessName || ([d.customer?.firstName,d.customer?.lastName].filter(Boolean).join(' ') || 'Pickup contact'));
      const pickupPhone = agent?.user.phone || order?.market?.pickupPhone || d.merchant?.user?.phone || d.customer?.phone || null;
      return { ...d, isMarketDelivery: Boolean(order?.marketId || order?.agentId), pickupContactName, pickupPhone, recipientName: d.receiverName || [d.customer?.firstName,d.customer?.lastName].filter(Boolean).join(' ') || null, recipientPhone: d.receiverPhone };
    });
  }

  // ── Proof-of-handling photos ──────────────────────────────────────────────
  // The driver photographs the parcel at pickup and at drop-off. Upload
  // failures must never block the delivery, so callers treat this as
  // best-effort and the driver can continue regardless.
  async attachPhoto(deliveryId: string, stage: 'pickup' | 'dropoff', imageBase64: string) {
    const delivery = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!delivery) throw new NotFoundException('Delivery not found');

    const url = await this.storage.uploadImage(imageBase64, `deliveries/${stage}`);
    if (!url) throw new BadGatewayException('IMAGE_UPLOAD_UNAVAILABLE');

    return this.prisma.delivery.update({
      where: { id: deliveryId },
      data: stage === 'pickup'
        ? ({ pickupPhotoUrl: url } as any)
        : ({ dropoffPhotoUrl: url } as any),
    });
  }

  // Shared tracking lookup — the same code works for customer, merchant,
  // driver and admin, so everyone sees one consistent record.
  async findByTrackingCode(code: string) {
    const delivery = await this.prisma.delivery.findUnique({
      where: { trackingCode: code.trim().toUpperCase() } as any,
      include: {
        driver: { include: { user: { select: { firstName: true, phone: true } } } },
        order: { include: { merchant: true, items: { include: { product: true } } } },
      },
    });
    if (delivery) {
      // Commission has no real relation to Delivery — fetched
      // separately and attached here, same authoritative records the
      // completion flow itself writes, never recalculated.
      const [commission, debt] = await Promise.all([
        this.prisma.commission.findUnique({ where: { deliveryId: delivery.id } }),
        this.prisma.commissionDebt.findFirst({ where: { deliveryId: delivery.id } }),
      ]);
      return {
        type: 'DELIVERY',
        ...delivery,
        financials: commission ? {
          gmv: delivery.fee,
          paymentMethod: delivery.paymentMethod,
          paid: delivery.paid,
          zanaCommission: commission.amount,
          driverEarnings: delivery.fee - commission.amount,
          commissionDebt: debt?.amount ?? 0,
          debtStatus: debt ? (debt.paidAt ? 'PAID' : 'OUTSTANDING') : 'N/A',
          settlement: debt?.settledVia ?? null,
        } : null,
      };
    }

    const order = await this.prisma.order.findUnique({
      where: { trackingCode: code.trim().toUpperCase() } as any,
      include: { merchant: true, items: { include: { product: true } }, delivery: true },
    });
    if (order) return { type: 'ORDER', ...order };

    throw new NotFoundException('No delivery or order found with that code');
  }


  private async debitWallet(userId: string, amount: number, deliveryId: string, charge = 0) {
    await debitWalletForPurchase(this.prisma, { userId, price: amount, charge, reference: deliveryId, description: 'Package delivery' });
  }

  async checkDeliveryPayment(deliveryId: string) {
    const d = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!d) throw new NotFoundException('Delivery not found');
    if ((d as any).paid) return { paid: true, status: 'successful' };
    const ref = (d as any).momoRef;
    if (!ref) return { paid: false, status: 'NOT_STARTED' };
    try {
      const res = await this.eversendPayments.getCollectionStatus(ref);
      if (res.status === 'successful') {
        await this.prisma.delivery.update({
          where: { id: deliveryId }, data: { paid: true } as any,
        });
        return { paid: true, status: res.status };
      }
      return { paid: false, status: res.status };
    } catch {
      return { paid: false, status: 'pending' };
    }
  }


  // Everything this driver has handled, newest first. Drivers need to see
  // what they delivered and what it earned them, not just the live job.
  async findForDriver(driverId: string, limit = 60) {
    return this.prisma.delivery.findMany({
      where: { driverId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        order: { include: { merchant: true, market: true } },
      },
    });
  }

  async driverDeliveryStats(driverId: string) {
    const all = await this.prisma.delivery.findMany({
      where: { driverId },
      select: { status: true, fee: true, deliveredAt: true },
    });

    const done = all.filter(d => d.status === 'DELIVERED');
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const today = done.filter(d => d.deliveredAt && d.deliveredAt >= startOfDay);

    return {
      totalDeliveries: done.length,
      totalEarned: done.reduce((s, d) => s + (d.fee ?? 0), 0),
      todayDeliveries: today.length,
      todayEarned: today.reduce((s, d) => s + (d.fee ?? 0), 0),
      active: all.filter(d =>
        ['COURIER_ASSIGNED', 'PICKED_UP'].includes(d.status)).length,
    };
  }


  // Rider position while carrying parcels. Pushed to the customer, the
  // merchant and admin so everyone watches the same dot.
  async broadcastDriverPosition(driverId: string, lat: number, lng: number) {
    const active = await this.prisma.delivery.findMany({
      where: { driverId, status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } },
      include: { order: { include: { merchant: { select: { userId: true } } } }, merchant: { select: { userId: true } } },
    });
    if (active.length === 0) return { broadcast: 0 };

    let sent = 0;
    for (const d of active) {
      const payload = {
        deliveryId: d.id,
        trackingCode: (d as any).trackingCode,
        status: d.status,
        lat, lng,
        at: new Date().toISOString(),
      };
      if (d.customerId) { this.gateway.sendToUser(d.customerId, 'delivery:position', payload); sent++; }
      const merchantUserId = (d as any).merchant?.userId ?? (d as any).order?.merchant?.userId;
      if (merchantUserId) { this.gateway.sendToUser(merchantUserId, 'delivery:position', payload); sent++; }
    }

    // Admins watch every parcel in flight.
    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN' }, select: { id: true },
    });
    for (const a of admins) {
      this.gateway.sendToUser(a.id, 'delivery:position', {
        driverId, lat, lng,
        deliveries: active.map(d => ({ id: d.id, code: (d as any).trackingCode, status: d.status })),
        at: new Date().toISOString(),
      });
    }

    return { broadcast: sent };
  }

  // ── Reviews ───────────────────────────────────────────────────────────────

  async submitReview(userId: string, data: {
    target: 'DELIVERY' | 'MERCHANT' | 'MARKET';
    rating: number;
    comment?: string;
    deliveryId?: string;
    merchantId?: string;
    marketId?: string;
    orderId?: string;
  }) {
    if (data.rating < 1 || data.rating > 5) {
      throw new BadRequestException('RATING_MUST_BE_1_TO_5');
    }

    // Only rate something you were actually part of.
    if (data.target === 'DELIVERY') {
      if (!data.deliveryId) throw new BadRequestException('DELIVERY_ID_REQUIRED');
      const d = await this.prisma.delivery.findUnique({ where: { id: data.deliveryId } });
      if (!d) throw new NotFoundException('Delivery not found');
      if (d.customerId !== userId) throw new ForbiddenException('NOT_YOUR_DELIVERY');
      if (d.status !== 'DELIVERED') throw new BadRequestException('DELIVERY_NOT_COMPLETE');

      const already = await this.prisma.review.findFirst({
        where: { deliveryId: data.deliveryId, fromUserId: userId },
      });
      if (already) throw new BadRequestException('ALREADY_REVIEWED');
    }

    if (data.target === 'MERCHANT' && data.orderId) {
      const o = await this.prisma.order.findUnique({ where: { id: data.orderId } });
      if (!o) throw new NotFoundException('Order not found');
      if (o.customerId !== userId) throw new ForbiddenException('NOT_YOUR_ORDER');
      if (o.status !== 'DELIVERED') throw new BadRequestException('ORDER_NOT_COMPLETE');
      // The rating always goes to the restaurant that cooked this order.
      if (o.merchantId) data.merchantId = o.merchantId;

      const already = await this.prisma.review.findFirst({
        where: { orderId: data.orderId, fromUserId: userId, target: 'MERCHANT' },
      });
      if (already) throw new BadRequestException('ALREADY_REVIEWED');
    }

    return this.prisma.review.create({
      data: {
        target: data.target as any,
        rating: data.rating,
        comment: data.comment,
        fromUserId: userId,
        deliveryId: data.deliveryId ?? null,
        merchantId: data.merchantId ?? null,
        marketId: data.marketId ?? null,
        orderId: data.orderId ?? null,
      } as any,
    });
  }

  async ratingSummary(target: 'MERCHANT' | 'MARKET', id: string) {
    const reviews = await this.prisma.review.findMany({
      where: target === 'MERCHANT' ? { merchantId: id } : { marketId: id },
      select: { rating: true },
    });
    if (reviews.length === 0) return { average: null, count: 0 };
    const total = reviews.reduce((s, r) => s + r.rating, 0);
    return {
      average: Math.round((total / reviews.length) * 10) / 10,
      count: reviews.length,
    };
  }


  /** Public review list for a kitchen or store: first name only, newest first. */
  async reviewList(target: 'MERCHANT' | 'MARKET', id: string, take = 50) {
    const rows = await this.prisma.review.findMany({
      where: target === 'MERCHANT' ? { merchantId: id } : { marketId: id },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(take, 1), 100),
      select: { id: true, rating: true, comment: true, createdAt: true, fromUser: { select: { firstName: true } } },
    });
    return rows.map(r => ({
      id: r.id,
      rating: r.rating,
      comment: r.comment?.trim() || null,
      createdAt: r.createdAt,
      name: r.fromUser?.firstName?.trim() || 'Customer',
    }));
  }

  // ── Admin oversight ───────────────────────────────────────────────────────

  /**
   * Deliveries nobody has picked up. A parcel in an area with no online riders
   * would otherwise sit in the pool indefinitely with nobody watching, so
   * admin needs to see them and step in.
   */
  async unassignedDeliveries() {
    const rows = await this.prisma.delivery.findMany({
      where: { status: 'REQUESTED', driverId: null },
      include: {
        customer: { select: { firstName: true, lastName: true, phone: true } },
        order: { include: { merchant: true, market: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const now = Date.now();
    return rows.map(d => {
      const waitingMinutes = Math.floor((now - new Date(d.createdAt).getTime()) / 60000);
      return {
        ...d,
        waitingMinutes,
        // Past five minutes it has missed the acceptance target; past twenty
        // it needs someone to intervene rather than wait.
        severity: waitingMinutes > 20 ? 'CRITICAL'
          : waitingMinutes > 5 ? 'OVERDUE'
          : 'WAITING',
      };
    });
  }

  /**
   * Riders who could take a given delivery, nearest first. Shows everyone
   * online rather than filtering hard, because an admin assigning manually
   * usually knows something the algorithm does not.
   */
  async driversNearDelivery(deliveryId: string) {
    const delivery = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!delivery) throw new NotFoundException('Delivery not found');

    const drivers = await this.prisma.driver.findMany({
      where: { approvalStatus: 'APPROVED' },
      include: { user: { select: { firstName: true, lastName: true, phone: true } } },
    });

    const active = await this.prisma.delivery.groupBy({
      by: ['driverId'],
      where: { status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } },
      _count: { id: true },
    });
    const load = new Map<string, number>(
      active.map(a => [a.driverId as string, a._count.id as number]),
    );

    return drivers
      .map(d => {
        const carrying: number = load.get(d.id) ?? 0;
        const km = (d.lastLat != null && d.lastLng != null)
          ? haversineKm(d.lastLat, d.lastLng, delivery.pickupLat, delivery.pickupLng)
          : null;
        const fresh = d.lastLocationAt
          ? Date.now() - new Date(d.lastLocationAt).getTime() < 10 * 60 * 1000
          : false;

        return {
          id: d.id,
          name: [d.user?.firstName, d.user?.lastName].filter(Boolean).join(' ') || 'Driver',
          phone: d.user?.phone,
          onlineStatus: d.onlineStatus,
          carrying,
          atCapacity: carrying >= DeliveriesService.MAX_CONCURRENT,
          distanceKm: km == null ? null : Math.round(km * 10) / 10,
          locationFresh: fresh,
        };
      })
      .sort((a, b) => {
        // Online and free first, then nearest.
        if (a.atCapacity !== b.atCapacity) return a.atCapacity ? 1 : -1;
        const aOn = a.onlineStatus === 'ONLINE', bOn = b.onlineStatus === 'ONLINE';
        if (aOn !== bOn) return aOn ? -1 : 1;
        if (a.distanceKm == null) return 1;
        if (b.distanceKm == null) return -1;
        return a.distanceKm - b.distanceKm;
      });
  }

  /**
   * Admin assigns a rider directly. This deliberately bypasses the route and
   * capacity checks that apply when a rider self-selects — an admin doing
   * this is solving a problem the automatic rules created.
   */
  async assignDriver(deliveryId: string, driverId: string) {
    const delivery = await this.prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (!delivery) throw new NotFoundException('Delivery not found');
    if (delivery.driverId) throw new BadRequestException('ALREADY_ASSIGNED');

    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      include: { user: { select: { id: true, firstName: true } } },
    });
    if (!driver) throw new NotFoundException('Driver not found');

    const held = await this.prisma.delivery.count({
      where: { driverId, status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } },
    });

    const updated = await this.prisma.delivery.update({
      where: { id: deliveryId },
      data: {
        driverId,
        status: 'COURIER_ASSIGNED',
        assignedAt: new Date(),
        routeSequence: held + 1,
      } as any,
    });

    // The rider did not choose this, so tell them clearly.
    if (driver.user?.id) {
      this.gateway.sendToUser(driver.user.id, 'delivery:assigned', {
        deliveryId,
        trackingCode: (updated as any).trackingCode,
        pickupAddress: delivery.pickupAddress,
        dropoffAddress: delivery.dropoffAddress,
        fee: delivery.fee,
        assignedByAdmin: true,
      });
    }
    if (delivery.customerId) {
      this.gateway.sendToUser(delivery.customerId, 'delivery:status', {
        deliveryId,
        status: 'COURIER_ASSIGNED',
        trackingCode: (updated as any).trackingCode,
      });
    }

    this.logger.log(
      `[DELIVERY] ${(updated as any).trackingCode} manually assigned to ${driver.user?.firstName ?? driverId}`,
    );
    return updated;
  }

}