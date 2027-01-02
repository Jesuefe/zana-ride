// Pure rules for Eva's system watch. She only raises alerts for people; she never changes anything.
export type Alert = { key: string; dept: 'OPERATIONS' | 'DRIVER_OPERATIONS' | 'CUSTOMER_SUPPORT' | 'FINANCE'; priority: 'NORMAL' | 'HIGH' | 'URGENT'; title: string; body: string };
const minsAgo = (d: Date, now: Date) => Math.floor((now.getTime() - d.getTime()) / 60000);

export function buildAlerts(i: {
  now: Date;
  sos: Array<{ id: string; createdAt: Date }>;                       // active, unacknowledged
  searching: Array<{ id: string; requestedAt: Date }>;               // still without a driver
  chats: Array<{ id: string; lastCustomerMessageAt: Date | null }>;  // customer waiting, nobody answered
  refunds: Array<{ id: string; createdAt: Date; status: string }>;   // payout in flight for a long time
}): Alert[] {
  const out: Alert[] = [];
  for (const s of i.sos) if (minsAgo(s.createdAt, i.now) >= 2) out.push({ key: `sos:${s.id}`, dept: 'OPERATIONS', priority: 'URGENT', title: 'SOS alert not acknowledged', body: `An SOS raised ${minsAgo(s.createdAt, i.now)} minutes ago has not been acknowledged. Open the Safety page now.` });
  for (const t of i.searching) if (minsAgo(t.requestedAt, i.now) >= 10) out.push({ key: `trip:${t.id}`, dept: 'DRIVER_OPERATIONS', priority: 'HIGH', title: 'Ride still has no driver', body: `A ride requested ${minsAgo(t.requestedAt, i.now)} minutes ago still has no driver (ride ${t.id.slice(0, 8)}).` });
  for (const c of i.chats) if (c.lastCustomerMessageAt && minsAgo(c.lastCustomerMessageAt, i.now) >= 15) out.push({ key: `chat:${c.id}`, dept: 'CUSTOMER_SUPPORT', priority: 'HIGH', title: 'Customer waiting for a reply', body: `A customer has waited ${minsAgo(c.lastCustomerMessageAt, i.now)} minutes with no answer (chat ${c.id.slice(0, 8)}).` });
  for (const r of i.refunds) out.push({ key: `refund:${r.id}`, dept: 'FINANCE', priority: 'HIGH', title: 'Refund payout stuck', body: `A top-up refund payout has been ${r.status} for ${minsAgo(r.createdAt, i.now)} minutes (refund ${r.id.slice(0, 8)}). Check it in Finance. Eva cannot retry or pay it.` });
  return out;
}
