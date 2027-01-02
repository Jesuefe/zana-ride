// Pure checks on one trip, so the assistant can tell a customer what actually went wrong.
export type TripLike = {
  status: string; pickupLat: number; pickupLng: number; destinationLat: number; destinationLng: number;
  distanceKm: number | null; estimatedFare: number; finalFare: number | null; promoDiscount: number; surgeMultiplier: number;
  paymentMethod: string; momoRef: string | null; cancelReason: string | null;
  requestedAt: Date; acceptedAt: Date | null; arrivedAt: Date | null; startedAt: Date | null; completedAt: Date | null;
  hasDriver: boolean;
};

export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371; const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(bLat - aLat); const dLng = r(bLng - aLng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
/** Rough box around Rwanda; anything outside (or 0,0) is a bad coordinate for a Kigali trip. */
export const inRwanda = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && lat >= -3 && lat <= -1 && lng >= 28.5 && lng <= 31;
const mins = (a: Date | null, b: Date | null) => (a && b ? Math.round((b.getTime() - a.getTime()) / 60000) : null);
const TERMINAL = ['RIDE_COMPLETED', 'CUSTOMER_CANCELLED', 'DRIVER_CANCELLED', 'NO_DRIVER_FOUND'];

export function diagnoseTrip(t: TripLike, driver: { lat: number | null; lng: number | null } | null, now = new Date()) {
  const findings: string[] = [];
  const timeline = {
    minutesToFindDriver: mins(t.requestedAt, t.acceptedAt),
    minutesDriverTravelled: mins(t.acceptedAt, t.arrivedAt),
    minutesCustomerWaitedAtPickup: mins(t.arrivedAt, t.startedAt),
    minutesOnTrip: mins(t.startedAt, t.completedAt),
  };
  if (!inRwanda(t.pickupLat, t.pickupLng)) findings.push('The pickup coordinates look wrong (outside Rwanda or 0,0).');
  if (!inRwanda(t.destinationLat, t.destinationLng)) findings.push('The destination coordinates look wrong (outside Rwanda or 0,0).');
  const straight = inRwanda(t.pickupLat, t.pickupLng) && inRwanda(t.destinationLat, t.destinationLng) ? haversineKm(t.pickupLat, t.pickupLng, t.destinationLat, t.destinationLng) : null;
  if (straight != null && t.distanceKm != null && t.distanceKm > 0 && (straight > t.distanceKm * 1.5 || t.distanceKm > straight * 4 + 2)) findings.push(`Recorded distance (${t.distanceKm.toFixed(1)} km) does not match the straight-line distance between pickup and destination (${straight.toFixed(1)} km).`);
  if (timeline.minutesToFindDriver != null && timeline.minutesToFindDriver > 10) findings.push(`Finding a driver took ${timeline.minutesToFindDriver} minutes.`);
  if (timeline.minutesDriverTravelled != null && timeline.minutesDriverTravelled > 20) findings.push(`The driver took ${timeline.minutesDriverTravelled} minutes to reach the pickup.`);
  if (timeline.minutesCustomerWaitedAtPickup != null && timeline.minutesCustomerWaitedAtPickup > 10) findings.push(`The driver waited ${timeline.minutesCustomerWaitedAtPickup} minutes at the pickup before the ride started.`);
  if (!TERMINAL.includes(t.status)) {
    const age = mins(t.requestedAt, now) ?? 0;
    if (['REQUESTED', 'SEARCHING_DRIVER'].includes(t.status) && age > 10) findings.push(`The trip has been searching for a driver for ${age} minutes with no match.`);
    if (t.status === 'RIDE_IN_PROGRESS' && (mins(t.startedAt, now) ?? 0) > 180) findings.push('The trip has been "in progress" for over 3 hours and was never completed.');
    if (driver && driver.lat != null && driver.lng != null) {
      const toPickup = haversineKm(driver.lat, driver.lng, t.pickupLat, t.pickupLng);
      const toDest = haversineKm(driver.lat, driver.lng, t.destinationLat, t.destinationLng);
      const target = ['REQUESTED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE'].includes(t.status) ? toPickup : toDest;
      findings.push(`Driver's latest known position is ${toPickup.toFixed(1)} km from the pickup and ${toDest.toFixed(1)} km from the destination (roughly ${etaMinutes(target)} minutes away at city speed).`);
    } else if (t.hasDriver) findings.push('The driver has no recent location on record.');
  }
  if (t.status === 'RIDE_COMPLETED' && t.finalFare != null && t.estimatedFare > 0) {
    const diff = (t.finalFare - t.estimatedFare) / t.estimatedFare;
    if (Math.abs(diff) > 0.3) findings.push(`Final fare (${t.finalFare} RWF) differs from the estimate (${t.estimatedFare} RWF) by ${Math.round(diff * 100)}%.`);
  }
  if (t.surgeMultiplier > 1) findings.push(`Surge pricing x${t.surgeMultiplier} applied.`);
  if (t.promoDiscount > 0) findings.push(`A promo discount of ${t.promoDiscount} RWF was applied.`);
  if (t.status === 'RIDE_COMPLETED' && !['CASH', 'WALLET'].includes(t.paymentMethod) && !t.momoRef) findings.push('The ride was completed with a non-cash payment method but no payment reference is recorded.');
  if (t.cancelReason) findings.push(`Cancel reason on file: ${t.cancelReason}.`);
  return { timeline, straightLineKm: straight == null ? null : Math.round(straight * 10) / 10, findings };
}

/** Rough minutes at Kigali city speed (about 20 km/h). Only a guide, never a promise. */
export const etaMinutes = (km: number) => Math.max(1, Math.round((km / 20) * 60));

export type DeliveryLike = {
  status: string; pickupLat: number; pickupLng: number; dropoffLat: number; dropoffLng: number;
  createdAt: Date; assignedAt: Date | null; pickedUpAt: Date | null; deliveredAt: Date | null; hasDriver: boolean;
};
export function diagnoseDelivery(d: DeliveryLike, driver: { lat: number | null; lng: number | null } | null, now = new Date()) {
  const findings: string[] = [];
  const age = mins(d.createdAt, now) ?? 0;
  if (d.status === 'REQUESTED') {
    if (age >= 10) findings.push(`No courier has accepted this delivery after ${age} minutes.`);
  } else if (d.status === 'COURIER_ASSIGNED') {
    const since = mins(d.assignedAt, now) ?? 0;
    if (since >= 20) findings.push(`A courier was assigned ${since} minutes ago but has not picked the package up yet.`);
    if (driver && driver.lat != null && driver.lng != null) { const km = haversineKm(driver.lat, driver.lng, d.pickupLat, d.pickupLng); findings.push(`Courier is ${km.toFixed(1)} km from the pickup (roughly ${etaMinutes(km)} minutes away).`); }
    else if (d.hasDriver) findings.push('The courier has no recent location on record.');
  } else if (d.status === 'PICKED_UP') {
    const since = mins(d.pickedUpAt, now) ?? 0;
    if (since >= 45) findings.push(`The package was picked up ${since} minutes ago and is not delivered yet.`);
    if (driver && driver.lat != null && driver.lng != null) { const km = haversineKm(driver.lat, driver.lng, d.dropoffLat, d.dropoffLng); findings.push(`Courier is ${km.toFixed(1)} km from the drop-off (roughly ${etaMinutes(km)} minutes away).`); }
    else if (d.hasDriver) findings.push('The courier has no recent location on record.');
  }
  return { minutesSinceRequested: age, findings };
}
