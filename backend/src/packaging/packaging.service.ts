import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  MAX_PRICE,
  asObject,
  isUsableItem,
  itemDetails,
  optionalText,
  ruleItems,
  setupStatus,
  suggestedBusinessType,
  text,
  wholeNumber,
} from './packaging.rules';
import { OPEN_REQUESTS } from './packaging-stock.rules';
import { CHECKOUT_SETTING, chargingMerchantIds } from './packaging-checkout';
import { refundServiceChargeShare } from '../wallet/service-charge.util';

// Merchants never see Zana's cost, supplier or warehouse levels.
const MERCHANT_ITEM = {
  id: true, name: true, sku: true, category: true, description: true,
  imageUrl: true, size: true, unit: true, price: true, active: true,
} as const;

@Injectable()
export class PackagingService {
  constructor(private prisma: PrismaService) {}

  // ─── Merchant ─────────────────────────────────────────────────────────

  private async merchantOf(userId: string) {
    const merchant = await this.prisma.merchant.findUnique({ where: { userId } });
    if (!merchant) throw new NotFoundException('MERCHANT_NOT_FOUND');
    return merchant;
  }

  private async confirmedMerchantOf(userId: string) {
    const merchant = await this.merchantOf(userId);
    if (!merchant.businessType) throw new ConflictException('BUSINESS_TYPE_NOT_CONFIRMED');
    return merchant;
  }

  private async retailMerchantOf(userId: string) {
    const merchant = await this.confirmedMerchantOf(userId);
    if (merchant.businessType !== 'RETAIL') throw new ConflictException('RESTAURANTS_USE_ZANA_PACKAGING');
    return merchant;
  }

  private listedProducts(merchantId: string) {
    return this.prisma.product.findMany({
      where: { merchantId, available: true, status: { not: 'REJECTED' } },
      select: { id: true, name: true },
    });
  }

  async merchantOverview(userId: string) {
    const merchant = await this.merchantOf(userId);
    const type = merchant.businessType;
    const [items, rules, products] = await Promise.all([
      type === null
        ? Promise.resolve([])
        : this.prisma.packagingProduct.findMany({
            where:
              type === 'RESTAURANT'
                ? { ownerKey: 'ZANA', active: true, price: { not: null } }
                : { ownerKey: merchant.id },
            select: MERCHANT_ITEM,
            orderBy: { name: 'asc' },
          }),
      this.prisma.packagingRule.findMany({
        where: { merchantId: merchant.id },
        include: { packaging: { select: { ...MERCHANT_ITEM, ownerKey: true } } },
      }),
      this.listedProducts(merchant.id),
    ]);
    return {
      charging: (await chargingMerchantIds(this.prisma)).includes(merchant.id),
      businessType: type,
      suggestedBusinessType: suggestedBusinessType(merchant.category),
      items,
      rules: rules.map(({ packaging, ...rule }) => ({
        ...rule,
        packaging,
        usable: isUsableItem(packaging, merchant),
      })),
      setup: setupStatus(merchant, products, rules),
    };
  }

  async createOwnItem(userId: string, body: unknown) {
    const merchant = await this.retailMerchantOf(userId);
    const { price: rawPrice, ...rest } = asObject(body);
    const price = wholeNumber(rawPrice, 'INVALID_PRICE', 0, MAX_PRICE);
    const details = itemDetails(rest);
    const name = text(details.name, 'INVALID_NAME');
    return this.saveItem(() =>
      this.prisma.$transaction(async (tx) => {
        const item = await tx.packagingProduct.create({
          data: { ...details, name, price, ownerKey: merchant.id, merchantId: merchant.id },
          select: MERCHANT_ITEM,
        });
        await this.audit(tx, userId, 'PACKAGING_ITEM_CREATED', 'PackagingProduct', item.id, null, item);
        return item;
      }),
    );
  }

