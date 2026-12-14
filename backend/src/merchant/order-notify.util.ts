import type { PrismaService } from '../prisma/prisma.service';
import type { ZanaGateway } from '../gateway/zana.gateway';
import type { PushService } from '../push/push.service';

/** Tells the shop (or the market's agents) and admins that a paid order has arrived. */
export async function notifyOrderPlaced(prisma: PrismaService, gateway: ZanaGateway, orderId: string, push?: PushService) {
  try {
    const o = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!o) return;
    const payload = { orderId: o.id, trackingCode: (o as any).trackingCode, total: o.total, itemCount: o.items.length };
    if (o.marketId) {
      const agents = await prisma.agent.findMany({ where: { marketId: o.marketId, active: true }, select: { userId: true } });
      for (const a of agents) gateway.sendToUser(a.userId, 'order:new', payload);
    } else if (o.merchantId) {
      const merchant = await prisma.merchant.findUnique({ where: { id: o.merchantId }, select: { userId: true } });
      if (merchant?.userId) {
        gateway.sendToUser(merchant.userId, 'order:new', payload);
        // Phone push so a locked or closed app still rings the shop: data-only, high priority, so the
        // merchant app's own service raises a looping full-screen alert (2 min). Apps with no Firebase
        // simply have no token.
        push?.sendCallToUser(merchant.userId, {
          type: 'order_alert',
          orderId: o.id,
          title: 'New order',
          body: `${o.items.length} item${o.items.length === 1 ? '' : 's'} · ${o.total.toLocaleString()} RWF`,
        }, 120).catch(() => {});
      }
    }
    const admins = await prisma.user.findMany({ where: { role: 'ADMIN' as any }, select: { id: true } });
    for (const a of admins) gateway.sendToUser(a.id, 'order:new', payload);
  } catch (e: any) {
    console.error('[ORDER] New order notify failed:', e?.message);
  }
}
