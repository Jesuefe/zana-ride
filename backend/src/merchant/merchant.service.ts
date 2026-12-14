import { merchantPackagingPosition } from '../packaging/packaging.stock';
import { isOpenNow } from './open-hours';
import { Injectable, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../deliveries/storage.service';
import { ProductStatus, MerchantCategory, Prisma } from '@prisma/client';
import { validateOpeningHours } from './open-hours';
import { isValidCoordinate, isWithinServiceBounds } from '../common/geo';

export type AdminProductInput = {
  name?: string; description?: string; price?: number; stock?: number;
  available?: boolean; spiceLevels?: boolean; category?: MerchantCategory; imageBase64?: string;
};

// Only these fields may be written, each checked. `partial` allows an edit to send a subset.
function cleanAdminProduct(body: AdminProductInput, partial: boolean) {
  const has = (k: keyof AdminProductInput) => body?.[k] !== undefined;
  const out: { name?: string; description?: string; price?: number; stock?: number; available?: boolean; spiceLevels?: boolean } = {};
  if (!partial || has('name')) {
    const name = String(body?.name ?? '').trim();
    if (!name || name.length > 120) throw new BadRequestException('PRODUCT_NAME_REQUIRED');
    out.name = name;
  }
  if (!partial || has('price')) {
    if (!Number.isInteger(body?.price) || body.price! <= 0 || body.price! > 100_000_000) throw new BadRequestException('INVALID_PRICE');
    out.price = body.price;
  }
  if (has('stock')) {
    if (!Number.isInteger(body.stock) || body.stock! < 0 || body.stock! > 1_000_000) throw new BadRequestException('INVALID_STOCK');
    out.stock = body.stock;
  }
  if (has('description')) out.description = String(body.description ?? '').trim().slice(0, 1000);
  if (has('available')) out.available = body.available === true;
  if (has('spiceLevels')) out.spiceLevels = body.spiceLevels === true;
  return out;
}

@Injectable()
export class MerchantService {
  constructor(
    private storage: StorageService,
    private prisma: PrismaService) {}

  async findByUserId(userId: string) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { userId },
      include: { user: { include: { wallet: true } } },
    });
    if (!merchant) throw new NotFoundException('Merchant profile not found');
    return merchant;
  }

  async createProduct(merchantId: string, data: {
    name: string;
    description?: string;
    price: number;
    category: MerchantCategory;
    imageUrl?: string;
    imageBase64?: string;
    stock?: number;
    spiceLevels?: boolean;
  }) {
    // A base64 upload from the merchant dashboard goes to Bunny CDN first.
    let imageUrl = data.imageUrl;
    if (data.imageBase64) {
      try {
        const uploaded = await this.storage.uploadImage(data.imageBase64, 'products');
        if (uploaded) imageUrl = uploaded;
      } catch (e: any) {
        console.error('[MERCHANT] Product image upload failed:', e?.message);
      }
    }

    return this.prisma.product.create({
      data: {
        merchantId,
        name: data.name,
        description: data.description,
        price: data.price,
        category: data.category,
        imageUrl,
        stock: data.stock ?? 0,
        spiceLevels: !!data.spiceLevels,
        status: ProductStatus.PENDING,
      },
    });
  }


  async createPromotion(merchantId: string, data: { title: string; description?: string; productIds: string[]; comboPrice: number; startsAt: string; endsAt: string }) {
    const title = String(data.title ?? '').trim();
    const productIds = [...new Set((data.productIds ?? []).map(id => String(id)))];
    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);
    if (!title || title.length > 100) throw new BadRequestException('Promotion title is required (maximum 100 characters).');
    if (productIds.length < 2) throw new BadRequestException('A combo promotion must contain at least two different products.');
    if (!Number.isInteger(data.comboPrice) || data.comboPrice <= 0) throw new BadRequestException('Enter a valid combo price.');
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) throw new BadRequestException('Choose valid promotion dates.');
    const durationDays = Math.ceil((endsAt.getTime() - startsAt.getTime()) / 86400000);
    const lastIncludedDay = new Date(endsAt.getTime() - 1);
    if (startsAt.getUTCFullYear() !== lastIncludedDay.getUTCFullYear() || startsAt.getUTCMonth() !== lastIncludedDay.getUTCMonth()) throw new BadRequestException('A promotion must start and finish within the same calendar month.');
    const merchant = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { promoExempt: true } });
    if (!merchant) throw new NotFoundException('Merchant not found.');
    if (!merchant.promoExempt && durationDays > 7) throw new BadRequestException('Promotions may run for a maximum of 7 consecutive days per calendar month unless Zana grants your store an exemption.');
    const products = await this.prisma.product.findMany({ where: { id: { in: productIds }, merchantId, status: ProductStatus.APPROVED, available: true } });
    if (products.length !== productIds.length) throw new BadRequestException('Every combo item must be an approved, available product belonging to your store.');
    const regularTotal = products.reduce((sum, p) => sum + p.price, 0);
    if (data.comboPrice >= regularTotal) throw new BadRequestException('Combo price must be lower than the combined regular product price.');
    if (!merchant.promoExempt) {
      const monthStart = new Date(Date.UTC(startsAt.getUTCFullYear(), startsAt.getUTCMonth(), 1));
      const monthEnd = new Date(Date.UTC(startsAt.getUTCFullYear(), startsAt.getUTCMonth() + 1, 1));
      const existing = await this.prisma.merchantPromotion.findMany({
        where: { merchantId, status: { in: ['PENDING', 'APPROVED', 'ACTIVE'] }, startsAt: { lt: monthEnd }, endsAt: { gt: monthStart } },
        select: { startsAt: true, endsAt: true },
      });
      const used = new Set<number>();
      for (const promo of existing) {
        for (let day = Date.UTC(promo.startsAt.getUTCFullYear(), promo.startsAt.getUTCMonth(), promo.startsAt.getUTCDate()); day < promo.endsAt.getTime(); day += 86400000) {
          if (day >= monthStart.getTime() && day < monthEnd.getTime()) used.add(day);
        }
      }
      for (let day = Date.UTC(startsAt.getUTCFullYear(), startsAt.getUTCMonth(), startsAt.getUTCDate()); day < endsAt.getTime(); day += 86400000) {
        if (day >= monthStart.getTime() && day < monthEnd.getTime()) used.add(day);
      }
      if (used.size > 7) throw new BadRequestException('Your store has a maximum of 7 promotion days per calendar month. Contact Zana to request an exemption.');
    }
    return this.prisma.merchantPromotion.create({
      data: { merchantId, title, description: data.description?.trim() || null, comboPrice: data.comboPrice, startsAt, endsAt,
        items: { create: productIds.map(productId => ({ productId })) } },
      include: { items: { include: { product: true } } },
    });
  }

  async getMyPromotions(merchantId: string) {
    return this.prisma.merchantPromotion.findMany({
      where: { merchantId }, include: { items: { include: { product: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateProductImage(merchantId: string, productId: string, imageBase64: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, merchantId },
    });
    if (!product) throw new NotFoundException('Product not found');

    const uploaded = await this.storage.uploadImage(imageBase64, 'products');
    if (!uploaded) throw new BadRequestException('IMAGE_UPLOAD_UNAVAILABLE');

    return this.prisma.product.update({
      where: { id: productId },
      data: { imageUrl: uploaded },
    });
  }

  async getMyProducts(merchantId: string) {
    return this.prisma.product.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateProduct(productId: string, merchantId: string, data: Partial<{
    name: string;
    description: string;
    price: number;
    stock: number;
    available: boolean;
    imageUrl: string;
  }>) {
    const product = await this.prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw new NotFoundException('Product not found');
    if (product.merchantId !== merchantId) throw new ForbiddenException('Not your product');

    // Editing an approved product re-queues it for admin review.
    const requiresReview = ['name', 'description', 'price', 'stock'].some((key) => Object.prototype.hasOwnProperty.call(data, key));
    const status = requiresReview && product.status === ProductStatus.APPROVED ? ProductStatus.PENDING : product.status;
    return this.prisma.product.update({ where: { id: productId }, data: { ...data, status } });
  }

  async updateLocation(userId: string, lat: number, lng: number, address?: string) {
    const merchant = await this.findByUserId(userId);
    if (!isValidCoordinate(lat, lng) || !isWithinServiceBounds(lat, lng)) throw new BadRequestException('INVALID_COORDINATES');
    // A merchant-submitted point is only a proposal: it stays out of nearby
    // discovery until an admin verifies it.
    return this.prisma.merchant.update({
      where: { id: merchant.id },
      data: {
        businessLat: lat, businessLng: lng, businessAddress: address,
        locationStatus: 'PENDING_VERIFICATION', locationVerifiedAt: null, locationVerifiedById: null,
      },
    });
  }


  async deleteProduct(userId: string, productId: string) {
    const merchant = await this.findByUserId(userId);
    const product = await this.prisma.product.findUnique({ where: { id: productId } });
    if (!product || product.merchantId !== merchant.id) throw new Error('Not your product');
    return this.prisma.product.delete({ where: { id: productId } });
  }

  // Merchant controls how long they need to prepare an order and how long
  // delivery usually takes — the customer sees the sum as an ETA.
  async setOpen(userId: string, isOpen: boolean) {
    const merchant = await this.findByUserId(userId);
    if (typeof isOpen !== 'boolean') throw new BadRequestException('IS_OPEN_REQUIRED');
    return this.prisma.merchant.update({ where: { id: merchant.id }, data: { isOpen }, select: { id: true, isOpen: true, openingHours: true } });
  }

  async setHours(userId: string, hours: unknown) {
    const merchant = await this.findByUserId(userId);
    let parsed;
    try { parsed = validateOpeningHours(hours); } catch { throw new BadRequestException('OPENING_HOURS_INVALID'); }
    return this.prisma.merchant.update({ where: { id: merchant.id }, data: { openingHours: parsed as any ?? Prisma.DbNull }, select: { id: true, isOpen: true, openingHours: true } });
  }

  // Extra outlets. Admin creates and verifies them; the shop can see their status.
  myBranches(merchantId: string) {
    return this.prisma.merchantBranch.findMany({ where: { merchantId }, orderBy: { createdAt: 'asc' } });
  }

  // Ratings and written reviews for this shop: summary, 1-5 star spread and the latest comments.
  async myReviews(userId: string, take = 50) {
    const merchant = await this.findByUserId(userId);
    const where = { merchantId: merchant.id, target: 'MERCHANT' as any };
    const [rows, spread] = await Promise.all([
      this.prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, take: Math.min(take, 100), include: { fromUser: { select: { firstName: true } } } }),
      this.prisma.review.groupBy({ by: ['rating'], where, _count: { rating: true } }),
    ]);
    const count = spread.reduce((s, r) => s + r._count.rating, 0);
    const sum = spread.reduce((s, r) => s + r.rating * r._count.rating, 0);
    const distribution: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    for (const r of spread) distribution[String(r.rating)] = r._count.rating;
    return {
      average: count ? Math.round((sum / count) * 10) / 10 : null,
      count,
      distribution,
      reviews: rows.map(r => ({ id: r.id, rating: r.rating, comment: r.comment, createdAt: r.createdAt, customerName: r.fromUser?.firstName ?? 'Customer', orderId: r.orderId })),
    };
  }

  async updateTimings(userId: string, prepMinutes?: number, deliveryMinutes?: number) {
    const merchant = await this.findByUserId(userId);
    const data: any = {};
    if (typeof prepMinutes === 'number') {
      if (!Number.isInteger(prepMinutes) || prepMinutes < 1 || prepMinutes > 240) throw new BadRequestException('PREP_MINUTES_OUT_OF_RANGE');
      data.prepMinutes = prepMinutes;
    }
    if (typeof deliveryMinutes === 'number') {
      if (!Number.isInteger(deliveryMinutes) || deliveryMinutes < 1 || deliveryMinutes > 240) throw new BadRequestException('DELIVERY_MINUTES_OUT_OF_RANGE');
      data.deliveryMinutes = deliveryMinutes;
    }
    if (Object.keys(data).length === 0) throw new BadRequestException('TIMING_REQUIRED');
    return this.prisma.merchant.update({ where: { id: merchant.id }, data });
  }


  // Storefront imagery — the logo and cover shown on the merchant card.
  async updateBranding(userId: string, data: { logoBase64?: string; coverBase64?: string }) {
    const merchant = await this.findByUserId(userId);
    const patch: any = {};

    if (data.logoBase64) {
      const url = await this.storage.uploadImage(data.logoBase64, 'merchant-logos');
      if (url) patch.logoUrl = url;
    }
    if (data.coverBase64) {
      const url = await this.storage.uploadImage(data.coverBase64, 'merchant-covers');
      if (url) patch.coverUrl = url;
    }
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('NO_IMAGE_PROVIDED');
    }

    return this.prisma.merchant.update({ where: { id: merchant.id }, data: patch });
  }


  // An admin filling in a shop's menu for them. The admin is the reviewer, so
  // the product goes live without sitting in the approval queue.
  async adminCreateProduct(merchantId: string, body: AdminProductInput) {
    const merchant = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { id: true, category: true } });
    if (!merchant) throw new NotFoundException('Merchant not found');
    const data = cleanAdminProduct(body, false);
    const category = body.category ?? (merchant.category as MerchantCategory);
    if (!Object.values(MerchantCategory).includes(category)) throw new BadRequestException('INVALID_CATEGORY');
    const product = await this.createProduct(merchant.id, {
      name: data.name!, description: data.description, price: data.price!, stock: data.stock,
      spiceLevels: data.spiceLevels, category, imageBase64: body.imageBase64,
    });
    return this.prisma.product.update({ where: { id: product.id }, data: { status: ProductStatus.APPROVED } });
  }

  async adminUpdateProduct(merchantId: string, productId: string, body: AdminProductInput) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, merchantId } });
    if (!product) throw new NotFoundException('Product not found');
    const data = cleanAdminProduct(body, true);
    if (body.imageBase64) await this.updateProductImage(merchantId, productId, body.imageBase64);
    return this.prisma.product.update({ where: { id: productId }, data });
  }

  /** Everything an admin needs about one merchant, in one call. */
  async adminWorkspace(merchantId: string) {
    const m: any = await this.prisma.merchant.findUnique({
      where: { id: merchantId },
      include: { user: { select: { firstName: true, lastName: true, phone: true, email: true, wallet: { select: { balance: true } } } } },
    });
    if (!m) throw new NotFoundException('Merchant not found');
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [products, orders, rating, byStatus, delivered] = await Promise.all([
      this.prisma.product.findMany({ where: { merchantId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.order.findMany({
        where: { merchantId }, orderBy: { createdAt: 'desc' }, take: 60,
        include: { customer: { select: { firstName: true, lastName: true, phone: true } }, items: { include: { product: { select: { name: true } } } } },
      }),
      this.prisma.review.aggregate({ where: { merchantId, target: 'MERCHANT' as any }, _avg: { rating: true }, _count: { rating: true } }),
      this.prisma.order.groupBy({ by: ['status'], where: { merchantId, createdAt: { gte: since } }, _count: true }),
      this.prisma.order.aggregate({ where: { merchantId, status: 'DELIVERED', createdAt: { gte: since } }, _sum: { total: true, deliveryFee: true } }),
    ]);
    return {
      merchant: {
        id: m.id, businessName: m.businessName, branch: m.branch, status: m.status, category: m.category, merchantType: m.merchantType,
        isOpen: m.isOpen, isOpenNow: isOpenNow(m), openingHours: m.openingHours, prepMinutes: m.prepMinutes, deliveryMinutes: m.deliveryMinutes,
        businessAddress: m.businessAddress, businessLat: m.businessLat, businessLng: m.businessLng, locationStatus: m.locationStatus,
        featured: m.featured, logoUrl: m.logoUrl, coverUrl: m.coverUrl, whatsappPhone: m.whatsappPhone,
        owner: { name: [m.user?.firstName, m.user?.lastName].filter(Boolean).join(' '), phone: m.user?.phone, email: m.user?.email },
        walletBalance: m.user?.wallet?.balance ?? 0,
      },
      rating: { average: rating._avg.rating, count: rating._count.rating },
      stats30d: {
        byStatus: Object.fromEntries(byStatus.map(r => [r.status, r._count])),
        revenue: Math.max(0, (delivered._sum.total ?? 0) - (delivered._sum.deliveryFee ?? 0)),
      },
      products, orders,
      packaging: await merchantPackagingPosition(this.prisma, merchantId),
    };
  }
}
