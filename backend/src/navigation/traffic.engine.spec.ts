import { addObs, colorForRatio, decodePolyline6, Seg, stateOf, trafficDelay } from './traffic.engine';

const mk = (): Seg => ({ id: '1', wayId: '9', name: 'KK 21 St', freeKmh: 40, geom: [[30.06, -1.95], [30.061, -1.95]], obs: [] });
const NOW = 1_000_000_000;

describe('traffic engine', () => {
  it('maps speed ratio to colours', () => {
    expect(colorForRatio(0.9)).toBe('green');
    expect(colorForRatio(0.6)).toBe('yellow');
    expect(colorForRatio(0.4)).toBe('orange');
    expect(colorForRatio(0.1)).toBe('red');
  });
  it('rejects impossible speeds and counts a driver once per 30 s', () => {
    const s = mk();
    expect(addObs(s, { who: 'a', kmh: 200, at: NOW })).toBe(false);
    expect(addObs(s, { who: 'a', kmh: 1, at: NOW })).toBe(false);
    expect(addObs(s, { who: 'a', kmh: 10, at: NOW })).toBe(true);
    expect(addObs(s, { who: 'a', kmh: 10, at: NOW + 5000 })).toBe(false);
    expect(addObs(s, { who: 'a', kmh: 10, at: NOW + 40000 })).toBe(true);
  });
  it('never shows one slow driver as a confirmed jam', () => {
    const s = mk();
    for (let i = 0; i < 5; i++) addObs(s, { who: 'a', kmh: 6, at: NOW - i * 60000 });
    expect(stateOf(s, NOW).color).toBe('grey');
  });
  it('shows red when several drivers crawl, and expires stale data', () => {
    const s = mk();
    addObs(s, { who: 'a', kmh: 5, at: NOW - 60000 });
    addObs(s, { who: 'b', kmh: 6, at: NOW - 50000 });
    addObs(s, { who: 'c', kmh: 4, at: NOW - 40000 });
    const st = stateOf(s, NOW);
    expect(st.color).toBe('red');
    expect(st.drivers).toBe(3);
    expect(stateOf(s, NOW + 11 * 60000).color).toBe('grey');
  });
  it('adds delay only for confirmed slow segments on the route', () => {
    const s = mk();
    const route: [number, number][] = [[30.06, -1.95], [30.0605, -1.95], [30.061, -1.95]]; // ~110 m along the segment
    expect(trafficDelay(route, 600, [s], NOW)).toBe(0); // no data
    addObs(s, { who: 'a', kmh: 5, at: NOW - 60000 });
    addObs(s, { who: 'b', kmh: 5, at: NOW - 50000 });
    addObs(s, { who: 'c', kmh: 5, at: NOW - 40000 });
    const d = trafficDelay(route, 600, [s], NOW);
    expect(d).toBeGreaterThan(40); // 110 m at 5 km/h instead of 40 km/h
    expect(d).toBeLessThan(90);
  });
  it('decodes a Valhalla polyline', () => {
    const pts = decodePolyline6('xytuBqtyix@A{Ai@');
    expect(pts[0][1]).toBeCloseTo(-1.9, 0);
    expect(pts.length).toBeGreaterThan(1);
  });
});
