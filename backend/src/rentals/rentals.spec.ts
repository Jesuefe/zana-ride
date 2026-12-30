jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: { EVERY_MINUTE: '* * * * *' } }));
import { BadRequestException } from '@nestjs/common';
import { RentalsService } from './rentals.service';
import { RENTAL, cancelSettlement, overlaps, parseRange, quote, rentalDays, resolveSplit } from './rentals.util';

const D = (s: string) => new Date(s);

describe('rental rules', () => {
  it('counts a part-day as a full day, minimum one', () => {
    expect(rentalDays(D('2027-01-02T09:00:00Z'), D('2027-01-05T09:00:00Z'))).toBe(3);
    expect(rentalDays(D('2027-01-02T09:00:00Z'), D('2027-01-05T10:00:00Z'))).toBe(4);
    expect(rentalDays(D('2027-01-02T09:00:00Z'), D('2027-01-02T12:00:00Z'))).toBe(1);
  });

  it('prices a self-drive rental with a 30% refundable deposit and 15% commission', () => {
    const q = quote({ pricePerDay: 70_000, driverPerDay: 15_000 }, D('2027-01-02T09:00:00Z'), D('2027-01-05T09:00:00Z'), false);
    expect(q).toMatchObject({ days: 3, rentalPrice: 210_000, depositAmount: 63_000, commissionAmount: 31_500, driverPerDay: 0 });
  });

  it('adds the driver fee per day when a driver is chosen', () => {
    const q = quote({ pricePerDay: 70_000, driverPerDay: 15_000 }, D('2027-01-02T09:00:00Z'), D('2027-01-05T09:00:00Z'), true);
    expect(q.rentalPrice).toBe(255_000);
    expect(q.depositAmount).toBe(76_500);
  });

  it('ignores the driver fee when the shop does not offer a driver', () => {
    const q = quote({ pricePerDay: 50_000, driverPerDay: null }, D('2027-01-02T09:00:00Z'), D('2027-01-03T09:00:00Z'), true);
    expect(q.rentalPrice).toBe(50_000);
  });

  it('treats touching ranges as not overlapping', () => {
    expect(overlaps(D('2027-01-02T00:00:00Z'), D('2027-01-05T00:00:00Z'), D('2027-01-05T00:00:00Z'), D('2027-01-07T00:00:00Z'))).toBe(false);
    expect(overlaps(D('2027-01-02T00:00:00Z'), D('2027-01-05T00:00:01Z'), D('2027-01-05T00:00:00Z'), D('2027-01-07T00:00:00Z'))).toBe(true);
  });

  it('refunds everything when cancelling a day or more ahead, else the shop keeps one day of rent', () => {
    const base = { depositAmount: 63_000, pricePerDay: 70_000, startAt: D('2027-01-02T09:00:00Z') };
    expect(cancelSettlement({ ...base, now: D('2026-12-31T09:00:00Z') })).toEqual({ refund: 63_000, toShop: 0 });
    expect(cancelSettlement({ ...base, now: D('2027-01-02T00:00:00Z') })).toEqual({ refund: 0, toShop: 63_000 });
    expect(cancelSettlement({ depositAmount: 63_000, pricePerDay: 40_000, startAt: D('2027-01-02T09:00:00Z'), now: D('2027-01-02T00:00:00Z') })).toEqual({ refund: 23_000, toShop: 40_000 });
  });

  it('splits a disputed deposit and refuses impossible amounts', () => {
    expect(resolveSplit(63_000, 40_000)).toEqual({ refund: 40_000, toShop: 23_000 });
    expect(resolveSplit(63_000, 63_001)).toBeNull();
    expect(resolveSplit(63_000, -1)).toBeNull();
    expect(resolveSplit(63_000, 1.5)).toBeNull();
  });

  it('only accepts sensible date ranges', () => {
    const now = D('2027-01-01T00:00:00Z');
    expect(parseRange('2027-01-02T09:00:00Z', '2027-01-05T09:00:00Z', now)).not.toBeNull();
    expect(parseRange('2027-01-05T09:00:00Z', '2027-01-02T09:00:00Z', now)).toBeNull();
    expect(parseRange('2026-12-01T09:00:00Z', '2027-01-02T09:00:00Z', now)).toBeNull();
    expect(parseRange('nope', '2027-01-02T09:00:00Z', now)).toBeNull();
    expect(parseRange('2027-01-02T09:00:00Z', '2027-03-20T09:00:00Z', now)).toBeNull();
    expect(RENTAL.MAX_DAYS).toBe(30);
  });
});

