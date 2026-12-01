import { ServiceType } from '@prisma/client';

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

// Estimated drive time is informational only. It is never an input to the
// canonical normal ride fare calculation.
export function estimateDurationMinutes(distanceKm: number) {
  return Math.max(2, Math.round((distanceKm / 28) * 60));
}

// ── Delivery pricing = moto ride pricing ─────────────────────────────────
// Parcels, market runs and shop/food orders all go by moto, so they use the
// live BIKE rate card (FareService pushes admin edits in here). Their
// distances are straight-line, so they are scaled to typical Kigali road
// distance first (hilly, winding roads run ~30% longer than the crow flies).
export const ROAD_FACTOR = 1.3;
let liveMotoRates = { base: 370, perKm: 148, minimum: 500 };

export function setLiveMotoRates(rates: { base: number; perKm: number; minimum: number }) {
  if ([rates.base, rates.perKm, rates.minimum].every(Number.isFinite)) {
    liveMotoRates = { base: rates.base, perKm: rates.perKm, minimum: rates.minimum };
  }
}

/** Moto fare for a delivery leg given its straight-line distance. */
export function motoDeliveryFee(straightKm: number, multiplier = 1, roundTo = 50) {
  const roadKm = Math.max(0, Number.isFinite(straightKm) ? straightKm : 0) * ROAD_FACTOR;
  const r = liveMotoRates;
  const raw = Math.max(r.minimum, r.base + roadKm * r.perKm) * Math.max(1, multiplier);
  return Math.max(r.minimum, Math.round(raw / roundTo) * roundTo);
}

// Kept for backwards-compatible imports in delivery/market code; fare pricing
// itself lives exclusively in Trips/FareService.
export type RouteServiceType = ServiceType;
