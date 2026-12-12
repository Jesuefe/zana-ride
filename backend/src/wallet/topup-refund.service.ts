import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EversendService } from './eversend.service';
import { FinanceControlService, topupRefundFeeFor } from '../finance/finance-control.service';
import { EmailService } from '../email/email.service';
import { noticeEmail } from '../email/notice-template';

const rwf = (n: number) => `RWF ${Math.round(n).toLocaleString('en-US')}`;

/**
 * Refund of an unspent wallet top-up back to mobile money.
 * Eversend cannot reverse a collection, so a refund is a payout to the number that paid, reviewed by an admin.
 * The money is held out of the wallet from the moment of the request, so it cannot be spent twice.
 */
@Injectable()
export class TopUpRefundService {
  private readonly logger = new Logger(TopUpRefundService.name);
  constructor(private prisma: PrismaService, private eversend: EversendService, private control: FinanceControlService, private email: EmailService) {}

  private phoneFor(tx: { description: string | null }, accountPhone: string | null) {
    const m = String(tx.description ?? '').match(/\+?\d{9,15}/);
    return m ? m[0] : accountPhone;
  }

  /** Top-ups of the last N days with whether each can still be refunded. */
  async eligible(userId: string) {
    const cfg = await this.control.getConfig();
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) return { fee: cfg.topupRefundFee, feePercent: cfg.topupRefundPercent, windowDays: cfg.topupRefundWindowDays, balance: 0, items: [] };
    const since = new Date(Date.now() - cfg.topupRefundWindowDays * 86400000);
    const txs = await this.prisma.walletTransaction.findMany({
      where: { walletId: wallet.id, amount: { gt: 0 }, status: 'COMPLETED', providerRef: { not: null }, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' }, take: 30,
    });
    const refunds = await this.prisma.topUpRefund.findMany({ where: { walletTxId: { in: txs.map(t => t.id) } } });
    const byTx = new Map(refunds.map(r => [r.walletTxId, r]));
    return {
      fee: cfg.topupRefundFee, feePercent: cfg.topupRefundPercent, windowDays: cfg.topupRefundWindowDays, balance: wallet.balance,
      items: txs.map(t => {
        const r = byTx.get(t.id);
        const reason = r ? 'ALREADY_REQUESTED' : wallet.balance < t.amount ? 'SPENT' : t.amount <= topupRefundFeeFor(t.amount, cfg) ? 'TOO_SMALL' : null;
        const fee = topupRefundFeeFor(t.amount, cfg);
        return { walletTxId: t.id, amount: t.amount, fee, payoutAmount: Math.max(0, t.amount - fee), at: t.createdAt, canRefund: !reason, blockedBecause: reason, refundStatus: r?.status ?? null };
      }),
    };
  }

  async mine(userId: string) {
    return this.prisma.topUpRefund.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  async request(userId: string, walletTxId: string, reason?: string) {
    const cfg = await this.control.getConfig();
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { phone: true, email: true, firstName: true } });
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');
    const tx = await this.prisma.walletTransaction.findUnique({ where: { id: walletTxId } });
    if (!tx || tx.walletId !== wallet.id) throw new NotFoundException('Top-up not found');
    if (tx.amount <= 0 || !tx.providerRef || tx.status !== 'COMPLETED') throw new BadRequestException('NOT_A_COMPLETED_TOPUP');
    if (Date.now() - +tx.createdAt > cfg.topupRefundWindowDays * 86400000) throw new BadRequestException('REFUND_WINDOW_PASSED');
    const fee = topupRefundFeeFor(tx.amount, cfg);
    if (tx.amount <= fee) throw new BadRequestException('TOPUP_TOO_SMALL_TO_REFUND');
    const phone = this.phoneFor(tx, user?.phone ?? null);
    if (!phone) throw new BadRequestException('NO_REFUND_NUMBER');