describe('RentalsService money moves', () => {
  const booking = { id: 'b1', customerId: 'c1', status: 'ACCEPTED', depositAmount: 63_000, payBy: new Date(Date.now() + 600_000), merchant: { userId: 'm1' }, car: { make: 'Toyota', model: 'RAV4' } };
  function make(tx: any) {
    const prisma: any = { $transaction: (fn: any) => fn(tx), rentalBooking: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) } };
    return new RentalsService(prisma, { sendToUser: jest.fn() } as any, {} as any, undefined);
  }

  it('refuses the deposit when the wallet is short and says how much is missing', async () => {
    const tx: any = {
      rentalBooking: { findFirst: jest.fn().mockResolvedValue(booking), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      wallet: {
        upsert: jest.fn().mockResolvedValue({ id: 'w1', balance: 20_000 }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUnique: jest.fn().mockResolvedValue({ id: 'w1', balance: 20_000 }),
      },
      walletTransaction: { create: jest.fn() },
    };
    const svc = make(tx);
    await expect(svc.payDeposit('c1', 'b1')).rejects.toMatchObject({ response: { message: 'INSUFFICIENT_BALANCE', needed: 43_000 } });
    expect(tx.walletTransaction.create).not.toHaveBeenCalled();
  });

  it('does not charge twice when the deposit is already paid', async () => {
    const tx: any = {
      rentalBooking: { findFirst: jest.fn().mockResolvedValue({ ...booking, status: 'DEPOSIT_PAID' }), updateMany: jest.fn() },
      wallet: { upsert: jest.fn(), updateMany: jest.fn() },
      walletTransaction: { create: jest.fn() },
    };
    const svc = make(tx);
    jest.spyOn(svc, 'myBooking').mockResolvedValue({} as any);
    await svc.payDeposit('c1', 'b1');
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
    expect(tx.walletTransaction.create).not.toHaveBeenCalled();
  });

  it('charges the deposit once and records it against the booking', async () => {
    const tx: any = {
      rentalBooking: { findFirst: jest.fn().mockResolvedValue(booking), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      wallet: {
        upsert: jest.fn().mockResolvedValue({ id: 'w1', balance: 100_000 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ id: 'w1', balance: 37_000 }),
      },
      walletTransaction: { create: jest.fn() },
    };
    const svc = make(tx);
    jest.spyOn(svc, 'myBooking').mockResolvedValue({} as any);
    await svc.payDeposit('c1', 'b1');
    expect(tx.walletTransaction.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ amount: -63_000, reference: 'RENTAL_DEPOSIT:b1' }) }));
  });

  it('lets lapsed requests and unpaid acceptances expire', async () => {
    const svc = make({});
    const r = await svc.expireStale(new Date());
    expect(r).toEqual({ requests: 2, unpaid: 2 });
  });

  it('rejects a bad refund amount in a dispute ruling', async () => {
    const tx: any = {
      rentalBooking: { findUnique: jest.fn().mockResolvedValue({ id: 'b1', status: 'DISPUTED', depositAmount: 63_000, merchant: { userId: 'm1' }, customerId: 'c1', merchantId: 'x', commissionAmount: 0 }), updateMany: jest.fn() },
    };
    const svc = make(tx);
    await expect(svc.adminResolve({ userId: 'a', admin: true, accessRole: 'ADMIN' }, 'b1', { refundToCustomer: 999_999, note: 'checked photos' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.rentalBooking.updateMany).not.toHaveBeenCalled();
  });
});
