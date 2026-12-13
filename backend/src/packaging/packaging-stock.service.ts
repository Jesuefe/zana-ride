import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PackagingMovementType, PackagingRequestStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_PRICE, asObject, optionalText, text, wholeNumber } from './packaging.rules';
import {
  MAX_STOCK_QUANTITY,
  OPEN_REQUESTS,
  inboundQuantity,
  isLow,
  operationKey,
  quantityList,
  requestCap,
} from './packaging-stock.rules';

const WAREHOUSE = 'ZANA';
type Tx = Prisma.TransactionClient;

const REQUEST_VIEW = {
  items: { include: { packaging: { select: { id: true, name: true, sku: true, unit: true } } } },
} as const;

// Zana's stock, each restaurant's stock of it, and the requests that move it.
// Every change writes a movement row in the same transaction.
@Injectable()
export class PackagingStockService {
  constructor(private prisma: PrismaService) {}

  private async restaurantOf(userId: string) {
    const merchant = await this.prisma.merchant.findUnique({ where: { userId } });
    if (!merchant) throw new NotFoundException('MERCHANT_NOT_FOUND');
    if (merchant.businessType !== 'RESTAURANT') throw new ConflictException('ONLY_RESTAURANTS_HOLD_ZANA_STOCK');
    return merchant;
  }

