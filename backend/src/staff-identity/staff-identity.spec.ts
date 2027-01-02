import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { formatEmployeeCode, planBackfill, assignEmployeeCode } from './employee-code';
import { detectImage, decodeDataUrl } from './photo.util';

jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../deliveries/storage.service', () => ({ StorageService: class {} }));
import { StaffIdentityService } from './staff-identity.service';

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);

describe('employee codes', () => {
  it('formats with padding', () => { expect(formatEmployeeCode(1)).toBe('EMP-001'); expect(formatEmployeeCode(42)).toBe('EMP-042'); expect(formatEmployeeCode(1234)).toBe('EMP-1234'); });
  it('counter never reuses: first call gives 1, then 2', async () => {
    let next = 0; const stamped: string[] = [];
    const tx: any = {
      employeeCodeCounter: { upsert: async (a: any) => { next = next === 0 ? a.create.next : next + 1; return { next }; } },
      staffMember: { update: async (a: any) => { stamped.push(a.data.employeeCode); } },
    };
    expect(await assignEmployeeCode(tx, 'a')).toBe('EMP-001');
    expect(await assignEmployeeCode(tx, 'b')).toBe('EMP-002');
    expect(stamped).toEqual(['EMP-001', 'EMP-002']);
  });
  it('plans oldest first, skips coded, flags bad data', () => {
    const d = (n: number) => new Date(2026, 0, n);
    const plan = planBackfill([
      { id: 'c', name: 'C', email: 'x@z.rw', userId: 'u', createdAt: d(3), employeeCode: null },
      { id: 'a', name: 'A', email: 'x@z.rw', userId: 'u', createdAt: d(1), employeeCode: null },
      { id: 'b', name: 'B', email: null, userId: null, createdAt: d(2), employeeCode: 'EMP-001' },
    ], 2);
    expect(plan.assignments.map(x => [x.staffId, x.code])).toEqual([['a', 'EMP-002'], ['c', 'EMP-003']]);
    expect(plan.alreadyCoded).toBe(1);
    expect(plan.issues.duplicateEmail).toEqual(['x@z.rw']);
    expect(plan.issues.missingEmail).toHaveLength(1);
    expect(plan.issues.noLoginAccount).toHaveLength(1);
  });
});

describe('photo validation', () => {
  it('detects by content not name', () => { expect(detectImage(png)).toBe('png'); expect(detectImage(jpg)).toBe('jpeg'); expect(detectImage(Buffer.from('<svg onload=alert(1)></svg>........'))).toBeNull(); expect(detectImage(Buffer.from('MZ....executable.........'))).toBeNull(); });
  it('decodes data URLs', () => { expect(decodeDataUrl('data:image/png;base64,' + png.toString('base64')).equals(png)).toBe(true); });
});

function svc(over: Partial<Record<string, any>> = {}) {
  const audit = { recordRequired: jest.fn(), record: jest.fn() };
  const tx: any = { staffPhoto: { update: jest.fn(), updateMany: jest.fn() }, staffMember: { update: jest.fn() }, staffNotification: { create: jest.fn() } };
  const prisma: any = {
    staffMember: { findUnique: jest.fn(), findMany: jest.fn() },
    staffPhoto: { findUnique: jest.fn() },
    department: { findUnique: jest.fn() },
    $transaction: async (fn: any) => fn(tx),
    ...over,
  };
  return { s: new StaffIdentityService(prisma, audit as any, {} as any), prisma, audit, tx };
}
const hr = { sub: 'u-hr', role: 'STAFF', accessRole: 'HR' };
const admin = { sub: 'u-admin', role: 'ADMIN' };
const ops = { sub: 'u-ops', role: 'STAFF', accessRole: 'OPERATIONS' };

