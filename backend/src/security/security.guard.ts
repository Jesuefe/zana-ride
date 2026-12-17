import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerLimitDetail } from '@nestjs/throttler';
import { SecurityBus } from './security.service';
import { clientIp } from './security.rules';

/** The normal rate limiter, plus it tells the security centre who is hammering the API. */
@Injectable()
export class SecurityThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    return clientIp(req as any);
  }
  protected async throwThrottlingException(context: ExecutionContext, detail: ThrottlerLimitDetail): Promise<void> {
    try {
      const req = context.switchToHttp().getRequest();
      void SecurityBus.instance?.rateLimited(clientIp(req), String(req.originalUrl || req.url || ''));
    } catch { /* reporting must not change the 429 */ }
    return super.throwThrottlingException(context, detail);
  }
}
