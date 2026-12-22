import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Push notifications via Firebase Cloud Messaging.
 *
 * Everything in Zana currently depends on the app being open — a rider misses
 * a job offer if their screen is off, a merchant misses an order. This closes
 * that gap.
 *
 * Silently does nothing when FCM is not configured, so the rest of the app
 * works unchanged until credentials are added.
 *
 * Environment:
 *   FCM_PROJECT_ID
 *   FCM_CLIENT_EMAIL     from the service account JSON
 *   FCM_PRIVATE_KEY      from the service account JSON, newlines as \n
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger('Push');
  private accessToken: string | null = null;
  private tokenExpiry = 0;

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  get isConfigured(): boolean {
    return Boolean(
      this.config.get('FCM_PROJECT_ID') &&
      this.config.get('FCM_CLIENT_EMAIL') &&
      this.config.get('FCM_PRIVATE_KEY'),
    );
  }

  /** Remember a device so we can reach it later. */
  async registerToken(userId: string, token: string, platform = 'android') {
    // A phone can change hands, so a token belongs to whoever registered it last.
    await this.prisma.pushToken.deleteMany({ where: { token } });
    return this.prisma.pushToken.create({
      data: { userId, token, platform } as any,
    });
  }

  async removeToken(token: string) {
    await this.prisma.pushToken.deleteMany({ where: { token } });
    return { removed: true };
  }

  /** Google OAuth token for the FCM v1 API, cached for its lifetime. */
  private async authenticate(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiry) return this.accessToken;

    const jwtLib = require('jsonwebtoken');
    const email = this.config.get<string>('FCM_CLIENT_EMAIL');
    const key = (this.config.get<string>('FCM_PRIVATE_KEY') ?? '').replace(/\\n/g, '\n');

    const now = Math.floor(Date.now() / 1000);
    const assertion = jwtLib.sign(
      {
        iss: email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      },
      key,
      { algorithm: 'RS256' },
    );

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });

    const data: any = await res.json();
    if (!data?.access_token) throw new Error('FCM auth failed');

    this.accessToken = data.access_token;
    this.tokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
    return this.accessToken!;
  }

  /**
   * Send to every device a user has registered. Never throws — a failed push
   * must not break the request that triggered it.
   */
  async sendToUser(
    userId: string,
    notification: { title: string; body: string },
    data: Record<string, string> = {},
  ): Promise<{ sent: number }> {
    if (!this.isConfigured) return { sent: 0 };

    const tokens = await this.prisma.pushToken.findMany({ where: { userId } });
    if (tokens.length === 0) return { sent: 0 };

    let sent = 0;
    try {
      const auth = await this.authenticate();
      const project = this.config.get<string>('FCM_PROJECT_ID');

      for (const t of tokens) {
        const res = await fetch(
          `https://fcm.googleapis.com/v1/projects/${project}/messages:send`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${auth}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: t.token,
                notification,
                data,
                android: {
                  priority: 'HIGH',
                  notification: { sound: 'default', channelId: 'zana' },
                },
              },
            }),
          },
        );

        if (res.ok) {
          sent++;
        } else if (res.status === 404 || res.status === 400) {
          // The app was uninstalled or the token rotated — stop trying.
          await this.prisma.pushToken.deleteMany({ where: { token: t.token } });
          this.logger.log(`Removed dead token for ${userId}`);
        }
      }
    } catch (e: any) {
      this.logger.error(`Push to ${userId} failed: ${e?.message}`);
    }

    return { sent };
  }

  /**
   * Ring a phone for an incoming call. Data-only and high priority so the Zana
   * app's own service wakes the phone (full-screen call notification) even
   * when the app is closed. Expires with the ring so a late push never rings
   * for a call that is already over.
   */
  async sendCallToUser(userId: string, data: Record<string, string>, ttlSeconds = 30): Promise<{ sent: number }> {
    if (!this.isConfigured) return { sent: 0 };
    const tokens = await this.prisma.pushToken.findMany({ where: { userId } });
    if (tokens.length === 0) return { sent: 0 };
    let sent = 0;
    try {
      const auth = await this.authenticate();
      const project = this.config.get<string>('FCM_PROJECT_ID');
      for (const t of tokens) {
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token: t.token,
              data,
              android: { priority: 'HIGH', ttl: `${ttlSeconds}s` },
            },
          }),
        });
        if (res.ok) sent++;
        else if (res.status === 404 || res.status === 400) {
          await this.prisma.pushToken.deleteMany({ where: { token: t.token } });
        }
      }
    } catch (e: any) {
      this.logger.error(`Call push to ${userId} failed: ${e?.message}`);
    }
    return { sent };
  }

  /**
   * Silent data message for the Zana app's own native service (for example the live trip card).
   * Normal priority keeps frequent small updates from draining the phone; pass high for the ones that matter.
   */
  async sendDataToUser(userId: string, data: Record<string, string>, opts: { ttlSeconds?: number; high?: boolean } = {}): Promise<{ sent: number }> {
    if (!this.isConfigured) return { sent: 0 };
    const tokens = await this.prisma.pushToken.findMany({ where: { userId } });
    if (tokens.length === 0) return { sent: 0 };
    let sent = 0;
    try {
      const auth = await this.authenticate();
      const project = this.config.get<string>('FCM_PROJECT_ID');
      for (const t of tokens) {
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: { token: t.token, data, android: { priority: opts.high ? 'HIGH' : 'NORMAL', ttl: `${opts.ttlSeconds ?? 120}s` } } }),
        });
        if (res.ok) sent++;
        else if (res.status === 404 || res.status === 400) await this.prisma.pushToken.deleteMany({ where: { token: t.token } });
      }
    } catch (e: any) {
      this.logger.error(`Data push to ${userId} failed: ${e?.message}`);
    }
    return { sent };
  }

  /** Data push straight to one raw FCM token (for apps with no Zana user, like Zana Shield). */
  async sendDataToToken(token: string, data: Record<string, string>, opts: { ttlSeconds?: number; high?: boolean } = {}): Promise<'ok' | 'invalid' | 'failed'> {
    if (!this.isConfigured) return 'failed';
    try {
      const auth = await this.authenticate();
      const project = this.config.get<string>('FCM_PROJECT_ID');
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { token, data, android: { priority: opts.high ? 'HIGH' : 'NORMAL', ttl: `${opts.ttlSeconds ?? 120}s` } } }),
      });
      if (res.ok) return 'ok';
      return res.status === 404 || res.status === 400 ? 'invalid' : 'failed';
    } catch (e: any) {
      this.logger.error(`Token push failed: ${e?.message}`);
      return 'failed';
    }
  }

  /** Fan out to several people, e.g. every agent staffing a market. */
  async sendToUsers(
    userIds: string[],
    notification: { title: string; body: string },
    data: Record<string, string> = {},
  ) {
    const results = await Promise.all(
      userIds.map(id => this.sendToUser(id, notification, data)),
    );
    return { sent: results.reduce((s, r) => s + r.sent, 0) };
  }
}
