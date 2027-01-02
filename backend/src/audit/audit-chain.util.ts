import { createHash } from 'crypto';

export const GENESIS_HASH = 'GENESIS';

export type ChainedFields = {
  actorId?: string | null; actorType?: string | null; employeeCode?: string | null;
  action: string; module?: string | null; entityType: string; entityId?: string | null;
  result?: string | null; severity?: string | null; source?: string | null; requestId?: string | null;
  beforeJson?: string | null; afterJson?: string | null; createdAt: Date;
};

/** Fixed field order, sorted-key JSON, UTC timestamp: the same event always serialises to the same bytes. */
export function canonicalize(e: ChainedFields): string {
  const ordered: Record<string, string | null> = {
    action: e.action ?? null,
    actorId: e.actorId ?? null,
    actorType: e.actorType ?? null,
    afterJson: e.afterJson ?? null,
    beforeJson: e.beforeJson ?? null,
    createdAt: e.createdAt.toISOString(),
    employeeCode: e.employeeCode ?? null,
    entityId: e.entityId ?? null,
    entityType: e.entityType ?? null,
    module: e.module ?? null,
    requestId: e.requestId ?? null,
    result: e.result ?? null,
    severity: e.severity ?? null,
    source: e.source ?? null,
  };
  return JSON.stringify(ordered);
}

export function computeHash(prevHash: string, event: ChainedFields, seq: bigint): string {
  return createHash('sha256').update(`${prevHash}|${seq.toString()}|${canonicalize(event)}`).digest('hex');
}

const SECRET_KEY = /password|passcode|secret|token|otp|pin\b|authorization|cookie|totp|private[_-]?key|message(body|text)?$/i;

/** Removes secret-looking keys at any depth and trims very long strings, before anything is stored. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 50).map(v => redact(v, depth + 1));
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = SECRET_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
    return out;
  }
  if (typeof value === 'string') return value.length > 500 ? value.slice(0, 500) + '…' : value;
  return value;
}
