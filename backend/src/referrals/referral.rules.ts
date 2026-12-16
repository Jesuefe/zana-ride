// Pure rules for the invite-a-friend program.
export type ReferralConfig = {
  rewardPoints: number; // points each side gets (1 point = 50 RWF)
  applyWithinDays: number; // a new customer can enter a code only this soon after signing up
  maxRewardsPerReferrerPerMonth: number;
  monthlyPointBudget: number; // all referral points Zana will issue in a month
  burstLimit: number; // more than this many codes applied to one referrer in an hour is held for review
};
export const DEFAULT_REFERRAL_CONFIG: ReferralConfig = { rewardPoints: 20, applyWithinDays: 14, maxRewardsPerReferrerPerMonth: 10, monthlyPointBudget: 20000, burstLimit: 3 };
export function mergeReferralConfig(over: unknown): ReferralConfig {
  const out: any = { ...DEFAULT_REFERRAL_CONFIG };
  if (over && typeof over === 'object') for (const [k, min, max] of [['rewardPoints', 0, 500], ['applyWithinDays', 1, 90], ['maxRewardsPerReferrerPerMonth', 1, 100], ['monthlyPointBudget', 0, 1_000_000], ['burstLimit', 1, 50]] as [string, number, number][]) {
    const v = Number((over as any)[k]); if (Number.isFinite(v) && v >= min && v <= max) out[k] = Math.round(v);
  }
  return out;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
export function makeCode(rand: () => number = Math.random): string { let s = ''; for (let i = 0; i < 6; i++) s += ALPHABET[Math.floor(rand() * ALPHABET.length)]; return `ZANA-${s}`; }
export const normalizeCode = (raw: unknown) => String(raw ?? '').trim().toUpperCase().replace(/\s+/g, '');

export type ApplyCheck = { referrerId: string | null; refereeId: string; refereeSignedUpAt: Date; refereeHasActivity: boolean; alreadyReferred: boolean; sharedContact: boolean; recentAppliedToReferrer: number; now?: Date };
// Returns null when the code may be applied, otherwise why not. "HOLD" means a person should look at it.
export function checkApply(c: ApplyCheck, cfg: ReferralConfig): { result: 'OK' | 'HOLD' | 'REJECT'; reason?: string } {
  const now = c.now ?? new Date();
  if (!c.referrerId) return { result: 'REJECT', reason: 'That code does not exist' };
  if (c.referrerId === c.refereeId) return { result: 'REJECT', reason: 'You cannot use your own code' };
  if (c.alreadyReferred) return { result: 'REJECT', reason: 'You already used an invite code' };
  if (c.refereeHasActivity) return { result: 'REJECT', reason: 'Invite codes are for new customers who have not ordered yet' };
  if ((+now - +c.refereeSignedUpAt) / 86400_000 > cfg.applyWithinDays) return { result: 'REJECT', reason: `Invite codes must be used within ${cfg.applyWithinDays} days of signing up` };
  if (c.sharedContact) return { result: 'HOLD', reason: 'Same emergency contact as the person who invited' };
  if (c.recentAppliedToReferrer >= cfg.burstLimit) return { result: 'HOLD', reason: 'Many codes used for one person within an hour' };
  return { result: 'OK' };
}

export function canReward(c: { referrerRewardsThisMonth: number; pointsIssuedThisMonth: number }, cfg: ReferralConfig): { ok: boolean; reason?: string } {
  if (c.referrerRewardsThisMonth >= cfg.maxRewardsPerReferrerPerMonth) return { ok: false, reason: 'Monthly limit for this referrer' };
  if (c.pointsIssuedThisMonth + cfg.rewardPoints * 2 > cfg.monthlyPointBudget) return { ok: false, reason: 'Monthly referral budget reached' };
  return { ok: true };
}
