import type { PrismaService } from '../prisma/prisma.service';
import type { ZanaGateway } from '../gateway/zana.gateway';

/** Tells the shop (or the market's agents) and admins that a paid order has arrived. */
export async function notifyOrderPlaced(prisma: PrismaService, gateway: ZanaGateway, orderId: string) {
  try {
    const o = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!o) return;
    const payload = { orderId: o.id, trackingCode: (o as any).trackingCode, total: o.total, itemCount: o.items.length };
    if (o.marketId) {
      const agents = await prisma.agent.findMany({ where: { marketId: o.marketId, active: true }, select: { userId: true } });
      for (const a of agents) gateway.sendToUser(a.userId, 'order:new', payload);
    } else if (o.merchantId) {
      const merchant = await prisma.merchant.findUnique({ where: { id: o.merchantId }, select: { userId: true } });
      if (merchant?.userId) gateway.sendToUser(merchant.userId, 'order:new', payload);
    }
    const admins = await prisma.user.findMany({ where: { role: 'ADMIN' as any }, select: { id: true } });
    for (const a of admins) gateway.sendToUser(a.id, 'order:new', payload);
  } catch (e: any) {
    console.error('[ORDER] New order notify failed:', e?.message);
  }
}
