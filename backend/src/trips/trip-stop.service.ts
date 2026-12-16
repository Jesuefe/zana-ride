import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { FareService } from './fare.service';
import { ZanaGateway } from '../gateway/zana.gateway';

type LatLng = { lat: number; lng: number };
const OPEN = ['REQUESTED', 'ACCEPTED', 'ARRIVED'];
const CAN_ADD: string[] = ['DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'];
// A re-quote that differs by more than this means the price moved while the rider was deciding.
const PRICE_TOLERANCE = 300;

@Injectable()
export class TripStopService {
  constructor(
    private prisma: PrismaService,
    private fares: FareService,
    private gateway: ZanaGateway,
  ) {}

  private async road(a: LatLng, b: LatLng): Promise<number> {
    const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`Routing service returned ${res.status}`);
      const data = (await res.json()) as any;
      const meters = data?.routes?.[0]?.distance;
      if (!meters && meters !== 0) throw new Error('No drivable route found');
      return meters / 1000;
    } finally {
      clearTimeout(timer);
    }
  }

  private async loadTrip(tripId: string) {
    const trip = await this.prisma.trip.findUnique({ where: { id: tripId }, include: { driver: { include: { user: true } } } });
    if (!trip) throw new NotFoundException('Trip not found');
    return trip;
  }

  private validStop(stop: { lat: number; lng: number; address?: string }) {
    const { lat, lng } = stop;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new BadRequestException('Choose a valid stop location');
    }
  }

  /** Price of adding the stop: only the extra distance is charged, rounded up to 100 RWF. */
  async quote(tripId: string, customerId: string, stop: { lat: number; lng: number; address?: string }) {
    this.validStop(stop);
    const trip = await this.loadTrip(tripId);
    if (trip.customerId !== customerId) throw new ForbiddenException('This ride does not belong to you');
    if (!CAN_ADD.includes(trip.status)) throw new BadRequestException('A stop can only be added to a ride in progress');
    if (trip.stopStatus && OPEN.includes(trip.stopStatus)) throw new BadRequestException('This ride already has a stop');
    if (trip.stopStatus === 'DONE') throw new BadRequestException('This ride already had a stop');

    const dest = { lat: trip.destinationLat, lng: trip.destinationLng };
    const origin: LatLng =
      trip.status === 'RIDE_IN_PROGRESS' && trip.driver?.lastLat != null && trip.driver?.lastLng != null
        ? { lat: trip.driver.lastLat, lng: trip.driver.lastLng }
        : { lat: trip.pickupLat, lng: trip.pickupLng };
    const point = { lat: stop.lat, lng: stop.lng };

    const [toStop, stopToDest, direct] = await Promise.all([this.road(origin, point), this.road(point, dest), this.road(origin, dest)]);
    const detourKm = Math.max(0, toStop + stopToDest - direct);
    const rates = this.fares.getRates(trip.serviceType);
    const surge = trip.surgeMultiplier && trip.surgeMultiplier > 1 ? trip.surgeMultiplier : 1;
    const extraFare = Math.ceil((detourKm * rates.perKm * surge) / 100) * 100;
    return {
      extraFare,
      newFare: trip.estimatedFare + extraFare,
      detourKm: Math.round(detourKm * 10) / 10,
      freeMinutes: this.fares.stopFreeMinutes,
      perMinute: rates.waitingPerMinute,
    };
  }

  /** Rider asks for a stop. The driver has to accept before the fare changes. */
  async request(tripId: string, customerId: string, body: { lat: number; lng: number; address?: string; expectedExtra?: number }) {
    const q = await this.quote(tripId, customerId, body);
    if (body.expectedExtra !== undefined && Math.abs(Number(body.expectedExtra) - q.extraFare) > PRICE_TOLERANCE) {
      throw new BadRequestException({ code: 'STOP_PRICE_CHANGED', message: 'The price for this stop changed', ...q });
    }
    const trip = await this.loadTrip(tripId);
    const updated = await this.prisma.trip.updateMany({
      where: { id: tripId, OR: [{ stopStatus: null }, { stopStatus: { in: ['DECLINED', 'CANCELLED'] } }] },
      data: {
        stopAddress: (body.address ?? '').slice(0, 200) || 'Stop',
        stopLat: body.lat,
        stopLng: body.lng,
        stopStatus: 'REQUESTED',
        stopExtraFare: q.extraFare,
        stopRequestedAt: new Date(),
        stopArrivedAt: null,
        stopDepartedAt: null,
        stopWaitFee: 0,
      },
    });
    if (updated.count === 0) throw new BadRequestException('This ride already has a stop');
    if (trip.driver?.userId) {
      this.gateway.sendToUser(trip.driver.userId, 'trip:stop-requested', { tripId, address: body.address ?? 'Stop', extraFare: q.extraFare });
    }
    return { ...q, status: 'REQUESTED' };
  }

  async cancelRequest(tripId: string, customerId: string) {
    const trip = await this.loadTrip(tripId);
    if (trip.customerId !== customerId) throw new ForbiddenException('This ride does not belong to you');
    if (trip.stopStatus !== 'REQUESTED') throw new BadRequestException('There is no pending stop to cancel');
    await this.prisma.trip.update({ where: { id: tripId }, data: { stopStatus: 'CANCELLED', stopExtraFare: 0 } });
    return { ok: true };
  }

  private async ownDriverTrip(tripId: string, driverId: string) {
    const trip = await this.loadTrip(tripId);
    if (trip.driverId !== driverId) throw new ForbiddenException('This ride is not assigned to you');
    return trip;
  }

  private notifyCustomer(customerId: string, tripId: string, stopStatus: string) {
    this.gateway.sendToUser(customerId, 'trip:stop-updated', { tripId, stopStatus });
  }

  async accept(tripId: string, driverId: string) {
    const trip = await this.ownDriverTrip(tripId, driverId);
    if (trip.stopStatus !== 'REQUESTED') throw new BadRequestException('There is no stop to accept');
    if (!CAN_ADD.includes(trip.status)) throw new BadRequestException('This ride is no longer active');
    const extra = trip.stopExtraFare;
    const { count } = await this.prisma.trip.updateMany({
      where: { id: tripId, stopStatus: 'REQUESTED' },
      data: {
        stopStatus: 'ACCEPTED',
        estimatedFare: { increment: extra },
        ...(trip.customerPayableFare != null ? { customerPayableFare: { increment: extra } } : {}),
      },
    });
    if (count === 0) throw new BadRequestException('This stop was already answered');
    this.notifyCustomer(trip.customerId, tripId, 'ACCEPTED');
    return this.prisma.trip.findUnique({ where: { id: tripId }, include: { customer: true } });
  }

  async decline(tripId: string, driverId: string) {
    const trip = await this.ownDriverTrip(tripId, driverId);
    if (trip.stopStatus !== 'REQUESTED') throw new BadRequestException('There is no stop to decline');
    await this.prisma.trip.update({ where: { id: tripId }, data: { stopStatus: 'DECLINED', stopExtraFare: 0 } });
    this.notifyCustomer(trip.customerId, tripId, 'DECLINED');
    return this.prisma.trip.findUnique({ where: { id: tripId }, include: { customer: true } });
  }

  /** The driver reached the stop: the free minutes start here. */
  async arrive(tripId: string, driverId: string) {
    const trip = await this.ownDriverTrip(tripId, driverId);
    if (trip.status !== 'RIDE_IN_PROGRESS') throw new BadRequestException('Start the trip before arriving at the stop');
    if (trip.stopStatus !== 'ACCEPTED') throw new BadRequestException('There is no accepted stop');
    await this.prisma.trip.update({ where: { id: tripId }, data: { stopStatus: 'ARRIVED', stopArrivedAt: new Date() } });
    this.notifyCustomer(trip.customerId, tripId, 'ARRIVED');
    return this.prisma.trip.findUnique({ where: { id: tripId }, include: { customer: true } });
  }

  /** The rider is back in the vehicle: the stop wait is priced and the trip heads on to the destination. */
  async depart(tripId: string, driverId: string) {
    const trip = await this.ownDriverTrip(tripId, driverId);
    if (trip.stopStatus !== 'ARRIVED') throw new BadRequestException('You have not arrived at the stop');
    const now = new Date();
    const fee = this.fares.calculateStopWaitFee(trip.serviceType, trip.stopArrivedAt, now);
    await this.prisma.trip.update({ where: { id: tripId }, data: { stopStatus: 'DONE', stopDepartedAt: now, stopWaitFee: fee } });
    this.notifyCustomer(trip.customerId, tripId, 'DONE');
    return this.prisma.trip.findUnique({ where: { id: tripId }, include: { customer: true } });
  }

  /**
   * Called when the ride completes. Returns the extra amount to add to the final fare,
   * and the amount to take off the fare if an accepted stop was never reached.
   */
  settleAtCompletion(trip: { serviceType: any; stopStatus: string | null; stopArrivedAt: Date | null; stopWaitFee: number; stopExtraFare: number }) {
    if (trip.stopStatus === 'ARRIVED') {
      return { stopWaitFee: this.fares.calculateStopWaitFee(trip.serviceType, trip.stopArrivedAt, new Date()), refund: 0, newStatus: 'DONE' as const };
    }
    if (trip.stopStatus === 'DONE') return { stopWaitFee: trip.stopWaitFee, refund: 0, newStatus: null };
    if (trip.stopStatus === 'ACCEPTED') return { stopWaitFee: 0, refund: trip.stopExtraFare, newStatus: 'SKIPPED' as const };
    if (trip.stopStatus === 'REQUESTED') return { stopWaitFee: 0, refund: 0, newStatus: 'CANCELLED' as const };
    return { stopWaitFee: 0, refund: 0, newStatus: null };
  }
}
