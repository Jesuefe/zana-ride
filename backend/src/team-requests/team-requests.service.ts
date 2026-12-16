import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { LINK_TYPES, PRIORITIES, RESULT_TYPES, TEAMS, TEAM_LABEL, Team, dueAtFor, isOverdue, teamForAccessRole } from './team-requests.rules';

export type Who = { userId: string; admin: boolean; accessRole: string; team: Team | null; support: boolean; safety: boolean };
const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const ACTIVE = ['OPEN', 'CLAIMED', 'ANSWERED'];

@Injectable()
export class TeamRequestsService {
  constructor(private prisma: PrismaService, private gateway: ZanaGateway) {}

  // ---------- who is asking ----------
  async who(user: { sub: string; role: string; accessRole?: string }): Promise<Who> {
    const admin = user.role === 'ADMIN';
    const accessRole = admin ? 'ADMIN' : user.accessRole || 'OPERATIONS';
    const officer = await this.prisma.safetyOfficer.findUnique({ where: { userId: user.sub } });
    return { userId: user.sub, admin, accessRole, team: teamForAccessRole(accessRole), support: admin || accessRole === 'CUSTOMER_SUPPORT', safety: Boolean(officer?.active) };
  }
  private canWork(w: Who, team: string) { return w.admin || w.team === team || (team === 'SAFETY' && w.safety); }
  private teamsOf(w: Who): string[] { return w.admin ? [...TEAMS] : [w.team, w.safety ? 'SAFETY' : null].filter(Boolean) as string[]; }
  private async nameOf(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, select: { firstName: true, lastName: true } });
    return [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Staff';
  }
  private audit(actorId: string, action: string, id: string, after: unknown, before?: unknown) {
    return this.prisma.auditLog.create({ data: { actorId, action, entityType: 'SUPPORT_REQUEST', entityId: id, beforeJson: before ? JSON.stringify(before) : null, afterJson: JSON.stringify(after) } }).catch(() => undefined);
  }
  private view(r: any) { return { ...r, overdue: isOverdue(r), teamLabel: TEAM_LABEL[r.team as Team] ?? r.team }; }

  // ---------- picking what the case is about ----------
  async linkable(w: Who, chatId: string) {
    if (!w.support) throw new ForbiddenException('Only support can raise requests');
    const chat = await this.prisma.supportChat.findUnique({ where: { id: chatId }, select: { userId: true } });
    if (!chat) throw new NotFoundException('Conversation not found');
    const [orders, deliveries, trips] = await Promise.all([
      this.prisma.order.findMany({ where: { customerId: chat.userId }, orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, status: true, total: true, createdAt: true } }),
      this.prisma.delivery.findMany({ where: { customerId: chat.userId }, orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, status: true, pickupAddress: true, dropoffAddress: true, createdAt: true } }),
      this.prisma.trip.findMany({ where: { customerId: chat.userId }, orderBy: { requestedAt: 'desc' }, take: 8, select: { id: true, status: true, pickupAddress: true, destinationAddress: true, requestedAt: true } }),
    ]);
    return [
      ...orders.map(o => ({ type: 'ORDER', id: o.id, label: `Order · ${o.total.toLocaleString()} RWF`, status: o.status, at: o.createdAt })),
      ...deliveries.map(d => ({ type: 'DELIVERY', id: d.id, label: `Delivery · ${d.pickupAddress} → ${d.dropoffAddress}`, status: d.status, at: d.createdAt })),
      ...trips.map(t => ({ type: 'TRIP', id: t.id, label: `Ride · ${t.pickupAddress} → ${t.destinationAddress}`, status: t.status, at: t.requestedAt })),
    ].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  }

  // ---------- raise ----------
  async create(w: Who, chatId: string, dto: { team?: string; subject?: string; details?: string; priority?: string; linkType?: string; linkId?: string }) {
    if (!w.support) throw new ForbiddenException('Only support can raise requests');
    const team = String(dto.team ?? '');
    if (!(TEAMS as readonly string[]).includes(team)) throw new BadRequestException('INVALID_TEAM');
    const subject = clean(dto.subject, 120); const details = clean(dto.details, 2000);
    if (subject.length < 3) throw new BadRequestException('SUBJECT_REQUIRED');
    if (details.length < 5) throw new BadRequestException('DETAILS_REQUIRED');
    const priority = (PRIORITIES as readonly string[]).includes(String(dto.priority)) ? String(dto.priority) : 'NORMAL';
    let linkType: string | null = null; let linkId: string | null = null;
    if (dto.linkType || dto.linkId) {
      if (!(LINK_TYPES as readonly string[]).includes(String(dto.linkType)) || !dto.linkId) throw new BadRequestException('INVALID_LINK');
      const exists = dto.linkType === 'ORDER' ? await this.prisma.order.findUnique({ where: { id: dto.linkId }, select: { id: true } })
        : dto.linkType === 'DELIVERY' ? await this.prisma.delivery.findUnique({ where: { id: dto.linkId }, select: { id: true } })
        : await this.prisma.trip.findUnique({ where: { id: dto.linkId }, select: { id: true } });
      if (!exists) throw new BadRequestException('LINK_NOT_FOUND');
      linkType = String(dto.linkType); linkId = String(dto.linkId);
    }
    const chat = await this.prisma.supportChat.findUnique({ where: { id: chatId }, select: { id: true } });
    if (!chat) throw new NotFoundException('Conversation not found');
    const first = (await this.prisma.supportRequest.count({ where: { chatId } })) === 0;
    const author = await this.nameOf(w.userId);
    const created = await this.prisma.supportRequest.create({
      data: { chatId, team, priority, subject, details, linkType, linkId, createdById: w.userId, dueAt: dueAtFor(priority) },
    });
    // Staff see a note in the chat. The customer only ever sees that the case was escalated, once.
    await this.prisma.supportMessage.create({ data: { chatId, sender: 'note', text: `Asked ${TEAM_LABEL[team as Team]}: ${subject}`, authorId: w.userId, authorName: author } });
    if (first) await this.prisma.supportMessage.create({ data: { chatId, sender: 'system', text: 'ESCALATED', authorId: w.userId, authorName: author } });
    await this.audit(w.userId, 'TEAM_REQUEST_RAISED', created.id, { team, priority, subject, linkType, linkId, chatId });
    this.gateway.sendToAdmins('team-request:new', { id: created.id, team, priority, subject });
    return this.view(created);
  }

  // ---------- lists and counts ----------
  async list(w: Who, scope: 'team' | 'raised', status?: string) {
    const statuses = status && status !== 'ALL' ? [status] : status === 'ALL' ? undefined : ACTIVE;
    if (scope === 'team') {
      const teams = this.teamsOf(w);
      if (!teams.length) return [];
      const rows = await this.prisma.supportRequest.findMany({ where: { team: { in: teams }, ...(statuses ? { status: { in: statuses } } : {}) }, orderBy: [{ createdAt: 'desc' }], take: 200 });
      return rows.map(r => this.view(r));
    }
    if (!w.support) return [];
    const rows = await this.prisma.supportRequest.findMany({ where: { ...(statuses ? { status: { in: statuses } } : {}) }, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map(r => this.view(r));
  }

  async forChat(w: Who, chatId: string) {
    if (!w.support) throw new ForbiddenException('Only support sees a conversation\'s requests');
    const rows = await this.prisma.supportRequest.findMany({ where: { chatId }, orderBy: { createdAt: 'desc' }, take: 20 });
    return rows.map(r => this.view(r));
  }

  // What the menu badge and the beep watch: new work for a team, answers waiting for support.
  async counts(w: Who) {
    const teams = this.teamsOf(w);
    const [waiting, mine, answered] = await Promise.all([
      teams.length ? this.prisma.supportRequest.count({ where: { team: { in: teams }, status: 'OPEN' } }) : 0,
      teams.length ? this.prisma.supportRequest.count({ where: { team: { in: teams }, status: 'CLAIMED', claimedById: w.userId } }) : 0,
      w.support ? this.prisma.supportRequest.count({ where: { status: 'ANSWERED' } }) : 0,
    ]);
    return { waiting, mine, answered, badge: waiting + mine + answered };
  }

  // ---------- one request ----------
  async detail(w: Who, id: string) {
    const r = await this.prisma.supportRequest.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: 'asc' } } } });
    if (!r) throw new NotFoundException('Request not found');
    const works = this.canWork(w, r.team);
    if (!works && !w.support) throw new ForbiddenException('This request is for another team');
    const chat = await this.prisma.supportChat.findUnique({ where: { id: r.chatId }, select: { id: true, topic: true, category: true, contactName: true, status: true, userId: true } });
    const names = new Map<string, string>();
    for (const uid of new Set([r.createdById, r.claimedById, r.answeredById, ...r.messages.map(m => m.authorId)].filter(Boolean) as string[])) names.set(uid, await this.nameOf(uid));
    return {
      ...this.view(r),
      createdByName: names.get(r.createdById), claimedByName: r.claimedById ? names.get(r.claimedById) : null, answeredByName: r.answeredById ? names.get(r.answeredById) : null,
      messages: r.messages.map(m => ({ ...m, authorName: names.get(m.authorId) })),
      chat, canWork: works, canRaise: w.support,
      // The receiving team sees the whole case. Support only gets the label and status of what it linked.
      context: works ? await this.context(r.linkType, r.linkId, chat?.userId) : null,
    };
  }

  private async context(linkType: string | null, linkId: string | null, customerId?: string) {
    const person = { select: { id: true, firstName: true, lastName: true, phone: true, email: true } };
    let link: any = null;
    if (linkType === 'ORDER' && linkId) link = await this.prisma.order.findUnique({ where: { id: linkId }, include: { customer: person, merchant: { select: { id: true, businessName: true } }, items: { include: { product: { select: { name: true } } } } } } as any);
    else if (linkType === 'DELIVERY' && linkId) link = await this.prisma.delivery.findUnique({ where: { id: linkId }, include: { customer: person, merchant: { select: { id: true, businessName: true } }, driver: { include: { user: person } } } } as any);
    else if (linkType === 'TRIP' && linkId) link = await this.prisma.trip.findUnique({ where: { id: linkId }, include: { customer: person, driver: { include: { user: person } } } } as any);
    const customer = link?.customer ?? (customerId ? await this.prisma.user.findUnique({ where: { id: customerId }, ...person }) : null);
    return { linkType, link, customer };
  }

  // ---------- working a request ----------
  async claim(w: Who, id: string) {
    const r = await this.prisma.supportRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Request not found');
    if (!this.canWork(w, r.team)) throw new ForbiddenException('This request is for another team');
    const res = await this.prisma.supportRequest.updateMany({ where: { id, status: 'OPEN' }, data: { status: 'CLAIMED', claimedById: w.userId, claimedAt: new Date() } });
    if (res.count !== 1) throw new BadRequestException('ALREADY_TAKEN');
    await this.audit(w.userId, 'TEAM_REQUEST_CLAIMED', id, { claimedById: w.userId });
    this.gateway.sendToUser(r.createdById, 'team-request:update', { id, status: 'CLAIMED' });
    return this.detail(w, id);
  }

  async post(w: Who, id: string, body: unknown, side?: string) {
    const text = clean(body, 2000);
    if (!text) throw new BadRequestException('MESSAGE_REQUIRED');
    const r = await this.prisma.supportRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Request not found');
    if (r.status === 'CLOSED') throw new BadRequestException('REQUEST_CLOSED');
    const works = this.canWork(w, r.team);
    if (!works && !w.support) throw new ForbiddenException('This request is for another team');
    // An admin can speak for either side; everyone else speaks for the side they belong to.
    const as = w.admin && side === 'SUPPORT' ? 'SUPPORT' : works && !(w.support && !w.admin) ? 'TEAM' : 'SUPPORT';
    await this.prisma.supportRequestMessage.create({ data: { requestId: id, authorId: w.userId, side: as, body: text } });
    // Support asking again reopens an answered request so it returns to the team's list.
    if (as === 'SUPPORT' && r.status === 'ANSWERED') await this.prisma.supportRequest.update({ where: { id }, data: { status: 'CLAIMED', answeredAt: null, resultType: null, resultNote: null } });
    if (as === 'SUPPORT') this.gateway.sendToAdmins('team-request:message', { id, team: r.team, side: as });
    else this.gateway.sendToUser(r.createdById, 'team-request:message', { id, side: as });
    return this.detail(w, id);
  }

  async answer(w: Who, id: string, dto: { resultType?: string; note?: string }) {
    const r = await this.prisma.supportRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Request not found');
    if (!this.canWork(w, r.team)) throw new ForbiddenException('This request is for another team');
    if (!['OPEN', 'CLAIMED'].includes(r.status)) throw new BadRequestException('NOT_ANSWERABLE');
    const resultType = String(dto.resultType ?? '');
    if (!(RESULT_TYPES as readonly string[]).includes(resultType)) throw new BadRequestException('INVALID_RESULT');
    const note = clean(dto.note, 2000);
    if (note.length < 5) throw new BadRequestException('NOTE_REQUIRED');
    const res = await this.prisma.supportRequest.updateMany({ where: { id, status: { in: ['OPEN', 'CLAIMED'] } }, data: { status: 'ANSWERED', resultType, resultNote: note, answeredById: w.userId, answeredAt: new Date(), claimedById: r.claimedById ?? w.userId, claimedAt: r.claimedAt ?? new Date() } });
    if (res.count !== 1) throw new BadRequestException('CHANGED_MEANWHILE');
    const author = await this.nameOf(w.userId);
    await this.prisma.supportMessage.create({ data: { chatId: r.chatId, sender: 'note', text: `${TEAM_LABEL[r.team as Team]} answered (${resultType.replaceAll('_', ' ').toLowerCase()}): ${note}`, authorId: w.userId, authorName: author } });
    await this.audit(w.userId, 'TEAM_REQUEST_ANSWERED', id, { resultType, note }, { status: r.status });
    this.gateway.sendToUser(r.createdById, 'team-request:answered', { id, subject: r.subject, chatId: r.chatId });
    this.gateway.sendToAdmins('team-request:answered', { id, chatId: r.chatId });
    return this.detail(w, id);
  }

  async close(w: Who, id: string) {
    if (!w.support) throw new ForbiddenException('Only support closes a request');
    const r = await this.prisma.supportRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Request not found');
    const res = await this.prisma.supportRequest.updateMany({ where: { id, status: 'ANSWERED' }, data: { status: 'CLOSED', closedAt: new Date(), closedById: w.userId } });
    if (res.count !== 1) throw new BadRequestException('NOT_ANSWERED_YET');
    await this.audit(w.userId, 'TEAM_REQUEST_CLOSED', id, { closedById: w.userId });
    return this.detail(w, id);
  }

  // ---------- late requests ----------
  @Interval(60000)
  async sweep() {
    const late = await this.prisma.supportRequest.findMany({ where: { status: { in: ['OPEN', 'CLAIMED'] }, dueAt: { lt: new Date() }, overdueNotifiedAt: null }, take: 50 });
    for (const r of late) {
      const res = await this.prisma.supportRequest.updateMany({ where: { id: r.id, overdueNotifiedAt: null }, data: { overdueNotifiedAt: new Date() } });
      if (res.count !== 1) continue;
      await this.audit('system', 'TEAM_REQUEST_OVERDUE', r.id, { team: r.team, dueAt: r.dueAt });
      this.gateway.sendToAdmins('team-request:overdue', { id: r.id, team: r.team, subject: r.subject });
      this.gateway.sendToUser(r.createdById, 'team-request:overdue', { id: r.id, subject: r.subject });
    }
  }
}
