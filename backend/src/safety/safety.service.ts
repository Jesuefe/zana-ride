import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { StorageService } from '../deliveries/storage.service';
import { Access, OFFICER_ROLES, can, levelOf, maskPhone, needAccess as need } from './safety-access';

const personSel = { select: { id: true, firstName: true, lastName: true, phone: true, role: true } } as const;
const incidentInclude = {
  customer: personSel,
  trip: { include: { driver: { include: { user: personSel } } } },
} as const;

export const DEFAULT_CONFIG: Record<string, number> = {
  // Seconds an ACTIVE (unacknowledged) alert may wait before it is escalated to the next level.
  escalateL2Seconds: 120,
  escalateL3Seconds: 300,
  escalateL4Seconds: 900,
  ackTargetSeconds: 120,
};

@Injectable()
export class SafetyService {
  private log = new Logger('Safety');
  constructor(private prisma: PrismaService, private gateway: ZanaGateway, private storage: StorageService) {}

  // ---------- access ----------
  async access(user: { sub: string; role: string }): Promise<Access> {
    if (user.role === 'ADMIN') return { userId: user.sub, level: 'ADMIN' };
    const officer = await this.prisma.safetyOfficer.findUnique({ where: { userId: user.sub } });
    if (!officer || !officer.active) throw new ForbiddenException('No safety access');
    return { userId: user.sub, level: levelOf(officer.role) };
  }

  private async audit(actorId: string | null, action: string, entityType: string, entityId: string | null, before?: unknown, after?: unknown) {
    await this.prisma.auditLog.create({ data: { actorId, action, entityType, entityId, beforeJson: before == null ? null : JSON.stringify(before), afterJson: after == null ? null : JSON.stringify(after) } });
  }

  async config(): Promise<Record<string, number>> {
    const rows = await this.prisma.safetyConfig.findMany();
    const out = { ...DEFAULT_CONFIG };
    for (const r of rows) { const n = Number(r.value); if (r.key in out && Number.isFinite(n) && n > 0) out[r.key] = n; }
    return out;
  }

  async setConfig(a: Access, body: Record<string, any>) {
    need(a, 'configWrite');
    const before = await this.config();
    const next: Record<string, number> = {};
    for (const k of Object.keys(DEFAULT_CONFIG)) {
      if (body[k] === undefined) continue;
      const n = Number(body[k]);
      if (!Number.isInteger(n) || n < 10 || n > 86400) throw new BadRequestException(`${k} must be a whole number of seconds between 10 and 86400`);
      next[k] = n;
    }
    const merged = { ...before, ...next };
    if (!(merged.escalateL2Seconds <= merged.escalateL3Seconds && merged.escalateL3Seconds <= merged.escalateL4Seconds)) throw new BadRequestException('Escalation deadlines must increase from level 2 to level 4');
    await this.prisma.$transaction(async tx => {
      for (const [k, v] of Object.entries(next)) await tx.safetyConfig.upsert({ where: { key: k }, update: { value: String(v), updatedBy: a.userId }, create: { key: k, value: String(v), updatedBy: a.userId } });
      await tx.auditLog.create({ data: { actorId: a.userId, action: 'SAFETY_CONFIG_CHANGED', entityType: 'SAFETY_CONFIG', beforeJson: JSON.stringify(before), afterJson: JSON.stringify(merged) } });
    });
    return merged;
  }

  // ---------- helpers ----------
  private async names(ids: (string | null | undefined)[]) {
    const uniq = [...new Set(ids.filter((v): v is string => Boolean(v)))];
    if (!uniq.length) return new Map<string, any>();
    const rows = await this.prisma.user.findMany({ where: { id: { in: uniq } }, select: { id: true, firstName: true, lastName: true, phone: true, role: true } });
    return new Map(rows.map(r => [r.id, r]));
  }

  private present(a: Access, row: any, nameMap: Map<string, any>) {
    const showPhone = can(a, 'seePhones');
    const hide = (u: any) => u && (showPhone ? u : { ...u, phone: maskPhone(u.phone) });
    const trip = row.trip ? { ...row.trip, driver: row.trip.driver ? { ...row.trip.driver, user: hide(row.trip.driver.user) } : null } : null;
    return { ...row, customer: hide(row.customer), trip, role: row.customer?.role, assignee: row.assignedToId ? (nameMap.get(row.assignedToId) ? { id: row.assignedToId, firstName: nameMap.get(row.assignedToId).firstName, lastName: nameMap.get(row.assignedToId).lastName } : { id: row.assignedToId }) : null };
  }

  private canTouch(a: Access, alert: { assignedToId: string | null }) {
    if (a.level === 'OFFICER') return alert.assignedToId === a.userId;
    return true;
  }

