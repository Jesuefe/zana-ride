import { refundServiceChargeShare } from './service-charge.util';

export const DELIVERY_CANCEL_REF = 'DELIVERY_CANCEL:';

/**
 * Credit a cancelled, paid delivery back to the payer's wallet, once. Mobile-money collections cannot be
 * reversed through Eversend, so the wallet is where the money goes for both payment methods.
 *
 * Run inside a transaction that has already moved the delivery to CANCELLED: that update is what stops
 * two callers both getting here. The ledger row's reference is also checked, so a repeat is a no-op.
 */
export async function creditCancelledDelivery(
  tx: any,
  d: { id: string; payerUserId: string; fee: number; promoDiscount?: number | null; paid: boolean },
): Promise<number> {
  const price = Math.max(0, Number(d.fee ?? 0) - Math.max(0, Number(d.promoDiscount ?? 0)));
  if (!d.paid || price <= 0) return 0;
  const wallet = await tx.wallet.upsert({ where: { userId: d.payerUserId }, create: { userId: d.payerUserId }, update: {} });
  const reference = DELIVERY_CANCEL_REF + d.id;
  if (await tx.walletTransaction.findFirst({ where: { walletId: wallet.id, reference } })) return 0;
  const after = await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: price } } });
  await tx.walletTransaction.create({
    data: {
      walletId: wallet.id, amount: price, balanceBefore: after.balance - price, balanceAfter: after.balance,
      reference, description: 'Refund — cancelled delivery', status: 'COMPLETED',
    },
  });
  // The processing fee paid with a wallet delivery goes back with it (0 when none was charged).
  const fee = await refundServiceChargeShare(tx, { walletId: wallet.id, reference: d.id, refundedPrice: price, originalPrice: price });
  return price + fee;
}
