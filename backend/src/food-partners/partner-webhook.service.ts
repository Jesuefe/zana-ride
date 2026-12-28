import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { lookup } from 'dns/promises';
import { isIP } from 'net';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_ATTEMPTS, WEBHOOK_EVENT_FOR_STATUS, backoffSeconds, deriveWebhookSecret, signWebhook, webhookUrlError } from './partner-webhook.rules';

const BATCH = 25;
const TIMEOUT_MS = 8000;

@Injectable()
export class PartnerWebhookService {
  private readonly logger = new Logger(PartnerWebhookService.name);
  private running = false;

  constructor(private prisma: PrismaService) {}

  private master(): string {
    return process.env.PARTNER_WEBHOOK_MASTER || process.env.JWT_SECRET || '';
  }

  secretFor(partnerId: string, version: number): string {
    return deriveWebhookSecret(this.master(), partnerId, version);
  }

  /** Delivery summary sent to partners (no internal ids beyond the delivery id). */
  private deliveryPayload(d: any) {
    return {
      id: d.id, partnerOrderRef: d.partnerOrderRef, trackingCode: d.trackingCode, status: d.status,
      fee: d.fee, currency: 'RWF', pickupAddress: d.pickupAddress, dropoffAddress: d.dropoffAddress,
      createdAt: d.createdAt, assignedAt: d.assignedAt, pickedUpAt: d.pickedUpAt, deliveredAt: d.deliveredAt,
      driver: d.driver ? { name: d.driver.user?.firstName ?? null, phone: d.driver.user?.phone ?? null } : null,
    };
  }

  /** Turn delivery status changes into queued events (one per status reached). */
  private async enqueueChanges() {
    const partners = await this.prisma.foodDeliveryPartner.findMany({
      where: { webhookUrl: { not: null }, status: 'ACTIVE' }, select: { id: true },
    });
    if (!partners.length) return;
    const deliveries = await this.prisma.delivery.findMany({
      where: { partnerId: { in: partners.map((p) => p.id) }, createdAt: { gte: new Date(Date.now() - 14 * 86400_000) } },
      take: 200,
      orderBy: { createdAt: 'asc' },
      include: { driver: { select: { user: { select: { firstName: true, phone: true } } } } },
    });
    for (const d of deliveries) {
      if (d.partnerNotifiedStatus === d.status) continue;
      const type = WEBHOOK_EVENT_FOR_STATUS[d.status];
      if (!type) continue;
      // Claim the transition first so concurrent runs cannot enqueue twice.
      const claimed = await this.prisma.delivery.updateMany({
        where: { id: d.id, partnerNotifiedStatus: d.partnerNotifiedStatus },
        data: { partnerNotifiedStatus: d.status },
      });
      if (!claimed.count) continue;
      await this.prisma.partnerWebhookEvent.create({
        data: { partnerId: d.partnerId!, deliveryId: d.id, type, payload: this.deliveryPayload(d) as any },
      });
    }
  }

  private async hostIsPublic(host: string): Promise<boolean> {
    if (isIP(host)) return true; // literal IPs were already vetted by webhookUrlError
    try {
      const addrs = await lookup(host, { all: true });
      return addrs.length > 0 && addrs.every((a) => !webhookUrlError(`https://${a.family === 6 ? `[${a.address}]` : a.address}/`));
    } catch { return false; }
  }

