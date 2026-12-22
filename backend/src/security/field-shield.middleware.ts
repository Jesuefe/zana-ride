import { SecurityService } from './security.service';
import { clientIp } from './security.rules';
import { isExemptPath, scanValue } from './field-shield.rules';

/**
 * Looks at every field of every request (body and query) before any Zana code runs.
 * Clear attacks are refused with a 400; softer signals (a suspicious link) are only logged.
 * Admin screens are log-only, because admins sometimes paste real HTML. SHIELD_FIELD_MODE=monitor
 * turns blocking off everywhere while keeping the logging.
 */
export function fieldShield(security: SecurityService) {
  return (req: any, res: any, next: () => void) => {
    try {
      const path = String(req.originalUrl || req.url || '').split('?')[0];
      if (req.method === 'OPTIONS' || isExemptPath(path)) return next();
      const findings = [...scanValue(req.query, 'query'), ...scanValue(req.body, 'body')];
      if (!findings.length) return next();
      const ip = clientIp(req);
      const monitorOnly = process.env.SHIELD_FIELD_MODE === 'monitor' || path.includes('/admin/');
      const blocking = !monitorOnly && findings.some((f) => f.severity === 'HIGH');
      void security.fieldAttack(ip, path, findings, blocking);
      if (blocking) { res.status(400).json({ statusCode: 400, message: 'Invalid input' }); return; }
    } catch { /* the shield must never take the API down */ }
    next();
  };
}
