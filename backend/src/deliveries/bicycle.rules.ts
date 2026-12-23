// Who may carry what. Pure functions so the rules can be tested without a database.

/** Bicycles carry small things only. */
export const BICYCLE_WEIGHTS = ['UNDER_1KG', 'KG_1_TO_5'];

export type CourierClass = 'BICYCLE' | 'MOTO' | 'CAR';

export function courierClass(d: { serviceType?: string | null; isBicycle?: boolean | null }): CourierClass {
  if (d.isBicycle) return 'BICYCLE';
  return d.serviceType === 'BIKE' ? 'MOTO' : 'CAR';
}

type Job = { vehicleType?: string | null; orderId?: string | null; merchantId?: string | null; distanceKm?: number | null; weight?: string | null };

/** Food (a market or restaurant order) is the job a bicycle may take even when it was priced as a motorbike run. */
function isFoodJob(j: Job) {
  return !!(j.orderId || j.merchantId);
}

/** Can a bicycle courier carry this job? Small, short, and either booked as a bicycle or a food run. */
export function bicycleCanTake(j: Job, maxKm: number): boolean {
  if (!BICYCLE_WEIGHTS.includes(String(j.weight))) return false;
  if (!(Number(j.distanceKm) <= maxKm)) return false;
  if (j.vehicleType === 'BICYCLE') return true;
  return (j.vehicleType ?? 'MOTO') === 'MOTO' && isFoodJob(j);
}

export function courierMayTake(c: { serviceType?: string | null; isBicycle?: boolean | null }, j: Job, maxKm: number): boolean {
  const cls = courierClass(c);
  if (cls === 'BICYCLE') return bicycleCanTake(j, maxKm);
  if (cls === 'MOTO') return (j.vehicleType ?? 'MOTO') === 'MOTO';
  return j.vehicleType === 'CAR';
}
