import { Controller, HttpCode, Headers, Logger, NotFoundException, Param, Post, Req, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

// Receives Eversend transaction-status webhooks.
//
// The URL contains a long random token (EVERSEND_WEBHOOK_TOKEN):
//   POST /api/v1/webhooks/eversend/<token>
// A wrong token, or no token configured, returns 404 so the endpoint is
// invisible to anyone who doesn't have the exact link.
//
// Eversend signs each request with HMAC-SHA512 (hex) of the raw body using the
// webhook secret, sent in the X-Eversend-Signature header.
//
// IMPORTANT: this endpoint only RECORDS events (audit log). It never credits a
// wallet or changes an order. Zana's live payments still run on Paypack until
// the Eversend collections/payout adapter is released.
//
// Eversend generates the secret only after the URL is registered, so until
// EVERSEND_WEBHOOK_SECRET is set the endpoint accepts and logs events as
// unverified (no action is taken on them). Once the secret is set, any request
// with a missing or wrong signature is rejected.
@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);

  constructor(private config: ConfigService, private prisma: PrismaService) {}

  @Post('eversend/:token')
  @HttpCode(200)
  async eversend(@Param('token') token: string, @Req() req: any, @Headers('x-eversend-signature') signature?: string) {
    const expectedToken = this.config.get<string>('EVERSEND_WEBHOOK_TOKEN');
    const tokenOk = !!expectedToken && expectedToken.length >= 32 && token.length === expectedToken.length &&
      timingSafeEqual(Buffer.from(token, 'utf8'), Buffer.from(expectedToken, 'utf8'));
    if (!tokenOk) throw new NotFoundException();

    const raw: Buffer | undefined = req.rawBody;
    const secret = this.config.get<string>('EVERSEND_WEBHOOK_SECRET');
    let verified = false;

    if (secret) {
      if (!raw || !signature) throw new UnauthorizedException('INVALID_SIGNATURE');
      const expected = createHmac('sha512', secret).update(raw).digest('hex');
      const given = String(signature).trim().toLowerCase();
      const a = Buffer.from(expected, 'utf8');
      const b = Buffer.from(given, 'utf8');
      if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException('INVALID_SIGNATURE');
      verified = true;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const data = (body as any).data && typeof (body as any).data === 'object' ? (body as any).data : {};
    const summary = {
      type: (body as any).type ?? null,
      eventType: data.eventType ?? (body as any).eventType ?? null,
      transactionId: data.transactionId ?? data.id ?? null,
      status: data.status ?? null,
      amount: data.amount ?? null,
      currency: data.currency ?? null,
    };
    try {
      await this.prisma.auditLog.create({
        data: {
          action: 'EVERSEND_WEBHOOK_RECEIVED',
          entityType: 'PAYMENT_WEBHOOK',
          entityId: summary.transactionId ? String(summary.transactionId).slice(0, 100) : null,
          afterJson: JSON.stringify(summary),
          metadataJson: JSON.stringify({ verified, at: new Date().toISOString() }),
        },
      });
    } catch (e: any) {
      this.logger.error(`Could not record Eversend webhook: ${e?.message}`);
    }
    this.logger.log(`Eversend webhook ${verified ? 'verified' : 'UNVERIFIED (no secret set)'}: ${summary.eventType ?? summary.type ?? 'event'}`);
    return { received: true };
  }
}
