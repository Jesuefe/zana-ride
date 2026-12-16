// Pure rules for support-to-team requests: who belongs to which team, how fast a team should react.
export const TEAMS = ['OPERATIONS', 'DRIVER_OPERATIONS', 'MERCHANT_OPERATIONS', 'FINANCE', 'SAFETY'] as const;
export type Team = (typeof TEAMS)[number];
export const TEAM_LABEL: Record<Team, string> = {
  OPERATIONS: 'Operations', DRIVER_OPERATIONS: 'Driver operations', MERCHANT_OPERATIONS: 'Merchant operations', FINANCE: 'Finance', SAFETY: 'Safety',
};
export const RESULT_TYPES = ['FIXED', 'NO_FAULT_FOUND', 'DRIVER_AT_FAULT', 'CUSTOMER_AT_FAULT', 'MERCHANT_AT_FAULT', 'REFUND_RECOMMENDED', 'NEEDS_MORE_INFO'] as const;
export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export const LINK_TYPES = ['ORDER', 'DELIVERY', 'TRIP'] as const;

// Staff types that work a team's queue. Market operations help with day-to-day operations.
export function teamForAccessRole(accessRole?: string | null): Team | null {
  switch (accessRole) {
    case 'OPERATIONS': case 'MARKET_OPERATIONS': return 'OPERATIONS';
    case 'DRIVER_OPERATIONS': return 'DRIVER_OPERATIONS';
    case 'MERCHANT_OPERATIONS': return 'MERCHANT_OPERATIONS';
    case 'FINANCE': return 'FINANCE';
    default: return null;
  }
}

// How long a team has to pick a request up and answer it before it is flagged late.
export const DUE_MINUTES: Record<string, number> = { URGENT: 15, HIGH: 60, NORMAL: 240, LOW: 1440 };
export const dueAtFor = (priority: string, from = new Date()) => new Date(from.getTime() + (DUE_MINUTES[priority] ?? DUE_MINUTES.NORMAL) * 60_000);

export function isOverdue(r: { status: string; dueAt: Date | string }, now = new Date()) {
  return (r.status === 'OPEN' || r.status === 'CLAIMED') && new Date(r.dueAt).getTime() < now.getTime();
}
