import { kigaliSlot, speedBetween, trafficCell } from './traffic.service';

describe('traffic helpers', () => {
  it('buckets nearby points into the same ~110 m cell', () => {
    expect(trafficCell(-1.95361, 30.06021)).toBe(trafficCell(-1.95399, 30.06039));
    expect(trafficCell(-1.9536, 30.0605)).not.toBe(trafficCell(-1.9556, 30.0605));
  });
  it('computes Kigali weekday and hour (UTC+2)', () => {
    // 2026-12-17 22:30 UTC is Friday 00:30 in Kigali
    expect(kigaliSlot(Date.UTC(2026, 11, 17, 22, 30))).toEqual({ dow: 5, hour: 0 });
  });
  it('derives speed from two pings and rejects unusable pairs', () => {
    const a = { lat: -1.95, lng: 30.06, at: 0 };
    const b = { lat: -1.95, lng: 30.0609, at: 10000 }; // ~100 m in 10 s = ~36 km/h
    const kmh = speedBetween(a, b)!;
    expect(kmh).toBeGreaterThan(33); expect(kmh).toBeLessThan(39);
    expect(speedBetween(a, { ...b, at: 500 })).toBeNull();      // too close in time
    expect(speedBetween(a, { ...b, at: 120000 })).toBeNull();   // too far apart in time
    expect(speedBetween(a, { lat: -1.95, lng: 30.5, at: 5000 })).toBeNull(); // teleport
  });
});
