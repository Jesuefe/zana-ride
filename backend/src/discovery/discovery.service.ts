import { BadRequestException, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { bikeFareForDistance } from '../common/delivery-fee';
import {
  MIN_RESULTS_BEFORE_EXPANDING, RADIUS_STEPS_KM, boundingBox, formatDistance, haversineKm,
  isValidCoordinate, isWithinServiceBounds,
} from '../common/geo';

export interface DiscoveryQuery {
  lat: number;
  lng: number;
  radiusKm?: number;
  category?: string;
  q?: string;
  page?: number;
  limit?: number;
}

type Outlet = { merchantId: string; outletId: string | null; outletName: string | null; lat: number; lng: number };

@Injectable()
export class DiscoveryService {
  constructor(private prisma: PrismaService, private email: EmailService) {}

  // Distance always comes from the customer's real coordinates and a VERIFIED
  // outlet. Merchants/branches without verified coordinates never appear.
  async nearby(query: DiscoveryQuery) {
    if (!isValidCoordinate(query.lat, query.lng)) throw new BadRequestException('INVALID_LOCATION');
    const limit = Math.min(Math.max(Math.floor(query.limit ?? 20), 1), 50);
    const page = Math.max(Math.floor(query.page ?? 1), 1);

    // A fixed radius is honoured as-is; otherwise widen 3 -> 5 -> 10 km until there are enough results.
    const steps = query.radiusKm ? [Math.min(Math.max(query.radiusKm, 0.5), 25)] : [...RADIUS_STEPS_KM];
    let radiusKm = steps[0];
    let rows: any[] = [];
    for (const step of steps) {
      radiusKm = step;
      rows = await this.searchWithin(query, step);
      if (rows.length >= MIN_RESULTS_BEFORE_EXPANDING) break;
    }

    const total = rows.length;
    const start = (page - 1) * limit;
    return {
      items: rows.slice(start, start + limit),
      total,
      page,
      limit,
      hasMore: start + limit < total,
      radiusKm,
      expanded: !query.radiusKm && radiusKm > RADIUS_STEPS_KM[0],
    };
  }

  private async searchWithin(query: DiscoveryQuery, radiusKm: number) {
    const box = boundingBox(query.lat, query.lng, radiusKm);
    const inBox = { gte: undefined as number | undefined, lte: undefined as number | undefined };
    const latRange = { ...inBox, gte: box.latMin, lte: box.latMax };
    const lngRange = { ...inBox, gte: box.lngMin, lte: box.lngMax };

    const productWhere: any = { status: 'APPROVED', available: true, ...(query.category ? { category: query.category } : {}) };
    const merchants = await this.prisma.merchant.findMany({
      where: {
        status: 'APPROVED',
        ...(query.category ? { category: query.category as any } : {}),
        ...(query.q ? { businessName: { contains: query.q, mode: 'insensitive' } } : {}),
        products: { some: productWhere },
        OR: [
          { locationStatus: 'VERIFIED', businessLat: latRange, businessLng: lngRange },
          { branches: { some: { active: true, locationStatus: 'VERIFIED', lat: latRange, lng: lngRange } } },
        ],
      },
      select: {
        id: true, businessName: true, branch: true, category: true, logoUrl: true, coverUrl: true,
        prepMinutes: true, deliveryMinutes: true, businessAddress: true,
        locationStatus: true, businessLat: true, businessLng: true,
        branches: {
          where: { active: true, locationStatus: 'VERIFIED' },
          select: { id: true, name: true, address: true, lat: true, lng: true },
        },
      },
    });

    const out: any[] = [];
    for (const m of merchants) {
      const outlets: Outlet[] = [];
      if (m.locationStatus === 'VERIFIED' && m.businessLat != null && m.businessLng != null) {
        outlets.push({ merchantId: m.id, outletId: null, outletName: m.branch ?? null, lat: m.businessLat, lng: m.businessLng });
      }
      for (const b of m.branches) {
        if (b.lat != null && b.lng != null) outlets.push({ merchantId: m.id, outletId: b.id, outletName: b.name, lat: b.lat, lng: b.lng });
      }
      let best: { o: Outlet; km: number } | null = null;
      for (const o of outlets) {
        const km = haversineKm(query.lat, query.lng, o.lat, o.lng);
        if (km <= radiusKm && (!best || km < best.km)) best = { o, km };
      }
      if (!best) continue;
      const distKm = Math.round(best.km * 10) / 10;
      out.push({
        id: m.id,
        businessName: m.businessName,
        branch: best.o.outletName,
        outletId: best.o.outletId,
        category: m.category,
        logoUrl: m.logoUrl,
        coverUrl: m.coverUrl,
        distKm,
        distanceText: formatDistance(best.km),
        deliveryFee: bikeFareForDistance(best.km),
        prepMinutes: m.prepMinutes ?? 20,
        deliveryMinutes: m.deliveryMinutes ?? 25,
        etaMinutes: (m.prepMinutes ?? 20) + (m.deliveryMinutes ?? 25),
      });
    }
    return out.sort((a, b) => a.distKm - b.distKm || a.businessName.localeCompare(b.businessName));
  }

  // ── Admin: coordinates and branches ───────────────────────────────────
  private checkPoint(lat: unknown, lng: unknown) {
    if (!isValidCoordinate(lat, lng)) throw new BadRequestException('INVALID_COORDINATES');
    if (!isWithinServiceBounds(lat as number, lng as number)) throw new BadRequestException('COORDINATES_OUTSIDE_SERVICE_AREA');
  }

  private async audit(actorId: string, action: string, entityId: string, meta: Record<string, unknown>) {
    try {
      await this.prisma.auditLog.create({
        data: { actorId, action, entityType: 'MerchantLocation', entityId, metadataJson: JSON.stringify(meta) },
      });
    } catch { /* audit is best-effort, never blocks the change */ }
  }

  async setMerchantLocation(adminId: string, merchantId: string, lat: number, lng: number, address?: string) {
    this.checkPoint(lat, lng);
    const merchant = await this.prisma.merchant.findUnique({ where: { id: merchantId } });
    if (!merchant) throw new NotFoundException('MERCHANT_NOT_FOUND');
    const updated = await this.prisma.merchant.update({
      where: { id: merchantId },
      data: {
        businessLat: lat, businessLng: lng,
        ...(address !== undefined ? { businessAddress: address } : {}),
        locationStatus: 'VERIFIED', locationVerifiedAt: new Date(), locationVerifiedById: adminId,
        locationRejectionReason: null,
      },
    });
    await this.audit(adminId, 'MERCHANT_LOCATION_SET', merchantId, {
      before: { lat: merchant.businessLat, lng: merchant.businessLng, status: merchant.locationStatus }, after: { lat, lng },
    });
    return updated;
  }

  // Loads the merchant for a location decision. `seen` is the pin the admin
  // actually looked at: if the merchant moved it meanwhile, nothing is decided.
  private async locationUnderReview(merchantId: string, seen?: { lat?: number; lng?: number }) {
    const m = await this.prisma.merchant.findUnique({
      where: { id: merchantId },
      include: { user: { select: { email: true, firstName: true } } },
    });
    if (!m) throw new NotFoundException('MERCHANT_NOT_FOUND');
    if (m.businessLat == null || m.businessLng == null) throw new BadRequestException('NO_COORDINATES_TO_VERIFY');
    if (seen?.lat != null && seen?.lng != null && (Math.abs(seen.lat - m.businessLat) > 1e-6 || Math.abs(seen.lng - m.businessLng) > 1e-6)) {
      throw new ConflictException('The merchant changed the pin. Refresh and check the new location.');
    }
    return m;
  }

  // The decision is saved first; a mail problem must not undo it, so the
  // admin is told whether the message went out.
  private async mailDecision(m: any, reason: string | null): Promise<boolean> {
    if (!m.user?.email) return false;
    try {
      return await this.email.sendLocationDecision(m.user.email, {
        firstName: m.user.firstName, businessName: m.businessName,
        lat: m.businessLat, lng: m.businessLng, rejectionReason: reason,
      });
    } catch { return false; }
  }

  // Verify the coordinates the merchant submitted themselves.
  async verifyMerchantLocation(adminId: string, merchantId: string, seen?: { lat?: number; lng?: number }) {
    const m = await this.locationUnderReview(merchantId, seen);
    this.checkPoint(m.businessLat, m.businessLng);
    const updated = await this.prisma.merchant.update({
      where: { id: merchantId },
      data: { locationStatus: 'VERIFIED', locationVerifiedAt: new Date(), locationVerifiedById: adminId, locationRejectionReason: null },
    });
    await this.audit(adminId, 'MERCHANT_LOCATION_VERIFIED', merchantId, { lat: m.businessLat, lng: m.businessLng });
    // Pressing accept twice must not mail the merchant twice.
    const emailSent = m.locationStatus === 'VERIFIED' ? false : await this.mailDecision(m, null);
    return { ...updated, emailSent };
  }

  async rejectMerchantLocation(adminId: string, merchantId: string, reason: string, seen?: { lat?: number; lng?: number }) {
    const clean = String(reason ?? '').trim();
    if (clean.length < 5) throw new BadRequestException('Write the reason for rejection (at least 5 characters).');
    if (clean.length > 500) throw new BadRequestException('Keep the reason under 500 characters.');
    const m = await this.locationUnderReview(merchantId, seen);
    const updated = await this.prisma.merchant.update({
      where: { id: merchantId },
      data: { locationStatus: 'REJECTED', locationVerifiedAt: null, locationVerifiedById: null, locationRejectionReason: clean },
    });
    await this.audit(adminId, 'MERCHANT_LOCATION_REJECTED', merchantId, { lat: m.businessLat, lng: m.businessLng, reason: clean });
    const emailSent = await this.mailDecision(m, clean);
    return { ...updated, emailSent };
  }

  async unverifyMerchantLocation(adminId: string, merchantId: string) {
    const m = await this.prisma.merchant.findUnique({ where: { id: merchantId } });
    if (!m) throw new NotFoundException('MERCHANT_NOT_FOUND');
    const updated = await this.prisma.merchant.update({
      where: { id: merchantId },
      data: { locationStatus: m.businessLat != null ? 'PENDING_VERIFICATION' : 'UNSET', locationVerifiedAt: null, locationVerifiedById: null, locationRejectionReason: null },
    });
    await this.audit(adminId, 'MERCHANT_LOCATION_UNVERIFIED', merchantId, {});
    return updated;
  }

  // Featured shops appear first on the customer app. Rank 1 is the top slot.
  async setFeatured(adminId: string, merchantId: string, featured: boolean, rank?: number | null) {
    const m = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { id: true } });
    if (!m) throw new NotFoundException('MERCHANT_NOT_FOUND');
    if (typeof featured !== 'boolean') throw new BadRequestException('FEATURED_REQUIRED');
    if (rank != null && (!Number.isInteger(rank) || rank < 1 || rank > 99)) throw new BadRequestException('INVALID_RANK');
    const updated = await this.prisma.merchant.update({
      where: { id: merchantId },
      data: { featured, featuredRank: featured ? (rank ?? null) : null },
      select: { id: true, businessName: true, featured: true, featuredRank: true },
    });
    await this.audit(adminId, featured ? 'MERCHANT_FEATURED' : 'MERCHANT_UNFEATURED', merchantId, { rank: rank ?? null });
    return updated;
  }

  listBranches(merchantId: string) {
    return this.prisma.merchantBranch.findMany({ where: { merchantId }, orderBy: { createdAt: 'asc' } });
  }

  async createBranch(adminId: string, merchantId: string, body: { name: string; address?: string; lat?: number; lng?: number }) {
    const name = String(body?.name ?? '').trim();
    if (name.length < 2 || name.length > 80) throw new BadRequestException('INVALID_BRANCH_NAME');
    const merchant = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { id: true } });
    if (!merchant) throw new NotFoundException('MERCHANT_NOT_FOUND');
    const hasPoint = body.lat != null || body.lng != null;
    if (hasPoint) this.checkPoint(body.lat, body.lng);
    const branch = await this.prisma.merchantBranch.create({
      data: {
        merchantId, name, address: body.address?.trim() || null,
        ...(hasPoint ? { lat: body.lat, lng: body.lng, locationStatus: 'VERIFIED' as const, locationVerifiedAt: new Date(), locationVerifiedById: adminId } : {}),
      },
    });
    await this.audit(adminId, 'MERCHANT_BRANCH_CREATED', branch.id, { merchantId, verified: hasPoint });
    return branch;
  }

  async updateBranch(adminId: string, branchId: string, body: { name?: string; address?: string; lat?: number; lng?: number; active?: boolean }) {
    const existing = await this.prisma.merchantBranch.findUnique({ where: { id: branchId } });
    if (!existing) throw new NotFoundException('BRANCH_NOT_FOUND');
    const data: any = {};
    if (body.name !== undefined) {
      const n = String(body.name).trim();
      if (n.length < 2 || n.length > 80) throw new BadRequestException('INVALID_BRANCH_NAME');
      data.name = n;
    }
    if (body.address !== undefined) data.address = body.address?.trim() || null;
    if (typeof body.active === 'boolean') data.active = body.active;
    if (body.lat !== undefined || body.lng !== undefined) {
      this.checkPoint(body.lat, body.lng);
      Object.assign(data, { lat: body.lat, lng: body.lng, locationStatus: 'VERIFIED', locationVerifiedAt: new Date(), locationVerifiedById: adminId });
    }
    const branch = await this.prisma.merchantBranch.update({ where: { id: branchId }, data });
    await this.audit(adminId, 'MERCHANT_BRANCH_UPDATED', branchId, { fields: Object.keys(data) });
    return branch;
  }
}
