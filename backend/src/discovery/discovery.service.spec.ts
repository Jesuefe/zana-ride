import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DiscoveryService } from './discovery.service';

jest.mock('../common/delivery-fee', () => ({ bikeFareForDistance: (km: number) => Math.max(1000, Math.round(300 + 85 * km)) }));

const CUSTOMER = { lat: -1.95, lng: 30.06 };
// ~1.1 km, ~4.4 km, ~8.9 km north of the customer
const at = (kmNorth: number) => ({ businessLat: CUSTOMER.lat + kmNorth / 111.32, businessLng: CUSTOMER.lng });

function merchant(id: string, kmNorth: number, extra: any = {}) {
  return { id, businessName: id, branch: null, category: 'FOOD', logoUrl: null, coverUrl: null, prepMinutes: 10, deliveryMinutes: 15,
    businessAddress: null, locationStatus: 'VERIFIED', ...at(kmNorth), branches: [], ...extra };
}

function make(merchants: any[]) {
  const prisma: any = {
    merchant: { findMany: jest.fn().mockResolvedValue(merchants), findUnique: jest.fn(), update: jest.fn().mockImplementation(async ({ data }: any) => data) },
    merchantBranch: { findMany: jest.fn(), create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'b1', ...data })), findUnique: jest.fn(), update: jest.fn() },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const email: any = { sendLocationDecision: jest.fn().mockResolvedValue(true) };
  return { svc: new DiscoveryService(prisma, email), prisma, email };
}