  async deliverOne(ev: { id: string; partnerId: string; type: string; payload: any; attempts: number }, partner: { webhookUrl: string | null; webhookSecretVersion: number }) {
    const url = partner.webhookUrl;
    let ok = false, code: number | null = null, err: string | null = null;
    if (!url || webhookUrlError(url)) err = 'WEBHOOK_URL_NOT_ALLOWED';
    else if (!(await this.hostIsPublic(new URL(url).hostname))) err = 'HOST_NOT_PUBLIC';
    else {
      const body = JSON.stringify({ id: ev.id, type: ev.type, createdAt: new Date().toISOString(), data: ev.payload });
      const t = Math.floor(Date.now() / 1000);
      try {
        const res = await fetch(url, {
          method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: {
            'content-type': 'application/json', 'user-agent': 'ZanaWebhooks/1',
            'x-zana-event': ev.type, 'x-zana-event-id': ev.id,
            'x-zana-signature': signWebhook(this.secretFor(ev.partnerId, partner.webhookSecretVersion), body, t),
          },
          body,
        });
        code = res.status; ok = res.status >= 200 && res.status < 300;
        if (!ok) err = `HTTP_${res.status}`;
      } catch (e: any) { err = String(e?.name === 'TimeoutError' ? 'TIMEOUT' : e?.code || e?.message || 'NETWORK_ERROR').slice(0, 120); }
    }
    const attempts = ev.attempts + 1;
    if (ok) {
      await this.prisma.partnerWebhookEvent.update({ where: { id: ev.id }, data: { status: 'DELIVERED', attempts, lastHttpCode: code, lastError: null, deliveredAt: new Date() } });
    } else if (attempts >= MAX_ATTEMPTS) {
      await this.prisma.partnerWebhookEvent.update({ where: { id: ev.id }, data: { status: 'FAILED', attempts, lastHttpCode: code, lastError: err } });
    } else {
      await this.prisma.partnerWebhookEvent.update({ where: { id: ev.id }, data: { attempts, lastHttpCode: code, lastError: err, nextAttemptAt: new Date(Date.now() + backoffSeconds(attempts) * 1000) } });
    }
    return { ok, code, error: err };
  }

  @Cron(CronExpression.EVERY_10_SECONDS)
  async tick() {
    if (this.running || !this.master()) return;
    this.running = true;
    try {
      await this.enqueueChanges();
      const due = await this.prisma.partnerWebhookEvent.findMany({
        where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } },
        orderBy: { createdAt: 'asc' }, take: BATCH,
        include: { partner: { select: { webhookUrl: true, webhookSecretVersion: true, status: true } } },
      });
      for (const ev of due) {
        if (ev.partner.status !== 'ACTIVE' || !ev.partner.webhookUrl) {
          await this.prisma.partnerWebhookEvent.update({ where: { id: ev.id }, data: { status: 'FAILED', lastError: 'WEBHOOK_DISABLED' } });
          continue;
        }
        await this.deliverOne(ev, ev.partner);
      }
    } catch (e: any) {
      this.logger.error(`webhook tick failed: ${e?.message}`);
    } finally { this.running = false; }
  }

  // ── Partner self-service ──
  async configure(partnerId: string, url: string) {
    const bad = webhookUrlError(url);
    if (bad) throw new BadRequestException(bad);
    const p = await this.prisma.foodDeliveryPartner.update({ where: { id: partnerId }, data: { webhookUrl: url, webhookSecretVersion: { increment: 1 } }, select: { webhookSecretVersion: true } });
    // New signing secret is shown once, on every (re)configuration.
    return { webhookUrl: url, signingSecret: this.secretFor(partnerId, p.webhookSecretVersion) };
  }

  async disable(partnerId: string) {
    await this.prisma.foodDeliveryPartner.update({ where: { id: partnerId }, data: { webhookUrl: null } });
    return { webhookUrl: null };
  }

  async sendTest(partnerId: string) {
    const p = await this.prisma.foodDeliveryPartner.findUnique({ where: { id: partnerId }, select: { webhookUrl: true, webhookSecretVersion: true } });
    if (!p?.webhookUrl) throw new BadRequestException('WEBHOOK_NOT_CONFIGURED');
    const ev = await this.prisma.partnerWebhookEvent.create({ data: { partnerId, type: 'webhook.test', payload: { message: 'Zana webhook test' }, status: 'DELIVERED', attempts: 0 } });
    const r = await this.deliverOne({ id: ev.id, partnerId, type: 'webhook.test', payload: { message: 'Zana webhook test' }, attempts: 0 }, p);
    if (!r.ok) await this.prisma.partnerWebhookEvent.update({ where: { id: ev.id }, data: { status: 'FAILED' } });
    return r;
  }

  async recent(partnerId: string) {
    return this.prisma.partnerWebhookEvent.findMany({
      where: { partnerId }, orderBy: { createdAt: 'desc' }, take: 50,
      select: { id: true, type: true, status: true, attempts: true, lastHttpCode: true, lastError: true, createdAt: true, deliveredAt: true },
    });
  }
}
