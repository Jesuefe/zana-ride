import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';
import { ClaudeClient } from './claude.client';
import { buildAlerts, Alert } from './eva-alerts';
import { AI_NAME, staffMatchesDept } from './support-agent.service';

const SEEN_KEY = 'ai_ops_eva_seen';

/** Eva watches the system every 5 minutes and tells the right team. She reads and alerts only. */
@Injectable()
export class EvaWatchService {
  private readonly log = new Logger('EvaWatch');
  private busy = false;
  constructor(private readonly prisma: PrismaService, private readonly claude: ClaudeClient, private readonly audit: AuditService, private readonly email: EmailService) {}

  @Cron('*/5 * * * *')
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try { if ((await this.claude.getFeatures()).watch) await this.run(); } catch (e: any) { this.log.warn(`watch failed: ${e?.message}`); } finally { this.busy = false; }
  }

  async run(now = new Date()) {
    const p = this.prisma;
    const [sos, searching, chats, refunds] = await Promise.all([
      p.sosAlert.findMany({ where: { status: 'ACTIVE', acknowledgedAt: null }, select: { id: true, createdAt: true }, take: 20 }),
      p.trip.findMany({ where: { status: { in: ['REQUESTED', 'SEARCHING_DRIVER'] }, requestedAt: { gt: new Date(now.getTime() - 3 * 3600_000) } }, select: { id: true, requestedAt: true }, take: 30 }),
      p.supportChat.findMany({ where: { status: { in: ['open'] }, assignedStaffId: null, lastCustomerMessageAt: { not: null } }, select: { id: true, lastCustomerMessageAt: true, lastStaffMessageAt: true }, take: 50 }),
      p.topUpRefund.findMany({ where: { status: { in: ['PAYING', 'SENT'] }, createdAt: { lt: new Date(now.getTime() - 3600_000) } }, select: { id: true, createdAt: true, status: true }, take: 20 }),
    ]);
    const waiting = chats.filter(c => !c.lastStaffMessageAt || c.lastStaffMessageAt < (c.lastCustomerMessageAt as Date));
    const alerts = buildAlerts({ now, sos, searching, chats: waiting, refunds });
    const row = await p.supportConfig.findUnique({ where: { key: SEEN_KEY } });
    let seen: Record<string, number> = {}; try { seen = row ? JSON.parse(row.value) : {}; } catch { seen = {}; }
    for (const k of Object.keys(seen)) if (now.getTime() - seen[k] > 24 * 3600_000) delete seen[k];
    const fresh = alerts.filter(a => !seen[a.key]);
    if (!fresh.length) { if (row) await this.save(seen); return { raised: 0 }; }
    const staff = await p.staffMember.findMany({ where: { active: true }, select: { id: true, accessRole: true, extraAccessRoles: true } });
    const urgent: Alert[] = [];
    for (const a of fresh) {
      const targets = staff.filter(s => staffMatchesDept(s, a.dept));
      if (targets.length) await p.staffNotification.createMany({ data: targets.map(s => ({ staffMemberId: s.id, type: 'EVA_ALERT', title: `${a.priority === 'URGENT' ? 'URGENT: ' : ''}${a.title}`, body: a.body.slice(0, 300) })) });
      if (a.priority === 'URGENT' || !targets.length) urgent.push(a);
      seen[a.key] = now.getTime();
    }
    const to = (await this.claude.getFeatures()).digestEmail;
    if (to && urgent.length) this.email.send(to, `${AI_NAME}: ${urgent.length} alert(s) need a person`, urgent.map(a => `<p><b>${a.title}</b> (${a.dept})<br>${a.body}</p>`).join('')).catch(() => undefined);
    await this.save(seen);
    await this.audit.record({ actorType: 'SYSTEM_JOB', action: 'EVA_ALERTS_RAISED', module: 'ai-ops', entityType: 'EvaWatch', result: 'SUCCESS', metadata: { count: fresh.length, keys: fresh.map(a => a.key).slice(0, 20) } });
    return { raised: fresh.length };
  }

  private save(seen: Record<string, number>) {
    return this.prisma.supportConfig.upsert({ where: { key: SEEN_KEY }, create: { key: SEEN_KEY, value: JSON.stringify(seen) }, update: { value: JSON.stringify(seen) } });
  }
}
