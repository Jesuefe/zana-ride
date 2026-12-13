import { PrismaClient } from '@prisma/client';
import { OrdersService } from '../merchant/orders.service';
import { SERVICE_CHARGE_REF } from '../finance/finance-control.service';
import { settleOrderPayment } from './order-refund.util';

// OrdersService reaches @nestjs/schedule, which Jest cannot load as CommonJS.
jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));

// Runs against a real, disposable PostgreSQL (see the refund-db workflow).
const url = process.env.REFUND_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('refunds for cancelled orders', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: url ?? 'postgresql://unused' } } });
  let providerStatus = 'pending';
  const service = new OrdersService(
    prisma as any,
    {} as any,
    { getCollectionStatus: async () => ({ status: providerStatus }), collectMobileMoney: jest.fn() } as any,
    { sendToUser: () => undefined } as any,
    {} as any,
    { cancelReservation: async () => undefined } as any,
    {} as any,
    { sendToUser: async () => ({ sent: 0 }) } as any,
  );
  const tag = Date.now().toString().slice(-6);
  let n = 0;

  async function order(data: { paymentMethod: string; paid: boolean; momoRef?: string; status?: any }) {
    n += 1;
    const user = await prisma.user.create({ data: { phone: `+25079${tag}${n}`, role: 'CUSTOMER' } });
    const created = await prisma.order.create({ data: { customerId: user.id, total: 5000, ...data } });
    return { id: created.id, customerId: user.id };
  }
  const balance = async (userId: string) => (await prisma.wallet.findUnique({ where: { userId } }))?.balance ?? 0;
  const saved = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });

  beforeEach(() => { providerStatus = 'pending'; });
  afterAll(async () => { await prisma.$disconnect(); });

  it.each(['WALLET', 'MOBILE_MONEY'])('refunds a paid %s order that a merchant rejects', async (paymentMethod) => {
    const o = await order({ paymentMethod, paid: true });
    await service.updateStatus(o.id, 'CANCELLED');
    expect(await balance(o.customerId)).toBe(5000);
    expect(await saved(o.id)).toMatchObject({ status: 'CANCELLED', paid: false });
  });

  it('gives nothing back for an order that was never paid', async () => {
    const o = await order({ paymentMethod: 'MOBILE_MONEY', paid: false });
    await service.cancelOrder(o.id);
    expect(await balance(o.customerId)).toBe(0);
  });

  it('returns the processing fee with the price', async () => {
    const o = await order({ paymentMethod: 'WALLET', paid: true });
    const wallet = await prisma.wallet.create({ data: { userId: o.customerId } });
    for (const [reference, amount] of [[o.id, -5000], [SERVICE_CHARGE_REF + o.id, -175]] as const) {
      await prisma.walletTransaction.create({ data: { walletId: wallet.id, amount, balanceBefore: 0, balanceAfter: 0, reference } });
    }
    await service.cancelOrder(o.id);
    expect(await balance(o.customerId)).toBe(5175);
  });

  it('refunds once when two cancellations arrive together', async () => {
    const o = await order({ paymentMethod: 'WALLET', paid: true });
    const results = await Promise.allSettled([service.cancelOrder(o.id), service.updateStatus(o.id, 'CANCELLED')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await balance(o.customerId)).toBe(5000);
  });

  it('refunds a payment that had already succeeded when the order is cancelled', async () => {
    const o = await order({ paymentMethod: 'MOBILE_MONEY', paid: false, momoRef: `ref-a-${tag}` });
    providerStatus = 'successful';
    await service.cancelOrder(o.id);
    expect(await balance(o.customerId)).toBe(5000);
  });

  it('refunds a payment that succeeds after cancellation, only once', async () => {
    const o = await order({ paymentMethod: 'MOBILE_MONEY', paid: false, momoRef: `ref-b-${tag}` });
    await service.cancelOrder(o.id);
    expect(await balance(o.customerId)).toBe(0);
    const results = await Promise.all([settleOrderPayment(prisma, o.id), settleOrderPayment(prisma, o.id)]);
    expect(results.sort()).toEqual(['refunded', 'unchanged']);
    providerStatus = 'successful';
    expect(await service.checkOrderPayment(o.id)).toEqual({ paid: false, status: 'refunded' });
    expect(await balance(o.customerId)).toBe(5000);
    expect((await saved(o.id)).paid).toBe(false);
  });

  it('still marks a live order paid, and will not charge a cancelled one', async () => {
    const live = await order({ paymentMethod: 'MOBILE_MONEY', paid: false, momoRef: `ref-c-${tag}` });
    expect(await settleOrderPayment(prisma, live.id)).toBe('paid');
    const gone = await order({ paymentMethod: 'MOBILE_MONEY', paid: false, status: 'CANCELLED' });
    await expect(service.payOrderMomo(gone.id, gone.customerId, '+250788000000')).rejects.toThrow('ORDER_CANCELLED');
  });
});