  async recipients(extra: string[] = []) {
    const [admins, officers] = await Promise.all([
      this.prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } }),
      this.prisma.safetyOfficer.findMany({ where: { active: true, role: { in: ['SAFETY_ADMIN', 'SAFETY_MANAGER'] } }, select: { userId: true } }),
    ]);
    return [...new Set([...admins.map(x => x.id), ...officers.map(x => x.userId), ...extra])];
  }

  async notify(userIds: string[], n: { category: string; title: string; body?: string; link?: string }) {
    try {
      for (const userId of userIds) {
        const row = await this.prisma.safetyNotification.create({ data: { userId, ...n } });
        this.gateway.sendToUser(userId, 'safety:notification', row);
      }
    } catch (e: any) { this.log.error('notify failed: ' + e?.message); }
  }

  // Called by the SOS trigger after the alert is durable. Never throws.
  async onNewSos(alert: { id: string }, who: string) {
    const ids = await this.recipients().catch(() => [] as string[]);
    await this.notify(ids, { category: 'SOS', title: 'New SOS alert', body: `${who} needs help`, link: `/dashboard/safety?s=live&i=${alert.id}` });
  }

  // ---------- overview ----------
  async overview(a: Access) {
    need(a, 'readAll');
    const cfg = await this.config();
    const since = new Date(Date.now() - 30 * 86400000);
    const [active, acknowledged, resolved, total, escalated, unassigned, openReports, officersActive, acked] = await Promise.all([
      this.prisma.sosAlert.count({ where: { status: 'ACTIVE' } }),
      this.prisma.sosAlert.count({ where: { status: 'ACKNOWLEDGED' } }),
      this.prisma.sosAlert.count({ where: { status: 'RESOLVED' } }),
      this.prisma.sosAlert.count(),
      this.prisma.sosAlert.count({ where: { status: { not: 'RESOLVED' }, level: { gt: 1 } } }),
      this.prisma.sosAlert.count({ where: { status: { not: 'RESOLVED' }, assignedToId: null } }),
      this.prisma.tripReport.count({ where: { status: 'OPEN' } }),
      this.prisma.safetyOfficer.count({ where: { active: true } }),
      this.prisma.sosAlert.findMany({ where: { acknowledgedAt: { not: null }, createdAt: { gte: since } }, select: { createdAt: true, acknowledgedAt: true }, take: 5000 }),
    ]);
    const secs = acked.map(x => Math.max(0, (x.acknowledgedAt!.getTime() - x.createdAt.getTime()) / 1000));
    return {
      active, acknowledged, resolved, total, escalated, unassigned, openReports, officersActive, windowDays: 30, ackSample: secs.length,
      avgAckSeconds: secs.length ? Math.round(secs.reduce((x, y) => x + y, 0) / secs.length) : null,
      ackTargetSeconds: cfg.ackTargetSeconds,
      ackWithinTargetPct: secs.length ? Math.round((secs.filter(x => x <= cfg.ackTargetSeconds).length / secs.length) * 100) : null,
    };
  }

  // ---------- incidents ----------
  async incidents(a: Access, q: Record<string, string | undefined>) {
    if (a.level !== 'OFFICER') need(a, 'readAll');
    const page = Math.max(1, parseInt(q.page ?? '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(q.pageSize ?? '25', 10) || 25));
    const where: any = {};
    if (a.level === 'OFFICER') where.assignedToId = a.userId;
    if (q.status === 'OPEN') where.status = { not: 'RESOLVED' };
    else if (q.status && q.status !== 'ALL') { if (!['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'].includes(q.status)) throw new BadRequestException('Invalid status'); where.status = q.status; }
    if (q.role) { if (!['CUSTOMER', 'DRIVER'].includes(q.role)) throw new BadRequestException('Invalid role'); where.customer = { role: q.role }; }
    if (q.level) { const l = parseInt(q.level, 10); if (![1, 2, 3, 4].includes(l)) throw new BadRequestException('Invalid level'); where.level = l; }
    if (q.escalated === '1') where.level = { gt: 1 };
    if (q.unassigned === '1') where.assignedToId = null;
    else if (q.assignedTo && a.level !== 'OFFICER') where.assignedToId = q.assignedTo;
    const range: any = {};
    for (const [k, f] of [['from', 'gte'], ['to', 'lte']] as const) if (q[k]) { const d = new Date(q[k]!); if (isNaN(d.getTime())) throw new BadRequestException(`Invalid ${k} date`); range[f] = d; }
    if (range.gte || range.lte) where.createdAt = range;
    const term = (q.q ?? '').trim().slice(0, 80);
    if (term) {
      const person = (t: string) => ({ OR: [{ firstName: { contains: t, mode: 'insensitive' } }, { lastName: { contains: t, mode: 'insensitive' } }, { phone: { contains: t } }] });
      where.AND = [{ OR: [
        { id: { contains: term, mode: 'insensitive' } }, { tripId: { contains: term, mode: 'insensitive' } },
        { customer: { is: person(term) } },
        { trip: { is: { driver: { is: { user: { is: person(term) } } } } } },
      ] }];
    }
    const [total, rows] = await Promise.all([
      this.prisma.sosAlert.count({ where }),
      this.prisma.sosAlert.findMany({ where, include: incidentInclude, orderBy: [{ level: 'desc' }, { createdAt: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const nm = await this.names(rows.map(r => r.assignedToId));
    return { items: rows.map(r => this.present(a, r, nm)), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  async incident(a: Access, id: string) {
    const row = await this.prisma.sosAlert.findUnique({ where: { id }, include: incidentInclude });
    if (!row) throw new NotFoundException('Incident not found');
    if (a.level === 'OFFICER' && !this.canTouch(a, row)) throw new ForbiddenException('This incident is not assigned to you');
    if (a.level !== 'OFFICER') need(a, 'readAll');
    const [events, assignments, escalations] = await Promise.all([
      this.prisma.auditLog.findMany({ where: { entityType: 'SOS_ALERT', entityId: id }, orderBy: { createdAt: 'asc' }, take: 300 }),
      this.prisma.sosAssignment.findMany({ where: { sosId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.sosEscalation.findMany({ where: { sosId: id }, orderBy: { createdAt: 'asc' } }),
    ]);
    const nm = await this.names([row.assignedToId, ...events.map(e => e.actorId), ...assignments.flatMap(x => [x.officerId, x.assignedBy]), ...escalations.map(e => e.createdBy)]);
    const nameOf = (id?: string | null) => (id && nm.get(id) ? { id, firstName: nm.get(id).firstName, lastName: nm.get(id).lastName, role: nm.get(id).role } : id ? { id } : null);
    return {
      ...this.present(a, row, nm),
      events: events.map(e => ({ ...e, actor: nameOf(e.actorId) })),
      assignments: assignments.map(x => ({ ...x, officer: nameOf(x.officerId), by: nameOf(x.assignedBy) })),
      escalations: escalations.map(e => ({ ...e, by: nameOf(e.createdBy) })),
    };
  }

  private async load(a: Access, id: string) {
    const cur = await this.prisma.sosAlert.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Incident not found');
    if (!this.canTouch(a, cur)) throw new ForbiddenException('This incident is not assigned to you');
    return cur;
  }
  private cleanNote(n: unknown, required = false) {
    const note = typeof n === 'string' ? n.trim().slice(0, 2000) : '';
    if (required && !note) throw new BadRequestException('A note is required');
    return note;
  }

  async acknowledge(a: Access, id: string, noteRaw?: string) {
    need(a, 'respond');
    const cur = await this.load(a, id); const note = this.cleanNote(noteRaw);
    if (cur.status === 'RESOLVED') throw new BadRequestException('Resolved incidents cannot be acknowledged');
    if (cur.status === 'ACKNOWLEDGED') return this.incident(a, id);
    await this.prisma.$transaction(async tx => {
      const r = await tx.sosAlert.updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date() } });
      if (r.count === 1) await tx.auditLog.create({ data: { actorId: a.userId, action: 'SOS_ACKNOWLEDGED', entityType: 'SOS_ALERT', entityId: id, beforeJson: JSON.stringify({ status: 'ACTIVE' }), afterJson: JSON.stringify({ status: 'ACKNOWLEDGED', note: note || null }) } });
    });
    await this.broadcastStatus(id, 'ACKNOWLEDGED', a.userId);
    return this.incident(a, id);
  }

  async resolve(a: Access, id: string, noteRaw?: string) {
    need(a, 'respond');
    const cur = await this.load(a, id); const note = this.cleanNote(noteRaw, true);
    if (cur.status === 'RESOLVED') return this.incident(a, id);
    if (cur.status !== 'ACKNOWLEDGED') throw new BadRequestException('Acknowledge the incident before resolving it');
    await this.prisma.$transaction(async tx => {
      const r = await tx.sosAlert.updateMany({ where: { id, status: 'ACKNOWLEDGED' }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
      if (r.count === 1) await tx.auditLog.create({ data: { actorId: a.userId, action: 'SOS_RESOLVED', entityType: 'SOS_ALERT', entityId: id, beforeJson: JSON.stringify({ status: 'ACKNOWLEDGED' }), afterJson: JSON.stringify({ status: 'RESOLVED', note }) } });
    });
    await this.broadcastStatus(id, 'RESOLVED', a.userId);
    return this.incident(a, id);
  }

  async addNote(a: Access, id: string, noteRaw?: string) {
    need(a, 'respond'); await this.load(a, id);
    const note = this.cleanNote(noteRaw, true);
    await this.audit(a.userId, 'SOS_NOTE_ADDED', 'SOS_ALERT', id, null, { note });
    return this.incident(a, id);
  }

  async assign(a: Access, id: string, body: { officerId?: string; note?: string }) {
    need(a, 'assign');
    const cur = await this.prisma.sosAlert.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Incident not found');
    if (cur.status === 'RESOLVED') throw new BadRequestException('Resolved incidents cannot be reassigned');
    if (!body.officerId) throw new BadRequestException('Choose an officer');
    const officer = await this.prisma.safetyOfficer.findUnique({ where: { userId: body.officerId } });
    const isAdminUser = !officer ? await this.prisma.user.findFirst({ where: { id: body.officerId, role: 'ADMIN' }, select: { id: true } }) : null;
    if (!(officer?.active) && !isAdminUser) throw new BadRequestException('That person is not active safety personnel');
    if (officer && officer.role === 'SAFETY_AUDITOR') throw new BadRequestException('Auditors are read-only and cannot own incidents');
    const note = this.cleanNote(body.note);
    await this.prisma.$transaction(async tx => {
      await tx.sosAlert.update({ where: { id }, data: { assignedToId: body.officerId } });
      await tx.sosAssignment.create({ data: { sosId: id, officerId: body.officerId!, assignedBy: a.userId, note: note || null } });
      await tx.auditLog.create({ data: { actorId: a.userId, action: cur.assignedToId ? 'SOS_REASSIGNED' : 'SOS_ASSIGNED', entityType: 'SOS_ALERT', entityId: id, beforeJson: JSON.stringify({ assignedToId: cur.assignedToId }), afterJson: JSON.stringify({ assignedToId: body.officerId, note: note || null }) } });
    });
    await this.notify([body.officerId], { category: 'ASSIGNMENT', title: 'Incident assigned to you', link: `/dashboard/safety?s=live&i=${id}` });
    return this.incident(a, id);
  }

  async escalate(a: Access, id: string, body: { level?: number; reason?: string }) {
    need(a, 'escalate');
    const cur = await this.prisma.sosAlert.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Incident not found');
    if (cur.status === 'RESOLVED') throw new BadRequestException('Resolved incidents cannot be escalated');
    const level = Number(body.level);
    if (![2, 3, 4].includes(level) || level <= cur.level) throw new BadRequestException('Choose a higher escalation level (2 to 4)');
    const reason = this.cleanNote(body.reason, true);
    await this.doEscalate(cur, level, reason, a.userId);
    return this.incident(a, id);
  }

  private async doEscalate(cur: { id: string; level: number }, level: number, reason: string, actorId: string | null) {
    await this.prisma.$transaction(async tx => {
      for (let l = cur.level + 1; l <= level; l++) {
        await tx.sosEscalation.create({ data: { sosId: cur.id, level: l, reason, automatic: actorId === null, createdBy: actorId } });
      }
      await tx.sosAlert.update({ where: { id: cur.id }, data: { level } });
      await tx.auditLog.create({ data: { actorId, action: 'SOS_ESCALATED', entityType: 'SOS_ALERT', entityId: cur.id, beforeJson: JSON.stringify({ level: cur.level }), afterJson: JSON.stringify({ level, reason, automatic: actorId === null }) } });
    });
    const ids = await this.recipients();
    await this.notify(ids, { category: level >= 3 ? 'CRITICAL' : 'ESCALATION', title: `Incident escalated to level ${level}`, body: reason, link: `/dashboard/safety?s=live&i=${cur.id}` });
    this.gateway.sendToAdmins('sos:status', { id: cur.id, alertId: cur.id, level, at: new Date().toISOString() });
  }

  // Raises the level of unacknowledged alerts that passed their deadline. Never resolves or closes anything.
  @Interval(30000)
  async escalateOverdue() {
    try {
      const cfg = await this.config();
      const open = await this.prisma.sosAlert.findMany({ where: { status: 'ACTIVE', level: { lt: 4 } }, select: { id: true, level: true, createdAt: true }, take: 200 });
      for (const al of open) {
        const age = (Date.now() - al.createdAt.getTime()) / 1000;
        const target = age >= cfg.escalateL4Seconds ? 4 : age >= cfg.escalateL3Seconds ? 3 : age >= cfg.escalateL2Seconds ? 2 : 1;
        if (target > al.level) {
          await this.doEscalate(al, target, `Not acknowledged within ${Math.round((target === 4 ? cfg.escalateL4Seconds : target === 3 ? cfg.escalateL3Seconds : cfg.escalateL2Seconds) / 60 * 10) / 10} minutes`, null)
            .catch(e => this.log.warn(`escalation skipped for ${al.id}: ${e?.message}`));
        }
      }
    } catch (e: any) { this.log.error('escalation sweep failed: ' + e?.message); }
  }

  private async broadcastStatus(id: string, status: string, actorId: string) {
    try {
      const ids = await this.recipients();
      for (const uid of ids) this.gateway.sendToUser(uid, 'sos:status', { id, alertId: id, status, actorId, at: new Date().toISOString() });
    } catch (e: any) { this.log.error('status broadcast failed: ' + e?.message); }
  }

  // ---------- personnel ----------
  async officers(a: Access) {
    need(a, 'personnelRead');
    const rows = await this.prisma.safetyOfficer.findMany({ orderBy: { createdAt: 'asc' } });
    const nm = await this.names(rows.map(r => r.userId));
    const loads = await this.prisma.sosAlert.groupBy({ by: ['assignedToId'], where: { status: { not: 'RESOLVED' }, assignedToId: { not: null } }, _count: { _all: true } });
    const loadMap = new Map(loads.map(l => [l.assignedToId as string, l._count._all]));
    return rows.map(r => {
      const u = nm.get(r.userId);
      return { ...r, firstName: u?.firstName ?? null, lastName: u?.lastName ?? null, phone: can(a, 'seePhones') ? u?.phone : maskPhone(u?.phone), openIncidents: loadMap.get(r.userId) ?? 0 };
    });
  }

  async addOfficer(a: Access, body: { phone?: string; role?: string }) {
    need(a, 'personnelWrite');
    if (!body.role || !(OFFICER_ROLES as readonly string[]).includes(body.role)) throw new BadRequestException('Invalid safety role');
    const phone = (body.phone ?? '').trim();
    if (!phone) throw new BadRequestException('Phone number of the staff account is required');
    const user = await this.prisma.user.findFirst({ where: { phone }, select: { id: true, role: true } });
    if (!user) throw new NotFoundException('No account with that phone number');
    if (!['STAFF', 'ADMIN'].includes(user.role)) throw new BadRequestException('Only Zana staff accounts can be safety personnel');
    const row = await this.prisma.safetyOfficer.upsert({ where: { userId: user.id }, update: { role: body.role, active: true }, create: { userId: user.id, role: body.role, createdBy: a.userId } });
    await this.audit(a.userId, 'SAFETY_PERSONNEL_ADDED', 'SAFETY_OFFICER', row.id, null, { userId: user.id, role: body.role });
    return row;
  }

  async updateOfficer(a: Access, id: string, body: { role?: string; active?: boolean; available?: boolean }) {
    need(a, 'personnelWrite');
    const cur = await this.prisma.safetyOfficer.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Not found');
    const data: any = {};
    if (body.role !== undefined) { if (!(OFFICER_ROLES as readonly string[]).includes(body.role)) throw new BadRequestException('Invalid safety role'); data.role = body.role; }
    if (typeof body.active === 'boolean') data.active = body.active;
    if (typeof body.available === 'boolean') data.available = body.available;
    if (cur.userId === a.userId && data.active === false) throw new BadRequestException('You cannot deactivate your own access');
    const row = await this.prisma.safetyOfficer.update({ where: { id }, data });
    await this.audit(a.userId, 'SAFETY_PERSONNEL_CHANGED', 'SAFETY_OFFICER', id, { role: cur.role, active: cur.active, available: cur.available }, data);
    return row;
  }

  async officerHistory(a: Access, userId: string) {
    need(a, 'personnelRead');
    const rows = await this.prisma.sosAssignment.findMany({ where: { officerId: userId }, orderBy: { createdAt: 'desc' }, take: 100 });
    return rows;
  }

  // ---------- investigations ----------
  private static INV_STATUS = ['NOT_STARTED', 'UNDER_INVESTIGATION', 'AWAITING_INFORMATION', 'COMPLETED', 'CLOSED'];

  async investigations(a: Access, status?: string) {
    need(a, 'investigationRead');
    const where: any = {};
    if (status && status !== 'ALL') where.status = status;
    if (a.level === 'OFFICER') where.assigneeId = a.userId;
    const rows = await this.prisma.safetyInvestigation.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 200 });
    const nm = await this.names(rows.flatMap(r => [r.assigneeId, r.createdBy]));
    return rows.map(r => ({ ...r, assignee: r.assigneeId && nm.get(r.assigneeId) ? { id: r.assigneeId, firstName: nm.get(r.assigneeId).firstName, lastName: nm.get(r.assigneeId).lastName } : null }));
  }

  async investigation(a: Access, id: string) {
    need(a, 'investigationRead');
    const inv = await this.prisma.safetyInvestigation.findUnique({ where: { id }, include: { entries: { orderBy: { createdAt: 'asc' } } } });
    if (!inv) throw new NotFoundException('Investigation not found');
    if (a.level === 'OFFICER' && inv.assigneeId !== a.userId) throw new ForbiddenException('Not assigned to you');
    const nm = await this.names([inv.assigneeId, ...inv.entries.map(e => e.authorId)]);
    const who = (i?: string | null) => (i && nm.get(i) ? { id: i, firstName: nm.get(i).firstName, lastName: nm.get(i).lastName } : null);
    return { ...inv, assignee: who(inv.assigneeId), entries: inv.entries.map(({ fileRef, ...e }) => ({ ...e, hasFile: Boolean(fileRef), author: who(e.authorId) })) };
  }

  async openInvestigation(a: Access, body: { sosId?: string; reportId?: string; title?: string; assigneeId?: string; involved?: string }) {
    need(a, 'investigate');
    const title = (body.title ?? '').trim().slice(0, 200);
    if (!title) throw new BadRequestException('A title is required');
    if (body.sosId && !(await this.prisma.sosAlert.findUnique({ where: { id: body.sosId }, select: { id: true } }))) throw new NotFoundException('SOS incident not found');
    if (body.reportId && !(await this.prisma.tripReport.findUnique({ where: { id: body.reportId }, select: { id: true } }))) throw new NotFoundException('Report not found');
    const inv = await this.prisma.safetyInvestigation.create({ data: { title, sosId: body.sosId || null, reportId: body.reportId || null, assigneeId: body.assigneeId || null, involved: body.involved?.trim().slice(0, 2000) || null, createdBy: a.userId } });
    await this.audit(a.userId, 'INVESTIGATION_OPENED', 'INVESTIGATION', inv.id, null, { title, sosId: inv.sosId, reportId: inv.reportId });
    if (inv.assigneeId) await this.notify([inv.assigneeId], { category: 'INVESTIGATION', title: 'Investigation assigned to you', body: title, link: '/dashboard/safety?s=investigations' });
    return inv;
  }

  async updateInvestigation(a: Access, id: string, body: { status?: string; assigneeId?: string | null; involved?: string; outcome?: string }) {
    need(a, 'investigate');
    const cur = await this.prisma.safetyInvestigation.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Investigation not found');
    if (cur.status === 'CLOSED') throw new BadRequestException('A closed investigation cannot be changed');
    const data: any = {};
    if (body.status !== undefined) {
      if (!SafetyService.INV_STATUS.includes(body.status)) throw new BadRequestException('Invalid status');
      data.status = body.status;
      if (body.status === 'CLOSED') {
        const outcome = (body.outcome ?? cur.outcome ?? '').trim();
        if (!outcome) throw new BadRequestException('Record the documented outcome before closing');
        data.outcome = outcome.slice(0, 4000); data.closedAt = new Date();
      }
    }
    if (body.outcome !== undefined && body.status !== 'CLOSED') data.outcome = body.outcome.trim().slice(0, 4000);
    if (body.assigneeId !== undefined) data.assigneeId = body.assigneeId || null;
    if (body.involved !== undefined) data.involved = body.involved.trim().slice(0, 2000);
    const row = await this.prisma.$transaction(async tx => {
      const r = await tx.safetyInvestigation.update({ where: { id }, data });
      if (data.status && data.status !== cur.status) await tx.investigationEntry.create({ data: { investigationId: id, kind: 'STATUS', body: `Status changed from ${cur.status} to ${data.status}`, authorId: a.userId } });
      await tx.auditLog.create({ data: { actorId: a.userId, action: 'INVESTIGATION_CHANGED', entityType: 'INVESTIGATION', entityId: id, beforeJson: JSON.stringify({ status: cur.status, assigneeId: cur.assigneeId }), afterJson: JSON.stringify(data) } });
      return r;
    });
    if (data.assigneeId && data.assigneeId !== cur.assigneeId) await this.notify([data.assigneeId], { category: 'INVESTIGATION', title: 'Investigation assigned to you', body: cur.title, link: '/dashboard/safety?s=investigations' });
    return row;
  }

  async addEntry(a: Access, id: string, body: { kind?: string; body?: string; url?: string; file?: string; fileName?: string }) {
    need(a, 'investigationRead');
    const inv = await this.prisma.safetyInvestigation.findUnique({ where: { id } });
    if (!inv) throw new NotFoundException('Investigation not found');
    if (a.level === 'AUDITOR') throw new ForbiddenException('Auditors are read-only');
    if (a.level === 'OFFICER' && inv.assigneeId !== a.userId) throw new ForbiddenException('Not assigned to you');
    if (inv.status === 'CLOSED') throw new BadRequestException('A closed investigation cannot be changed');
    const kind = ['NOTE', 'FINDING', 'EVIDENCE'].includes(body.kind ?? '') ? body.kind! : 'NOTE';
    const text = (body.body ?? '').trim().slice(0, 4000);
    if (!text) throw new BadRequestException('Text is required');
    let url: string | null = null;
    if (body.url) { try { const u = new URL(body.url); if (!['https:', 'http:'].includes(u.protocol)) throw new Error(); url = u.toString().slice(0, 1000); } catch { throw new BadRequestException('Evidence link must be a valid http(s) URL'); } }
    let fileRef: string | null = null; let fileName: string | null = null;
    if (body.file) {
      if (typeof body.file !== 'string' || body.file.length > 8_400_000) throw new BadRequestException('File must be under 6 MB');
      if (!this.storage.privateReady) throw new BadRequestException('File storage is not configured');
      try { fileRef = await this.storage.uploadPrivateFile(body.file, 'safety-evidence', 6 * 1048576); } catch (e: any) { throw new BadRequestException(e?.message ?? 'Could not store the file'); }
      fileName = (body.fileName ?? 'evidence').replace(/[^\w.\- ]/g, '').slice(0, 100) || 'evidence';
    }
    const row = await this.prisma.investigationEntry.create({ data: { investigationId: id, kind: fileRef ? 'EVIDENCE' : kind, body: text, url, fileRef, fileName, authorId: a.userId } });
    await this.prisma.safetyInvestigation.update({ where: { id }, data: { updatedAt: new Date() } });
    await this.audit(a.userId, 'INVESTIGATION_ENTRY_ADDED', 'INVESTIGATION', id, null, { kind: row.kind, file: fileName });
    const { fileRef: _omit, ...safe } = row as any;
    return { ...safe, hasFile: Boolean(fileRef) };
  }

  // Evidence is private: only people who may read this investigation can open it, and every view is audited.
  async evidenceFile(a: Access, id: string, entryId: string) {
    need(a, 'investigationRead');
    const inv = await this.prisma.safetyInvestigation.findUnique({ where: { id }, select: { assigneeId: true } });
    if (!inv) throw new NotFoundException('Investigation not found');
    if (a.level === 'OFFICER' && inv.assigneeId !== a.userId) throw new ForbiddenException('Not assigned to you');
    const entry = await this.prisma.investigationEntry.findFirst({ where: { id: entryId, investigationId: id } });
    if (!entry?.fileRef) throw new NotFoundException('No file on this entry');
    const file = await this.storage.readPrivate(entry.fileRef);
    await this.audit(a.userId, 'INVESTIGATION_EVIDENCE_VIEWED', 'INVESTIGATION', id, null, { entryId, file: entry.fileName });
    return { ...file, fileName: entry.fileName };
  }

  // ---------- reports ----------
  async reports(a: Access, status?: string) {
    need(a, 'reportsRead');
    const where: any = status && status !== 'ALL' ? { status } : {};
    const rows = await this.prisma.tripReport.findMany({
      where, orderBy: { createdAt: 'desc' }, take: 200,
      include: { reporter: personSel, trip: { include: { customer: personSel, driver: { include: { user: personSel } } } } },
    });
    const nm = await this.names(rows.map(r => r.assignedToId));
    const hide = (u: any) => u && (can(a, 'seePhones') ? u : { ...u, phone: maskPhone(u.phone) });
    return rows.map((r: any) => ({ ...r, reporter: hide(r.reporter), trip: { ...r.trip, customer: hide(r.trip.customer), driver: r.trip.driver ? { ...r.trip.driver, user: hide(r.trip.driver.user) } : null }, assignee: r.assignedToId && nm.get(r.assignedToId) ? { id: r.assignedToId, firstName: nm.get(r.assignedToId).firstName, lastName: nm.get(r.assignedToId).lastName } : null }));
  }

  async updateReport(a: Access, id: string, body: { category?: string; severity?: string; assignedToId?: string | null; internalNotes?: string; resolve?: boolean; resolutionReason?: string }) {
    need(a, 'reportsWrite');
    const cur = await this.prisma.tripReport.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Report not found');
    const data: any = {};
    if (body.category !== undefined) data.category = body.category.trim().slice(0, 60) || null;
    if (body.severity !== undefined) { if (body.severity && !['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(body.severity)) throw new BadRequestException('Invalid severity'); data.severity = body.severity || null; }
    if (body.assignedToId !== undefined) data.assignedToId = body.assignedToId || null;
    if (body.internalNotes !== undefined) data.internalNotes = body.internalNotes.trim().slice(0, 4000) || null;
    if (body.resolve) {
      if (cur.status === 'RESOLVED') throw new BadRequestException('Already resolved');
      const reason = (body.resolutionReason ?? '').trim();
      if (!reason) throw new BadRequestException('Record the resolution reason');
      data.status = 'RESOLVED'; data.resolvedAt = new Date(); data.resolvedBy = a.userId; data.resolutionReason = reason.slice(0, 2000);
    }
    const row = await this.prisma.$transaction(async tx => {
      const r = await tx.tripReport.update({ where: { id }, data });
      await tx.auditLog.create({ data: { actorId: a.userId, action: body.resolve ? 'TRIP_REPORT_RESOLVED' : 'TRIP_REPORT_UPDATED', entityType: 'TRIP_REPORT', entityId: id, beforeJson: JSON.stringify({ status: cur.status, severity: (cur as any).severity, assignedToId: (cur as any).assignedToId }), afterJson: JSON.stringify(data) } });
      return r;
    });
    return row;
  }

  // ---------- contacts ----------
  async contacts(a: Access) { need(a, 'contactsRead'); return this.prisma.emergencyContact.findMany({ where: a.level === 'ADMIN' ? {} : { active: true }, orderBy: [{ region: 'asc' }, { name: 'asc' }] }); }

  private contactData(body: any, partial = false) {
    const d: any = {};
    const str = (k: string, max: number, req: boolean) => { if (body[k] === undefined) { if (req && !partial) throw new BadRequestException(`${k} is required`); return; } const v = String(body[k]).trim().slice(0, max); if (req && !v) throw new BadRequestException(`${k} is required`); d[k] = v || null; };
    str('name', 120, true); str('phone', 40, true); str('email', 160, false); str('availability', 120, false); str('region', 80, false);
    if (body.type !== undefined || !partial) { if (!['POLICE', 'AMBULANCE', 'FIRE', 'HOSPITAL', 'INTERNAL', 'OTHER'].includes(body.type)) throw new BadRequestException('Invalid contact type'); d.type = body.type; }
    if (d.phone && !/^[+0-9()\-\s]{3,40}$/.test(d.phone)) throw new BadRequestException('Invalid phone number');
    if (typeof body.active === 'boolean') d.active = body.active;
    if (d.region === null) delete d.region;
    return d;
  }
  async addContact(a: Access, body: any) { need(a, 'contactsWrite'); const r = await this.prisma.emergencyContact.create({ data: this.contactData(body) }); await this.audit(a.userId, 'EMERGENCY_CONTACT_ADDED', 'EMERGENCY_CONTACT', r.id, null, r); return r; }
  async updateContact(a: Access, id: string, body: any) {
    need(a, 'contactsWrite');
    const cur = await this.prisma.emergencyContact.findUnique({ where: { id } }); if (!cur) throw new NotFoundException('Not found');
    const r = await this.prisma.emergencyContact.update({ where: { id }, data: this.contactData(body, true) });
    await this.audit(a.userId, 'EMERGENCY_CONTACT_CHANGED', 'EMERGENCY_CONTACT', id, cur, r); return r;
  }

  // ---------- notifications ----------
  async notifications(userId: string) {
    const [items, unread] = await Promise.all([
      this.prisma.safetyNotification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.safetyNotification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, unread };
  }
  async markRead(userId: string, ids?: string[]) {
    await this.prisma.safetyNotification.updateMany({ where: { userId, readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
    return this.notifications(userId);
  }

  // ---------- audit ----------
  async auditLog(a: Access, q: Record<string, string | undefined>) {
    need(a, 'audit');
    const page = Math.max(1, parseInt(q.page ?? '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(q.pageSize ?? '30', 10) || 30));
    const types = ['SOS_ALERT', 'TRIP_REPORT', 'INVESTIGATION', 'SAFETY_OFFICER', 'SAFETY_CONFIG', 'EMERGENCY_CONTACT'];
    const where: any = { OR: [{ entityType: { in: types } }, { action: { startsWith: 'SOS_' } }] };
    if (q.entityType && types.includes(q.entityType)) where.AND = [{ entityType: q.entityType }];
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const nm = await this.names(rows.map(r => r.actorId));
    return { items: rows.map(r => ({ ...r, actor: r.actorId && nm.get(r.actorId) ? { firstName: nm.get(r.actorId).firstName, lastName: nm.get(r.actorId).lastName, role: nm.get(r.actorId).role } : null })), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  // ---------- analytics ----------
  private rangeOf(q: Record<string, string | undefined>) {
    const to = q.to ? new Date(q.to) : new Date();
    const days = Math.min(365, Math.max(1, parseInt(q.days ?? '30', 10) || 30));
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - days * 86400000);
    if (isNaN(from.getTime()) || isNaN(to.getTime())) throw new BadRequestException('Invalid date range');
    if (q.days === '1' && !q.from) { const k = new Date(Date.now() + 2 * 3600000); k.setUTCHours(0, 0, 0, 0); return { from: new Date(k.getTime() - 2 * 3600000), to }; }
    return { from, to };
  }

  async analytics(a: Access, q: Record<string, string | undefined>) {
    need(a, 'analytics');
    const { from, to } = this.rangeOf(q);
    const rows = await this.prisma.sosAlert.findMany({
      where: { createdAt: { gte: from, lte: to } },
      select: { id: true, customerId: true, status: true, level: true, lat: true, lng: true, createdAt: true, acknowledgedAt: true, resolvedAt: true, assignedToId: true, customer: { select: { role: true } } },
      take: 20000,
    });
    const reports = await this.prisma.tripReport.findMany({ where: { createdAt: { gte: from, lte: to } }, select: { reason: true, status: true } });
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, v) => s + v, 0) / xs.length) : null);
    const ack = rows.filter(r => r.acknowledgedAt).map(r => (r.acknowledgedAt!.getTime() - r.createdAt.getTime()) / 1000);
    const res = rows.filter(r => r.resolvedAt).map(r => (r.resolvedAt!.getTime() - r.createdAt.getTime()) / 1000);
    const byDayMap = new Map<string, number>();
    for (const r of rows) { const d = new Date(r.createdAt.getTime() + 2 * 3600000).toISOString().slice(0, 10); byDayMap.set(d, (byDayMap.get(d) ?? 0) + 1); }
    const locMap = new Map<string, number>();
    for (const r of rows) if (typeof r.lat === 'number' && typeof r.lng === 'number') { const k = `${r.lat.toFixed(2)}, ${r.lng.toFixed(2)}`; locMap.set(k, (locMap.get(k) ?? 0) + 1); }
    const perUser = new Map<string, number>();
    for (const r of rows) perUser.set(r.customerId, (perUser.get(r.customerId) ?? 0) + 1);
    const repeatIds = [...perUser.entries()].filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1]).slice(0, 10);
    const nm = await this.names([...repeatIds.map(([id]) => id), ...rows.map(r => r.assignedToId)]);
    const officerMap = new Map<string, { assigned: number; ack: number[]; resolved: number }>();
    for (const r of rows) if (r.assignedToId) {
      const o = officerMap.get(r.assignedToId) ?? { assigned: 0, ack: [], resolved: 0 };
      o.assigned++; if (r.acknowledgedAt) o.ack.push((r.acknowledgedAt.getTime() - r.createdAt.getTime()) / 1000); if (r.status === 'RESOLVED') o.resolved++;
      officerMap.set(r.assignedToId, o);
    }
    const catMap = new Map<string, number>();
    for (const r of reports) catMap.set(r.reason, (catMap.get(r.reason) ?? 0) + 1);
    const escalated = rows.filter(r => r.level > 1).length;
    return {
      from, to, total: rows.length, driverSos: rows.filter(r => r.customer?.role === 'DRIVER').length, passengerSos: rows.filter(r => r.customer?.role !== 'DRIVER').length,
      open: rows.filter(r => r.status !== 'RESOLVED').length, resolved: rows.filter(r => r.status === 'RESOLVED').length,
      avgAckSeconds: avg(ack), avgResolveSeconds: avg(res), resolveSample: res.length,
      escalated, escalationRatePct: rows.length ? Math.round((escalated / rows.length) * 100) : null,
      byDay: [...byDayMap.entries()].sort().map(([date, count]) => ({ date, count })),
      byLocation: [...locMap.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([area, count]) => ({ area, count })),
      reportCategories: [...catMap.entries()].sort((x, y) => y[1] - x[1]).map(([reason, count]) => ({ reason, count })),
      repeat: repeatIds.map(([id, count]) => ({ name: [nm.get(id)?.firstName, nm.get(id)?.lastName].filter(Boolean).join(' ') || 'Unknown', count })),
      officers: [...officerMap.entries()].map(([id, o]) => ({ officerId: id, name: [nm.get(id)?.firstName, nm.get(id)?.lastName].filter(Boolean).join(' ') || 'Unknown', assigned: o.assigned, resolved: o.resolved, avgAckSeconds: avg(o.ack) })),
    };
  }

  async exportCsv(a: Access, q: Record<string, string | undefined>) {
    need(a, 'analytics');
    const { from, to } = this.rangeOf(q);
    const rows = await this.prisma.sosAlert.findMany({ where: { createdAt: { gte: from, lte: to } }, include: { customer: personSel }, orderBy: { createdAt: 'asc' }, take: 20000 });
    const esc = (v: unknown) => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const head = ['incident_id', 'created_at_utc', 'reporter_role', 'status', 'level', 'trip_id', 'acknowledged_at_utc', 'resolved_at_utc', 'seconds_to_acknowledge'];
    const lines = rows.map(r => [r.id, r.createdAt.toISOString(), r.customer?.role, r.status, r.level, r.tripId, r.acknowledgedAt?.toISOString(), (r as any).resolvedAt?.toISOString(), r.acknowledgedAt ? Math.round((r.acknowledgedAt.getTime() - r.createdAt.getTime()) / 1000) : ''].map(esc).join(','));
    await this.audit(a.userId, 'SAFETY_EXPORT', 'SOS_ALERT', null, null, { from, to, rows: rows.length });
    return { filename: `zana-safety-${from.toISOString().slice(0, 10)}_${to.toISOString().slice(0, 10)}.csv`, csv: [head.join(','), ...lines].join('\n') };
  }
}
