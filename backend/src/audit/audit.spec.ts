jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
import { canonicalize, computeHash, GENESIS_HASH, redact } from './audit-chain.util';
import { AuditService, AuditEvent } from './audit.service';

const at = new Date('2027-01-02T09:00:00.000Z');
const base = { action: 'X', entityType: 'Staff', createdAt: at };

describe('audit chain utilities', () => {
  it('serialises the same event to the same bytes whatever the key order', () => {
    const a = canonicalize({ ...base, actorId: 'u1', module: 'STAFF_HR', result: 'SUCCESS' });
    const b = canonicalize({ result: 'SUCCESS', module: 'STAFF_HR', actorId: 'u1', createdAt: at, entityType: 'Staff', action: 'X' });
    expect(a).toBe(b);
  });
  it('changes the hash when any field, the previous hash or the sequence changes', () => {
    const h = computeHash(GENESIS_HASH, { ...base, result: 'SUCCESS' }, BigInt(1));
    expect(computeHash(GENESIS_HASH, { ...base, result: 'FAILURE' }, BigInt(1))).not.toBe(h);
    expect(computeHash('other', { ...base, result: 'SUCCESS' }, BigInt(1))).not.toBe(h);
    expect(computeHash(GENESIS_HASH, { ...base, result: 'SUCCESS' }, BigInt(2))).not.toBe(h);
    expect(computeHash(GENESIS_HASH, { ...base, result: 'SUCCESS' }, BigInt(1))).toBe(h);
  });
  it('removes passwords, tokens, OTPs and message text at any depth', () => {
    const out: any = redact({ name: 'A', password: 'p', nested: { otp: '123456', authToken: 't', ok: 1 }, list: [{ secret: 's', v: 2 }], messageBody: 'hi' });
    expect(out.password).toBe('[redacted]'); expect(out.nested.otp).toBe('[redacted]'); expect(out.nested.authToken).toBe('[redacted]');
    expect(out.list[0].secret).toBe('[redacted]'); expect(out.messageBody).toBe('[redacted]');
    expect(out.name).toBe('A'); expect(out.nested.ok).toBe(1); expect(out.list[0].v).toBe(2);
  });
});

// A tiny in-memory stand-in for the audit table, including the transaction and lock calls.
function fakePrisma(failInsertAfter = Infinity) {
  const rows: any[] = []; let inserts = 0;
  const tx: any = {
    $executeRaw: jest.fn(async () => 1),
    auditLog: {
      findFirst: async () => { const c = rows.filter(r => r.seq != null).sort((a, b) => Number(b.seq - a.seq)); return c[0] ? { seq: c[0].seq, hash: c[0].hash } : null; },
      create: async ({ data }: any) => { if (++inserts > failInsertAfter) throw new Error('db down'); const row = { id: String(rows.length + 1), createdAt: new Date(), ...data }; rows.push(row); return row; },
      findMany: async ({ where, take }: any) => rows.filter(r => r.seq != null && r.seq > where.seq.gt).sort((a, b) => Number(a.seq - b.seq)).slice(0, take),
    },
  };
  const prisma: any = { ...tx, $transaction: async (fn: any) => { const snapshot = rows.length; try { return await fn(tx); } catch (e) { rows.length = snapshot; throw e; } } };
  return { prisma, rows };
}
const ev = (over: Partial<AuditEvent> = {}): AuditEvent => ({ actorId: 'u1', actorType: 'ADMIN', action: 'SECTION_CHANGED', module: 'STAFF_HR', entityType: 'StaffMember', entityId: 's1', result: 'SUCCESS', severity: 'HIGH', ...over });

describe('AuditService', () => {
  it('chains high-severity events and the chain verifies', async () => {
    const { prisma, rows } = fakePrisma(); const svc = new AuditService(prisma);
    await svc.record(ev()); await svc.record(ev({ action: 'STAFF_TERMINATED' })); await svc.record(ev({ action: 'STAFF_CREATED' }));
    expect(rows.map(r => Number(r.seq))).toEqual([1, 2, 3]);
    expect(rows[0].prevHash).toBe(GENESIS_HASH); expect(rows[1].prevHash).toBe(rows[0].hash);
    expect(await svc.verifyChain(2)).toEqual({ ok: true, checked: 3 });
  });
  it('does not chain ordinary events', async () => {
    const { prisma, rows } = fakePrisma(); const svc = new AuditService(prisma);
    await svc.record(ev({ severity: 'INFO' }));
    expect(rows[0].seq).toBeUndefined(); expect(rows[0].hash).toBeUndefined();
  });
  it('detects an edited row, a deleted row and a broken link', async () => {
    const { prisma, rows } = fakePrisma(); const svc = new AuditService(prisma);
    for (let i = 0; i < 4; i++) await svc.record(ev({ action: 'E' + i }));
    rows[1].result = 'FAILURE';
    expect(await svc.verifyChain()).toMatchObject({ ok: false, brokenAtSeq: '2', reason: 'HASH_MISMATCH' });
    rows[1].result = 'SUCCESS'; const removed = rows.splice(2, 1);
    expect(await svc.verifyChain()).toMatchObject({ ok: false, brokenAtSeq: '4', reason: 'SEQUENCE_GAP' });
    rows.splice(2, 0, removed[0]); rows[3].prevHash = 'forged';
    expect(await svc.verifyChain()).toMatchObject({ ok: false, brokenAtSeq: '4', reason: 'PREV_HASH_MISMATCH' });
  });
  it('takes the chain lock for high-severity events', async () => {
    const { prisma } = fakePrisma(); const svc = new AuditService(prisma);
    await svc.record(ev()); expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });
  it('record() swallows a write failure, recordRequired() throws so the operation rolls back', async () => {
    const { prisma } = fakePrisma(0); const svc = new AuditService(prisma);
    await expect(svc.record(ev())).resolves.toBeUndefined();
    await expect(svc.recordRequired(ev(), prisma)).rejects.toThrow('db down');
  });
  it('stores redacted before and after values', async () => {
    const { prisma, rows } = fakePrisma(); const svc = new AuditService(prisma);
    await svc.record(ev({ severity: 'INFO', before: { title: 'A', password: 'x' }, after: { title: 'B' } }));
    expect(JSON.parse(rows[0].beforeJson)).toEqual({ title: 'A', password: '[redacted]' }); expect(JSON.parse(rows[0].afterJson)).toEqual({ title: 'B' });
  });
});
