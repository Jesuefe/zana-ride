import { randomUUID } from 'crypto';
import { AuditFailureRecorder } from './audit/audit-failure.recorder';
import { StripSecretsInterceptor } from './common/strip-secrets.interceptor';
import { NestFactory } from '@nestjs/core';
import { SecurityService } from './security/security.service';
import { fieldShield } from './security/field-shield.middleware';
import { clientIp } from './security/security.rules';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';
import { ValidationPipe } from '@nestjs/common';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Behind cloudflared: trust one proxy hop so req.ip (used by the throttler) is the real client IP.
  (app as any).set('trust proxy', 1);
  // CSP disabled: the API serves small inline-script HTML pages (rider form / admin dashboard).
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));

  // Base64 images can be large — allow up to 10MB per request.
  // Keep the raw body for webhook signature verification (only for /webhooks/*).
  app.use(json({ limit: '10mb', verify: (req: any, _res: any, buf: Buffer) => { if (String(req.originalUrl || '').includes('/webhooks/')) req.rawBody = buf; } }));
  app.use(urlencoded({ limit: '10mb', extended: true }));

  // Refuse blocked addresses before anything else runs (the security centre fills this list).
  const security = app.get(SecurityService);
  // Every request gets its own id (never taken from the caller) so an audit record can be traced to one request.
  app.use((req: any, res: any, next: () => void) => { req.requestId = randomUUID(); res.setHeader('x-request-id', req.requestId); next(); });
  app.use((req: any, res: any, next: () => void) => {
    const ip = clientIp(req);
    if (security.isBlocked(ip)) { res.status(403).json({ statusCode: 403, message: 'Access denied' }); return; }
    next();
  });
  // Field defence: scan every field for injected scripts, SQL, phishing links and disguised files.
  app.use(fieldShield(security));
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  // Set CORS_ORIGINS="https://a.com,https://b.com" in production to restrict browser origins.
  // Unset keeps the previous permissive behaviour so existing deployments don't break.
  const corsOrigins = (process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors({ origin: corsOrigins.length ? corsOrigins : true, credentials: true });

  if (!process.env.SETTINGS_ENCRYPTION_KEY) {
    console.warn('[SECURITY] SETTINGS_ENCRYPTION_KEY is not set; encrypted settings and TOTP secrets fall back to JWT_SECRET. Set a dedicated key.');
  }

  const port = process.env.PORT ?? 4000;
  app.useGlobalFilters(new PrismaExceptionFilter(app.get(AuditFailureRecorder)));
  app.useGlobalInterceptors(new StripSecretsInterceptor());
  await app.listen(port, '0.0.0.0');
  console.log(`Zana API running on http://0.0.0.0:${port}/api/v1`);
}
bootstrap();
