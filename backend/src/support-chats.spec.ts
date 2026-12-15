jest.mock('@nestjs/schedule', () => ({ Interval: () => () => undefined }));
import { AdminSupportChatsController, CustomerSupportChatsController } from './support-chats.controller';

const email = { send: jest.fn().mockResolvedValue(true) };
function prismaFor(role: string, existing: any = null) {
  const prisma: any = {
    user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', role, status: 'ACTIVE', firstName: 'Aline' }) },
    supportChat: {
      findFirst: jest.fn().mockResolvedValue(existing), findUnique: jest.fn().mockResolvedValue({ id: 'c1', status: 'open', assignedStaffId: null }),
      create: jest.fn().mockResolvedValue({ id: 'c1' }), update: jest.fn().mockResolvedValue({ id: 'c1' }), findMany: jest.fn().mockResolvedValue([]),
    },
    supportMessage: { create: jest.fn() },
  };
  prisma.$transaction = (run: any) => run(prisma);
  return prisma;
}
const intake = { topic: 'ACCOUNT', details: 'I cannot sign in', name: 'Eric U', phone: '+250 788 000 111', email: 'eric@example.com' };
const me = { sub: 'u1' } as any;

describe('support chat', () => {
  beforeEach(() => email.send.mockClear());

  it.each(['CUSTOMER', 'MERCHANT', 'DRIVER'])('%s can start a chat with contact details', async role => {
    const prisma = prismaFor(role);
    await new CustomerSupportChatsController(prisma, email as any).open(me, intake);
    expect(prisma.supportChat.create.mock.calls[0][0].data).toMatchObject({ userId: 'u1', category: 'ACCOUNT', contactName: 'Eric U', contactPhone: '+250 788 000 111', contactEmail: 'eric@example.com' });
    expect(email.send).not.toHaveBeenCalled();
  });

  it.each(['name', 'phone', 'email', 'details', 'topic'])('will not start a chat without %s', async field => {
    const prisma = prismaFor('CUSTOMER');
    await expect(new CustomerSupportChatsController(prisma, email as any).open(me, { ...intake, [field]: '' })).rejects.toThrow();
    expect(prisma.supportChat.create).not.toHaveBeenCalled();
  });

  it('sends a technical problem straight to the tech queue', async () => {
    const prisma = prismaFor('MERCHANT');
    await new CustomerSupportChatsController(prisma, email as any).open(me, { ...intake, topic: 'TECHNICAL' });
    expect(prisma.supportChat.create.mock.calls[0][0].data.escalatedAt).toBeInstanceOf(Date);
    expect(email.send).toHaveBeenCalledTimes(1);
  });

  it('never loads staff notes or escalation notes for the person chatting', async () => {
    const prisma = prismaFor('MERCHANT');
    await new CustomerSupportChatsController(prisma, email as any).mine(me);
    const { select } = prisma.supportChat.findMany.mock.calls[0][0];
    expect(select.messages.where.sender.in).toEqual(['customer', 'staff', 'system']);
    expect(select).not.toHaveProperty('escalationNote');
  });

  it('tells the person who was assigned and signs the reply', async () => {
    const prisma = prismaFor('ADMIN');
    await new AdminSupportChatsController(prisma, email as any, { slaConfig: async () => ({}), decorate: (c: any) => c } as any).send(me, 'c1', { text: 'Hello' });
    expect(prisma.supportMessage.create.mock.calls.map((c: any) => [c[0].data.sender, c[0].data.authorName])).toEqual([['system', 'Aline'], ['staff', 'Aline']]);
  });

  it('counts only unanswered, unopened chats', async () => {
    const prisma = prismaFor('ADMIN');
    const at = new Date('2026-01-02');
    prisma.supportChat.findMany.mockResolvedValue([
      { lastCustomerMessageAt: at, lastStaffReadAt: null, lastStaffMessageAt: null },
      { lastCustomerMessageAt: at, lastStaffReadAt: new Date('2026-01-03'), lastStaffMessageAt: null },
    ]);
    await expect(new AdminSupportChatsController(prisma, email as any, { slaConfig: async () => ({}), decorate: (c: any) => c } as any).unreadCount()).resolves.toEqual({ count: 1 });
  });
});
