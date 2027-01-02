// Read-only money review. It only reports: nothing here approves, pays or changes anything.
export type FinanceStats = {
  topUpRefundsByStatus: Record<string, number>;
  stuckTopUpRefunds: number;            // PAYING / SENT for over 1 hour
  oldRequestedRefunds: number;          // REQUESTED for over 24 hours
  topUpRefundErrors: string[];
  rentalRefundsPending: number;
  rentalRefundErrors: string[];
  walletFailedToday: number;
  walletPendingOver30m: number;
  negativeWallets: number;
  largeTransactions: number;            // single amounts >= 200,000 RWF today
  refundsPaidToday: number;             // sum RWF
};
export function flagFinance(s: FinanceStats): string[] {
  const f: string[] = [];
  if (s.stuckTopUpRefunds) f.push(`${s.stuckTopUpRefunds} top-up refund payout(s) have been in progress for over an hour.`);
  if (s.oldRequestedRefunds) f.push(`${s.oldRequestedRefunds} top-up refund request(s) have waited over 24 hours for review.`);
  if (s.topUpRefundsByStatus.FAILED) f.push(`${s.topUpRefundsByStatus.FAILED} top-up refund payout(s) failed.`);
  if (s.rentalRefundsPending) f.push(`${s.rentalRefundsPending} rental refund(s) are not yet paid.`);
  s.topUpRefundErrors.slice(0, 3).forEach(e => f.push(`Refund payout error: ${e}`));
  s.rentalRefundErrors.slice(0, 3).forEach(e => f.push(`Rental refund error: ${e}`));
  if (s.walletFailedToday >= 5) f.push(`${s.walletFailedToday} wallet transactions failed today, which is higher than normal.`);
  if (s.walletPendingOver30m) f.push(`${s.walletPendingOver30m} wallet transaction(s) have been pending for over 30 minutes.`);
  if (s.negativeWallets) f.push(`${s.negativeWallets} wallet(s) have a negative balance.`);
  if (s.largeTransactions) f.push(`${s.largeTransactions} single wallet transaction(s) of 200,000 RWF or more today. Worth a look.`);
  return f;
}
/** Start of the current Kigali day (UTC+2, no daylight saving) as a UTC Date. */
export function kigaliDayStart(now = new Date()) {
  const k = new Date(now.getTime() + 2 * 3600_000);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - 2 * 3600_000);
}
