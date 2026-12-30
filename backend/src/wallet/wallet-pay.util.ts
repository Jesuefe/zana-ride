import { BadRequestException } from '@nestjs/common';
import { debitWalletForPurchase, refundServiceChargeShare } from './service-charge.util';
import { serviceChargeFor } from '../finance/finance-control.service';

/** Marker stored in a booking's payPhone when it was paid from the Zana wallet instead of mobile money. */
export const WALLET_PAYER = 'WALLET';

/** What paying `price` from the wallet would cost this person: their balance, the service charge (if on) and whether it is enough. */
export async function walletQuote(prisma: any, cfg: any, userId: string, price: number) {
  const w = await prisma.wallet.findUnique({ where: { userId } });
  const balance = w?.balance ?? 0;
  const charge = serviceChargeFor(price, cfg);
  return { balance, charge, total: price + charge, enough: balance >= price + charge };
}

/** Takes the price (and service charge) from the wallet. Throws INSUFFICIENT_WALLET_BALANCE when it does not cover it. */
export async function chargeWallet(prisma: any, cfg: any, p: { userId: string; price: number; reference: string; description: string }) {
  if (!(p.price > 0)) throw new BadRequestException('NOTHING_TO_PAY');
  return debitWalletForPurchase(prisma, { ...p, charge: serviceChargeFor(p.price, cfg) });
}

/** Puts a refund back in the wallet, once per refund, together with its share of the service charge. */
export async function refundToWallet(prisma: any, p: { userId: string; amount: number; refundId: string; purchaseRef: string; description: string }) {
  await prisma.$transaction(async (tx: any) => {
    const w = await tx.wallet.upsert({ where: { userId: p.userId }, create: { userId: p.userId }, update: {} });
    const reference = `WALLETREFUND:${p.refundId}`;
    if (await tx.walletTransaction.findFirst({ where: { walletId: w.id, reference } })) return;
    const after = await tx.wallet.update({ where: { id: w.id }, data: { balance: { increment: p.amount } } });
    await tx.walletTransaction.create({
      data: { walletId: w.id, amount: p.amount, balanceBefore: after.balance - p.amount, balanceAfter: after.balance, reference, description: p.description, status: 'COMPLETED' },
    });
    await refundServiceChargeShare(tx, { walletId: w.id, reference: p.purchaseRef, refundedPrice: p.amount });
  });
}
