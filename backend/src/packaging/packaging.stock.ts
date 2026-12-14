// Per-merchant packaging position, derived from facts that never change after the fact:
//   received = boxes Zana delivered (MerchantPackagingStock.quantity only ever grows on fulfilment)
//   used     = boxes charged on the merchant's orders (OrderPackagingLine, ZANA-owned, order not cancelled)
//   left     = received - used
// Orders are never blocked by low stock; this only reports the position.

export const LOW_STOCK_AT = 10;

export type PackagingStockRow = {
  packagingProductId: string; name: string; imageUrl: string | null; unitPrice: number;
  received: number; used: number; left: number; inTransit: number; low: boolean; out: boolean; attachedTo: string[];
};

export async function merchantPackagingPosition(prisma: any, merchantId: string): Promise<{ merchantType: string; rows: PackagingStockRow[]; lowCount: number }> {
  const merchant = await prisma.merchant.findUnique({ where: { id: merchantId }, select: { merchantType: true } });
  const [stock, rules, usedAgg, transit] = await Promise.all([
    prisma.merchantPackagingStock.findMany({ where: { merchantId }, include: { packagingProduct: true } }),
    prisma.packagingRule.findMany({ where: { merchantId, enabled: true, packagingProductId: { not: null } }, include: { packagingProduct: true, product: { select: { name: true } } } }),
    prisma.orderPackagingLine.groupBy({
      by: ['packagingProductId'],
      where: { revenueOwner: 'ZANA', packagingProductId: { not: null }, order: { merchantId, status: { not: 'CANCELLED' } } },
      _sum: { quantity: true },
    }),
    prisma.packagingSupplyRequestItem.findMany({ where: { request: { merchantId, status: 'OUT_FOR_DELIVERY' } }, include: { packagingProduct: true } }),
  ]);
  const used = new Map<string, number>(usedAgg.map((u: any) => [u.packagingProductId, u._sum.quantity ?? 0]));
  const map = new Map<string, PackagingStockRow>();
  const ensure = (p: any) => {
    if (!map.has(p.id)) map.set(p.id, { packagingProductId: p.id, name: p.name, imageUrl: p.imageUrl ?? null, unitPrice: p.unitPrice, received: 0, used: used.get(p.id) ?? 0, left: 0, inTransit: 0, low: false, out: false, attachedTo: [] });
    return map.get(p.id)!;
  };
  for (const s of stock) ensure(s.packagingProduct).received = s.quantity;
  for (const t of transit) ensure(t.packagingProduct).inTransit += t.quantity;
  for (const r of rules) {
    const row = ensure(r.packagingProduct);
    row.attachedTo.push(r.scope === 'ORDER' ? 'Every order' : (r.product?.name ?? 'Dish'));
  }
  const rows = [...map.values()].map(r => {
    const left = r.received - r.used;
    return { ...r, left, out: left <= 0, low: left > 0 && left <= LOW_STOCK_AT };
  }).sort((a, b) => a.left - b.left || a.name.localeCompare(b.name));
  return { merchantType: merchant?.merchantType ?? 'RESTAURANT', rows, lowCount: rows.filter(r => r.low || r.out).length };
}

/** Every restaurant that uses Zana packaging, with its position - for the admin "who needs a refill" view. */
export async function allMerchantPackaging(prisma: any) {
  const merchants = await prisma.merchant.findMany({
    where: { merchantType: 'RESTAURANT', OR: [{ packagingRules: { some: {} } }, { packagingStock: { some: {} } }] },
    select: { id: true, businessName: true, branch: true, packagingMaxHold: true },
    orderBy: { businessName: 'asc' },
  });
  const out: any[] = [];
  for (const m of merchants) {
    const pos = await merchantPackagingPosition(prisma, m.id);
    out.push({ merchantId: m.id, businessName: m.businessName, branch: m.branch, maxHold: m.packagingMaxHold ?? DEFAULT_MAX_HOLD, customMaxHold: m.packagingMaxHold != null, lowCount: pos.lowCount, rows: pos.rows });
  }
  return out.sort((a, b) => b.lowCount - a.lowCount || a.businessName.localeCompare(b.businessName));
}

export const DEFAULT_MAX_HOLD = 50;

/** How many more of each box this merchant may request right now (cap minus what they hold, are being sent, or have asked for). */
export async function merchantCapacity(prisma: any, merchantId: string): Promise<{ maxHold: number; perBox: Record<string, number> }> {
  const m = await prisma.merchant.findUnique({ where: { id: merchantId }, select: { packagingMaxHold: true } });
  const maxHold = m?.packagingMaxHold ?? DEFAULT_MAX_HOLD;
  const [pos, open] = await Promise.all([
    merchantPackagingPosition(prisma, merchantId),
    prisma.packagingSupplyRequestItem.findMany({ where: { request: { merchantId, status: { in: ['PENDING', 'APPROVED'] } } }, select: { packagingProductId: true, quantity: true, approvedQty: true } }),
  ]);
  const holding = new Map<string, number>();
  for (const r of pos.rows) holding.set(r.packagingProductId, Math.max(0, r.left) + r.inTransit);
  for (const o of open) holding.set(o.packagingProductId, (holding.get(o.packagingProductId) ?? 0) + (o.approvedQty ?? o.quantity));
  const perBox: Record<string, number> = {};
  for (const [id, h] of holding) perBox[id] = Math.max(0, maxHold - h);
  return { maxHold, perBox };
}
