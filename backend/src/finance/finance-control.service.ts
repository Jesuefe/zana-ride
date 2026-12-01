import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const FINANCE_DEFAULTS = {
  withdrawalFeeTotal: 300,        // charged to driver/merchant on wallet withdrawals
  withdrawalProviderCost: 200,    // Eversend payout cost
  cashExposureLimit: 10000,       // default per-driver outstanding cash obligation limit
  maxCashPerRide: 0,              // 0 = no limit
  maxOutstandingCashRides: 0,     // 0 = no limit
  maxSurgeMultiplier: 1.5,
  surgeEnabled: false,
  marketPayoutCostPerOrder: 400,  // two Eversend payouts, folded into prices
  pinMaxAttempts: 5,
  pinLockMinutes: 30,
  pinResetCooldownHours: 24,
};
export type FinanceConfig = typeof FINANCE_DEFAULTS;

@Injectable()
export class FinanceControlService {
  constructor(private prisma: PrismaService) {}

  async getConfig(): Promise<FinanceConfig> {
    const rows = await this.prisma.financeSetting.findMany();
    const out: any = { ...FINANCE_DEFAULTS };
    for (const r of rows) if (r.key in FINANCE_DEFAULTS) out[r.key] = r.value;
    return out;
  }

  async setConfig(actorId: string | null, patch: Partial<FinanceConfig>) {
    const before = await this.getConfig();
    for (const [k, v] of Object.entries(patch)) {
      if (!(k in FINANCE_DEFAULTS)) continue;
      if (typeof v !== typeof (FINANCE_DEFAULTS as any)[k]) continue;
      if (typeof v === 'number' && (!Number.isFinite(v) || v < 0)) continue;
      await this.prisma.financeSetting.upsert({
        where: { key: k }, update: { value: v as any, updatedBy: actorId }, create: { key: k, value: v as any, updatedBy: actorId },
      });
    }
    const after = await this.getConfig();
    await this.audit(actorId, 'FINANCE_CONFIG_UPDATE', 'FinanceSetting', null, before, after);
    return after;
  }

  async audit(actorId: string | null, action: string, entity: string, entityId: string | null, before?: any, after?: any) {
    try {
      await this.prisma.financialAuditLog.create({
        data: { actorId, action, entity, entityId, before: before ?? undefined, after: after ?? undefined },
      });
    } catch (e: any) { console.error('[FIN-AUDIT] failed:', e?.message); }
  }

  /** Outstanding cash obligation = unsettled commission debt owed by the driver to Zana. */
  async cashExposure(driverId: string) {
    const debts = await this.prisma.commissionDebt.findMany({ where: { driverId, paidAt: null }, select: { amount: true, settledAmount: true } });
    const outstanding = debts.reduce((s, d) => s + Math.max(0, d.amount - (d.settledAmount ?? 0)), 0);
    const cfg = await this.getConfig();
    const driver = await this.prisma.driver.findUnique({ where: { id: driverId }, select: { cashExposureLimit: true, cashRestricted: true, cashRestrictedReason: true } });
    const limit = driver?.cashExposureLimit ?? cfg.cashExposureLimit;
    return { outstanding, limit, openDebts: debts.length, restricted: Boolean(driver?.cashRestricted) || (limit > 0 && outstanding >= limit), manual: Boolean(driver?.cashRestricted), reason: driver?.cashRestrictedReason ?? null };
  }
}
