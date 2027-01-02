/** Staff who should be told about a department: accessRole or one of the extra roles matches. */
export function staffMatchesDept(s: { accessRole: string; extraAccessRoles: string | null }, dept: string) {
  return s.accessRole === dept || String(s.extraAccessRoles ?? '').split(',').map(x => x.trim()).includes(dept);
}
