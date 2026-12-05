import { Injectable, OnModuleInit } from '@nestjs/common';
import { ServiceType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { setLiveMotoRates } from './fare.util';

export type FareRates = {
  base: number;
  perKm: number;
  bookingFee: number;
  minimum: number;
  commissionRate: number;
  freeWaitingMinutes: number;
  waitingPerMinute: number;
};

// Kigali market rate card (Dec 2026), reverse-engineered from live
// competitor quotes: distance only, no per-minute charge.
//   Moto: 370 + 148/km   (8.1 km = 1,569 | 15.6 km = 2,679)
//   Cab:  720 + 1,080/km (13 km = 14,760 | 16 km = 18,000), +3,000 airport
// Comfort stays 1.5x Economy. Admin edits in FareConfig still win.
const DEFAULT_RATES: Record<ServiceType, FareRates> = {
  BIKE: { base: 370, perKm: 148, bookingFee: 0, minimum: 500, commissionRate: 15, freeWaitingMinutes: 10, waitingPerMinute: 100 },
  ECONOMY: { base: 720, perKm: 1080, bookingFee: 0, minimum: 3000, commissionRate: 15, freeWaitingMinutes: 10, waitingPerMinute: 100 },
  COMFORT: { base: 1080, perKm: 1620, bookingFee: 0, minimum: 4500, commissionRate: 15, freeWaitingMinutes: 10, waitingPerMinute: 100 },
};

// Flat fee for car trips that start or end at Kigali International Airport.
// Not multiplied by surge. Motos are not charged it.
export const AIRPORT_FEE: Record<ServiceType, number> = { BIKE: 0, ECONOMY: 3000, COMFORT: 3000 };
const KGL_AIRPORT = { lat: -1.9686, lng: 30.1395 };
const AIRPORT_RADIUS_KM = 1.5;

export function isNearAirport(lat: number, lng: number) {
  const R = 6371;
  const dLat = ((lat - KGL_AIRPORT.lat) * Math.PI) / 180;
  const dLng = ((lng - KGL_AIRPORT.lng) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat * Math.PI) / 180) * Math.cos((KGL_AIRPORT.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a)) <= AIRPORT_RADIUS_KM;
}

// Earlier built-in rate cards. A FareConfig row still holding one of these
// exactly was never customised by an admin, so it is upgraded on boot.
const PREVIOUS_DEFAULTS: Record<ServiceType, Array<Pick<FareRates, 'base' | 'perKm' | 'bookingFee' | 'minimum'>>> = {
  BIKE: [{ base: 342, perKm: 132, bookingFee: 0, minimum: 500 }],
  ECONOMY: [{ base: -3737, perKm: 1447, bookingFee: 0, minimum: 4000 }],
  COMFORT: [{ base: -5605, perKm: 2171, bookingFee: 0, minimum: 6000 }],
};

// These were the previous FareConfig seed values. They did not drive the
// live calibrated fare engine, so a first production boot after this change
// upgrades only untouched legacy rows. A genuinely customized admin rate is
// left alone.
const LEGACY_RATES: Record<ServiceType, Omit<FareRates, 'commissionRate' | 'freeWaitingMinutes' | 'waitingPerMinute'>> = {
  BIKE: { base: 500, perKm: 250, bookingFee: 100, minimum: 1000 },
  ECONOMY: { base: 1000, perKm: 400, bookingFee: 200, minimum: 1500 },
  COMFORT: { base: 1500, perKm: 600, bookingFee: 300, minimum: 2500 },
};

@Injectable()
export class FareService implements OnModuleInit {
  private cache: Record<string, FareRates> = { ...DEFAULT_RATES };

  constructor(private prisma: PrismaService) {}

  async onModuleInit() {
    await this.ensureSeeded();
    await this.refreshCache();
  }

