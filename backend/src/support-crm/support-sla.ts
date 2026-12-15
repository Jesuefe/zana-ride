// Pure SLA and escalation rules, kept free of I/O so they can be tested and shown to the admin UI.
export type Priority = 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW';
export type SlaConfig = { frtMinutes: Record<Priority, number>; resolveHours: Record<Priority, number> };

export const DEFAULT_SLA: SlaConfig = {
  frtMinutes: { URGENT: 5, HIGH: 15, NORMAL: 60, LOW: 240 },
  resolveHours: { URGENT: 4, HIGH: 12, NORMAL: 48, LOW: 120 },
};

export type ChatTimes = {
  createdAt: Date; priority: string; status: string;
  firstResponseAt: Date | null; resolvedAt?: Date | null;
  lastCustomerMessageAt: Date | null; lastStaffMessageAt: Date | null;
};
export type SlaState = 'MET' | 'OK' | 'DUE_SOON' | 'BREACHED';

const prio = (p: string): Priority => (['URGENT', 'HIGH', 'NORMAL', 'LOW'].includes(p) ? (p as Priority) : 'NORMAL');
const state = (now: number, start: number, due: number, met: boolean): SlaState => {
  if (met) return 'MET';
  if (now >= due) return 'BREACHED';
  return due - now <= (due - start) * 0.2 ? 'DUE_SOON' : 'OK';
};

export function slaOf(c: ChatTimes, cfg: SlaConfig, now = new Date()) {
  const p = prio(c.priority), start = c.createdAt.getTime(), n = now.getTime();
  const frtDue = start + cfg.frtMinutes[p] * 60000;
  const resDue = start + cfg.resolveHours[p] * 3600000;
  const closed = c.status === 'completed';
  const waiting = Boolean(c.lastCustomerMessageAt && (!c.lastStaffMessageAt || c.lastCustomerMessageAt > c.lastStaffMessageAt)) && !closed;
  return {
    frtDueAt: new Date(frtDue), resolveDueAt: new Date(resDue),
    frtState: state(n, start, frtDue, Boolean(c.firstResponseAt)),
    resolveState: state(n, start, resDue, closed),
    waitingSince: waiting ? c.lastCustomerMessageAt : null,
  };
}

// The level a conversation should be at because of time alone. Never closes anything.
export function ladderTarget(c: ChatTimes, cfg: SlaConfig, now = new Date()): 0 | 1 | 2 {
  if (c.status === 'completed') return 0;
  const p = prio(c.priority);
  const age = (now.getTime() - c.createdAt.getTime()) / 60000;
  const frt = cfg.frtMinutes[p];
  if (age >= cfg.resolveHours[p] * 60) return 2;
  let level: 0 | 1 | 2 = 0;
  if (!c.firstResponseAt) { if (age >= 2 * frt) level = 2; else if (age >= frt) level = 1; }
  else if (c.lastCustomerMessageAt && (!c.lastStaffMessageAt || c.lastCustomerMessageAt > c.lastStaffMessageAt)) {
    const waited = (now.getTime() - c.lastCustomerMessageAt.getTime()) / 60000;
    if (waited >= 2 * frt) level = 1;
  }
  return level;
}

export const AGENT_ROLES = ['AGENT', 'SUPERVISOR', 'MANAGER'] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];
// Who may do what on the ladder.
export const canAssignOthers = (r: AgentRole) => r !== 'AGENT';
export const maxEscalation = (r: AgentRole): 1 | 2 => (r === 'AGENT' ? 1 : 2);
export const canDeescalate = (r: AgentRole, level: number) => (level >= 2 ? r === 'MANAGER' : r !== 'AGENT');
export const canManageTeam = (r: AgentRole) => r === 'MANAGER';