describe('DiscoveryService.nearby', () => {
  it('rejects invalid customer coordinates', async () => {
    const { svc } = make([]);
    await expect(svc.nearby({ lat: NaN, lng: 30 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.nearby({ lat: 0, lng: 0 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('sorts by real distance and never reports a default 3 km', async () => {
    const { svc } = make([merchant('far', 2.5), merchant('near', 0.4)]);
    const r = await svc.nearby({ ...CUSTOMER, radiusKm: 3 });
    expect(r.items.map((i: any) => i.id)).toEqual(['near', 'far']);
    expect(r.items[0].distKm).toBeLessThan(1);
    expect(r.items.every((i: any) => i.distKm !== 3)).toBe(true);
  });

  it('drops merchants beyond the radius (bounding box is only a pre-filter)', async () => {
    const { svc } = make([merchant('in', 2), merchant('out', 4)]);
    const r = await svc.nearby({ ...CUSTOMER, radiusKm: 3 });
    expect(r.items.map((i: any) => i.id)).toEqual(['in']);
  });

  it('ignores unverified locations and merchants without coordinates', async () => {
    const { svc } = make([
      merchant('pending', 1, { locationStatus: 'PENDING_VERIFICATION' }),
      merchant('none', 1, { locationStatus: 'UNSET', businessLat: null, businessLng: null }),
      merchant('ok', 1),
    ]);
    const r = await svc.nearby({ ...CUSTOMER, radiusKm: 3 });
    expect(r.items.map((i: any) => i.id)).toEqual(['ok']);
  });

  it('expands 3 -> 5 -> 10 km only when there are too few results', async () => {
    const { svc, prisma } = make([merchant('a', 4), merchant('b', 8)]);
    const r = await svc.nearby({ ...CUSTOMER });
    expect(r.radiusKm).toBe(10);
    expect(r.expanded).toBe(true);
    expect(prisma.merchant.findMany).toHaveBeenCalledTimes(3);
    expect(r.items).toHaveLength(2);
  });

  it('does not expand when a fixed radius is requested', async () => {
    const { svc, prisma } = make([merchant('a', 1)]);
    const r = await svc.nearby({ ...CUSTOMER, radiusKm: 3 });
    expect(r.expanded).toBe(false);
    expect(prisma.merchant.findMany).toHaveBeenCalledTimes(1);
  });

  it('uses the nearest verified branch for a merchant', async () => {
    const m = merchant('chain', 6, { branches: [{ id: 'br1', name: 'Kimironko', address: null, lat: CUSTOMER.lat + 0.5 / 111.32, lng: CUSTOMER.lng }] });
    const { svc } = make([m]);
    const r = await svc.nearby({ ...CUSTOMER, radiusKm: 3 });
    expect(r.items).toHaveLength(1);
    expect(r.items[0].outletId).toBe('br1');
    expect(r.items[0].branch).toBe('Kimironko');
  });

  it('paginates', async () => {
    const { svc } = make(Array.from({ length: 5 }, (_, i) => merchant(`m${i}`, 0.2 * (i + 1))));
    const p1 = await svc.nearby({ ...CUSTOMER, radiusKm: 3, limit: 2, page: 1 });
    const p3 = await svc.nearby({ ...CUSTOMER, radiusKm: 3, limit: 2, page: 3 });
    expect(p1.items).toHaveLength(2); expect(p1.hasMore).toBe(true); expect(p1.total).toBe(5);
    expect(p3.items).toHaveLength(1); expect(p3.hasMore).toBe(false);
  });

  it('queries only approved, verified merchants', async () => {
    const { svc, prisma } = make([]);
    await svc.nearby({ ...CUSTOMER, radiusKm: 3 });
    const where = prisma.merchant.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('APPROVED');
    expect(JSON.stringify(where.OR)).toContain('VERIFIED');
  });
});

describe('DiscoveryService admin', () => {
  it('verifies coordinates, records the admin and audits', async () => {
    const { svc, prisma } = make([]);
    prisma.merchant.findUnique.mockResolvedValue({ id: 'm1', businessLat: null, businessLng: null, locationStatus: 'UNSET' });
    const r: any = await svc.setMerchantLocation('admin1', 'm1', -1.95, 30.06, 'KG 1 Ave');
    expect(r.locationStatus).toBe('VERIFIED');
    expect(r.locationVerifiedById).toBe('admin1');
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });
  it('rejects out-of-area and invalid points', async () => {
    const { svc } = make([]);
    await expect(svc.setMerchantLocation('a', 'm1', 30.06, -1.95)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.setMerchantLocation('a', 'm1', 0, 0)).rejects.toBeInstanceOf(BadRequestException);
  });
  it('404s for unknown merchants and refuses to verify missing coordinates', async () => {
    const { svc, prisma } = make([]);
    prisma.merchant.findUnique.mockResolvedValue(null);
    await expect(svc.verifyMerchantLocation('a', 'x')).rejects.toBeInstanceOf(NotFoundException);
    prisma.merchant.findUnique.mockResolvedValue({ id: 'm', businessLat: null, businessLng: null });
    await expect(svc.verifyMerchantLocation('a', 'm')).rejects.toBeInstanceOf(BadRequestException);
  });
  it('creates a branch without coordinates as UNSET, with coordinates as VERIFIED', async () => {
    const { svc, prisma } = make([]);
    prisma.merchant.findUnique.mockResolvedValue({ id: 'm1' });
    const a: any = await svc.createBranch('a', 'm1', { name: 'Remera' });
    expect(a.locationStatus).toBeUndefined();
    const b: any = await svc.createBranch('a', 'm1', { name: 'Kacyiru', lat: -1.94, lng: 30.09 });
    expect(b.locationStatus).toBe('VERIFIED');
    await expect(svc.createBranch('a', 'm1', { name: 'x' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('DiscoveryService featured', () => {
  it('features a shop with a rank and audits it', async () => {
    const { svc, prisma } = make([]);
    prisma.merchant.findUnique.mockResolvedValue({ id: 'm1' });
    prisma.merchant.update.mockResolvedValue({ id: 'm1', featured: true, featuredRank: 2 });
    await svc.setFeatured('admin1', 'm1', true, 2);
    expect(prisma.merchant.update).toHaveBeenCalledWith(expect.objectContaining({ data: { featured: true, featuredRank: 2 } }));
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });
  it('clears the rank when unfeaturing and rejects bad ranks', async () => {
    const { svc, prisma } = make([]);
    prisma.merchant.findUnique.mockResolvedValue({ id: 'm1' });
    prisma.merchant.update.mockResolvedValue({ id: 'm1' });
    await svc.setFeatured('a', 'm1', false, 5);
    expect(prisma.merchant.update).toHaveBeenCalledWith(expect.objectContaining({ data: { featured: false, featuredRank: null } }));
    await expect(svc.setFeatured('a', 'm1', true, 0)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('location review', () => {
  const shop = { id: 'm1', businessName: 'Spicy', businessLat: -1.998, businessLng: 30.149, locationStatus: 'PENDING_VERIFICATION', user: { email: 'o@x.rw', firstName: 'A' } };
  const setup = (extra: any = {}) => { const t = make([]); t.prisma.merchant.findUnique.mockResolvedValue({ ...shop, ...extra }); return t; };

  it('accepting verifies the pin and mails the merchant', async () => {
    const { svc, email } = setup();
    const r: any = await svc.verifyMerchantLocation('admin', 'm1', { lat: -1.998, lng: 30.149 });
    expect(r.locationStatus).toBe('VERIFIED');
    expect(r.emailSent).toBe(true);
    expect(email.sendLocationDecision).toHaveBeenCalledWith('o@x.rw', expect.objectContaining({ rejectionReason: null }));
  });

  it('does not mail again when already verified', async () => {
    const { svc, email } = setup({ locationStatus: 'VERIFIED' });
    await svc.verifyMerchantLocation('admin', 'm1');
    expect(email.sendLocationDecision).not.toHaveBeenCalled();
  });

  it('rejecting needs a reason, stores it and mails it', async () => {
    const { svc, prisma, email } = setup();
    await expect(svc.rejectMerchantLocation('admin', 'm1', '  ')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.merchant.update).not.toHaveBeenCalled();
    const r: any = await svc.rejectMerchantLocation('admin', 'm1', 'Bikes cannot reach this pin');
    expect(r.locationStatus).toBe('REJECTED');
    expect(r.locationRejectionReason).toBe('Bikes cannot reach this pin');
    expect(email.sendLocationDecision).toHaveBeenCalledWith('o@x.rw', expect.objectContaining({ rejectionReason: 'Bikes cannot reach this pin' }));
  });

  it('decides nothing if the pin moved since the admin looked', async () => {
    const { svc, prisma } = setup();
    await expect(svc.verifyMerchantLocation('admin', 'm1', { lat: -1.95, lng: 30.06 })).rejects.toThrow('changed the pin');
    expect(prisma.merchant.update).not.toHaveBeenCalled();
  });

  it('keeps the decision when the mail fails', async () => {
    const { svc, email } = setup();
    email.sendLocationDecision.mockRejectedValue(new Error('smtp down'));
    const r: any = await svc.verifyMerchantLocation('admin', 'm1');
    expect(r.locationStatus).toBe('VERIFIED');
    expect(r.emailSent).toBe(false);
  });
});
