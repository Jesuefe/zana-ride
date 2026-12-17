import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';

type Handler = (payload: any) => Promise<void>;

/**
 * Small DB-backed job queue. Jobs are claimed with FOR UPDATE SKIP LOCKED, so it
 * is safe if more than one API instance runs. Failures retry with exponential
 * backoff (30s, 1m, 2m, 4m…) until maxAttempts, then stay FAILED for the admin to see.
 */
@Injectable()
export class JobsService implements OnModuleInit {
  private readonly logger = new Logger(JobsService.name);
  private handlers = new Map<string, Handler>();
  private busy = false;

  constructor(private prisma: PrismaService) {}

  async onModuleInit() {
    // Anything left RUNNING by a crashed process goes back in the queue.
    await this.prisma.$executeRawUnsafe(`UPDATE "BackgroundJob" SET status='PENDING', "lockedAt"=NULL WHERE status='RUNNING'`).catch(() => undefined);
  }

  register(queue: string, handler: Handler) { this.handlers.set(queue, handler); }

  async enqueue(queue: string, payload: unknown, opts: { delaySeconds?: number; maxAttempts?: number } = {}) {
    return this.prisma.backgroundJob.create({
      data: { queue, payload: payload as any, maxAttempts: opts.maxAttempts ?? 5, runAt: new Date(Date.now() + (opts.delaySeconds ?? 0) * 1000) },
    });
  }

  async stats() {
    const rows = await this.prisma.backgroundJob.groupBy({ by: ['queue', 'status'], _count: { _all: true } });
    return rows.map((r) => ({ queue: r.queue, status: r.status, count: r._count._all }));
  }

  async failed(limit = 50) {
    return this.prisma.backgroundJob.findMany({ where: { status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: limit });
  }

  async retry(id: string) {
    return this.prisma.backgroundJob.update({ where: { id }, data: { status: 'PENDING', attempts: 0, runAt: new Date(), lastError: null } });
  }

  @Interval(3000)
  async tick() {
    if (this.busy || this.handlers.size === 0) return;
    this.busy = true;
    try {
      const queues = [...this.handlers.keys()];
      const jobs = await this.prisma.$queryRawUnsafe<any[]>(
        `UPDATE "BackgroundJob" SET status='RUNNING', "lockedAt"=now(), attempts=attempts+1
         WHERE id IN (SELECT id FROM "BackgroundJob" WHERE status='PENDING' AND "runAt"<=now() AND queue = ANY($1::text[])
                      ORDER BY "runAt" LIMIT 3 FOR UPDATE SKIP LOCKED)
         RETURNING id, queue, payload, attempts, "maxAttempts"`,
        queues,
      );
      for (const job of jobs) {
        try {
          await this.handlers.get(job.queue)!(job.payload);
          await this.prisma.backgroundJob.update({ where: { id: job.id }, data: { status: 'DONE', doneAt: new Date(), lockedAt: null, lastError: null } });
        } catch (e: any) {
          const final = job.attempts >= job.maxAttempts;
          const backoff = 30 * 2 ** (job.attempts - 1);
          this.logger.warn(`job ${job.queue}/${job.id} attempt ${job.attempts} failed: ${e?.message}`);
          await this.prisma.backgroundJob.update({
            where: { id: job.id },
            data: { status: final ? 'FAILED' : 'PENDING', lockedAt: null, lastError: String(e?.message ?? e).slice(0, 500), runAt: new Date(Date.now() + backoff * 1000) },
          });
        }
      }
    } catch (e: any) {
      this.logger.error(`queue tick failed: ${e?.message}`);
    } finally {
      this.busy = false;
    }
  }
}
