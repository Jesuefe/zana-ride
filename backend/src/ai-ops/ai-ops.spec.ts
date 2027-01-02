jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../audit/audit.service', () => ({ AuditService: class {} }));
import { diagnoseTrip, diagnoseDelivery, haversineKm, inRwanda } from './trip-diagnosis';
import { flagFinance, kigaliDayStart } from './finance-review';
import { encryptSecret, decryptSecret } from './claude.client';
import { staffMatchesDept, plainText } from './support-agent.service';

const base = { status: 'RIDE_COMPLETED', pickupLat: -1.95, pickupLng: 30.06, destinationLat: -1.97, destinationLng: 30.1, distanceKm: 5, estimatedFare: 2000, finalFare: 2100, promoDiscount: 0, surgeMultiplier: 1, paymentMethod: 'CASH', momoRef: null, cancelReason: null, requestedAt: new Date('2027-01-02T10:00:00Z'), acceptedAt: new Date('2027-01-02T10:02:00Z'), arrivedAt: new Date('2027-01-02T10:08:00Z'), startedAt: new Date('2027-01-02T10:10:00Z'), completedAt: new Date('2027-01-02T10:30:00Z'), hasDriver: true };

describe('trip diagnosis', () => {
  it('knows Kigali from 0,0', () => { expect(inRwanda(-1.95, 30.06)).toBe(true); expect(inRwanda(0, 0)).toBe(false); });
  it('measures distance', () => { expect(haversineKm(-1.95, 30.06, -1.95, 30.06)).toBe(0); expect(haversineKm(-1.95, 30.06, -1.97, 30.1)).toBeGreaterThan(4); });
  it('flags nothing on a healthy trip', () => { expect(diagnoseTrip(base, null).findings).toEqual([]); });
  it('flags bad coordinates', () => { expect(diagnoseTrip({ ...base, destinationLat: 0, destinationLng: 0 }, null).findings.join(' ')).toMatch(/destination coordinates/); });
  it('flags a long wait and a fare jump', () => {
    const f = diagnoseTrip({ ...base, startedAt: new Date('2027-01-02T10:30:00Z'), completedAt: new Date('2027-01-02T10:50:00Z'), finalFare: 4000 }, null).findings.join(' ');
    expect(f).toMatch(/waited 22 minutes/); expect(f).toMatch(/differs from the estimate/);
  });
  it('flags a stuck search and reports driver distance', () => {
    const t = { ...base, status: 'SEARCHING_DRIVER', acceptedAt: null, arrivedAt: null, startedAt: null, completedAt: null, hasDriver: false };
    expect(diagnoseTrip(t, null, new Date('2027-01-02T10:20:00Z')).findings.join(' ')).toMatch(/searching for a driver for 20 minutes/);
    const on = { ...base, status: 'DRIVER_EN_ROUTE', completedAt: null, startedAt: null, arrivedAt: null };
    expect(diagnoseTrip(on, { lat: -1.9, lng: 30.0 }, new Date('2027-01-02T10:05:00Z')).findings.join(' ')).toMatch(/km from the pickup/);
  });
  it('does not flag wallet rides for a missing payment reference', () => { expect(diagnoseTrip({ ...base, paymentMethod: 'WALLET' }, null).findings).toEqual([]); });
  it('flags a card ride without a payment reference', () => { expect(diagnoseTrip({ ...base, paymentMethod: 'MOMO' }, null).findings.join(' ')).toMatch(/no payment reference/); });
});

describe('finance flags', () => {
  const clean = { topUpRefundsByStatus: {}, stuckTopUpRefunds: 0, oldRequestedRefunds: 0, topUpRefundErrors: [], rentalRefundsPending: 0, rentalRefundErrors: [], walletFailedToday: 0, walletPendingOver30m: 0, negativeWallets: 0, largeTransactions: 0, refundsPaidToday: 0 };
  it('is quiet when clean', () => expect(flagFinance(clean)).toEqual([]));
  it('reports problems', () => {
    const f = flagFinance({ ...clean, stuckTopUpRefunds: 2, negativeWallets: 1, walletFailedToday: 6, topUpRefundsByStatus: { FAILED: 1 } }).join(' ');
    expect(f).toMatch(/2 top-up refund payout/); expect(f).toMatch(/negative balance/); expect(f).toMatch(/failed today/); expect(f).toMatch(/1 top-up refund payout\(s\) failed/);
  });
});

