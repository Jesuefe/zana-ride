// Pure rules for the live trip notification (the card on the rider's lock screen).
import { haversineKm } from '../trips/fare.util';

export type Phase = 'PICKUP' | 'ARRIVED' | 'RIDING';
export const CITY_KMH = 20;
const ROAD_FACTOR = 1.3; // straight line to road distance
const STALE_MS = 3 * 60_000;

export type LiveInput = {
  status: string; // DRIVER_ASSIGNED | DRIVER_EN_ROUTE | DRIVER_ARRIVED | RIDE_IN_PROGRESS
  pickup: { lat: number; lng: number }; destination: { lat: number; lng: number };
  driver: { lat: number | null; lng: number | null; locationAt: Date | null; plate: string; vehicle: string; name: string };
  startKm?: number | null; // distance when we first saw this leg, to draw progress
  now?: Date;
};
export type Live = { phase: Phase; title: string; text: string; progress: number; etaMin: number | null; startKm: number | null; plate: string; vehicle: string; driverName: string };

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
export const etaMinutes = (km: number) => Math.max(0, Math.round(((km * ROAD_FACTOR) / CITY_KMH) * 60));
const minWord = (m: number) => `${m} min`;

export function computeLive(i: LiveInput): Live | null {
  const now = i.now ?? new Date();
  const text = [i.driver.plate, i.driver.vehicle].filter(Boolean).join(' · ');
  const base = { text, plate: i.driver.plate, vehicle: i.driver.vehicle, driverName: i.driver.name };
  const fresh = i.driver.lat != null && i.driver.lng != null && i.driver.locationAt && +now - +i.driver.locationAt <= STALE_MS;

  if (i.status === 'DRIVER_ARRIVED') return { phase: 'ARRIVED', title: `${i.driver.name || 'Your driver'} has arrived`, progress: 100, etaMin: 0, startKm: null, ...base };

  if (i.status === 'DRIVER_ASSIGNED' || i.status === 'DRIVER_EN_ROUTE') {
    if (!fresh) return { phase: 'PICKUP', title: 'Your driver is on the way', progress: 5, etaMin: null, startKm: i.startKm ?? null, ...base };
    const km = haversineKm(i.driver.lat!, i.driver.lng!, i.pickup.lat, i.pickup.lng);
    const start = Math.max(i.startKm ?? 0, km, 0.2);
    const eta = etaMinutes(km);
    return { phase: 'PICKUP', title: eta <= 0 ? 'Your driver is almost there' : `Pickup in ${minWord(eta)}`, progress: Math.round(clamp((1 - km / start) * 100, 3, 97)), etaMin: eta, startKm: start, ...base };
  }

  if (i.status === 'RIDE_IN_PROGRESS') {
    const total = haversineKm(i.pickup.lat, i.pickup.lng, i.destination.lat, i.destination.lng);
    if (!fresh) return { phase: 'RIDING', title: 'On your way', progress: 50, etaMin: null, startKm: total, ...base };
    const left = haversineKm(i.driver.lat!, i.driver.lng!, i.destination.lat, i.destination.lng);
    const eta = etaMinutes(left);
    return { phase: 'RIDING', title: eta <= 0 ? 'Arriving now' : `Arriving in ${minWord(eta)}`, progress: Math.round(clamp((1 - left / Math.max(total, 0.2)) * 100, 3, 97)), etaMin: eta, startKm: total, ...base };
  }
  return null;
}

export type Sent = { phase: Phase; etaMin: number | null; progress: number; at: number };
// Send when the phase changes, the minute changes, or the bar moves enough; never more than once every 15 s.
export function shouldSend(prev: Sent | undefined, next: Live, now = Date.now()): boolean {
  if (!prev) return true;
  if (prev.phase !== next.phase) return true;
  if (now - prev.at < 15_000) return false;
  return prev.etaMin !== next.etaMin || Math.abs(prev.progress - next.progress) >= 5;
}
