import { PrismaClient } from '@prisma/client';
import { PackagingService } from './packaging.service';
import { PackagingStockService } from './packaging-stock.service';
import { requestCap } from './packaging-stock.rules';

const url = process.env.PACKAGING_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

describe('request cap', () => {
  it('is what is missing from the target, never negative', () => {
    expect(requestCap(100, 30, 20)).toBe(50);
    expect(requestCap(100, 90, 20)).toBe(0);
    expect(requestCap(0, 0, 0)).toBe(0);
  });
});

suite('packaging stock and supply requests on PostgreSQL', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: url ?? 'postgresql://unused' } } });
  const catalogue = new PackagingService(prisma as any);
  const stock = new PackagingStockService(prisma as any);
  const admin = 'admin-user';
  const tag = `${Date.now()}`;
  let n = 0;
  let key = 0;
  const op = () => `op-${tag}-${++key}`;

  async function restaurant() {
    n += 1;
    const user = await prisma.user.create({ data: { phone: `+25073${tag.slice(-6)}${n}`, role: 'MERCHANT' } });
    const shop = await prisma.merchant.create({ data: { userId: user.id, businessName: `Kitchen ${tag}-${n}`, category: 'FOOD' } });
    await catalogue.confirmBusinessType(admin, shop.id, { businessType: 'RESTAURANT' });
    const item = await catalogue.createCatalogueItem(admin, { name: 'Box', sku: `S-${tag}-${n}` });
    await catalogue.setPricing(admin, item.id, { price: 200, costPrice: 90 });
    await catalogue.setRules(user.id, null, { items: [{ packagingId: item.id }] });
    return { userId: user.id, id: shop.id, packagingId: item.id };
  }
  const onHand = async (locationKey: string, packagingId: string) =>
    (await prisma.packagingStock.findUnique({ where: { locationKey_packagingId: { locationKey, packagingId } } }))?.onHand ?? 0;
  const receive = (packagingId: string, quantity: number, operationKey = op()) =>
    stock.receiveStock(admin, { packagingId, quantity, operationKey });
  const request = (shop: { userId: string; packagingId: string }, quantity: number, extra: object = {}) =>
    stock.createRequest(shop.userId, { items: [{ packagingId: shop.packagingId, quantity }], ...extra });

  afterAll(async () => { await prisma.$disconnect(); });

  it('receives stock once for a repeated action and never goes below zero', async () => {
    const shop = await restaurant();
    const same = op();
    await receive(shop.packagingId, 100, same);
    expect(await receive(shop.packagingId, 100, same)).toEqual({ duplicate: true });
    expect(await onHand('ZANA', shop.packagingId)).toBe(100);
    await expect(
      stock.adjustStock(admin, { packagingId: shop.packagingId, type: 'DAMAGED', quantity: -101, reason: 'wet', operationKey: op() }),
    ).rejects.toThrow('INSUFFICIENT_STOCK');
    expect(await onHand('ZANA', shop.packagingId)).toBe(100);
  });

  it('caps requests at the target and asks for a reason beyond it', async () => {
    const shop = await restaurant();
    await expect(request(shop, 10)).rejects.toThrow('OVER_CAP_REASON_REQUIRED');
    // Listed for levels as soon as it is preset, before holding any.
    const listed = (await stock.inventory()).find((item) => item.id === shop.packagingId)!;
    expect(listed.restaurants).toEqual([expect.objectContaining({ merchantId: shop.id, onHand: 0 })]);
    await stock.setLevels(admin, { merchantId: shop.id, packagingId: shop.packagingId, minLevel: 20, targetLevel: 100 });
    await request(shop, 60);
    // 60 are now on the way, so only 40 more fit.
    await expect(request(shop, 41)).rejects.toThrow('OVER_CAP_REASON_REQUIRED');
    const over = await request(shop, 41, { overCapReason: 'Weekend event' });
    expect(over.overCapReason).toBe('Weekend event');
  });

  it('refuses items the restaurant has not preset, and other restaurants’ requests', async () => {
    const shop = await restaurant();
    const other = await restaurant();
    await expect(
      stock.createRequest(shop.userId, { items: [{ packagingId: other.packagingId, quantity: 1 }], overCapReason: 'x' }),
    ).rejects.toThrow('PACKAGING_NOT_PRESET');
    const mine = await request(shop, 5, { overCapReason: 'first stock' });
    await expect(stock.cancelOwnRequest(other.userId, mine.id)).rejects.toThrow('REQUEST_NOT_FOUND');
  });

  it('moves stock from warehouse to restaurant through approval, dispatch and part deliveries', async () => {
    const shop = await restaurant();
    await receive(shop.packagingId, 50);
    const made = await request(shop, 80, { overCapReason: 'first stock' });
    await expect(stock.dispatch(admin, made.id)).rejects.toThrow('REQUEST_STATE_CHANGED');
    await stock.approve(admin, made.id, { items: [{ packagingId: shop.packagingId, approved: 60 }] });
    await expect(stock.dispatch(admin, made.id)).rejects.toThrow('INSUFFICIENT_STOCK');
    expect((await prisma.packagingSupplyRequest.findUniqueOrThrow({ where: { id: made.id } })).status).toBe('APPROVED');

    await receive(shop.packagingId, 30);
    await stock.prepare(admin, made.id);
    await stock.dispatch(admin, made.id);
    expect(await onHand('ZANA', shop.packagingId)).toBe(20);

    const part = { items: [{ packagingId: shop.packagingId, quantity: 40 }], operationKey: op() };
    expect((await stock.receiveDelivery(shop.userId, made.id, part)).status).toBe('PARTIALLY_DELIVERED');
    await stock.receiveDelivery(shop.userId, made.id, part); // a retry adds nothing
    expect(await onHand(shop.id, shop.packagingId)).toBe(40);
    await expect(
      stock.receiveDelivery(shop.userId, made.id, { items: [{ packagingId: shop.packagingId, quantity: 21 }], operationKey: op() }),
    ).rejects.toThrow('MORE_THAN_DISPATCHED');

    await stock.closeShort(admin, made.id, { note: 'Came back with the driver', returnedToWarehouse: true });
    expect(await onHand('ZANA', shop.packagingId)).toBe(40);

    await stock.recordCount(shop.userId, { items: [{ packagingId: shop.packagingId, counted: 25 }], operationKey: op() });
    await stock.reportDamaged(shop.userId, { packagingId: shop.packagingId, quantity: 5, reason: 'crushed', operationKey: op() });
    expect(await onHand(shop.id, shop.packagingId)).toBe(20);
    const history = await stock.movements({ locationKey: shop.id, packagingId: shop.packagingId });
    expect(history.map((row) => row.quantity).sort((a, b) => a - b)).toEqual([-15, -5, 40]);
  });

  it('cannot dispatch the same request twice at once, or oversell the warehouse between two', async () => {
    const shop = await restaurant();
    await receive(shop.packagingId, 10);
    const first = await request(shop, 10, { overCapReason: 'a' });
    const second = await request(shop, 10, { overCapReason: 'b' });
    await stock.approve(admin, first.id, {});
    await stock.approve(admin, second.id, {});
    const results = await Promise.allSettled([
      stock.dispatch(admin, first.id), stock.dispatch(admin, first.id), stock.dispatch(admin, second.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await onHand('ZANA', shop.packagingId)).toBe(0);
  });
});