describe('permissions', () => {
  it('HR, extra-section HR and admin pass; others do not', () => {
    const { s } = svc();
    expect(s.isHr(hr)).toBe(true); expect(s.isHr(admin)).toBe(true);
    expect(s.isHr({ sub: 'x', role: 'STAFF', accessRole: 'FINANCE', accessRoles: ['FINANCE', 'HR'] })).toBe(true);
    expect(s.isHr(ops)).toBe(false);
  });
  it('non-HR cannot edit a profile or create a department', async () => {
    const { s } = svc();
    await expect(s.updateProfile(ops, 'x', { workMode: 'REMOTE' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(s.createDepartment(ops, 'Ops')).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('audit viewer needs its own permission', async () => {
    const { s, prisma } = svc();
    prisma.staffMember.findUnique.mockResolvedValue({ id: 's', canViewAudit: false });
    await expect(s.auditList(hr, {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(s.auditVerify(hr)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('manager rules', () => {
  it('rejects self and loops', async () => {
    const { s, prisma } = svc();
    await expect(s.assertNoManagerLoop('a', 'a')).rejects.toBeInstanceOf(BadRequestException);
    // b reports to a; making a report to b would loop
    prisma.staffMember.findUnique.mockImplementation(async ({ where }: any) => ({ b: { managerId: 'a' } } as any)[where.id] ?? null);
    await expect(s.assertNoManagerLoop('a', 'b')).rejects.toThrow('MANAGER_LOOP');
  });
});

describe('photo review', () => {
  const photo = (over: any = {}) => ({ id: 'p', status: 'PENDING', staffMemberId: 's1', submittedById: 'u-emp', staff: { id: 's1', userId: 'u-emp' }, ...over });
  it('nobody approves their own submission, admin included', async () => {
    const { s, prisma } = svc();
    prisma.staffPhoto.findUnique.mockResolvedValue(photo({ submittedById: 'u-admin' }));
    await expect(s.reviewPhoto(admin, 'p', true)).rejects.toThrow('CANNOT_REVIEW_OWN_PHOTO');
    prisma.staffPhoto.findUnique.mockResolvedValue(photo({ staff: { id: 's1', userId: 'u-hr' } }));
    await expect(s.reviewPhoto(hr, 'p', true)).rejects.toThrow('CANNOT_REVIEW_OWN_PHOTO');
  });
  it('rejection needs a reason; approval records audit, notifies and replaces the old photo', async () => {
    const { s, prisma, audit, tx } = svc();
    prisma.staffPhoto.findUnique.mockResolvedValue(photo());
    await expect(s.reviewPhoto(hr, 'p', false, ' ')).rejects.toThrow('REJECT_REASON_REQUIRED');
    prisma.staffMember.findUnique.mockResolvedValue({ photoId: 'old' });
    await s.reviewPhoto(hr, 'p', true);
    expect(tx.staffPhoto.update).toHaveBeenCalledWith({ where: { id: 'old' }, data: { status: 'REPLACED' } });
    expect(tx.staffMember.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { photoId: 'p' } });
    expect(tx.staffNotification.create).toHaveBeenCalled();
    expect(audit.recordRequired).toHaveBeenCalledWith(expect.objectContaining({ action: 'STAFF_PHOTO_APPROVED' }), tx);
  });
  it('a failed audit write rolls the approval back (fail closed)', async () => {
    const { s, prisma, audit } = svc();
    prisma.staffPhoto.findUnique.mockResolvedValue(photo());
    prisma.staffMember.findUnique.mockResolvedValue({ photoId: null });
    audit.recordRequired.mockRejectedValue(new Error('audit down'));
    await expect(s.reviewPhoto(hr, 'p', true)).rejects.toThrow('audit down');
  });
});

describe('authenticator reset', () => {
  it('admin only, never your own, and audited in the same transaction', async () => {
    const { s, prisma, audit } = svc();
    const userUpdate = jest.fn();
    prisma.staffMember.findUnique.mockResolvedValue({ userId: 'u-target' });
    prisma.$transaction = async (fn: any) => fn({ user: { update: userUpdate } });
    await expect(s.resetAuthenticator(hr, 's')).rejects.toThrow('ADMIN_ONLY');
    prisma.staffMember.findUnique.mockResolvedValue({ userId: 'u-admin' });
    await expect(s.resetAuthenticator(admin, 's')).rejects.toThrow('CANNOT_RESET_OWN_AUTHENTICATOR');
    prisma.staffMember.findUnique.mockResolvedValue({ userId: 'u-target' });
    await s.resetAuthenticator(admin, 's');
    expect(userUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u-target' }, data: expect.objectContaining({ adminTotpEnabled: false, adminTotpSecretEnc: null }) }));
    expect(audit.recordRequired).toHaveBeenCalledWith(expect.objectContaining({ action: 'STAFF_AUTHENTICATOR_RESET' }), expect.anything());
  });
});
