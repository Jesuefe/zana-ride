import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { tierFor } from '../retention/tier.helper';
import { multiplierFor, spendWithTier } from '../retention/tier.rules';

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
    // Silver and Gold customers earn faster, until the month's bonus budget is used. Any failure here means no bonus, never no points.
    let mult = 1;
    try {
      const t = await tierFor(this.prisma, userId);
      mult = multiplierFor(t.tier, t.cfg);
      if (mult > 1) {
        const ms = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
        const used = await this.prisma.pointTransaction.aggregate({ where: { reason: 'tier_bonus', createdAt: { gte: ms } }, _sum: { amount: true } });
        if ((used._sum.amount ?? 0) >= t.cfg.monthlyBonusBudgetPoints) mult = 1;
      }
    } catch { mult = 1; }
    try {
      return await this.prisma.$transaction(async tx => {
        // Claim the purchase first; a repeat call hits the unique key and earns nothing.
        const before = await tx.zanaPoints.findUnique({ where: { id: account.id }, select: { spendCarry: true } });
        const w = spendWithTier(spend, before?.spendCarry ?? 0, SPEND_PER_POINT, mult);
        const earned = w.earned;
        const carry = w.carry;
        await tx.pointTransaction.create({
          data: {
            pointsId: account.id, amount: earned - w.bonus, reason: 'purchase', sourceKey: key, spendRwf: spend,
            rwfValue: (earned - w.bonus) * POINT_VALUE_RWF, orderId: source.orderId ?? null, deliveryId: source.deliveryId ?? null, tripId: source.tripId ?? null,
          },
        });
        if (w.bonus > 0) await tx.pointTransaction.create({ data: { pointsId: account.id, amount: w.bonus, reason: 'tier_bonus', sourceKey: `${key}:bonus`, rwfValue: w.bonus * POINT_VALUE_RWF, orderId: source.orderId ?? null, deliveryId: source.deliveryId ?? null, tripId: source.tripId ?? null } });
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
    const tier = await tierFor(this.prisma, userId).then(t => ({ name: t.tier, next: t.next, needed: t.needed, multiplier: t.multiplier, count90: t.count90, silverMin: t.cfg.silverMin, goldMin: t.cfg.goldMin, silverMultiplier: t.cfg.silverMultiplier, goldMultiplier: t.cfg.goldMultiplier })).catch(() => null);
    const base = { pointValueRwf: POINT_VALUE_RWF, spendPerPoint: SPEND_PER_POINT, minRedeem: MIN_REDEEM_POINTS, tier };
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
