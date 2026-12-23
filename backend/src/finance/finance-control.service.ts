import { BadRequestException, Injectable } from '@nestjs/common';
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
  topupRefundFee: 300,            // payout cost kept when refunding a top-up to MoMo
  topupRefundWindowDays: 30,
  topupRefundPercent: 3.5,        // plus this % of the refunded top-up, on top of topupRefundFee
  walletServiceChargeEnabled: false, // master switch for the wallet service charge
  walletServiceChargePercent: 3.5,   // added to the price of anything paid from the wallet
  bicycleDiscountPercent: 40,        // bicycle deliveries cost this much less than the motorbike price
  bicycleMaxKm: 4,                   // longest bicycle delivery, and the food range open to bicycle couriers
};
export type FinanceConfig = typeof FINANCE_DEFAULTS;

/** Refund fee for a top-up: a flat part plus a percentage of the refunded top-up (whole francs). */
export function topupRefundFeeFor(amount: number, cfg: Pick<FinanceConfig, 'topupRefundFee' | 'topupRefundPercent'>): number {
  return Math.max(0, Math.round(cfg.topupRefundFee)) + Math.max(0, Math.round((amount * cfg.topupRefundPercent) / 100));
}

/** Service charge added to the price of a wallet purchase. 0 when the switch is off. Whole francs. */
export function serviceChargeFor(amount: number, cfg: Pick<FinanceConfig, 'walletServiceChargeEnabled' | 'walletServiceChargePercent'>): number {
  if (!cfg.walletServiceChargeEnabled || !(amount > 0) || !(cfg.walletServiceChargePercent > 0)) return 0;
  return Math.round((amount * cfg.walletServiceChargePercent) / 100);
}

/** Reads the finance config straight from the database (for services that do not inject FinanceControlService). */
export async function loadFinanceConfig(prisma: any): Promise<FinanceConfig> {
  const rows = await prisma.financeSetting.findMany();
  const out: any = { ...FINANCE_DEFAULTS };
  for (const r of rows) if (r.key in FINANCE_DEFAULTS) out[r.key] = r.value;
  return out;
}

/** Records the service charge of a wallet purchase as its own ledger row, so refunds and reports can find it. */
export const SERVICE_CHARGE_REF = 'SERVICE_CHARGE:';

/** Eversend payout cost for a market run (float + earnings), folded into product prices. */
export async function getMarketPayoutCost(prisma: any): Promise<number> {
  const row = await prisma.financeSetting.findUnique({ where: { key: 'marketPayoutCostPerOrder' } }).catch(() => null);
  const v = Number(row?.value);
  return Number.isFinite(v) && v >= 0 ? v : FINANCE_DEFAULTS.marketPayoutCostPerOrder;
}

/**
 * Spread a flat cost across order lines as a whole-franc per-unit uplift, rounding up so Zana never
 * under-recovers. Heavier lines carry more of it. Returns productId -> extra RWF per unit.
 */
export function spreadCostAcrossLines(lines: { productId: string; unitPrice: number; quantity: number }[], cost: number): Map<string, number> {
  const out = new Map<string, number>();
  const total = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  if (cost <= 0 || total <= 0) return out;
  for (const l of lines) {
    const share = (cost * l.unitPrice * l.quantity) / total;
    out.set(l.productId, Math.ceil(share / l.quantity));
  }
  return out;
}

/**
 * Server-side cash guard. A driver whose outstanding obligation to Zana (unsettled commission debt)
 * has reached his limit cannot take more cash jobs; card/mobile-money jobs stay open. Eligibility
 * returns by itself the moment the debt is paid, because it is computed live from the debt records.
 */
export async function assertCashAllowed(prisma: any, driverId: string, paymentMethod: string | null | undefined, amount = 0) {
  if (String(paymentMethod ?? '').toUpperCase() !== 'CASH') return;
  const [rows, driver, debts] = await Promise.all([
    prisma.financeSetting.findMany(),
    prisma.driver.findUnique({ where: { id: driverId }, select: { cashExposureLimit: true, cashRestricted: true } }),
    prisma.commissionDebt.findMany({ where: { driverId, paidAt: null }, select: { amount: true, settledAmount: true } }),
  ]);
  const cfg: any = { ...FINANCE_DEFAULTS };
  for (const r of rows) if (r.key in FINANCE_DEFAULTS) cfg[r.key] = r.value;
  if (driver?.cashRestricted) throw new BadRequestException('CASH_RESTRICTED');
  const outstanding = debts.reduce((s: number, d: any) => s + Math.max(0, d.amount - (d.settledAmount ?? 0)), 0);
  const limit = driver?.cashExposureLimit ?? cfg.cashExposureLimit;
  if (limit > 0 && outstanding >= limit) throw new BadRequestException(`CASH_LIMIT_REACHED:${outstanding}:${limit}`);
  if (cfg.maxCashPerRide > 0 && amount > cfg.maxCashPerRide) throw new BadRequestException(`CASH_RIDE_TOO_LARGE:${cfg.maxCashPerRide}`);
  if (cfg.maxOutstandingCashRides > 0 && debts.length >= cfg.maxOutstandingCashRides) throw new BadRequestException(`CASH_LIMIT_REACHED:${outstanding}:${limit}`);
}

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
