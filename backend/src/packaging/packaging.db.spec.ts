import { PrismaClient } from '@prisma/client';
import { PackagingService } from './packaging.service';

// Runs against a real, disposable PostgreSQL (see the database job in CI).
const url = process.env.PACKAGING_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('packaging service on PostgreSQL', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: url ?? 'postgresql://unused' } } });
  const service = new PackagingService(prisma as any);
  const admin = 'admin-user';
  const tag = `${Date.now()}`;
  let n = 0;

  async function merchant(category: 'FOOD' | 'GOODS') {
    n += 1;
    const user = await prisma.user.create({ data: { phone: `+25078${tag.slice(-6)}${n}`, role: 'MERCHANT' } });
    const created = await prisma.merchant.create({
      data: { userId: user.id, businessName: `Shop ${tag}-${n}`, category },
    });
    const product = await prisma.product.create({
      data: { merchantId: created.id, name: 'Item', price: 1000, category, status: 'APPROVED' },
    });
    return { userId: user.id, id: created.id, productId: product.id };
  }

  async function zanaItem(sku: string) {
    const item = await service.createCatalogueItem(admin, { name: 'Container', sku: `${sku}-${tag}` });
    await service.setPricing(admin, item.id, { price: 250, costPrice: 120 });
    return item.id;
  }

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('requires an admin to confirm the type before any configuration', async () => {
    const shop = await merchant('FOOD');
    await expect(service.setRules(shop.userId, null, { items: [] })).rejects.toThrow('BUSINESS_TYPE_NOT_CONFIRMED');
    expect((await service.merchantOverview(shop.userId)).suggestedBusinessType).toBe('RESTAURANT');

    await service.confirmBusinessType(admin, shop.id, { businessType: 'RESTAURANT' });
    const saved = await prisma.merchant.findUniqueOrThrow({ where: { id: shop.id } });
    expect(saved.businessTypeConfirmedById).toBe(admin);
    expect(
      await prisma.auditLog.count({ where: { entityId: shop.id, action: 'MERCHANT_BUSINESS_TYPE_CONFIRMED' } }),
    ).toBe(1);
  });

  it('lets a restaurant preset Zana packaging without seeing cost or supplier', async () => {
    const shop = await merchant('FOOD');
    await service.confirmBusinessType(admin, shop.id, { businessType: 'RESTAURANT' });
    const packagingId = await zanaItem('BOX');

    await expect(service.createOwnItem(shop.userId, { name: 'Own', price: 1 })).rejects.toThrow(
      'RESTAURANTS_USE_ZANA_PACKAGING',
    );
    await service.setRules(shop.userId, shop.productId, { items: [{ packagingId, quantity: 2 }] });
    const view = await service.merchantOverview(shop.userId);
    expect(view.setup.configured).toBe(true);
    expect(view.rules[0].quantity).toBe(2);
    expect(JSON.stringify(view)).not.toMatch(/costPrice|supplier|minStock/);

    await service.setRules(shop.userId, shop.productId, { items: [] });
    expect((await service.merchantOverview(shop.userId)).setup.configured).toBe(false);
  });

  it('keeps each retail store to its own items and products', async () => {
    const first = await merchant('GOODS');
    const second = await merchant('GOODS');
    await service.confirmBusinessType(admin, first.id, { businessType: 'RETAIL' });
    await service.confirmBusinessType(admin, second.id, { businessType: 'RETAIL' });
    const mine = await service.createOwnItem(first.userId, { name: 'Bag', sku: 'BAG', price: 100 });
    // The same SKU is fine for another store, not twice for one.
    await service.createOwnItem(second.userId, { name: 'Bag', sku: 'BAG', price: 100 });
    await expect(service.createOwnItem(first.userId, { name: 'Bag', sku: 'BAG', price: 1 })).rejects.toThrow(
      'SKU_ALREADY_USED',
    );

    await expect(service.updateOwnItem(second.userId, mine.id, { price: 1 })).rejects.toThrow('PACKAGING_NOT_FOUND');
    await expect(
      service.setRules(second.userId, null, { items: [{ packagingId: mine.id }] }),
    ).rejects.toThrow('PACKAGING_NOT_AVAILABLE');
    await expect(service.setRules(first.userId, second.productId, { items: [] })).rejects.toThrow('PRODUCT_NOT_FOUND');
    await expect(
      service.setRules(first.userId, null, { items: [{ packagingId: await zanaItem('BAGZ') }] }),
    ).rejects.toThrow('PACKAGING_NOT_AVAILABLE');

    await service.setRules(first.userId, null, { items: [{ packagingId: mine.id }] });
    expect((await service.merchantOverview(first.userId)).setup.configured).toBe(true);
    expect((await service.listCatalogue()).some((item) => item.id === mine.id)).toBe(false);
  });

  it('will not strand stock when the type changes, and drops old rules when it does', async () => {
    const shop = await merchant('FOOD');
    await service.confirmBusinessType(admin, shop.id, { businessType: 'RESTAURANT' });
    const packagingId = await zanaItem('CUP');
    await service.setRules(shop.userId, null, { items: [{ packagingId }] });
    const stock = await prisma.packagingStock.create({
      data: { locationKey: shop.id, merchantId: shop.id, packagingId, onHand: 3 },
    });
    await expect(service.confirmBusinessType(admin, shop.id, { businessType: 'RETAIL' })).rejects.toThrow(
      'PACKAGING_STOCK_OR_REQUESTS_OUTSTANDING',
    );
    await prisma.packagingStock.delete({ where: { id: stock.id } });
    await service.confirmBusinessType(admin, shop.id, { businessType: 'RETAIL' });
    expect(await prisma.packagingRule.count({ where: { merchantId: shop.id } })).toBe(0);
  });

  it('removes a product’s packaging rules when the product is deleted', async () => {
    const shop = await merchant('FOOD');
    await service.confirmBusinessType(admin, shop.id, { businessType: 'RESTAURANT' });
    await service.setRules(shop.userId, shop.productId, { items: [{ packagingId: await zanaItem('LID') }] });
    await prisma.product.delete({ where: { id: shop.productId } });
    expect(await prisma.packagingRule.count({ where: { merchantId: shop.id } })).toBe(0);
  });
});