  async updateOwnItem(userId: string, id: string, body: unknown) {
    const merchant = await this.retailMerchantOf(userId);
    const { price: rawPrice, ...rest } = asObject(body);
    const data = itemDetails(rest);
    if (rawPrice !== undefined) data.price = wholeNumber(rawPrice, 'INVALID_PRICE', 0, MAX_PRICE);
    // Filtering by ownerKey makes another merchant's item look absent.
    const before = await this.prisma.packagingProduct.findFirst({
      where: { id, ownerKey: merchant.id },
      select: MERCHANT_ITEM,
    });
    if (!before) throw new NotFoundException('PACKAGING_NOT_FOUND');
    return this.saveItem(() =>
      this.prisma.$transaction(async (tx) => {
        const item = await tx.packagingProduct.update({ where: { id }, data, select: MERCHANT_ITEM });
        await this.audit(tx, userId, 'PACKAGING_ITEM_UPDATED', 'PackagingProduct', id, before, item);
        return item;
      }),
    );
  }

  private async ownProduct(merchantId: string, productId: string) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, merchantId }, select: { id: true } });
    if (!product) throw new NotFoundException('PRODUCT_NOT_FOUND');
    return product;
  }

  async productRules(userId: string, productId: string) {
    const merchant = await this.merchantOf(userId);
    await this.ownProduct(merchant.id, productId);
    return this.prisma.packagingRule.findMany({
      where: { merchantId: merchant.id, scopeKey: productId },
      include: { packaging: { select: MERCHANT_ITEM } },
    });
  }

  // Replaces the default order package (productId null) or one product's packaging.
  async setRules(userId: string, productId: string | null, body: unknown) {
    const merchant = await this.confirmedMerchantOf(userId);
    if (productId !== null) await this.ownProduct(merchant.id, productId);
    const items = ruleItems(body);
    const scopeKey = productId ?? 'ORDER';

    const found = await this.prisma.packagingProduct.findMany({
      where: { id: { in: items.map((item) => item.packagingId) } },
    });
    const usable = new Set(found.filter((item) => isUsableItem(item, merchant)).map((item) => item.id));
    if (items.some((item) => !usable.has(item.packagingId))) {
      throw new BadRequestException('PACKAGING_NOT_AVAILABLE');
    }

    return this.prisma.$transaction(async (tx) => {
      const where = { merchantId: merchant.id, scopeKey };
      const before = await tx.packagingRule.findMany({
        where,
        select: { packagingId: true, quantity: true, mandatory: true },
      });
      await tx.packagingRule.deleteMany({ where });
      if (items.length) {
        await tx.packagingRule.createMany({
          data: items.map((item) => ({ ...item, merchantId: merchant.id, productId, scopeKey })),
        });
      }
      await this.audit(tx, userId, 'PACKAGING_RULES_SET', 'Merchant', merchant.id, { scopeKey, items: before }, { scopeKey, items });
      return tx.packagingRule.findMany({ where, include: { packaging: { select: MERCHANT_ITEM } } });
    });
  }

  // ─── Admin ────────────────────────────────────────────────────────────

  listCatalogue() {
    return this.prisma.packagingProduct.findMany({ where: { ownerKey: 'ZANA' }, orderBy: { name: 'asc' } });
  }

  private warehouseFields(input: Record<string, unknown>) {
    const { supplier, minStock, ...rest } = input;
    const extra: { supplier?: string | null; minStock?: number } = {};
    if (supplier !== undefined) extra.supplier = optionalText(supplier, 'INVALID_SUPPLIER', 120);
    if (minStock !== undefined) extra.minStock = wholeNumber(minStock, 'INVALID_MIN_STOCK', 0, 1_000_000);
    return { extra, rest };
  }

  async createCatalogueItem(actorId: string, body: unknown) {
    const { extra, rest } = this.warehouseFields(asObject(body));
    const details = itemDetails(rest);
    const name = text(details.name, 'INVALID_NAME');
    const sku = text(details.sku, 'SKU_REQUIRED', 40);
    return this.saveItem(() =>
      this.prisma.$transaction(async (tx) => {
        const item = await tx.packagingProduct.create({ data: { ...details, ...extra, name, sku, ownerKey: 'ZANA' } });
        await this.audit(tx, actorId, 'PACKAGING_CATALOGUE_CREATED', 'PackagingProduct', item.id, null, item);
        return item;
      }),
    );
  }

  private async catalogueItem(id: string) {
    const item = await this.prisma.packagingProduct.findFirst({ where: { id, ownerKey: 'ZANA' } });
    if (!item) throw new NotFoundException('PACKAGING_NOT_FOUND');
    return item;
  }

  async updateCatalogueItem(actorId: string, id: string, body: unknown) {
    const { extra, rest } = this.warehouseFields(asObject(body));
    const details = itemDetails(rest);
    if (details.sku === null) throw new BadRequestException('SKU_REQUIRED');
    const before = await this.catalogueItem(id);
    return this.saveItem(() =>
      this.prisma.$transaction(async (tx) => {
        const item = await tx.packagingProduct.update({ where: { id }, data: { ...details, ...extra } });
        await this.audit(tx, actorId, 'PACKAGING_CATALOGUE_UPDATED', 'PackagingProduct', id, before, item);
        return item;
      }),
    );
  }

  async setPricing(actorId: string, id: string, body: unknown) {
    const input = asObject(body);
    const data: { price?: number; costPrice?: number } = {};
    if (input.price !== undefined) data.price = wholeNumber(input.price, 'INVALID_PRICE', 0, MAX_PRICE);
    if (input.costPrice !== undefined) data.costPrice = wholeNumber(input.costPrice, 'INVALID_COST_PRICE', 0, MAX_PRICE);
    if (!Object.keys(data).length) throw new BadRequestException('NO_PRICE_GIVEN');
    const before = await this.catalogueItem(id);
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.packagingProduct.update({ where: { id }, data });
      await this.audit(
        tx, actorId, 'PACKAGING_PRICE_CHANGED', 'PackagingProduct', id,
        { price: before.price, costPrice: before.costPrice },
        { price: item.price, costPrice: item.costPrice },
      );
      return item;
    });
  }

  async listMerchants() {
    const merchants = await this.prisma.merchant.findMany({
      select: {
        id: true, businessName: true, category: true, status: true,
        businessType: true, businessTypeConfirmedAt: true,
        products: { where: { available: true, status: { not: 'REJECTED' } }, select: { id: true, name: true } },
        packagingRules: { select: { productId: true, packaging: { select: { active: true, price: true, ownerKey: true } } } },
      },
      orderBy: { businessName: 'asc' },
    });
    const charging = new Set(await chargingMerchantIds(this.prisma));
    return merchants.map(({ products, packagingRules, ...merchant }) => ({
      ...merchant,
      charging: charging.has(merchant.id),
      suggestedBusinessType: suggestedBusinessType(merchant.category),
      setup: setupStatus(merchant, products, packagingRules),
    }));
  }

  async confirmBusinessType(adminId: string, merchantId: string, body: unknown) {
    const businessType = asObject(body).businessType;
    if (businessType !== 'RESTAURANT' && businessType !== 'RETAIL') {
      throw new BadRequestException('INVALID_BUSINESS_TYPE');
    }
    return this.prisma.$transaction(
      async (tx) => {
        const select = { id: true, businessType: true, businessTypeConfirmedAt: true, businessTypeConfirmedById: true };
        const before = await tx.merchant.findUnique({ where: { id: merchantId }, select });
        if (!before) throw new NotFoundException('MERCHANT_NOT_FOUND');
        if (before.businessType === businessType) return before;

        if (before.businessType !== null) {
          // Zana's stock or an open request would be stranded by the change.
          const [stock, requests] = await Promise.all([
            tx.packagingStock.count({ where: { merchantId, OR: [{ onHand: { gt: 0 } }, { reserved: { gt: 0 } }] } }),
            tx.packagingSupplyRequest.count({ where: { merchantId, status: { in: [...OPEN_REQUESTS] } } }),
          ]);
          if (stock || requests) throw new ConflictException('PACKAGING_STOCK_OR_REQUESTS_OUTSTANDING');
          // Old rules point at the other supplier's items, and charging with
          // no rules would block every order.
          await tx.packagingRule.deleteMany({ where: { merchantId } });
          await this.writeCharging(tx, adminId, merchantId, false);
        }

        const after = await tx.merchant.update({
          where: { id: merchantId },
          data: { businessType, businessTypeConfirmedAt: new Date(), businessTypeConfirmedById: adminId },
          select,
        });
        await this.audit(tx, adminId, 'MERCHANT_BUSINESS_TYPE_CONFIRMED', 'Merchant', merchantId, before, after);
        return after;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private async writeCharging(tx: Prisma.TransactionClient, adminId: string, merchantId: string, enabled: boolean) {
    const current = await chargingMerchantIds(tx);
    if (current.includes(merchantId) === enabled) return;
    const merchantIds = enabled ? [...current, merchantId] : current.filter((id) => id !== merchantId);
    await tx.financeSetting.upsert({
      where: { key: CHECKOUT_SETTING },
      create: { key: CHECKOUT_SETTING, value: { merchantIds }, updatedBy: adminId },
      update: { value: { merchantIds }, updatedBy: adminId },
    });
    await this.audit(tx, adminId, 'PACKAGING_CHARGING_CHANGED', 'Merchant', merchantId, { enabled: !enabled }, { enabled });
  }

  // Turns customer charging on or off for one merchant.
  async setCharging(adminId: string, merchantId: string, body: unknown) {
    const enabled = asObject(body).enabled;
    if (typeof enabled !== 'boolean') throw new BadRequestException('INVALID_ENABLED');
    return this.prisma.$transaction(
      async (tx) => {
        if (enabled) {
          const merchant = await tx.merchant.findUnique({ where: { id: merchantId }, select: { id: true, businessType: true } });
          if (!merchant) throw new NotFoundException('MERCHANT_NOT_FOUND');
          const [products, rules] = await Promise.all([
            tx.product.findMany({ where: { merchantId, available: true, status: { not: 'REJECTED' } }, select: { id: true, name: true } }),
            tx.packagingRule.findMany({ where: { merchantId }, include: { packaging: true } }),
          ]);
          if (!setupStatus(merchant, products, rules).configured) {
            throw new ConflictException('MERCHANT_PACKAGING_NOT_CONFIGURED');
          }
        }
        await this.writeCharging(tx, adminId, merchantId, enabled);
        return { merchantId, enabled };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  // Money from delivered orders, per merchant.
  async report() {
    const rows = await this.prisma.packagingTransaction.groupBy({
      by: ['merchantId', 'type', 'beneficiary'], _sum: { amount: true },
    });
    const merchants = await this.prisma.merchant.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.merchantId))] } },
      select: { id: true, businessName: true },
    });
    return merchants.map((merchant) => {
      const sum = (type: string, beneficiary: string) => rows
        .filter((row) => row.merchantId === merchant.id && row.type === type && row.beneficiary === beneficiary)
        .reduce((total, row) => total + (row._sum.amount ?? 0), 0);
      // Sales are shown after refunds.
      const zanaSales = sum('SALE', 'ZANA') - sum('REFUND', 'ZANA');
      const zanaCost = sum('COST', 'ZANA');
      return {
        merchantId: merchant.id, businessName: merchant.businessName,
        zanaSales, zanaCost, zanaMargin: zanaSales - zanaCost, merchantSales: sum('SALE', 'MERCHANT') - sum('REFUND', 'MERCHANT'),
      };
    });
  }

  // Delivered packaging charges, newest first, with whether each was refunded.
  async transactions() {
    const sales = await this.prisma.packagingTransaction.findMany({
      where: { type: 'SALE' },
      include: {
        line: { select: { name: true, quantity: true } },
        merchant: { select: { businessName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const refunds = await this.prisma.packagingTransaction.findMany({
      where: { type: 'REFUND', lineId: { in: sales.map((sale) => sale.lineId) } },
      select: { lineId: true },
    });
    const refunded = new Set(refunds.map((row) => row.lineId));
    return sales.map((sale) => ({
      lineId: sale.lineId, orderId: sale.orderId, createdAt: sale.createdAt, amount: sale.amount,
      beneficiary: sale.beneficiary, name: sale.line.name, quantity: sale.line.quantity,
      businessName: sale.merchant.businessName, refunded: refunded.has(sale.lineId),
    }));
  }

  // Returns one packaging charge to the customer's wallet, once. A store's own
  // packaging money is taken back from the store's wallet.
  async refundLine(actorId: string, lineId: string, body: unknown) {
    const reason = text(asObject(body).reason, 'REASON_REQUIRED', 300);
    return this.prisma.$transaction(
      async (tx) => {
        const sale = await tx.packagingTransaction.findUnique({
          where: { idempotencyKey: `sale:${lineId}` },
          include: {
            order: { select: { id: true, customerId: true, status: true, paid: true } },
            merchant: { select: { userId: true } },
          },
        });
        if (!sale) throw new NotFoundException('PACKAGING_CHARGE_NOT_FOUND');
        const { order, amount } = sale;
        if (order.status !== 'DELIVERED' || !order.paid) throw new ConflictException('ORDER_NOT_DELIVERED_AND_PAID');

        const written = await tx.packagingTransaction.createMany({
          data: [{
            orderId: order.id, lineId, merchantId: sale.merchantId, type: 'REFUND',
            beneficiary: sale.beneficiary, amount, idempotencyKey: `refund:${lineId}`,
          }],
          skipDuplicates: true,
        });
        if (written.count !== 1) throw new ConflictException('ALREADY_REFUNDED');

        const reference = `PACKAGING_REFUND:${lineId}`;
        if (sale.beneficiary === 'MERCHANT' && amount > 0) {
          const taken = await tx.wallet.updateMany({
            where: { userId: sale.merchant.userId, balance: { gte: amount } },
            data: { balance: { decrement: amount } },
          });
          if (taken.count !== 1) throw new ConflictException('MERCHANT_BALANCE_TOO_LOW');
          const store = await tx.wallet.findUniqueOrThrow({ where: { userId: sale.merchant.userId } });
          await tx.walletTransaction.create({
            data: {
              walletId: store.id, amount: -amount, balanceBefore: store.balance + amount, balanceAfter: store.balance,
              reference, description: `Packaging refunded to the customer for order ${order.id}`,
            },
          });
        }
        const wallet = await tx.wallet.upsert({
          where: { userId: order.customerId }, create: { userId: order.customerId }, update: {},
        });
        const after = await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: amount } } });
        await tx.walletTransaction.create({
          data: {
            walletId: wallet.id, amount, balanceBefore: after.balance - amount, balanceAfter: after.balance,
            reference, description: 'Packaging refund',
          },
        });
        await refundServiceChargeShare(tx, { walletId: wallet.id, reference: order.id, refundedPrice: amount });
        await this.audit(tx, actorId, 'PACKAGING_CHARGE_REFUNDED', 'Order', order.id, null, { lineId, amount, reason });
        return { lineId, amount };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  // ─── Shared ───────────────────────────────────────────────────────────

  private async saveItem<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('SKU_ALREADY_USED');
      }
      throw error;
    }
  }

  private audit(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    entityType: string,
    entityId: string,
    before: unknown,
    after: unknown,
  ) {
    return tx.auditLog.create({
      data: {
        actorId,
        action,
        entityType,
        entityId,
        beforeJson: before === null ? null : JSON.stringify(before),
        afterJson: JSON.stringify(after),
      },
    });
  }
}
