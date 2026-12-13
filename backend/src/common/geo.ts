// Geo helpers for merchant discovery. Kept in one file on purpose: swapping the
// bounding-box + haversine approach for earthdistance or PostGIS later only
// touches this module and the single query in DiscoveryService.
export const RADIUS_STEPS_KM = [3, 5, 10] as const;
export const MIN_RESULTS_BEFORE_EXPANDING = 5;

// Rwanda with a small margin. Catches swapped lat/lng and typos for admin-entered points.
const BOUNDS = { latMin: -3.0, latMax: -0.9, lngMin: 28.7, lngMax: 31.0 };

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function boundingBox(lat: number, lng: number, radiusKm: number) {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return { latMin: lat - dLat, latMax: lat + dLat, lngMin: lng - dLng, lngMax: lng + dLng };
}

export function isValidCoordinate(lat: unknown, lng: unknown): lat is number {
  return typeof lat === 'number' && typeof lng === 'number' &&
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
    !(lat === 0 && lng === 0);
}

export function isWithinServiceBounds(lat: number, lng: number): boolean {
  return lat >= BOUNDS.latMin && lat <= BOUNDS.latMax && lng >= BOUNDS.lngMin && lng <= BOUNDS.lngMax;
}

export function formatDistance(km: number): string {
  return km < 1 ? `${Math.max(50, Math.round((km * 1000) / 10) * 10)} m` : `${km.toFixed(1)} km`;
}
