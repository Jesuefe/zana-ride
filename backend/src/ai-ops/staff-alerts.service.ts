import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { staffMatchesDept } from './dept';

export type AlertPriority = 'NORMAL' | 'HIGH' | 'URGENT';

/** One place that tells a department: an in-app alert, plus a phone push. Admins also get the important ones. */
@Injectable()
export class StaffAlertsService {
  private readonly log = new Logger('StaffAlerts');
  constructor(private readonly prisma: PrismaService, private readonly push: PushService) {}

  /** Returns how many staff members had a matching department (0 means nobody owns it yet). */
  async notifyDepartment(dept: string, a: { type: string; title: string; body: string; priority: AlertPriority }): Promise<number> {
    const staff = await this.prisma.staffMember.findMany({ where: { active: true }, select: { id: true, userId: true, accessRole: true, extraAccessRoles: true } });
    const targets = staff.filter(s => staffMatchesDept(s, dept));
    const title = `${a.priority === 'URGENT' ? 'URGENT: ' : ''}${a.title}`;
    if (targets.length) await this.prisma.staffNotification.createMany({ data: targets.map(s => ({ staffMemberId: s.id, type: a.type, title, body: a.body.slice(0, 300) })) });
    const userIds = new Set(targets.map(t => t.userId).filter((x): x is string => Boolean(x)));
    // Admins are told about anything important, and about anything nobody owns.
    if (a.priority !== 'NORMAL' || !targets.length) {
      const admins = await this.prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
      admins.forEach(x => userIds.add(x.id));
    }
    if (userIds.size) void this.push.sendToUsers([...userIds], { title, body: a.body.slice(0, 160) }, { type: a.type, url: '/dashboard/alerts', priority: a.priority }).catch(e => this.log.warn(`push failed: ${e?.message}`));
    return targets.length;
  }

  /** Alerts for the alert centre. Admins see the team's alerts; staff see their own. */
  async list(user: { sub: string; role: string }) {
    const select = { id: true, type: true, title: true, body: true, readAt: true, createdAt: true };
    if (user.role === 'ADMIN') {
      const rows = await this.prisma.staffNotification.findMany({ where: { type: { in: ['EVA_ALERT', 'AI_ESCALATION', 'EVA_ACTION_REQUEST'] } }, orderBy: { createdAt: 'desc' }, take: 200, select });
      const seen = new Set<string>(); // one row per alert even when several staff were told
      return rows.filter(r => { const k = `${r.type}|${r.title}|${r.body}|${r.createdAt.toISOString().slice(0, 16)}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 60);
    }
    const me = await this.prisma.staffMember.findUnique({ where: { userId: user.sub }, select: { id: true } });
    if (!me) return [];
    return this.prisma.staffNotification.findMany({ where: { staffMemberId: me.id }, orderBy: { createdAt: 'desc' }, take: 60, select });
  }

  async markRead(user: { sub: string }) {
    const me = await this.prisma.staffMember.findUnique({ where: { userId: user.sub }, select: { id: true } });
    if (me) await this.prisma.staffNotification.updateMany({ where: { staffMemberId: me.id, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }
}
