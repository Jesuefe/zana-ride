import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { attendanceFlags, isWorkDay, Place, presenceOf, validTime, weekOf } from './presence.util';

type Caller = { sub: string; role: string; accessRole?: string; accessRoles?: string[] };
const DEFAULT_SCHED = { startTime: '08:00', endTime: '17:00', workDays: '1,2,3,4,5' };
const kigaliDay = (d = new Date()) => new Date(d.getTime() + 2 * 3600_000).toISOString().slice(0, 10);

@Injectable()
export class StaffPresenceService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  isManager(c: Caller) { return c.role === 'ADMIN' || (c.role === 'STAFF' && (c.accessRole === 'HR' || (c.accessRoles ?? []).includes('HR'))); }
  private requireManager(c: Caller) { if (!this.isManager(c)) throw new ForbiddenException('HR_OR_ADMIN_ONLY'); }
  private requireSignedIn(c: Caller) { if (c.role !== 'ADMIN' && c.role !== 'STAFF') throw new ForbiddenException('STAFF_ONLY'); }
  private actor(c: Caller) { return { actorId: c.sub, actorType: (c.role === 'ADMIN' ? 'ADMIN' : 'EMPLOYEE') as 'ADMIN' | 'EMPLOYEE' }; }

  /** Called when a new session starts. The first place is just remembered; later new places or devices raise an alert. */
  async noteSessionPlace(userId: string, place: Place) {
    if (!place.country && !place.deviceKey) return;
    const country = place.country ?? '??'; const dev = place.deviceKey ?? 'unknown';
    const known = await this.prisma.staffKnownPlace.count({ where: { userId } });
    const existing = await this.prisma.staffKnownPlace.findUnique({ where: { userId_country_deviceKey: { userId, country, deviceKey: dev } } });
    if (existing) { await this.prisma.staffKnownPlace.update({ where: { id: existing.id }, data: { lastSeenAt: new Date() } }); return; }
    await this.prisma.staffKnownPlace.create({ data: { userId, country, deviceKey: dev } });
    if (known > 0) {
      const sameCountry = await this.prisma.staffKnownPlace.count({ where: { userId, country } });
      await this.audit.record({ actorId: userId, actorType: 'EMPLOYEE', action: 'STAFF_NEW_PLACE', module: 'SECURITY', entityType: 'User', entityId: userId, result: 'SUCCESS', severity: 'HIGH', metadata: { country, city: place.city, newCountry: sameCountry === 0, newDevice: true } });
    }
  }

  // ── own day ─────────────────────────────────────────
  async clockIn(c: Caller) {
    this.requireSignedIn(c);
    const open = await this.prisma.staffShift.findFirst({ where: { userId: c.sub, clockOutAt: null } });
    if (open) throw new ConflictException('ALREADY_CLOCKED_IN');
    const shift = await this.prisma.staffShift.create({ data: { userId: c.sub, day: kigaliDay() } });
    await this.audit.record({ ...this.actor(c), action: 'CLOCK_IN', module: 'ATTENDANCE', entityType: 'StaffShift', entityId: shift.id, result: 'SUCCESS', severity: 'INFO' });
    return shift;
  }
  async clockOut(c: Caller) {
    this.requireSignedIn(c);
    const open = await this.prisma.staffShift.findFirst({ where: { userId: c.sub, clockOutAt: null }, orderBy: { clockInAt: 'desc' } });
    if (!open) throw new ConflictException('NOT_CLOCKED_IN');
    await this.prisma.staffShift.updateMany({ where: { id: open.id, clockOutAt: null }, data: { clockOutAt: new Date() } });
    await this.audit.record({ ...this.actor(c), action: 'CLOCK_OUT', module: 'ATTENDANCE', entityType: 'StaffShift', entityId: open.id, result: 'SUCCESS', severity: 'INFO' });
    return { ok: true };
  }

  async week(c: Caller, userId: string | undefined, day?: string) {
    this.requireSignedIn(c);
    const target = userId && userId !== c.sub ? (this.requireManager(c), userId) : c.sub;
    const ref = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : kigaliDay();
    const days = weekOf(ref);
    const [sched, shifts, act] = await Promise.all([
      this.prisma.staffSchedule.findUnique({ where: { userId: target } }),
      this.prisma.staffShift.findMany({ where: { userId: target, day: { in: days } }, orderBy: { clockInAt: 'asc' } }),
      this.prisma.staffActivityDay.findMany({ where: { userId: target, day: { in: days } } }),
    ]);
    const s = sched ?? DEFAULT_SCHED;
    const open = await this.prisma.staffShift.findFirst({ where: { userId: target, clockOutAt: null } });
    return {
      schedule: s, clockedIn: Boolean(open), weekDays: days,
      days: days.map(d => {
        const sh = shifts.filter(x => x.day === d); const first = sh[0]; const last = sh[sh.length - 1];
        const worked = isWorkDay(s.workDays, d);
        const flags = worked && d <= kigaliDay() ? attendanceFlags(s, first?.clockInAt ?? null, last?.clockOutAt ?? null) : [];
        return { day: d, workDay: worked, clockIn: first?.clockInAt ?? null, clockOut: last?.clockOutAt ?? null, activeMinutes: Math.round((act.find(a => a.day === d)?.activeSeconds ?? 0) / 60), flags: d === kigaliDay() ? flags.filter(f => f !== 'NOT_CLOCKED_OUT') : flags };
      }),
    };
  }

  /** Only when the person presses "Check in here". Never collected in the background. */
  async checkin(c: Caller, b: { lat: number; lng: number; accuracyM?: number; note?: string }) {
    this.requireSignedIn(c);
    const lat = Number(b?.lat), lng = Number(b?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new BadRequestException('LOCATION_INVALID');
    const recent = await this.prisma.staffCheckin.findFirst({ where: { userId: c.sub, at: { gte: new Date(Date.now() - 60_000) } } });
    if (recent) throw new ConflictException('CHECKIN_TOO_SOON');
    const row = await this.prisma.staffCheckin.create({ data: { userId: c.sub, lat, lng, accuracyM: Number.isFinite(Number(b?.accuracyM)) ? Number(b.accuracyM) : null, note: b?.note ? String(b.note).slice(0, 200) : null } });
    await this.audit.record({ ...this.actor(c), action: 'FIELD_CHECKIN', module: 'ATTENDANCE', entityType: 'StaffCheckin', entityId: row.id, result: 'SUCCESS', severity: 'INFO' });
    return { ok: true };
  }
  myCheckins(c: Caller) { this.requireSignedIn(c); return this.prisma.staffCheckin.findMany({ where: { userId: c.sub }, orderBy: { at: 'desc' }, take: 20 }); }

  // ── HR / admin ──────────────────────────────────────
  async live(c: Caller) {
    this.requireManager(c);
    const now = new Date(); const today = kigaliDay(now);
    const staff = await this.prisma.staffMember.findMany({ where: { active: true, userId: { not: null } }, select: { userId: true, name: true, displayName: true, employeeCode: true, role: true, workMode: true } });
    const ids = staff.map(s => s.userId!) ;
    const [sessions, acts, shifts] = await Promise.all([
      this.prisma.staffSession.findMany({ where: { userId: { in: ids } }, orderBy: { startedAt: 'desc' }, take: 500 }),
      this.prisma.staffActivityDay.findMany({ where: { userId: { in: ids }, day: today } }),
      this.prisma.staffShift.findMany({ where: { userId: { in: ids }, day: today } }),
    ]);
    const rows = staff.map(s => {
      const latest = sessions.find(x => x.userId === s.userId) ?? null;
      const open = latest && !latest.endedAt ? latest : null;
      const sh = shifts.filter(x => x.userId === s.userId);
      return { userId: s.userId, name: s.displayName || s.name, employeeCode: s.employeeCode, role: s.role, workMode: s.workMode, presence: presenceOf(open, now), lastSeenAt: latest?.lastSeenAt ?? null, city: latest?.city ?? null, country: latest?.country ?? null, activeMinutesToday: Math.round((acts.find(a => a.userId === s.userId)?.activeSeconds ?? 0) / 60), clockedIn: sh.some(x => !x.clockOutAt), clockInAt: sh[0]?.clockInAt ?? null };
    });
    return rows;
  }

  async alerts(c: Caller) {
    this.requireManager(c);
    const rows = await this.prisma.auditLog.findMany({ where: { action: 'STAFF_NEW_PLACE', createdAt: { gte: new Date(Date.now() - 14 * 86400_000) } }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, createdAt: true, entityId: true, metadataJson: true } });
    const ids = Array.from(new Set(rows.map(r => r.entityId).filter(Boolean) as string[]));
    const staff = await this.prisma.staffMember.findMany({ where: { userId: { in: ids } }, select: { userId: true, name: true, displayName: true } });
    return rows.map(r => {
      let m: any = {}; try { m = r.metadataJson ? JSON.parse(r.metadataJson) : {}; } catch { m = {}; }
      const who = staff.find(x => x.userId === r.entityId);
      return { id: r.id, at: r.createdAt, userId: r.entityId, name: who?.displayName || who?.name || 'Unknown', country: m.country ?? null, city: m.city ?? null, newCountry: Boolean(m.newCountry) };
    });
  }

  /** Every sign-in session in a week for one person, with place and length. HR and admin only. */
  async sessions(c: Caller, userId: string, day?: string) {
    this.requireManager(c);
    const ref = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : kigaliDay();
    const days = weekOf(ref);
    const from = new Date(`${days[0]}T00:00:00+02:00`); const to = new Date(new Date(`${days[6]}T00:00:00+02:00`).getTime() + 86400_000);
    const rows = await this.prisma.staffSession.findMany({ where: { userId, startedAt: { gte: from, lt: to } }, orderBy: { startedAt: 'desc' }, take: 300 });
    return rows.map(r => ({ id: r.id, startedAt: r.startedAt, endedAt: r.endedAt ?? null, lastSeenAt: r.lastSeenAt, minutes: Math.max(0, Math.round(((r.endedAt ?? r.lastSeenAt).getTime() - r.startedAt.getTime()) / 60000)), endReason: r.endReason ?? (r.endedAt ? null : 'STILL_SIGNED_IN'), city: r.city, country: r.country, ip: r.ip, device: r.device }));
  }

  /** Everyone's active minutes for the week, one row per person. */
  async weekSummary(c: Caller, day?: string) {
    this.requireManager(c);
    const ref = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : kigaliDay();
    const days = weekOf(ref);
    const staff = await this.prisma.staffMember.findMany({ where: { active: true, userId: { not: null } }, select: { userId: true, name: true, displayName: true, employeeCode: true } });
    const ids = staff.map(s => s.userId!);
    const [acts, shifts] = await Promise.all([
      this.prisma.staffActivityDay.findMany({ where: { userId: { in: ids }, day: { in: days } } }),
      this.prisma.staffShift.findMany({ where: { userId: { in: ids }, day: { in: days } } }),
    ]);
    return { weekDays: days, rows: staff.map(s => {
      const perDay = days.map(d => Math.round((acts.find(a => a.userId === s.userId && a.day === d)?.activeSeconds ?? 0) / 60));
      return { userId: s.userId, name: s.displayName || s.name, employeeCode: s.employeeCode, perDay, totalMinutes: perDay.reduce((a, b) => a + b, 0), daysClockedIn: new Set(shifts.filter(x => x.userId === s.userId).map(x => x.day)).size };
    }) };
  }

  async getSchedule(c: Caller, userId: string) { this.requireManager(c); return (await this.prisma.staffSchedule.findUnique({ where: { userId } })) ?? { userId, ...DEFAULT_SCHED }; }
  async setSchedule(c: Caller, userId: string, b: { startTime?: string; endTime?: string; workDays?: string }) {
    this.requireManager(c);
    const data: Record<string, string> = {};
    if (b.startTime !== undefined) { if (!validTime(b.startTime)) throw new BadRequestException('START_TIME_INVALID'); data.startTime = b.startTime; }
    if (b.endTime !== undefined) { if (!validTime(b.endTime)) throw new BadRequestException('END_TIME_INVALID'); data.endTime = b.endTime; }
    if (b.workDays !== undefined) { if (!/^[1-7](,[1-7])*$/.test(b.workDays)) throw new BadRequestException('WORK_DAYS_INVALID'); data.workDays = b.workDays; }
    if (!(await this.prisma.staffMember.findFirst({ where: { userId }, select: { id: true } }))) throw new NotFoundException('STAFF_NOT_FOUND');
    const row = await this.prisma.staffSchedule.upsert({ where: { userId }, create: { userId, ...DEFAULT_SCHED, ...data }, update: data });
    await this.audit.record({ ...this.actor(c), action: 'SCHEDULE_SET', module: 'ATTENDANCE', entityType: 'StaffSchedule', entityId: userId, result: 'SUCCESS', severity: 'INFO', after: data });
    return row;
  }

  /** The export is recorded in the same transaction and fails if it cannot be recorded. */
  async exportWeek(c: Caller, userId: string, day?: string) {
    this.requireManager(c);
    const w = await this.week(c, userId, day);
    await this.prisma.$transaction(async tx => { await this.audit.recordRequired({ ...this.actor(c), action: 'TIMESHEET_EXPORTED', module: 'ATTENDANCE', entityType: 'User', entityId: userId, result: 'SUCCESS', metadata: { week: w.weekDays[0] } }, tx); });
    const t = (d: Date | null) => (d ? new Date(d).toISOString() : '');
    return ['day,workDay,clockIn,clockOut,activeMinutes,flags', ...w.days.map(d => [d.day, d.workDay, t(d.clockIn), t(d.clockOut), d.activeMinutes, d.flags.join('|')].join(','))].join('\n');
  }
}
