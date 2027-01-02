jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: { EVERY_HOUR: '0 0 * * * *' } }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../email/email.service', () => ({ EmailService: class {} }));
import { AuditCheckpointService } from './audit-checkpoint.service';

function setup(verdict: any, last: any, prevCp: any) {
  const created: any[] = [];
  const prisma: any = {
    auditLog: { findFirst: async () => last },
    auditCheckpoint: { findFirst: async () => prevCp, create: async ({ data }: any) => { const r = { id: 'c1', createdAt: new Date('2027-01-02T10:00:00Z'), ...data }; created.push(r); return r; }, update: jest.fn(async () => ({})) },
  };
  const audit: any = { verifyChain: async () => verdict, record: jest.fn(async () => undefined) };
  const email: any = { send: jest.fn(async () => undefined) };
  return { svc: new AuditCheckpointService(prisma, audit, email), prisma, audit, email, created };
}
describe('AuditCheckpointService', () => {
  const OLD = process.env.AUDIT_CHECKPOINT_EMAIL;
  afterEach(() => { process.env.AUDIT_CHECKPOINT_EMAIL = OLD; });
  it('emails a new checkpoint and marks it exported', async () => {
    process.env.AUDIT_CHECKPOINT_EMAIL = 'keeper@example.com';
    const t = setup({ ok: true, checked: 3 }, { seq: BigInt(3), hash: 'abc' }, { seq: BigInt(1) });
    expect((await t.svc.runOnce()).status).toBe('CHECKPOINT');
    expect(t.email.send).toHaveBeenCalledWith('keeper@example.com', expect.stringContaining('3'), expect.stringContaining('abc'));
    expect(t.prisma.auditCheckpoint.update).toHaveBeenCalled();
  });
  it('stores but does not email when no address is configured', async () => {
    delete process.env.AUDIT_CHECKPOINT_EMAIL;
    const t = setup({ ok: true, checked: 1 }, { seq: BigInt(1), hash: 'h' }, null);
    expect((await t.svc.runOnce()).status).toBe('CHECKPOINT');
    expect(t.email.send).not.toHaveBeenCalled(); expect(t.created).toHaveLength(1);
  });
  it('does nothing when the chain has not grown, or is empty', async () => {
    expect((await setup({ ok: true, checked: 2 }, { seq: BigInt(2), hash: 'h' }, { seq: BigInt(2) }).svc.runOnce()).status).toBe('UNCHANGED');
    expect((await setup({ ok: true, checked: 0 }, null, null).svc.runOnce()).status).toBe('NO_EVENTS');
  });
  it('raises an alert and an audit event when the chain is broken, and writes no checkpoint', async () => {
    process.env.AUDIT_CHECKPOINT_EMAIL = 'keeper@example.com';
    const t = setup({ ok: false, checked: 1, brokenAtSeq: '2', reason: 'HASH_MISMATCH' }, { seq: BigInt(3), hash: 'h' }, null);
    expect((await t.svc.runOnce()).status).toBe('BROKEN');
    expect(t.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'AUDIT_CHAIN_BROKEN' }));
    expect(t.email.send).toHaveBeenCalledWith('keeper@example.com', expect.stringContaining('ALERT'), expect.any(String));
    expect(t.created).toHaveLength(0);
  });
});
