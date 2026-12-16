// Pure rules for the staff scorecards: quality gates, KPI definitions per staff type and the balanced score.
// Standard practice: speed, quality, volume and outcome are measured together; a bonus needs the quality gates to be met.

export type Gates = {
  minRating: number; // average customer rating (1-5)
  minQaPct: number; // average supervisor QA score, as a percentage
  maxReopenPct: number; // chats reopened by the customer
  maxReversalPct: number; // decisions or fixes that were later undone
  minOnTimePct: number; // requests answered before their due time
  minSamples: number; // a gate only applies when there are at least this many cases behind it
};
export const DEFAULT_GATES: Gates = { minRating: 4, minQaPct: 80, maxReopenPct: 10, maxReversalPct: 5, minOnTimePct: 80, minSamples: 5 };
export const GATE_LABELS: Record<keyof Gates, string> = {
  minRating: 'Minimum average rating (1–5)', minQaPct: 'Minimum QA score %', maxReopenPct: 'Maximum reopened chats %',
  maxReversalPct: 'Maximum reversed decisions or fixes %', minOnTimePct: 'Minimum requests answered on time %', minSamples: 'Cases needed before a gate applies',
};
export function mergeGates(over: unknown): Gates {
  const out: any = { ...DEFAULT_GATES };
  if (over && typeof over === 'object') for (const k of Object.keys(DEFAULT_GATES)) { const v = Number((over as any)[k]); if (Number.isFinite(v) && v >= 0 && v <= 100) out[k] = k === 'minRating' ? Math.round(v * 10) / 10 : Math.round(v); }
  return out;
}

export type Extra = {
  fcrPct: number | null; fcrN: number; qaPct: number | null; qaN: number;
  reqAnswered: number; reqOnTimePct: number | null; reqAvgResolveSec: number | null;
  opsFixes: number; opsRepeatPct: number | null;
  drvDecisions: number; drvApproved: number; drvAvgTurnSec: number | null; drvReversalPct: number | null; drvActivationPct: number | null; drvActivationN: number;
  merDecisions: number; merApproved: number; merAvgTurnSec: number | null; merReversalPct: number | null; merActivationPct: number | null; merActivationN: number;
  finActions: number; finVoidPct: number | null;
  safeAcked: number; safeAvgAckSec: number | null; safeResolved: number;
};
export const emptyExtra = (): Extra => ({
  fcrPct: null, fcrN: 0, qaPct: null, qaN: 0, reqAnswered: 0, reqOnTimePct: null, reqAvgResolveSec: null, opsFixes: 0, opsRepeatPct: null,
  drvDecisions: 0, drvApproved: 0, drvAvgTurnSec: null, drvReversalPct: null, drvActivationPct: null, drvActivationN: 0,
  merDecisions: 0, merApproved: 0, merAvgTurnSec: null, merReversalPct: null, merActivationPct: null, merActivationN: 0,
  finActions: 0, finVoidPct: null, safeAcked: 0, safeAvgAckSec: null, safeResolved: 0,
});

