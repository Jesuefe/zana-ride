import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { RetentionService } from '../retention/retention.service';
import { DEFAULT_GOODWILL, GoodwillConfig, checkGoodwill, maxFor, mergeGoodwill } from './goodwill.rules';
import type { Agent } from './support-crm.service';

const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };

@Injectable()
export class GoodwillService {
  constructor(private prisma: PrismaService, private push: PushService, private retention: RetentionService) {}

  async config(): Promise<GoodwillConfig> {
    const row = await this.prisma.supportConfig.findUnique({ where: { key: 'goodwill' } });
    try { return mergeGoodwill(row ? JSON.parse(row.value) : null); } catch { return DEFAULT_GOODWILL; }
  }
  async setConfig(a: Agent, body: unknown) {
    if (a.role !== 'MANAGER') throw new ForbiddenException('Only a support manager can change goodwill limits');
    const next = mergeGoodwill(body);
    await this.prisma.supportConfig.upsert({ where: { key: 'goodwill' }, create: { key: 'goodwill', value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
    await this.prisma.auditLog.create({ data: { actorId: a.userId, action: 'GOODWILL_CONFIG_CHANGED', entityType: 'SUPPORT_CONFIG', entityId: 'goodwill', afterJson: JSON.stringify(next) } }).catch(() => undefined);
    return next;
  }

  // What the support agent sees about this customer next to the chat.
  async card(a: Agent, userId: string) {
    const [{ row }, cfg, credits] = await Promise.all([this.retention.customer(userId), this.config(), this.prisma.goodwillCredit.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 5 })]);
    return { retention: row ? { tier: row.tier, segment: row.segment, risk: row.risk, riskScore: row.riskScore, reasons: row.reasons, orders: row.orders, lastAt: row.lastAt, recencyDays: row.recencyDays, products: row.products } : null, goodwill: { yourLimitRwf: maxFor(a.role, cfg), credits } };
  }

  async give(a: Agent, chatId: string, body: { amountRwf?: number; reason?: string }) {
    const chat = await this.prisma.supportChat.findUnique({ where: { id: chatId }, select: { id: true, userId: true, user: { select: { role: true, firstName: true } } } });
    if (!chat) throw new NotFoundException('Chat not found');
    if (chat.user?.role !== 'CUSTOMER') throw new BadRequestException('Goodwill credits are for customers');
    const cfg = await this.config();
    const ms = monthStart();
    const [issued, mine] = await Promise.all([this.prisma.goodwillCredit.aggregate({ where: { createdAt: { gte: ms } }, _sum: { amountRwf: true } }), this.prisma.goodwillCredit.count({ where: { userId: chat.userId, createdAt: { gte: ms } } })]);
    const amount = Math.round(Number(body?.amountRwf));
    const reason = String(body?.reason ?? '').trim().slice(0, 500);
    const v = checkGoodwill({ role: a.role, amount, reason, issuedThisMonthRwf: issued._sum.amountRwf ?? 0, customerCreditsThisMonth: mine }, cfg);
    if (!v.ok) throw new BadRequestException(v.why);
    const credit = await this.prisma.$transaction(async tx => {
      const gc = await tx.goodwillCredit.create({ data: { userId: chat.userId, chatId, amountRwf: amount, reason, issuedById: a.userId } });
      const wallet = await tx.wallet.upsert({ where: { userId: chat.userId }, create: { userId: chat.userId, balance: 0 }, update: {} });
      const updated = await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: amount } } });
      await tx.walletTransaction.create({ data: { walletId: wallet.id, amount, balanceBefore: updated.balance - amount, balanceAfter: updated.balance, reference: `GOODWILL-${gc.id}`, description: 'Goodwill credit from Zana support', status: 'COMPLETED' } });
      await tx.auditLog.create({ data: { actorId: a.userId, action: 'GOODWILL_CREDIT_GIVEN', entityType: 'SUPPORT_CHAT', entityId: chatId, afterJson: JSON.stringify({ userId: chat.userId, amountRwf: amount, reason }) } });
      return gc;
    });
    this.push.sendToUser(chat.userId, { title: 'A credit from Zana', body: `We added ${amount.toLocaleString()} RWF to your wallet as an apology. Thank you for your patience.` }, { type: 'goodwill' }).catch(() => undefined);
    return credit;
  }
}
