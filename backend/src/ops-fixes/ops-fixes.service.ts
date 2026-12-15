import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { DeliveryStatus, OrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { OrdersService } from '../merchant/orders.service';

const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];
const DELIVERY_STATUSES = ['REQUESTED', 'COURIER_ASSIGNED', 'PICKED_UP', 'DELIVERED', 'CANCELLED'];
const need = (reason?: string) => {
  const r = String(reason ?? '').trim();
  if (r.length < 5) throw new BadRequestException('REASON_REQUIRED');
  return r.slice(0, 500);
};

// The small set of repairs the operations team may make themselves. Each one
// needs a written reason, goes through the same rules as the normal flow, and
// is written to the audit log with before and after.
@Injectable()
export class OpsFixesService {
  constructor(
    private prisma: PrismaService,
    private gateway: ZanaGateway,
    private deliveries: DeliveriesService,
    private orders: OrdersService,
  ) {}

  private audit(actorId: string, action: string, entityType: string, entityId: string, reason: string, before: unknown, after: unknown) {
    return this.prisma.auditLog.create({
      data: { actorId, action, entityType, entityId, beforeJson: JSON.stringify(before), afterJson: JSON.stringify({ ...(after as object), reason }) },
    });
  }

  async orderStatus(actorId: string, id: string, status: string, reason?: string) {
    const why = need(reason);
    if (!ORDER_STATUSES.includes(status)) throw new BadRequestException('INVALID_STATUS');
    const before = await this.prisma.order.findUnique({ where: { id }, select: { status: true } });
    if (!before) throw new NotFoundException('Order not found');
    if (before.status === status) throw new BadRequestException('ALREADY_IN_THAT_STATUS');
    const result = await this.orders.updateStatus(id, status as OrderStatus, { reason: why, by: 'ADMIN' });
    await this.audit(actorId, 'OPS_ORDER_STATUS', 'ORDER', id, why, { status: before.status }, { status });
    return result;
  }

  async deliveryStatus(actorId: string, id: string, status: string, reason?: string) {
    const why = need(reason);
    if (!DELIVERY_STATUSES.includes(status)) throw new BadRequestException('INVALID_STATUS');
    const before = await this.prisma.delivery.findUnique({ where: { id }, select: { status: true } });
    if (!before) throw new NotFoundException('Delivery not found');
    // assertValidDeliveryTransition inside updateStatus still decides what is a legal move.
    const result = await this.deliveries.updateStatus(id, status as DeliveryStatus);
    await this.audit(actorId, 'OPS_DELIVERY_STATUS', 'DELIVERY', id, why, { status: before.status }, { status });
    return result;
  }

  // Take a delivery from a rider who is offline or stuck and give it to another.
  async reassignDelivery(actorId: string, id: string, driverId: string, reason?: string) {
    const why = need(reason);
    const d = await this.prisma.delivery.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Delivery not found');
    if (!['COURIER_ASSIGNED', 'PICKED_UP'].includes(d.status)) throw new BadRequestException('NOT_REASSIGNABLE');
    if (d.driverId === driverId) throw new BadRequestException('SAME_DRIVER');
    const next = await this.prisma.driver.findUnique({ where: { id: driverId }, include: { user: { select: { id: true } } } });
    if (!next) throw new NotFoundException('Driver not found');
    const prev = d.driverId ? await this.prisma.driver.findUnique({ where: { id: d.driverId }, include: { user: { select: { id: true } } } }) : null;
    const held = await this.prisma.delivery.count({ where: { driverId, status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } } });
    // Conditional on what we read, so two people cannot reassign the same parcel at once.
    const r = await this.prisma.delivery.updateMany({
      where: { id, driverId: d.driverId, status: d.status },
      data: { driverId, status: 'COURIER_ASSIGNED', assignedAt: new Date(), pickedUpAt: null, routeSequence: held + 1 } as any,
    });
    if (r.count !== 1) throw new BadRequestException('CHANGED_MEANWHILE');
    await this.audit(actorId, 'OPS_DELIVERY_REASSIGNED', 'DELIVERY', id, why, { driverId: d.driverId, status: d.status }, { driverId, status: 'COURIER_ASSIGNED' });
    if (next.user?.id) this.gateway.sendToUser(next.user.id, 'delivery:assigned', { deliveryId: id, trackingCode: d.trackingCode, pickupAddress: d.pickupAddress, dropoffAddress: d.dropoffAddress, fee: d.fee, assignedByAdmin: true });
    if (prev?.user?.id) this.gateway.sendToUser(prev.user.id, 'delivery:removed', { deliveryId: id });
    if (d.customerId) this.gateway.sendToUser(d.customerId, 'delivery:status', { deliveryId: id, status: 'COURIER_ASSIGNED', trackingCode: d.trackingCode });
    return this.prisma.delivery.findUnique({ where: { id } });
  }

  async cancelOrder(actorId: string, id: string, reason?: string) {
    const why = need(reason);
    const before = await this.prisma.order.findUnique({ where: { id }, select: { status: true } });
    if (!before) throw new NotFoundException('Order not found');
    const result = await this.orders.cancelOrder(id, why, 'ADMIN');
    await this.audit(actorId, 'OPS_ORDER_CANCELLED', 'ORDER', id, why, { status: before.status }, { status: 'CANCELLED' });
    return result;
  }
}
