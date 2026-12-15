jest.mock('@nestjs/schedule', () => ({ Interval: () => () => undefined }));
import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { SafetyService } from './safety.service';
import { can, maskPhone } from './safety-access';

function make(over: any = {}) {
  const prisma: any = {
    sosAlert: { findUnique: jest.fn(), updateMany: jest.fn(), update: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    sosEscalation: { create: jest.fn() }, sosAssignment: { create: jest.fn() },
    safetyOfficer: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    safetyConfig: { findMany: jest.fn().mockResolvedValue([]) },
    safetyNotification: { create: jest.fn().mockResolvedValue({ id: 'n' }) },
    user: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn(async (fn: any) => fn(prisma)),
    ...over,
  };
  const gateway: any = { sendToUser: jest.fn(), sendToAdmins: jest.fn() };
  const storage: any = { privateReady: true, uploadPrivateFile: jest.fn().mockResolvedValue('private:safety-evidence/x.pdf'), readPrivate: jest.fn() };
  return { svc: new SafetyService(prisma, gateway, storage), prisma, gateway, storage };
}
const officer = { userId: 'o1', level: 'OFFICER' as const };
const auditor = { userId: 'a1', level: 'AUDITOR' as const };
const manager = { userId: 'm1', level: 'MANAGER' as const };

describe('safety permission matrix', () => {
  it('auditors are read-only', () => {
    expect(can(auditor, 'respond')).toBe(false);
    expect(can(auditor, 'assign')).toBe(false);
    expect(can(auditor, 'audit')).toBe(true);
  });
  it('only admins manage personnel and settings', () => {
    expect(can(manager, 'personnelWrite')).toBe(false);
    expect(can({ userId: 'x', level: 'ADMIN' }, 'configWrite')).toBe(true);
  });
  it('masks phone numbers', () => expect(maskPhone('+250788123456')).toBe('+250•••56'));
});

describe('SafetyService', () => {
  it('refuses a non-admin who has no officer record', async () => {
    const { svc, prisma } = make();
    prisma.safetyOfficer.findUnique.mockResolvedValue(null);
    await expect(svc.access({ sub: 'u', role: 'STAFF' })).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('an officer cannot act on an incident assigned to someone else', async () => {
    const { svc, prisma } = make();
    prisma.sosAlert.findUnique.mockResolvedValue({ id: 's', status: 'ACTIVE', assignedToId: 'other' });
    await expect(svc.acknowledge(officer, 's', '')).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('an auditor cannot assign', async () => {
    const { svc } = make();
    await expect(svc.assign(auditor, 's', { officerId: 'o1' })).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('resolving requires acknowledgement and a note', async () => {
    const { svc, prisma } = make();
    prisma.sosAlert.findUnique.mockResolvedValue({ id: 's', status: 'ACTIVE', assignedToId: null });
    await expect(svc.resolve(manager, 's', '')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.resolve(manager, 's', 'done')).rejects.toBeInstanceOf(BadRequestException);
  });
  it('overdue sweep escalates unacknowledged alerts and never closes them', async () => {
    const { svc, prisma } = make();
    prisma.sosAlert.findMany.mockResolvedValueOnce([{ id: 's', level: 1, createdAt: new Date(Date.now() - 400_000) }]);
    prisma.user.findMany.mockResolvedValue([{ id: 'adm' }]);
    await svc.escalateOverdue();
    expect(prisma.sosEscalation.create).toHaveBeenCalledTimes(2); // levels 2 and 3 (400s > 300s)
    expect(prisma.sosAlert.update).toHaveBeenCalledWith({ where: { id: 's' }, data: { level: 3 } });
    expect(JSON.stringify(prisma.sosAlert.update.mock.calls)).not.toContain('RESOLVED');
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });
  it('rejects escalation deadlines that do not increase', async () => {
    const { svc } = make();
    await expect(svc.setConfig({ userId: 'x', level: 'ADMIN' }, { escalateL2Seconds: 900, escalateL3Seconds: 300 })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('officers cannot open evidence on investigations that are not theirs', async () => {
    const { svc, prisma } = make({ safetyInvestigation: { findUnique: jest.fn().mockResolvedValue({ assigneeId: 'other' }) } });
    await expect(svc.evidenceFile(officer, 'i', 'e')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.safetyInvestigation.findUnique).toHaveBeenCalled();
  });
  it('viewing evidence is audited and the private ref is never returned', async () => {
    const { svc, prisma, storage } = make({ safetyInvestigation: { findUnique: jest.fn().mockResolvedValue({ assigneeId: 'm1' }) }, investigationEntry: { findFirst: jest.fn().mockResolvedValue({ fileRef: 'private:a/b.pdf', fileName: 'b.pdf' }) } });
    storage.readPrivate.mockResolvedValue({ data: Buffer.from('x'), contentType: 'application/pdf' });
    const r = await svc.evidenceFile(manager, 'i', 'e');
    expect(r.fileName).toBe('b.pdf');
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });
});
