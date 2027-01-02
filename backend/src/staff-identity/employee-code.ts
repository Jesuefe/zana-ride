// Employee codes: EMP-001, EMP-002 ... The counter only goes up, so a code is never reused,
// even after someone leaves or a record is removed.
export const formatEmployeeCode = (n: number) => `EMP-${String(n).padStart(3, '0')}`;

type CounterDb = {
  employeeCodeCounter: { upsert: (a: any) => Promise<{ next: number }> };
  staffMember: { update: (a: any) => Promise<any> };
};

/** Takes the next number from the counter and stamps it on the staff record. Run inside the caller's transaction. */
export async function assignEmployeeCode(tx: CounterDb, staffId: string): Promise<string> {
  const row = await tx.employeeCodeCounter.upsert({
    where: { id: 1 },
    create: { id: 1, next: 2 },
    update: { next: { increment: 1 } },
  });
  // create path hands out 1 (stored next = 2); update path returns the already-incremented value, so the number used is next - 1.
  const code = formatEmployeeCode(row.next - 1);
  await tx.staffMember.update({ where: { id: staffId }, data: { employeeCode: code } });
  return code;
}

export type BackfillCandidate = { id: string; name: string; email: string | null; userId: string | null; createdAt: Date; employeeCode: string | null };

/** Dry-run plan for existing staff: who would get which code, and what looks wrong. Pure, touches nothing. */
export function planBackfill(staff: BackfillCandidate[], startAt: number) {
  const missing = staff.filter(s => !s.employeeCode).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  const assignments = missing.map((s, i) => ({ staffId: s.id, name: s.name, code: formatEmployeeCode(startAt + i) }));
  const emails = new Map<string, number>();
  for (const s of staff) if (s.email) emails.set(s.email.toLowerCase(), (emails.get(s.email.toLowerCase()) ?? 0) + 1);
  return {
    assignments,
    alreadyCoded: staff.length - missing.length,
    issues: {
      missingEmail: staff.filter(s => !s.email).map(s => ({ staffId: s.id, name: s.name })),
      duplicateEmail: [...emails].filter(([, n]) => n > 1).map(([email]) => email),
      noLoginAccount: staff.filter(s => !s.userId).map(s => ({ staffId: s.id, name: s.name })),
    },
  };
}
