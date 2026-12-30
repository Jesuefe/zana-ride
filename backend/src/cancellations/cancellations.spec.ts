import { stageOf, CancellationService } from '../trips/cancellation.service';
import { CancellationsService } from './cancellations.service';

describe('stageOf', () => {
  it('maps ride status to the cancel stage', () => {
    expect(stageOf('SEARCHING_DRIVER')).toBe('BEFORE_ASSIGN');
    expect(stageOf('REQUESTED')).toBe('BEFORE_ASSIGN');
    expect(stageOf('DRIVER_ASSIGNED')).toBe('BEFORE_PICKUP');
    expect(stageOf('DRIVER_EN_ROUTE')).toBe('BEFORE_PICKUP');
    expect(stageOf('DRIVER_ARRIVED')).toBe('AFTER_ARRIVED');
    expect(stageOf('RIDE_IN_PROGRESS')).toBe('IN_PROGRESS');
  });
});

describe('rider cancellation limit', () => {
  const mk = (n: number) => {
    const now = Date.now();
    const rows = Array.from({ length: n }, (_, i) => ({ createdAt: new Date(now - (n - i) * 3600_000) }));
    return new CancellationService({ tripCancellation: { findMany: async () => rows } } as any);
  };
  it('lets a rider with fewer than 3 late cancellations request', async () => {
    await expect(mk(2).assertCustomerCanRequest('c1')).resolves.toBeUndefined();
  });
  it('blocks at 3 late cancellations in 24 hours', async () => {
    await expect(mk(3).assertCustomerCanRequest('c1')).rejects.toThrow(/cancelled 3 rides/);
  });
});

describe('driver cancellation hold', () => {
  it('puts a driver offline on hold at the daily limit', async () => {
    const update = jest.fn(async () => ({}));
    const prisma = {
      tripCancellation: { count: jest.fn().mockResolvedValueOnce(5).mockResolvedValueOnce(4) },
      trip: { count: jest.fn(async () => 40) },
      driver: { update },
    };
    // call order in the service: cancels in 30 days (5), then cancels today (4)
    const svc = new CancellationService(prisma as any);
    await svc.afterDriverCancel('d1');
    const data = (update.mock.calls[0] as any)[0].data;
    expect(data.onlineStatus).toBe('OFFLINE');
    expect(data.holdUntil).toBeInstanceOf(Date);
    expect(data.cancellationRate).toBe(12.5);
  });
  it('only refreshes the rate below the limit', async () => {
    const update = jest.fn(async () => ({}));
    const prisma = {
      tripCancellation: { count: jest.fn().mockResolvedValueOnce(2).mockResolvedValueOnce(2) },
      trip: { count: jest.fn(async () => 20) },
      driver: { update },
    };
    await new CancellationService(prisma as any).afterDriverCancel('d1');
    const data = (update.mock.calls[0] as any)[0].data;
    expect(data.holdUntil).toBeUndefined();
    expect(data.cancellationRate).toBe(10);
  });
});

describe('who may act', () => {
  const svc = new CancellationsService({} as any);
  it('support can view but not put a driver on hold', async () => {
    const s = svc.who({ sub: 'u', role: 'STAFF', accessRole: 'SUPPORT' });
    await expect(svc.hold(s, 'd1', { hours: 2, reason: 'Emergency stop' })).rejects.toThrow(/Only operations/);
  });
  it('a reason is required', async () => {
    const s = svc.who({ sub: 'u', role: 'ADMIN' });
    await expect(svc.hold(s, 'd1', { hours: 2, reason: 'no' })).rejects.toThrow(/reason/);
  });
});


describe('lifting a rider lock', () => {
  const staff = { userId: 'ops1', admin: false, accessRole: 'OPERATIONS' };
  const mk = (n: number) => {
    const rows = Array.from({ length: n }, (_, i) => ({ id: 'r' + i }));
    const updateMany = jest.fn(async () => ({}));
    const prisma: any = { tripCancellation: { findMany: async () => rows, updateMany }, auditLog: { create: jest.fn(async () => ({})) }, $transaction: async (ops: any[]) => Promise.all(ops) };
    return { svc: new CancellationsService(prisma), updateMany, prisma };
  };
  it('frees one ride: forgives the oldest so the rider sits at 2', async () => {
    const { svc, updateMany } = mk(3);
    await svc.liftRiderLock(staff, 'c1', { reason: 'Support asked' });
    expect((updateMany.mock.calls[0] as any)[0].where.id.in).toEqual(['r0']);
  });
  it('refuses a rider who is not locked and requires a reason', async () => {
    await expect(mk(2).svc.liftRiderLock(staff, 'c1', { reason: 'Support asked' })).rejects.toThrow(/not locked/);
    await expect(mk(3).svc.liftRiderLock(staff, 'c1', { reason: '' })).rejects.toThrow(/reason/);
  });
  it('is not open to customer support alone', async () => {
    await expect(mk(3).svc.liftRiderLock({ ...staff, accessRole: 'SUPPORT' }, 'c1', { reason: 'Support asked' })).rejects.toThrow(/Only operations/);
  });
});
