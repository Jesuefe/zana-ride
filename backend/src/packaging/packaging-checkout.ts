import { BadRequestException } from '@nestjs/common';
import { PackagingOwner } from '@prisma/client';
import { isUsableItem, setupStatus } from './packaging.rules';

// Packaging in customer orders. Customers are charged only for merchants an
// admin adds to this setting. A merchant confirmed as RETAIL must also have its
// packaging set up before it can take orders, charged or not.
export const CHECKOUT_SETTING = 'PACKAGING_CHECKOUT';

export type PackagingLine = {
  packagingId: string; name: string; quantity: number; unitPrice: number; unitCost: number | null;
  lineTotal: number; owner: PackagingOwner; mandatory: boolean;
};

export type PackagingPlan = {
  enabled: boolean;
  lines: PackagingLine[];
  optional: { packagingId: string; name: string; unitPrice: number; quantity: number; selected: boolean }[];
  total: number;
};

export async function chargingMerchantIds(db: any): Promise<string[]> {
  const row = await db.financeSetting.findUnique({ where: { key: CHECKOUT_SETTING } });
  const ids = (row?.value as { merchantIds?: unknown } | undefined)?.merchantIds;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

const none = (): PackagingPlan => ({ enabled: false, lines: [], optional: [], total: 0 });

/** What packaging this order needs and costs. The quote and the order both use it. */
export async function planPackaging(
  db: any,
  merchantId: string,
  items: { productId: string; quantity: number }[],
  selectedOptional: string[] = [],
): Promise<PackagingPlan> {
  const charging = (await chargingMerchantIds(db)).includes(merchantId);
  const merchant = await db.merchant.findUnique({ where: { id: merchantId }, select: { id: true, businessType: true } });
  if (!merchant?.businessType || (!charging && merchant.businessType !== 'RETAIL')) return none();

  const rules = await db.packagingRule.findMany({ where: { merchantId }, include: { packaging: true } });
  const ordered = items.map((item) => ({ id: item.productId, name: item.productId }));
  if (!setupStatus(merchant, ordered, rules).configured) {
    throw new BadRequestException('MERCHANT_PACKAGING_NOT_CONFIGURED');
  }
  if (!charging) return none();

  // A required item that was switched off or lost its price must not just drop
  // out of the order.
  const orderedIds = new Set(items.map((item) => item.productId));
  const missing = rules.find((rule: any) => rule.mandatory
    && (rule.productId === null || orderedIds.has(rule.productId))
    && !isUsableItem(rule.packaging, merchant));
  if (missing) throw new BadRequestException(`PACKAGING_UNAVAILABLE:${missing.packaging.name}`);
  const usable = rules.filter((rule: any) => isUsableItem(rule.packaging, merchant));

  const wanted = new Map<string, { item: any; quantity: number; mandatory: boolean }>();
  const want = (rule: any, quantity: number) => {
    const key = `${rule.packagingId}:${rule.mandatory}`;
    const entry = wanted.get(key) ?? { item: rule.packaging, quantity: 0, mandatory: rule.mandatory };
    entry.quantity += quantity;
    wanted.set(key, entry);
  };
  const onProducts = new Set<string>();
  for (const item of items) {
    for (const rule of usable.filter((r: any) => r.productId === item.productId)) {
      want(rule, rule.quantity * item.quantity);
      onProducts.add(rule.packagingId);
    }
  }
  // Packaging already charged for a product is not charged again for the order.
  for (const rule of usable.filter((r: any) => r.productId === null && !onProducts.has(r.packagingId))) {
    want(rule, rule.quantity);
  }

  const plan: PackagingPlan = { enabled: true, lines: [], optional: [], total: 0 };
  const selected = new Set(selectedOptional);
  for (const [, { item, quantity, mandatory }] of wanted) {
    if (!mandatory) {
      plan.optional.push({ packagingId: item.id, name: item.name, unitPrice: item.price, quantity, selected: selected.has(item.id) });
      if (!selected.has(item.id)) continue;
    }
    plan.lines.push({
      packagingId: item.id, name: item.name, quantity, unitPrice: item.price, unitCost: item.costPrice ?? null,
      lineTotal: item.price * quantity, owner: merchant.businessType === 'RESTAURANT' ? 'ZANA' : 'MERCHANT', mandatory,
    });
  }
  plan.total = plan.lines.reduce((sum, line) => sum + line.lineTotal, 0);

  // A restaurant cannot sell what it has no container for. Items it has never
  // received from Zana are not tracked yet, so they do not block.
  if (merchant.businessType === 'RESTAURANT') {
    const need = totals(plan.lines);
    const stock = await db.packagingStock.findMany({ where: { locationKey: merchantId, packagingId: { in: [...need.keys()] } } });
    for (const row of stock) {
      if (row.onHand - row.reserved < need.get(row.packagingId)!) {
        const name = plan.lines.find((line) => line.packagingId === row.packagingId)!.name;
        throw new BadRequestException(`PACKAGING_OUT_OF_STOCK:${name}`);
      }
    }
  }
  return plan;
}

function totals(lines: { packagingId: string; quantity: number }[]) {
  const sum = new Map<string, number>();
  for (const line of lines) sum.set(line.packagingId, (sum.get(line.packagingId) ?? 0) + line.quantity);
  return sum;
}

const key = (orderId: string, action: 'reserve' | 'release' | 'use', packagingId: string) =>
  `order:${orderId}:${action}:${packagingId}`;

// Writes the movement only if it is new, so a repeat changes nothing.
async function once(tx: any, data: {
  locationKey: string; packagingId: string; orderId: string; quantity: number;
  type: 'RESERVED' | 'RELEASED' | 'USED'; idempotencyKey: string; actorId?: string;
}): Promise<boolean> {
  const written = await tx.packagingMovement.createMany({
    data: [{ ...data, merchantId: data.locationKey }],
    skipDuplicates: true,
  });
  return written.count === 1;
}

/** Hold a restaurant's stock for an order. Call inside the order transaction. */
export async function reservePackaging(tx: any, merchantId: string, orderId: string, lines: PackagingLine[]) {
  for (const [packagingId, quantity] of totals(lines.filter((line) => line.owner === 'ZANA'))) {
    const held = await tx.$executeRaw`
      UPDATE "PackagingStock" SET "reserved" = "reserved" + ${quantity}, "updatedAt" = now()
      WHERE "locationKey" = ${merchantId} AND "packagingId" = ${packagingId} AND "onHand" - "reserved" >= ${quantity}`;
    if (held !== 1) {
      const tracked = await tx.packagingStock.count({ where: { locationKey: merchantId, packagingId } });
      if (!tracked) continue;
      const name = lines.find((line) => line.packagingId === packagingId)!.name;
      throw new BadRequestException(`PACKAGING_OUT_OF_STOCK:${name}`);
    }
    await once(tx, {
      locationKey: merchantId, packagingId, orderId, quantity, type: 'RESERVED',
      idempotencyKey: key(orderId, 'reserve', packagingId),
    });
  }
}

const movementsOf = (tx: any, orderId: string) => tx.packagingMovement.findMany({ where: { orderId } });

/** Give back stock held for an order that will not happen. Safe to repeat. */
export async function releasePackaging(tx: any, orderId: string) {
  const movements = await movementsOf(tx, orderId);
  for (const held of movements.filter((m: any) => m.type === 'RESERVED')) {
    const { locationKey, packagingId, quantity } = held;
    if (movements.some((m: any) => m.type === 'USED' && m.packagingId === packagingId)) continue;
    const fresh = await once(tx, {
      locationKey, packagingId, orderId, quantity, type: 'RELEASED',
      idempotencyKey: key(orderId, 'release', packagingId),
    });
    if (!fresh) continue;
    await tx.$executeRaw`
      UPDATE "PackagingStock" SET "reserved" = GREATEST("reserved" - ${quantity}, 0), "updatedAt" = now()
      WHERE "locationKey" = ${locationKey} AND "packagingId" = ${packagingId}`;
  }
}

/**
 * On delivery: take the stock used and record who earned what. Returns the part
 * of the order total that is Zana's packaging money. Safe to repeat.
 */
export async function settlePackaging(tx: any, order: { id: string; merchantId: string | null }): Promise<number> {
  if (!order.merchantId) return 0;
  const lines = await tx.orderPackagingLine.findMany({ where: { orderId: order.id } });
  if (!lines.length) return 0;
  const merchantId = order.merchantId;
  const movements = await movementsOf(tx, order.id);

  for (const [packagingId, quantity] of totals(lines.filter((line: any) => line.owner === 'ZANA'))) {
    const tracked = await tx.packagingStock.count({ where: { locationKey: merchantId, packagingId } });
    if (!tracked) continue;
    const fresh = await once(tx, {
      locationKey: merchantId, packagingId, orderId: order.id, quantity: -quantity, type: 'USED',
      idempotencyKey: key(order.id, 'use', packagingId),
    });
    if (!fresh) continue;
    const reservation = movements.filter((m: any) => m.packagingId === packagingId);
    const stillHeld = reservation.some((m: any) => m.type === 'RESERVED') && !reservation.some((m: any) => m.type === 'RELEASED')
      ? quantity : 0;
    await tx.$executeRaw`
      UPDATE "PackagingStock"
      SET "onHand" = GREATEST("onHand" - ${quantity}, 0), "reserved" = GREATEST("reserved" - ${stillHeld}, 0), "updatedAt" = now()
      WHERE "locationKey" = ${merchantId} AND "packagingId" = ${packagingId}`;
  }

  await tx.packagingTransaction.createMany({
    data: lines.flatMap((line: any) => {
      const base = { orderId: order.id, lineId: line.id, merchantId };
      const sale = { ...base, type: 'SALE', beneficiary: line.owner, amount: line.lineTotal, idempotencyKey: `sale:${line.id}` };
      if (line.owner !== 'ZANA' || line.unitCost === null) return [sale];
      return [sale, { ...base, type: 'COST', beneficiary: 'ZANA', amount: line.unitCost * line.quantity, idempotencyKey: `cost:${line.id}` }];
    }),
    skipDuplicates: true,
  });

  return lines.filter((line: any) => line.owner === 'ZANA').reduce((sum: number, line: any) => sum + line.lineTotal, 0);
}

/** Orders never paid for keep holding stock until this gives it back. */
export async function releaseUnpaidPackaging(db: any, now = new Date()) {
  const held = await db.packagingMovement.findMany({
    where: {
      type: 'RESERVED', orderId: { not: null },
      createdAt: { lt: new Date(now.getTime() - 2 * 60 * 60_000), gte: new Date(now.getTime() - 7 * 24 * 60 * 60_000) },
    },
    select: { orderId: true },
  });
  if (!held.length) return;
  const unpaid = await db.order.findMany({
    where: { id: { in: [...new Set(held.map((m: any) => m.orderId))] }, paid: false },
    select: { id: true },
  });
  for (const order of unpaid) await db.$transaction((tx: any) => releasePackaging(tx, order.id));
}
