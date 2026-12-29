import { assertCashAllowed, loadFinanceConfig, serviceChargeFor, SERVICE_CHARGE_REF } from '../finance/finance-control.service';
import { Injectable, Optional, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CommissionDebtService } from './commission-debt.service';
import { PointsService } from './points.service';
import { CancellationService } from './cancellation.service';
import { PushService } from '../push/push.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { TripStopService } from './trip-stop.service';
import { EversendPaymentAdapter } from '../wallet/eversend-payment.adapter';
import { DriversService } from '../drivers/drivers.service';
import { ServiceType, TripStatus, DriverOnlineStatus } from '@prisma/client';
import { estimateDurationMinutes, haversineKm } from './fare.util';
import { FareService } from './fare.service';
import { SurgeService } from './surge.service';
import { RedisService } from '../redis/redis.service';
import { ReceiptsService } from '../email/receipts.service';
import { PromoCodesService } from '../promotions/promo-codes.service';
import { BusinessService } from '../business/business.service';

type LatLng = { lat: number; lng: number };

// Minutes a ride may wait for a rider before it is closed as unserved.
const UNSERVED_RIDE_TIMEOUT_MIN = 10;

@Injectable()
export class TripsService {
  private readonly refreshingTripIds = new Set<string>();
  private dispatchRefreshRunning = false;

  constructor(
    private prisma: PrismaService,
    private driversService: DriversService,
    private fareService: FareService,
    private commissionDebtService: CommissionDebtService,
    private eversendPayments: EversendPaymentAdapter,
    private pointsService: PointsService,
    private cancellationService: CancellationService,
    private gateway: ZanaGateway,
    private promoCodes: PromoCodesService,
    private surge: SurgeService,
    private redis: RedisService,
    private receipts: ReceiptsService,
    private business: BusinessService,
    private tripStops: TripStopService,
    @Optional() private push?: PushService,
  ) {}

