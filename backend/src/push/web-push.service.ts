import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';

// Web Push (VAPID). Free, no SMS, no Firebase project needed: Chrome,
// Edge, Firefox and installed PWAs on Android receive these even when the
// Zana tab is closed. Used for incoming calls (ringing notification).
@Injectable()
export class WebPushService {
  private readonly logger = new Logger(WebPushService.name);
  private readonly enabled: boolean;
  readonly publicKey: string | null;

  constructor(private prisma: PrismaService, config: ConfigService) {
    const pub = config.get<string>('VAPID_PUBLIC_KEY');
    const priv = config.get<string>('VAPID_PRIVATE_KEY');
    this.publicKey = pub ?? null;
    this.enabled = Boolean(pub && priv);
    if (this.enabled) {
      webpush.setVapidDetails(config.get<string>('VAPID_SUBJECT') ?? 'mailto:support@zanaride.rw', pub!, priv!);
    } else {
      this.logger.warn('VAPID keys not set — web push disabled');
    }
  }

  async subscribe(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent?: string) {
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return { ok: false };
    if (!/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000) return { ok: false };
    await this.prisma.webPushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 300) },
      create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 300) },
    });
    return { ok: true };
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.webPushSubscription.deleteMany({ where: { userId, endpoint } });
    return { ok: true };
  }

  /** Never throws. `ttl` seconds: how long the push service may hold it. */
  async sendToUser(userId: string, payload: Record<string, unknown>, opts: { ttl?: number; urgency?: 'very-low' | 'low' | 'normal' | 'high'; topic?: string } = {}) {
    if (!this.enabled) return { sent: 0 };
    const subs = await this.prisma.webPushSubscription.findMany({ where: { userId } });
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: opts.ttl ?? 60, urgency: opts.urgency ?? 'high', topic: opts.topic },
        );
        sent++;
        await this.prisma.webPushSubscription.update({ where: { id: s.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          await this.prisma.webPushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
        } else {
          this.logger.warn(`Web push to ${userId} failed: ${e?.statusCode ?? ''} ${e?.message}`);
        }
      }
    }));
    return { sent };
  }
}
