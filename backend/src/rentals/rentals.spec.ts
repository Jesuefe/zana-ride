jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: { EVERY_MINUTE: '* * * * *' } }));
import { BadRequestException } from '@nestjs/common';
import { RentalsService } from './rentals.service';
import { RENTAL, cancelSettlement, overlaps, parseRange, quote, rentalDays, resolveSplit, totalDue } from './rentals.util';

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

  it('refunds everything when cancelling a day or more ahead, else the shop keeps one day of rent minus Zana\'s share', () => {
    const base = { rentalPrice: 210_000, depositAmount: 63_000, pricePerDay: 70_000, startAt: D('2027-01-02T09:00:00Z') };
    expect(cancelSettlement({ ...base, now: D('2026-12-31T09:00:00Z') })).toEqual({ refund: 273_000, toShop: 0, shopNet: 0, commission: 0 });
    expect(cancelSettlement({ ...base, now: D('2027-01-02T00:00:00Z') })).toEqual({ refund: 203_000, toShop: 70_000, shopNet: 59_500, commission: 10_500 });
    // a one-day rental never costs more than the rental price
    expect(cancelSettlement({ rentalPrice: 50_000, depositAmount: 15_000, pricePerDay: 70_000, startAt: D('2027-01-02T09:00:00Z'), now: D('2027-01-02T00:00:00Z') }).toShop).toBe(50_000);
  });

  it('adds the deposit to the rental price for the total the rider pays', () => {
    expect(totalDue({ rentalPrice: 560_000, depositAmount: 168_000 })).toBe(728_000);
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
  const booking: any = { id: 'b1', customerId: 'c1', merchantId: 'm9', status: 'ACCEPTED', rentalPrice: 210_000, depositAmount: 63_000, commissionAmount: 31_500, payBy: new Date(Date.now() + 600_000), updatedAt: new Date(), payState: null, payRef: null, payPhone: null, merchant: { userId: 'm1' }, car: { make: 'Toyota', model: 'RAV4' } };
  const control: any = { getConfig: jest.fn().mockResolvedValue({ topupRefundFee: 300, topupRefundPercent: 0 }) };
  function make(prisma: any, eversend: any = {}) {
    const p: any = { $transaction: (fn: any) => fn(prisma), rentalBooking: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) }, ...prisma };
    return new RentalsService(p, { sendToUser: jest.fn() } as any, {} as any, eversend, control, undefined);
  }

  it('collects the whole total (rental plus deposit) from the mobile money number', async () => {
    const prisma: any = { rentalBooking: { findFirst: jest.fn().mockResolvedValue(booking), update: jest.fn() } };
    const eversend: any = { collectionFee: jest.fn().mockResolvedValue({ charges: 8_736, totalToPay: 281_736 }), cashin: jest.fn().mockResolvedValue({ ref: 'E1' }) };
    const svc = make(prisma, eversend);
    const out = await svc.startPayment('c1', 'b1', { phone: '0788123456' });
    // Zana collects exactly the total; the rider's debit carries the fee on top, recorded separately.
    expect(eversend.cashin).toHaveBeenCalledWith('0788123456', 273_000, expect.any(String), undefined);
    expect(prisma.rentalBooking.update).toHaveBeenCalledWith({ where: { id: 'b1' }, data: { payPhone: '0788123456', payRef: 'E1', payState: 'PENDING', payFee: 8_736 } });
    expect(out).toEqual({ status: 'pending', ref: 'E1' });
  });

  it('asks for the confirmation code when the provider wants one', async () => {
    const prisma: any = { rentalBooking: { findFirst: jest.fn().mockResolvedValue(booking), update: jest.fn() } };
    const err = new Error('otp');
    const eversend: any = { collectionFee: jest.fn().mockResolvedValue({ charges: 1, totalToPay: 2 }), cashin: jest.fn().mockRejectedValue(err), isOtpRequired: () => true, requestCollectionOtp: jest.fn().mockResolvedValue({ pinId: 'P1' }) };
    const out = await make(prisma, eversend).startPayment('c1', 'b1', { phone: '0788123456' });
    expect(out).toEqual({ otpRequired: true, pinId: 'P1', status: 'otp_required' });
    expect(prisma.rentalBooking.update).not.toHaveBeenCalled();
  });

  it('does not start a second prompt while the first one is still waiting', async () => {
    const waiting = { ...booking, payState: 'PENDING', payRef: 'E1', updatedAt: new Date() };
    const prisma: any = { rentalBooking: { findFirst: jest.fn().mockResolvedValue(waiting), update: jest.fn() } };
    const eversend: any = { getTransaction: jest.fn().mockResolvedValue({ status: 'pending' }), cashin: jest.fn() };
    const out = await make(prisma, eversend).startPayment('c1', 'b1', { phone: '0788123456' });
    expect(out).toEqual({ status: 'pending', ref: 'E1' });
    expect(eversend.cashin).not.toHaveBeenCalled();
  });

  it('quotes the mobile money fee as its own line on top of the total', async () => {
    const prisma: any = { rentalBooking: { findFirst: jest.fn().mockResolvedValue(booking) }, wallet: { findUnique: jest.fn().mockResolvedValue({ balance: 300_000 }) } };
    const eversend: any = { collectionFee: jest.fn().mockResolvedValue({ charges: 8_736, totalToPay: 281_735.2 }) };
    expect(await make(prisma, eversend).payQuote('c1', 'b1')).toEqual({ rentalPrice: 210_000, depositAmount: 63_000, fee: 8_736, total: 281_736, wallet: { balance: 300_000, charge: 0, total: 273_000, enough: true }, momoUnavailable: false });
  });

  it('refuses to start a payment when the booking is not waiting for one', async () => {
    const prisma: any = { rentalBooking: { findFirst: jest.fn().mockResolvedValue({ ...booking, status: 'REQUESTED' }) } };
    await expect(make(prisma, {}).startPayment('c1', 'b1', { phone: '0788123456' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('marks the booking paid once the provider confirms, and tells the shop', async () => {
    const pending = { ...booking, payState: 'PENDING', payRef: 'E1', payPhone: '0788123456' };
    const prisma: any = {
      rentalBooking: { findFirst: jest.fn().mockResolvedValue(pending), updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue(pending) },
    };
    const svc = make(prisma, { getTransaction: jest.fn().mockResolvedValue({ status: '' }) });
    expect(await svc.paymentStatus('c1', 'b1')).toEqual({ status: 'paid' });
    expect(prisma.rentalBooking.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ payState: 'PAID', paidAmount: 273_000 }) }));
    expect(prisma.rentalBooking.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'DEPOSIT_PAID' }) }));
  });

  it('sends everything back when the payment lands after the request already expired', async () => {
    const pending = { ...booking, status: 'EXPIRED', payState: 'PENDING', payRef: 'E1', payPhone: '0788123456', payFee: 8_736 };
    const upsert = jest.fn().mockResolvedValue({ id: 'r1', status: 'PENDING' });
    const prisma: any = {
      rentalBooking: { findFirst: jest.fn().mockResolvedValue(pending), updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }) },
      rentalRefund: { upsert, updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const svc = make(prisma, { getTransaction: jest.fn().mockResolvedValue({ status: '' }) });
    await svc.paymentStatus('c1', 'b1');
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ kind: 'LATE_PAYMENT', amount: 281_736, fee: 0, phone: '0788123456' }) }));
  });

  it('on hand-over pays the shop its share once and keeps Zana\'s share', async () => {
    const tx: any = {
      rentalBooking: { findFirst: jest.fn().mockResolvedValue({ ...booking, status: 'DEPOSIT_PAID' }), updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn() },
      wallet: { upsert: jest.fn().mockResolvedValue({ id: 'w1', balance: 0 }), update: jest.fn().mockResolvedValue({ balance: 178_500 }) },
      walletTransaction: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
    };
    const svc = make(tx);
    (svc as any).myRentalMerchant = jest.fn().mockResolvedValue({ id: 'm9', userId: 'm1' });
    jest.spyOn(svc, 'shopBooking').mockResolvedValue({} as any);
    await svc.handover('m1', 'b1');
    expect(tx.walletTransaction.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ amount: 178_500, reference: 'RENTAL_PAYOUT:b1' }) }));
    expect(tx.rentalBooking.update).toHaveBeenCalledWith({ where: { id: 'b1' }, data: { commissionCollected: 31_500 } });
  });

  it('pays a refund out to the number that paid, and never twice', async () => {
    const row = { id: 'abc-123', bookingId: 'b1', kind: 'DEPOSIT', amount: 63_000, fee: 300, phone: '0788123456', attempts: 1 };
    const prisma: any = {
      rentalRefund: { updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }), findUnique: jest.fn().mockResolvedValue(row), update: jest.fn() },
      rentalBooking: { findUnique: jest.fn().mockResolvedValue({ customerId: 'c1' }) },
    };
    const eversend: any = { cashout: jest.fn().mockResolvedValue({ ref: 'P1', status: 'pending' }) };
    const svc = make(prisma, eversend);
    await svc.sendRefund('abc-123');
    await svc.sendRefund('abc-123'); // second call loses the claim
    expect(eversend.cashout).toHaveBeenCalledTimes(1);
    // the rider-chosen refund carries the transfer fee, so 63,000 - 300 is sent
    expect(eversend.cashout).toHaveBeenCalledWith('0788123456', 62_700, 'RENTREFUNDabc123');
    expect(prisma.rentalRefund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'SENT', providerRef: 'P1' }) }));
  });

  it('charges the transfer fee on a refund the rider chose, but not when the shop cancels', async () => {
    const upsert = jest.fn().mockResolvedValue({ id: 'r', status: 'PENDING' });
    const svc = make({ rentalRefund: { upsert } });
    await (svc as any).enqueueRefund({ rentalRefund: { upsert } }, 'b1', 'DEPOSIT', 63_000, '0788123456', true);
    await (svc as any).enqueueRefund({ rentalRefund: { upsert } }, 'b1', 'SHOP_CANCEL', 281_736, '0788123456');
    expect(upsert.mock.calls[0][0].create).toMatchObject({ kind: 'DEPOSIT', amount: 63_000, fee: 300 });
    expect(upsert.mock.calls[1][0].create).toMatchObject({ kind: 'SHOP_CANCEL', amount: 281_736, fee: 0 });
  });

  it('does not call the provider when the refund is smaller than the transfer fee', async () => {
    const row = { id: 'r3', bookingId: 'b1', kind: 'CANCEL', amount: 200, fee: 200, phone: '0788123456', attempts: 1 };
    const prisma: any = { rentalRefund: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue(row), update: jest.fn() }, rentalBooking: { findUnique: jest.fn() } };
    const eversend: any = { cashout: jest.fn() };
    await make(prisma, eversend).sendRefund('r3');
    expect(eversend.cashout).not.toHaveBeenCalled();
    expect(prisma.rentalRefund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'SENT' }) }));
  });

  it('keeps a refund for another try when the payout fails', async () => {
    const row = { id: 'r2', bookingId: 'b1', kind: 'DEPOSIT', amount: 5_000, fee: 0, phone: '0788123456', attempts: 1 };
    const prisma: any = {
      rentalRefund: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue(row), update: jest.fn() },
      rentalBooking: { findUnique: jest.fn() },
    };
    await make(prisma, { cashout: jest.fn().mockRejectedValue(new Error('provider down')) }).sendRefund('r2');
    expect(prisma.rentalRefund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'PENDING', lastError: 'provider down' }) }));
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
