jest.mock('../deliveries/deliveries.service', () => ({ DeliveriesService: class {} }));
jest.mock('../merchant/orders.service', () => ({ OrdersService: class {} }));
jest.mock('../gateway/zana.gateway', () => ({ ZanaGateway: class {} }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
import { BadRequestException } from '@nestjs/common';
import { OpsFixesService } from './ops-fixes.service';

function make(over: any = {}) {
  const prisma: any = {
    order: { findUnique: jest.fn(async () => ({ status: 'PREPARING' })) },
    delivery: {
      findUnique: jest.fn(async () => ({ id: 'd1', status: 'PICKED_UP', driverId: 'old', trackingCode: 'T1', customerId: 'c1' })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      count: jest.fn(async () => 0),
    },
    driver: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id, user: { id: 'u-' + where.id } })) },
    auditLog: { create: jest.fn(async () => ({})) },
    ...over,
  };
  const gateway: any = { sendToUser: jest.fn() };
  const deliveries: any = { updateStatus: jest.fn(async () => ({ ok: true })) };
  const orders: any = { updateStatus: jest.fn(async () => ({ ok: true })), cancelOrder: jest.fn(async () => ({ ok: true })) };
  return { svc: new OpsFixesService(prisma, gateway, deliveries, orders), prisma, gateway, deliveries, orders };
}

describe('OpsFixesService', () => {
  it('refuses every fix without a written reason', async () => {
    const { svc } = make();
    await expect(svc.orderStatus('a', 'o1', 'READY_FOR_PICKUP', '')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.cancelOrder('a', 'o1', 'no')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.deliveryStatus('a', 'd1', 'DELIVERED', undefined)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.reassignDelivery('a', 'd1', 'new', ' ')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('changes an order status through the normal rules and writes an audit row', async () => {
    const { svc, orders, prisma } = make();
    await svc.orderStatus('actor', 'o1', 'READY_FOR_PICKUP', 'Merchant forgot to tap ready');
    expect(orders.updateStatus).toHaveBeenCalledWith('o1', 'READY_FOR_PICKUP', { reason: 'Merchant forgot to tap ready', by: 'ADMIN' });
    const row = prisma.auditLog.create.mock.calls[0][0].data;
    expect(row.action).toBe('OPS_ORDER_STATUS');
    expect(JSON.parse(row.beforeJson)).toEqual({ status: 'PREPARING' });
    expect(JSON.parse(row.afterJson).reason).toBe('Merchant forgot to tap ready');
  });

  it('rejects an unknown status and a no-op change', async () => {
    const { svc } = make();
    await expect(svc.orderStatus('a', 'o1', 'NOPE', 'valid reason')).rejects.toThrow('INVALID_STATUS');
    await expect(svc.orderStatus('a', 'o1', 'PREPARING', 'valid reason')).rejects.toThrow('ALREADY_IN_THAT_STATUS');
  });

  it('reassigns an offline rider\'s parcel, tells both riders and the customer, and audits it', async () => {
    const { svc, prisma, gateway } = make();
    await svc.reassignDelivery('actor', 'd1', 'new', 'Rider offline for 40 minutes');
    expect(prisma.delivery.updateMany.mock.calls[0][0].where).toEqual({ id: 'd1', driverId: 'old', status: 'PICKED_UP' });
    expect(prisma.delivery.updateMany.mock.calls[0][0].data.status).toBe('COURIER_ASSIGNED');
    expect(gateway.sendToUser).toHaveBeenCalledWith('u-new', 'delivery:assigned', expect.anything());
    expect(gateway.sendToUser).toHaveBeenCalledWith('u-old', 'delivery:removed', expect.anything());
    expect(gateway.sendToUser).toHaveBeenCalledWith('c1', 'delivery:status', expect.anything());
    expect(prisma.auditLog.create.mock.calls[0][0].data.action).toBe('OPS_DELIVERY_REASSIGNED');
  });

  it('will not reassign a finished delivery, the same rider, or one that changed meanwhile', async () => {
    let m = make({ delivery: { findUnique: jest.fn(async () => ({ id: 'd1', status: 'DELIVERED', driverId: 'old' })), updateMany: jest.fn(), count: jest.fn() } });
    await expect(m.svc.reassignDelivery('a', 'd1', 'new', 'valid reason')).rejects.toThrow('NOT_REASSIGNABLE');
    m = make();
    await expect(m.svc.reassignDelivery('a', 'd1', 'old', 'valid reason')).rejects.toThrow('SAME_DRIVER');
    m = make();
    m.prisma.delivery.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(m.svc.reassignDelivery('a', 'd1', 'new', 'valid reason')).rejects.toThrow('CHANGED_MEANWHILE');
    expect(m.prisma.auditLog.create).not.toHaveBeenCalled();
  });
});
