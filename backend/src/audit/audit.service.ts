import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { computeHash, GENESIS_HASH, redact } from './audit-chain.util';

// USER is a platform user who is not staff (customer, driver, merchant) who reached a staff route.
export type ActorType = 'EMPLOYEE' | 'ADMIN' | 'SYSTEM_JOB' | 'INTEGRATION' | 'USER';
export type AuditResult = 'SUCCESS' | 'FAILURE' | 'DENIED';

export type AuditEvent = {
  actorId?: string | null;
  actorType: ActorType;
  employeeCode?: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId?: string | null;
  result: AuditResult;
  severity?: 'INFO' | 'HIGH';
  source?: 'WEB' | 'MOBILE' | 'SYSTEM';
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
  requestId?: string | null;
  ip?: string | null;
  sessionId?: string | null;
};

// One fixed key so every writer of a chained event queues behind the same lock.
const CHAIN_LOCK_KEY = 7_340_113;

type Db = Prisma.TransactionClient | PrismaService;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  constructor(private readonly prisma: PrismaService) {}

  /** Best effort: a failure to record is logged loudly but never breaks the business call. */
  async record(event: AuditEvent): Promise<void> {
    try { await this.write(event, this.prisma); }
    catch (e: any) { this.logger.error(`AUDIT_WRITE_FAILED ${event.module}/${event.action}: ${e?.message}`); }
  }

  /**
   * For sensitive operations: call inside the operation's own transaction. If this throws,
   * the transaction rolls back and the operation fails. Nothing sensitive happens unrecorded.
   */
  async recordRequired(event: AuditEvent, tx: Prisma.TransactionClient): Promise<void> {
    await this.write({ ...event, severity: event.severity ?? 'HIGH' }, tx);
  }

  private async write(event: AuditEvent, db: Db): Promise<void> {
    const base = {
      actorId: event.actorId ?? null,
      actorType: event.actorType,
      employeeCode: event.employeeCode ?? null,
      action: event.action,
      module: event.module,
      entityType: event.entityType,
      entityId: event.entityId ?? null,
      result: event.result,
      severity: event.severity ?? 'INFO',
      source: event.source ?? 'WEB',
      requestId: event.requestId ?? null,
      ip: event.ip ? String(event.ip).slice(0, 64) : null,
      sessionId: event.sessionId ?? null,
      beforeJson: event.before === undefined ? null : JSON.stringify(redact(event.before)),
      afterJson: event.after === undefined ? null : JSON.stringify(redact(event.after)),
      metadataJson: event.metadata === undefined ? null : JSON.stringify(redact(event.metadata)),
    };
    if (base.severity !== 'HIGH') { await db.auditLog.create({ data: base }); return; }

    const run = async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CHAIN_LOCK_KEY})`;
      const last = await tx.auditLog.findFirst({ where: { seq: { not: null } }, orderBy: { seq: 'desc' }, select: { seq: true, hash: true } });
      const seq = (last?.seq ?? BigInt(0)) + BigInt(1);
      const prevHash = last?.hash ?? GENESIS_HASH;
      const createdAt = new Date();
      const hash = computeHash(prevHash, { ...base, createdAt }, seq);
      await tx.auditLog.create({ data: { ...base, createdAt, seq, prevHash, hash } });
    };
    // Inside the caller's transaction already? Use it. Otherwise open one so the lock and insert are atomic.
    if ('$transaction' in db) await (db as PrismaService).$transaction(run);
    else await run(db as Prisma.TransactionClient);
  }

  /** Read-only check: recompute every link. Returns where the chain first breaks, if it does. */
  async verifyChain(batch = 500): Promise<{ ok: boolean; checked: number; brokenAtSeq?: string; reason?: string }> {
    let prev = GENESIS_HASH; let expectSeq = BigInt(1); let cursor = BigInt(0); let checked = 0;
    for (;;) {
      const rows = await this.prisma.auditLog.findMany({ where: { seq: { gt: cursor } }, orderBy: { seq: 'asc' }, take: batch });
      if (!rows.length) return { ok: true, checked };
      for (const r of rows) {
        const seq = r.seq as bigint;
        if (seq !== expectSeq) return { ok: false, checked, brokenAtSeq: seq.toString(), reason: 'SEQUENCE_GAP' };
        if (r.prevHash !== prev) return { ok: false, checked, brokenAtSeq: seq.toString(), reason: 'PREV_HASH_MISMATCH' };
        const expected = computeHash(prev, {
          actorId: r.actorId, actorType: r.actorType, employeeCode: r.employeeCode, action: r.action, module: r.module,
          entityType: r.entityType, entityId: r.entityId, result: r.result, severity: r.severity, source: r.source,
          requestId: r.requestId, beforeJson: r.beforeJson, afterJson: r.afterJson, createdAt: r.createdAt,
        }, seq);
        if (expected !== r.hash) return { ok: false, checked, brokenAtSeq: seq.toString(), reason: 'HASH_MISMATCH' };
        prev = r.hash as string; expectSeq += BigInt(1); cursor = seq; checked++;
      }
    }
  }
}
