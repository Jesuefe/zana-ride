/** Zana Road Intelligence: report kinds, expiry and verification rules. Pure logic, no I/O. */

export type Group = 'TRAFFIC' | 'INCIDENT' | 'CONDITION' | 'ACCESS';

/** Everything a driver can report, with how long it stays on the map (minutes) unless confirmed again. */
export const KINDS: Record<string, { group: Group; ttlMin: number }> = {
  JAM: { group: 'TRAFFIC', ttlMin: 45 },
  SLOW: { group: 'TRAFFIC', ttlMin: 30 },
  HEAVY: { group: 'TRAFFIC', ttlMin: 45 },
  ACCIDENT: { group: 'INCIDENT', ttlMin: 60 },
  BREAKDOWN: { group: 'INCIDENT', ttlMin: 45 },
  OBSTRUCTION: { group: 'INCIDENT', ttlMin: 90 },
  FLOODING: { group: 'INCIDENT', ttlMin: 6 * 60 },
  FALLEN_OBJECTS: { group: 'INCIDENT', ttlMin: 90 },
  POTHOLE: { group: 'CONDITION', ttlMin: 14 * 24 * 60 },
  DAMAGED_SURFACE: { group: 'CONDITION', ttlMin: 14 * 24 * 60 },
  DANGEROUS_SECTION: { group: 'CONDITION', ttlMin: 7 * 24 * 60 },
  POOR_VISIBILITY: { group: 'CONDITION', ttlMin: 60 },
  CLOSURE: { group: 'ACCESS', ttlMin: 12 * 60 },
  DIVERSION: { group: 'ACCESS', ttlMin: 12 * 60 },
  CONSTRUCTION: { group: 'ACCESS', ttlMin: 7 * 24 * 60 },
  RESTRICTED_ACCESS: { group: 'ACCESS', ttlMin: 12 * 60 },
};
// "Traffic cleared" is not a report of its own: it tells nearby traffic reports they are gone.
export const CLEARED = 'CLEARED';
export const TRAFFIC_KINDS = ['JAM', 'SLOW', 'HEAVY'];

export const DUPLICATE_M = 60; // same kind this close is the same event
export const MAX_REPORTS_PER_HOUR = 10;
export const MAX_DRIFT_M = 300; // a report must be made close to where the driver actually is
export const CLEAR_RADIUS_M = 300;

export type Verification = 'UNVERIFIED' | 'CONFIRMED';

/** Result of the votes on a report: confirmations from other drivers, "gone" votes and "wrong" flags. */
export function assess(confirms: number, gone: number, wrong: number): { verification: Verification; confidence: number; hide: boolean } {
  const hide = (gone >= 2 && gone > confirms) || wrong >= 3;
  const verification: Verification = confirms >= 2 && gone < confirms && wrong < 2 ? 'CONFIRMED' : 'UNVERIFIED';
  const confidence = Math.max(0, Math.min(1, (1 + confirms - 1.5 * gone - 2 * wrong) / 4));
  return { verification, confidence, hide };
}

/** New expiry after a confirmation: never shorter than half the normal lifetime from now. */
export function extendedExpiry(kind: string, current: Date, now = Date.now()): Date {
  const ttl = KINDS[kind]?.ttlMin ?? 30;
  return new Date(Math.max(current.getTime(), now + (ttl * 60_000) / 2));
}

export function expiryFor(kind: string, now = Date.now()): Date {
  return new Date(now + (KINDS[kind]?.ttlMin ?? 30) * 60_000);
}

export function distanceM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export const inRwanda = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && lat > -3 && lat < -0.5 && lng > 28.5 && lng < 31;
