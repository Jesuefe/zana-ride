jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AccountDeletionService, Staff } from './account-deletion.service';

const ops: Staff = { userId: 'o1', admin: false, accessRole: 'OPERATIONS' };
const support: Staff = { userId: 's1', admin: false, accessRole: 'CUSTOMER_SUPPORT' };
const finance: Staff = { userId: 'f1', admin: false, accessRole: 'FINANCE' };
const admin: Staff = { userId: 'a1', admin: true, accessRole: 'ADMIN' };

function make(over: { balance?: number; request?: any; trips?: number; userStatus?: string } = {}) {
  const request = over.request === undefined ? { id: 'r1', userId: 'cust', status: 'REQUESTED' } : over.request;
  const prisma: any = {
    accountDeletionRequest: {
      findUnique: jest.fn(async () => request), findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => ({ id: 'r1', status: 'REQUESTED', ...data })),
      update: jest.fn(async ({ data }: any) => ({ ...request, ...data })),
    },
    wallet: { findUnique: jest.fn(async () => ({ id: 'w1', balance: over.balance ?? 0 })), update: jest.fn(async () => ({})) },
    walletTransaction: { create: jest.fn(async () => ({})) },
    trip: { count: jest.fn(async () => over.trips ?? 0) }, order: { count: jest.fn(async () => 0) },
    user: { findUnique: jest.fn(async () => ({ role: 'CUSTOMER', status: over.userStatus ?? 'ACTIVE', firstName: 'Op', lastName: 'S' })), update: jest.fn(async () => ({})) },
    savedPlace: { deleteMany: jest.fn(async () => ({})) }, pushToken: { deleteMany: jest.fn(async () => ({})) },
    auditLog: { create: jest.fn(async () => ({})) },
    $transaction: jest.fn(async (arg: any) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg))),
  };
  return { svc: new AccountDeletionService(prisma), prisma };
}

describe('account deletion', () => {
  it('cannot delete an account with no request', async () => {
    const { svc, prisma } = make({ request: null });
    await expect(svc.complete(ops, 'nope')).rejects.toThrow('Request not found');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('cannot delete while the wallet still has a balance', async () => {
    const { svc, prisma } = make({ balance: 5000 });
    await expect(svc.complete(ops, 'r1')).rejects.toThrow(/PAYOUT_REQUIRED/);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('cannot delete during a ride in progress', async () => {
    const { svc } = make({ trips: 1 });
    await expect(svc.complete(ops, 'r1')).rejects.toThrow(BadRequestException);
  });

  it('cannot reopen a request that is already closed', async () => {
    const { svc } = make({ request: { id: 'r1', userId: 'cust', status: 'COMPLETED' } });
    await expect(svc.complete(ops, 'r1')).rejects.toThrow('already closed');
  });

  it('deletes an empty account for an open request, keeping records', async () => {
    const { svc, prisma } = make({ balance: 0 });
    await expect(svc.complete(ops, 'r1')).resolves.toEqual({ deleted: true });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'BANNED', email: null, password: null }) }));
    expect(prisma.accountDeletionRequest.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }));
  });

  it('only operations and admins can delete or pay out; support and finance cannot', async () => {
    const { svc } = make({ balance: 0 });
    await expect(svc.complete(support, 'r1')).rejects.toThrow(ForbiddenException);
    await expect(svc.complete(finance, 'r1')).rejects.toThrow(ForbiddenException);
    await expect(svc.recordPayout(support, 'r1', { method: 'Eversend', reference: 'REF123' })).rejects.toThrow(ForbiddenException);
    await expect(svc.complete(admin, 'r1')).resolves.toEqual({ deleted: true });
  });

  it('payout needs a method and a reference, then zeroes the wallet once', async () => {
    const { svc, prisma } = make({ balance: 7000 });
    await expect(svc.recordPayout(ops, 'r1', { method: '', reference: 'REF123' })).rejects.toThrow(BadRequestException);
    await expect(svc.recordPayout(ops, 'r1', { method: 'Eversend', reference: 'x' })).rejects.toThrow(BadRequestException);
    const done = await svc.recordPayout(ops, 'r1', { method: 'Eversend', reference: 'REF-123' });
    expect(done.status).toBe('PAYOUT_DONE');
    expect(done.payoutAmount).toBe(7000);
    expect(prisma.wallet.update).toHaveBeenCalledWith(expect.objectContaining({ data: { balance: 0 } }));
    expect(prisma.walletTransaction.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ amount: -7000, balanceAfter: 0 }) }));
  });

  it('a customer request records the balance so support can see it', async () => {
    const { svc, prisma } = make({ balance: 3000 });
    const r: any = await svc.requestAsCustomer('cust', 'leaving');
    expect(prisma.accountDeletionRequest.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ walletBalanceAtRequest: 3000, requestedVia: 'APP' }) }));
    expect(r.requestedByStaffId).toBeUndefined();
  });
});
