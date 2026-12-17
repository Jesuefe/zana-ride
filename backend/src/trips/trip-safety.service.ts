import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomBytes, randomInt } from 'crypto';
import { TripStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { EmailService } from '../email/email.service';
import { noticeEmail } from '../email/notice-template';

// Pickup PIN and live trip sharing. Both live in Redis, never on the Trip
// row, so they can't leak to the driver through any trip payload or
// socket event that serialises the whole row.

const PIN_TTL = 60 * 60 * 8;
const SHARE_TTL = 60 * 60 * 12;
const ACTIVE: TripStatus[] = [TripStatus.DRIVER_ASSIGNED, TripStatus.DRIVER_EN_ROUTE, TripStatus.DRIVER_ARRIVED, TripStatus.RIDE_IN_PROGRESS];
const APP_URL = (process.env.CUSTOMER_APP_URL || 'https://app.zanaride.rw').replace(/\/$/, '');
const VEHICLE = { BIKE: 'Moto', ECONOMY: 'Car', COMFORT: 'Comfort car' } as Record<string, string>;

@Injectable()
export class TripSafetyService {
  private readonly logger = new Logger(TripSafetyService.name);
  constructor(private prisma: PrismaService, private redis: RedisService, private email: EmailService) {}

  get pinRequired() { return process.env.PICKUP_PIN_REQUIRED !== 'false'; }

  private async ownTrip(tripId: string, userId: string) {
    const trip = await this.prisma.trip.findUnique({ where: { id: tripId }, select: { id: true, customerId: true, status: true } });
    if (!trip) throw new NotFoundException('Trip not found');
    if (trip.customerId !== userId) throw new ForbiddenException();
    return trip;
  }

  async ensurePin(tripId: string) {
    const key = `trip:pin:${tripId}`;
    const existing = await this.redis.get(key);
    if (existing) return existing;
    const pin = String(randomInt(0, 10000)).padStart(4, '0');
    if (await this.redis.setIfAbsent(key, pin, PIN_TTL)) return pin;
    return (await this.redis.get(key)) ?? pin;
  }

  async ensureShareToken(tripId: string) {
    const key = `trip:share:${tripId}`;
    const existing = await this.redis.get(key);
    if (existing) return existing;
    const token = randomBytes(18).toString('base64url');
    if (await this.redis.setIfAbsent(key, token, SHARE_TTL)) {
      await this.redis.set(`share:${token}`, tripId, SHARE_TTL);
      return token;
    }
    return (await this.redis.get(key))!;
  }

  shareUrl(token: string) { return `${APP_URL}/share?t=${token}`; }

  // Customer: PIN + share link for their own active ride.
  async safetyFor(tripId: string, userId: string) {
    const trip = await this.ownTrip(tripId, userId);
    const live = ACTIVE.includes(trip.status) || trip.status === TripStatus.SEARCHING_DRIVER || trip.status === TripStatus.REQUESTED;
    if (!live) return { pin: null, pinRequired: this.pinRequired, shareUrl: null };
    const [pin, token] = await Promise.all([this.ensurePin(tripId), this.ensureShareToken(tripId)]);
    const pinNeeded = this.pinRequired && trip.status !== TripStatus.RIDE_IN_PROGRESS;
    return { pin: pinNeeded ? pin : null, pinRequired: this.pinRequired, shareUrl: this.shareUrl(token) };
  }

  // Driver start: check the PIN the passenger read out.
  async checkPin(tripId: string, pin?: string) {
    if (!this.pinRequired) return;
    // Fail closed. The code is created here if the passenger's app has not asked
    // for it yet, and a Redis error rejects the start instead of skipping it.
    const expected = await this.ensurePin(tripId);
    if (!String(pin ?? '').trim()) throw new BadRequestException('PIN_REQUIRED');
    const attempts = await this.redis.incr(`trip:pin:tries:${tripId}`, PIN_TTL);
    if (attempts > 8) throw new ForbiddenException('PIN_LOCKED');
    if (String(pin ?? '').trim() !== expected) throw new BadRequestException('WRONG_PIN');
  }

  // Public, no auth: what someone with the link may see.
  async publicView(token: string) {
    const tripId = token && /^[A-Za-z0-9_-]{16,40}$/.test(token) ? await this.redis.get(`share:${token}`) : null;
    if (!tripId) throw new NotFoundException('LINK_EXPIRED');
    const t = await this.prisma.trip.findUnique({
      where: { id: tripId },
      select: {
        status: true, serviceType: true, pickupAddress: true, pickupLat: true, pickupLng: true,
        destinationAddress: true, destinationLat: true, destinationLng: true,
        requestedAt: true, acceptedAt: true, startedAt: true, completedAt: true,
        customer: { select: { firstName: true } },
        driver: { select: { vehicle: true, plate: true, rating: true, lastLat: true, lastLng: true, lastLocationAt: true, user: { select: { firstName: true } } } },
      },
    });
    if (!t) throw new NotFoundException('LINK_EXPIRED');
    const finished = !ACTIVE.includes(t.status);
    if (finished && t.completedAt && Date.now() - t.completedAt.getTime() > 30 * 60_000) throw new NotFoundException('LINK_EXPIRED');
    return {
      status: t.status,
      finished,
      passenger: t.customer?.firstName ?? 'Passenger',
      service: VEHICLE[t.serviceType] ?? t.serviceType,
      pickup: { address: t.pickupAddress, lat: t.pickupLat, lng: t.pickupLng },
      destination: { address: t.destinationAddress, lat: t.destinationLat, lng: t.destinationLng },
      startedAt: t.startedAt, completedAt: t.completedAt,
      driver: t.driver ? {
        firstName: t.driver.user?.firstName ?? 'Driver', vehicle: t.driver.vehicle, plate: t.driver.plate,
        rating: t.driver.rating || null,
        location: !finished && t.driver.lastLat != null ? { lat: t.driver.lastLat, lng: t.driver.lastLng, at: t.driver.lastLocationAt } : null,
      } : null,
    };
  }

  // Customer emails the live link to someone (default: their emergency contact).
  async emailShare(tripId: string, userId: string, to?: string) {
    await this.ownTrip(tripId, userId);
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, emergencyContactEmail: true } });
    const target = String(to ?? user?.emergencyContactEmail ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(target)) throw new BadRequestException('VALID_EMAIL_REQUIRED');
    const n = await this.redis.incr(`trip:share:mails:${tripId}`, SHARE_TTL).catch(() => 0);
    if (n > 5) throw new BadRequestException('TOO_MANY_SHARES');
    const token = await this.ensureShareToken(tripId);
    const ok = await this.sendShareEmail(target, user?.firstName ?? 'Your contact', this.shareUrl(token), false);
    if (!ok) throw new BadRequestException('EMAIL_NOT_SENT');
    return { sent: true, to: target };
  }

  async sendShareEmail(to: string, name: string, url: string, sos: boolean) {
    const html = noticeEmail({
      preheader: sos ? `${name} pressed the SOS button during a Zana trip.` : `Follow ${name}'s Zana trip live.`,
      kicker: sos ? 'Emergency alert' : 'Live trip',
      tone: sos ? 'danger' : 'normal',
      title: sos ? `${name} needs help` : `${name} shared their trip with you`,
      paragraphs: sos
        ? [`${name} pressed the SOS button during a Zana trip. Our safety team has been alerted.`, 'Open the link to see where the vehicle is right now, then call them. If you cannot reach them, call 112.']
        : [`${name} is on a Zana trip and wants you to be able to follow it.`, 'The link shows the driver, the vehicle and where it is right now. It stops working 30 minutes after the trip ends.'],
      button: { label: 'See the trip live', url },
      note: 'You received this because the passenger chose you as a contact in the Zana app.',
    });
    return this.email.send(to, sos ? `SOS: ${name} needs help` : `${name} shared a Zana trip with you`, html);
  }
}
