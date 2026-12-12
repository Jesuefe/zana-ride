import { Injectable, NotFoundException } from '@nestjs/common';
import { TripStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { haversineKm } from './fare.util';

// The automatic dispatcher starts searching within this radius.
const AUTO_RADIUS_KM = 5;
// A ride is shown as needing attention after waiting this long.
const ATTENTION_AFTER_SECONDS = 90;
const FRESH_LOCATION_MS = 2 * 60 * 1000;
// Rough city speed for a "about N min away" hint.
const CITY_KMH = 20;

const nameOf = (u?: { firstName?: string | null; lastName?: string | null } | null) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Rider';

@Injectable()
export class RideDispatchAdminService {
  constructor(private prisma: PrismaService) {}

  private async onlineRiders() {
    const drivers = await this.prisma.driver.findMany({
      where: { approvalStatus: 'APPROVED', onlineStatus: { in: ['ONLINE', 'BUSY'] } },
      select: {
        id: true, serviceType: true, onlineStatus: true, plate: true, rating: true,
        lastLat: true, lastLng: true, lastLocationAt: true,
        user: { select: { firstName: true, lastName: true, phone: true } },
      },
    });
    return drivers.map((d) => ({
      id: d.id,
      name: nameOf(d.user),
      phone: d.user?.phone ?? null,
      plate: d.plate,
      serviceType: d.serviceType,
      status: d.onlineStatus as string,
      rating: d.rating,
      lat: d.lastLat,
      lng: d.lastLng,
      locationFresh: !!d.lastLocationAt && Date.now() - new Date(d.lastLocationAt).getTime() < FRESH_LOCATION_MS,
    }));
  }

  /** Everything the dispatch screen needs in one poll. */
  async overview() {
    const [riders, waiting] = await Promise.all([
      this.onlineRiders(),
      this.prisma.trip.findMany({
        where: { status: TripStatus.SEARCHING_DRIVER, driverId: null },
        orderBy: { requestedAt: 'asc' },
        take: 100,
        select: {
          id: true, serviceType: true, pickupLat: true, pickupLng: true, pickupAddress: true,
          destinationAddress: true, estimatedFare: true, requestedAt: true, paymentMethod: true,
          customer: { select: { firstName: true, lastName: true, phone: true } },
          offers: { where: { status: 'PENDING', expiresAt: { gte: new Date() } }, select: { id: true } },
        },
      }),
    ]);

    const freeRiders = riders.filter((r) => r.status === 'ONLINE' && r.lat != null && r.lng != null);
    const requests = waiting.map((t) => {
      let nearestKm: number | null = null;
      for (const r of freeRiders) {
        if (r.serviceType !== t.serviceType) continue;
        const km = haversineKm(t.pickupLat, t.pickupLng, r.lat as number, r.lng as number);
        if (nearestKm == null || km < nearestKm) nearestKm = km;
      }
      const waitingSeconds = Math.max(0, Math.round((Date.now() - new Date(t.requestedAt).getTime()) / 1000));
      const noRiderNearby = nearestKm == null || nearestKm > AUTO_RADIUS_KM;
      return {
        id: t.id,
        serviceType: t.serviceType,
        pickupLat: t.pickupLat,
        pickupLng: t.pickupLng,
        pickupAddress: t.pickupAddress,
        destinationAddress: t.destinationAddress,
        fare: t.estimatedFare,
        paymentMethod: t.paymentMethod,
        requestedAt: t.requestedAt,
        waitingSeconds,
        customerName: nameOf(t.customer),
        customerPhone: t.customer?.phone ?? null,
        pendingOffers: t.offers.length,
        nearestRiderKm: nearestKm == null ? null : Math.round(nearestKm * 10) / 10,
        noRiderNearby,
        needsAttention: noRiderNearby || waitingSeconds >= ATTENTION_AFTER_SECONDS,
      };
    });

    return {
      generatedAt: new Date(),
      autoRadiusKm: AUTO_RADIUS_KM,
      kpis: {
        onlineRiders: riders.filter((r) => r.status === 'ONLINE').length,
        busyRiders: riders.filter((r) => r.status === 'BUSY').length,
        waitingRides: requests.length,
        needAttention: requests.filter((r) => r.needsAttention).length,
      },
      riders,
      requests,
    };
  }

  /** Riders closest to a ride's pickup, however far away they are. */
  async candidatesForRide(tripId: string) {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      select: { id: true, serviceType: true, pickupLat: true, pickupLng: true, status: true },
    });
    if (!trip) throw new NotFoundException('Ride not found');

    const riders = await this.onlineRiders();
    return riders
      .filter((r) => r.serviceType === trip.serviceType && r.lat != null && r.lng != null)
      .map((r) => {
        const km = haversineKm(trip.pickupLat, trip.pickupLng, r.lat as number, r.lng as number);
        return {
          ...r,
          distanceKm: Math.round(km * 10) / 10,
          etaMinutes: Math.max(1, Math.round((km / CITY_KMH) * 60)),
          // Only a free, online rider can be given a ride.
          assignable: r.status === 'ONLINE' && trip.status === TripStatus.SEARCHING_DRIVER,
          outsideAutoRadius: km > AUTO_RADIUS_KM,
        };
      })
      .sort((a, b) => {
        if (a.assignable !== b.assignable) return a.assignable ? -1 : 1;
        return a.distanceKm - b.distanceKm;
      })
      .slice(0, 15);
  }
}
