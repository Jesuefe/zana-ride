import { BadRequestException, ForbiddenException, Injectable, Logger, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_SLA } from '../support-crm/support-sla';
import { ScorecardService } from './scorecard.service';
import { StaffPresenceService } from '../staff-presence/staff-presence.service';
import type { Place } from '../staff-presence/presence.util';
import { balancedScore, emptyExtra, evaluateGates, kpisFor } from './scorecard.rules';
import { CSR_MIN_RATINGS, CSR_MIN_RESOLVED, DEFAULT_POINTS, PointRules, Row, SESSION_GAP_SEC, kigaliDay, mergePoints, pickCsr, previousWeekStart, ratingPoints, rangeOf } from './performance.rules';

type U = { sub: string; role: string };
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

@Injectable()
export class StaffPerformanceService {
  private log = new Logger('StaffPerformance');
  constructor(private prisma: PrismaService, private sc: ScorecardService, @Optional() private presence?: StaffPresenceService) {}

  private admin(u: U) { if (u.role !== 'ADMIN') throw new ForbiddenException('Only an admin can see staff performance'); }
  private async rules(): Promise<PointRules> {
    const row = await this.prisma.supportConfig.findUnique({ where: { key: 'points' } });
    try { return mergePoints(row ? JSON.parse(row.value) : null); } catch { return DEFAULT_POINTS; }
  }
  private async sla() {
    const row = await this.prisma.supportConfig.findUnique({ where: { key: 'sla' } });
    try { const j = row ? JSON.parse(row.value) : {}; return { frtMinutes: { ...DEFAULT_SLA.frtMinutes, ...j.frtMinutes }, resolveHours: { ...DEFAULT_SLA.resolveHours, ...j.resolveHours } }; } catch { return DEFAULT_SLA; }
  }
  async getRules(u: U) { this.admin(u); return this.rules(); }
  async setRules(u: U, body: unknown) {
    this.admin(u);
    const next = mergePoints(body);
    await this.prisma.supportConfig.upsert({ where: { key: 'points' }, create: { key: 'points', value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
    await this.prisma.auditLog.create({ data: { actorId: u.sub, action: 'STAFF_POINT_RULES_CHANGED', entityType: 'SUPPORT_CONFIG', entityId: 'points', afterJson: JSON.stringify(next) } }).catch(() => undefined);
    return next;
  }

  // ---------- the numbers ----------
  async rows(from: Date, to: Date): Promise<(Row & Record<string, any>)[]> {
    const [rules, sla, gates, extras, aside] = await Promise.all([this.rules(), this.sla(), this.sc.gates(), this.sc.extras(from, to), this.sc.setAsideChats()]);
    const sel = { id: true, priority: true, createdAt: true, firstResponseAt: true, firstResponseById: true, resolvedAt: true, resolvedById: true, assignedStaffId: true, reopenCount: true, csatScore: true, csatAt: true } as const;
    const [resolvedChats, firstChats, ratedChats, requests, fixes, activity, sessions] = await Promise.all([
      this.prisma.supportChat.findMany({ where: { resolvedById: { not: null }, resolvedAt: { gte: from, lt: to } }, select: sel }),
      this.prisma.supportChat.findMany({ where: { firstResponseById: { not: null }, firstResponseAt: { gte: from, lt: to } }, select: sel }),
      this.prisma.supportChat.findMany({ where: { csatScore: { not: null }, csatAt: { gte: from, lt: to } }, select: sel }),
      this.prisma.supportRequest.findMany({ where: { OR: [{ answeredAt: { gte: from, lt: to } }, { claimedAt: { gte: from, lt: to } }] }, select: { createdAt: true, claimedById: true, claimedAt: true, answeredById: true, answeredAt: true } }),
      this.prisma.auditLog.groupBy({ by: ['actorId'], where: { action: { startsWith: 'OPS_' }, createdAt: { gte: from, lt: to } }, _count: { _all: true } }),
      this.prisma.staffActivityDay.findMany({ where: { day: { gte: kigaliDay(from), lte: kigaliDay(new Date(to.getTime() - 1)) } } }),
      this.prisma.staffSession.groupBy({ by: ['userId'], where: { startedAt: { gte: from, lt: to } }, _count: { _all: true } }),
    ]);
    const m = new Map<string, any>();
    const get = (id: string) => { if (!m.has(id)) m.set(id, { userId: id, resolved: 0, resolveSecs: [] as number[], resolveOk: 0, firstReplies: 0, firstSecs: [] as number[], firstOk: 0, ratings: 0, ratingSum: 0, reopened: 0, points: 0, requestsAnswered: 0, claimSecs: [] as number[], fixes: 0, activeSeconds: 0, daysActive: 0, sessions: 0, firstSeenAt: null as Date | null, lastSeenAt: null as Date | null }); return m.get(id); };
    for (const c of resolvedChats) {
      const s = get(c.resolvedById!); s.resolved++; s.points += rules.resolved;
      const secs = (+c.resolvedAt! - +c.createdAt) / 1000; s.resolveSecs.push(secs);
      if (secs <= (sla.resolveHours[c.priority] ?? sla.resolveHours.NORMAL) * 3600) { s.resolveOk++; s.points += rules.resolveOnTime; }
      if (c.reopenCount > 0) { s.reopened++; s.points += rules.reopened; }
    }
    for (const c of firstChats) {
      const s = get(c.firstResponseById!); s.firstReplies++;
      const secs = (+c.firstResponseAt! - +c.createdAt) / 1000; s.firstSecs.push(secs);
      if (secs <= (sla.frtMinutes[c.priority] ?? sla.frtMinutes.NORMAL) * 60) { s.firstOk++; s.points += rules.firstReplyOnTime; }
    }
    for (const c of ratedChats) {
      const owner = c.resolvedById ?? c.assignedStaffId; if (!owner || aside.has(c.id)) continue;
      const s = get(owner); s.ratings++; s.ratingSum += c.csatScore!; s.points += ratingPoints(rules, c.csatScore!);
    }
    for (const r of requests) {
      if (r.answeredById && r.answeredAt && r.answeredAt >= from && r.answeredAt < to) get(r.answeredById).requestsAnswered++;
      if (r.claimedById && r.claimedAt && r.claimedAt >= from && r.claimedAt < to) get(r.claimedById).claimSecs.push((+r.claimedAt - +r.createdAt) / 1000);
    }
    for (const f of fixes) if (f.actorId) get(f.actorId).fixes += f._count._all;
    for (const a of activity) {
      const s = get(a.userId); s.activeSeconds += a.activeSeconds; s.daysActive++;
      if (!s.firstSeenAt || a.firstSeenAt < s.firstSeenAt) s.firstSeenAt = a.firstSeenAt;
      if (!s.lastSeenAt || a.lastSeenAt > s.lastSeenAt) s.lastSeenAt = a.lastSeenAt;
    }
    for (const s of sessions) get(s.userId).sessions = s._count._all;
    // Everyone on staff shows up, even with no activity yet.
    const staff = await this.prisma.user.findMany({ where: { OR: [{ id: { in: [...m.keys()] } }, { role: 'STAFF' }] }, select: { id: true, firstName: true, lastName: true, role: true, staffMember: { select: { accessRole: true, role: true, active: true } } } });
    for (const u of staff) get(u.id);
    const byId = new Map(staff.map(u => [u.id, u]));
    const built = [...m.values()].map(s => {
      const u = byId.get(s.userId);
      const row = {
        userId: s.userId, name: u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || 'Staff' : 'Former staff', accessRole: u?.role === 'ADMIN' ? 'ADMIN' : u?.staffMember?.accessRole ?? null, jobTitle: u?.staffMember?.role ?? null, active: u?.staffMember?.active ?? true,
        resolved: s.resolved, avgResolveSeconds: avg(s.resolveSecs), resolveOnTimePct: s.resolved ? Math.round((s.resolveOk / s.resolved) * 100) : null,
        firstReplies: s.firstReplies, avgFirstReplySeconds: avg(s.firstSecs), firstReplyOnTimePct: s.firstReplies ? Math.round((s.firstOk / s.firstReplies) * 100) : null,
        ratings: s.ratings, avgRating: s.ratings ? Math.round((s.ratingSum / s.ratings) * 10) / 10 : null, reopened: s.reopened, points: s.points,
        requestsAnswered: s.requestsAnswered, avgClaimSeconds: avg(s.claimSecs), fixes: s.fixes,
        activeSeconds: s.activeSeconds, daysActive: s.daysActive, sessions: s.sessions, firstSeenAt: s.firstSeenAt, lastSeenAt: s.lastSeenAt,
      };
      const x = extras.get(s.userId) ?? emptyExtra();
      return { ...row, kpis: kpisFor(row.accessRole, x, row), gate: evaluateGates(gates, row, x), score: balancedScore(row, x), typeRank: null as number | null, typeSize: 0 };
    }).sort((a, b) => b.points - a.points || b.resolved - a.resolved);
    // Rank inside the same staff type only: nobody is compared with a different job.
    const groups = new Map<string, typeof built>();
    for (const r of built) { const k = r.accessRole ?? 'NONE'; (groups.get(k) ?? groups.set(k, []).get(k)!).push(r); }
    for (const g of groups.values()) {
      const ranked = g.filter(r => r.score != null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.points - a.points);
      ranked.forEach((r, i) => { r.typeRank = i + 1; r.typeSize = ranked.length; });
    }
    return built;
  }

  async overview(u: U, period: string, date?: string) {
    this.admin(u);
    const r = rangeOf(period, date);
    const [rows, rules, gates, history] = await Promise.all([this.rows(r.from, r.to), this.rules(), this.sc.gates(), this.prisma.csrWeek.findMany({ where: { userId: { not: 'none' } }, orderBy: { weekStart: 'desc' }, take: 12 })]);
    const leader = pickCsr(period === 'week' ? rows : await this.rows(rangeOf('week', date).from, rangeOf('week', date).to));
    return { range: { label: r.label, start: r.start, from: r.from, to: r.to }, rows, rules, gates, history, thisWeekLeader: leader ? { ...(rows.find(x => x.userId === leader.userId) ?? leader) } : null, csrNeeds: { resolved: CSR_MIN_RESOLVED, ratings: CSR_MIN_RATINGS } };
  }

  // A staff member's own figures, plus where they stand this week.
  async mine(u: U, period: string, date?: string) {
    const r = rangeOf(period, date);
    const rows = await this.rows(r.from, r.to);
    const me = rows.find(x => x.userId === u.sub) ?? null;
    const w = rangeOf('week', date); const weekRows = period === 'week' ? rows : await this.rows(w.from, w.to);
    const lastWinner = await this.prisma.csrWeek.findFirst({ where: { userId: { not: 'none' } }, orderBy: { weekStart: 'desc' } });
    const rank = weekRows.filter(x => x.points > 0 || x.resolved > 0).findIndex(x => x.userId === u.sub);
    return { range: { label: r.label, start: r.start }, me, weekRank: rank >= 0 ? rank + 1 : null, lastWinner: lastWinner ? { name: lastWinner.name, weekStart: lastWinner.weekStart, mine: lastWinner.userId === u.sub } : null, rules: await this.rules(), gates: await this.sc.gates(), disputes: await this.sc.myDisputes(u) };
  }

  async detail(u: U, userId: string, period: string, date?: string) {
    this.admin(u);
    const r = rangeOf(period, date);
    const days = await this.prisma.staffActivityDay.findMany({ where: { userId, day: { gte: kigaliDay(r.from), lte: kigaliDay(new Date(r.to.getTime() - 1)) } }, orderBy: { day: 'asc' } });
    const sessions = await this.prisma.staffSession.findMany({ where: { userId, startedAt: { gte: r.from, lt: r.to } }, orderBy: { startedAt: 'asc' }, take: 200 });
    const recent = await this.prisma.supportChat.findMany({ where: { resolvedById: userId, resolvedAt: { gte: r.from, lt: r.to } }, orderBy: { resolvedAt: 'desc' }, take: 50, select: { id: true, topic: true, category: true, createdAt: true, firstResponseAt: true, resolvedAt: true, csatScore: true, csatComment: true, reopenCount: true } });
    return {
      range: { label: r.label }, days: days.map(d => ({ day: d.day, activeSeconds: d.activeSeconds, firstSeenAt: d.firstSeenAt, lastSeenAt: d.lastSeenAt })),
      sessions: sessions.map(s => ({ startedAt: s.startedAt, endedAt: s.endedAt, lastSeenAt: s.lastSeenAt, endReason: s.endReason, device: s.device })),
      chats: recent.map(c => ({ ...c, firstReplySeconds: c.firstResponseAt ? Math.round((+c.firstResponseAt - +c.createdAt) / 1000) : null, resolveSeconds: c.resolvedAt ? Math.round((+c.resolvedAt - +c.createdAt) / 1000) : null })),
    };
  }

  // ---------- time on the job ----------
  // The app calls this every 30 seconds while the tab is visible and the person has clicked or typed in the last 5 minutes.
  async heartbeat(userId: string, device?: string, place?: Place) {
    const now = new Date();
    let s = await this.prisma.staffSession.findFirst({ where: { userId, endedAt: null }, orderBy: { startedAt: 'desc' } });
    let add = 30;
    if (s && (+now - +s.lastSeenAt) / 1000 > SESSION_GAP_SEC) { await this.prisma.staffSession.update({ where: { id: s.id }, data: { endedAt: s.lastSeenAt, endReason: 'IDLE' } }); s = null; }
    if (!s) {
      s = await this.prisma.staffSession.create({ data: { userId, device: (device ?? '').slice(0, 120) || null, ip: place?.ip ?? null, city: place?.city ?? null, country: place?.country ?? null, deviceKey: place?.deviceKey ?? null } });
      if (place && this.presence) { try { await this.presence.noteSessionPlace(userId, place); } catch (e: any) { this.log.warn(`place check failed: ${e?.message}`); } }
    }
    else {
      const gap = (+now - +s.lastSeenAt) / 1000;
      if (gap < 10) return { ok: true, counted: false };
      add = Math.min(Math.round(gap), 60);
    }
    await this.prisma.staffSession.update({ where: { id: s.id }, data: { lastSeenAt: now } });
    const day = kigaliDay(now);
    await this.prisma.staffActivityDay.upsert({ where: { userId_day: { userId, day } }, create: { userId, day, activeSeconds: add, firstSeenAt: now, lastSeenAt: now }, update: { activeSeconds: { increment: add }, lastSeenAt: now } });
    return { ok: true, counted: true };
  }
  async endSession(userId: string, reason: 'LOGOUT' | 'IDLE') {
    const s = await this.prisma.staffSession.findFirst({ where: { userId, endedAt: null }, orderBy: { startedAt: 'desc' } });
    if (s) await this.prisma.staffSession.update({ where: { id: s.id }, data: { endedAt: new Date(), endReason: reason } });
    return { ok: true };
  }
  async noticeSeen(userId: string) { return { seen: Boolean(await this.prisma.supportConfig.findUnique({ where: { key: `tracking-ack:${userId}` } })) }; }
  async ackNotice(userId: string) { await this.prisma.supportConfig.upsert({ where: { key: `tracking-ack:${userId}` }, create: { key: `tracking-ack:${userId}`, value: new Date().toISOString() }, update: {} }); return { seen: true }; }

  // ---------- CSR of the week ----------
  @Interval(3600_000)
  async closeLastWeek() {
    try {
      const weekStart = previousWeekStart();
      if (await this.prisma.csrWeek.findUnique({ where: { weekStart } })) return;
      const r = rangeOf('week', weekStart);
      const rows = await this.rows(r.from, r.to);
      const win = pickCsr(rows);
      const full = win ? rows.find(x => x.userId === win.userId)! : null;
      await this.prisma.csrWeek.create({ data: full
        ? { weekStart, userId: full.userId, name: full.name, points: full.points, resolved: full.resolved, ratings: full.ratings, avgRating: full.avgRating, avgFirstReplySeconds: full.avgFirstReplySeconds }
        : { weekStart, userId: 'none', name: 'No qualifying winner', points: 0, resolved: 0, ratings: 0 } });
    } catch (e) { this.log.warn(`closeLastWeek: ${(e as Error).message}`); }
  }
}
