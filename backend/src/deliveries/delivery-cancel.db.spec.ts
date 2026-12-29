import { PrismaClient } from '@prisma/client';
import { Logger } from '@nestjs/common';
import { DeliveriesService } from './deliveries.service';
import { SERVICE_CHARGE_REF } from '../finance/finance-control.service';

// The service reaches @nestjs/schedule, which Jest cannot load as CommonJS.
jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));

// Runs against a real, disposable PostgreSQL (see the refund-db workflow).
const url = process.env.REFUND_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('cancelling deliveries nobody picked up', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: url ?? 'postgresql://unused' } } });
  const sent: any[] = [];
  const service: any = Object.create(DeliveriesService.prototype);
  Object.assign(service, {
    prisma,
    gateway: { sendToUser: (...a: any[]) => sent.push(a) },
    promos: { cancelReservation: async () => undefined },
    push: { sendToUser: async () => ({ sent: 0 }) },
    logger: new Logger('test'),
    notifyOffersGone: () => undefined,
  });
  const tag = Date.now().toString().slice(-6);
  let n = 0;

  async function delivery(o: { paymentMethod: string; paid: boolean; ageMin?: number; fee?: number; withCharge?: boolean; driver?: boolean }) {
    n += 1;
    const user = await prisma.user.create({ data: { phone: `+25078${tag}${n}`, role: 'CUSTOMER' } });
    const fee = o.fee ?? 1000;
    const d = await prisma.delivery.create({
      data: {
        customerId: user.id, itemDescription: 'Box', weight: 'LIGHT' as any, pickupAddress: 'A', pickupLat: -1.95, pickupLng: 30.06,
        dropoffAddress: 'B', dropoffLat: -1.96, dropoffLng: 30.07, receiverPhone: '+250780000000', distanceKm: 2, fee,
        paymentMethod: o.paymentMethod, paid: o.paid, status: 'REQUESTED' as any,
        createdAt: new Date(Date.now() - (o.ageMin ?? 5) * 60_000),
      } as any,
    });
    if (o.withCharge) {
      const wallet = await prisma.wallet.create({ data: { userId: user.id } });
      for (const [reference, amount] of [[d.id, -fee], [SERVICE_CHARGE_REF + d.id, -35]] as const) {
        await prisma.walletTransaction.create({ data: { walletId: wallet.id, amount, balanceBefore: 0, balanceAfter: 0, reference } });
      }
    }
    return { id: d.id, userId: user.id };
  }
  const balance = async (userId: string) => (await prisma.wallet.findUnique({ where: { userId } }))?.balance ?? 0;
  const status = async (id: string) => (await prisma.delivery.findUniqueOrThrow({ where: { id } })).status;
  afterAll(async () => { await prisma.$disconnect(); });

  it.each(['WALLET', 'MOBILE_MONEY'])('customer cancels a paid %s delivery and gets the fee back in the wallet', async (paymentMethod) => {
    const d = await delivery({ paymentMethod, paid: true });
    expect(await service.cancelByCustomer(d.id, d.userId)).toMatchObject({ status: 'CANCELLED', refunded: 1000 });
    expect(await balance(d.userId)).toBe(1000);
    expect(await status(d.id)).toBe('CANCELLED');
  });

  it('returns the processing fee with the price', async () => {
    const d = await delivery({ paymentMethod: 'WALLET', paid: true, withCharge: true });
    await service.cancelByCustomer(d.id, d.userId);
    expect(await balance(d.userId)).toBe(1035);
  });

  it('refunds once when two cancellations arrive together', async () => {
    const d = await delivery({ paymentMethod: 'WALLET', paid: true });
    const r = await Promise.allSettled([service.cancelByCustomer(d.id, d.userId), service.cancelByCustomer(d.id, d.userId)]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(await balance(d.userId)).toBe(1000);
  });

  it('does not let someone else cancel it', async () => {
    const d = await delivery({ paymentMethod: 'WALLET', paid: true });
    const other = await prisma.user.create({ data: { phone: `+25077${tag}${n}`, role: 'CUSTOMER' } });
    await expect(service.cancelByCustomer(d.id, other.id)).rejects.toThrow();
    expect(await status(d.id)).toBe('REQUESTED');
  });

  it('cannot cancel once a courier has it', async () => {
    const d = await delivery({ paymentMethod: 'WALLET', paid: true });
    await prisma.delivery.update({ where: { id: d.id }, data: { status: 'COURIER_ASSIGNED' as any } });
    await expect(service.cancelByCustomer(d.id, d.userId)).rejects.toThrow('COURIER_ALREADY_ASSIGNED');
    expect(await balance(d.userId)).toBe(0);
  });

  it('auto-cancels and refunds only requests older than the wait', async () => {
    const old = await delivery({ paymentMethod: 'WALLET', paid: true, ageMin: 45 });
    const fresh = await delivery({ paymentMethod: 'WALLET', paid: true, ageMin: 5 });
    await service.cancelUnclaimedDeliveries();
    expect(await status(old.id)).toBe('CANCELLED');
    expect(await balance(old.userId)).toBe(1000);
    expect(await status(fresh.id)).toBe('REQUESTED');
    expect(await balance(fresh.userId)).toBe(0);
    await service.cancelUnclaimedDeliveries();
    expect(await balance(old.userId)).toBe(1000);
  });

  it('leaves an unpaid mobile-money request alone', async () => {
    const d = await delivery({ paymentMethod: 'MOBILE_MONEY', paid: false, ageMin: 90 });
    await service.cancelUnclaimedDeliveries();
    expect(await status(d.id)).toBe('REQUESTED');
  });
});
