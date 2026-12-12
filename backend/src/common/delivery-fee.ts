// Delivery, market-delivery and package prices all follow the BIKE ride fare card,
// so a delivery over a distance costs the same as a moto ride over that distance
// (package deliveries add a weight multiplier on top). The rates come from the
// FareConfig BIKE row that admins edit, cached for a minute so quoting stays synchronous.
type Rates = { base: number; perKm: number; bookingFee: number; minimum: number };

const DEFAULT_BIKE: Rates = { base: 350, perKm: 150, bookingFee: 0, minimum: 1000 };

let rates: Rates = { ...DEFAULT_BIKE };
let loadedAt = 0;
let source: { fareConfig: { findUnique: (a: any) => Promise<any> } } | null = null;
let inflight = false;

export function registerDeliveryRatesSource(prisma: any) {
  source = prisma;
}

function refreshIfStale() {
  if (!source || inflight || Date.now() - loadedAt < 60_000) return;
  inflight = true;
  source.fareConfig
    .findUnique({ where: { serviceType: 'BIKE' } })
    .then((c) => {
      if (c) rates = { base: c.base, perKm: c.perKm, bookingFee: c.bookingFee, minimum: c.minimum };
      loadedAt = Date.now();
    })
    .catch(() => { loadedAt = Date.now(); })
    .finally(() => { inflight = false; });
}

/** Bike-fare price for a distance, in whole RWF. */
export function bikeFareForDistance(distKm: number): number {
  refreshIfStale();
  const km = Number.isFinite(distKm) ? Math.max(0, distKm) : 0;
  return Math.round(Math.max(rates.minimum, rates.base + km * rates.perKm + rates.bookingFee));
}
