import { BadRequestException } from '@nestjs/common';
import { SERVICE_CHARGE_REF } from '../finance/finance-control.service';

export const SERVICE_CHARGE_REFUND_REF = 'SERVICE_CHARGE_REFUND:';

/**
 * Take a wallet purchase from the wallet: the price and, when the service charge is on, the
 * charge, as one atomic decrement. The price and the charge are recorded as two ledger rows so
 * the charge can be reported on and refunded on its own.
 *
 * Throws INSUFFICIENT_WALLET_BALANCE when the balance cannot cover price + charge.
 */
export async function debitWalletForPurchase(
  prisma: any,
  p: { userId: string; price: number; charge: number; reference: string; description: string },
) {
  const total = p.price + p.charge;
  const wallet = await prisma.wallet.findUnique({ where: { userId: p.userId } });
  if (!wallet) throw new BadRequestException('WALLET_NOT_FOUND');
  const debited = await prisma.wallet.updateMany({
    where: { id: wallet.id, balance: { gte: total } },
    data: { balance: { decrement: total } },
  });
  if (debited.count === 0) throw new BadRequestException('INSUFFICIENT_WALLET_BALANCE');
  const after = (await prisma.wallet.findUnique({ where: { id: wallet.id } }))!.balance;
  await prisma.walletTransaction.create({
    data: {
      walletId: wallet.id, amount: -p.price, balanceBefore: wallet.balance, balanceAfter: after + p.charge,
      reference: p.reference, description: p.description, status: 'COMPLETED',
    } as any,
  });
  if (p.charge > 0) {
    await prisma.walletTransaction.create({
      data: {
        walletId: wallet.id, amount: -p.charge, balanceBefore: after + p.charge, balanceAfter: after,
        reference: SERVICE_CHARGE_REF + p.reference, description: 'Processing fee', status: 'COMPLETED',
      } as any,
    });
  }
  return { before: wallet.balance, after, charge: p.charge };
}

/**
 * Give back the service charge that belongs to a refunded part of a purchase. `refundedPrice` is the
 * price being refunded; the charge returned is that share of the charge originally paid, never more
 * than what has not been returned yet. Run inside the same transaction as the price refund.
 * Returns the amount refunded (0 when the purchase carried no charge).
 */
export async function refundServiceChargeShare(
  tx: any,
  p: { walletId: string; reference: string; refundedPrice: number; originalPrice?: number },
): Promise<number> {
  if (!(p.refundedPrice > 0)) return 0;
  const chargeRow = await tx.walletTransaction.findFirst({
    where: { walletId: p.walletId, reference: SERVICE_CHARGE_REF + p.reference, status: 'COMPLETED' },
  });
  if (!chargeRow) return 0;
  let originalPrice = p.originalPrice ?? 0;
  if (!(originalPrice > 0)) {
    const priceRow = await tx.walletTransaction.findFirst({ where: { walletId: p.walletId, reference: p.reference, status: 'COMPLETED', amount: { lt: 0 } } });
    originalPrice = priceRow ? Math.abs(priceRow.amount) : 0;
  }
  if (!(originalPrice > 0)) return 0;
  const paid = Math.abs(chargeRow.amount);
  const already = await tx.walletTransaction.aggregate({
    _sum: { amount: true },
    where: { walletId: p.walletId, reference: { startsWith: SERVICE_CHARGE_REFUND_REF + p.reference } },
  });
  const returned = already._sum.amount ?? 0;
  const share = Math.round((paid * Math.min(p.refundedPrice, originalPrice)) / originalPrice);
  const give = Math.max(0, Math.min(share, paid - returned));
  if (give <= 0) return 0;
  const wallet = await tx.wallet.update({ where: { id: p.walletId }, data: { balance: { increment: give } } });
  await tx.walletTransaction.create({
    data: {
      walletId: p.walletId, amount: give, balanceBefore: wallet.balance - give, balanceAfter: wallet.balance,
      reference: `${SERVICE_CHARGE_REFUND_REF}${p.reference}:${Date.now()}`, description: 'Processing fee refunded', status: 'COMPLETED',
    } as any,
  });
  return give;
}
