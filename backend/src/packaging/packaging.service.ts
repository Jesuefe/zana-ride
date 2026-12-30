import { merchantPackagingPosition, allMerchantPackaging, merchantCapacity, DEFAULT_MAX_HOLD } from './packaging.stock';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { quotePackaging } from './packaging.quote';
import { StorageService } from '../deliveries/storage.service';
import { PushService } from '../push/push.service';
import { randomInt, randomUUID } from 'crypto';

const CATEGORIES = ['FOOD_CONTAINER', 'TAKEAWAY_BOWL', 'PAPER_BAG', 'PLASTIC_BAG', 'CUP_BEVERAGE', 'CUTLERY', 'FOOD_WRAPPING', 'ACCESSORY'];
const int = (v: unknown, name: string, min = 0) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min) throw new BadRequestException(`INVALID_${name.toUpperCase()}`);
  return n;
};

@Injectable()
export class PackagingService {
  constructor(private prisma: PrismaService, private storage: StorageService, private push: PushService) {}

  private async storeImage(b: any): Promise<string | undefined> {
    if (!b?.imageBase64) return undefined;
    const data = String(b.imageBase64);
    const url = await this.storage.uploadImage(data, 'packaging');
    if (url) return url;
    // No CDN storage configured: keep a small thumbnail inline. The catalog is tiny, so this is fine.
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(data) || data.length > 260_000) throw new BadRequestException('IMAGE_TOO_LARGE');
    return data;
  }

  private async merchantOf(userId: string) {
    const m = await this.prisma.merchant.findUnique({ where: { userId }, select: { id: true, merchantType: true } });
    if (!m) throw new NotFoundException('MERCHANT_NOT_FOUND');
    return m;
  }

  // ── Customer ─────────────────────────────────────────────────────────────
  async quote(merchantId: string, items: { productId: string; quantity: number }[]) {
    if (!merchantId || !Array.isArray(items) || !items.length) throw new BadRequestException('ITEMS_REQUIRED');
    const products = await this.prisma.product.findMany({ where: { id: { in: items.map(i => i.productId) }, merchantId }, select: { id: true, name: true } });
    const q = await quotePackaging(this.prisma, merchantId, items.map(i => ({ productId: i.productId, quantity: Number(i.quantity), productName: products.find(p => p.id === i.productId)?.name })));
    return { total: q.total, lines: q.lines.map(l => ({ name: l.name, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.lineTotal })) };
  }

  // ── Merchant ─────────────────────────────────────────────────────────────
  async myOverview(userId: string) {
    const m = await this.merchantOf(userId);
    const [rules, stock, requests, products] = await Promise.all([
      this.prisma.packagingRule.findMany({ where: { merchantId: m.id }, include: { packagingProduct: { select: { id: true, name: true, imageUrl: true, unitPrice: true, category: true } }, product: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.merchantPackagingStock.findMany({ where: { merchantId: m.id }, include: { packagingProduct: { select: { id: true, name: true, imageUrl: true, unitPrice: true, category: true } } } }),
      this.prisma.packagingSupplyRequest.findMany({ where: { merchantId: m.id }, include: { items: { include: { packagingProduct: { select: { id: true, name: true, imageUrl: true, unitPrice: true, category: true } } } } }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.product.findMany({ where: { merchantId: m.id }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    const position = await merchantPackagingPosition(this.prisma, m.id);
    // The handover code belongs to the courier, never to the merchant.
    const safeRequests = requests.map(({ handoverCode, codeAttempts, expenseId, deliveryFee, dispatchedById, decidedById, ...r }: any) => r);
    const capacity = await merchantCapacity(this.prisma, m.id);
    return { merchantType: m.merchantType, rules, stock, requests: safeRequests, products, position, capacity };
  }

  async adminMerchantStock() { return allMerchantPackaging(this.prisma); }

  async catalogForMerchant(userId: string) {
    const m = await this.merchantOf(userId);
    if (m.merchantType !== 'RESTAURANT') throw new ForbiddenException('CATALOG_FOR_RESTAURANTS_ONLY');
    return this.prisma.packagingProduct.findMany({
      where: { active: true, restaurantEligible: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, description: true, category: true, imageUrl: true, unitPrice: true, minSupplyQty: true },
    });
  }

  async saveRule(userId: string, body: any) {
    return this.saveRuleFor(await this.merchantOf(userId), body);
  }

  // ── Admin assigning containers for a merchant ───────────────────────────
  private async merchantById(id: string) {
    const m = await this.prisma.merchant.findUnique({ where: { id }, select: { id: true, merchantType: true } });
    if (!m) throw new NotFoundException('MERCHANT_NOT_FOUND');
    return m;
  }

  async adminRules(merchantId: string) {
    const m = await this.merchantById(merchantId);
    const [rules, catalog] = await Promise.all([
      this.prisma.packagingRule.findMany({ where: { merchantId: m.id }, include: { packagingProduct: true }, orderBy: { createdAt: 'asc' } }),
      m.merchantType === 'RESTAURANT'
        ? this.prisma.packagingProduct.findMany({ where: { active: true, restaurantEligible: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }], select: { id: true, name: true, unitPrice: true } })
        : Promise.resolve([]),
    ]);
    return { merchantType: m.merchantType, rules, catalog };
  }

  async adminSaveRule(merchantId: string, body: any) {
    return this.saveRuleFor(await this.merchantById(merchantId), body);
  }

  async adminDeleteRule(merchantId: string, id: string) {
    const r = await this.prisma.packagingRule.deleteMany({ where: { id, merchantId } });
    if (!r.count) throw new NotFoundException('RULE_NOT_FOUND');
    return { ok: true };
  }

  private async saveRuleFor(m: { id: string; merchantType: string }, body: any) {
    const scope = body?.scope === 'ORDER' ? 'ORDER' : body?.scope === 'ITEM' ? 'ITEM' : null;
    if (!scope) throw new BadRequestException('INVALID_SCOPE');
    const quantityPer = int(body.quantityPer ?? 1, 'quantity', 1);
    const data: any = { merchantId: m.id, scope, quantityPer, enabled: body.enabled !== false, productId: null, packagingProductId: null, customName: null, customUnitPrice: null };
    if (scope === 'ITEM') {
      const p = await this.prisma.product.findFirst({ where: { id: String(body.productId ?? ''), merchantId: m.id }, select: { id: true } });
      if (!p) throw new BadRequestException('PRODUCT_NOT_FOUND');
      data.productId = p.id;
    }
    if (m.merchantType === 'RESTAURANT') {
      const pp = await this.prisma.packagingProduct.findFirst({ where: { id: String(body.packagingProductId ?? ''), active: true, restaurantEligible: true } });
      if (!pp) throw new BadRequestException('PACKAGING_ITEM_NOT_AVAILABLE');
      data.packagingProductId = pp.id;
    } else {
      const name = String(body.customName ?? '').trim().slice(0, 60);
      if (!name) throw new BadRequestException('NAME_REQUIRED');
      data.customName = name;
      data.customUnitPrice = int(body.customUnitPrice, 'price');
    }
    if (body.id) {
      const own = await this.prisma.packagingRule.findFirst({ where: { id: String(body.id), merchantId: m.id }, select: { id: true } });
      if (!own) throw new NotFoundException('RULE_NOT_FOUND');
      return this.prisma.packagingRule.update({ where: { id: own.id }, data });
    }
    // Adding the same container twice would bill the customer twice, so update the one there.
    const same = await this.prisma.packagingRule.findFirst({
      where: { merchantId: m.id, scope, productId: data.productId, packagingProductId: data.packagingProductId, customName: data.customName },
      select: { id: true },
    });
    if (same) return this.prisma.packagingRule.update({ where: { id: same.id }, data });
    return this.prisma.packagingRule.create({ data });
  }

  async toggleRule(userId: string, id: string, enabled: boolean) {
    const m = await this.merchantOf(userId);
    const r = await this.prisma.packagingRule.updateMany({ where: { id, merchantId: m.id }, data: { enabled: !!enabled } });
    if (!r.count) throw new NotFoundException('RULE_NOT_FOUND');
    return { ok: true };
  }

  async deleteRule(userId: string, id: string) {
    const m = await this.merchantOf(userId);
    const r = await this.prisma.packagingRule.deleteMany({ where: { id, merchantId: m.id } });
    if (!r.count) throw new NotFoundException('RULE_NOT_FOUND');
    return { ok: true };
  }

  async createRequest(userId: string, body: { items: { packagingProductId: string; quantity: number }[]; note?: string }) {
    const m = await this.merchantOf(userId);
    if (m.merchantType !== 'RESTAURANT') throw new ForbiddenException('SUPPLY_FOR_RESTAURANTS_ONLY');
    if (!Array.isArray(body?.items) || !body.items.length) throw new BadRequestException('ITEMS_REQUIRED');
    const ids = body.items.map(i => i.packagingProductId);
    const prods = await this.prisma.packagingProduct.findMany({ where: { id: { in: ids }, active: true, restaurantEligible: true } });
    const cap = await merchantCapacity(this.prisma, m.id);
    for (const it of body.items) {
      const p = prods.find(x => x.id === it.packagingProductId);
      if (!p) throw new BadRequestException('PACKAGING_ITEM_NOT_AVAILABLE');
      const q = int(it.quantity, 'quantity', 1);
      if (q < p.minSupplyQty) throw new BadRequestException(`BELOW_MINIMUM:${p.name}:${p.minSupplyQty}`);
      const room = cap.perBox[p.id] ?? cap.maxHold;
      if (q > room) throw new BadRequestException(`OVER_CAPACITY:${p.name}:${room}`);
    }
    return this.prisma.packagingSupplyRequest.create({
      data: { merchantId: m.id, note: body.note?.slice(0, 300), items: { create: body.items.map(i => ({ packagingProductId: i.packagingProductId, quantity: Number(i.quantity) })) } },
      include: { items: true },
    });
  }

  async cancelRequest(userId: string, id: string) {
    const m = await this.merchantOf(userId);
    const r = await this.prisma.packagingSupplyRequest.updateMany({ where: { id, merchantId: m.id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    if (!r.count) throw new BadRequestException('CANNOT_CANCEL');
    return { ok: true };
  }

  // ── Admin ────────────────────────────────────────────────────────────────
  adminCatalog() {
    return this.prisma.packagingProduct.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] });
  }

  private productData(b: any, partial = false) {
    const d: any = {};
    if (!partial || b.name !== undefined) { d.name = String(b.name ?? '').trim().slice(0, 80); if (!d.name) throw new BadRequestException('NAME_REQUIRED'); }
    if (!partial || b.category !== undefined) { if (!CATEGORIES.includes(b.category)) throw new BadRequestException('INVALID_CATEGORY'); d.category = b.category; }
    if (!partial || b.unitPrice !== undefined) d.unitPrice = int(b.unitPrice, 'price');
    if (b.unitCost !== undefined) d.unitCost = int(b.unitCost, 'cost');
    if (b.minSupplyQty !== undefined) d.minSupplyQty = int(b.minSupplyQty, 'min_supply', 1);
    if (b.description !== undefined) d.description = b.description ? String(b.description).slice(0, 300) : null;
    if (b.imageUrl !== undefined) d.imageUrl = b.imageUrl || null;
    if (b.active !== undefined) d.active = !!b.active;
    if (b.restaurantEligible !== undefined) d.restaurantEligible = !!b.restaurantEligible;
    return d;
  }

  async adminCreate(adminId: string, b: any) {
    const d = this.productData(b);
    const img = await this.storeImage(b);
    if (img) d.imageUrl = img;
    const stock = b.stock !== undefined ? int(b.stock, 'stock') : 0;
    return this.prisma.$transaction(async tx => {
      const p = await tx.packagingProduct.create({ data: { ...d, stock } });
      if (stock > 0) await tx.packagingStockMovement.create({ data: { packagingProductId: p.id, delta: stock, unitCost: d.unitCost ?? 0, reason: 'RESTOCK', createdById: adminId } });
      return p;
    });
  }

  // Price changes affect new orders only: placed orders keep their own snapshot lines.
  async adminUpdate(id: string, b: any) {
    const d = this.productData(b, true);
    const img = await this.storeImage(b);
    if (img) d.imageUrl = img;
    return this.prisma.packagingProduct.update({ where: { id }, data: d }).catch(() => { throw new NotFoundException('NOT_FOUND'); });
  }

  async adminRestock(adminId: string, id: string, b: { quantity: number; unitCost?: number }) {
    const qty = int(b?.quantity, 'quantity', 1);
    const cost = b.unitCost !== undefined ? int(b.unitCost, 'cost') : undefined;
    return this.prisma.$transaction(async tx => {
      const p = await tx.packagingProduct.update({ where: { id }, data: { stock: { increment: qty }, ...(cost !== undefined ? { unitCost: cost } : {}) } });
      await tx.packagingStockMovement.create({ data: { packagingProductId: id, delta: qty, unitCost: cost ?? p.unitCost, reason: 'RESTOCK', createdById: adminId } });
      return p;
    });
  }

  adminRequests(status?: string) {
    return this.prisma.packagingSupplyRequest.findMany({
      where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 100,
      include: { merchant: { select: { id: true, businessName: true } }, items: { include: { packagingProduct: { select: { name: true, stock: true } } } } },
    });
  }

  /** Approve (optionally with fewer boxes than asked - the rest simply lapses) or decline. */
  async adminDecide(adminId: string, id: string, approve: boolean, adminNote?: string, quantities?: Record<string, number>) {
    const req = await this.prisma.packagingSupplyRequest.findUnique({ where: { id }, include: { items: { include: { packagingProduct: { select: { name: true, stock: true } } } }, merchant: { select: { userId: true } } } });
    if (!req || req.status !== 'PENDING') throw new BadRequestException('REQUEST_NOT_PENDING');
    let summary = '';
    if (approve) {
      const per = req.items.map(it => {
        const want = quantities && quantities[it.id] != null ? Number(quantities[it.id]) : Math.min(it.quantity, it.packagingProduct.stock);
        if (!Number.isInteger(want) || want < 0 || want > it.quantity) throw new BadRequestException('INVALID_APPROVED_QUANTITY');
        return { it, want };
      });
      if (!per.some(x => x.want > 0)) throw new BadRequestException('NOTHING_TO_APPROVE');
      const less = per.some(x => x.want < x.it.quantity);
      summary = per.filter(x => x.want > 0).map(x => `${x.it.packagingProduct.name} × ${x.want}`).join(', ');
      await this.prisma.$transaction(async tx => {
        const claimed = await tx.packagingSupplyRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', decidedById: adminId, decidedAt: new Date(), adminNote: adminNote?.slice(0, 300) } });
        if (claimed.count !== 1) throw new BadRequestException('REQUEST_NOT_PENDING');
        for (const x of per) await tx.packagingSupplyRequestItem.update({ where: { id: x.it.id }, data: { approvedQty: x.want } });
      });
      this.push.sendToUser(req.merchant.userId, { title: less ? 'Packaging request approved in part' : 'Packaging request approved', body: `Zana approved: ${summary}.${less ? ' Some of what you asked for could not be supplied.' : ''}` }, { type: 'PACKAGING_APPROVED', requestId: id }).catch(() => undefined);
    } else {
      const r = await this.prisma.packagingSupplyRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', decidedById: adminId, decidedAt: new Date(), adminNote: adminNote?.slice(0, 300) } });
      if (!r.count) throw new BadRequestException('REQUEST_NOT_PENDING');
    }
    return { ok: true };
  }

  /** Let one store carry more (or fewer) boxes of each kind than the standard limit. Null = standard. */
  async adminSetCapacity(merchantId: string, maxHold: number | null) {
    let v: number | null = null;
    if (maxHold !== null && maxHold !== undefined && (maxHold as any) !== '') {
      const n = Number(maxHold);
      if (!Number.isInteger(n) || n < 1 || n > 5000) throw new BadRequestException('INVALID_CAPACITY');
      v = n === DEFAULT_MAX_HOLD ? null : n;
    }
    await this.merchantById(merchantId);
    await this.prisma.merchant.update({ where: { id: merchantId }, data: { packagingMaxHold: v } });
    return { ok: true, maxHold: v ?? DEFAULT_MAX_HOLD };
  }

  /** Move stock from Zana's warehouse to the restaurant. Atomic; fails if warehouse stock is short. */
  async adminFulfil(adminId: string, id: string) {
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.packagingSupplyRequest.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'FULFILLED', fulfilledAt: new Date() } });
      if (claimed.count !== 1) throw new BadRequestException('REQUEST_NOT_APPROVED');
      const req = await tx.packagingSupplyRequest.findUnique({ where: { id }, include: { items: true } });
      for (const it of req!.items) {
        const dec = await tx.packagingProduct.updateMany({ where: { id: it.packagingProductId, stock: { gte: it.quantity } }, data: { stock: { decrement: it.quantity } } });
        if (dec.count !== 1) throw new BadRequestException('INSUFFICIENT_WAREHOUSE_STOCK');
        const p = await tx.packagingProduct.findUnique({ where: { id: it.packagingProductId }, select: { unitCost: true } });
        await tx.packagingStockMovement.create({ data: { packagingProductId: it.packagingProductId, merchantId: req!.merchantId, delta: -it.quantity, unitCost: p?.unitCost, reason: 'SUPPLY_FULFILMENT', refId: id, createdById: adminId } });
        await tx.merchantPackagingStock.upsert({
          where: { merchantId_packagingProductId: { merchantId: req!.merchantId, packagingProductId: it.packagingProductId } },
          create: { merchantId: req!.merchantId, packagingProductId: it.packagingProductId, quantity: it.quantity },
          update: { quantity: { increment: it.quantity } },
        });
      }
      return { ok: true };
    });
  }


  // ── Delivery of supplies by Zana's own people ───────────────────────────
  /**
   * Send one or more approved requests out on a single trip. Warehouse stock leaves now;
   * the merchant is only credited when they confirm receipt with the handover code.
   */
  async adminDispatch(adminId: string, b: { requestIds: string[]; carrierName: string; carrierPhone: string; deliveryFee?: number }) {
    const ids = Array.isArray(b?.requestIds) ? [...new Set(b.requestIds.map(String))] : [];
    if (!ids.length) throw new BadRequestException('NO_REQUESTS_SELECTED');
    const carrierName = String(b.carrierName ?? '').trim().slice(0, 60);
    const carrierPhone = String(b.carrierPhone ?? '').trim().slice(0, 25);
    if (carrierName.length < 2) throw new BadRequestException('CARRIER_NAME_REQUIRED');
    if (carrierPhone.replace(/\D/g, '').length < 7) throw new BadRequestException('CARRIER_PHONE_REQUIRED');
    const fee = b.deliveryFee == null || (b.deliveryFee as any) === '' ? 0 : int(b.deliveryFee, 'delivery_fee');
    const tripRef = randomUUID();

    const result = await this.prisma.$transaction(async tx => {
      const sent: { id: string; merchantUserId: string; business: string; code: string }[] = [];
      let first = true;
      for (const id of ids) {
        const code = String(randomInt(1000, 10000));
        const claimed = await tx.packagingSupplyRequest.updateMany({
          where: { id, status: 'APPROVED' },
          data: { status: 'OUT_FOR_DELIVERY', carrierName, carrierPhone, handoverCode: code, codeAttempts: 0, dispatchedAt: new Date(), dispatchedById: adminId, tripRef, deliveryFee: first ? fee : 0 },
        });
        if (claimed.count !== 1) throw new BadRequestException(`REQUEST_NOT_APPROVED:${id}`);
        first = false;
        const req = await tx.packagingSupplyRequest.findUnique({ where: { id }, include: { items: { include: { packagingProduct: { select: { name: true, unitCost: true } } } }, merchant: { select: { userId: true, businessName: true } } } });
        for (const it of req!.items) {
          const send = it.approvedQty ?? it.quantity;
          if (send < 1) continue;
          const dec = await tx.packagingProduct.updateMany({ where: { id: it.packagingProductId, stock: { gte: send } }, data: { stock: { decrement: send } } });
          if (dec.count !== 1) throw new BadRequestException(`INSUFFICIENT_WAREHOUSE_STOCK:${it.packagingProduct.name}`);
          await tx.packagingStockMovement.create({ data: { packagingProductId: it.packagingProductId, merchantId: req!.merchantId, delta: -send, unitCost: it.packagingProduct.unitCost, reason: 'SUPPLY_DISPATCH', refId: id, createdById: adminId } });
        }
        sent.push({ id, merchantUserId: req!.merchant.userId, business: req!.merchant.businessName, code });
      }
      if (fee > 0) {
        const exp = await tx.expense.create({ data: {
          title: `Packaging delivery - ${sent.map(s => s.business).join(', ').slice(0, 80)}`, amount: fee, category: 'PACKAGING_DELIVERY',
          description: `Moto fare for packaging supply trip ${tripRef.slice(0, 8)} carried by ${carrierName} (${carrierPhone}).`, vendor: carrierName, invoiceNumber: `PKG-${tripRef.slice(0, 8).toUpperCase()}`,
        } as any });
        await tx.packagingSupplyRequest.update({ where: { id: ids[0] }, data: { expenseId: exp.id } });
      }
      return sent;
    });

    for (const r of result) {
      this.push.sendToUser(r.merchantUserId, { title: 'Packaging on the way', body: `${carrierName} (${carrierPhone}) is bringing your packaging. Ask for the 4-digit handover code when it arrives.` }, { type: 'PACKAGING_DISPATCHED', requestId: r.id }).catch(() => undefined);
    }
    return { ok: true, tripRef, dispatched: result.map(r => ({ id: r.id, business: r.business, handoverCode: r.code })) };
  }

  /** Courier could not deliver: put the boxes back in the warehouse and reopen the request. */
  async adminRecall(adminId: string, id: string) {
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.packagingSupplyRequest.updateMany({ where: { id, status: 'OUT_FOR_DELIVERY' }, data: { status: 'APPROVED', carrierName: null, carrierPhone: null, handoverCode: null, dispatchedAt: null, tripRef: null } });
      if (claimed.count !== 1) throw new BadRequestException('REQUEST_NOT_OUT_FOR_DELIVERY');
      const req = await tx.packagingSupplyRequest.findUnique({ where: { id }, include: { items: { include: { packagingProduct: { select: { unitCost: true } } } } } });
      for (const it of req!.items) {
        const back = it.approvedQty ?? it.quantity;
        if (back < 1) continue;
        await tx.packagingProduct.update({ where: { id: it.packagingProductId }, data: { stock: { increment: back } } });
        await tx.packagingStockMovement.create({ data: { packagingProductId: it.packagingProductId, merchantId: req!.merchantId, delta: back, unitCost: it.packagingProduct.unitCost, reason: 'ADJUSTMENT', refId: id, createdById: adminId } });
      }
      return { ok: true };
    });
  }

  /** Merchant confirms the boxes arrived: handover code + the counts they actually received. */
  async merchantReceive(userId: string, id: string, b: { code: string; items?: { itemId: string; receivedQty: number }[]; note?: string }) {
    const m = await this.merchantOf(userId);
    const req = await this.prisma.packagingSupplyRequest.findFirst({ where: { id, merchantId: m.id }, include: { items: true } });
    if (!req) throw new NotFoundException('REQUEST_NOT_FOUND');
    if (req.status !== 'OUT_FOR_DELIVERY') throw new BadRequestException('REQUEST_NOT_OUT_FOR_DELIVERY');
    if (req.codeAttempts >= 5) throw new ForbiddenException('CODE_LOCKED_CONTACT_ZANA');
    if (String(b?.code ?? '').trim() !== req.handoverCode) {
      await this.prisma.packagingSupplyRequest.update({ where: { id }, data: { codeAttempts: { increment: 1 } } });
      throw new BadRequestException('WRONG_HANDOVER_CODE');
    }
    const counts = new Map<string, number>((b.items ?? []).map(i => [String(i.itemId), Number(i.receivedQty)]));
    let shortfall = false;
    const per = req.items.map(it => {
      const sent = it.approvedQty ?? it.quantity;
      const q = counts.has(it.id) ? counts.get(it.id)! : sent;
      if (!Number.isInteger(q) || q < 0 || q > sent) throw new BadRequestException('INVALID_RECEIVED_QUANTITY');
      if (q < sent) shortfall = true;
      return { it, q };
    });
    await this.prisma.$transaction(async tx => {
      const claimed = await tx.packagingSupplyRequest.updateMany({ where: { id, status: 'OUT_FOR_DELIVERY' }, data: { status: 'RECEIVED', receivedAt: new Date(), receivedNote: b?.note ? String(b.note).slice(0, 300) : null, shortfall } });
      if (claimed.count !== 1) throw new BadRequestException('REQUEST_NOT_OUT_FOR_DELIVERY');
      for (const { it, q } of per) {
        await tx.packagingSupplyRequestItem.update({ where: { id: it.id }, data: { receivedQty: q } });
        if (q > 0) await tx.merchantPackagingStock.upsert({
          where: { merchantId_packagingProductId: { merchantId: m.id, packagingProductId: it.packagingProductId } },
          create: { merchantId: m.id, packagingProductId: it.packagingProductId, quantity: q },
          update: { quantity: { increment: q } },
        });
      }
    });
    return { ok: true, shortfall };
  }

  /** One-screen summary for the admin Packaging dashboard. */
  async adminOverview() {
    const now = Date.now();
    const [byStatus, products, recent, spend, merchants] = await Promise.all([
      this.prisma.packagingSupplyRequest.groupBy({ by: ['status'], _count: true }),
      this.prisma.packagingProduct.findMany({ where: { active: true }, select: { id: true, name: true, stock: true, minSupplyQty: true, unitCost: true } }),
      this.prisma.packagingSupplyRequest.findMany({ where: { status: 'OUT_FOR_DELIVERY' }, select: { id: true, dispatchedAt: true } }),
      this.prisma.packagingSupplyRequest.aggregate({ where: { dispatchedAt: { gte: new Date(now - 30 * 86400000) } }, _sum: { deliveryFee: true } }),
      allMerchantPackaging(this.prisma),
    ]);
    const count = (s: string) => byStatus.find(x => x.status === s)?._count ?? 0;
    return {
      requests: { pending: count('PENDING'), approved: count('APPROVED'), outForDelivery: count('OUT_FOR_DELIVERY'), received: count('RECEIVED') },
      overdueDeliveries: recent.filter(r => r.dispatchedAt && now - r.dispatchedAt.getTime() > 3 * 3600000).length,
      shortDeliveries: await this.prisma.packagingSupplyRequest.count({ where: { shortfall: true } }),
      warehouse: {
        units: products.reduce((s, p) => s + p.stock, 0),
        value: products.reduce((s, p) => s + p.stock * p.unitCost, 0),
        lowItems: products.filter(p => p.stock <= Math.max(10, p.minSupplyQty * 2)).map(p => ({ id: p.id, name: p.name, stock: p.stock })),
      },
      merchantsNeedingRefill: merchants.filter((m: any) => m.lowCount > 0).length,
      deliverySpend30d: spend._sum.deliveryFee ?? 0,
    };
  }

  async adminSetMerchantType(id: string, type: string) {
    if (type !== 'RESTAURANT' && type !== 'RETAIL_STORE' && type !== 'CAR_RENTAL') throw new BadRequestException('INVALID_TYPE');
    return this.prisma.merchant.update({ where: { id }, data: { merchantType: type as any }, select: { id: true, merchantType: true } });
  }

  /** Revenue split from immutable order snapshots. Refunded amounts are netted out. */
  async adminReport(from?: string, to?: string) {
    const range: any = {};
    if (from) range.gte = new Date(from);
    if (to) range.lte = new Date(to);
    const lines = await this.prisma.orderPackagingLine.findMany({
      where: { order: { paid: true, status: { not: 'CANCELLED' }, ...(from || to ? { createdAt: range } : {}) } },
      select: { revenueOwner: true, lineTotal: true, unitCost: true, quantity: true, refundedAmount: true },
    });
    const sum = (owner: string) => {
      const ls = lines.filter(l => l.revenueOwner === owner);
      const revenue = ls.reduce((s, l) => s + l.lineTotal - l.refundedAmount, 0);
      const cost = owner === 'ZANA' ? ls.reduce((s, l) => s + (l.refundedAmount >= l.lineTotal ? 0 : l.unitCost * l.quantity), 0) : 0;
      return { revenue, cost, margin: revenue - cost };
    };
    const orders = await this.prisma.order.aggregate({
      where: { paid: true, status: { not: 'CANCELLED' }, ...(from || to ? { createdAt: range } : {}) },
      _sum: { total: true, deliveryFee: true, packagingFee: true }, _count: true,
    });
    const procurement = await this.prisma.packagingStockMovement.findMany({ where: { reason: 'RESTOCK', ...(from || to ? { createdAt: range } : {}) }, select: { delta: true, unitCost: true } });
    return {
      zanaPackaging: sum('ZANA'), merchantPackaging: sum('MERCHANT'),
      procurementSpend: procurement.reduce((s, m) => s + m.delta * (m.unitCost ?? 0), 0),
      supplyDeliveryCost: (await this.prisma.packagingSupplyRequest.aggregate({ where: { dispatchedAt: from || to ? range : { not: null } }, _sum: { deliveryFee: true } }))._sum.deliveryFee ?? 0,
      orders: { count: orders._count, total: orders._sum.total ?? 0, delivery: orders._sum.deliveryFee ?? 0, packaging: orders._sum.packagingFee ?? 0 },
      inventory: await this.prisma.packagingProduct.findMany({ select: { id: true, name: true, stock: true, minSupplyQty: true, unitCost: true, unitPrice: true, active: true } }),
    };
  }
}
