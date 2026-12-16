jest.mock('@nestjs/schedule', () => ({ Interval: () => () => undefined }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
import { ForbiddenException } from '@nestjs/common';
import { StaffPerformanceService } from './staff-performance.service';
import { DEFAULT_POINTS, kigaliDay, mergePoints, pickCsr, previousWeekStart, rangeOf, ratingPoints, weekStartOf } from './performance.rules';

describe('performance rules', () => {
  it('uses Kigali calendar days (UTC+2)', () => {
    expect(kigaliDay(new Date('2026-12-15T22:30:00Z'))).toBe('2026-12-16');
    expect(kigaliDay(new Date('2026-12-15T21:59:00Z'))).toBe('2026-12-15');
  });
  it('weeks run Monday to Sunday', () => {
    expect(weekStartOf(new Date('2026-12-16T10:00:00Z'))).toBe('2026-12-14'); // Wednesday
    expect(weekStartOf(new Date('2026-12-13T21:00:00Z'))).toBe('2026-12-07'); // still Sunday 23:00 in Kigali
    expect(weekStartOf(new Date('2026-12-13T22:30:00Z'))).toBe('2026-12-14'); // Monday 00:30 in Kigali
    const w = rangeOf('week', '2026-12-16');
    expect(w.to.getTime() - w.from.getTime()).toBe(7 * 86400_000);
    expect(previousWeekStart(new Date('2026-12-16T10:00:00Z'))).toBe('2026-12-07');
  });
  it('month and day ranges', () => {
    expect(rangeOf('month', '2026-12-16').label).toBe('2026-12');
    const d = rangeOf('day', '2026-12-16'); expect(d.to.getTime() - d.from.getTime()).toBe(86400_000);
  });
  it('rating points follow the rules and rule edits are bounded', () => {
    expect(ratingPoints(DEFAULT_POINTS, 5)).toBe(10); expect(ratingPoints(DEFAULT_POINTS, 1)).toBe(-10); expect(ratingPoints(DEFAULT_POINTS, 3)).toBe(0);
    expect(mergePoints({ resolved: 12, rating5: 9999, nonsense: 1 }).resolved).toBe(12);
    expect(mergePoints({ rating5: 9999 }).rating5).toBe(10);
  });
  it('picks the CSR of the week: qualified only, points, then rating, then speed', () => {
    const r = (userId: string, points: number, resolved: number, ratings: number, avgRating: number, fr: number) => ({ userId, points, resolved, ratings, avgRating, avgFirstReplySeconds: fr });
    expect(pickCsr([r('a', 90, 4, 5, 5, 10), r('b', 80, 6, 3, 4.5, 20), r('c', 70, 9, 2, 5, 5)])?.userId).toBe('b'); // a lacks resolved, c lacks ratings
    expect(pickCsr([r('b', 80, 6, 3, 4.5, 20), r('d', 80, 6, 3, 4.9, 40)])?.userId).toBe('d'); // tie on points, better rating
    expect(pickCsr([r('b', 80, 6, 3, 4.5, 20), r('e', 80, 6, 3, 4.5, 10)])?.userId).toBe('e'); // tie again, faster reply
    expect(pickCsr([r('a', 90, 1, 1, 5, 1)])).toBeNull();
  });
});

function make() {
  const sessions: any[] = []; const days = new Map<string, any>();
  const prisma: any = {
    staffSession: {
      findFirst: jest.fn(async () => sessions.filter(s => !s.endedAt).pop() ?? null),
      create: jest.fn(async ({ data }: any) => { const s = { id: 's' + sessions.length, startedAt: new Date(), lastSeenAt: new Date(), endedAt: null, ...data }; sessions.push(s); return s; }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(sessions.find(s => s.id === where.id), data)),
    },
    staffActivityDay: { upsert: jest.fn(async ({ create, update, where }: any) => { const k = where.userId_day.day; const cur = days.get(k); days.set(k, cur ? { ...cur, activeSeconds: cur.activeSeconds + update.activeSeconds.increment } : create); return {}; }) },
    supportConfig: { findUnique: jest.fn(async () => null), upsert: jest.fn(async () => ({})) },
    auditLog: { create: jest.fn(async () => ({})) },
  };
  return { svc: new StaffPerformanceService(prisma, {} as any), prisma, sessions, days };
}

describe('StaffPerformanceService', () => {
  it('counts 30 seconds for the first heartbeat, ignores a repeat within 10 seconds, and starts a new session after a long gap', async () => {
    const { svc, sessions, days } = make();
    await svc.heartbeat('u1', 'Chrome');
    expect([...days.values()][0].activeSeconds).toBe(30);
    expect(await svc.heartbeat('u1')).toEqual({ ok: true, counted: false });
    sessions[0].lastSeenAt = new Date(Date.now() - 40 * 60_000);
    await svc.heartbeat('u1');
    expect(sessions).toHaveLength(2);
    expect(sessions[0].endReason).toBe('IDLE');
  });
  it('credits a normal 30 second gap and caps a long one at 60 seconds', async () => {
    const { svc, sessions, days } = make();
    await svc.heartbeat('u1');
    sessions[0].lastSeenAt = new Date(Date.now() - 30_000);
    await svc.heartbeat('u1');
    sessions[0].lastSeenAt = new Date(Date.now() - 20 * 60_000);
    await svc.heartbeat('u1');
    expect([...days.values()][0].activeSeconds).toBe(30 + 30 + 60);
  });
  it('only admins can read the performance table or change the rules', async () => {
    const { svc } = make();
    await expect(svc.overview({ sub: 'x', role: 'STAFF' }, 'week')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.setRules({ sub: 'x', role: 'STAFF' }, {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.detail({ sub: 'x', role: 'STAFF' }, 'u1', 'week')).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('saves point rules with an audit entry', async () => {
    const { svc, prisma } = make();
    const out = await svc.setRules({ sub: 'a', role: 'ADMIN' }, { resolved: 12 });
    expect(out.resolved).toBe(12);
    expect(prisma.auditLog.create.mock.calls[0][0].data.action).toBe('STAFF_POINT_RULES_CHANGED');
  });
});
