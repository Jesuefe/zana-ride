import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, catchError, throwError } from 'rxjs';
import { SecurityBus } from './security.service';
import { clientIp } from './security.rules';

/** Counts failed sign-ins (401/403 on /auth) without touching the response. */
@Injectable()
export class SecurityInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    return next.handle().pipe(
      catchError((err) => {
        try {
          if (err instanceof HttpException && [401, 403].includes(err.getStatus())) {
            const req = ctx.switchToHttp().getRequest();
            const url = String(req.originalUrl || req.url || '');
            if (url.includes('/auth/')) void SecurityBus.instance?.authFail(clientIp(req), url.split('?')[0], `${err.getStatus()} ${err.message}`);
          }
        } catch { /* never alter the error */ }
        return throwError(() => err);
      }),
    );
  }
}
