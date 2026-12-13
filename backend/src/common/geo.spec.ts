import { boundingBox, formatDistance, haversineKm, isValidCoordinate, isWithinServiceBounds } from './geo';

describe('geo', () => {
  it('computes real distances (Kigali Convention Centre to Kigali airport ~ 7 km)', () => {
    const km = haversineKm(-1.9537, 30.0927, -1.9686, 30.1395);
    expect(km).toBeGreaterThan(4.5);
    expect(km).toBeLessThan(6.5);
  });
  it('is zero for identical points and symmetric', () => {
    expect(haversineKm(-1.95, 30.06, -1.95, 30.06)).toBe(0);
    expect(haversineKm(-1.95, 30.06, -1.99, 30.12)).toBeCloseTo(haversineKm(-1.99, 30.12, -1.95, 30.06), 9);
  });
  it('bounding box always contains every point within the radius', () => {
    const c = { lat: -1.95, lng: 30.06 };
    const box = boundingBox(c.lat, c.lng, 5);
    for (const [dLat, dLng] of [[0.04, 0], [0, 0.045], [-0.03, 0.03]]) {
      const p = { lat: c.lat + dLat, lng: c.lng + dLng };
      if (haversineKm(c.lat, c.lng, p.lat, p.lng) <= 5) {
        expect(p.lat).toBeGreaterThanOrEqual(box.latMin); expect(p.lat).toBeLessThanOrEqual(box.latMax);
        expect(p.lng).toBeGreaterThanOrEqual(box.lngMin); expect(p.lng).toBeLessThanOrEqual(box.lngMax);
      }
    }
  });
  it('validates coordinates and rejects 0,0, NaN, strings and out-of-range', () => {
    expect(isValidCoordinate(-1.95, 30.06)).toBe(true);
    expect(isValidCoordinate(0, 0)).toBe(false);
    expect(isValidCoordinate(NaN, 30)).toBe(false);
    expect(isValidCoordinate('1' as any, 30)).toBe(false);
    expect(isValidCoordinate(91, 30)).toBe(false);
  });
  it('flags swapped lat/lng as outside the service area', () => {
    expect(isWithinServiceBounds(-1.95, 30.06)).toBe(true);
    expect(isWithinServiceBounds(30.06, -1.95)).toBe(false);
  });
  it('formats distances', () => {
    expect(formatDistance(0.42)).toBe('420 m');
    expect(formatDistance(2.345)).toBe('2.3 km');
  });
});
