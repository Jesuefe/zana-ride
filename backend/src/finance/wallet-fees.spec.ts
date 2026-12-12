import { FINANCE_DEFAULTS, serviceChargeFor, topupRefundFeeFor } from './finance-control.service';
import { refundServiceChargeShare } from '../wallet/service-charge.util';

describe('top-up refund fee', () => {
  it('is RWF 300 plus 3.5% of the top-up', () => {
    expect(topupRefundFeeFor(5000, FINANCE_DEFAULTS)).toBe(300 + 175);
    expect(topupRefundFeeFor(1000, FINANCE_DEFAULTS)).toBe(300 + 35);
  });
  it('follows admin changes', () => {
    expect(topupRefundFeeFor(10000, { topupRefundFee: 200, topupRefundPercent: 2 })).toBe(400);
  });
});

describe('wallet service charge', () => {
  const on = { walletServiceChargeEnabled: true, walletServiceChargePercent: 3.3 };
  it('is zero while the switch is off', () => {
    expect(serviceChargeFor(1000, FINANCE_DEFAULTS)).toBe(0);
  });
  it('is 3.3% rounded to whole francs when on', () => {
    expect(serviceChargeFor(1000, on)).toBe(33);
    expect(serviceChargeFor(2000, on)).toBe(66);
    expect(serviceChargeFor(500, on)).toBe(17);
  });
  it('spending a whole RWF 5,000 wallet recovers about the RWF 160 processing fee', () => {
    // base price B with B + 3.3% = 5,000  ->  B = 4,840
    const base = 4840;
    const charge = serviceChargeFor(base, on);
    expect(base + charge).toBeGreaterThanOrEqual(4999);
    expect(base + charge).toBeLessThanOrEqual(5001);
    expect(charge).toBeGreaterThanOrEqual(159);
    expect(charge).toBeLessThanOrEqual(161);
  });
  it('ignores zero or negative amounts', () => {
    expect(serviceChargeFor(0, on)).toBe(0);
    expect(serviceChargeFor(-5, on)).toBe(0);
  });
});

describe('service charge refund share', () => {
  function fakeTx(chargePaid: number, pricePaid: number, alreadyReturned = 0) {
    const created: any[] = [];
    const tx: any = {
      walletTransaction: {
        findFirst: jest.fn(async ({ where }: any) => (String(where.reference).startsWith('SERVICE_CHARGE:') ? { amount: -chargePaid } : { amount: -pricePaid })),
        aggregate: jest.fn(async () => ({ _sum: { amount: alreadyReturned } })),
        create: jest.fn(async (a: any) => { created.push(a.data); }),
      },
      wallet: { update: jest.fn(async ({ data }: any) => ({ balance: 1000 + data.balance.increment })) },
    };
    return { tx, created };
  }
  it('returns the whole charge on a full refund', async () => {
    const { tx } = fakeTx(33, 1000);
    expect(await refundServiceChargeShare(tx, { walletId: 'w', reference: 'o1', refundedPrice: 1000 })).toBe(33);
  });
  it('returns a proportional share on a partial refund', async () => {
    const { tx } = fakeTx(66, 2000);
    expect(await refundServiceChargeShare(tx, { walletId: 'w', reference: 'o1', refundedPrice: 1000 })).toBe(33);
  });
  it('never returns more than what was paid', async () => {
    const { tx } = fakeTx(33, 1000, 30);
    expect(await refundServiceChargeShare(tx, { walletId: 'w', reference: 'o1', refundedPrice: 1000 })).toBe(3);
  });
  it('returns nothing when the purchase carried no charge', async () => {
    const tx: any = { walletTransaction: { findFirst: jest.fn(async () => null) } };
    expect(await refundServiceChargeShare(tx, { walletId: 'w', reference: 'o1', refundedPrice: 1000 })).toBe(0);
  });
});
