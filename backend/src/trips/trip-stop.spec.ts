import { TripStopService } from './trip-stop.service';
import { FareService } from './fare.service';

const fares = new FareService({} as any);
const svc = new TripStopService({} as any, fares, {} as any);
const t0 = new Date('2026-12-16T10:00:00Z');
const at = (min: number) => new Date(t0.getTime() + min * 60000);

describe('stop waiting fee', () => {
  it('is free for the first 5 minutes', () => {
    expect(fares.calculateStopWaitFee('ECONOMY' as any, t0, at(5))).toBe(0);
  });
  it('bills each started minute after 5 at the waiting rate', () => {
    // 100 RWF per minute by default: 8 minutes = 3 chargeable
    expect(fares.calculateStopWaitFee('ECONOMY' as any, t0, at(8))).toBe(300);
    expect(fares.calculateStopWaitFee('ECONOMY' as any, t0, new Date(at(5).getTime() + 1000))).toBe(100);
  });
  it('is zero without an arrival time', () => {
    expect(fares.calculateStopWaitFee('ECONOMY' as any, null, at(9))).toBe(0);
  });
});

describe('settleAtCompletion', () => {
  const base = { serviceType: 'ECONOMY', stopArrivedAt: t0, stopWaitFee: 0, stopExtraFare: 1500 };
  it('does nothing without a stop', () => {
    expect(svc.settleAtCompletion({ ...base, stopStatus: null })).toEqual({ stopWaitFee: 0, refund: 0, newStatus: null });
  });
  it('keeps the recorded wait fee once the driver left the stop', () => {
    expect(svc.settleAtCompletion({ ...base, stopStatus: 'DONE', stopWaitFee: 400 })).toEqual({ stopWaitFee: 400, refund: 0, newStatus: null });
  });
  it('takes the detour fare back off when an accepted stop was never reached', () => {
    expect(svc.settleAtCompletion({ ...base, stopStatus: 'ACCEPTED' })).toEqual({ stopWaitFee: 0, refund: 1500, newStatus: 'SKIPPED' });
  });
  it('drops an unanswered request', () => {
    expect(svc.settleAtCompletion({ ...base, stopStatus: 'REQUESTED' }).newStatus).toBe('CANCELLED');
  });
});
