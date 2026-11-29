import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs/operators';

// Last line of defence: many queries `include` a related user row
// (trip.customer, driver.user …). Without this, password hashes and TOTP
// secrets went out in ordinary API responses. Strip them from every
// response, however deeply nested.
const SECRET_KEYS = new Set([
  'password',
  'passwordHash',
  'adminTotpSecretEnc',
  'adminTotpPendingSecretEnc',
  'adminTotpRecoveryCodes',
  'refreshTokenHash',
  'resetCodeHash',
  'codeHash',
  'otpHash',
  'pinHash',
]);

function strip(value: any, seen: WeakSet<object>, depth: number): any {
  if (value === null || typeof value !== 'object' || depth > 12) return value;
  if (value instanceof Date || Buffer.isBuffer(value) || ArrayBuffer.isView(value)) return value;
  if (typeof value.pipe === 'function' || typeof value.getStream === 'function') return value; // streams / StreamableFile
  if (seen.has(value)) return value;
  seen.add(value);
  if (Array.isArray(value)) return value.map((v) => strip(v, seen, depth + 1));
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value; // class instances (Decimal etc.)
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEYS.has(k)) continue;
    out[k] = strip(v, seen, depth + 1);
  }
  return out;
}

@Injectable()
export class StripSecretsInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(map((data) => strip(data, new WeakSet(), 0)));
  }
}