  // Serializable, so two changes computed from the same stock cannot both land.
  private async atomically<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        throw new ConflictException('STOCK_CHANGED_TRY_AGAIN');
      }
      throw error;
    }
  }

  // Changes on-hand by `delta`, refusing to go below zero.
  private async move(
    tx: Tx,
    change: {
      locationKey: string; packagingId: string; delta: number; type: PackagingMovementType; key: string;
      actorId: string; reason?: string | null; unitCost?: number | null; requestId?: string;
    },
  ) {
    const { locationKey, packagingId, delta } = change;
    const merchantId = locationKey === WAREHOUSE ? null : locationKey;
    const where = { locationKey_packagingId: { locationKey, packagingId } };
    await tx.packagingStock.upsert({ where, create: { locationKey, merchantId, packagingId }, update: {} });
    const changed = await tx.packagingStock.updateMany({
      where: { locationKey, packagingId, ...(delta < 0 ? { onHand: { gte: -delta } } : {}) },
      data: { onHand: { increment: delta } },
    });
    if (changed.count !== 1) throw new ConflictException('INSUFFICIENT_STOCK');
    await tx.packagingMovement.create({
      data: {
        locationKey, merchantId, packagingId, quantity: delta, type: change.type, idempotencyKey: change.key,
        actorId: change.actorId, reason: change.reason ?? null, unitCost: change.unitCost ?? null,
        requestId: change.requestId ?? null,
      },
    });
  }

  private async alreadyDone(keyPrefix: string) {
    return (await this.prisma.packagingMovement.count({ where: { idempotencyKey: { startsWith: keyPrefix } } })) > 0;
  }

  private async zanaItem(packagingId: string) {
    const item = await this.prisma.packagingProduct.findFirst({ where: { id: packagingId, ownerKey: WAREHOUSE } });
    if (!item) throw new NotFoundException('PACKAGING_NOT_FOUND');
    return item;
  }

  private audit(tx: Tx, actorId: string, action: string, entityType: string, entityId: string, after: unknown) {
    return tx.auditLog.create({ data: { actorId, action, entityType, entityId, afterJson: JSON.stringify(after) } });
  }

  // ─── Warehouse ────────────────────────────────────────────────────────

  async inventory() {
    const items = await this.prisma.packagingProduct.findMany({
      where: { ownerKey: WAREHOUSE },
      include: { stock: { include: { merchant: { select: { id: true, businessName: true } } } } },
      orderBy: { name: 'asc' },
    });
    // Restaurants appear for what they have preset as well as what they hold,
    // so levels can be set before the first delivery.
    const presets = await this.prisma.packagingRule.findMany({
      where: { merchant: { businessType: 'RESTAURANT' } },
      select: { merchantId: true, packagingId: true, merchant: { select: { id: true, businessName: true } } },
      distinct: ['merchantId', 'packagingId'],
    });
    return items.map((item) => {
      const onHand = item.stock.find((row) => row.locationKey === WAREHOUSE)?.onHand ?? 0;
      const empty = presets
        .filter((p) => p.packagingId === item.id && !item.stock.some((row) => row.merchantId === p.merchantId))
        .map((p) => ({ merchantId: p.merchantId, businessName: p.merchant.businessName, onHand: 0, reserved: 0, minLevel: 0, targetLevel: 0, low: false }));
      return {
        id: item.id, name: item.name, sku: item.sku, unit: item.unit, active: item.active,
        onHand, minStock: item.minStock, low: isLow(onHand, item.minStock),
        restaurants: item.stock
          .filter((row) => row.merchant)
          .map((row) => ({
            merchantId: row.merchantId!, businessName: row.merchant!.businessName, onHand: row.onHand, reserved: row.reserved,
            minLevel: row.minLevel, targetLevel: row.targetLevel, low: isLow(row.onHand - row.reserved, row.minLevel),
          }))
          .concat(empty),
      };
    });
  }

  movements(filter: { locationKey?: string; packagingId?: string }) {
    return this.prisma.packagingMovement.findMany({
      where: { locationKey: filter.locationKey || undefined, packagingId: filter.packagingId || undefined },
      include: { packaging: { select: { name: true, sku: true } }, merchant: { select: { businessName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async receiveStock(actorId: string, body: unknown) {
    const input = asObject(body);
    const key = `receipt:${operationKey(body)}`;
    const item = await this.zanaItem(text(input.packagingId, 'INVALID_PACKAGING_ID', 64));
    const quantity = wholeNumber(input.quantity, 'INVALID_QUANTITY', 1, MAX_STOCK_QUANTITY);
    const unitCost = input.unitCost === undefined ? item.costPrice : wholeNumber(input.unitCost, 'INVALID_COST_PRICE', 0, MAX_PRICE);
    const reason = input.reason === undefined ? null : optionalText(input.reason, 'INVALID_REASON', 200);
    if (await this.alreadyDone(key)) return { duplicate: true };
    await this.atomically(async (tx) => {
      await this.move(tx, { locationKey: WAREHOUSE, packagingId: item.id, delta: quantity, type: 'RECEIVED', key, actorId, reason, unitCost });
      await this.audit(tx, actorId, 'PACKAGING_STOCK_RECEIVED', 'PackagingProduct', item.id, { quantity, unitCost, reason });
    });
    return { duplicate: false };
  }

  // Damage, loss and corrections at the warehouse always need a reason.
  async adjustStock(actorId: string, body: unknown) {
    const input = asObject(body);
    const key = `adjust:${operationKey(body)}`;
    const item = await this.zanaItem(text(input.packagingId, 'INVALID_PACKAGING_ID', 64));
    if (input.type !== 'DAMAGED' && input.type !== 'ADJUSTMENT') throw new BadRequestException('INVALID_TYPE');
    const type: PackagingMovementType = input.type;
    const quantity = wholeNumber(input.quantity, 'INVALID_QUANTITY', -MAX_STOCK_QUANTITY, MAX_STOCK_QUANTITY);
    if (quantity === 0 || (type === 'DAMAGED' && quantity > 0)) throw new BadRequestException('INVALID_QUANTITY');
    const reason = text(input.reason, 'REASON_REQUIRED', 200);
    if (await this.alreadyDone(key)) return { duplicate: true };
    await this.atomically(async (tx) => {
      await this.move(tx, { locationKey: WAREHOUSE, packagingId: item.id, delta: quantity, type, key, actorId, reason });
      await this.audit(tx, actorId, 'PACKAGING_STOCK_ADJUSTED', 'PackagingProduct', item.id, { type, quantity, reason });
    });
    return { duplicate: false };
  }

  async setLevels(actorId: string, body: unknown) {
    const input = asObject(body);
    const merchantId = text(input.merchantId, 'INVALID_MERCHANT_ID', 64);
    const item = await this.zanaItem(text(input.packagingId, 'INVALID_PACKAGING_ID', 64));
    const minLevel = wholeNumber(input.minLevel, 'INVALID_MIN_LEVEL', 0, MAX_STOCK_QUANTITY);
    const targetLevel = wholeNumber(input.targetLevel, 'INVALID_TARGET_LEVEL', 0, MAX_STOCK_QUANTITY);
    if (targetLevel < minLevel) throw new BadRequestException('TARGET_BELOW_MINIMUM');
    const merchant = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { businessType: true } });
    if (merchant?.businessType !== 'RESTAURANT') throw new ConflictException('ONLY_RESTAURANTS_HOLD_ZANA_STOCK');
    return this.atomically(async (tx) => {
      const row = await tx.packagingStock.upsert({
        where: { locationKey_packagingId: { locationKey: merchantId, packagingId: item.id } },
        create: { locationKey: merchantId, merchantId, packagingId: item.id, minLevel, targetLevel },
        update: { minLevel, targetLevel },
      });
      await this.audit(tx, actorId, 'PACKAGING_LEVELS_SET', 'Merchant', merchantId, { packagingId: item.id, minLevel, targetLevel });
      return row;
    });
  }

  async overview() {
    const [inventory, requests] = await Promise.all([
      this.inventory(),
      this.prisma.packagingSupplyRequest.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return {
      lowWarehouse: inventory.filter((item) => item.active && item.low).map(({ restaurants: _, ...item }) => item),
      lowRestaurants: inventory.flatMap((item) =>
        item.restaurants.filter((row) => row.low).map((row) => ({ ...row, packagingId: item.id, name: item.name })),
      ),
      requests: Object.fromEntries(requests.map((row) => [row.status, row._count._all])),
    };
  }

  // ─── Restaurant ───────────────────────────────────────────────────────

  private async inbound(tx: Tx, merchantId: string, excludeRequestId?: string) {
    const items = await tx.packagingSupplyItem.findMany({
      where: {
        request: {
          merchantId, status: { in: [...OPEN_REQUESTS] },
          ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
        },
      },
    });
    const totals = new Map<string, number>();
    for (const item of items) totals.set(item.packagingId, (totals.get(item.packagingId) ?? 0) + inboundQuantity(item));
    return totals;
  }

  // The items a restaurant has preset, plus anything it already holds.
  async restaurantStock(userId: string) {
    const merchant = await this.restaurantOf(userId);
    const [rules, stock, inbound] = await Promise.all([
      this.prisma.packagingRule.findMany({ where: { merchantId: merchant.id }, select: { packagingId: true } }),
      this.prisma.packagingStock.findMany({ where: { merchantId: merchant.id } }),
      this.inbound(this.prisma, merchant.id),
    ]);
    const preset = new Set(rules.map((rule) => rule.packagingId));
    const ids = [...new Set([...preset, ...stock.map((row) => row.packagingId)])];
    const items = await this.prisma.packagingProduct.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, sku: true, unit: true, active: true },
      orderBy: { name: 'asc' },
    });
    return items.map((item) => {
      const row = stock.find((entry) => entry.packagingId === item.id);
      const onHand = row?.onHand ?? 0;
      const reserved = row?.reserved ?? 0;
      const onTheWay = inbound.get(item.id) ?? 0;
      return {
        ...item, preset: preset.has(item.id), onHand, reserved, onTheWay,
        minLevel: row?.minLevel ?? 0, targetLevel: row?.targetLevel ?? 0,
        canRequest: requestCap(row?.targetLevel ?? 0, onHand - reserved, onTheWay),
        low: isLow(onHand - reserved, row?.minLevel ?? 0),
      };
    });
  }

  async restaurantRequests(userId: string) {
    const merchant = await this.restaurantOf(userId);
    return this.prisma.packagingSupplyRequest.findMany({
      where: { merchantId: merchant.id }, include: REQUEST_VIEW, orderBy: { createdAt: 'desc' }, take: 100,
    });
  }

  private async checkCap(tx: Tx, merchantId: string, items: { packagingId: string; quantity: number }[], reason: string | null) {
    const stock = await tx.packagingStock.findMany({ where: { merchantId } });
    const inbound = await this.inbound(tx, merchantId);
    const over = items.filter((item) => {
      const row = stock.find((entry) => entry.packagingId === item.packagingId);
      return item.quantity > requestCap(row?.targetLevel ?? 0, (row?.onHand ?? 0) - (row?.reserved ?? 0), inbound.get(item.packagingId) ?? 0);
    });
    if (over.length && !reason) throw new BadRequestException('OVER_CAP_REASON_REQUIRED');
    return over.length > 0;
  }

  async createRequest(userId: string, body: unknown) {
    const merchant = await this.restaurantOf(userId);
    const input = asObject(body);
    const items = quantityList(body, 'quantity', 1);
    const note = input.note === undefined ? null : optionalText(input.note, 'INVALID_NOTE', 500);
    const reason = input.overCapReason === undefined ? null : optionalText(input.overCapReason, 'INVALID_REASON', 500);
    const submit = input.submit !== false;

    const preset = await this.prisma.packagingRule.findMany({
      where: { merchantId: merchant.id, packaging: { ownerKey: WAREHOUSE, active: true } },
      select: { packagingId: true },
    });
    const allowed = new Set(preset.map((rule) => rule.packagingId));
    if (items.some((item) => !allowed.has(item.packagingId))) throw new BadRequestException('PACKAGING_NOT_PRESET');

    return this.atomically(async (tx) => {
      const over = submit ? await this.checkCap(tx, merchant.id, items, reason) : false;
      const request = await tx.packagingSupplyRequest.create({
        data: {
          merchantId: merchant.id, createdById: userId, note, overCapReason: over || !submit ? reason : null,
          status: submit ? 'SUBMITTED' : 'DRAFT', submittedAt: submit ? new Date() : null,
          items: { create: items.map((item) => ({ packagingId: item.packagingId, requested: item.quantity })) },
        },
        include: REQUEST_VIEW,
      });
      await this.audit(tx, userId, 'PACKAGING_REQUEST_CREATED', 'PackagingSupplyRequest', request.id, { submit, items });
      return request;
    });
  }

  private async ownRequest(tx: Tx, merchantId: string, id: string) {
    const request = await tx.packagingSupplyRequest.findFirst({ where: { id, merchantId }, include: { items: true } });
    if (!request) throw new NotFoundException('REQUEST_NOT_FOUND');
    return request;
  }

  // Moves a request on only if it is still in one of the expected states.
  private async transition(
    tx: Tx,
    id: string,
    from: PackagingRequestStatus[],
    data: Prisma.PackagingSupplyRequestUpdateManyMutationInput,
    actorId: string,
  ) {
    const changed = await tx.packagingSupplyRequest.updateMany({ where: { id, status: { in: from } }, data });
    if (changed.count !== 1) throw new ConflictException('REQUEST_STATE_CHANGED');
    await this.audit(tx, actorId, `PACKAGING_REQUEST_${String(data.status)}`, 'PackagingSupplyRequest', id, data);
  }

  private view(tx: Tx, id: string) {
    return tx.packagingSupplyRequest.findUniqueOrThrow({ where: { id }, include: REQUEST_VIEW });
  }

  async submitRequest(userId: string, id: string, body: unknown) {
    const merchant = await this.restaurantOf(userId);
    const input = body ? asObject(body) : {};
    return this.atomically(async (tx) => {
      const request = await this.ownRequest(tx, merchant.id, id);
      const reason = input.overCapReason === undefined
        ? request.overCapReason
        : optionalText(input.overCapReason, 'INVALID_REASON', 500);
      const over = await this.checkCap(
        tx, merchant.id, request.items.map((item) => ({ packagingId: item.packagingId, quantity: item.requested })), reason,
      );
      await this.transition(tx, id, ['DRAFT'], { status: 'SUBMITTED', submittedAt: new Date(), overCapReason: over ? reason : null }, userId);
      return this.view(tx, id);
    });
  }

  async cancelOwnRequest(userId: string, id: string) {
    const merchant = await this.restaurantOf(userId);
    return this.atomically(async (tx) => {
      await this.ownRequest(tx, merchant.id, id);
      await this.transition(tx, id, ['DRAFT', 'SUBMITTED'], { status: 'CANCELLED' }, userId);
      return this.view(tx, id);
    });
  }

  // `quantity` is what arrived this time; it can arrive in parts.
  async receiveDelivery(userId: string, id: string, body: unknown) {
    const merchant = await this.restaurantOf(userId);
    const arrived = quantityList(body, 'quantity', 0);
    const prefix = `delivery:${id}:${operationKey(body)}:`;
    await this.ownRequest(this.prisma, merchant.id, id);
    if (await this.alreadyDone(prefix)) return this.view(this.prisma, id);

    return this.atomically(async (tx) => {
      const request = await this.ownRequest(tx, merchant.id, id);
      if (!['DISPATCHED', 'PARTIALLY_DELIVERED'].includes(request.status)) throw new ConflictException('REQUEST_STATE_CHANGED');
      for (const line of arrived) {
        const item = request.items.find((entry) => entry.packagingId === line.packagingId);
        if (!item || item.received + line.quantity > item.dispatched) throw new BadRequestException('MORE_THAN_DISPATCHED');
        item.received += line.quantity;
        await tx.packagingSupplyItem.update({ where: { id: item.id }, data: { received: item.received } });
        if (line.quantity) {
          await this.move(tx, {
            locationKey: merchant.id, packagingId: item.packagingId, delta: line.quantity, type: 'RECEIVED',
            key: prefix + item.packagingId, actorId: userId, requestId: id,
          });
        }
      }
      const complete = request.items.every((item) => item.received >= item.dispatched);
      await this.transition(tx, id, ['DISPATCHED', 'PARTIALLY_DELIVERED'], { status: complete ? 'DELIVERED' : 'PARTIALLY_DELIVERED' }, userId);
      return this.view(tx, id);
    });
  }

  // A count replaces the recorded figure; the difference is what was used,
  // lost or mis-recorded since the last one.
  async recordCount(userId: string, body: unknown) {
    const merchant = await this.restaurantOf(userId);
    const counted = quantityList(body, 'counted', 0);
    const prefix = `count:${merchant.id}:${operationKey(body)}:`;
    if (await this.alreadyDone(prefix)) return this.restaurantStock(userId);
    await this.atomically(async (tx) => {
      for (const line of counted) {
        const row = await tx.packagingStock.findUnique({
          where: { locationKey_packagingId: { locationKey: merchant.id, packagingId: line.packagingId } },
        });
        if (!row) throw new BadRequestException('NO_STOCK_RECORD');
        await this.move(tx, {
          locationKey: merchant.id, packagingId: line.packagingId, delta: line.quantity - row.onHand, type: 'COUNT',
          key: prefix + line.packagingId, actorId: userId, reason: `Counted ${line.quantity}, recorded ${row.onHand}`,
        });
      }
    });
    return this.restaurantStock(userId);
  }

  async reportDamaged(userId: string, body: unknown) {
    const merchant = await this.restaurantOf(userId);
    const input = asObject(body);
    const key = `damaged:${merchant.id}:${operationKey(body)}`;
    const packagingId = text(input.packagingId, 'INVALID_PACKAGING_ID', 64);
    const quantity = wholeNumber(input.quantity, 'INVALID_QUANTITY', 1, MAX_STOCK_QUANTITY);
    const reason = text(input.reason, 'REASON_REQUIRED', 200);
    if (!(await this.alreadyDone(key))) {
      await this.atomically((tx) =>
        this.move(tx, { locationKey: merchant.id, packagingId, delta: -quantity, type: 'DAMAGED', key, actorId: userId, reason }),
      );
    }
    return this.restaurantStock(userId);
  }

  // ─── Fulfilment ───────────────────────────────────────────────────────

  listRequests(status?: string) {
    if (status && !(status in PackagingRequestStatus)) throw new BadRequestException('INVALID_STATUS');
    return this.prisma.packagingSupplyRequest.findMany({
      where: status ? { status: status as PackagingRequestStatus } : { status: { not: 'DRAFT' } },
      include: { ...REQUEST_VIEW, merchant: { select: { id: true, businessName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  private async requestById(tx: Tx, id: string) {
    const request = await tx.packagingSupplyRequest.findUnique({ where: { id }, include: { items: true } });
    if (!request) throw new NotFoundException('REQUEST_NOT_FOUND');
    return request;
  }

  // Quantities default to what was asked. Approving less, including zero for
  // one line, is allowed; approving more than asked is not.
  async approve(actorId: string, id: string, body: unknown) {
    const input = body ? asObject(body) : {};
    const changes = input.items === undefined ? [] : quantityList(body, 'approved', 0);
    const note = input.note === undefined ? null : optionalText(input.note, 'INVALID_NOTE', 500);
    return this.atomically(async (tx) => {
      const request = await this.requestById(tx, id);
      if (changes.some((c) => !request.items.some((item) => item.packagingId === c.packagingId))) {
        throw new BadRequestException('ITEM_NOT_IN_REQUEST');
      }
      let total = 0;
      for (const item of request.items) {
        const approved = changes.find((c) => c.packagingId === item.packagingId)?.quantity ?? item.requested;
        if (approved > item.requested) throw new BadRequestException('MORE_THAN_REQUESTED');
        total += approved;
        await tx.packagingSupplyItem.update({ where: { id: item.id }, data: { approved } });
      }
      if (!total) throw new BadRequestException('NOTHING_APPROVED');
      await this.transition(tx, id, ['SUBMITTED'], { status: 'APPROVED', decidedById: actorId, decidedAt: new Date(), decisionNote: note }, actorId);
      return this.view(tx, id);
    });
  }

  async reject(actorId: string, id: string, body: unknown) {
    const note = text(asObject(body).note, 'REASON_REQUIRED', 500);
    return this.atomically(async (tx) => {
      await this.requestById(tx, id);
      await this.transition(tx, id, ['SUBMITTED'], { status: 'REJECTED', decidedById: actorId, decidedAt: new Date(), decisionNote: note }, actorId);
      return this.view(tx, id);
    });
  }

  async prepare(actorId: string, id: string) {
    return this.atomically(async (tx) => {
      await this.requestById(tx, id);
      await this.transition(tx, id, ['APPROVED'], { status: 'PREPARING' }, actorId);
      return this.view(tx, id);
    });
  }

  // Stock leaves the warehouse here, all lines or none.
  async dispatch(actorId: string, id: string) {
    return this.atomically(async (tx) => {
      const request = await this.requestById(tx, id);
      await this.transition(tx, id, ['APPROVED', 'PREPARING'], { status: 'DISPATCHED' }, actorId);
      for (const item of request.items) {
        const quantity = item.approved ?? 0;
        if (!quantity) continue;
        await this.move(tx, {
          locationKey: WAREHOUSE, packagingId: item.packagingId, delta: -quantity, type: 'DISPATCHED',
          key: `dispatch:${id}:${item.packagingId}`, actorId, requestId: id,
        });
        await tx.packagingSupplyItem.update({ where: { id: item.id }, data: { dispatched: quantity } });
      }
      return this.view(tx, id);
    });
  }

  async cancel(actorId: string, id: string, body: unknown) {
    const note = text(asObject(body).note, 'REASON_REQUIRED', 500);
    return this.atomically(async (tx) => {
      await this.requestById(tx, id);
      await this.transition(tx, id, ['SUBMITTED', 'APPROVED', 'PREPARING'], { status: 'CANCELLED', decisionNote: note }, actorId);
      return this.view(tx, id);
    });
  }

  // Ends a part-delivery that will never complete. The shortfall stays visible
  // on the lines (dispatched minus received); returned units go back to stock.
  async closeShort(actorId: string, id: string, body: unknown) {
    const input = asObject(body);
    const note = text(input.note, 'REASON_REQUIRED', 500);
    if (typeof input.returnedToWarehouse !== 'boolean') throw new BadRequestException('INVALID_RETURNED_FLAG');
    return this.atomically(async (tx) => {
      const request = await this.requestById(tx, id);
      await this.transition(tx, id, ['DISPATCHED', 'PARTIALLY_DELIVERED'], { status: 'DELIVERED', decisionNote: `Closed short: ${note}` }, actorId);
      for (const item of request.items) {
        const missing = item.dispatched - item.received;
        if (missing > 0 && input.returnedToWarehouse) {
          await this.move(tx, {
            locationKey: WAREHOUSE, packagingId: item.packagingId, delta: missing, type: 'RETURNED',
            key: `return:${id}:${item.packagingId}`, actorId, requestId: id, reason: note,
          });
        }
      }
      return this.view(tx, id);
    });
  }
}
