import { ForbiddenException } from '@nestjs/common';

export type SafetyLevel = 'ADMIN' | 'MANAGER' | 'OFFICER' | 'AUDITOR';
export type Access = { userId: string; level: SafetyLevel };

export const OFFICER_ROLES = ['SAFETY_ADMIN', 'SAFETY_MANAGER', 'SAFETY_OFFICER', 'SAFETY_AUDITOR'] as const;
export const levelOf = (role: string): SafetyLevel =>
  role === 'SAFETY_ADMIN' ? 'ADMIN' : role === 'SAFETY_MANAGER' ? 'MANAGER' : role === 'SAFETY_AUDITOR' ? 'AUDITOR' : 'OFFICER';

// One place that says who may do what. Every controller route calls can() on the backend.
const MATRIX: Record<string, SafetyLevel[]> = {
  readAll: ['ADMIN', 'MANAGER', 'AUDITOR'],
  respond: ['ADMIN', 'MANAGER', 'OFFICER'],
  assign: ['ADMIN', 'MANAGER'],
  escalate: ['ADMIN', 'MANAGER'],
  investigate: ['ADMIN', 'MANAGER'],
  investigationRead: ['ADMIN', 'MANAGER', 'AUDITOR', 'OFFICER'],
  reportsRead: ['ADMIN', 'MANAGER', 'AUDITOR'],
  reportsWrite: ['ADMIN', 'MANAGER'],
  personnelRead: ['ADMIN', 'MANAGER', 'AUDITOR'],
  personnelWrite: ['ADMIN'],
  contactsRead: ['ADMIN', 'MANAGER', 'AUDITOR', 'OFFICER'],
  contactsWrite: ['ADMIN'],
  configRead: ['ADMIN', 'MANAGER', 'AUDITOR'],
  configWrite: ['ADMIN'],
  analytics: ['ADMIN', 'MANAGER', 'AUDITOR'],
  audit: ['ADMIN', 'MANAGER', 'AUDITOR'],
  seePhones: ['ADMIN', 'MANAGER', 'OFFICER'],
};

export function can(access: Access, action: keyof typeof MATRIX): boolean {
  return MATRIX[action].includes(access.level);
}
export function needAccess(access: Access, action: keyof typeof MATRIX) {
  if (!can(access, action)) throw new ForbiddenException('Your safety role does not allow this action');
}
export const maskPhone = (p?: string | null) => (p ? p.slice(0, 4) + '•••' + p.slice(-2) : p ?? null);
