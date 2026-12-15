import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { EmailService } from '../email/email.service';
import { escHtml } from '../email/notice-template';
import { AGENT_ROLES, AgentRole, DEFAULT_SLA, SlaConfig, canAssignOthers, canDeescalate, canManageTeam, ladderTarget, maxEscalation, slaOf } from './support-sla';

export type Agent = { userId: string; role: AgentRole };
const LEVEL_NAME = ['None', 'Supervisor', 'Management'];
const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

@Injectable()
export class SupportCrmService {
  private log = new Logger('SupportCrm');
  constructor(private prisma: PrismaService, private gateway: ZanaGateway, private email: EmailService) {}

  // ---------- who is asking ----------
  async agent(user: { sub: string; role: string }): Promise<Agent> {
    if (user.role === 'ADMIN') return { userId: user.sub, role: 'MANAGER' };
    const row = await this.prisma.supportAgent.findUnique({ where: { userId: user.sub } });
    if (row && !row.active) throw new ForbiddenException('Your support access is switched off');
    // Existing staff keep working as agents until a manager gives them another role.
    return { userId: user.sub, role: (row && (AGENT_ROLES as readonly string[]).includes(row.role) ? row.role : 'AGENT') as AgentRole };
  }

  async slaConfig(): Promise<SlaConfig> {
    const row = await this.prisma.supportConfig.findUnique({ where: { key: 'sla' } });
    if (!row) return DEFAULT_SLA;
    try { const j = JSON.parse(row.value); return { frtMinutes: { ...DEFAULT_SLA.frtMinutes, ...j.frtMinutes }, resolveHours: { ...DEFAULT_SLA.resolveHours, ...j.resolveHours } }; } catch { return DEFAULT_SLA; }
  }

  async setSlaConfig(a: Agent, body: any) {
    if (!canManageTeam(a.role)) throw new ForbiddenException('Only a support manager can change service targets');
    const before = await this.slaConfig();
    const next: SlaConfig = { frtMinutes: { ...before.frtMinutes }, resolveHours: { ...before.resolveHours } };
    for (const p of ['URGENT', 'HIGH', 'NORMAL', 'LOW'] as const) {
      if (body?.frtMinutes?.[p] !== undefined) { const n = Number(body.frtMinutes[p]); if (!Number.isInteger(n) || n < 1 || n > 1440) throw new BadRequestException(`First-response target for ${p} must be 1 to 1440 minutes`); next.frtMinutes[p] = n; }
      if (body?.resolveHours?.[p] !== undefined) { const n = Number(body.resolveHours[p]); if (!Number.isInteger(n) || n < 1 || n > 720) throw new BadRequestException(`Resolution target for ${p} must be 1 to 720 hours`); next.resolveHours[p] = n; }
      if (next.frtMinutes[p] / 60 >= next.resolveHours[p]) throw new BadRequestException(`For ${p}, the first-response target must be shorter than the resolution target`);
    }
    await this.prisma.$transaction([
      this.prisma.supportConfig.upsert({ where: { key: 'sla' }, update: { value: JSON.stringify(next), updatedBy: a.userId }, create: { key: 'sla', value: JSON.stringify(next), updatedBy: a.userId } }),
      this.prisma.auditLog.create({ data: { actorId: a.userId, action: 'SUPPORT_SLA_CHANGED', entityType: 'SUPPORT_CONFIG', beforeJson: JSON.stringify(before), afterJson: JSON.stringify(next) } }),
    ]);
    return next;
  }

  private async audit(actorId: string | null, action: string, chatId: string, before?: unknown, after?: unknown) {
    await this.prisma.auditLog.create({ data: { actorId, action, entityType: 'SUPPORT_CHAT', entityId: chatId, beforeJson: before == null ? null : JSON.stringify(before), afterJson: after == null ? null : JSON.stringify(after) } });
  }

  private async nameOf(id: string | null | undefined) {
    if (!id) return 'Zana team';
    const u = await this.prisma.user.findUnique({ where: { id }, select: { firstName: true } });
    return u?.firstName?.trim() || 'Zana team';
  }

