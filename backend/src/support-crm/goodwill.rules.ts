// Pure rules for goodwill credits: how much each support role may give, and the monthly limits.
import type { AgentRole } from './support-sla';

export type GoodwillConfig = { agentMax: number; supervisorMax: number; managerMax: number; monthlyBudgetRwf: number; perCustomerPerMonth: number };
export const DEFAULT_GOODWILL: GoodwillConfig = { agentMax: 0, supervisorMax: 5000, managerMax: 20000, monthlyBudgetRwf: 200000, perCustomerPerMonth: 2 };
export function mergeGoodwill(over: unknown): GoodwillConfig {
  const out: any = { ...DEFAULT_GOODWILL };
  if (over && typeof over === 'object') for (const k of Object.keys(DEFAULT_GOODWILL)) { const v = Number((over as any)[k]); if (Number.isFinite(v) && v >= 0 && v <= 10_000_000) out[k] = Math.round(v); }
  return out;
}
export const maxFor = (role: AgentRole, c: GoodwillConfig) => (role === 'MANAGER' ? c.managerMax : role === 'SUPERVISOR' ? c.supervisorMax : c.agentMax);

export function checkGoodwill(i: { role: AgentRole; amount: number; reason: string; issuedThisMonthRwf: number; customerCreditsThisMonth: number }, c: GoodwillConfig): { ok: true } | { ok: false; why: string } {
  if (!Number.isInteger(i.amount) || i.amount <= 0) return { ok: false, why: 'Enter an amount in RWF' };
  if (i.reason.trim().length < 10) return { ok: false, why: 'Say why in at least 10 characters' };
  const cap = maxFor(i.role, c);
  if (cap <= 0) return { ok: false, why: 'Your role cannot give credits. Ask a supervisor.' };
  if (i.amount > cap) return { ok: false, why: `Your limit is ${cap.toLocaleString()} RWF per credit. Ask someone senior for more.` };
  if (i.customerCreditsThisMonth >= c.perCustomerPerMonth && i.role !== 'MANAGER') return { ok: false, why: 'This customer already received the monthly limit of goodwill credits. A manager can override.' };
  if (i.issuedThisMonthRwf + i.amount > c.monthlyBudgetRwf) return { ok: false, why: 'The monthly goodwill budget is used up' };
  return { ok: true };
}