  private async ensureSeeded() {
    for (const [serviceType, rates] of Object.entries(DEFAULT_RATES)) {
      const type = serviceType as ServiceType;
      const existing = await this.prisma.fareConfig.findUnique({ where: { serviceType: type } });

      if (!existing) {
        // Prisma still requires the legacy column, but it is permanently
        // disconnected from pricing. New rows keep it at zero.
        await this.prisma.fareConfig.create({ data: { serviceType: type, ...rates, perMin: 0 } });
        continue;
      }

      const same = (r: Pick<FareRates, 'base' | 'perKm' | 'bookingFee' | 'minimum'>) =>
        existing.base === r.base &&
        existing.perKm === r.perKm &&
        existing.bookingFee === r.bookingFee &&
        existing.minimum === r.minimum;
      const untouchedLegacy = same(LEGACY_RATES[type]) || PREVIOUS_DEFAULTS[type].some(same);

      if (untouchedLegacy) {
        await this.prisma.fareConfig.update({
          where: { serviceType: type },
          data: { ...rates, perMin: 0 },
        });
      } else {
        // Keep an existing operator-configured card intact, but fill the new
        // operational controls when Prisma added them with their defaults.
        await this.prisma.fareConfig.update({
          where: { serviceType: type },
          data: {
            commissionRate: existing.commissionRate ?? rates.commissionRate,
            freeWaitingMinutes: existing.freeWaitingMinutes ?? rates.freeWaitingMinutes,
            waitingPerMinute: existing.waitingPerMinute ?? rates.waitingPerMinute,
          },
        });
      }
    }
  }

  async refreshCache() {
    const configs = await this.prisma.fareConfig.findMany();
    for (const c of configs) {
      this.cache[c.serviceType] = {
        base: c.base,
        perKm: c.perKm,
        bookingFee: c.bookingFee,
        minimum: c.minimum,
        commissionRate: c.commissionRate,
        freeWaitingMinutes: c.freeWaitingMinutes,
        waitingPerMinute: c.waitingPerMinute,
      };
    }
    // Deliveries, market runs and shop orders price off the moto card.
    setLiveMotoRates(this.cache.BIKE ?? DEFAULT_RATES.BIKE);
  }

  getRates(serviceType: ServiceType): FareRates {
    return this.cache[serviceType] ?? DEFAULT_RATES[serviceType];
  }

  // Surge (rush hour, night, rain, events, live demand) is decided by
  // SurgeService and passed in; this keeps the rate card itself pure.
  estimateFare(serviceType: ServiceType, distanceKm: number, _durationMin: number, surgeMultiplier = 1) {
    const rates = this.getRates(serviceType);
    const safeDistanceKm = Math.max(0, Number.isFinite(distanceKm) ? distanceKm : 0);

    // NORMAL RIDE FARE: duration is informational only.
    // Never use the legacy perMin field here. Waiting is calculated separately
    // from the actual DRIVER_ARRIVED timestamp via calculateWaitingFee().
    const normalFare = Math.max(
      rates.minimum,
      rates.base +
        safeDistanceKm * rates.perKm +
        rates.bookingFee,
    );

    const multiplier = Number.isFinite(surgeMultiplier) && surgeMultiplier > 1 ? surgeMultiplier : 1;
    return Math.round(normalFare * multiplier);
  }

  /**
   * Canonical customer-waiting fee. Waiting starts only at actual ARRIVED,
   * never at request/assignment/en-route/estimated-arrival time.
   */
  calculateWaitingFee(
    serviceType: ServiceType,
    arrivedAt: Date | null | undefined,
    endedAt: Date | null | undefined = new Date(),
  ) {
    if (!arrivedAt) return 0;
    const startMs = new Date(arrivedAt).getTime();
    const endMs = new Date(endedAt ?? new Date()).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;

    const rates = this.getRates(serviceType);
    const elapsedMinutes = Math.max(0, Math.ceil((endMs - startMs) / 60000));
    const chargeableMinutes = Math.max(0, elapsedMinutes - rates.freeWaitingMinutes);
    return Math.round(chargeableMinutes * rates.waitingPerMinute);
  }

  /** Flat airport fee for this trip (0 if neither end is at the airport). */
  airportFee(serviceType: ServiceType, pickup: { lat: number; lng: number }, destination: { lat: number; lng: number }) {
    const fee = AIRPORT_FEE[serviceType] ?? 0;
    if (!fee) return 0;
    return isNearAirport(pickup.lat, pickup.lng) || isNearAirport(destination.lat, destination.lng) ? fee : 0;
  }

  async findAll() {
    return this.prisma.fareConfig.findMany({ orderBy: { serviceType: 'asc' } });
  }

  async update(serviceType: ServiceType, rates: Partial<FareRates>) {
    const allowed: Partial<FareRates> = {};
    for (const key of ['base','perKm','bookingFee','minimum','commissionRate','freeWaitingMinutes','waitingPerMinute'] as const) {
      if (rates[key] !== undefined) allowed[key] = rates[key];
    }
    // perMin is intentionally not writable through the operational fare API:
    // it is a deprecated legacy duration field and must never become a live
    // normal-ride pricing input again.

    const updated = await this.prisma.fareConfig.update({
      where: { serviceType },
      data: allowed,
    });
    await this.refreshCache();
    return updated;
  }
}
