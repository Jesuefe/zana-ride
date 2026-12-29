jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: { EVERY_MINUTE: '* * * * *' } }));
import { BadRequestException } from '@nestjs/common';
import { TipsService } from './tips.service';

// A tiny in-memory stand-in for the parts of Prisma the tip flow touches.
function makePrisma(opts: { customerBalance: number; completedAgoMs?: number; status?: string }) {
  const wallets: Record<string, any> = {
    cust: { id: 'wc', userId: 'cust', balance: opts.customerBalance },
    drv: { id: 'wd', userId: 'drv', balance: 0 },
  };
  const byId = (id: string) => Object.values(wallets).find((w: any) => w.id === id);
  const ledger: any[] = [];
  const tips: any[] = [];
  const tx: any = {
    wallet: {
      upsert: async ({ where }: any) => wallets[where.userId],
      updateMany: async ({ where, data }: any) => {
        const w: any = byId(where.id);
        if (w.balance < where.balance.gte) return { count: 0 };
        w.balance -= data.balance.decrement; return { count: 1 };
      },
      update: async ({ where, data }: any) => { const w: any = byId(where.id); w.balance += data.balance.increment; return w; },
      findUnique: async ({ where }: any) => ({ ...byId(where.id) }),
    },
    walletTransaction: { create: async ({ data }: any) => { ledger.push(data); return data; } },
    tip: { create: async ({ data }: any) => { const t = { id: 'tip1', ...data }; tips.push(t); return t; }, update: async () => ({}) },
  };
  const completedAt = new Date(Date.now() - (opts.completedAgoMs ?? 60_000));
  const prisma: any = {
    ...tx,
    trip: { findUnique: async () => ({ id: 't1', customerId: 'cust', driverId: 'd1', completedAt, finalFare: 1500, estimatedFare: 1500, status: opts.status ?? 'RIDE_COMPLETED' }) },
    driver: { findUnique: async () => ({ id: 'd1', userId: 'drv' }) },
    user: { findUnique: async () => ({ firstName: 'Jane' }) },
    tip: { ...tx.tip, findFirst: async () => null, findUnique: async () => tips[0] ?? null, count: async () => 0, aggregate: async () => ({ _sum: { amount: 0 } }) },
    $transaction: async (fn: any) => fn(tx),
  };
  return { prisma, wallets, ledger, tips };
}

function svc(prisma: any, enabled = true) {
  const push = { sendToUser: jest.fn().mockResolvedValue({ sent: 1 }) };
  const config = { get: (k: string) => (k === 'TIPS_ENABLED' ? (enabled ? 'true' : 'false') : undefined) };
  return { s: new TipsService(prisma, config as any, push as any, {} as any), push };
}

describe('TipsService wallet tips', () => {
  it('moves the full amount from customer to driver and notifies the driver', async () => {
    const { prisma, wallets, ledger } = makePrisma({ customerBalance: 5000 });
    const { s, push } = svc(prisma);
    const r = await s.create('cust', { tripId: 't1', amount: 1000, method: 'WALLET' });
    expect(r.status).toBe('completed');
    expect(wallets.cust.balance).toBe(4000);
    expect(wallets.drv.balance).toBe(1000); // 100%: no commission, no fee
    expect(ledger.map(l => l.amount).sort((a, b) => a - b)).toEqual([-1000, 1000]);
    expect(push.sendToUser).toHaveBeenCalled();
  });

  it('refuses when the wallet cannot cover it and changes nothing', async () => {
    const { prisma, wallets } = makePrisma({ customerBalance: 300 });
    const { s } = svc(prisma);
    await expect(s.create('cust', { tripId: 't1', amount: 1000, method: 'WALLET' })).rejects.toThrow(BadRequestException);
    expect(wallets.cust.balance).toBe(300);
    expect(wallets.drv.balance).toBe(0);
  });

  it('is off unless TIPS_ENABLED is true', async () => {
    const { prisma } = makePrisma({ customerBalance: 5000 });
    const { s } = svc(prisma, false);
    await expect(s.create('cust', { tripId: 't1', amount: 1000, method: 'WALLET' })).rejects.toThrow('TIPS_DISABLED');
  });

  it('closes 24 hours after the ride and for rides that were not completed', async () => {
    const old = makePrisma({ customerBalance: 5000, completedAgoMs: 25 * 3600 * 1000 });
    await expect(svc(old.prisma).s.create('cust', { tripId: 't1', amount: 1000, method: 'WALLET' })).rejects.toThrow('TIP_WINDOW_CLOSED');
    const cancelled = makePrisma({ customerBalance: 5000, status: 'CUSTOMER_CANCELLED' });
    await expect(svc(cancelled.prisma).s.create('cust', { tripId: 't1', amount: 1000, method: 'WALLET' })).rejects.toThrow('TIP_NOT_AVAILABLE');
  });

  it('only the rider on the trip can tip', async () => {
    const { prisma } = makePrisma({ customerBalance: 5000 });
    await expect(svc(prisma).s.create('someone-else', { tripId: 't1', amount: 1000, method: 'WALLET' })).rejects.toThrow();
  });
});
