// Which staff section answers which queue. Admin answers everything. INTERNAL is open to any staff (used for tests and staff-to-staff).
export const QUEUES: Record<string, { label: string; sections: string[] }> = {
  SUPPORT: { label: 'Customer support', sections: ['CUSTOMER_SUPPORT'] },
  DRIVER_OPS: { label: 'Driver operations', sections: ['DRIVER_OPERATIONS'] },
  DISPATCH: { label: 'Dispatch', sections: ['OPERATIONS'] },
  INTERNAL: { label: 'Internal test', sections: [] },
};

export type DeskCaller = { sub: string; role: string; accessRole?: string; accessRoles?: string[] };

export function heldSections(c: DeskCaller): string[] {
  return Array.from(new Set([...(c.accessRoles ?? []), ...(c.accessRole ? [c.accessRole] : [])]));
}

export function canAnswer(queue: string, c: DeskCaller): boolean {
  const q = QUEUES[queue];
  if (!q) return false;
  if (c.role === 'ADMIN') return true;
  if (c.role !== 'STAFF') return false;
  if (queue === 'INTERNAL') return true;
  const held = heldSections(c);
  return q.sections.some(s => held.includes(s));
}

export function answerableQueues(c: DeskCaller): string[] {
  return Object.keys(QUEUES).filter(q => canAnswer(q, c));
}

/** Only the first 2 and last 2 digits of a phone number are ever stored or shown to agents. */
export function maskNumber(n?: string | null): string | null {
  const d = String(n ?? '').replace(/\D/g, '');
  if (d.length < 6) return null;
  return `+${d.slice(0, 3)} ${'•'.repeat(Math.max(d.length - 5, 3))}${d.slice(-2)}`;
}
