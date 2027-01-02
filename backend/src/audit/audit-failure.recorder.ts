import { Injectable } from '@nestjs/common';
import { ActorType, AuditEvent, AuditService } from './audit.service';

type Req = { method?: string; originalUrl?: string; url?: string; path?: string; route?: { path?: string }; user?: any; requestId?: string; ip?: string; headers?: Record<string, any> };

const CODE = /^[A-Z0-9_]{4,60}$/;

/** Decides whether an HTTP error is worth an audit record, and what it looks like. Pure, so it is easy to test. */
export function classifyFailure(req: Req, status: number, message: unknown): AuditEvent | null {
  const path = String(req.originalUrl || req.url || req.path || '').split('?')[0].replace(/^\/api\/v1/, '');
  const method = String(req.method || 'GET').toUpperCase();
  const inAdmin = path.startsWith('/admin');
  const inAuth = path.startsWith('/auth');
  if (!inAdmin && !inAuth) return null;
  if (status < 400) return null;

  const text = typeof message === 'string' ? message : Array.isArray(message) ? String(message[0] ?? '') : '';
  // Keep only machine codes (for example INVALID_AUTHENTICATOR_CODE). Free text can echo user input, so it is dropped.
  const code = CODE.test(text) ? text : null;

  const role = req.user?.role;
  const actorType: ActorType = role === 'ADMIN' ? 'ADMIN' : role === 'STAFF' ? 'EMPLOYEE' : role ? 'USER' : 'USER';
  const route = String(req.route?.path || path).slice(0, 190);
  const common = {
    actorId: req.user?.sub ?? null,
    actorType,
    source: 'WEB' as const,
    requestId: req.requestId ?? null,
    ip: req.ip ?? null,
    metadata: { method, route, status, code, userAgent: String(req.headers?.['user-agent'] || '').slice(0, 120) },
    entityType: 'Endpoint',
    entityId: route,
  };

  if (inAuth && status === 401) {
    const totp = !!code && /AUTHENTICATOR|TOTP/.test(code);
    return { ...common, module: 'STAFF_SECURITY', action: totp ? 'TOTP_FAILED' : 'LOGIN_FAILED', result: 'FAILURE', severity: 'INFO' };
  }
  if (status === 403) return { ...common, module: inAdmin ? 'STAFF_ACCESS' : 'STAFF_SECURITY', action: 'PERMISSION_DENIED', result: 'DENIED', severity: 'INFO' };
  if (status === 401 && inAdmin) return { ...common, module: 'STAFF_SECURITY', action: 'UNAUTHENTICATED_ADMIN_CALL', result: 'DENIED', severity: 'INFO' };
  if (inAdmin && (status >= 500 || ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method))) {
    return { ...common, module: 'ADMIN_API', action: `ADMIN_API_${method}_FAILED`, result: 'FAILURE', severity: 'INFO' };
  }
  return null;
}

@Injectable()
export class AuditFailureRecorder {
  constructor(private readonly audit: AuditService) {}
  /** Fire and forget: recording a failure must never change the response the caller gets. */
  recordHttpFailure(req: Req, status: number, message: unknown): void {
    const event = classifyFailure(req, status, message);
    if (event) void this.audit.record(event);
  }
}