export type Kpi = { key: string; label: string; unit: 'count' | 'sec' | 'pct' | 'score'; value: number | null; good: 'high' | 'low' };
type Def = { types: string[]; key: string; label: string; unit: Kpi['unit']; good: Kpi['good']; get: (x: Extra, r: any) => number | null; show?: (x: Extra, r: any) => boolean };
const SUP = ['CUSTOMER_SUPPORT'];
// A KPI shows for the staff types it belongs to, and for anyone who has a value for it.
const DEFS: Def[] = [
  { types: SUP, key: 'fcr', label: 'First-contact resolution', unit: 'pct', good: 'high', get: x => x.fcrPct },
  { types: SUP, key: 'qa', label: 'QA score', unit: 'pct', good: 'high', get: x => x.qaPct },
  { types: ['OPERATIONS'], key: 'opsFixes', label: 'Fixes made', unit: 'count', good: 'high', get: x => x.opsFixes },
  { types: ['OPERATIONS'], key: 'opsRepeat', label: 'Fixes repeated within 24 h', unit: 'pct', good: 'low', get: x => x.opsRepeatPct },
  { types: ['OPERATIONS', 'DRIVER_OPERATIONS', 'MERCHANT_OPERATIONS', 'FINANCE', 'CUSTOMER_SUPPORT'], key: 'reqOnTime', label: 'Requests answered on time', unit: 'pct', good: 'high', get: x => x.reqOnTimePct },
  { types: ['OPERATIONS', 'DRIVER_OPERATIONS', 'MERCHANT_OPERATIONS', 'FINANCE'], key: 'reqResolve', label: 'Request answer time', unit: 'sec', good: 'low', get: x => x.reqAvgResolveSec },
  { types: ['DRIVER_OPERATIONS'], key: 'drvDecisions', label: 'Driver decisions', unit: 'count', good: 'high', get: x => x.drvDecisions },
  { types: ['DRIVER_OPERATIONS'], key: 'drvTurn', label: 'Application turnaround', unit: 'sec', good: 'low', get: x => x.drvAvgTurnSec },
  { types: ['DRIVER_OPERATIONS'], key: 'drvReversal', label: 'Approvals later reversed', unit: 'pct', good: 'low', get: x => x.drvReversalPct },
  { types: ['DRIVER_OPERATIONS'], key: 'drvActivation', label: 'Approved drivers who took a trip in 14 days', unit: 'pct', good: 'high', get: x => x.drvActivationPct },
  { types: ['MERCHANT_OPERATIONS'], key: 'merDecisions', label: 'Merchant decisions', unit: 'count', good: 'high', get: x => x.merDecisions },
  { types: ['MERCHANT_OPERATIONS'], key: 'merTurn', label: 'Application turnaround', unit: 'sec', good: 'low', get: x => x.merAvgTurnSec },
  { types: ['MERCHANT_OPERATIONS'], key: 'merReversal', label: 'Approvals later suspended', unit: 'pct', good: 'low', get: x => x.merReversalPct },
  { types: ['MERCHANT_OPERATIONS'], key: 'merActivation', label: 'Approved merchants with an order in 14 days', unit: 'pct', good: 'high', get: x => x.merActivationPct },
  { types: ['FINANCE'], key: 'finActions', label: 'Finance actions', unit: 'count', good: 'high', get: x => x.finActions },
  { types: ['FINANCE'], key: 'finVoid', label: 'Entries voided or reversed', unit: 'pct', good: 'low', get: x => x.finVoidPct },
  { types: ['SAFETY'], key: 'safeAck', label: 'Time to first action on an SOS', unit: 'sec', good: 'low', get: x => x.safeAvgAckSec },
  { types: ['SAFETY'], key: 'safeResolved', label: 'SOS cases closed', unit: 'count', good: 'high', get: x => x.safeResolved },
];
const hasValue = (v: number | null) => v != null && v > 0;
export function kpisFor(accessRole: string | null, x: Extra, row: any): Kpi[] {
  return DEFS.filter(d => (accessRole ? d.types.includes(accessRole) : false) || hasValue(d.get(x, row)))
    .map(d => ({ key: d.key, label: d.label, unit: d.unit, good: d.good, value: d.get(x, row) }));
}

export function evaluateGates(g: Gates, row: any, x: Extra): { eligible: boolean; failed: string[] } {
  const failed: string[] = [];
  if (row.ratings >= Math.min(g.minSamples, 3) && row.avgRating != null && row.avgRating < g.minRating) failed.push(`Average rating ${row.avgRating} is below ${g.minRating}`);
  if (x.qaN >= Math.min(g.minSamples, 3) && x.qaPct != null && x.qaPct < g.minQaPct) failed.push(`QA score ${x.qaPct}% is below ${g.minQaPct}%`);
  if (row.resolved >= g.minSamples && (row.reopened / row.resolved) * 100 > g.maxReopenPct) failed.push(`Reopened chats are above ${g.maxReopenPct}%`);
  if (x.reqAnswered >= g.minSamples && x.reqOnTimePct != null && x.reqOnTimePct < g.minOnTimePct) failed.push(`Requests on time ${x.reqOnTimePct}% is below ${g.minOnTimePct}%`);
  if (x.drvApproved >= g.minSamples && x.drvReversalPct != null && x.drvReversalPct > g.maxReversalPct) failed.push(`Reversed driver approvals above ${g.maxReversalPct}%`);
  if (x.merApproved >= g.minSamples && x.merReversalPct != null && x.merReversalPct > g.maxReversalPct) failed.push(`Reversed merchant approvals above ${g.maxReversalPct}%`);
  if (x.opsFixes >= g.minSamples && x.opsRepeatPct != null && x.opsRepeatPct > g.maxReversalPct * 2) failed.push(`Repeated fixes above ${g.maxReversalPct * 2}%`);
  return { eligible: failed.length === 0, failed };
}

