import { computeLive, etaMinutes, shouldSend } from './trip-live.rules';

const now = new Date('2026-12-16T10:00:00Z');
const pickup = { lat: -1.95, lng: 30.06 }, destination = { lat: -1.99, lng: 30.12 };
const driver = (o: any = {}) => ({ lat: -1.95, lng: 30.07, locationAt: new Date(+now - 5000), plate: 'RAH123A', vehicle: 'Silver Toyota Camry', name: 'Eric', ...o });

describe('live trip card', () => {
  it('shows pickup time, plate and car while the driver approaches', () => {
    const l = computeLive({ status: 'DRIVER_EN_ROUTE', pickup, destination, driver: driver(), now })!;
    expect(l.phase).toBe('PICKUP'); expect(l.title).toMatch(/^Pickup in \d+ min$/); expect(l.text).toBe('RAH123A · Silver Toyota Camry');
  });
  it('the bar moves forward as the driver gets closer', () => {
    const far = computeLive({ status: 'DRIVER_EN_ROUTE', pickup, destination, driver: driver({ lng: 30.12 }), now })!;
    const near = computeLive({ status: 'DRIVER_EN_ROUTE', pickup, destination, driver: driver({ lng: 30.065 }), startKm: far.startKm, now })!;
    expect(near.progress).toBeGreaterThan(far.progress); expect(near.etaMin!).toBeLessThan(far.etaMin!);
  });
  it('says the driver arrived, at 100%', () => { const l = computeLive({ status: 'DRIVER_ARRIVED', pickup, destination, driver: driver(), now })!; expect(l).toMatchObject({ phase: 'ARRIVED', progress: 100 }); expect(l.title).toContain('has arrived'); });
  it('does not invent an ETA from an old GPS fix', () => {
    const l = computeLive({ status: 'DRIVER_EN_ROUTE', pickup, destination, driver: driver({ locationAt: new Date(+now - 10 * 60_000) }), now })!;
    expect(l.etaMin).toBeNull(); expect(l.title).toBe('Your driver is on the way');
  });
  it('tracks the ride to the destination', () => {
    const l = computeLive({ status: 'RIDE_IN_PROGRESS', pickup, destination, driver: driver({ lat: -1.97, lng: 30.09 }), now })!;
    expect(l.phase).toBe('RIDING'); expect(l.title).toMatch(/^Arriving/); expect(l.progress).toBeGreaterThan(20);
  });
  it('returns nothing for trips that are not active', () => { expect(computeLive({ status: 'RIDE_COMPLETED', pickup, destination, driver: driver(), now })).toBeNull(); });
  it('eta is at least a rounded minute count', () => { expect(etaMinutes(0)).toBe(0); expect(etaMinutes(1)).toBe(4); });
});

describe('when to push', () => {
  const live = (o: any) => ({ phase: 'PICKUP', etaMin: 5, progress: 40, ...o }) as any;
  it('sends the first one and phase changes immediately', () => { expect(shouldSend(undefined, live({}))).toBe(true); expect(shouldSend({ phase: 'PICKUP', etaMin: 5, progress: 40, at: Date.now() }, live({ phase: 'ARRIVED' }))).toBe(true); });
  it('waits 15 seconds between updates, then sends on a new minute or a clear move', () => {
    const t = Date.now();
    expect(shouldSend({ phase: 'PICKUP', etaMin: 5, progress: 40, at: t - 5000 }, live({ etaMin: 4 }), t)).toBe(false);
    expect(shouldSend({ phase: 'PICKUP', etaMin: 5, progress: 40, at: t - 20000 }, live({ etaMin: 4 }), t)).toBe(true);
    expect(shouldSend({ phase: 'PICKUP', etaMin: 5, progress: 40, at: t - 20000 }, live({ progress: 42 }), t)).toBe(false);
    expect(shouldSend({ phase: 'PICKUP', etaMin: 5, progress: 40, at: t - 20000 }, live({ progress: 46 }), t)).toBe(true);
  });
});