  // Adds the CRM view of a conversation (service-target state, level name) to a list row.
  decorate<T extends { createdAt: Date; priority: string; status: string; firstResponseAt: Date | null; lastCustomerMessageAt: Date | null; lastStaffMessageAt: Date | null; escalationLevel?: number }>(chat: T, cfg: SlaConfig) {
    const s = slaOf(chat, cfg);
    return { ...chat, sla: s, escalationName: LEVEL_NAME[chat.escalationLevel ?? 0] };
  }

  // ---------- one conversation ----------
  async detail(id: string) {
    const chat = await this.prisma.supportChat.findUnique({ where: { id } });
    if (!chat) throw new NotFoundException('Conversation not found');
    const [cfg, escalations, events] = await Promise.all([
      this.slaConfig(),
      this.prisma.supportEscalation.findMany({ where: { chatId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.auditLog.findMany({ where: { entityType: 'SUPPORT_CHAT', entityId: id }, orderBy: { createdAt: 'asc' }, take: 200 }),
    ]);
    const ids = [...new Set([...escalations.flatMap(e => [e.createdBy, e.toStaffId]), ...events.map(e => e.actorId)].filter((v): v is string => Boolean(v)))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } }) : [];
    const nm = new Map(users.map(u => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || 'Staff']));
    return {
      id: chat.id, escalationLevel: chat.escalationLevel, escalationName: LEVEL_NAME[chat.escalationLevel], tags: chat.tags, reopenCount: chat.reopenCount,
      csat: chat.csatScore ? { score: chat.csatScore, comment: chat.csatComment, at: chat.csatAt } : null,
      sla: slaOf(chat, cfg),
      escalations: escalations.map(e => ({ ...e, by: e.createdBy ? nm.get(e.createdBy) ?? 'Staff' : 'Automatic', to: e.toStaffId ? nm.get(e.toStaffId) ?? 'Staff' : null })),
      timeline: events.map(e => ({ id: e.id, action: e.action, at: e.createdAt, by: e.actorId ? nm.get(e.actorId) ?? 'Staff' : 'System', after: e.afterJson })),
    };
  }