// A 0–100 balanced score so staff are compared inside their own type, whatever their job.
// Each part is "higher is better" on a 0–100 scale; the score is the average of the parts that exist.
const clamp = (n: number) => Math.max(0, Math.min(100, n));
export function balancedScore(row: any, x: Extra): number | null {
  const parts: number[] = [];
  if (row.avgRating != null) parts.push(clamp((row.avgRating / 5) * 100));
  if (row.firstReplyOnTimePct != null) parts.push(row.firstReplyOnTimePct);
  if (row.resolveOnTimePct != null) parts.push(row.resolveOnTimePct);
  if (row.resolved) parts.push(clamp(100 - (row.reopened / row.resolved) * 100 * 3));
  if (x.fcrPct != null) parts.push(x.fcrPct);
  if (x.qaPct != null) parts.push(x.qaPct);
  if (x.reqOnTimePct != null) parts.push(x.reqOnTimePct);
  if (x.opsRepeatPct != null) parts.push(clamp(100 - x.opsRepeatPct * 3));
  if (x.drvReversalPct != null) parts.push(clamp(100 - x.drvReversalPct * 5));
  if (x.drvActivationPct != null) parts.push(x.drvActivationPct);
  if (x.merReversalPct != null) parts.push(clamp(100 - x.merReversalPct * 5));
  if (x.merActivationPct != null) parts.push(x.merActivationPct);
  if (x.finVoidPct != null) parts.push(clamp(100 - x.finVoidPct * 5));
  return parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : null;
}

export const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : null);
export const meanOf = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
export const FOURTEEN_DAYS_MS = 14 * 86400_000;
export const REPEAT_WINDOW_MS = 24 * 3600_000;
export const FINANCE_ACTIONS = ['REFUND', 'ORDER_DELIVERY_FEE_REFUNDED', 'EXPENSE_CREATED', 'EXPENSE_APPROVED', 'EXPENSE_PAYMENT_UPDATED', 'PAYROLL_RUN_CREATED', 'PAYROLL_RUN_APPROVED', 'PAYROLL_PAYMENT_RECORDED', 'SALARY_ADVANCE_APPROVED', 'SALARY_ADVANCE_PAID', 'STATUTORY_REMITTANCES_GENERATED', 'STATUTORY_REMITTANCE_APPROVED', 'STATUTORY_REMITTANCE_PAID', 'ZIF_DISBURSEMENT_APPROVED', 'ZIF_DISBURSEMENT_PAID', 'MONTHLY_FINANCIAL_PERIOD_CLOSED'];
export const FINANCE_VOIDS = ['EXPENSE_VOIDED', 'IMPACT_FUNDS_ENTRY_REVERSED', 'PAYROLL_DRAFT_DISCARDED', 'STATUTORY_REMITTANCE_ADJUSTED'];

// A fix counts as "repeated" when the same order or delivery is fixed again within 24 hours.
export function repeatedFixes(logs: { actorId: string | null; entityId: string | null; createdAt: Date }[]): Map<string, { fixes: number; repeated: number }> {
  const out = new Map<string, { fixes: number; repeated: number }>();
  const byEntity = new Map<string, typeof logs>();
  for (const l of logs) { if (!l.entityId) continue; (byEntity.get(l.entityId) ?? byEntity.set(l.entityId, []).get(l.entityId)!).push(l); }
  for (const list of byEntity.values()) {
    list.sort((a, b) => +a.createdAt - +b.createdAt);
    list.forEach((l, i) => {
      if (!l.actorId) return;
      const s = out.get(l.actorId) ?? out.set(l.actorId, { fixes: 0, repeated: 0 }).get(l.actorId)!;
      s.fixes++;
      const next = list[i + 1];
      if (next && +next.createdAt - +l.createdAt <= REPEAT_WINDOW_MS) s.repeated++;
    });
  }
  return out;
}
