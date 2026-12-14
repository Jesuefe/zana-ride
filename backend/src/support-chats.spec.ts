import { AdminSupportChatsController, CustomerSupportChatsController } from './support-chats.controller';

function prismaFor(role: string) {
  return {
    user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', role, status: 'ACTIVE' }) },
    supportChat: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 'c1' }), findMany: jest.fn().mockResolvedValue([]) },
  } as any;
}

describe('support chat for every app', () => {
  it.each([['MERCHANT', 'MERCHANT'], ['DRIVER', 'DRIVER'], ['CUSTOMER', 'GENERAL']])('%s can open a chat', async (role, category) => {
    const prisma = prismaFor(role);
    await new CustomerSupportChatsController(prisma).openOrCreate({ sub: 'u1' } as any);
    expect(prisma.supportChat.create.mock.calls[0][0].data).toEqual({ userId: 'u1', category });
  });

  it('never loads staff notes for the person chatting', async () => {
    const prisma = prismaFor('MERCHANT');
    await new CustomerSupportChatsController(prisma).mine({ sub: 'u1' } as any);
    expect(prisma.supportChat.findMany.mock.calls[0][0].include.messages.where).toEqual({ sender: { in: ['customer', 'staff'] } });
  });

  it('counts only unanswered, unopened chats', async () => {
    const prisma = prismaFor('ADMIN');
    const at = new Date('2026-01-02');
    prisma.supportChat.findMany.mockResolvedValue([
      { lastCustomerMessageAt: at, lastStaffReadAt: null, lastStaffMessageAt: null },
      { lastCustomerMessageAt: at, lastStaffReadAt: new Date('2026-01-03'), lastStaffMessageAt: null },
    ]);
    await expect(new AdminSupportChatsController(prisma).unreadCount()).resolves.toEqual({ count: 1 });
  });
});
