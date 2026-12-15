jest.mock('@nestjs/schedule', () => ({ Interval: () => () => undefined }));
import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { SupportCrmService } from './support-crm.service';
import { DEFAULT_SLA, ladderTarget, slaOf } from './support-sla';

const min = (n: number) => new Date(Date.now() - n * 60000);
const chat = (over: any = {}) => ({ createdAt: min(0), priority: 'NORMAL', status: 'open', firstResponseAt: null, lastCustomerMessageAt: min(0), lastStaffMessageAt: null, ...over });

describe('service targets and ladder', () => {
  it('does not escalate a fresh conversation', () => expect(ladderTarget(chat(), DEFAULT_SLA)).toBe(0));
  it('level 1 when nobody has answered within the first-response target', () => expect(ladderTarget(chat({ createdAt: min(61) }), DEFAULT_SLA)).toBe(1));
  it('level 2 when it is twice the target with no answer', () => expect(ladderTarget(chat({ createdAt: min(125) }), DEFAULT_SLA)).toBe(2));
  it('urgent targets are tighter', () => expect(ladderTarget(chat({ priority: 'URGENT', createdAt: min(6) }), DEFAULT_SLA)).toBe(1));
  it('answered conversations are not escalated just for being old', () => expect(ladderTarget(chat({ createdAt: min(600), firstResponseAt: min(590), lastStaffMessageAt: min(590), lastCustomerMessageAt: min(595) }), DEFAULT_SLA)).toBe(0));
  it('a customer left waiting after an answer reaches level 1', () => expect(ladderTarget(chat({ createdAt: min(300), firstResponseAt: min(290), lastStaffMessageAt: min(290), lastCustomerMessageAt: min(130) }), DEFAULT_SLA)).toBe(1));
  it('resolved conversations are never escalated', () => expect(ladderTarget(chat({ status: 'completed', createdAt: min(5000) }), DEFAULT_SLA)).toBe(0));
  it('reports breached and due-soon states', () => {
    expect(slaOf(chat({ createdAt: min(70) }), DEFAULT_SLA).frtState).toBe('BREACHED');
    expect(slaOf(chat({ createdAt: min(50) }), DEFAULT_SLA).frtState).toBe('DUE_SOON');
    expect(slaOf(chat({ createdAt: min(5), firstResponseAt: min(2) }), DEFAULT_SLA).frtState).toBe('MET');
  });
});

function make(over: any = {}) {
  const prisma: any = {
    supportAgent: { findUnique: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    supportChat: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
    supportEscalation: { create: jest.fn() }, supportMessage: { create: jest.fn() },
    supportConfig: { findUnique: jest.fn().mockResolvedValue(null) },
    user: { findUnique: jest.fn().mockResolvedValue({ firstName: 'Aline' }), findFirst: jest.fn().mockResolvedValue({ id: 's2' }), findMany: jest.fn().mockResolvedValue([]) },
    auditLog: { create: jest.fn() }, $transaction: jest.fn(async (fn: any) => (typeof fn === 'function' ? fn(prisma) : Promise.all(fn))),
    ...over,
  };
  const gateway: any = { sendToUser: jest.fn() }; const email: any = { send: jest.fn().mockResolvedValue(true) };
  return { svc: new SupportCrmService(prisma, gateway, email), prisma };
}

describe('support CRM rules', () => {
  it('staff without a record work as agents; admins are managers', async () => {
    const { svc } = make();
    expect((await svc.agent({ sub: 'x', role: 'STAFF' })).role).toBe('AGENT');
    expect((await svc.agent({ sub: 'x', role: 'ADMIN' })).role).toBe('MANAGER');
  });
  it('switched-off agents are refused', async () => {
    const { svc } = make({ supportAgent: { findUnique: jest.fn().mockResolvedValue({ role: 'AGENT', active: false }) } });
    await expect(svc.agent({ sub: 'x', role: 'STAFF' })).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('an agent can escalate to a supervisor but not to management', async () => {
    const { svc, prisma } = make();
    prisma.supportChat.findUnique.mockResolvedValue({ id: 'c', status: 'open', escalationLevel: 0, slaBreachedAt: null });
    await expect(svc.escalate({ userId: 'a', role: 'AGENT' }, 'c', { level: 2, reason: 'angry customer' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.escalate({ userId: 'a', role: 'AGENT' }, 'c', { level: 1, reason: '' })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('only a manager lowers a management escalation; agents cannot lower any', async () => {
    const { svc, prisma } = make();
    prisma.supportChat.findUnique.mockResolvedValue({ id: 'c', escalationLevel: 2 });
    await expect(svc.deescalate({ userId: 's', role: 'SUPERVISOR' }, 'c', 'handled')).rejects.toBeInstanceOf(ForbiddenException);
    prisma.supportChat.findUnique.mockResolvedValue({ id: 'c', escalationLevel: 1 });
    await expect(svc.deescalate({ userId: 'a', role: 'AGENT' }, 'c', 'handled')).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('an agent cannot assign a conversation to someone else', async () => {
    const { svc, prisma } = make();
    prisma.supportChat.findUnique.mockResolvedValue({ id: 'c', assignedStaffId: null, status: 'open' });
    await expect(svc.assign({ userId: 'a', role: 'AGENT' }, 'c', 's2')).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('the sweep escalates overdue conversations, records it, and never completes anything', async () => {
    const { svc, prisma } = make();
    prisma.supportChat.findMany.mockResolvedValue([{ id: 'c', createdAt: min(70), priority: 'NORMAL', status: 'open', firstResponseAt: null, lastCustomerMessageAt: min(70), lastStaffMessageAt: null, escalationLevel: 0, slaBreachedAt: null }]);
    await svc.sweep();
    expect(prisma.supportEscalation.create).toHaveBeenCalledWith({ data: expect.objectContaining({ chatId: 'c', level: 1, automatic: true }) });
    expect(JSON.stringify(prisma.supportChat.update.mock.calls)).not.toContain('completed');
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });
  it('ratings need a resolved conversation, a 1-5 score, and only once', async () => {
    const { svc, prisma } = make();
    await expect(svc.rate('u', 'c', { score: 9 })).rejects.toBeInstanceOf(BadRequestException);
    prisma.supportChat.findFirst = jest.fn().mockResolvedValue({ id: 'c', status: 'open', csatScore: null });
    await expect(svc.rate('u', 'c', { score: 5 })).rejects.toBeInstanceOf(BadRequestException);
    prisma.supportChat.findFirst = jest.fn().mockResolvedValue({ id: 'c', status: 'completed', csatScore: 4 });
    await expect(svc.rate('u', 'c', { score: 5 })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('service targets must keep first response shorter than resolution', async () => {
    const { svc } = make();
    await expect(svc.setSlaConfig({ userId: 'm', role: 'MANAGER' }, { frtMinutes: { NORMAL: 3000 } })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.setSlaConfig({ userId: 's', role: 'SUPERVISOR' }, {})).rejects.toBeInstanceOf(ForbiddenException);
  });
});
