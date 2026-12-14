import { MerchantService } from './merchant.service';

function setup() {
  const prisma: any = {
    merchant: { findUnique: jest.fn().mockResolvedValue({ id: 'm1', category: 'FOOD' }) },
    product: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'p1', ...data })),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'p1', ...data })),
      findFirst: jest.fn().mockResolvedValue({ id: 'p1', merchantId: 'm1' }),
    },
  };
  return { prisma, service: new MerchantService({ uploadImage: jest.fn() } as any, prisma) };
}

describe('admin product upload', () => {
  it('creates an approved product in the shop category', async () => {
    const { service, prisma } = setup();
    const p: any = await service.adminCreateProduct('m1', { name: ' Jollof ', price: 3500, stock: 10 });
    expect(prisma.product.create.mock.calls[0][0].data).toMatchObject({ merchantId: 'm1', name: 'Jollof', category: 'FOOD', stock: 10 });
    expect(p.status).toBe('APPROVED');
  });

  it('rejects a missing name or bad price', async () => {
    const { service, prisma } = setup();
    await expect(service.adminCreateProduct('m1', { name: '', price: 100 })).rejects.toThrow('PRODUCT_NAME_REQUIRED');
    await expect(service.adminCreateProduct('m1', { name: 'x', price: 2.5 })).rejects.toThrow('INVALID_PRICE');
    expect(prisma.product.create).not.toHaveBeenCalled();
  });

  it('edits only allowed fields', async () => {
    const { service, prisma } = setup();
    await service.adminUpdateProduct('m1', 'p1', { price: 4000, merchantId: 'other', status: 'PENDING' } as any);
    expect(prisma.product.update.mock.calls[0][0].data).toEqual({ price: 4000 });
  });

  it("will not edit another shop's product", async () => {
    const { service, prisma } = setup();
    prisma.product.findFirst.mockResolvedValue(null);
    await expect(service.adminUpdateProduct('m2', 'p1', { price: 1 })).rejects.toThrow('Product not found');
  });
});
