export const dur = (s?: number | null) => {
  if (s == null) return '—';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return m ? `${h} h ${m} min` : `${h} h`;
};
export const hours = (s?: number | null) => (s ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : '0 h');
export const stamp = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const clock = (d?: string | null) => (d ? new Date(d).toLocaleTimeString('en-GB', { timeZone: 'Africa/Kigali', hour: '2-digit', minute: '2-digit' }) : '—');
export const RULE_LABELS: Record<string, string> = {
  resolved: 'Chat resolved', firstReplyOnTime: 'First reply within target', resolveOnTime: 'Resolved within target',
  rating5: '5-star rating', rating4: '4-star rating', rating3: '3-star rating', rating2: '2-star rating', rating1: '1-star rating', reopened: 'Chat reopened by the customer',
};
export const PERIODS: [string, string][] = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']];
export const TYPE_LABELS: Record<string, string> = { CUSTOMER_SUPPORT: 'Customer support', OPERATIONS: 'Operations', DRIVER_OPERATIONS: 'Driver operations', MERCHANT_OPERATIONS: 'Merchant operations', MARKET_OPERATIONS: 'Market operations', FINANCE: 'Finance', SAFETY: 'Safety', ADMIN: 'Admin' };
export const GATE_LABELS: Record<string, string> = {
  minRating: 'Minimum average rating (1–5)', minQaPct: 'Minimum QA score %', maxReopenPct: 'Maximum reopened chats %',
  maxReversalPct: 'Maximum reversed decisions or fixes %', minOnTimePct: 'Minimum requests answered on time %', minSamples: 'Cases needed before a gate applies',
};
export const fmtKpi = (k: { unit: string; value: number | null }) => (k.value == null ? '—' : k.unit === 'pct' ? `${k.value}%` : k.unit === 'sec' ? dur(k.value) : String(k.value));
