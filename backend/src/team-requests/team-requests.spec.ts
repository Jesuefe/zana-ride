jest.mock('@nestjs/schedule', () => ({ Interval: () => () => undefined }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../gateway/zana.gateway', () => ({ ZanaGateway: class {} }));
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TeamRequestsService, Who } from './team-requests.service';
import { dueAtFor, isOverdue, teamForAccessRole } from './team-requests.rules';

const who = (over: Partial<Who>): Who => ({ userId: 'u1', admin: false, accessRole: 'OPERATIONS', team: 'OPERATIONS', support: false, safety: false, ...over });
const support = who({ userId: 's1', accessRole: 'CUSTOMER_SUPPORT', team: null, support: true });
const ops = who({ userId: 'o1' });
const finance = who({ userId: 'f1', accessRole: 'FINANCE', team: 'FINANCE' });

function make(req: any = { id: 'r1', chatId: 'c1', team: 'OPERATIONS', status: 'OPEN', priority: 'NORMAL', subject: 'Late ride', details: 'x', createdById: 's1', dueAt: new Date(Date.now() + 1e6), claimedById: null, claimedAt: null }) {
  const prisma: any = {
    supportChat: { findUnique: jest.fn(async () => ({ id: 'c1', userId: 'cust', topic: 't' })) },
    supportRequest: {
      count: jest.fn(async () => 0), create: jest.fn(async ({ data }: any) => ({ id: 'r1', status: 'OPEN', ...data })),
      findUnique: jest.fn(async () => ({ ...req, messages: [] })), updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(async () => ({})), findMany: jest.fn(async () => []),
    },
    supportMessage: { create: jest.fn(async () => ({})) },
    supportRequestMessage: { create: jest.fn(async () => ({})) },
    order: { findUnique: jest.fn(async () => ({ id: 'o9' })) }, delivery: { findUnique: jest.fn() }, trip: { findUnique: jest.fn() },
    user: { findUnique: jest.fn(async () => ({ firstName: 'Mary', lastName: 'K' })) },
    safetyOfficer: { findUnique: jest.fn(async () => null) },
    auditLog: { create: jest.fn(async () => ({})) },
  };
  const gateway: any = { sendToAdmins: jest.fn(), sendToUser: jest.fn() };
  return { svc: new TeamRequestsService(prisma, gateway), prisma, gateway };
}

describe('team request rules', () => {
  it('maps staff types to the team they work', () => {
    expect(teamForAccessRole('MARKET_OPERATIONS')).toBe('OPERATIONS');
    expect(teamForAccessRole('MERCHANT_OPERATIONS')).toBe('MERCHANT_OPERATIONS');
    expect(teamForAccessRole('CUSTOMER_SUPPORT')).toBeNull();
  });
  it('flags a request late only while it is still open or claimed', () => {
    const past = new Date(Date.now() - 1000);
    expect(isOverdue({ status: 'OPEN', dueAt: past })).toBe(true);
    expect(isOverdue({ status: 'ANSWERED', dueAt: past })).toBe(false);
    expect(dueAtFor('URGENT').getTime()).toBeLessThan(dueAtFor('LOW').getTime());
  });
});

describe('TeamRequestsService', () => {
  it('lets support raise a request: note for staff, one customer-visible escalation, admins alerted, audited', async () => {
    const { svc, prisma, gateway } = make();
    await svc.create(support, 'c1', { team: 'OPERATIONS', subject: 'Rider offline', details: 'Customer waiting 30 min', linkType: 'ORDER', linkId: 'o9' });
    const texts = prisma.supportMessage.create.mock.calls.map((c: any) => [c[0].data.sender, c[0].data.text]);
    expect(texts).toContainEqual(['system', 'ESCALATED']);
    expect(texts.some((t: string[]) => t[0] === 'note' && t[1].startsWith('Asked Operations'))).toBe(true);
    expect(gateway.sendToAdmins).toHaveBeenCalledWith('team-request:new', expect.objectContaining({ team: 'OPERATIONS' }));
    expect(prisma.auditLog.create.mock.calls[0][0].data.action).toBe('TEAM_REQUEST_RAISED');
  });
  it('tells the customer about escalation only once', async () => {
    const { svc, prisma } = make();
    prisma.supportRequest.count.mockResolvedValue(1);
    await svc.create(support, 'c1', { team: 'FINANCE', subject: 'Refund check', details: 'Please check the payment' });
    expect(prisma.supportMessage.create.mock.calls.every((c: any) => c[0].data.text !== 'ESCALATED')).toBe(true);
  });
  it('only support or admin can raise; bad input is refused', async () => {
    const { svc } = make();
    await expect(svc.create(ops, 'c1', { team: 'FINANCE', subject: 'abc', details: 'hello there' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.create(support, 'c1', { team: 'NOPE', subject: 'abc', details: 'hello there' })).rejects.toThrow('INVALID_TEAM');
    await expect(svc.create(support, 'c1', { team: 'FINANCE', subject: '', details: 'hello there' })).rejects.toThrow('SUBJECT_REQUIRED');
    await expect(svc.create(support, 'c1', { team: 'FINANCE', subject: 'abc', details: 'hi' })).rejects.toThrow('DETAILS_REQUIRED');
  });
  it('only the right team can claim or answer, and a claim can be won only once', async () => {
    const { svc, prisma } = make();
    await expect(svc.claim(finance, 'r1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.answer(finance, 'r1', { resultType: 'FIXED', note: 'done done' })).rejects.toBeInstanceOf(ForbiddenException);
    prisma.supportRequest.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(svc.claim(ops, 'r1')).rejects.toThrow('ALREADY_TAKEN');
  });
  it('answering needs a valid result and a note, tells support, and leaves a staff note in the chat', async () => {
    const { svc, prisma, gateway } = make();
    await expect(svc.answer(ops, 'r1', { resultType: 'WHATEVER', note: 'long enough' })).rejects.toThrow('INVALID_RESULT');
    await expect(svc.answer(ops, 'r1', { resultType: 'FIXED', note: 'ok' })).rejects.toThrow('NOTE_REQUIRED');
    await svc.answer(ops, 'r1', { resultType: 'FIXED', note: 'Reassigned to another rider' });
    expect(gateway.sendToUser).toHaveBeenCalledWith('s1', 'team-request:answered', expect.anything());
    expect(prisma.supportMessage.create.mock.calls[0][0].data.sender).toBe('note');
  });
  it('support can close only an answered request', async () => {
    const { svc, prisma } = make();
    prisma.supportRequest.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(svc.close(support, 'r1')).rejects.toThrow('NOT_ANSWERED_YET');
    await expect(svc.close(ops, 'r1')).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('the team sees the whole case; support does not', async () => {
    const { svc } = make();
    const forTeam: any = await svc.detail(ops, 'r1');
    const forSupport: any = await svc.detail(support, 'r1');
    expect(forTeam.context).not.toBeNull();
    expect(forSupport.context).toBeNull();
  });
  it('a support follow-up on an answered request sends it back to the team', async () => {
    const { svc, prisma } = make({ id: 'r1', chatId: 'c1', team: 'OPERATIONS', status: 'ANSWERED', priority: 'NORMAL', subject: 's', details: 'd', createdById: 's1', dueAt: new Date(Date.now() + 1e6) });
    await svc.post(support, 'r1', 'Customer says still not fixed');
    expect(prisma.supportRequest.update.mock.calls[0][0].data.status).toBe('CLAIMED');
    expect(prisma.supportRequestMessage.create.mock.calls[0][0].data.side).toBe('SUPPORT');
  });
  it('another team cannot read or post to a request', async () => {
    const { svc } = make();
    await expect(svc.detail(finance, 'r1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.post(finance, 'r1', 'hello')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.post(ops, 'r1', '')).rejects.toBeInstanceOf(BadRequestException);
  });
});
