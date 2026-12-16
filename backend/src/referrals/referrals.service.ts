import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { POINT_VALUE_RWF } from '../trips/points.service';
import { DEFAULT_REFERRAL_CONFIG, ReferralConfig, canReward, checkApply, makeCode, mergeReferralConfig, normalizeCode } from './referral.rules';

type U = { sub: string; role: string };
const monthStart = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

@Injectable()
export class ReferralsService {
  private log = new Logger('Referrals');
  constructor(private prisma: PrismaService) {}

  async config(): Promise<ReferralConfig> {
    const row = await this.prisma.supportConfig.findUnique({ where: { key: 'referral-config' } });
    try { return mergeReferralConfig(row ? JSON.parse(row.value) : null); } catch { return DEFAULT_REFERRAL_CONFIG; }
  }
  async setConfig(u: U, body: unknown) {
    this.admin(u);
    const next = mergeReferralConfig(body);
    await this.prisma.supportConfig.upsert({ where: { key: 'referral-config' }, create: { key: 'referral-config', value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
    await this.prisma.auditLog.create({ data: { actorId: u.sub, action: 'REFERRAL_CONFIG_CHANGED', entityType: 'SUPPORT_CONFIG', entityId: 'referral-config', afterJson: JSON.stringify(next) } }).catch(() => undefined);
    return next;
  }
  private admin(u: U) { if (u.role !== 'ADMIN') throw new ForbiddenException('Only an admin can do this'); }

  private async codeFor(userId: string): Promise<string> {
    const have = await this.prisma.referralCode.findUnique({ where: { userId } });
    if (have) return have.code;
    for (let i = 0; i < 8; i++) {
      try { return (await this.prisma.referralCode.create({ data: { userId, code: makeCode() } })).code; }
      catch (e: any) { if (e?.code !== 'P2002') throw e; const again = await this.prisma.referralCode.findUnique({ where: { userId } }); if (again) return again.code; }
    }
    throw new BadRequestException('Could not make a code, please try again');
  }

  async mine(userId: string) {
    const [code, cfg, sent, got] = await Promise.all([this.codeFor(userId), this.config(), this.prisma.referral.findMany({ where: { referrerId: userId }, select: { status: true } }), this.prisma.referral.findUnique({ where: { refereeId: userId }, select: { status: true } })]);
    return { code, rewardPoints: cfg.rewardPoints, rewardRwf: cfg.rewardPoints * POINT_VALUE_RWF, invited: sent.length, rewarded: sent.filter(s => s.status === 'REWARDED').length, pending: sent.filter(s => ['PENDING', 'HELD'].includes(s.status)).length, usedACode: Boolean(got), myStatus: got?.status ?? null };
  }

  private async hasActivity(userId: string) {
    const [t, o, d] = await Promise.all([
      this.prisma.trip.count({ where: { customerId: userId, status: 'RIDE_COMPLETED' } }),
      this.prisma.order.count({ where: { customerId: userId, status: 'DELIVERED' } }),
      this.prisma.delivery.count({ where: { customerId: userId, status: 'DELIVERED' } }),
    ]);
    return t + o + d > 0;
  }

  async apply(userId: string, rawCode: string) {
    const code = normalizeCode(rawCode);
    if (!code) throw new BadRequestException('Enter a code');
    const [cfg, me, owner] = await Promise.all([this.config(), this.prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, emergencyContactPhone: true, role: true } }), this.prisma.referralCode.findUnique({ where: { code } })]);
    if (!me || me.role !== 'CUSTOMER') throw new ForbiddenException('Invite codes are for customers');
    const referrer = owner ? await this.prisma.user.findUnique({ where: { id: owner.userId }, select: { emergencyContactPhone: true } }) : null;
    const hourAgo = new Date(Date.now() - 3600_000);
    const [already, hasActivity, burst] = await Promise.all([
      this.prisma.referral.findUnique({ where: { refereeId: userId } }), this.hasActivity(userId),
      owner ? this.prisma.referral.count({ where: { referrerId: owner.userId, createdAt: { gte: hourAgo } } }) : Promise.resolve(0),
    ]);
    const shared = Boolean(me.emergencyContactPhone && referrer?.emergencyContactPhone && me.emergencyContactPhone === referrer.emergencyContactPhone);
    const v = checkApply({ referrerId: owner?.userId ?? null, refereeId: userId, refereeSignedUpAt: me.createdAt, refereeHasActivity: hasActivity, alreadyReferred: Boolean(already), sharedContact: shared, recentAppliedToReferrer: burst }, cfg);
    if (v.result === 'REJECT') throw new BadRequestException(v.reason);
    await this.prisma.referral.create({ data: { referrerId: owner!.userId, refereeId: userId, status: v.result === 'HOLD' ? 'HELD' : 'PENDING', note: v.reason ?? null } });
    // The customer is never told about a hold: it is a quiet review.
    return { ok: true, rewardPoints: cfg.rewardPoints, message: `Code accepted. You and your friend each get ${cfg.rewardPoints} Zana Points after your first completed order.` };
  }