  async setTags(a: Agent, id: string, tagsRaw: unknown) {
    if (!Array.isArray(tagsRaw)) throw new BadRequestException('Tags must be a list');
    const tags = [...new Set(tagsRaw.map(t => String(t).trim().toLowerCase()))].filter(Boolean);
    if (tags.length > 8 || tags.some(t => !/^[a-z0-9][a-z0-9 -]{0,23}$/.test(t))) throw new BadRequestException('Use up to 8 short labels (letters, numbers, spaces, dashes)');
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { tags: true } });
    if (!chat) throw new NotFoundException('Conversation not found');
    await this.prisma.supportChat.update({ where: { id }, data: { tags } });
    await this.audit(a.userId, 'SUPPORT_TAGS_CHANGED', id, { tags: chat.tags }, { tags });
    return { tags };
  }

  // ---------- escalation ladder ----------
  async escalate(a: Agent, id: string, body: { level?: number; reason?: string; toStaffId?: string }) {
    const level = Number(body?.level);
    if (![1, 2].includes(level)) throw new BadRequestException('Choose level 1 (supervisor) or 2 (management)');
    if (level > maxEscalation(a.role)) throw new ForbiddenException('Your role can escalate to a supervisor. Ask a supervisor to go higher.');
    const reason = clean(body?.reason, 1000);
    if (reason.length < 3) throw new BadRequestException('Say why this is being escalated');
    const chat = await this.prisma.supportChat.findUnique({ where: { id } });
    if (!chat) throw new NotFoundException('Conversation not found');
    if (chat.status === 'completed') throw new BadRequestException('This conversation is already resolved');
    if (level <= chat.escalationLevel) throw new BadRequestException(`Already at level ${chat.escalationLevel}`);
    if (body.toStaffId) await this.ensureStaff(body.toStaffId);
    await this.applyEscalation(chat, level, reason, a.userId, body.toStaffId ?? null, false);
    return this.detail(id);
  }

  private async ensureStaff(userId: string) {
    const u = await this.prisma.user.findFirst({ where: { id: userId, role: { in: ['STAFF', 'ADMIN'] }, status: 'ACTIVE' }, select: { id: true } });
    if (!u) throw new BadRequestException('That person is not an active staff member');
    const row = await this.prisma.supportAgent.findUnique({ where: { userId } });
    if (row && !row.active) throw new BadRequestException('That person has support access switched off');
  }

  private async applyEscalation(chat: { id: string; escalationLevel: number; slaBreachedAt: Date | null }, level: number, reason: string, actorId: string | null, toStaffId: string | null, automatic: boolean) {
    const who = actorId ? await this.nameOf(actorId) : 'Automatic';
    await this.prisma.$transaction(async tx => {
      await tx.supportEscalation.create({ data: { chatId: chat.id, level, reason, automatic, createdBy: actorId, toStaffId } });
      await tx.supportChat.update({ where: { id: chat.id }, data: {
        escalationLevel: level, ...(automatic && !chat.slaBreachedAt ? { slaBreachedAt: new Date() } : {}),
        ...(toStaffId ? { assignedStaffId: toStaffId, status: 'assigned' } : {}),
        messages: { create: { sender: 'note', text: `Escalated to ${LEVEL_NAME[level].toLowerCase()} (${automatic ? 'automatic' : 'by ' + who}): ${reason}`, authorId: actorId, authorName: who } },
      } });
      await tx.auditLog.create({ data: { actorId, action: 'SUPPORT_ESCALATED', entityType: 'SUPPORT_CHAT', entityId: chat.id, beforeJson: JSON.stringify({ level: chat.escalationLevel }), afterJson: JSON.stringify({ level, reason, automatic, toStaffId }) } });
    });
    await this.notifyEscalation(chat.id, level, reason, toStaffId);
  }

  private async recipients(level: number) {
    const roles = level >= 2 ? ['MANAGER'] : ['SUPERVISOR', 'MANAGER'];
    const [admins, agents] = await Promise.all([
      this.prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } }),
      this.prisma.supportAgent.findMany({ where: { active: true, role: { in: roles } }, select: { userId: true } }),
    ]);
    return [...new Set([...admins.map(x => x.id), ...agents.map(x => x.userId)])];
  }

  private async notifyEscalation(chatId: string, level: number, reason: string, toStaffId: string | null) {
    try {
      const ids = new Set(await this.recipients(level)); if (toStaffId) ids.add(toStaffId);
      for (const uid of ids) this.gateway.sendToUser(uid, 'support:escalation', { chatId, level, reason, at: new Date().toISOString() });
      if (level >= 2) {
        const to = process.env.SUPPORT_ESCALATION_EMAIL || 'support@zanaride.rw';
        void Promise.resolve(this.email.send(to, '[Zana support] Escalated to management', `<h3>Conversation escalated to management</h3><p>${escHtml(reason)}</p><p>Open Admin, Support, Escalations.</p>`)).catch(() => {});
      }
    } catch (e: any) { this.log.warn('escalation notice failed: ' + e?.message); }
  }

  async deescalate(a: Agent, id: string, noteRaw?: string) {
    const chat = await this.prisma.supportChat.findUnique({ where: { id } });
    if (!chat) throw new NotFoundException('Conversation not found');
    if (chat.escalationLevel === 0) throw new BadRequestException('This conversation is not escalated');
    if (!canDeescalate(a.role, chat.escalationLevel)) throw new ForbiddenException(chat.escalationLevel >= 2 ? 'Only a support manager can lower a management escalation' : 'Only a supervisor can lower an escalation');
    const note = clean(noteRaw, 1000); if (note.length < 3) throw new BadRequestException('Say what was done');
    const who = await this.nameOf(a.userId);
    await this.prisma.$transaction(async tx => {
      await tx.supportEscalation.create({ data: { chatId: id, level: 0, reason: note, createdBy: a.userId } });
      await tx.supportChat.update({ where: { id }, data: { escalationLevel: 0, messages: { create: { sender: 'note', text: `Escalation lowered by ${who}: ${note}`, authorId: a.userId, authorName: who } } } });
      await tx.auditLog.create({ data: { actorId: a.userId, action: 'SUPPORT_DEESCALATED', entityType: 'SUPPORT_CHAT', entityId: id, beforeJson: JSON.stringify({ level: chat.escalationLevel }), afterJson: JSON.stringify({ level: 0, note }) } });
    });
    return this.detail(id);
  }

  async assign(a: Agent, id: string, staffId?: string) {
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { id: true, assignedStaffId: true, status: true } });
    if (!chat) throw new NotFoundException('Conversation not found');
    const target = staffId || a.userId;
    if (target !== a.userId && !canAssignOthers(a.role)) throw new ForbiddenException('Only a supervisor can assign conversations to someone else');
    if (target !== a.userId) await this.ensureStaff(target);
    const who = await this.nameOf(target);
    await this.prisma.$transaction([
      this.prisma.supportChat.update({ where: { id }, data: { assignedStaffId: target, status: 'assigned', closedAt: null, resolvedAt: null } }),
      this.prisma.supportMessage.create({ data: { chatId: id, sender: 'system', text: 'ASSIGNED', authorId: target, authorName: who } }),
      this.prisma.auditLog.create({ data: { actorId: a.userId, action: chat.assignedStaffId ? 'SUPPORT_REASSIGNED' : 'SUPPORT_ASSIGNED', entityType: 'SUPPORT_CHAT', entityId: id, beforeJson: JSON.stringify({ assignedStaffId: chat.assignedStaffId }), afterJson: JSON.stringify({ assignedStaffId: target }) } }),
    ]);
    if (target !== a.userId) this.gateway.sendToUser(target, 'support:assigned', { chatId: id });
    return { ok: true };
  }

  // Raises the level of conversations that have waited too long. Never closes or answers anything.
  @Interval(60000)
  async sweep() {
    try {
      const cfg = await this.slaConfig();
      const open = await this.prisma.supportChat.findMany({
        where: { status: { in: ['open', 'assigned'] }, messages: { some: {} } },
        select: { id: true, createdAt: true, priority: true, status: true, firstResponseAt: true, lastCustomerMessageAt: true, lastStaffMessageAt: true, escalationLevel: true, slaBreachedAt: true },
        take: 500,
      });
      for (const c of open) {
        const target = ladderTarget(c, cfg);
        if (target > c.escalationLevel) {
          const reason = target === 2 ? 'Service target missed by a wide margin' : c.firstResponseAt ? 'Customer has been waiting for a reply' : 'No first response within the target time';
          await this.applyEscalation(c, target, reason, null, null, true).catch(e => this.log.warn(`auto-escalation skipped for ${c.id}: ${e?.message}`));
        }
      }
    } catch (e: any) { this.log.error('support sweep failed: ' + e?.message); }
  }

  // ---------- team ----------
  async team() {
    const staff = await this.prisma.user.findMany({ where: { role: { in: ['STAFF', 'ADMIN'] }, status: 'ACTIVE' }, select: { id: true, firstName: true, lastName: true, phone: true, role: true } });
    const [agents, loads] = await Promise.all([
      this.prisma.supportAgent.findMany(),
      this.prisma.supportChat.groupBy({ by: ['assignedStaffId'], where: { status: { in: ['open', 'assigned'] }, assignedStaffId: { not: null } }, _count: { _all: true } }),
    ]);
    const am = new Map(agents.map(x => [x.userId, x])); const lm = new Map(loads.map(l => [l.assignedStaffId as string, l._count._all]));
    return staff.map(u => ({ userId: u.id, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.phone, phone: u.phone, accountRole: u.role, supportRole: u.role === 'ADMIN' ? 'MANAGER' : am.get(u.id)?.role ?? 'AGENT', active: am.get(u.id)?.active ?? true, openCases: lm.get(u.id) ?? 0, locked: u.role === 'ADMIN' }));
  }

  async setAgent(a: Agent, userId: string, body: { role?: string; active?: boolean }) {
    if (!canManageTeam(a.role)) throw new ForbiddenException('Only a support manager can change the team');
    const u = await this.prisma.user.findFirst({ where: { id: userId, role: 'STAFF' }, select: { id: true } });
    if (!u) throw new BadRequestException('Only Zana staff accounts can be given a support role');
    const data: any = {};
    if (body.role !== undefined) { if (!(AGENT_ROLES as readonly string[]).includes(body.role)) throw new BadRequestException('Invalid support role'); data.role = body.role; }
    if (typeof body.active === 'boolean') data.active = body.active;
    const row = await this.prisma.supportAgent.upsert({ where: { userId }, update: data, create: { userId, createdBy: a.userId, ...data } });
    await this.prisma.auditLog.create({ data: { actorId: a.userId, action: 'SUPPORT_TEAM_CHANGED', entityType: 'SUPPORT_AGENT', entityId: row.id, afterJson: JSON.stringify(data) } });
    return row;
  }

  // ---------- macros ----------
  macros(all = false) { return this.prisma.supportMacro.findMany({ where: all ? {} : { active: true }, orderBy: { title: 'asc' }, take: 200 }); }
  async saveMacro(a: Agent, id: string | null, body: any) {
    if (!canAssignOthers(a.role)) throw new ForbiddenException('Only a supervisor can edit saved replies');
    const data: any = {};
    if (body.title !== undefined || !id) { const t = clean(body.title, 80); if (!t) throw new BadRequestException('Give the reply a title'); data.title = t; }
    if (body.body !== undefined || !id) { const t = clean(body.body, 2000); if (!t) throw new BadRequestException('The reply cannot be empty'); data.body = t; }
    if (body.category !== undefined) data.category = clean(body.category, 40).toUpperCase() || null;
    if (typeof body.active === 'boolean') data.active = body.active;
    return id ? this.prisma.supportMacro.update({ where: { id }, data }) : this.prisma.supportMacro.create({ data: { ...data, createdBy: a.userId } });
  }

  // ---------- customers ----------
  async customers(search: string) {
    const term = clean(search, 60);
    const where: any = { role: { in: ['CUSTOMER', 'MERCHANT', 'DRIVER'] }, supportChats: { some: {} } };
    if (term) where.OR = [{ firstName: { contains: term, mode: 'insensitive' } }, { lastName: { contains: term, mode: 'insensitive' } }, { phone: { contains: term } }, { merchant: { businessName: { contains: term, mode: 'insensitive' } } }];
    const users = await this.prisma.user.findMany({ where, take: 40, orderBy: { createdAt: 'desc' }, select: { id: true, firstName: true, lastName: true, phone: true, role: true, merchant: { select: { businessName: true } }, supportChats: { select: { id: true, status: true, createdAt: true, csatScore: true, escalationLevel: true, tags: true }, orderBy: { createdAt: 'desc' }, take: 100 } } });
    return users.map(u => {
      const rated = u.supportChats.filter(c => c.csatScore);
      return { id: u.id, name: u.merchant?.businessName || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.phone, phone: u.phone, role: u.role, cases: u.supportChats.length, open: u.supportChats.filter(c => c.status !== 'completed').length, escalated: u.supportChats.filter(c => c.escalationLevel > 0).length, avgCsat: rated.length ? Math.round((rated.reduce((s, c) => s + (c.csatScore ?? 0), 0) / rated.length) * 10) / 10 : null, lastContact: u.supportChats[0]?.createdAt ?? null, tags: [...new Set(u.supportChats.flatMap(c => c.tags))].slice(0, 6) };
    }).sort((x, y) => +new Date(y.lastContact ?? 0) - +new Date(x.lastContact ?? 0));
  }

  async customerCases(userId: string) {
    return this.prisma.supportChat.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, topic: true, category: true, priority: true, status: true, escalationLevel: true, createdAt: true, resolvedAt: true, csatScore: true, csatComment: true, tags: true, assignedStaff: { select: { firstName: true } } } });
  }

  // ---------- reporting ----------
  async report(daysRaw?: string) {
    const days = Math.min(365, Math.max(1, parseInt(daysRaw ?? '30', 10) || 30));
    const since = new Date(Date.now() - days * 86400000);
    const [cfg, rows, escs] = await Promise.all([
      this.slaConfig(),
      this.prisma.supportChat.findMany({ where: { createdAt: { gte: since }, messages: { some: {} } }, select: { id: true, createdAt: true, priority: true, status: true, category: true, firstResponseAt: true, resolvedAt: true, assignedStaffId: true, escalationLevel: true, slaBreachedAt: true, csatScore: true, lastCustomerMessageAt: true, lastStaffMessageAt: true, user: { select: { role: true } } }, take: 20000 }),
      this.prisma.supportEscalation.count({ where: { createdAt: { gte: since }, level: { gt: 0 } } }),
    ]);
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, v) => s + v, 0) / xs.length) : null);
    const frt = rows.filter(r => r.firstResponseAt).map(r => (r.firstResponseAt!.getTime() - r.createdAt.getTime()) / 60000);
    const res = rows.filter(r => r.resolvedAt).map(r => (r.resolvedAt!.getTime() - r.createdAt.getTime()) / 3600000);
    const met = rows.filter(r => r.firstResponseAt && (r.firstResponseAt.getTime() - r.createdAt.getTime()) / 60000 <= cfg.frtMinutes[(r.priority as keyof SlaConfig['frtMinutes']) in cfg.frtMinutes ? (r.priority as 'NORMAL') : 'NORMAL']).length;
    const rated = rows.filter(r => r.csatScore).map(r => r.csatScore as number);
    const count = (key: (r: any) => string) => { const m = new Map<string, number>(); for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, count: n })); };
    const perStaff = new Map<string, { handled: number; resolved: number; frt: number[] }>();
    for (const r of rows) if (r.assignedStaffId) { const s = perStaff.get(r.assignedStaffId) ?? { handled: 0, resolved: 0, frt: [] }; s.handled++; if (r.status === 'completed') s.resolved++; if (r.firstResponseAt) s.frt.push((r.firstResponseAt.getTime() - r.createdAt.getTime()) / 60000); perStaff.set(r.assignedStaffId, s); }
    const staff = perStaff.size ? await this.prisma.user.findMany({ where: { id: { in: [...perStaff.keys()] } }, select: { id: true, firstName: true, lastName: true } }) : [];
    const day = new Map<string, number>(); for (const r of rows) { const d = new Date(r.createdAt.getTime() + 2 * 3600000).toISOString().slice(0, 10); day.set(d, (day.get(d) ?? 0) + 1); }
    return {
      days, total: rows.length, open: rows.filter(r => r.status !== 'completed').length, resolved: rows.filter(r => r.status === 'completed').length,
      avgFirstResponseMinutes: avg(frt), avgResolutionHours: res.length ? Math.round((res.reduce((s, v) => s + v, 0) / res.length) * 10) / 10 : null,
      firstResponseWithinTargetPct: frt.length ? Math.round((met / frt.length) * 100) : null,
      breached: rows.filter(r => r.slaBreachedAt).length, escalations: escs, escalatedNow: rows.filter(r => r.escalationLevel > 0 && r.status !== 'completed').length,
      csatAvg: rated.length ? Math.round((rated.reduce((s, v) => s + v, 0) / rated.length) * 10) / 10 : null, csatCount: rated.length,
      byCategory: count(r => r.category), byAudience: count(r => r.user.role), byDay: [...day.entries()].sort().map(([date, n]) => ({ date, count: n })),
      staff: [...perStaff.entries()].map(([id, s]) => { const u = staff.find(x => x.id === id); return { userId: id, name: [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Staff', handled: s.handled, resolved: s.resolved, avgFirstResponseMinutes: avg(s.frt) }; }).sort((a, b) => b.handled - a.handled),
    };
  }

  // ---------- customer satisfaction ----------
  async rate(userId: string, chatId: string, body: { score?: number; comment?: string }) {
    const score = Number(body?.score);
    if (!Number.isInteger(score) || score < 1 || score > 5) throw new BadRequestException('Choose a rating from 1 to 5');
    const chat = await this.prisma.supportChat.findFirst({ where: { id: chatId, userId }, select: { id: true, status: true, csatScore: true } });
    if (!chat) throw new NotFoundException('Conversation not found');
    if (chat.status !== 'completed') throw new BadRequestException('You can rate a conversation once it is resolved');
    if (chat.csatScore) throw new BadRequestException('Thank you, this conversation is already rated');
    await this.prisma.supportChat.update({ where: { id: chatId }, data: { csatScore: score, csatComment: clean(body?.comment, 500) || null, csatAt: new Date() } });
    return { ok: true };
  }
}
