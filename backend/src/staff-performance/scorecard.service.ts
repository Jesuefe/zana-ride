import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_GATES, Extra, FINANCE_ACTIONS, FINANCE_VOIDS, FOURTEEN_DAYS_MS, Gates, emptyExtra, mergeGates, meanOf, pct, repeatedFixes } from './scorecard.rules';
import { rangeOf } from './performance.rules';

type U = { sub: string; role: string };
const parse = (s?: string | null): any => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };

@Injectable()
export class ScorecardService {
  constructor(private prisma: PrismaService) {}

  private admin(u: U) { if (u.role !== 'ADMIN') throw new ForbiddenException('Only an admin can do this'); }

  async gates(): Promise<Gates> {
    const row = await this.prisma.supportConfig.findUnique({ where: { key: 'gates' } });
    try { return mergeGates(row ? JSON.parse(row.value) : null); } catch { return DEFAULT_GATES; }
  }
  async getGates(u: U) { this.admin(u); return this.gates(); }
  async setGates(u: U, body: unknown) {
    this.admin(u);
    const next = mergeGates(body);
    await this.prisma.supportConfig.upsert({ where: { key: 'gates' }, create: { key: 'gates', value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
    await this.prisma.auditLog.create({ data: { actorId: u.sub, action: 'STAFF_QUALITY_GATES_CHANGED', entityType: 'SUPPORT_CONFIG', entityId: 'gates', afterJson: JSON.stringify(next) } }).catch(() => undefined);
    return next;
  }

  // ---------- the extra numbers, per person, for one date range ----------
  async extras(from: Date, to: Date): Promise<Map<string, Extra>> {
    const m = new Map<string, Extra>();
    const get = (id: string) => m.get(id) ?? m.set(id, emptyExtra()).get(id)!;
    const now = new Date();

    // Support: first-contact resolution and QA.
    const chats = await this.prisma.supportChat.findMany({ where: { resolvedById: { not: null }, resolvedAt: { gte: from, lt: to } }, select: { id: true, resolvedById: true, reopenCount: true, escalationLevel: true } });
    const asked = chats.length ? await this.prisma.supportRequest.findMany({ where: { chatId: { in: chats.map(c => c.id) } }, select: { chatId: true } }) : [];
    const askedSet = new Set(asked.map(a => a.chatId));
    const fcr = new Map<string, { n: number; ok: number }>();
    for (const c of chats) { const s = fcr.get(c.resolvedById!) ?? fcr.set(c.resolvedById!, { n: 0, ok: 0 }).get(c.resolvedById!)!; s.n++; if (c.reopenCount === 0 && c.escalationLevel === 0 && !askedSet.has(c.id)) s.ok++; }
    for (const [id, s] of fcr) { const x = get(id); x.fcrN = s.n; x.fcrPct = pct(s.ok, s.n); }
    const qa = await this.prisma.staffQaReview.findMany({ where: { createdAt: { gte: from, lt: to } }, select: { agentId: true, score: true } });
    const qaBy = new Map<string, number[]>();
    for (const r of qa) (qaBy.get(r.agentId) ?? qaBy.set(r.agentId, []).get(r.agentId)!).push(r.score);
    for (const [id, xs] of qaBy) { const x = get(id); x.qaN = xs.length; x.qaPct = Math.round((xs.reduce((a, b) => a + b, 0) / xs.length / 5) * 100); }

    // Requests between teams: answered before the due time, and how long answers take.
    const reqs = await this.prisma.supportRequest.findMany({ where: { answeredAt: { gte: from, lt: to }, answeredById: { not: null } }, select: { answeredById: true, answeredAt: true, dueAt: true, createdAt: true } });
    const rq = new Map<string, { ok: number; secs: number[] }>();
    for (const r of reqs) { const s = rq.get(r.answeredById!) ?? rq.set(r.answeredById!, { ok: 0, secs: [] }).get(r.answeredById!)!; if (r.answeredAt! <= r.dueAt) s.ok++; s.secs.push((+r.answeredAt! - +r.createdAt) / 1000); }
    for (const [id, s] of rq) { const x = get(id); x.reqAnswered = s.secs.length; x.reqOnTimePct = pct(s.ok, s.secs.length); x.reqAvgResolveSec = meanOf(s.secs); }

    // Everything else comes from the audit log.
    const logs = await this.prisma.auditLog.findMany({
      where: { createdAt: { gte: from, lt: to }, actorId: { not: null }, OR: [
        { action: { startsWith: 'OPS_' } }, { action: { in: ['DRIVER_APPROVAL_STATUS_CHANGED', 'MERCHANT_APPROVED', 'MERCHANT_REJECTED', 'MERCHANT_SUSPENDED', 'SOS_ACKNOWLEDGED', 'SOS_RESOLVED', ...FINANCE_ACTIONS, ...FINANCE_VOIDS] } },
      ] },
      orderBy: { createdAt: 'asc' }, take: 20000,
      select: { actorId: true, action: true, entityId: true, beforeJson: true, afterJson: true, createdAt: true },
    });

    // Operations fixes, and how many had to be fixed again within a day.
    const rep = repeatedFixes(logs.filter(l => l.action.startsWith('OPS_')));
    for (const [id, s] of rep) { const x = get(id); x.opsFixes = s.fixes; x.opsRepeatPct = pct(s.repeated, s.fixes); }

    // Finance.
    const fin = new Map<string, { a: number; v: number }>();
    for (const l of logs) {
      const isA = FINANCE_ACTIONS.includes(l.action), isV = FINANCE_VOIDS.includes(l.action);
      if (!isA && !isV) continue;
      const s = fin.get(l.actorId!) ?? fin.set(l.actorId!, { a: 0, v: 0 }).get(l.actorId!)!;
      if (isV) s.v++; else s.a++;
    }
    for (const [id, s] of fin) { const x = get(id); x.finActions = s.a; x.finVoidPct = pct(s.v, s.a + s.v); }

    // Driver and merchant decisions.
    await this.decisions(logs, get, now);

    // Safety: time to first action on an SOS.
    const acks = logs.filter(l => l.action === 'SOS_ACKNOWLEDGED' && l.entityId);
    if (acks.length) {
      const alerts = await this.prisma.sosAlert.findMany({ where: { id: { in: acks.map(a => a.entityId!) } }, select: { id: true, createdAt: true } });
      const at = new Map(alerts.map(a => [a.id, a.createdAt]));
      const secs = new Map<string, number[]>();
      for (const a of acks) { const t = at.get(a.entityId!); if (t) (secs.get(a.actorId!) ?? secs.set(a.actorId!, []).get(a.actorId!)!).push(Math.max(0, (+a.createdAt - +t) / 1000)); }
      for (const [id, xs] of secs) { const x = get(id); x.safeAcked = xs.length; x.safeAvgAckSec = meanOf(xs); }
    }
    for (const l of logs) if (l.action === 'SOS_RESOLVED') get(l.actorId!).safeResolved++;
    return m;
  }

  private async decisions(logs: { actorId: string | null; action: string; entityId: string | null; beforeJson: string | null; afterJson: string | null; createdAt: Date }[], get: (id: string) => Extra, now: Date) {
    // Drivers
    const drv = logs.filter(l => l.action === 'DRIVER_APPROVAL_STATUS_CHANGED' && l.entityId).map(l => ({ ...l, before: parse(l.beforeJson).approvalStatus, after: parse(l.afterJson).approvalStatus }));
    const dec = drv.filter(l => l.before === 'PENDING' && (l.after === 'APPROVED' || l.after === 'REJECTED'));
    if (dec.length) {
      const ids = [...new Set(dec.map(l => l.entityId!))];
      const [drivers, later, trips] = await Promise.all([
        this.prisma.driver.findMany({ where: { id: { in: ids } }, select: { id: true, createdAt: true } }),
        this.prisma.auditLog.findMany({ where: { action: 'DRIVER_APPROVAL_STATUS_CHANGED', entityId: { in: ids } }, select: { entityId: true, afterJson: true, createdAt: true } }),
        this.prisma.trip.findMany({ where: { driverId: { in: ids } }, select: { driverId: true, requestedAt: true } }),
      ]);
      const created = new Map(drivers.map(d => [d.id, d.createdAt]));
      const per = new Map<string, { n: number; app: number; turn: number[]; rev: number; actN: number; act: number }>();
      for (const l of dec) {
        const s = per.get(l.actorId!) ?? per.set(l.actorId!, { n: 0, app: 0, turn: [], rev: 0, actN: 0, act: 0 }).get(l.actorId!)!;
        s.n++;
        const c = created.get(l.entityId!); if (c) s.turn.push(Math.max(0, (+l.createdAt - +c) / 1000));
        if (l.after === 'APPROVED') {
          s.app++;
          if (later.some(o => o.entityId === l.entityId && +o.createdAt > +l.createdAt && ['SUSPENDED', 'REJECTED'].includes(parse(o.afterJson).approvalStatus))) s.rev++;
          if (+now - +l.createdAt >= FOURTEEN_DAYS_MS) { s.actN++; if (trips.some(t => t.driverId === l.entityId && +t.requestedAt >= +l.createdAt && +t.requestedAt <= +l.createdAt + FOURTEEN_DAYS_MS)) s.act++; }
        }
      }
      for (const [id, s] of per) { const x = get(id); x.drvDecisions = s.n; x.drvApproved = s.app; x.drvAvgTurnSec = meanOf(s.turn); x.drvReversalPct = pct(s.rev, s.app); x.drvActivationN = s.actN; x.drvActivationPct = pct(s.act, s.actN); }
    }
    // Merchants
    const mer = logs.filter(l => ['MERCHANT_APPROVED', 'MERCHANT_REJECTED'].includes(l.action) && l.entityId);
    if (mer.length) {
      const ids = [...new Set(mer.map(l => l.entityId!))];
      const [merchants, later, orders] = await Promise.all([
        this.prisma.merchant.findMany({ where: { id: { in: ids } }, select: { id: true, createdAt: true } }),
        this.prisma.auditLog.findMany({ where: { action: 'MERCHANT_SUSPENDED', entityId: { in: ids } }, select: { entityId: true, createdAt: true } }),
        this.prisma.order.findMany({ where: { merchantId: { in: ids } }, select: { merchantId: true, createdAt: true } }),
      ]);
      const created = new Map(merchants.map(d => [d.id, d.createdAt]));
      const per = new Map<string, { n: number; app: number; turn: number[]; rev: number; actN: number; act: number }>();
      for (const l of mer) {
        const s = per.get(l.actorId!) ?? per.set(l.actorId!, { n: 0, app: 0, turn: [], rev: 0, actN: 0, act: 0 }).get(l.actorId!)!;
        s.n++;
        const c = created.get(l.entityId!); if (c) s.turn.push(Math.max(0, (+l.createdAt - +c) / 1000));
        if (l.action === 'MERCHANT_APPROVED') {
          s.app++;
          if (later.some(o => o.entityId === l.entityId && +o.createdAt > +l.createdAt)) s.rev++;
          if (+now - +l.createdAt >= FOURTEEN_DAYS_MS) { s.actN++; if (orders.some(o => o.merchantId === l.entityId && +o.createdAt >= +l.createdAt && +o.createdAt <= +l.createdAt + FOURTEEN_DAYS_MS)) s.act++; }
        }
      }
      for (const [id, s] of per) { const x = get(id); x.merDecisions = s.n; x.merApproved = s.app; x.merAvgTurnSec = meanOf(s.turn); x.merReversalPct = pct(s.rev, s.app); x.merActivationN = s.actN; x.merActivationPct = pct(s.act, s.actN); }
    }
  }

  // ---------- QA reviews (an admin picks a sample and scores it) ----------
  async qaSample(u: U, agentId: string, date?: string) {
    this.admin(u);
    if (!agentId) throw new BadRequestException('agentId is required');
    const r = rangeOf('week', date);
    const chats = await this.prisma.supportChat.findMany({ where: { resolvedById: agentId, resolvedAt: { gte: r.from, lt: r.to } }, select: { id: true } });
    const done = await this.prisma.staffQaReview.findMany({ where: { chatId: { in: chats.map(c => c.id) } }, select: { chatId: true } });
    const doneSet = new Set(done.map(d => d.chatId));
    const pool = chats.filter(c => !doneSet.has(c.id)).map(c => c.id);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const ids = pool.slice(0, Math.max(0, 5 - doneSet.size));
    const picked = ids.length ? await this.prisma.supportChat.findMany({ where: { id: { in: ids } }, select: { id: true, topic: true, category: true, createdAt: true, resolvedAt: true, csatScore: true, messages: { orderBy: { createdAt: 'asc' }, take: 40, select: { sender: true, text: true, createdAt: true } } } }) : [];
    return { week: r.label, reviewed: doneSet.size, target: 5, chats: picked };
  }
  async qaReview(u: U, body: { chatId?: string; score?: number; notes?: string }) {
    this.admin(u);
    const score = Math.round(Number(body?.score));
    if (!body?.chatId || !(score >= 1 && score <= 5)) throw new BadRequestException('A chat and a score from 1 to 5 are needed');
    const chat = await this.prisma.supportChat.findUnique({ where: { id: body.chatId }, select: { resolvedById: true } });
    if (!chat?.resolvedById) throw new NotFoundException('That chat has no resolver to review');
    if (await this.prisma.staffQaReview.findUnique({ where: { chatId: body.chatId } })) throw new BadRequestException('That chat was already reviewed');
    return this.prisma.staffQaReview.create({ data: { chatId: body.chatId, agentId: chat.resolvedById, reviewerId: u.sub, score, notes: String(body.notes ?? '').slice(0, 1000) || null } });
  }
  async qaList(u: U, agentId: string, period: string, date?: string) {
    this.admin(u);
    const r = rangeOf(period, date);
    return this.prisma.staffQaReview.findMany({ where: { agentId, createdAt: { gte: r.from, lt: r.to } }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  // ---------- disputes: a staff member asks for a low rating to be set aside ----------
  async myDisputes(u: U) {
    const since = new Date(Date.now() - 30 * 86400_000);
    const low = await this.prisma.supportChat.findMany({ where: { OR: [{ resolvedById: u.sub }, { resolvedById: null, assignedStaffId: u.sub }], csatScore: { lte: 3, not: null }, csatAt: { gte: since } }, orderBy: { csatAt: 'desc' }, take: 30, select: { id: true, topic: true, category: true, csatScore: true, csatComment: true, csatAt: true } });
    const ds = await this.prisma.staffScoreDispute.findMany({ where: { chatId: { in: low.map(c => c.id) } } });
    const by = new Map(ds.map(d => [d.chatId, d]));
    return low.map(c => ({ ...c, dispute: by.get(c.id) ? { status: by.get(c.id)!.status, note: by.get(c.id)!.decisionNote } : null }));
  }
  async raiseDispute(u: U, body: { chatId?: string; reason?: string }) {
    const reason = String(body?.reason ?? '').trim();
    if (!body?.chatId || reason.length < 10) throw new BadRequestException('Say what was unfair in at least 10 characters');
    const chat = await this.prisma.supportChat.findUnique({ where: { id: body.chatId }, select: { resolvedById: true, assignedStaffId: true, csatScore: true, csatAt: true } });
    const owner = chat?.resolvedById ?? chat?.assignedStaffId;
    if (!chat || owner !== u.sub) throw new ForbiddenException('You can only dispute ratings on your own chats');
    if (chat.csatScore == null || chat.csatScore > 3) throw new BadRequestException('Only ratings of 3 or lower can be disputed');
    if (chat.csatAt && Date.now() - +chat.csatAt > 30 * 86400_000) throw new BadRequestException('That rating is more than 30 days old');
    if (await this.prisma.staffScoreDispute.findUnique({ where: { chatId: body.chatId } })) throw new BadRequestException('You already disputed this rating');
    return this.prisma.staffScoreDispute.create({ data: { chatId: body.chatId, staffId: u.sub, reason: reason.slice(0, 1000) } });
  }
  async listDisputes(u: U, status?: string) {
    this.admin(u);
    const ds = await this.prisma.staffScoreDispute.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 100 });
    const chats = await this.prisma.supportChat.findMany({ where: { id: { in: ds.map(d => d.chatId) } }, select: { id: true, topic: true, csatScore: true, csatComment: true } });
    const staff = await this.prisma.user.findMany({ where: { id: { in: ds.map(d => d.staffId) } }, select: { id: true, firstName: true, lastName: true } });
    const c = new Map(chats.map(x => [x.id, x])), s = new Map(staff.map(x => [x.id, [x.firstName, x.lastName].filter(Boolean).join(' ')]));
    return ds.map(d => ({ ...d, staffName: s.get(d.staffId) ?? 'Staff', chat: c.get(d.chatId) ?? null }));
  }
  async decideDispute(u: U, id: string, body: { decision?: string; note?: string }) {
    this.admin(u);
    const decision = body?.decision === 'UPHELD' ? 'UPHELD' : body?.decision === 'REJECTED' ? 'REJECTED' : null;
    if (!decision) throw new BadRequestException('Decision must be UPHELD or REJECTED');
    const d = await this.prisma.staffScoreDispute.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Dispute not found');
    if (d.status !== 'PENDING') throw new BadRequestException('Already decided');
    const out = await this.prisma.staffScoreDispute.update({ where: { id }, data: { status: decision, decidedById: u.sub, decidedAt: new Date(), decisionNote: String(body?.note ?? '').slice(0, 500) || null } });
    await this.prisma.auditLog.create({ data: { actorId: u.sub, action: 'STAFF_RATING_DISPUTE_DECIDED', entityType: 'STAFF_DISPUTE', entityId: id, afterJson: JSON.stringify({ decision, chatId: d.chatId, staffId: d.staffId }) } }).catch(() => undefined);
    return out;
  }
  // Chats whose rating an admin set aside.
  async setAsideChats(): Promise<Set<string>> {
    const ds = await this.prisma.staffScoreDispute.findMany({ where: { status: 'UPHELD' }, select: { chatId: true } });
    return new Set(ds.map(d => d.chatId));
  }
}
