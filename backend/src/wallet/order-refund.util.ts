import { refundServiceChargeShare } from './service-charge.util';

export const ORDER_CANCEL_REF = 'ORDER_CANCEL:';

/**
 * Credit a cancelled order back to the customer's wallet, once. Mobile-money
 * collections cannot be reversed through Eversend, so the wallet is where the
 * money goes for both payment methods.
 *
 * Run inside a transaction that has already updated (and so locked) the order
 * row: that is what stops two callers both passing the "already refunded" check.
 */
export async function creditCancelledOrder(
  tx: any,
  order: { id: string; customerId: string; total: number },
): Promise<number> {
  if (!(order.total > 0)) return 0;
  const wallet = await tx.wallet.upsert({ where: { userId: order.customerId }, create: { userId: order.customerId }, update: {} });
  const reference = ORDER_CANCEL_REF + order.id;
  if (await tx.walletTransaction.findFirst({ where: { walletId: wallet.id, reference } })) return 0;
  const after = await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: order.total } } });
  // Packaging is part of order.total, so it is refunded with it; record that against each packaging line.
  if (tx.orderPackagingLine?.findMany) {
    const lines = await tx.orderPackagingLine.findMany({ where: { orderId: order.id } });
    for (const l of lines) {
      if (l.refundedAmount < l.lineTotal) await tx.orderPackagingLine.update({ where: { id: l.id }, data: { refundedAmount: l.lineTotal } });
    }
  }
  await tx.walletTransaction.create({
    data: {
      walletId: wallet.id, amount: order.total, balanceBefore: after.balance - order.total, balanceAfter: after.balance,
      reference, description: 'Refund — cancelled order', status: 'COMPLETED',
    },
  });
  // The service charge paid on this order goes back with it.
  await refundServiceChargeShare(tx, { walletId: wallet.id, reference: order.id, refundedPrice: order.total });
  return order.total;
}

/**
 * Record that a mobile-money collection succeeded. A live order becomes paid;
 * one cancelled in the meantime is refunded instead of being marked paid.
 */
export async function settleOrderPayment(prisma: any, orderId: string): Promise<'paid' | 'refunded' | 'unchanged'> {
  const marked = await prisma.order.updateMany({
    where: { id: orderId, paid: false, status: { not: 'CANCELLED' } },
    data: { paid: true },
  });
  if (marked.count === 1) return 'paid';

  return prisma.$transaction(async (tx: any) => {
    const locked = await tx.order.updateMany({
      where: { id: orderId, paid: false, status: 'CANCELLED' },
      data: { updatedAt: new Date() },
    });
    if (locked.count !== 1) return 'unchanged';
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (order.paymentMethod !== 'MOBILE_MONEY') return 'unchanged';
    return (await creditCancelledOrder(tx, order)) > 0 ? 'refunded' : 'unchanged';
  });
}
