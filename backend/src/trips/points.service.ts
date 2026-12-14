import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// Zana Points: every 10,000 RWF spent earns 1 point, and 1 point is worth 50 RWF, so customers
// get 0.5% back. Spend that does not reach a whole point is carried to the next purchase.
export const SPEND_PER_POINT = 10_000;
export const POINT_VALUE_RWF = 50;
export const MIN_REDEEM_POINTS = 10; // 500 RWF

@Injectable()
export class PointsService {
  constructor(private prisma: PrismaService) {}

  private async ensureAccount(userId: string) {
    return this.prisma.zanaPoints.upsert({
      where: { userId },
      create: { userId, balance: 0, totalEarned: 0 },
      update: {},
    });
  }

  /**
   * Credits points for money spent on a completed purchase. Safe to call twice for the same
   * purchase: the source key is unique, so a purchase can only earn once.
   */
  async earnForSpend(userId: string, spendRwf: number, source: { orderId?: string; deliveryId?: string; tripId?: string }) {
    const key = source.orderId ? `order:${source.orderId}` : source.deliveryId ? `delivery:${source.deliveryId}` : source.tripId ? `trip:${source.tripId}` : null;
    const spend = Math.floor(Number(spendRwf));
    if (!key || !(spend > 0)) return 0;
    const account = await this.ensureAccount(userId);
    try {
      return await this.prisma.$transaction(async tx => {
        // Claim the purchase first; a repeat call hits the unique key and earns nothing.
        const before = await tx.zanaPoints.findUnique({ where: { id: account.id }, select: { spendCarry: true } });
        const total = (before?.spendCarry ?? 0) + spend;
        const earned = Math.floor(total / SPEND_PER_POINT);
        const carry = total % SPEND_PER_POINT;
        await tx.pointTransaction.create({
          data: {
            pointsId: account.id, amount: earned, reason: 'purchase', sourceKey: key, spendRwf: spend,
            rwfValue: earned * POINT_VALUE_RWF, orderId: source.orderId ?? null, deliveryId: source.deliveryId ?? null, tripId: source.tripId ?? null,
          },
        });
        await tx.zanaPoints.update({
          where: { id: account.id },
          data: { balance: { increment: earned }, totalEarned: { increment: earned }, spendCarry: carry },
        });
        return earned;
      });
    } catch (e: any) {
      if (e?.code === 'P2002') return 0; // already counted
      throw e;
    }
  }

  // Rides keep calling this; the same rule now applies to them.
  async earnForRide(userId: string, fare: number, tripId: string) {
    return this.earnForSpend(userId, fare, { tripId });
  }

  // No separate bonus for rating any more.
  async earnForRating(_userId: string) { return 0; }

  async getBalance(userId: string) {
    const account = await this.prisma.zanaPoints.findUnique({
      where: { userId },
      include: { transactions: { orderBy: { createdAt: 'desc' }, take: 20 } },
    });
    const base = { pointValueRwf: POINT_VALUE_RWF, spendPerPoint: SPEND_PER_POINT, minRedeem: MIN_REDEEM_POINTS };
    if (!account) return { ...base, balance: 0, totalEarned: 0, rwfValue: 0, spendCarry: 0, transactions: [] };
    return {
      ...base,
      balance: account.balance,
      totalEarned: account.totalEarned,
      rwfValue: account.balance * POINT_VALUE_RWF,
      spendCarry: account.spendCarry,
      transactions: account.transactions,
    };
  }

  async redeem(userId: string, points: number) {
    const pts = Math.floor(Number(points));
    if (!Number.isFinite(pts) || pts < MIN_REDEEM_POINTS) throw new BadRequestException(`Minimum redemption is ${MIN_REDEEM_POINTS} points`);
    const account = await this.ensureAccount(userId);
    const rwf = pts * POINT_VALUE_RWF;

    // Points leave and money arrives in ONE transaction, so a failure can never lose either side.
    // The balance check is part of the same atomic statement as the decrement, so two racing
    // requests cannot spend the same points twice.
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.zanaPoints.updateMany({ where: { userId, balance: { gte: pts } }, data: { balance: { decrement: pts } } });
      if (claimed.count === 0) throw new BadRequestException('Insufficient points balance');
      const wallet = await tx.wallet.upsert({ where: { userId }, create: { userId, balance: 0 }, update: {} });
      const updated = await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: rwf } } });
      await tx.pointTransaction.create({ data: { pointsId: account.id, amount: -pts, reason: 'redemption', rwfValue: -rwf } });
      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id, amount: rwf, balanceBefore: updated.balance - rwf, balanceAfter: updated.balance,
          reference: `POINTS-REDEEM-${Date.now()}`, description: `Zana Points redeemed (${pts} points)`, status: 'COMPLETED',
        },
      });
      return { pointsRedeemed: pts, rwfCredited: rwf };
    });
  }

  /** For the books: points issued and redeemed, and what Zana still owes customers in points. */
  async adminSummary(from?: Date, to?: Date) {
    const range = from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {};
    const [earned, redeemed, outstanding, carry, holders] = await Promise.all([
      this.prisma.pointTransaction.aggregate({ where: { ...range, amount: { gt: 0 } }, _sum: { amount: true, rwfValue: true, spendRwf: true }, _count: true }),
      this.prisma.pointTransaction.aggregate({ where: { ...range, amount: { lt: 0 } }, _sum: { amount: true, rwfValue: true }, _count: true }),
      this.prisma.zanaPoints.aggregate({ _sum: { balance: true } }),
      this.prisma.zanaPoints.aggregate({ _sum: { spendCarry: true } }),
      this.prisma.zanaPoints.count({ where: { balance: { gt: 0 } } }),
    ]);
    const outstandingPoints = outstanding._sum.balance ?? 0;
    return {
      pointValueRwf: POINT_VALUE_RWF,
      spendPerPoint: SPEND_PER_POINT,
      issuedPoints: earned._sum.amount ?? 0,
      issuedValueRwf: earned._sum.rwfValue ?? 0,
      spendCoveredRwf: earned._sum.spendRwf ?? 0,
      redeemedPoints: Math.abs(redeemed._sum.amount ?? 0),
      redeemedValueRwf: Math.abs(redeemed._sum.rwfValue ?? 0),
      outstandingPoints,
      outstandingLiabilityRwf: outstandingPoints * POINT_VALUE_RWF,
      holdersWithBalance: holders,
      unconvertedSpendRwf: carry._sum.spendCarry ?? 0,
    };
  }
}