describe('helpers', () => {
  it('Kigali day starts at 22:00 UTC the evening before', () => {
    expect(kigaliDayStart(new Date('2027-01-02T19:30:00Z')).toISOString()).toBe('2027-01-01T22:00:00.000Z');
    expect(kigaliDayStart(new Date('2027-01-02T22:30:00Z')).toISOString()).toBe('2027-01-02T22:00:00.000Z');
  });
  it('encrypts and decrypts, and rejects a wrong key', () => {
    const e = encryptSecret('sk-ant-test-key-123456789012345', 'master'); expect(e).not.toContain('sk-ant');
    expect(decryptSecret(e, 'master')).toBe('sk-ant-test-key-123456789012345'); expect(() => decryptSecret(e, 'other')).toThrow();
  });
  it('strips markdown from replies', () => { expect(plainText('- **Wallet:** ok\n\n\n\n- fine')).toBe('Wallet: ok\n\nfine'); });
  it('matches staff to departments by main or extra role', () => {
    expect(staffMatchesDept({ accessRole: 'FINANCE', extraAccessRoles: null }, 'FINANCE')).toBe(true);
    expect(staffMatchesDept({ accessRole: 'OPERATIONS', extraAccessRoles: 'CUSTOMER_SUPPORT, FINANCE' }, 'FINANCE')).toBe(true);
    expect(staffMatchesDept({ accessRole: 'HR', extraAccessRoles: null }, 'FINANCE')).toBe(false);
  });
});

import { buildAlerts } from './eva-alerts';
describe('Eva watch rules', () => {
  const now = new Date('2027-01-02T12:00:00Z'); const ago = (m: number) => new Date(now.getTime() - m * 60000);
  it('is quiet when things are fresh', () => expect(buildAlerts({ now, sos: [{ id: 'a', createdAt: ago(1) }], searching: [{ id: 'b', requestedAt: ago(5) }], chats: [{ id: 'c', lastCustomerMessageAt: ago(5) }], refunds: [] })).toEqual([]));
  it('raises urgent SOS and routes the rest', () => {
    const a = buildAlerts({ now, sos: [{ id: 's1', createdAt: ago(3) }], searching: [{ id: 'trip12345', requestedAt: ago(12) }], chats: [{ id: 'chat12345', lastCustomerMessageAt: ago(20) }], refunds: [{ id: 'ref12345', createdAt: ago(90), status: 'PAYING' }] });
    expect(a.map(x => x.dept)).toEqual(['OPERATIONS', 'DRIVER_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE']);
    expect(a[0].priority).toBe('URGENT'); expect(a.every(x => x.key.includes(':'))).toBe(true);
  });
});

describe('delivery diagnosis', () => {
  const now = new Date('2027-01-02T12:00:00Z'); const ago = (m: number) => new Date(now.getTime() - m * 60000);
  const d = { status: 'COURIER_ASSIGNED', pickupLat: -1.95, pickupLng: 30.06, dropoffLat: -1.97, dropoffLng: 30.1, createdAt: ago(40), assignedAt: ago(30), pickedUpAt: null, deliveredAt: null, hasDriver: true };
  it('flags a courier who has not picked up and gives an ETA', () => {
    const f = diagnoseDelivery(d, { lat: -1.99, lng: 30.06 }, now).findings.join(' ');
    expect(f).toMatch(/assigned 30 minutes ago/); expect(f).toMatch(/km from the pickup.*minutes away/);
  });
  it('flags no courier after 10 minutes', () => { expect(diagnoseDelivery({ ...d, status: 'REQUESTED', assignedAt: null, hasDriver: false, createdAt: ago(12) }, null, now).findings.join(' ')).toMatch(/No courier has accepted/); });
  it('flags a slow delivery', () => { expect(diagnoseDelivery({ ...d, status: 'PICKED_UP', pickedUpAt: ago(50) }, null, now).findings.join(' ')).toMatch(/not delivered yet/); });
});
