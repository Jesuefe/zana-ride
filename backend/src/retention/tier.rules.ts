// Customer tiers: based on completed rides, orders and parcels in the last 90 days.
export type Tier = 'MEMBER' | 'SILVER' | 'GOLD';
export type TierConfig = { silverMin: number; goldMin: number; silverMultiplier: number; goldMultiplier: number; monthlyBonusBudgetPoints: number };
export const DEFAULT_TIERS: TierConfig = { silverMin: 4, goldMin: 10, silverMultiplier: 1.25, goldMultiplier: 1.5, monthlyBonusBudgetPoints: 20000 };
export function mergeTierConfig(over: unknown): TierConfig {
  const out: any = { ...DEFAULT_TIERS };
  if (over && typeof over === 'object') {
    const n = (k: string, min: number, max: number, round: (v: number) => number) => { const v = Number((over as any)[k]); if (Number.isFinite(v) && v >= min && v <= max) out[k] = round(v); };
    n('silverMin', 1, 100, Math.round); n('goldMin', 1, 200, Math.round); n('silverMultiplier', 1, 3, v => Math.round(v * 100) / 100); n('goldMultiplier', 1, 3, v => Math.round(v * 100) / 100); n('monthlyBonusBudgetPoints', 0, 10_000_000, Math.round);
  }
  if (out.goldMin <= out.silverMin) out.goldMin = out.silverMin + 1;
  if (out.goldMultiplier < out.silverMultiplier) out.goldMultiplier = out.silverMultiplier;
  return out;
}
export const tierOf = (count90: number, c: TierConfig): Tier => (count90 >= c.goldMin ? 'GOLD' : count90 >= c.silverMin ? 'SILVER' : 'MEMBER');
export const multiplierFor = (t: Tier, c: TierConfig) => (t === 'GOLD' ? c.goldMultiplier : t === 'SILVER' ? c.silverMultiplier : 1);
export function progressOf(count90: number, c: TierConfig) {
  const tier = tierOf(count90, c);
  const next: Tier | null = tier === 'MEMBER' ? 'SILVER' : tier === 'SILVER' ? 'GOLD' : null;
  return { tier, count90, next, needed: next === 'SILVER' ? c.silverMin - count90 : next === 'GOLD' ? c.goldMin - count90 : 0, multiplier: multiplierFor(tier, c), priorityHelp: tier === 'GOLD' };
}
// Spend is multiplied before it becomes points. Bonus = extra whole points the multiplier added.
export function spendWithTier(spend: number, carry: number, per: number, mult: number) {
  const base = Math.floor((carry + spend) / per);
  const total = carry + Math.round(spend * mult);
  const earned = Math.floor(total / per);
  return { earned, bonus: Math.max(0, earned - base), carry: total % per };
}
