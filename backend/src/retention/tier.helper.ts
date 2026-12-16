import { DEFAULT_TIERS, TierConfig, mergeTierConfig, progressOf } from './tier.rules';

// Works with the shared Prisma client; kept free of Nest so any service can call it.
export async function tierConfig(prisma: any): Promise<TierConfig> {
  try { const row = await prisma.supportConfig.findUnique({ where: { key: 'tiers' } }); return mergeTierConfig(row ? JSON.parse(row.value) : null); } catch { return DEFAULT_TIERS; }
}
export async function completedLast90Days(prisma: any, userId: string): Promise<number> {
  const since = new Date(Date.now() - 90 * 86400_000);
  const [t, o, d] = await Promise.all([
    prisma.trip.count({ where: { customerId: userId, status: 'RIDE_COMPLETED', requestedAt: { gte: since } } }),
    prisma.order.count({ where: { customerId: userId, status: 'DELIVERED', createdAt: { gte: since } } }),
    prisma.delivery.count({ where: { customerId: userId, orderId: null, status: 'DELIVERED', createdAt: { gte: since } } }),
  ]);
  return t + o + d;
}
export async function tierFor(prisma: any, userId: string) {
  const [cfg, n] = await Promise.all([tierConfig(prisma), completedLast90Days(prisma, userId)]);
  return { cfg, ...progressOf(n, cfg) };
}
