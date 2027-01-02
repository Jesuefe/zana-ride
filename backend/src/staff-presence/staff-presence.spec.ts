jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
import { attendanceFlags, deviceKey, isWorkDay, placeFromHeaders, presenceOf, validTime, weekOf } from './presence.util';
import { StaffPresenceService } from './staff-presence.service';

const UA_WIN = 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537';
const UA_AND = 'Mozilla/5.0 (Linux; Android 13) Chrome/120 Mobile Safari/537';

describe('presence utilities', () => {
  it('tells devices apart without keeping the user agent', () => {
    expect(deviceKey(UA_WIN)).toHaveLength(16);
    expect(deviceKey(UA_WIN)).not.toEqual(deviceKey(UA_AND));
    expect(deviceKey(UA_WIN)).toEqual(deviceKey(UA_WIN.replace('120', '121')));
    expect(deviceKey(null)).toBeNull();
  });
  it('reads Cloudflare headers and ignores junk', () => {
    const p = placeFromHeaders({ 'cf-connecting-ip': '1.2.3.4', 'cf-ipcountry': 'rw', 'cf-ipcity': 'Kigali' }, UA_WIN);
    expect(p).toMatchObject({ ip: '1.2.3.4', country: 'RW', city: 'Kigali' });
    expect(placeFromHeaders({ 'cf-ipcountry': 'XXX' }, null).country).toBeNull();
  });
  it('presence: active, away, offline', () => {
    const now = new Date('2027-01-02T10:00:00Z');
    const at = (s: number) => ({ lastSeenAt: new Date(now.getTime() - s * 1000), endedAt: null });
    expect(presenceOf(at(40), now)).toBe('ACTIVE');
    expect(presenceOf(at(300), now)).toBe('AWAY');
    expect(presenceOf(at(3000), now)).toBe('OFFLINE');
    expect(presenceOf(null, now)).toBe('OFFLINE');
    expect(presenceOf({ lastSeenAt: now, endedAt: now }, now)).toBe('OFFLINE');
  });
  it('flags late arrival and early leaving in Kigali time', () => {
    const s = { startTime: '08:00', endTime: '17:00' };
    expect(attendanceFlags(s, new Date('2027-01-04T06:05:00Z'), new Date('2027-01-04T15:00:00Z'))).toEqual([]); // 08:05 - 17:00
    expect(attendanceFlags(s, new Date('2027-01-04T06:30:00Z'), new Date('2027-01-04T14:00:00Z'))).toEqual(['LATE', 'LEFT_EARLY']);
    expect(attendanceFlags(s, null, null)).toEqual(['NO_CLOCK_IN']);
  });
  it('validates times and work days, builds a Mon-Sun week', () => {
    expect(validTime('08:00')).toBe(true); expect(validTime('24:00')).toBe(false); expect(validTime('8:00')).toBe(false);
    expect(isWorkDay('1,2,3,4,5', '2027-01-02')).toBe(false); // Saturday
    expect(isWorkDay('1,2,3,4,5', '2027-01-04')).toBe(true);
    expect(weekOf('2027-01-02')[0]).toBe('2026-12-28'); expect(weekOf('2027-01-02')[6]).toBe('2027-01-03');
  });
});

