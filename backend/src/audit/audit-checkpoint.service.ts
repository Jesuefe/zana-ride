import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { AuditService } from './audit.service';

/**
 * Every hour: verify the chain, and if it has grown, write a checkpoint and email it to the address in
 * AUDIT_CHECKPOINT_EMAIL (a copy that lives outside this server). A broken chain sends an alert instead.
 * With no address configured the checkpoint is still stored here, and the job says so in the log.
 */
@Injectable()
export class AuditCheckpointService {
  private readonly logger = new Logger(AuditCheckpointService.name);
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly email: EmailService) {}

  @Cron(CronExpression.EVERY_HOUR)
  async run(): Promise<void> {
    try { await this.runOnce(); } catch (e: any) { this.logger.error(`AUDIT_CHECKPOINT_FAILED ${e?.message}`); }
  }

  async runOnce(): Promise<{ status: 'NO_EVENTS' | 'UNCHANGED' | 'CHECKPOINT' | 'BROKEN' }> {
    const to = (process.env.AUDIT_CHECKPOINT_EMAIL || '').trim();
    const verdict = await this.audit.verifyChain();
    if (!verdict.ok) {
      this.logger.error(`AUDIT_CHAIN_BROKEN at seq ${verdict.brokenAtSeq}: ${verdict.reason}`);
      await this.audit.record({ actorType: 'SYSTEM_JOB', action: 'AUDIT_CHAIN_BROKEN', module: 'STAFF_SECURITY', entityType: 'AuditLog', entityId: verdict.brokenAtSeq, result: 'FAILURE', severity: 'INFO', source: 'SYSTEM', metadata: verdict });
      if (to) await this.email.send(to, 'ALERT: Zana audit chain check failed', `<p>The audit chain failed verification at sequence <b>${verdict.brokenAtSeq}</b> (${verdict.reason}). Records may have been altered or removed. Please investigate.</p>`);
      return { status: 'BROKEN' };
    }
    if (verdict.checked === 0) return { status: 'NO_EVENTS' };
    const last = await this.prisma.auditLog.findFirst({ where: { seq: { not: null } }, orderBy: { seq: 'desc' }, select: { seq: true, hash: true } });
    if (!last) return { status: 'NO_EVENTS' };
    const prev = await this.prisma.auditCheckpoint.findFirst({ orderBy: { seq: 'desc' } });
    if (prev && prev.seq === last.seq) return { status: 'UNCHANGED' };
    const cp = await this.prisma.auditCheckpoint.create({ data: { seq: last.seq as bigint, hash: last.hash as string } });
    if (to) {
      await this.email.send(to, `Zana audit checkpoint ${last.seq}`, `<p>Audit checkpoint for safekeeping (keep outside the server).</p><p>Sequence: <b>${last.seq}</b><br>Hash: <code>${last.hash}</code><br>Created: ${cp.createdAt.toISOString()}</p>`);
      await this.prisma.auditCheckpoint.update({ where: { id: cp.id }, data: { exportedTo: 'EMAIL' } });
    } else {
      this.logger.warn('AUDIT_CHECKPOINT_EMAIL is not set: checkpoint stored on this server only');
    }
    return { status: 'CHECKPOINT' };
  }
}