  // Pays out once the new customer has completed a first purchase.
  @Interval(30 * 60_000)
  async sweep() {
    try {
      const cfg = await this.config();
      const pending = await this.prisma.referral.findMany({ where: { status: 'PENDING' }, take: 200, orderBy: { createdAt: 'asc' } });
      for (const r of pending) {
        if (!(await this.hasActivity(r.refereeId))) continue;
        const ms = monthStart();
        const [rewards, issued] = await Promise.all([
          this.prisma.referral.count({ where: { referrerId: r.referrerId, status: 'REWARDED', rewardedAt: { gte: ms } } }),
          this.prisma.pointTransaction.aggregate({ where: { reason: 'referral', createdAt: { gte: ms }, amount: { gt: 0 } }, _sum: { amount: true } }),
        ]);
        const ok = canReward({ referrerRewardsThisMonth: rewards, pointsIssuedThisMonth: issued._sum.amount ?? 0 }, cfg);
        if (!ok.ok) { await this.prisma.referral.update({ where: { id: r.id }, data: { status: 'HELD', note: ok.reason } }); continue; }
        await this.pay(r.id, cfg.rewardPoints);
      }
    } catch (e) { this.log.warn(`sweep: ${(e as Error).message}`); }
  }
  private async grant(tx: any, userId: string, points: number, key: string) {
    const acct = await tx.zanaPoints.upsert({ where: { userId }, create: { userId }, update: {} });
    await tx.pointTransaction.create({ data: { pointsId: acct.id, amount: points, reason: 'referral', sourceKey: key, rwfValue: points * POINT_VALUE_RWF } });
    await tx.zanaPoints.update({ where: { id: acct.id }, data: { balance: { increment: points }, totalEarned: { increment: points } } });
  }
  private async pay(id: string, points: number) {
    try {
      await this.prisma.$transaction(async tx => {
        const claimed = await tx.referral.updateMany({ where: { id, status: { in: ['PENDING', 'HELD'] } }, data: { status: 'REWARDED', rewardedAt: new Date(), rewardPoints: points } });
        if (claimed.count === 0) return;
        const r = await tx.referral.findUnique({ where: { id } });
        if (!r || points <= 0) return;
        await this.grant(tx, r.referrerId, points, `referral:${id}:referrer`);
        await this.grant(tx, r.refereeId, points, `referral:${id}:referee`);
      });
    } catch (e: any) { if (e?.code !== 'P2002') throw e; }
  }

  // ---------- admin ----------
  async adminList(u: U, status?: string) {
    this.admin(u);
    const rows = await this.prisma.referral.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 200 });
    const ids = [...new Set(rows.flatMap(r => [r.referrerId, r.refereeId]))];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, phone: true } });
    const name = new Map(users.map(x => [x.id, `${[x.firstName, x.lastName].filter(Boolean).join(' ') || 'Customer'} (${x.phone})`]));
    const cfg = await this.config();
    const ms = monthStart();
    const issued = await this.prisma.pointTransaction.aggregate({ where: { reason: 'referral', createdAt: { gte: ms }, amount: { gt: 0 } }, _sum: { amount: true } });
    const counts = await this.prisma.referral.groupBy({ by: ['status'], _count: { _all: true } });
    return { config: cfg, pointsIssuedThisMonth: issued._sum.amount ?? 0, rwfIssuedThisMonth: (issued._sum.amount ?? 0) * POINT_VALUE_RWF, counts: Object.fromEntries(counts.map(c => [c.status, c._count._all])), rows: rows.map(r => ({ ...r, referrerName: name.get(r.referrerId) ?? 'Customer', refereeName: name.get(r.refereeId) ?? 'Customer' })) };
  }
  async decide(u: U, id: string, decision: string) {
    this.admin(u);
    const r = await this.prisma.referral.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Not found');
    if (r.status !== 'HELD') throw new BadRequestException('Only held referrals can be decided');
    if (decision === 'APPROVE') { await this.prisma.referral.update({ where: { id }, data: { status: 'PENDING', note: 'Approved by admin' } }); }
    else if (decision === 'REJECT') { await this.prisma.referral.update({ where: { id }, data: { status: 'REJECTED', note: 'Rejected by admin' } }); }
    else throw new BadRequestException('Decision must be APPROVE or REJECT');
    await this.prisma.auditLog.create({ data: { actorId: u.sub, action: 'REFERRAL_DECIDED', entityType: 'REFERRAL', entityId: id, afterJson: JSON.stringify({ decision }) } }).catch(() => undefined);
    return { ok: true };
  }
}
