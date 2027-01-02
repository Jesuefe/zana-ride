import { ConflictException, ForbiddenException } from '@nestjs/common';
import { answerableQueues, canAnswer, maskNumber } from './desk-queues';

jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('livekit-server-sdk', () => ({ AccessToken: class { addGrant() {} async toJwt() { return 'jwt'; } } }));
import { DeskCallsService } from './desk-calls.service';

const admin = { sub: 'a', role: 'ADMIN' };
const support = { sub: 's', role: 'STAFF', accessRole: 'CUSTOMER_SUPPORT', accessRoles: ['CUSTOMER_SUPPORT'] };
const driverOps = { sub: 'd', role: 'STAFF', accessRole: 'DRIVER_OPERATIONS', accessRoles: ['DRIVER_OPERATIONS'] };
const multi = { sub: 'm', role: 'STAFF', accessRole: 'FINANCE', accessRoles: ['FINANCE', 'CUSTOMER_SUPPORT'] };

describe('queue rules', () => {
  it('routes by section', () => {
    expect(canAnswer('SUPPORT', support)).toBe(true);
    expect(canAnswer('SUPPORT', driverOps)).toBe(false);
    expect(canAnswer('DRIVER_OPS', driverOps)).toBe(true);
    expect(canAnswer('SUPPORT', multi)).toBe(true);
    expect(canAnswer('SUPPORT', admin)).toBe(true);
    expect(canAnswer('NOPE', admin)).toBe(false);
    expect(canAnswer('SUPPORT', { sub: 'c', role: 'CUSTOMER' })).toBe(false);
  });
  it('internal queue is open to any staff', () => { expect(canAnswer('INTERNAL', driverOps)).toBe(true); expect(answerableQueues(driverOps).sort()).toEqual(['DRIVER_OPS', 'INTERNAL']); });
  it('masks numbers', () => { expect(maskNumber('+250796682924')).toBe('+250 •••••••24'); expect(maskNumber('123')).toBeNull(); expect(maskNumber('+250796682924')!.includes('6682')).toBe(false); });
});

function svc() {
  const dc = { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), updateMany: jest.fn() };
  const audit = { record: jest.fn() };
  const config = { get: () => 'x' };
  return { s: new DeskCallsService({ deskCall: dc } as any, config as any, audit as any), dc, audit };
}

describe('answering', () => {
  it('first agent wins, second is told it is taken', async () => {
    const { s, dc } = svc();
    dc.findUnique.mockResolvedValue({ id: 'c1', queue: 'SUPPORT', callerUserId: 'cust', roomName: 'r' });
    dc.findFirst.mockResolvedValue(null);
    dc.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect((await s.answer(support, 'c1')).roomName).toBe('r');
    await expect(s.answer(multi, 'c1')).rejects.toBeInstanceOf(ConflictException);
  });
  it('wrong section and own call are refused', async () => {
    const { s, dc } = svc();
    dc.findUnique.mockResolvedValue({ id: 'c1', queue: 'SUPPORT', callerUserId: 's', roomName: 'r' });
    await expect(s.answer(driverOps, 'c1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(s.answer(support, 'c1')).rejects.toThrow('CANNOT_ANSWER_OWN_CALL');
  });
  it('one call at a time per person', async () => {
    const { s, dc } = svc();
    dc.findFirst.mockResolvedValue({ id: 'x' });
    await expect(s.startInternal(support, 'INTERNAL')).rejects.toThrow('ALREADY_IN_A_CALL');
  });
  it('non-staff cannot touch desk calls', async () => {
    const { s } = svc();
    await expect(s.queue({ sub: 'u', role: 'CUSTOMER' })).rejects.toThrow('STAFF_ONLY');
  });
  it('ending records duration once and audits', async () => {
    const { s, dc, audit } = svc();
    dc.findUnique.mockResolvedValue({ id: 'c1', status: 'ANSWERED', callerUserId: 'cust', agentUserId: 's', answeredAt: new Date(Date.now() - 65000) });
    dc.updateMany.mockResolvedValue({ count: 1 });
    await s.end(support, 'c1');
    expect(dc.updateMany.mock.calls[0][0].data.durationSec).toBeGreaterThanOrEqual(64);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'CALL_ENDED' }));
  });
});