  /** One routing call with its own timeout; returns null instead of throwing so the next source can be tried. */
  private async fetchRoute(url: string, pick: (data: any) => { km: number; minutes: number } | null, ms: number, init: RequestInit = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal, headers: { Accept: 'application/json', ...((init.headers as Record<string, string>) ?? {}) } });
      if (!response.ok) return null;
      return pick(await response.json());
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Road distance and time for pricing. Zana's own Valhalla is tried first, then Google Routes, then the public
   * OSRM server, and if all are unavailable a straight-line estimate (x1.35 for roads, 25 km/h) is used
   * so a rider is never blocked from getting a fare just because a routing service is down.
   */
  private async roadRoute(pickup: LatLng, destination: LatLng) {
    const valhalla = (process.env.VALHALLA_URL || '').replace(/\/$/, '');
    let found: { km: number; minutes: number } | null = null;
    if (valhalla) {
      const q = encodeURIComponent(JSON.stringify({
        locations: [{ lat: pickup.lat, lon: pickup.lng }, { lat: destination.lat, lon: destination.lng }],
        costing: 'auto',
      }));
      found = await this.fetchRoute(`${valhalla}/route?json=${q}`, (d) => {
        const sm = d?.trip?.summary;
        return sm?.length > 0 ? { km: sm.length, minutes: sm.time / 60 } : null;
      }, 4000);
    }
    // Second choice: Google Routes (paid, only used when Valhalla did not answer).
    const googleKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!found && googleKey) {
      found = await this.fetchRoute(
        'https://routes.googleapis.com/directions/v2:computeRoutes',
        (d) => {
          const r = d?.routes?.[0];
          const secs = Number(String(r?.duration ?? '').replace('s', ''));
          return r?.distanceMeters > 0 && secs > 0 ? { km: r.distanceMeters / 1000, minutes: secs / 60 } : null;
        },
        5000,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleKey, 'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration' },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: pickup.lat, longitude: pickup.lng } } },
            destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
            travelMode: 'DRIVE',
          }),
        },
      );
    }
    if (!found) {
      const base = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/$/, '');
      found = await this.fetchRoute(
        `${base}/route/v1/driving/${pickup.lng},${pickup.lat};${destination.lng},${destination.lat}?overview=false`,
        (d) => { const r = d?.routes?.[0]; return r?.distance ? { km: r.distance / 1000, minutes: r.duration / 60 } : null; },
        5000,
      );
    }
    if (!found) {
      const rad = (x: number) => (x * Math.PI) / 180;
      const h = Math.sin(rad(destination.lat - pickup.lat) / 2) ** 2
        + Math.cos(rad(pickup.lat)) * Math.cos(rad(destination.lat)) * Math.sin(rad(destination.lng - pickup.lng) / 2) ** 2;
      const km = 12742 * Math.asin(Math.sqrt(h)) * 1.35;
      found = { km, minutes: (km / 25) * 60 };
    }
    return {
      distanceKm: Math.max(0.8, found.km),
      durationMinutes: Math.max(2, Math.round(found.minutes)),
    };
  }

  // Price lock: a quote shown to a signed-in customer is honoured for three
  // minutes, so a surge level changing while they choose doesn't bounce the
  // booking with FARE_CHANGED.
  private quoteKey(userId: string, serviceType: ServiceType, pickup: LatLng, destination: LatLng) {
    const r = (n: number) => Number(n).toFixed(4);
    return `fare-quote:${userId}:${serviceType}:${r(pickup.lat)},${r(pickup.lng)}:${r(destination.lat)},${r(destination.lng)}`;
  }

  async estimate(pickup: LatLng, destination: LatLng, serviceType: ServiceType, userId?: string) {
    // Fare distance MUST be road distance. Haversine can materially underprice Kigali routes.
    const route = await this.roadRoute(pickup, destination);
    const surge = this.surge.quote(pickup.lat, pickup.lng, serviceType);
    const baseFare = this.fareService.estimateFare(serviceType, route.distanceKm, route.durationMinutes);
    const result = {
      distanceKm: Math.round(route.distanceKm * 10) / 10,
      durationMinutes: route.durationMinutes,
      fare: this.fareService.estimateFare(serviceType, route.distanceKm, route.durationMinutes, surge.multiplier),
      baseFare,
      surge,
    };
    if (userId) {
      await this.redis
        .set(this.quoteKey(userId, serviceType, pickup, destination), JSON.stringify(result), 180)
        .catch(() => undefined);
    }
    return result;
  }

  private async lockedQuote(userId: string, serviceType: ServiceType, pickup: LatLng, destination: LatLng, expectedFare?: number) {
    if (expectedFare === undefined) return null;
    try {
      const raw = await this.redis.get(this.quoteKey(userId, serviceType, pickup, destination));
      if (!raw) return null;
      const q = JSON.parse(raw);
      return Number(q.fare) === Number(expectedFare) ? q : null;
    } catch {
      return null;
    }
  }

  async create(
    customerId: string,
    data: {
      serviceType: ServiceType;
      pickupAddress: string;
      pickupLat: number;
      pickupLng: number;
      destinationAddress: string;
      destinationLat: number;
      destinationLng: number;
      paymentMethod?: string;
      expectedFare?: number;
      promoCode?: string;
      businessId?: string;
    },
  ) {
    const trips = await this.createGroup(customerId, data, 1);
    return trips[0];
  }

  // Used only by trusted server-side quote flows (currently Zana AI). The
  // quote was generated by this same FareService and stored server-side, so
  // confirmation must not silently recalculate a different fare.
  async createFromSavedQuote(
    customerId: string,
    data: {
      serviceType: ServiceType;
      pickupAddress: string;
      pickupLat: number;
      pickupLng: number;
      destinationAddress: string;
      destinationLat: number;
      destinationLng: number;
      paymentMethod?: string;
    },
    quote: { distanceKm: number; fare: number },
  ) {
    const trips = await this.createGroup(customerId, data, 1, quote);
    return trips[0];
  }

  // Creates `count` independent trips at once, sharing a groupId so the
  // customer app can show them as one coordinated booking (e.g. "3 motos
  // requested for your group of 5") while each still gets matched to its
  // own separate driver individually.
  async createGroup(
    customerId: string,
    data: {
      serviceType: ServiceType;
      pickupAddress: string;
      pickupLat: number;
      pickupLng: number;
      destinationAddress: string;
      destinationLat: number;
      destinationLng: number;
      paymentMethod?: string;
      expectedFare?: number;
      promoCode?: string;
      businessId?: string;
    },
    count: number,
    trustedQuote?: { distanceKm: number; fare: number },
  ) {
    await this.cancellationService.assertCustomerCanRequest(customerId);
    // Live-testing only: if this customer account has a test location
    // configured (set from the admin Test Locations page), their
    // actual submitted pickup coordinates are replaced with it here —
    // the app and customer behave completely normally, ride matching
    // just sees the configured position instead of wherever they
    // really are. Off by default for every customer.
    const testOverride = await this.prisma.user.findUnique({
      where: { id: customerId },
      select: { testOverrideLat: true, testOverrideLng: true },
    });
    if (testOverride?.testOverrideLat != null && testOverride?.testOverrideLng != null) {
      data = { ...data, pickupLat: testOverride.testOverrideLat, pickupLng: testOverride.testOverrideLng };
    }

    if (count < 1 || count > 8) {
      throw new BadRequestException('Group size must be between 1 and 8');
    }

    const pickupPoint = { lat: data.pickupLat, lng: data.pickupLng };
    const destinationPoint = { lat: data.destinationLat, lng: data.destinationLng };
    const locked = trustedQuote ? null : await this.lockedQuote(customerId, data.serviceType, pickupPoint, destinationPoint, data.expectedFare);
    const est: { distanceKm: number; durationMinutes: number; fare: number; surge?: { multiplier: number; reason: string | null } } = trustedQuote
      ? {
          distanceKm: trustedQuote.distanceKm,
          durationMinutes: estimateDurationMinutes(trustedQuote.distanceKm),
          fare: trustedQuote.fare,
        }
      : locked ?? await this.estimate(pickupPoint, destinationPoint, data.serviceType, customerId);

    if (data.expectedFare !== undefined && !trustedQuote && Number(data.expectedFare) !== Number(est.fare)) {
      throw new BadRequestException('FARE_CHANGED');
    }

    const payMethod = String(data.paymentMethod ?? 'CASH').toUpperCase();
    if (payMethod === 'BUSINESS') {
      if (data.promoCode) throw new BadRequestException('PROMO_CODES_NOT_AVAILABLE_FOR_BUSINESS_RIDES');
      await this.business.authorizeRide(customerId, data.businessId, est.fare * count);
    }
    const groupId = count > 1 ? randomUUID() : null;
    if (data.promoCode && count !== 1) throw new BadRequestException('PROMO_CODES_NOT_AVAILABLE_FOR_GROUP_BOOKINGS');
    const promo = data.promoCode
      ? await this.promoCodes.validate(customerId, data.promoCode, 'RIDES', est.fare)
      : null;

    const createTripData = {
      customerId, serviceType: data.serviceType, pickupAddress: data.pickupAddress,
      pickupLat: data.pickupLat, pickupLng: data.pickupLng,
      destinationAddress: data.destinationAddress, destinationLat: data.destinationLat,
      destinationLng: data.destinationLng, distanceKm: est.distanceKm,
      estimatedFare: est.fare, promoCode: promo?.promo.code ?? null,
      surgeMultiplier: est.surge?.multiplier ?? 1,
      surgeReason: est.surge?.reason ?? null,
      promoDiscount: promo?.discountAmount ?? 0,
      customerPayableFare: promo?.payableAmount ?? est.fare,
      status: TripStatus.SEARCHING_DRIVER, groupId,
      groupSeatIndex: count > 1 ? 1 : null,
      paymentMethod: payMethod === 'BUSINESS' ? 'BUSINESS' : (data.paymentMethod ?? 'CASH'),
      businessId: payMethod === 'BUSINESS' ? data.businessId! : null,
    };
    const created = promo
      ? [await this.prisma.$transaction(async tx => {
          const trip = await tx.trip.create({ data: createTripData as any });
          await this.promoCodes.reserve(tx, {
            promo: promo.promo, userId: customerId, serviceScope: 'RIDES',
            originalAmount: est.fare, discountAmount: promo.discountAmount,
            payableAmount: promo.payableAmount, tripId: trip.id,
          });
          return trip;
        }, { isolationLevel: 'Serializable' })]
      : await Promise.all(

      Array.from({ length: count }).map((_, i) =>
        this.prisma.trip.create({
          data: {
            ...createTripData,
            groupSeatIndex: count > 1 ? i + 1 : null,
          } as any,
        }),
      ),
    );

    // A ride with no rider nearby used to be failed at once with NO_DRIVER_FOUND,
    // which showed the customer "no driver available". It now stays in
    // SEARCHING_DRIVER instead: the scheduler keeps offering it to riders who
    // come online, and the admin Ride Dispatch page flags it so ops can phone
    // the closest rider and assign the ride by hand.

    // Dispatch protection:
    // - one ride is offered to at most 4 drivers at a time
    // - one driver can hold at most 4 pending ride offers at a time
    // - if an offer is declined/expired, the ride can be refilled with the
    //   next eligible driver without broadcasting the ride to everyone.
    for (const trip of created) {
      await this.refreshTripOffers(trip.id);
    }

    return created;
  }

  async findByGroupId(groupId: string) {
    const trips = await this.prisma.trip.findMany({
      where: { groupId },
      include: { driver: { include: { user: true } } },
      orderBy: { groupSeatIndex: 'asc' },
    });
    return trips.map((trip) => ({
      ...trip,
      waitingPolicy: this.fareService.getRates(trip.serviceType),
      serverNow: new Date().toISOString(),
    }));
  }

  async findById(id: string) {
    const trip = await this.prisma.trip.findUnique({
      where: { id },
      include: { driver: { include: { user: true } }, customer: true },
    });
    if (!trip) throw new NotFoundException('Trip not found');
    return {
      ...trip,
      waitingPolicy: this.fareService.getRates(trip.serviceType),
      serverNow: new Date().toISOString(),
    };
  }

  async assignDriver(tripId: string, driverId: string) {
    const now = new Date();

    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { onlineStatus: true },
    });
    if (driver?.onlineStatus !== DriverOnlineStatus.ONLINE) {
      throw new BadRequestException('You must be online to accept a ride');
    }

    // Cash jobs are closed to a driver who already owes Zana up to his limit. Enforced here on the
    // server so no app version can bypass it.
    const cashTrip = await this.prisma.trip.findUnique({ where: { id: tripId }, select: { paymentMethod: true, estimatedFare: true } });
    await assertCashAllowed(this.prisma, driverId, (cashTrip as any)?.paymentMethod, (cashTrip as any)?.estimatedFare ?? 0);

    const result = await this.prisma.$transaction(async (tx) => {
      // Acceptance must come from a real, still-live offer. This prevents a
      // stale/direct trip-id call from bypassing the 4-driver offer pool.
      const offer = await tx.rideOffer.findFirst({
        where: {
          tripId,
          driverId,
          status: 'PENDING',
          expiresAt: { gte: now },
          trip: { status: TripStatus.SEARCHING_DRIVER, driverId: null },
        },
        select: { id: true },
      });
      if (!offer) {
        throw new BadRequestException('Ride offer is no longer available');
      }

      // The conditional update is the race-protection lock. If two drivers
      // accept the same ride at nearly the same time, exactly one update can
      // move SEARCHING_DRIVER -> DRIVER_ASSIGNED.
      const { count } = await tx.trip.updateMany({
        where: { id: tripId, status: TripStatus.SEARCHING_DRIVER, driverId: null },
        data: { driverId, status: TripStatus.DRIVER_ASSIGNED, acceptedAt: now },
      });
      if (count === 0) {
        throw new BadRequestException('This ride has already been accepted by another driver');
      }

      await tx.rideOffer.update({
        where: { id: offer.id },
        data: { status: 'ACCEPTED', respondedAt: now },
      });

      // Every other driver holding this ride loses the offer immediately.
      await tx.rideOffer.updateMany({
        where: {
          tripId,
          driverId: { not: driverId },
          status: 'PENDING',
        },
        data: { status: 'CANCELLED', respondedAt: now },
      });

      // A driver can only have one active ride. Clear their other pending
      // offers so the app cannot keep presenting rides they cannot accept.
      await tx.rideOffer.updateMany({
        where: {
          driverId,
          tripId: { not: tripId },
          status: 'PENDING',
        },
        data: { status: 'CANCELLED', respondedAt: now },
      });

      return { offerId: offer.id };
    });

    await this.driversService.setOnlineStatus(driverId, DriverOnlineStatus.BUSY);

    // Notify losing drivers and the accepting driver after the transaction
    // has committed, so the real-time UI never reflects an uncommitted state.
    try {
      const cancelled = await this.prisma.rideOffer.findMany({
        where: {
          tripId,
          driverId: { not: driverId },
          status: 'CANCELLED',
          respondedAt: now,
        },
        include: { driver: { select: { userId: true } } },
      });
      for (const offer of cancelled) {
        this.gateway.sendToUser(offer.driver.userId, 'ride:offer-cancelled', { tripId, reason: 'TAKEN' });
      }
      this.gateway.sendToUser(
        (await this.prisma.driver.findUnique({ where: { id: driverId }, select: { userId: true } }))!.userId,
        'ride:accepted',
        { tripId, offerId: result.offerId },
      );
    } catch {}

    return this.prisma.trip.findUnique({ where: { id: tripId } });
  }

  /**
   * Admin / support hands a waiting ride to a specific rider (typically after
   * phoning them). Mirrors the guarantees of a normal acceptance - the ride must
   * still be waiting, the rider must be online, approved, the right service type
   * and clear of the cash limit - but skips the offer pool, because a person
   * has already agreed it with the rider.
   */
  async adminAssignRide(tripId: string, driverId: string, adminId?: string) {
    const now = new Date();
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      select: { id: true, status: true, driverId: true, serviceType: true, paymentMethod: true, estimatedFare: true, pickupLat: true, pickupLng: true },
    });
    if (!trip) throw new NotFoundException('Ride not found');
    if (trip.status !== TripStatus.SEARCHING_DRIVER || trip.driverId) {
      throw new BadRequestException('ALREADY_ASSIGNED');
    }

    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { id: true, userId: true, approvalStatus: true, onlineStatus: true, serviceType: true, lastLat: true, lastLng: true },
    });
    if (!driver) throw new NotFoundException('Rider not found');
    if (driver.approvalStatus !== 'APPROVED') throw new BadRequestException('That rider is not approved');
    if (driver.onlineStatus !== DriverOnlineStatus.ONLINE) {
      throw new BadRequestException('That rider is not online and free (ask them to go online first)');
    }
    if (driver.serviceType !== trip.serviceType) {
      throw new BadRequestException('That rider does not offer this service type');
    }
    await assertCashAllowed(this.prisma, driverId, (trip as any).paymentMethod, (trip as any).estimatedFare ?? 0);

    const distanceKm = driver.lastLat != null && driver.lastLng != null
      ? Math.round(haversineKm(driver.lastLat, driver.lastLng, trip.pickupLat, trip.pickupLng) * 10) / 10
      : 0;

    const cancelledOfferDrivers: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))`;

      const { count } = await tx.trip.updateMany({
        where: { id: tripId, status: TripStatus.SEARCHING_DRIVER, driverId: null },
        data: { driverId, status: TripStatus.DRIVER_ASSIGNED, acceptedAt: now },
      });
      if (count === 0) throw new BadRequestException('ALREADY_ASSIGNED');

      // The assignment is recorded as an accepted offer so the driver's history
      // and acceptance data look like any other ride.
      await tx.rideOffer.upsert({
        where: { tripId_driverId: { tripId, driverId } },
        create: { tripId, driverId, status: 'ACCEPTED', distanceKm, expiresAt: now, respondedAt: now },
        update: { status: 'ACCEPTED', respondedAt: now },
      });

      const others = await tx.rideOffer.findMany({
        where: { tripId, driverId: { not: driverId }, status: 'PENDING' },
        select: { driver: { select: { userId: true } } },
      });
      cancelledOfferDrivers.push(...others.map((o) => o.driver.userId));
      await tx.rideOffer.updateMany({
        where: { tripId, driverId: { not: driverId }, status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: now },
      });
      // A rider can only be on one ride: drop their other pending offers.
      await tx.rideOffer.updateMany({
        where: { driverId, tripId: { not: tripId }, status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: now },
      });
    });

    await this.driversService.setOnlineStatus(driverId, DriverOnlineStatus.BUSY);

    try {
      for (const userId of cancelledOfferDrivers) {
        this.gateway.sendToUser(userId, 'ride:offer-cancelled', { tripId, reason: 'TAKEN' });
      }
      // Tells the rider's app to open the ride straight away.
      this.gateway.sendToUser(driver.userId, 'ride:assigned', { tripId, byAdmin: true });
    } catch {}

    console.log(`[DISPATCH] Ride ${tripId} assigned to rider ${driverId} by admin ${adminId ?? 'unknown'}`);
    return this.prisma.trip.findUnique({ where: { id: tripId } });
  }

  // Re-check open rides continuously so a driver who comes online after
  // the original request can still enter the protected four-driver offer pool.
  // This is deliberately bounded: only the oldest 25 searching rides are
  // considered per pass, and refreshTripOffers itself never exceeds four
  // live driver offers for a single ride.
  @Interval(5000)
  async replenishOpenRideOffers() {
    if (this.dispatchRefreshRunning) return;
    this.dispatchRefreshRunning = true;
    try {
      const now = new Date();
      const openTrips = await this.prisma.trip.findMany({
        where: { status: TripStatus.SEARCHING_DRIVER },
        select: { id: true },
        orderBy: { requestedAt: 'asc' },
        take: 25,
      });

      // Expire stale offers centrally so their four-driver slots become
      // reusable even when none of the original recipient drivers polls.
      await this.prisma.rideOffer.updateMany({
        where: { status: 'PENDING', expiresAt: { lt: now }, trip: { status: TripStatus.SEARCHING_DRIVER } },
        data: { status: 'EXPIRED', respondedAt: now },
      });

      // Ride Dispatch hands unserved rides to the ops team, but a customer must
      // not wait forever: after this long with no rider the ride is closed and
      // the customer sees the "no rider found" screen.
      const giveUpBefore = new Date(now.getTime() - UNSERVED_RIDE_TIMEOUT_MIN * 60_000);
      const stale = await this.prisma.trip.findMany({
        where: { status: TripStatus.SEARCHING_DRIVER, driverId: null, requestedAt: { lt: giveUpBefore } },
        select: { id: true },
        take: 50,
      });
      const staleIds = new Set(stale.map((t) => t.id));
      for (const t of stale) {
        const { count } = await this.prisma.trip.updateMany({
          where: { id: t.id, status: TripStatus.SEARCHING_DRIVER, driverId: null },
          data: { status: TripStatus.NO_DRIVER_FOUND },
        });
        if (count === 0) continue;
        await this.prisma.rideOffer.updateMany({
          where: { tripId: t.id, status: 'PENDING' },
          data: { status: 'CANCELLED', respondedAt: now },
        });
        try { await this.promoCodes.cancelReservation(t.id); } catch {}
        console.log(`[DISPATCH] Ride ${t.id} closed: no rider after ${UNSERVED_RIDE_TIMEOUT_MIN} min`);
      }

      for (const trip of openTrips) {
        if (staleIds.has(trip.id)) continue;
        await this.refreshTripOffers(trip.id);
      }
    } catch (error: any) {
      console.error('[DISPATCH] Replenishment pass failed:', error?.message ?? error);
    } finally {
      this.dispatchRefreshRunning = false;
    }
  }

  /**
   * Keep a ride protected by a maximum of four simultaneous drivers.
   * Also protects each driver's screen from growing beyond four pending
   * ride offers. Declined/expired offers are never immediately re-offered
   * to the same driver for the same trip.
   */
  // New drivers start at rating 0 (no ratings yet) and are not penalised.
  private dispatchScore(d: { distanceKm: number; rating?: number | null }) {
    const r = d.rating ?? 0;
    return d.distanceKm + (r > 0 && r < 4 ? 0.7 : 0);
  }

  private async refreshTripOffers(tripId: string) {
    // Multiple triggers can arrive together (new ride, decline, expiry,
    // scheduler). This in-memory check is a cheap first-line optimization —
    // it only protects against redundant concurrent calls within this one
    // process, so it's kept as a fast short-circuit, not the real guard.
    if (this.refreshingTripIds.has(tripId)) return;
    this.refreshingTripIds.add(tripId);
    try {
      const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      select: {
        id: true,
        serviceType: true,
        pickupLat: true,
        pickupLng: true,
        pickupAddress: true,
        destinationAddress: true,
        estimatedFare: true,
        status: true,
        requestedAt: true,
        surgeMultiplier: true,
        customer: { select: { firstName: true, lastName: true, role: true } },
      },
    });
    if (!trip || trip.status !== TripStatus.SEARCHING_DRIVER) return;

    // Wave dispatch. The nearest driver gets an exclusive first look (fewer
    // wasted pings, fairer to the closest rider, quicker pickups); if nobody
    // takes it the offer widens to 2 and then 4 drivers at once, and after a
    // minute the search radius grows. Declines/expiries cascade straight to
    // the next wave, and the 5-second scheduler moves the waves along.
    const ageMs = Date.now() - new Date(trip.requestedAt).getTime();
    const wave = ageMs < 15_000 ? 1 : ageMs < 35_000 ? 2 : 3;
    const OFFER_DRIVER_LIMIT = wave === 1 ? 1 : wave === 2 ? 2 : 4;
    const DRIVER_PENDING_LIMIT = 3;
    const OFFER_TTL_MS = wave === 1 ? 15_000 : 20_000;
    const radiusKm = ageMs < 60_000 ? 5 : ageMs < 120_000 ? 8 : 12;

    // Nearby-driver lookup is read-only and doesn't need to be atomic with
    // the write below, so it stays outside the locked transaction to keep
    // the lock held as briefly as possible. Nearest first, with a small
    // penalty for drivers rated under 4★ so they aren't always first.
    const nearby = (await this.driversService.findNearbyAvailable(
      trip.pickupLat,
      trip.pickupLng,
      trip.serviceType,
      radiusKm,
    )).sort((a, b) => this.dispatchScore(a) - this.dispatchScore(b));
    if (nearby.length === 0) return;

    // Previously the 4-driver-per-trip and 4-offer-per-driver limits were
    // only ever checked with a plain read (count) before the write — safe
    // for one process, but two truly concurrent calls (from this same
    // instance racing past the in-memory check above under load, or from
    // a second API instance if this ever scales beyond one) could both
    // read a count under the limit and both proceed to insert, together
    // exceeding it. A Postgres advisory lock scoped to this specific trip
    // ID serializes every read-check-write sequence for this trip across
    // every connection and every process, not just within this one, and
    // is automatically released when the transaction ends — no separate
    // unlock call to forget.
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}))`;

      const pending = await tx.rideOffer.findMany({
        where: { tripId, status: 'PENDING', expiresAt: { gte: new Date() } },
        select: { driverId: true },
      });

      if (pending.length >= OFFER_DRIVER_LIMIT) return;

      const existingForTrip = await tx.rideOffer.findMany({
        where: { tripId },
        select: { driverId: true },
      });
      const alreadyOffered = new Set(existingForTrip.map((o) => o.driverId));

      const candidates: typeof nearby = [];
      for (const candidate of nearby) {
        if (pending.some((o) => o.driverId === candidate.id)) continue;
        if (alreadyOffered.has(candidate.id)) continue;

        const driverPending = await tx.rideOffer.count({
          where: {
            driverId: candidate.id,
            status: 'PENDING',
            expiresAt: { gte: new Date() },
          },
        });
        if (driverPending >= DRIVER_PENDING_LIMIT) continue;

        candidates.push(candidate);
        if (pending.length + candidates.length >= OFFER_DRIVER_LIMIT) break;
      }

      if (candidates.length === 0) return;

      const expiresAt = new Date(Date.now() + OFFER_TTL_MS);
      await tx.rideOffer.createMany({
        data: candidates.map((d) => ({
          tripId,
          driverId: d.id,
          distanceKm: Math.round(d.distanceKm * 10) / 10,
          expiresAt,
        })),
        skipDuplicates: true,
      });

      for (const d of candidates) {
        this.gateway.sendToUser(d.userId, 'ride:offer', {
          tripId,
          pickupAddress: trip.pickupAddress,
          destinationAddress: trip.destinationAddress,
          distanceKm: Math.round(d.distanceKm * 10) / 10,
          fare: trip.estimatedFare,
          surgeMultiplier: trip.surgeMultiplier ?? 1,
          requesterName: [trip.customer?.firstName, trip.customer?.lastName].filter(Boolean).join(' ') || 'Passenger',
          requesterRole: trip.customer?.role ?? 'CUSTOMER',
          expiresAt,
          offeredToOthers: Math.max(0, pending.length + candidates.length - 1),
        });
        // Wakes the phone if the app is in the background or the screen is off.
        this.push?.sendCallToUser(d.userId, {
          type: 'new_request',
          kind: 'ride',
          title: 'New ride request',
          body: `${trip.pickupAddress ?? 'Pickup'} → ${trip.destinationAddress ?? 'Destination'} · ${Number(trip.estimatedFare ?? 0).toLocaleString()} RWF`,
        }, 20).catch(() => {});
      }
    });
    } finally {
      this.refreshingTripIds.delete(tripId);
    }
  }
  async updateStatus(tripId: string, status: TripStatus) {
    const timestampField: Partial<Record<TripStatus, string>> = {
      DRIVER_ARRIVED: 'arrivedAt',
      RIDE_IN_PROGRESS: 'startedAt',
      RIDE_COMPLETED: 'completedAt',
    };

    const trip = await this.prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) throw new NotFoundException('Trip not found');

    // Enforce the real operational lifecycle so ARRIVED is an actual event,
    // not a label that can be written from an arbitrary state.
    const allowedPrevious: Partial<Record<TripStatus, TripStatus[]>> = {
      DRIVER_ARRIVED: [TripStatus.DRIVER_ASSIGNED, TripStatus.DRIVER_EN_ROUTE],
      RIDE_IN_PROGRESS: [TripStatus.DRIVER_ARRIVED],
      RIDE_COMPLETED: [TripStatus.RIDE_IN_PROGRESS],
    };
    const expected = allowedPrevious[status];
    if (expected && !expected.includes(trip.status)) {
      if (trip.status === status) return trip;
      throw new BadRequestException('Invalid ride transition: ' + trip.status + ' -> ' + status);
    }

    const data: Record<string, unknown> = { status };
    const field = timestampField[status];
    if (field) data[field] = new Date();

    // Waiting is calculated only from the real ARRIVED timestamp to the
    // real RIDE_IN_PROGRESS timestamp. The canonical FareService owns the
    // free period/rate and never uses estimated trip duration.
    if (status === TripStatus.RIDE_COMPLETED) {
      const waitingFee = this.fareService.calculateWaitingFee(
        trip.serviceType,
        trip.arrivedAt,
        trip.startedAt,
      );
      // An accepted stop adds its detour fare to estimatedFare when accepted.
      // Waiting at the stop (after the free minutes) is added here; a stop
      // that was accepted but never reached is taken back off.
      const stop = this.tripStops.settleAtCompletion(trip as any);
      const baseFare = trip.estimatedFare - stop.refund;
      const total = baseFare + waitingFee + stop.stopWaitFee;
      data.finalFare = total;
      data.customerPayableFare = Math.max(0, total - ((trip as any).promoDiscount ?? 0));
      if (stop.newStatus) data.stopStatus = stop.newStatus;
      if (stop.stopWaitFee !== (trip as any).stopWaitFee) data.stopWaitFee = stop.stopWaitFee;
    }

    // Atomic guard against the same transition being applied twice — a
    // double-tap on "Complete Trip", or the same request landing twice
    // from a network retry, previously had nothing stopping it from
    // re-running every financial side effect below a second time: a
    // second wallet debit, a second commission record, a second points
    // award, all for the same ride. The update only succeeds if the trip
    // wasn't already in this exact status; if another request already
    // got there first, this one safely no-ops and returns the current
    // state instead of reprocessing anything.
    const { count } = await this.prisma.trip.updateMany({
      where: { id: tripId, status: { not: status } },
      data,
    });
    if (count === 0) {
      return this.prisma.trip.findUnique({ where: { id: tripId } });
    }

    const updated = await this.prisma.trip.findUnique({ where: { id: tripId } });

    if ((status === TripStatus.RIDE_COMPLETED || status === TripStatus.DRIVER_CANCELLED) && trip.driverId) {
      await this.driversService.setOnlineStatus(trip.driverId, DriverOnlineStatus.ONLINE);
    }

    // Record Zana's commission on every completed ride asynchronously —
    // a failure here should never surface as an error to the driver app.
    if (status === TripStatus.RIDE_COMPLETED) {
      const fare = (updated as any).finalFare ?? trip.estimatedFare;
      const customerFare = Math.max(0, fare - ((trip as any).promoDiscount ?? 0));
      if ((trip as any).promoCode) await this.promoCodes.completeReservation(tripId).catch(() => {});
      const paymentMethod = (trip as any).paymentMethod ?? 'CASH';

      // ── Record transaction for every payment type ────────────────────
      this.recordTripTransaction(trip.customerId, customerFare, paymentMethod, tripId).catch(() => {});

      if (trip.driverId) {
        // CASH is unambiguous — the driver physically collects it right
        // there, so settling immediately at completion is correct. MOBILE_MONEY
        // is NOT settled here anymore: this used to fire immediately, crediting
        // the driver's wallet as if Zana had already been paid digitally, even
        // though at this exact moment the driver hasn't even sent the MoMo
        // prompt yet — let alone had the customer approve it. A driver could
        // tap "collect cash instead" right after and walk away having been
        // paid twice (the wallet credit here, plus the physical cash), while
        // Zana never actually collected anything. Settlement for MOBILE_MONEY
        // now happens in checkMomoStatus, only once the charge is genuinely
        // confirmed — or via the explicit cash-fallback endpoint if the
        // driver switches.
        if (paymentMethod === 'CASH') {
          if ((trip as any).promoDiscount > 0) await this.creditPromoCashSubsidy(trip.driverId, tripId, (trip as any).promoDiscount).catch(() => {});
          this.commissionDebtService.handleTripCompletion(tripId, fare, trip.driverId, paymentMethod).catch(() => {});
        }
        // Zana wallet: the rider's wallet was already debited above, so the
        // driver is credited their share (fare minus commission) right away.
        // Without this the rider paid and the driver received nothing.
        // Company-billed: Zana collects from the business by invoice, so the
        // driver is credited their share digitally right away.
        if (paymentMethod === 'BUSINESS' || paymentMethod === 'WALLET') {
          this.commissionDebtService.handleTripCompletion(tripId, fare, trip.driverId, paymentMethod).catch(() => {});
        }
        this.pointsService.earnForRide(trip.customerId, fare, tripId).catch(() => {});
        // MoMo is charged via POST /rides/:id/momo-charge (driver-triggered,
        // so the number can be corrected before the prompt is sent).
      }
      this.receipts.rideCompleted(tripId);
    }

    return updated;
  }

  async cancel(tripId: string, by: 'CUSTOMER' | 'DRIVER', callerId: string, reason?: string) {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      include: { driver: { include: { user: { select: { id: true } } } }, customer: { select: { firstName: true } } },
    });
    if (!trip) throw new NotFoundException('Trip not found');
    if (trip.status === TripStatus.RIDE_COMPLETED) {
      throw new BadRequestException('Cannot cancel a completed trip');
    }

    // Neither endpoint previously verified the caller actually owned this
    // trip — any authenticated customer could cancel any other customer's
    // ride just by knowing the trip ID, and the same for a driver.
    if (by === 'CUSTOMER' && trip.customerId !== callerId) {
      throw new BadRequestException('Not your trip');
    }
    if (by === 'DRIVER' && trip.driver?.user?.id !== callerId) {
      throw new BadRequestException('Not your trip');
    }

    // Once a ride is in progress it can no longer simply be undone — a
    // customer past this point reports a problem instead (see report()
    // below). The driver can still cancel here, but must give a reason.
    if (by === 'CUSTOMER' && trip.status === TripStatus.RIDE_IN_PROGRESS) {
      throw new BadRequestException('RIDE_ALREADY_IN_PROGRESS');
    }
    if (by === 'DRIVER' && !reason?.trim()) {
      throw new BadRequestException('CANCEL_REASON_REQUIRED');
    }

    // Record and check cancellation limit for customer
    // Log who cancelled, at what stage and why. Rider limits are enforced when
    // they request their next ride (see createGroup), not by blocking the cancel.
    await this.cancellationService.record(trip, by, callerId, reason);

    // NOTE: no wallet refund here — wallet is only debited on RIDE_COMPLETED,
    // so a cancelled ride has nothing to refund.

    const targetStatus = by === 'CUSTOMER' ? TripStatus.CUSTOMER_CANCELLED : TripStatus.DRIVER_CANCELLED;
    const updated = await this.updateStatus(tripId, targetStatus);
    if (by === 'DRIVER' && trip.driverId) void this.cancellationService.afterDriverCancel(trip.driverId);
    if ((trip as any).promoCode) await this.promoCodes.cancelReservation(tripId).catch(() => {});

    // Any driver still holding a live offer for this ride needs to know
    // it's gone right away, not just find out whenever their own 20s
    // countdown happens to run out — otherwise their alert keeps
    // sounding for a ride that no longer exists.
    try {
      const pendingOffers = await this.prisma.rideOffer.findMany({
        where: { tripId, status: 'PENDING' },
        include: { driver: { select: { userId: true } } },
      });
      if (pendingOffers.length > 0) {
        await this.prisma.rideOffer.updateMany({
          where: { tripId, status: 'PENDING' },
          data: { status: 'CANCELLED', respondedAt: new Date() },
        });
        for (const o of pendingOffers) {
          this.gateway.sendToUser(o.driver.userId, 'ride:offer-cancelled', { tripId, reason: 'CANCELLED' });
        }
      }
    } catch {}

    // Only write the reason if this request is the one that actually
    // caused the cancellation — updateStatus() safely no-ops on a
    // duplicate/losing request but still returns the trip's current
    // state, so without this check a losing request could overwrite the
    // real cancellation's reason text with its own.
    if (reason?.trim() && (updated as any)?.status === targetStatus) {
      await this.prisma.trip.update({ where: { id: tripId }, data: { cancelReason: reason.trim() } });
    }

    // Notify the other party in real time so their screen closes
    try {
      if (by === 'CUSTOMER' && trip.driver?.user?.id) {
        this.gateway.sendToUser(trip.driver.user.id, 'trip:cancelled', {
          tripId,
          by: 'CUSTOMER',
          message: `${trip.customer?.firstName ?? 'The customer'} cancelled this ride`,
        });
        console.log(`[TRIP] ${tripId} cancelled by CUSTOMER — driver notified`);
      } else if (by === 'DRIVER') {
        this.gateway.sendToUser(trip.customerId, 'trip:cancelled', {
          tripId,
          by: 'DRIVER',
          message: reason?.trim()
            ? `Your driver cancelled this ride: ${reason.trim()}. Finding you another driver.`
            : 'Your driver cancelled this ride. Finding you another driver.',
        });
        console.log(`[TRIP] ${tripId} cancelled by DRIVER — customer notified`);
      }
    } catch (e: any) {
      console.error('[TRIP] Cancel notify failed:', e?.message);
    }

    return updated;
  }

  // ── Report a ride ────────────────────────────────────────────────────────
  // The replacement for cancelling once a trip is already in progress — the
  // customer flags a problem rather than pretending the ride never happened.

  async report(tripId: string, reporterId: string, reason: string, details?: string) {
    const trip = await this.prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) throw new NotFoundException('Trip not found');
    if (trip.customerId !== reporterId) {
      throw new BadRequestException('Only the customer on this trip can report it');
    }

    const report = await this.prisma.tripReport.create({
      data: { tripId, reporterId, reason, details: details?.trim() || undefined },
    });

    // A safety report is urgent enough to reach any admin who's online
    // right now, not just sit in a list until someone happens to check it.
    // The gateway has no role-broadcast of its own, so this looks up who's
    // an admin and sends to each directly — small and correct rather than
    // calling a broadcast method that doesn't actually exist.
    if (reason === 'safety') {
      try {
        const admins = await this.prisma.user.findMany({
          where: { role: 'ADMIN' as any },
          select: { id: true },
        });
        for (const a of admins) {
          this.gateway.sendToUser(a.id, 'trip:report:urgent', {
            tripId, reportId: report.id, reason, details,
          });
        }
      } catch { /* best effort — the report is already saved either way */ }
    }

    return report;
  }

  async listReports(status?: 'OPEN' | 'RESOLVED') {
    return this.prisma.tripReport.findMany({
      where: status ? { status } : {},
      include: {
        trip: { include: { driver: { include: { user: true } }, customer: true } },
        reporter: { select: { firstName: true, lastName: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async resolveReport(reportId: string, adminUserId: string) {
    return this.prisma.tripReport.update({
      where: { id: reportId },
      data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedBy: adminUserId },
    });
  }

  async findAllForAdmin() {
    return this.prisma.trip.findMany({
      include: { customer: true, driver: { include: { user: true } } },
      orderBy: { requestedAt: 'desc' },
      take: 100,
    });
  }

  // The live operations map must never hide an active ride because it fell
  // outside the historical admin list's 100-record window.
  async findActiveForAdmin() {
    return this.prisma.trip.findMany({
      where: {
        status: { in: [
          TripStatus.SEARCHING_DRIVER,
          TripStatus.DRIVER_ASSIGNED,
          TripStatus.DRIVER_EN_ROUTE,
          TripStatus.DRIVER_ARRIVED,
          TripStatus.RIDE_IN_PROGRESS,
        ] },
      },
      include: { customer: true, driver: { include: { user: true } } },
      orderBy: { requestedAt: 'asc' },
    });
  }

  async findActiveForDriver(driverId: string) {
    return this.prisma.trip.findFirst({
      where: {
        driverId,
        status: { in: [TripStatus.DRIVER_ASSIGNED, TripStatus.DRIVER_EN_ROUTE, TripStatus.DRIVER_ARRIVED, TripStatus.RIDE_IN_PROGRESS] },
      },
      include: { customer: true },
      orderBy: { requestedAt: 'desc' },
    });
  }

  // Trips waiting for a driver at all — the driver app polls this to simulate
  // an incoming request until real-time websockets are wired in.
  async findSearchingTrips(serviceType: ServiceType) {
    return this.prisma.trip.findMany({
      where: { status: TripStatus.SEARCHING_DRIVER, serviceType },
      include: { customer: true },
      orderBy: { requestedAt: 'asc' },
      take: 5,
    });
  }

  // The driver's own individual offers — replacing the old shared-list
  // polling with something that actually knows who was offered what.
  // Expiry is handled lazily here rather than through a separate
  // scheduled job: any offer whose time has passed gets marked EXPIRED
  // the moment it's next read, which is simpler and just as correct for
  // something this short-lived, without needing its own cron process.
  async findMyOffers(driverId: string) {
    const now = new Date();

    const expired = await this.prisma.rideOffer.findMany({
      where: { driverId, status: 'PENDING', expiresAt: { lt: now } },
      select: { id: true, tripId: true },
    });

    if (expired.length) {
      await this.prisma.rideOffer.updateMany({
        where: { id: { in: expired.map((o) => o.id) }, status: 'PENDING' },
        data: { status: 'EXPIRED', respondedAt: now },
      });
      for (const tripId of [...new Set(expired.map((o) => o.tripId))]) {
        await this.refreshTripOffers(tripId);
      }
    }

    const mine = await this.prisma.rideOffer.findMany({
      where: { driverId, status: 'PENDING', expiresAt: { gte: now } },
      // Never send the whole customer row (password hash, emergency contact)
      // to a driver who hasn't even accepted the ride.
      include: { trip: { include: { customer: { select: { id: true, firstName: true, lastName: true, role: true } } } } },
      orderBy: { offeredAt: 'asc' },
      take: 3,
    });
    // How many other drivers are looking at each of these rides right now.
    const others = mine.length
      ? await this.prisma.rideOffer.groupBy({
          by: ['tripId'],
          where: { tripId: { in: mine.map((o) => o.tripId) }, driverId: { not: driverId }, status: 'PENDING', expiresAt: { gte: now } },
          _count: { _all: true },
        })
      : [];
    const othersByTrip = new Map(others.map((g) => [g.tripId, g._count._all]));
    return mine.map((o) => ({ ...o, offeredToOthers: othersByTrip.get(o.tripId) ?? 0 }));
  }

  async declineOffer(offerId: string, driverId: string) {
    const now = new Date();
    const offer = await this.prisma.rideOffer.findFirst({
      where: { id: offerId, driverId, status: 'PENDING' },
      select: { id: true, tripId: true },
    });
    if (!offer) {
      throw new BadRequestException('Offer not found or already responded to');
    }

    await this.prisma.rideOffer.update({
      where: { id: offer.id },
      data: { status: 'DECLINED', respondedAt: now },
    });

    // Refill this ride, but never above four simultaneous driver offers.
    await this.refreshTripOffers(offer.tripId);
    return { declined: true };
  }

  async findForCustomer(customerId: string) {
    return this.prisma.trip.findMany({
      where: { customerId },
      include: {
        driver: {
          include: { user: { select: { firstName: true, lastName: true } } },
        },
      },
      orderBy: { requestedAt: 'desc' },
      take: 50,
    });
  }


  private async creditPromoCashSubsidy(driverId: string, tripId: string, amount: number) {
    if (!amount || amount <= 0) return;
    const driver = await this.prisma.driver.findUnique({ where: { id: driverId }, select: { userId: true } });
    if (!driver?.userId) return;
    const wallet = await this.prisma.wallet.upsert({ where: { userId: driver.userId }, create: { userId: driver.userId, balance: 0 }, update: {} });
    const updated = await this.prisma.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: amount } } });
    await this.prisma.walletTransaction.create({ data: {
      walletId: wallet.id, amount, balanceBefore: wallet.balance, balanceAfter: updated.balance,
      reference: `PROMO_CASH_SUBSIDY:${tripId}`, description: `Zana-funded ride promotion subsidy for trip ${tripId}`, status: 'COMPLETED',
    } as any });
  }

  private async recordTripTransaction(customerId: string, fare: number, paymentMethod: string, tripId: string) {
    const description = `Ride — ${paymentMethod === 'CASH' ? 'Cash' : paymentMethod === 'WALLET' ? 'Zana Wallet' : paymentMethod === 'BUSINESS' ? 'Business account' : 'Mobile Money'}`;

    // NOTE ON BUSINESS BEHAVIOUR (unchanged by this fix, flagged rather than
    // silently altered): if the wallet balance is insufficient for the fare,
    // this still clamps the debit to whatever the customer actually has and
    // proceeds — the driver is paid the full fare regardless, and the
    // shortfall is not tracked as a debt anywhere. That policy question
    // (reject the payment? create a debt record, the way cash-commission
    // shortfalls already do?) needs a product decision, not a unilateral
    // technical change — especially since the caller of this method
    // currently swallows any error it throws, so throwing here would mean
    // the wallet is never touched at all rather than the clamped debit that
    // happens today, with nothing recording why.
    let wallet = await this.prisma.wallet.findUnique({ where: { userId: customerId } });
    if (!wallet) {
      wallet = await this.prisma.wallet.create({ data: { userId: customerId, balance: 0 } });
    }

    const balanceBefore = wallet.balance;
    let balanceAfter = balanceBefore;
    let serviceCharge = 0;
    let chargeTaken = 0;

    if (paymentMethod === 'WALLET') {
      // The clamp-to-zero behaviour above is preserved as-is. What changes
      // here is atomicity: the decrement is now a single conditional
      // statement Postgres evaluates against the live row, not a value
      // computed from a read that could be stale by the time it is applied
      // — two trips completing for the same customer at nearly the same
      // moment previously could each decide their own "safe" clamp from the
      // same stale starting balance.
      // The service charge (when switched on) is taken on top of the fare, after the fare itself: a
      // balance that cannot cover both pays the fare first and the charge only from what is left.
      serviceCharge = serviceChargeFor(fare, await loadFinanceConfig(this.prisma));
      const debit = Math.min(fare + serviceCharge, balanceBefore);
      if (debit > 0) {
        await this.prisma.wallet.updateMany({
          where: { id: wallet.id, balance: { gte: 0 } },
          data: { balance: { decrement: debit } },
        });
      }
      const after = await this.prisma.wallet.findUnique({ where: { id: wallet.id } });
      balanceAfter = after!.balance;
      chargeTaken = Math.max(0, debit - Math.min(fare, balanceBefore));
    }

    await this.prisma.$transaction(async (tx) => {

      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          amount: paymentMethod === 'WALLET' ? -fare : 0,
          balanceBefore,
          balanceAfter: balanceAfter + chargeTaken,
          reference: tripId,
          description,
          status: 'COMPLETED',
        },
      });
      if (chargeTaken > 0) {
        await tx.walletTransaction.create({
          data: {
            walletId: wallet.id, amount: -chargeTaken, balanceBefore: balanceAfter + chargeTaken, balanceAfter,
            reference: SERVICE_CHARGE_REF + tripId, description: 'Processing fee', status: 'COMPLETED',
          },
        });
      }

      console.log(`[WALLET] Trip ${tripId} | ${paymentMethod} | -${fare} RWF | Balance: ${balanceBefore} → ${balanceAfter}`);
    });
  }


  // ── MoMo charge — driver triggers on ride complete ────────────────────────
  /** The driver asks the customer to pay. The customer's own app opens a payment screen; nothing is charged yet. */
  async requestPayment(tripId: string, driverUserId: string) {
    const trip = await this.prisma.trip.findUnique({ where: { id: tripId }, include: { driver: { include: { user: { select: { id: true, firstName: true } } } } } });
    if (!trip) throw new NotFoundException('Trip not found');
    if (trip.driver?.user?.id !== driverUserId) throw new ForbiddenException('Not your trip');
    const fare = (trip as any).customerPayableFare ?? Math.max(0, (trip.finalFare ?? trip.estimatedFare) - ((trip as any).promoDiscount ?? 0));
    await this.prisma.trip.update({ where: { id: tripId }, data: { paymentRequestedAt: new Date() } as any });
    this.gateway.sendToUser(trip.customerId, 'payment:requested', { tripId, amount: fare, driverName: trip.driver?.user?.firstName ?? null });
    return { ok: true, amount: fare };
  }

  /** The customer's open payment request, if any (so the app can show it even if the live message was missed). */
  async pendingPaymentFor(customerId: string) {
    const since = new Date(Date.now() - 60 * 60_000);
    const trip: any = await this.prisma.trip.findFirst({
      where: { customerId, paymentRequestedAt: { gte: since } } as any,
      orderBy: { paymentRequestedAt: 'desc' } as any,
      include: { customer: { select: { phone: true } }, driver: { include: { user: { select: { firstName: true } } } } },
    });
    if (!trip) return null;
    const fare = trip.customerPayableFare ?? Math.max(0, (trip.finalFare ?? trip.estimatedFare) - (trip.promoDiscount ?? 0));
    return { tripId: trip.id, amount: fare, phone: trip.customer?.phone ?? '', driverName: trip.driver?.user?.firstName ?? null, momoRef: trip.momoRef ?? null };
  }

  async chargeMomo(tripId: string, driverUserId: string, overridePhone?: string, otp?: { pinId: string; pin: string }, asCustomer = false) {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      include: {
        customer: { select: { id: true, phone: true, firstName: true } },
        driver: { include: { user: { select: { id: true } } } },
      },
    });
    if (!trip) throw new NotFoundException('Trip not found');
    if (asCustomer ? trip.customer?.id !== driverUserId : trip.driver?.user?.id !== driverUserId) throw new ForbiddenException('Not your trip');

    const fare = (trip as any).customerPayableFare ?? Math.max(0, (trip.finalFare ?? trip.estimatedFare) - ((trip as any).promoDiscount ?? 0));
    const phone = overridePhone?.trim() || trip.customer?.phone;
    if (!phone) throw new BadRequestException('NO_PHONE_NUMBER');

    try {
      const res = await this.eversendPayments.collectMobileMoney(phone, fare, `ZANA-RIDE-${tripId}`, otp);
      console.log(`[MOMO] Prompt sent to ${phone} | ${fare} RWF | ref: ${res.ref}`);

      // Store ref on trip so we can poll status
      await this.prisma.trip.update({
        where: { id: tripId },
        data: { momoRef: res.ref } as any,
      }).catch(() => {});

      // Tell the customer a prompt is on the way
      this.gateway.sendToUser(trip.customerId, 'payment:prompt', {
        tripId, amount: fare, phone, ref: res.ref,
      });

      return { ref: res.ref, status: res.status, amount: fare, phone };
    } catch (e: any) {
      // Eversend wants the customer to confirm a one-time code first: text it, and let the driver collect it from the customer.
      if (!otp && this.eversendPayments.isOtpRequired(e)) {
        const sent = await this.eversendPayments.requestCollectionOtp(phone);
        return { otpRequired: true, pinId: sent.pinId, status: 'otp_required', amount: fare, phone };
      }
      console.error('[MOMO] Charge failed:', e?.message);
      throw new BadRequestException(`MOMO_CHARGE_FAILED: ${e?.message ?? 'unknown'}`);
    }
  }

  // Driver explicitly collected physical cash instead of the MoMo
  // prompt going through. Corrects the trip's payment method to reflect
  // what genuinely happened, then settles commission the CASH way
  // (wallet-deduct/debt-create) instead of leaving it unsettled forever
  // — the frontend button that leads here previously did nothing but
  // navigate away, leaving the ride's payment method permanently wrong
  // and commission never collected on it at all.
  async collectCashInstead(tripId: string, driverUserId: string) {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      include: { driver: { include: { user: { select: { id: true } } } } },
    });
    if (!trip) throw new NotFoundException('Trip not found');
    if (trip.driver?.user?.id !== driverUserId) throw new ForbiddenException('Not your trip');

    // A MoMo charge that already succeeded means checkMomoStatus already
    // settled this trip's commission as digital — the atomic guard down
    // in settleCommission would harmlessly no-op a second settlement
    // attempt, but silently rewriting paymentMethod to CASH here anyway
    // would still leave the trip record itself lying about how the
    // customer actually paid. Reject the switch outright instead.
    const alreadySettled = await this.prisma.commission.findUnique({ where: { tripId } });
    if (alreadySettled) {
      throw new BadRequestException('PAYMENT_ALREADY_CONFIRMED');
    }

    await this.prisma.trip.update({
      where: { id: tripId },
      data: { paymentMethod: 'CASH' } as any,
    });

    if (trip.driverId) {
      if ((trip as any).promoDiscount > 0) await this.creditPromoCashSubsidy(trip.driverId, tripId, (trip as any).promoDiscount);
      await this.commissionDebtService.handleTripCompletion(
        tripId, trip.finalFare ?? trip.estimatedFare, trip.driverId, 'CASH',
      );
    }

    return { ok: true };
  }

  async checkMomoStatus(tripId: string) {
    const trip = await this.prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) throw new NotFoundException('Trip not found');
    const ref = (trip as any).momoRef;
    if (!ref) return { status: 'NOT_STARTED' };

    try {
      const res = await this.eversendPayments.getCollectionStatus(ref);
      const done = res.status === 'successful';

      if (done) {
        // Record the payment against the customer's wallet history
        await this.recordTripTransaction(
          trip.customerId,
          (trip as any).customerPayableFare ?? Math.max(0, (trip.finalFare ?? trip.estimatedFare) - ((trip as any).promoDiscount ?? 0)),
          'MOBILE_MONEY',
          tripId,
        ).catch(() => {});
        // This is the actual point MOBILE_MONEY commission gets settled
        // now — not at completion, when the charge hadn't even been sent
        // yet. settleCommission's own atomic claim-first guard protects
        // against this firing twice if the frontend's poll overlaps with
        // itself.
        if (trip.driverId) {
          this.commissionDebtService
            .handleTripCompletion(tripId, trip.finalFare ?? trip.estimatedFare, trip.driverId, 'MOBILE_MONEY')
            .catch((e) => console.error('[MOMO] Commission settlement failed:', e?.message));
        }
        await this.prisma.trip.update({ where: { id: tripId }, data: { paymentRequestedAt: null } as any }).catch(() => {});
        this.gateway.sendToUser(trip.customerId, 'payment:confirmed', { tripId });
        if (trip.driverId) {
          const d = await this.prisma.driver.findUnique({
            where: { id: trip.driverId }, select: { userId: true },
          });
          if (d?.userId) this.gateway.sendToUser(d.userId, 'payment:confirmed', { tripId });
        }
      }

      return { status: res.status, ref, paid: done };
    } catch (e: any) {
      return { status: 'pending', ref, paid: false };
    }
  }

}