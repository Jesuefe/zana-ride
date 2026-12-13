import { PrismaClient } from '@prisma/client';
import { PackagingService } from './packaging.service';
import { PackagingStockService } from './packaging-stock.service';
import { releaseUnpaidPackaging } from './packaging-checkout';
import { OrdersService } from '../merchant/orders.service';
import { FinanceService } from '../finance/finance.service';

jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));

const url = process.env.PACKAGING_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('packaging in customer orders on PostgreSQL', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: url ?? 'postgresql://unused' } } });
  const catalogue = new PackagingService(prisma as any);
  const stock = new PackagingStockService(prisma as any);
  const promo = { cancelReservation: async () => undefined, completeReservation: async () => undefined };
  const orders = new OrdersService(
    prisma as any, {} as any, {} as any, { sendToUser: () => undefined } as any,
    new FinanceService(prisma as any), promo as any, { orderCompleted: () => undefined } as any,
  );
  const admin = 'admin-user';
  const tag = `${Date.now()}`;
  let n = 0;

  afterAll(async () => { await prisma.$disconnect(); });

  // A shop with one 4,000 product and one packaging item of 250 (cost 90).
  async function shop(businessType: 'RESTAURANT' | 'RETAIL') {
    n += 1;
    const owner = await prisma.user.create({ data: { phone: `+25074${tag.slice(-6)}${n}`, role: 'MERCHANT' } });
    const merchant = await prisma.merchant.create({
      data: { userId: owner.id, businessName: `Shop ${tag}-${n}`, category: businessType === 'RETAIL' ? 'GOODS' : 'FOOD', status: 'APPROVED' },
    });
    const product = await prisma.product.create({
      data: { merchantId: merchant.id, name: 'Meal', price: 4000, status: 'APPROVED', available: true, category: merchant.category },
    });
    await catalogue.confirmBusinessType(admin, merchant.id, { businessType });
    let packagingId: string;
    if (businessType === 'RESTAURANT') {
      packagingId = (await catalogue.createCatalogueItem(admin, { name: 'Box', sku: `C-${tag}-${n}` })).id;
      await catalogue.setPricing(admin, packagingId, { price: 250, costPrice: 90 });
    } else {
      packagingId = (await catalogue.createOwnItem(owner.id, { name: 'Gift bag', price: 250 })).id;
    }
    await catalogue.setRules(owner.id, product.id, { items: [{ packagingId }] });
    const customer = await prisma.user.create({ data: { phone: `+25075${tag.slice(-6)}${n}`, role: 'CUSTOMER' } });
    await prisma.wallet.create({ data: { userId: customer.id, balance: 100_000 } });
    return { id: merchant.id, ownerId: owner.id, productId: product.id, packagingId, customerId: customer.id };
  }
  type Shop = Awaited<ReturnType<typeof shop>>;

  // Gives a restaurant stock the normal way: request, approve, dispatch, receive.
  async function supply(s: Shop, quantity: number) {
    await stock.receiveStock(admin, { packagingId: s.packagingId, quantity, operationKey: `in-${tag}-${n}` });
    const request = await stock.createRequest(s.ownerId, { items: [{ packagingId: s.packagingId, quantity }], overCapReason: 'first' });
    await stock.approve(admin, request.id, {});
    await stock.dispatch(admin, request.id);
    await stock.receiveDelivery(s.ownerId, request.id, { items: [{ packagingId: s.packagingId, quantity }], operationKey: `rx-${tag}-${n}` });
  }
  const held = (s: Shop) => prisma.packagingStock.findUniqueOrThrow({
    where: { locationKey_packagingId: { locationKey: s.id, packagingId: s.packagingId } },
  });
  const basket = (s: Shop, quantity = 2) => ({ merchantId: s.id, items: [{ productId: s.productId, quantity }] });
  const deliver = async (orderId: string) => {
    await prisma.order.update({ where: { id: orderId }, data: { status: 'DELIVERED' } });
    const finance = new FinanceService(prisma as any);
    await finance.settleOrder(orderId);
    await finance.settleOrder(orderId);
  };
  const balance = async (userId: string) => (await prisma.wallet.findUnique({ where: { userId } }))?.balance ?? 0;

  it('changes nothing until the merchant is switched on', async () => {
    const s = await shop('RESTAURANT');
    const quote = await orders.quote(s.customerId, basket(s));
    expect(quote.packaging).toMatchObject({ enabled: false, total: 0 });
    const order = await orders.create(s.customerId, basket(s));
    expect(order.total).toBe(quote.total);
    expect(await prisma.orderPackagingLine.count({ where: { orderId: order.id } })).toBe(0);
  });

  it('charges a restaurant order, holds stock, and keeps the packaging money for Zana', async () => {
    const s = await shop('RESTAURANT');
    await supply(s, 10);
    const before = await orders.quote(s.customerId, basket(s));
    await catalogue.setCharging(admin, s.id, { enabled: true });
    const quote = await orders.quote(s.customerId, basket(s));
    expect(quote.packaging.total).toBe(500);
    expect(quote.total).toBe(before.total + 500);

    // A total the customer has not seen is refused.
    await expect(orders.create(s.customerId, basket(s))).rejects.toThrow('ORDER_TOTAL_CHANGED');
    const order = await orders.create(s.customerId, { ...basket(s), expectedTotal: quote.total });
    expect(order.total).toBe(quote.total);
    expect(await held(s)).toMatchObject({ onHand: 10, reserved: 2 });

    await deliver(order.id);
    expect(await held(s)).toMatchObject({ onHand: 8, reserved: 0 });
    // 8,000 of food less 15%; none of the 500.
    expect(await balance(s.ownerId)).toBe(6800);
    const [row] = (await catalogue.report()).filter((entry) => entry.merchantId === s.id);
    expect(row).toMatchObject({ zanaSales: 500, zanaCost: 180, merchantSales: 0 });
  });

  it('refuses an order it has no containers for', async () => {
    const s = await shop('RESTAURANT');
    await supply(s, 3);
    await catalogue.setCharging(admin, s.id, { enabled: true });
    await expect(orders.quote(s.customerId, basket(s, 4))).rejects.toThrow('PACKAGING_OUT_OF_STOCK:Box');
  });

  it('gives back held stock and all the money when an order is cancelled', async () => {
    const s = await shop('RESTAURANT');
    await supply(s, 10);
    await catalogue.setCharging(admin, s.id, { enabled: true });
    const quote = await orders.quote(s.customerId, basket(s));
    const order = await orders.create(s.customerId, { ...basket(s), expectedTotal: quote.total });
    await orders.cancelOrder(order.id);
    expect(await held(s)).toMatchObject({ onHand: 10, reserved: 0 });
    expect(await balance(s.customerId)).toBeGreaterThanOrEqual(100_000);
    await releaseUnpaidPackaging(prisma, new Date(Date.now() + 3 * 60 * 60_000));
    expect(await held(s)).toMatchObject({ onHand: 10, reserved: 0 });
  });

  it('pays a retail store its own packaging with no commission on it', async () => {
    const s = await shop('RETAIL');
    await catalogue.setCharging(admin, s.id, { enabled: true });
    const quote = await orders.quote(s.customerId, basket(s));
    const order = await orders.create(s.customerId, { ...basket(s), expectedTotal: quote.total });
    await deliver(order.id);
    expect(await balance(s.ownerId)).toBe(6800 + 500);
  });

  it('stops a retail store with no packaging set up from taking orders, even uncharged', async () => {
    const s = await shop('RETAIL');
    await catalogue.setRules(s.ownerId, s.productId, { items: [] });
    await expect(orders.create(s.customerId, basket(s))).rejects.toThrow('MERCHANT_PACKAGING_NOT_CONFIGURED');
  });

  it('does not silently drop a required item that was switched off', async () => {
    const s = await shop('RESTAURANT');
    const bag = await catalogue.createCatalogueItem(admin, { name: 'Bag', sku: `B-${tag}` });
    await catalogue.setPricing(admin, bag.id, { price: 100 });
    await catalogue.setRules(s.ownerId, null, { items: [{ packagingId: bag.id }] });
    await catalogue.setCharging(admin, s.id, { enabled: true });
    await catalogue.updateCatalogueItem(admin, bag.id, { active: false });
    await expect(orders.quote(s.customerId, basket(s))).rejects.toThrow('PACKAGING_UNAVAILABLE:Bag');
  });

  it('refunds one packaging charge after delivery, only once', async () => {
    const s = await shop('RETAIL');
    await catalogue.setCharging(admin, s.id, { enabled: true });
    const quote = await orders.quote(s.customerId, basket(s));
    const order = await orders.create(s.customerId, { ...basket(s), expectedTotal: quote.total });
    const line = await prisma.orderPackagingLine.findFirstOrThrow({ where: { orderId: order.id } });
    await deliver(order.id);
    const [customer, store] = [await balance(s.customerId), await balance(s.ownerId)];

    await catalogue.refundLine(admin, line.id, { reason: 'bag torn' });
    expect(await balance(s.customerId)).toBeGreaterThanOrEqual(customer + 500);
    expect(await balance(s.ownerId)).toBe(store - 500);
    await expect(catalogue.refundLine(admin, line.id, { reason: 'again' })).rejects.toThrow('ALREADY_REFUNDED');
    const [row] = (await catalogue.report()).filter((entry) => entry.merchantId === s.id);
    expect(row.merchantSales).toBe(0);
    expect((await catalogue.transactions()).find((entry) => entry.lineId === line.id)?.refunded).toBe(true);
  });

  it('counts held containers as unavailable when judging restaurant stock', async () => {
    const s = await shop('RESTAURANT');
    await supply(s, 10);
    await stock.setLevels(admin, { merchantId: s.id, packagingId: s.packagingId, minLevel: 8, targetLevel: 10 });
    await catalogue.setCharging(admin, s.id, { enabled: true });
    const quote = await orders.quote(s.customerId, basket(s));
    await orders.create(s.customerId, { ...basket(s), expectedTotal: quote.total });
    const [row] = await stock.restaurantStock(s.ownerId);
    expect(row).toMatchObject({ onHand: 10, reserved: 2, low: true, canRequest: 2 });
  });
});