    const refund = await this.prisma.$transaction(async db => {
      // Hold the money first. This is the atomic guard: it only succeeds if the top-up is still unspent.
      const held = await db.wallet.updateMany({ where: { id: wallet.id, balance: { gte: tx.amount } }, data: { balance: { decrement: tx.amount } } });
      if (held.count !== 1) throw new BadRequestException('TOPUP_ALREADY_SPENT');
      const after = await db.wallet.findUnique({ where: { id: wallet.id } });
      let created;
      try {
        created = await db.topUpRefund.create({ data: { userId, walletTxId, amount: tx.amount, fee, payoutAmount: tx.amount - fee, phone, reason: reason?.slice(0, 300) } });
      } catch (e: any) { if (e?.code === 'P2002') throw new BadRequestException('REFUND_ALREADY_REQUESTED'); throw e; }
      await db.walletTransaction.create({ data: { walletId: wallet.id, amount: -tx.amount, balanceBefore: after!.balance + tx.amount, balanceAfter: after!.balance, reference: `TOPUP_REFUND_HOLD:${created.id}`, description: 'Top-up refund requested (held until reviewed)', status: 'COMPLETED' } as any });
      return created;
    }, { isolationLevel: 'Serializable' });
    await this.control.audit(userId, 'TOPUP_REFUND_REQUESTED', 'TopUpRefund', refund.id, null, { amount: tx.amount, phone });
    await this.mail(userId, 'requested', refund);
    return refund;
  }

  // ── Admin ──────────────────────────────────────────────────────────────
  async adminList(status?: string) {
    const rows = await this.prisma.topUpRefund.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 200 });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map(r => r.userId))] } }, select: { id: true, firstName: true, lastName: true, phone: true, email: true } });
    const u = new Map(users.map(x => [x.id, x]));
    return rows.map(r => ({ ...r, user: u.get(r.userId) ?? null }));
  }

  async approve(adminId: string, id: string) {
    const claim = await this.prisma.topUpRefund.updateMany({ where: { id, status: 'REQUESTED' }, data: { status: 'PAYING', reviewedBy: adminId, reviewedAt: new Date(), lastError: null } });
    if (claim.count !== 1) throw new BadRequestException('REFUND_NOT_PENDING');
    const r = await this.prisma.topUpRefund.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Refund not found');
    try {
      const res = await this.eversend.cashout(r.phone, r.payoutAmount, `REFUND${r.id}`);
      const paid = res.status === 'successful';
      const row = await this.prisma.topUpRefund.update({ where: { id }, data: { status: paid ? 'PAID' : 'SENT', payoutRef: res.ref, paidAt: paid ? new Date() : null } });
      await this.control.audit(adminId, 'TOPUP_REFUND_APPROVED', 'TopUpRefund', id, null, { payout: r.payoutAmount, phone: r.phone, ref: res.ref });
      if (paid) await this.mail(r.userId, 'paid', row);
      return row;
    } catch (e: any) {
      // Not sent: back to the queue, the hold stays, the admin sees why.
      await this.prisma.topUpRefund.update({ where: { id }, data: { status: 'REQUESTED', lastError: String(e?.message ?? e).slice(0, 300) } });
      throw new BadRequestException('PAYOUT_FAILED_TRY_AGAIN');
    }
  }

  async reject(adminId: string, id: string, note: string) {
    if (!note || note.trim().length < 3) throw new BadRequestException('REJECTION_NOTE_REQUIRED');
    const claim = await this.prisma.topUpRefund.updateMany({ where: { id, status: 'REQUESTED' }, data: { status: 'REJECTED', reviewedBy: adminId, reviewedAt: new Date(), reviewNote: note.trim() } });
    if (claim.count !== 1) throw new BadRequestException('REFUND_NOT_PENDING');
    const r = await this.prisma.topUpRefund.findUnique({ where: { id } });
    if (r) await this.release(r, 'TOPUP_REFUND_REJECTED', 'Top-up refund declined, money returned to wallet');
    await this.control.audit(adminId, 'TOPUP_REFUND_REJECTED', 'TopUpRefund', id, null, { note });
    if (r) await this.mail(r.userId, 'rejected', { ...r, reviewNote: note });
    return { ok: true };
  }

  /** Put the held money back into the customer's wallet. */
  private async release(r: { id: string; userId: string; amount: number }, ref: string, description: string) {
    await this.prisma.$transaction(async db => {
      const w = await db.wallet.upsert({ where: { userId: r.userId }, create: { userId: r.userId }, update: {} });
      const after = await db.wallet.update({ where: { id: w.id }, data: { balance: { increment: r.amount } } });
      await db.walletTransaction.create({ data: { walletId: w.id, amount: r.amount, balanceBefore: w.balance, balanceAfter: after.balance, reference: `${ref}:${r.id}`, description, status: 'COMPLETED' } as any });
    });
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async settleSent() {
    const rows = await this.prisma.topUpRefund.findMany({ where: { status: 'SENT' }, take: 10 });
    for (const r of rows) {
      try {
        const t = await this.eversend.getTransaction(r.payoutRef || `REFUND${r.id}`);
        if (t.status === 'successful') {
          const row = await this.prisma.topUpRefund.update({ where: { id: r.id }, data: { status: 'PAID', paidAt: new Date() } });
          await this.mail(r.userId, 'paid', row);
        } else if (t.status === 'failed') {
          const c = await this.prisma.topUpRefund.updateMany({ where: { id: r.id, status: 'SENT' }, data: { status: 'FAILED', lastError: 'PROVIDER_FAILED' } });
          if (c.count === 1) { await this.release(r, 'TOPUP_REFUND_FAILED', 'Top-up refund could not be sent, money returned to wallet'); await this.mail(r.userId, 'failed', r); }
        }
      } catch (e: any) { this.logger.warn(`refund ${r.id} status check: ${e?.message}`); }
    }
  }

  private async mail(userId: string, kind: 'requested' | 'paid' | 'rejected' | 'failed', r: any) {
    try {
      const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, firstName: true } });
      if (!u?.email) return;
      const hi = `Hi${u.firstName ? ' ' + u.firstName : ''},`;
      const m = {
        requested: { subject: `Refund requested · ${rwf(r.amount)}`, title: 'We received your refund request', tone: 'normal' as const, p: [`${hi} we are holding ${rwf(r.amount)} from your wallet while we review your top-up refund. If approved, ${rwf(r.payoutAmount)} goes to ${r.phone} (refund fee ${rwf(r.fee)}).`] },
        paid: { subject: `Refund sent · ${rwf(r.payoutAmount)}`, title: 'Your refund was sent', tone: 'normal' as const, p: [`${hi} ${rwf(r.payoutAmount)} has been sent to ${r.phone}.`] },
        rejected: { subject: 'Your top-up refund was declined', title: 'Refund declined', tone: 'warning' as const, p: [`${hi} we could not refund this top-up${r.reviewNote ? `: ${r.reviewNote}` : ''}. The ${rwf(r.amount)} is back in your Zana wallet.`] },
        failed: { subject: 'Your top-up refund could not be sent', title: 'Refund not sent', tone: 'warning' as const, p: [`${hi} the refund could not be sent to ${r.phone}. The ${rwf(r.amount)} is back in your Zana wallet. You can request it again.`] },
      }[kind];
      await this.email.send(u.email, m.subject, noticeEmail({ preheader: m.subject, kicker: 'Wallet refund', title: m.title, paragraphs: m.p, rows: [{ label: 'Refund', value: rwf(r.payoutAmount), strong: true }, { label: 'Reference', value: `ZR-${String(r.id).slice(0, 8).toUpperCase()}`, muted: true }], tone: m.tone, note: 'Questions? Reply to this email.' }));
    } catch (e: any) { this.logger.warn(`refund mail: ${e?.message}`); }
  }
}
