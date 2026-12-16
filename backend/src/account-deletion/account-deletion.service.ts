import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// Account deletion is a request that Operations works. Nobody (not even an admin) can delete an account
// unless a request for that account exists, any wallet balance has been paid out, and nothing is in progress.
export const OPEN_STATUSES = ['REQUESTED', 'PAYOUT_DONE'];
const ACTIVE_TRIP = ['REQUESTED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'];
const ACTIVE_ORDER = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'];
const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export type Staff = { userId: string; admin: boolean; accessRole: string };
// Support files and watches requests; only Operations (and admins) pay out and delete.
const canView = (s: Staff) => s.admin || ['OPERATIONS', 'CUSTOMER_SUPPORT'].includes(s.accessRole);
const canWork = (s: Staff) => s.admin || s.accessRole === 'OPERATIONS';

@Injectable()
export class AccountDeletionService {
  constructor(private prisma: PrismaService) {}

  private audit(actorId: string | null, action: string, id: string, after: unknown, before?: unknown) {
    return this.prisma.auditLog.create({ data: { actorId, action, entityType: 'ACCOUNT_DELETION', entityId: id, beforeJson: before ? JSON.stringify(before) : null, afterJson: JSON.stringify(after) } });
  }
  private async nameOf(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, select: { firstName: true, lastName: true } });
    return [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Staff';
  }

  // What stops this account being closed right now.
  async blockers(userId: string) {
    const [wallet, trips, orders, user] = await Promise.all([
      this.prisma.wallet.findUnique({ where: { userId } }),
      this.prisma.trip.count({ where: { customerId: userId, status: { in: ACTIVE_TRIP as any } } }),
      this.prisma.order.count({ where: { customerId: userId, status: { in: ACTIVE_ORDER as any } } }),
      this.prisma.user.findUnique({ where: { id: userId }, select: { role: true, status: true } }),
    ]);
    if (!user) throw new NotFoundException('User not found');
    return { balance: wallet?.balance ?? 0, activeTrips: trips, activeOrders: orders, role: user.role, status: user.status };
  }

  // ---------- the customer ----------
  async requestAsCustomer(userId: string, reason?: string) {
    const b = await this.blockers(userId);
    if (b.role !== 'CUSTOMER') throw new BadRequestException('Only customer accounts can be closed here. Open live chat and tell support.');
    if (b.status === 'BANNED') throw new BadRequestException('This account is already closed.');
    return this.create(userId, 'APP', null, reason);
  }

  async mine(userId: string) {
    const [request, b] = await Promise.all([
      this.prisma.accountDeletionRequest.findFirst({ where: { userId, status: { in: OPEN_STATUSES } }, orderBy: { createdAt: 'desc' } }),
      this.blockers(userId),
    ]);
    return { request: request ? this.publicView(request) : null, balance: b.balance, activeTrips: b.activeTrips, activeOrders: b.activeOrders };
  }

  async cancelMine(userId: string) {
    const open = await this.prisma.accountDeletionRequest.findFirst({ where: { userId, status: { in: OPEN_STATUSES } }, orderBy: { createdAt: 'desc' } });
    if (!open) throw new NotFoundException('You have no open deletion request.');
    if (open.status === 'PAYOUT_DONE') throw new BadRequestException('Your balance has already been paid out. Ask support if you want to keep the account.');
    await this.prisma.accountDeletionRequest.update({ where: { id: open.id }, data: { status: 'CANCELLED', note: 'Cancelled by the customer' } });
    await this.audit(userId, 'ACCOUNT_DELETION_CANCELLED', open.id, { by: 'customer' });
    return { cancelled: true };
  }

  // The customer never sees staff ids or internal notes.
  private publicView(r: any) {
    return { id: r.id, status: r.status, createdAt: r.createdAt, walletBalanceAtRequest: r.walletBalanceAtRequest, payoutAmount: r.payoutAmount, payoutAt: r.payoutAt };
  }

  // ---------- staff ----------
  who(user: { sub: string; role: string; accessRole?: string }): Staff {
    const admin = user.role === 'ADMIN';
    return { userId: user.sub, admin, accessRole: admin ? 'ADMIN' : user.accessRole || 'OPERATIONS' };
  }

  async createForCustomer(s: Staff, body: { userId?: string; reason?: string; chatId?: string }) {
    if (!canView(s)) throw new ForbiddenException('Only support or operations can file a deletion request');
    const userId = clean(body?.userId, 64);
    if (!userId) throw new BadRequestException('Choose the customer');
    const b = await this.blockers(userId);
    if (b.role !== 'CUSTOMER') throw new BadRequestException('Only customer accounts can be closed here');
    if (b.status === 'BANNED') throw new BadRequestException('This account is already closed');
    const reason = clean(body?.reason, 500) || 'Customer asked support to delete the account';
    return this.create(userId, 'SUPPORT', s.userId, reason, clean(body?.chatId, 64) || null);
  }

  private async create(userId: string, via: 'APP' | 'SUPPORT', staffId: string | null, reason?: string, chatId?: string | null) {
    const existing = await this.prisma.accountDeletionRequest.findFirst({ where: { userId, status: { in: OPEN_STATUSES } }, orderBy: { createdAt: 'desc' } });
    if (existing) return via === 'APP' ? this.publicView(existing) : existing;
    const b = await this.blockers(userId);
    const created = await this.prisma.accountDeletionRequest.create({
      data: { userId, requestedVia: via, requestedByStaffId: staffId, reason: clean(reason, 500) || null, walletBalanceAtRequest: b.balance, chatId: chatId ?? null },
    });
    await this.audit(staffId ?? userId, 'ACCOUNT_DELETION_REQUESTED', created.id, { via, balance: b.balance });
    return via === 'APP' ? this.publicView(created) : created;
  }

  async list(s: Staff, status?: string) {
    if (!canView(s)) throw new ForbiddenException('Not allowed');
    const where = status === 'ALL' ? {} : status ? { status } : { status: { in: OPEN_STATUSES } };
    const rows = await this.prisma.accountDeletionRequest.findMany({ where, orderBy: { createdAt: 'asc' }, take: 200 });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map(r => r.userId) } }, select: { id: true, firstName: true, lastName: true, phone: true, email: true } });
    const byId = new Map(users.map(u => [u.id, u]));
    return rows.map(r => ({ ...r, user: byId.get(r.userId) ?? null }));
  }

  async count(s: Staff) {
    if (!canView(s)) return { count: 0 };
    return { count: await this.prisma.accountDeletionRequest.count({ where: { status: { in: OPEN_STATUSES } } }) };
  }

  async detail(s: Staff, id: string) {
    if (!canView(s)) throw new ForbiddenException('Not allowed');
    const r = await this.prisma.accountDeletionRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Request not found');
    const [user, b] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: r.userId }, select: { id: true, firstName: true, lastName: true, phone: true, email: true, status: true, createdAt: true } }),
      this.blockers(r.userId),
    ]);
    return { ...r, user, balance: b.balance, activeTrips: b.activeTrips, activeOrders: b.activeOrders, canWork: canWork(s) };
  }

  private async open(id: string) {
    const r = await this.prisma.accountDeletionRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Request not found');
    if (!OPEN_STATUSES.includes(r.status)) throw new BadRequestException('This request is already closed');
    return r;
  }

  // Operations sends the customer's money (Eversend or mobile money) and records it here. Recording it
  // takes the wallet to zero in the ledger, so the balance can never be paid out twice.
  async recordPayout(s: Staff, id: string, body: { method?: string; reference?: string; phone?: string; note?: string }) {
    if (!canWork(s)) throw new ForbiddenException('Only operations can record a payout');
    const r = await this.open(id);
    const method = clean(body?.method, 40), reference = clean(body?.reference, 120), phone = clean(body?.phone, 30);
    if (!method) throw new BadRequestException('Say how the money was sent (for example Eversend or MTN MoMo)');
    if (reference.length < 3) throw new BadRequestException('Enter the transfer reference as proof of payment');
    const name = await this.nameOf(s.userId);
    const done = await this.prisma.$transaction(async tx => {
      const wallet = await tx.wallet.findUnique({ where: { userId: r.userId } });
      const amount = wallet?.balance ?? 0;
      if (!wallet || amount <= 0) throw new BadRequestException('This wallet has nothing to pay out');
      await tx.wallet.update({ where: { id: wallet.id }, data: { balance: 0 } });
      await tx.walletTransaction.create({ data: { walletId: wallet.id, amount: -amount, balanceBefore: amount, balanceAfter: 0, reference: r.id, description: 'Account closure payout', status: 'COMPLETED' as any } });
      return tx.accountDeletionRequest.update({
        where: { id: r.id },
        data: { status: 'PAYOUT_DONE', payoutAmount: amount, payoutMethod: method, payoutReference: reference, payoutPhone: phone || null, payoutAt: new Date(), payoutByStaffId: s.userId, handledByStaffId: s.userId, handledByName: name, note: clean(body?.note, 500) || r.note },
      });
    });
    await this.audit(s.userId, 'ACCOUNT_DELETION_PAYOUT', r.id, { amount: done.payoutAmount, method, reference });
    return done;
  }

  async reject(s: Staff, id: string, body: { note?: string }) {
    if (!canWork(s)) throw new ForbiddenException('Only operations can close a request');
    const r = await this.open(id);
    if (r.status === 'PAYOUT_DONE') throw new BadRequestException('The balance was already paid out, so this request can only be completed');
    const note = clean(body?.note, 500);
    if (note.length < 5) throw new BadRequestException('Write why the request is being turned down');
    const name = await this.nameOf(s.userId);
    const done = await this.prisma.accountDeletionRequest.update({ where: { id }, data: { status: 'REJECTED', note, handledByStaffId: s.userId, handledByName: name } });
    await this.audit(s.userId, 'ACCOUNT_DELETION_REJECTED', id, { note });
    return done;
  }

  // The only way an account is deleted. Personal details are anonymised and sign-in is blocked; ride, order and
  // payment records stay, as the law requires.
  async complete(s: Staff, id: string) {
    if (!canWork(s)) throw new ForbiddenException('Only operations can delete an account');
    const r = await this.open(id);
    const b = await this.blockers(r.userId);
    if (b.status === 'BANNED') throw new BadRequestException('This account is already closed');
    if (b.balance > 0) throw new BadRequestException('PAYOUT_REQUIRED: the wallet still has a balance. Pay it out and record the payout first.');
    if (b.activeTrips > 0 || b.activeOrders > 0) throw new BadRequestException('The customer has a ride or order in progress. Wait until it finishes.');
    const name = await this.nameOf(s.userId);
    await this.prisma.$transaction([
      this.prisma.savedPlace.deleteMany({ where: { userId: r.userId } }),
      this.prisma.pushToken.deleteMany({ where: { userId: r.userId } }),
      this.prisma.user.update({
        where: { id: r.userId },
        data: { phone: `deleted-${r.userId}`, email: null, googleId: null, password: null, firstName: 'Deleted', lastName: 'User', status: 'BANNED' },
      }),
      this.prisma.accountDeletionRequest.update({ where: { id }, data: { status: 'COMPLETED', completedAt: new Date(), handledByStaffId: s.userId, handledByName: name } }),
    ]);
    await this.audit(s.userId, 'ACCOUNT_DELETED', id, { userId: r.userId });
    return { deleted: true };
  }
}