function make() {
  const db: any = {
    staffKnownPlace: { count: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    staffShift: { findFirst: jest.fn(), create: jest.fn(async (a: any) => ({ id: 's1', ...a.data })), updateMany: jest.fn() },
    staffCheckin: { findFirst: jest.fn(), create: jest.fn(async () => ({ id: 'c1' })) },
    staffMember: { findFirst: jest.fn() }, staffSchedule: { upsert: jest.fn() },
  };
  const audit: any = { record: jest.fn(), recordRequired: jest.fn() };
  return { svc: new StaffPresenceService(db, audit), db, audit };
}
const staff = { sub: 'u1', role: 'STAFF', accessRole: 'CUSTOMER_SUPPORT' };
const hr = { sub: 'h1', role: 'STAFF', accessRole: 'HR' };
const admin = { sub: 'a1', role: 'ADMIN' };

describe('StaffPresenceService', () => {
  it('the first place is remembered silently; a new country raises an alert', async () => {
    const a = make();
    a.db.staffKnownPlace.count.mockResolvedValue(0); a.db.staffKnownPlace.findUnique.mockResolvedValue(null);
    await a.svc.noteSessionPlace('u1', { ip: '1', country: 'RW', city: 'Kigali', deviceKey: 'd1' });
    expect(a.audit.record).not.toHaveBeenCalled();
    const b = make();
    b.db.staffKnownPlace.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0); b.db.staffKnownPlace.findUnique.mockResolvedValue(null);
    await b.svc.noteSessionPlace('u1', { ip: '1', country: 'NG', city: 'Lagos', deviceKey: 'd1' });
    expect(b.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'STAFF_NEW_PLACE', metadata: expect.objectContaining({ newCountry: true }) }));
  });
  it('a known place raises nothing', async () => {
    const a = make(); a.db.staffKnownPlace.count.mockResolvedValue(2); a.db.staffKnownPlace.findUnique.mockResolvedValue({ id: 'k' });
    await a.svc.noteSessionPlace('u1', { ip: '1', country: 'RW', city: null, deviceKey: 'd1' });
    expect(a.audit.record).not.toHaveBeenCalled();
  });
  it('clock in twice is refused; clock out without clock in is refused', async () => {
    const a = make(); a.db.staffShift.findFirst.mockResolvedValue({ id: 'x' });
    await expect(a.svc.clockIn(staff)).rejects.toThrow('ALREADY_CLOCKED_IN');
    const b = make(); b.db.staffShift.findFirst.mockResolvedValue(null);
    await expect(b.svc.clockOut(staff)).rejects.toThrow('NOT_CLOCKED_IN');
  });
  it('ordinary staff cannot see the board, alerts, schedules, exports or another person\'s week', async () => {
    const { svc } = make();
    await expect(svc.live(staff)).rejects.toThrow('HR_OR_ADMIN_ONLY');
    await expect(svc.alerts(staff)).rejects.toThrow('HR_OR_ADMIN_ONLY');
    await expect(svc.getSchedule(staff, 'u2')).rejects.toThrow('HR_OR_ADMIN_ONLY');
    await expect(svc.exportWeek(staff, 'u2')).rejects.toThrow('HR_OR_ADMIN_ONLY');
    await expect(svc.week(staff, 'u2')).rejects.toThrow('HR_OR_ADMIN_ONLY');
    await expect(svc.sessions(staff, 'u2')).rejects.toThrow('HR_OR_ADMIN_ONLY');
    await expect(svc.weekSummary(staff)).rejects.toThrow('HR_OR_ADMIN_ONLY');
    expect(svc.isManager(hr)).toBe(true); expect(svc.isManager(admin)).toBe(true);
  });
  it('rejects bad schedules and bad locations, and limits check-in to one a minute', async () => {
    const { svc, db } = make();
    await expect(svc.setSchedule(admin, 'u1', { startTime: '25:00' })).rejects.toThrow('START_TIME_INVALID');
    await expect(svc.setSchedule(admin, 'u1', { workDays: '0,9' })).rejects.toThrow('WORK_DAYS_INVALID');
    await expect(svc.checkin(staff, { lat: 200, lng: 0 })).rejects.toThrow('LOCATION_INVALID');
    db.staffCheckin.findFirst.mockResolvedValue({ id: 'recent' });
    await expect(svc.checkin(staff, { lat: -1.95, lng: 30.1 })).rejects.toThrow('CHECKIN_TOO_SOON');
    db.staffCheckin.findFirst.mockResolvedValue(null);
    await expect(svc.checkin(staff, { lat: -1.95, lng: 30.1 })).resolves.toEqual({ ok: true });
  });
});
