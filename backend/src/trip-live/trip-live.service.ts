import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { Live, Sent, computeLive, shouldSend } from './trip-live.rules';

const ACTIVE = ['DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'] as const;

// Keeps a live card on the rider's phone: "Pickup in 2 min", plate and car, a bar that moves.
// It watches active rides every few seconds and pushes only when something changed, so no other
// code has to know about it.
@Injectable()
export class TripLiveService {
  private log = new Logger('TripLive');
  private running = false;
  private sent = new Map<string, Sent & { customerId: string; startKm: number | null }>();

  constructor(private prisma: PrismaService, private push: PushService) {}

  @Interval(10_000)
  async tick() {
    if (this.running || !this.push.isConfigured) return;
    this.running = true;
    try { await this.run(); } catch (e) { this.log.warn(`tick: ${(e as Error).message}`); } finally { this.running = false; }
  }

  async run() {
    const trips = await this.prisma.trip.findMany({
      where: { status: { in: ACTIVE as any } },
      select: { id: true, status: true, customerId: true, pickupLat: true, pickupLng: true, destinationLat: true, destinationLng: true, driver: { select: { lastLat: true, lastLng: true, lastLocationAt: true, plate: true, vehicle: true, user: { select: { firstName: true } } } } },
    });
    const seen = new Set<string>();
    for (const t of trips) {
      seen.add(t.id);
      if (!t.driver) continue;
      const prev = this.sent.get(t.id);
      const live = computeLive({
        status: t.status, pickup: { lat: t.pickupLat, lng: t.pickupLng }, destination: { lat: t.destinationLat, lng: t.destinationLng },
        driver: { lat: t.driver.lastLat, lng: t.driver.lastLng, locationAt: t.driver.lastLocationAt, plate: t.driver.plate, vehicle: t.driver.vehicle, name: t.driver.user?.firstName ?? '' },
        startKm: prev && prev.phase === (t.status === 'RIDE_IN_PROGRESS' ? 'RIDING' : 'PICKUP') ? prev.startKm : null,
      });
      if (!live || !shouldSend(prev, live)) continue;
      const out = await this.push.sendDataToUser(t.customerId, this.payload(t.id, live), { high: !prev || prev.phase !== live.phase, ttlSeconds: 120 });
      // Remember it even when nobody could be reached, so a phone without the app is not retried every 10 seconds.
      this.sent.set(t.id, { phase: live.phase, etaMin: live.etaMin, progress: live.progress, at: Date.now(), customerId: t.customerId, startKm: live.startKm });
      void out;
    }
    // Rides that ended or were cancelled: take the card down.
    for (const [id, s] of [...this.sent]) {
      if (seen.has(id)) continue;
      this.sent.delete(id);
      await this.push.sendDataToUser(s.customerId, { type: 'trip_live_end', tripId: id }, { high: true, ttlSeconds: 300 });
    }
  }

  private payload(tripId: string, l: Live): Record<string, string> {
    return { type: 'trip_live', tripId, phase: l.phase, title: l.title, text: l.text, progress: String(l.progress), eta: l.etaMin == null ? '' : String(l.etaMin), plate: l.plate, vehicle: l.vehicle, driverName: l.driverName };
  }
}
