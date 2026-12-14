import { merchantPackagingPosition, allMerchantPackaging } from './packaging.stock';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { quotePackaging } from './packaging.quote';
import { StorageService } from '../deliveries/storage.service';

const CATEGORIES = ['FOOD_CONTAINER', 'TAKEAWAY_BOWL', 'PAPER_BAG', 'PLASTIC_BAG', 'CUP_BEVERAGE', 'CUTLERY', 'FOOD_WRAPPING', 'ACCESSORY'];
const int = (v: unknown, name: string, min = 0) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min) throw new BadRequestException(`INVALID_${name.toUpperCase()}`);
  return n;
};

@Injectable()
export class PackagingService {
  constructor(private prisma: PrismaService, private storage: StorageService) {}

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
      this.prisma.packagingRule.findMany({ where: { merchantId: m.id }, include: { packagingProduct: true, product: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.merchantPackagingStock.findMany({ where: { merchantId: m.id }, include: { packagingProduct: true } }),
      this.prisma.packagingSupplyRequest.findMany({ where: { merchantId: m.id }, include: { items: { include: { packagingProduct: true } } }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.product.findMany({ where: { merchantId: m.id }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    const position = await merchantPackagingPosition(this.prisma, m.id);
    return { merchantType: m.merchantType, rules, stock, requests, products, position };
  }

  async adminMerchantStock() { return allMerchantPackaging(this.prisma); }

  async catalogForMerchant(userId: string) {
    const m = await this.merchantOf(userId);
    if (m.merchantType !== 'RESTAURANT') throw new ForbiddenException('CATALOG_FOR_RESTAURANTS_ONLY');
    return this.prisma.packagingProduct.findMany({
      where: { active: true, restaurantEligible: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, description: true, category: true, imageUrl: true, unitPrice: true, minSupplyQty: true, stock: true },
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
    for (const it of body.items) {
      const p = prods.find(x => x.id === it.packagingProductId);
      if (!p) throw new BadRequestException('PACKAGING_ITEM_NOT_AVAILABLE');
      if (int(it.quantity, 'quantity', 1) < p.minSupplyQty) throw new BadRequestException(`BELOW_MINIMUM:${p.name}:${p.minSupplyQty}`);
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

  async adminDecide(adminId: string, id: string, approve: boolean, adminNote?: string) {
    const r = await this.prisma.packagingSupplyRequest.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: adminId, decidedAt: new Date(), adminNote: adminNote?.slice(0, 300) },
    });
    if (!r.count) throw new BadRequestException('REQUEST_NOT_PENDING');
    return { ok: true };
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

  async adminSetMerchantType(id: string, type: string) {
    if (type !== 'RESTAURANT' && type !== 'RETAIL_STORE') throw new BadRequestException('INVALID_TYPE');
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
      orders: { count: orders._count, total: orders._sum.total ?? 0, delivery: orders._sum.deliveryFee ?? 0, packaging: orders._sum.packagingFee ?? 0 },
      inventory: await this.prisma.packagingProduct.findMany({ select: { id: true, name: true, stock: true, minSupplyQty: true, unitCost: true, unitPrice: true, active: true } }),
    };
  }
}
