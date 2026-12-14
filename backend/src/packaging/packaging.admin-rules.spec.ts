import { PackagingService } from './packaging.service';

function setup(existing: any = null) {
  const prisma: any = {
    merchant: { findUnique: jest.fn().mockResolvedValue({ id: 'm1', merchantType: 'RESTAURANT' }) },
    product: { findFirst: jest.fn().mockResolvedValue({ id: 'p1' }) },
    packagingProduct: { findFirst: jest.fn().mockResolvedValue({ id: 'c1' }) },
    packagingRule: {
      findFirst: jest.fn().mockResolvedValue(existing),
      create: jest.fn(), update: jest.fn(),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  return { prisma, svc: new PackagingService(prisma, {} as any, {} as any) };
}

describe('admin container assignment', () => {
  const body = { scope: 'ITEM', productId: 'p1', packagingProductId: 'c1', quantityPer: 2 };

  it('assigns a container to the merchant product', async () => {
    const { svc, prisma } = setup();
    await svc.adminSaveRule('m1', body);
    expect(prisma.packagingRule.create.mock.calls[0][0].data).toMatchObject({ merchantId: 'm1', productId: 'p1', packagingProductId: 'c1', quantityPer: 2 });
  });

  it('updates instead of charging twice', async () => {
    const { svc, prisma } = setup({ id: 'r1' });
    await svc.adminSaveRule('m1', body);
    expect(prisma.packagingRule.create).not.toHaveBeenCalled();
    expect(prisma.packagingRule.update.mock.calls[0][0].where).toEqual({ id: 'r1' });
  });

  it("will not remove another shop's rule", async () => {
    const { svc } = setup();
    await expect(svc.adminDeleteRule('m1', 'other')).rejects.toThrow('RULE_NOT_FOUND');
  });
});
