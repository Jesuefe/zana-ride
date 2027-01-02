import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import { ClaudeClient } from './claude.client';
import { flagFinance, kigaliDayStart, FinanceStats } from './finance-review';
import { AI_NAME, AI_NAMES } from './support-agent.service';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const LAST_KEY = 'ai_ops_digest_last';

@Injectable()
export class DailyDigestService {
  private readonly log = new Logger('DailyDigest');
  constructor(private readonly prisma: PrismaService, private readonly claude: ClaudeClient, private readonly audit: AuditService, private readonly email: EmailService) {}

  @Cron('0 21 * * *', { timeZone: 'Africa/Kigali' })
  async scheduled() {
    try { await this.run(false); } catch (e: any) { this.log.error(`Daily digest failed: ${e?.message}`); }
  }

  async financeStats(since: Date): Promise<FinanceStats> {
    const p = this.prisma;
    const h1 = new Date(Date.now() - 3600_000), h24 = new Date(Date.now() - 86400_000), m30 = new Date(Date.now() - 1800_000);
    const [byStatus, stuck, old, errs, rentalPending, rentalErrs, failed, pending, neg, large, paid] = await Promise.all([
      p.topUpRefund.groupBy({ by: ['status'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
      p.topUpRefund.count({ where: { status: { in: ['PAYING', 'SENT'] }, createdAt: { lt: h1 } } }),
      p.topUpRefund.count({ where: { status: 'REQUESTED', createdAt: { lt: h24 } } }),
      p.topUpRefund.findMany({ where: { lastError: { not: null }, createdAt: { gte: since } }, take: 3, select: { lastError: true } }),
      p.rentalRefund.count({ where: { status: { notIn: ['PAID', 'SENT', 'COMPLETED'] } } }),
      p.rentalRefund.findMany({ where: { lastError: { not: null }, status: { notIn: ['PAID', 'SENT', 'COMPLETED'] } }, take: 3, select: { lastError: true } }),
      p.walletTransaction.count({ where: { status: 'FAILED', createdAt: { gte: since } } }),
      p.walletTransaction.count({ where: { status: 'PENDING', createdAt: { lt: m30 } } }),
      p.wallet.count({ where: { balance: { lt: 0 } } }),
      p.walletTransaction.count({ where: { createdAt: { gte: since }, OR: [{ amount: { gte: 200000 } }, { amount: { lte: -200000 } }] } }),
      p.topUpRefund.aggregate({ where: { status: 'PAID', paidAt: { gte: since } }, _sum: { payoutAmount: true } }),
    ]);
    return {
      topUpRefundsByStatus: Object.fromEntries(byStatus.map(r => [r.status, r._count._all])), stuckTopUpRefunds: stuck, oldRequestedRefunds: old,
      topUpRefundErrors: errs.map(e => String(e.lastError).slice(0, 120)), rentalRefundsPending: rentalPending, rentalRefundErrors: rentalErrs.map(e => String(e.lastError).slice(0, 120)),
      walletFailedToday: failed, walletPendingOver30m: pending, negativeWallets: neg, largeTransactions: large, refundsPaidToday: paid._sum.payoutAmount ?? 0,
    };
  }

  async metrics(since: Date) {
    const p = this.prisma;
    const [tripsBy, revenue, newUsers, chats, escalated, aiChats, sos, sosOpen, orders, openChats, fin] = await Promise.all([
      p.trip.groupBy({ by: ['status'], where: { requestedAt: { gte: since } }, _count: { _all: true } }),
      p.trip.aggregate({ where: { status: 'RIDE_COMPLETED', completedAt: { gte: since } }, _sum: { finalFare: true }, _count: { _all: true } }),
      p.user.count({ where: { createdAt: { gte: since } } }),
      p.supportChat.count({ where: { createdAt: { gte: since } } }),
      p.supportChat.count({ where: { escalatedAt: { gte: since } } }),
      p.supportMessage.groupBy({ by: ['chatId'], where: { authorName: { in: AI_NAMES }, sender: 'staff', createdAt: { gte: since } } }),
      p.sosAlert.count({ where: { createdAt: { gte: since } } }),
      p.sosAlert.count({ where: { status: 'ACTIVE' } }),
      p.order.aggregate({ where: { createdAt: { gte: since }, paid: true }, _sum: { total: true }, _count: { _all: true } }),
      p.supportChat.count({ where: { status: { in: ['open', 'assigned'] } } }),
      this.financeStats(since),
    ]);
    const trips = Object.fromEntries(tripsBy.map(t => [t.status, t._count._all]));
    return {
      date: since.toISOString().slice(0, 10), trips, tripsTotal: Object.values(trips).reduce((a, b) => a + b, 0),
      completedTrips: revenue._count._all, tripRevenueRWF: revenue._sum.finalFare ?? 0, newUsers,
      supportChatsOpened: chats, supportEscalated: escalated, supportHandledByAI: aiChats.length, supportStillOpen: openChats,
      sosToday: sos, sosActiveNow: sosOpen, paidOrders: orders._count._all, orderRevenueRWF: orders._sum.total ?? 0,
      finance: fin, financeFlags: flagFinance(fin),
    };
  }

  plain(m: Awaited<ReturnType<DailyDigestService['metrics']>>) {
    const attention: string[] = [];
    if (m.sosActiveNow) attention.push(`${m.sosActiveNow} SOS alert(s) are still active.`);
    const bad = (m.trips.NO_DRIVER_FOUND ?? 0), canc = (m.trips.DRIVER_CANCELLED ?? 0);
    if (bad >= 5) attention.push(`${bad} ride requests found no driver.`);
    if (canc >= 5) attention.push(`${canc} rides were cancelled by drivers.`);
    if (m.supportEscalated) attention.push(`${m.supportEscalated} support chat(s) were escalated to a team.`);
    attention.push(...m.financeFlags);
    const lines = [
      `Rides: ${m.tripsTotal} requested, ${m.completedTrips} completed, ${m.tripRevenueRWF.toLocaleString('en')} RWF earned.`,
      `Marketplace: ${m.paidOrders} paid order(s), ${m.orderRevenueRWF.toLocaleString('en')} RWF.`,
      `New users: ${m.newUsers}.`,
      `Support: ${m.supportChatsOpened} opened, ${m.supportHandledByAI} handled by ${AI_NAME}, ${m.supportEscalated} escalated, ${m.supportStillOpen} still open.`,
      `Safety: ${m.sosToday} SOS alert(s) today, ${m.sosActiveNow} active now.`,
      `Money: ${m.finance.refundsPaidToday.toLocaleString('en')} RWF of top-up refunds paid today.`,
    ];
    return { attention, lines };
  }

  /** manual=true sends even if today's digest already went out. */
  async run(manual: boolean, actorId?: string) {
    const features = await this.claude.getFeatures();
    if (!manual && !features.digest) return { sent: false, reason: 'disabled' };
    if (!features.digestEmail) return { sent: false, reason: 'no recipient' };
    const since = kigaliDayStart();
    const day = since.toISOString().slice(0, 10);
    if (!manual) {
      const last = await this.prisma.supportConfig.findUnique({ where: { key: LAST_KEY } });
      if (last?.value === day) return { sent: false, reason: 'already sent' };
    }
    const m = await this.metrics(since);
    const base = this.plain(m);
    let summary = '';
    let usedClaude = false;
    try {
      const r = await this.claude.complete({
        system: `You write the end-of-day operations email for the COO of Zana, a ride-hailing and marketplace platform in Kigali. Plain, short, direct. Put what needs attention first, then how the day went. No markdown, no greetings longer than a line, at most 180 words. Use only the numbers given. Never invent causes. Do not recommend moving money.`,
        messages: [{ role: 'user', content: JSON.stringify({ metrics: m, attention: base.attention }) }], maxTokens: 700,
      });
      summary = r.text; usedClaude = Boolean(summary);
    } catch (e: any) { this.log.warn(`Claude unavailable for digest: ${e?.message}`); }
    const body = summary
      ? summary.split('\n').map(l => `<p style="margin:0 0 10px">${esc(l)}</p>`).join('')
      : `<h3 style="margin:0 0 8px">Needs attention</h3>${base.attention.length ? `<ul>${base.attention.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : '<p>Nothing flagged today.</p>'}<h3 style="margin:14px 0 8px">Today</h3><ul>${base.lines.map(a => `<li>${esc(a)}</li>`).join('')}</ul>`;
    const numbers = `<hr><p style="color:#666;font-size:12px">${base.lines.map(esc).join('<br>')}</p>`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#111">${body}${summary ? numbers : ''}<p style="color:#888;font-size:12px">${usedClaude ? `Written by Claude from live Zana data. ` : `Claude was unavailable, so this is the plain summary. `}Review only: nothing here moved any money.</p></div>`;
    const subject = `Zana daily report ${day}${base.attention.length ? ` (${base.attention.length} need attention)` : ''}`;
    await this.email.send(features.digestEmail, subject, html);
    await this.prisma.supportConfig.upsert({ where: { key: LAST_KEY }, create: { key: LAST_KEY, value: day }, update: { value: day } });
    await this.audit.record({ actorId: actorId ?? null, actorType: actorId ? 'ADMIN' : 'SYSTEM_JOB', action: 'AI_DAILY_DIGEST_SENT', module: 'ai-ops', entityType: 'Digest', entityId: day, result: 'SUCCESS', metadata: { usedClaude, attention: base.attention.length, manual } });
    return { sent: true, usedClaude, attention: base.attention.length };
  }
}
